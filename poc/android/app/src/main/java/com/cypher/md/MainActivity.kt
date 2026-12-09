package com.cypher.md

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.WindowManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModelProvider
import com.cypher.md.ui.CypherApp
import com.cypher.md.ui.AccountStage
import com.cypher.md.ui.SessionViewModel
import com.cypher.md.ui.theme.CypherTheme
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : ComponentActivity() {

    private val handler = Handler(Looper.getMainLooper())
    private var poWebView: WebView? = null
    private var poOverlayAdded = false
    private var poWatchStarted = false
    private var runtimeStarted = false
    private var overlayGranted by mutableStateOf(false)
    private lateinit var session: SessionViewModel

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (intent.action != Intent.ACTION_VIEW && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }

        session = ViewModelProvider(this)[SessionViewModel::class.java]
        handleAccountLink(intent)

        overlayGranted = Settings.canDrawOverlays(this)

        BackgroundScheduler.schedule(this)
        BackgroundScheduler.enqueueImmediate(this)

        setContent {
            CypherTheme {
                CypherApp(
                    state = session,
                    onGoogle = { link -> session.google(this, link) },
                    overlayGranted = overlayGranted,
                    onRequestOverlay = { requestOverlayPermission() },
                    onStartRuntime = { startRuntime() },
                    onStopRuntime = { stopRuntime() }
                )
            }
        }

    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAccountLink(intent)
    }

    private fun handleAccountLink(intent: Intent) {
        if (intent.action != Intent.ACTION_VIEW) return
        val link = intent.dataString ?: return
        // Do not log or retain a consumed one-time action URL in the activity intent.
        intent.data = null
        session.recovery.openLink(link)
    }

    override fun onResume() {
        super.onResume()
        if (session.stage == AccountStage.VerifyEmail && !session.busy) session.refresh()
        val granted = Settings.canDrawOverlays(this)
        if (granted != overlayGranted) {
            Log.i("CYPHER-OVL", "overlay permission granted=$granted")
            overlayGranted = granted
        }
    }

    private fun maybeRequestBatteryExemption() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val powerManager = getSystemService(PowerManager::class.java) ?: return
        if (powerManager.isIgnoringBatteryOptimizations(packageName)) return
        val prefs = getSharedPreferences("cypher_poc", MODE_PRIVATE)
        if (prefs.getBoolean("battery_prompted", false)) return
        prefs.edit().putBoolean("battery_prompted", true).apply()
        try {
            startActivity(
                Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:$packageName")
                )
            )
        } catch (t: Throwable) {
            Log.w("CYPHER-BG", "battery exemption request failed", t)
        }
    }

    private fun requestOverlayPermission() {
        try {
            Log.i("CYPHER-OVL", "requesting Display over other apps")
            startActivity(
                Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:$packageName")
                )
            )
        } catch (t: Throwable) {
            Log.w("CYPHER-OVL", "overlay permission request failed", t)
        }
    }

    private fun startRuntime() {
        if (!Settings.canDrawOverlays(this)) {
            Log.w("CYPHER-OVL", "start blocked: overlay permission missing")
            requestOverlayPermission()
            return
        }
        if (runtimeStarted || !session.loggedIn || session.planExpiresAt <= System.currentTimeMillis()) return
        runtimeStarted = BackgroundScheduler.requestStart(this)
        if (runtimeStarted) {
            maybeRequestBatteryExemption()
            startPoOverlayWhenReady()
        }
    }

    private fun stopRuntime() {
        runtimeStarted = false
        stopService(Intent(this, NodeService::class.java))
        removePoOverlay()
        poWatchStarted = false
    }

    private fun startPoOverlayWhenReady() {
        if (poWatchStarted) return
        poWatchStarted = true
        Thread({
            var ready = false
            for (i in 0 until 90) {
                try {
                    val conn = URL(PO_URL).openConnection() as HttpURLConnection
                    conn.connectTimeout = 1000
                    conn.readTimeout = 1000
                    ready = conn.responseCode == 200
                    conn.disconnect()
                } catch (_: Exception) {
                }
                if (ready) break
                try {
                    Thread.sleep(2000)
                } catch (_: InterruptedException) {
                    break
                }
            }
            if (ready) handler.post { if (runtimeStarted) showPoOverlay() }
        }, "po-overlay-ready").start()
    }

    private fun showPoOverlay() {
        if (poOverlayAdded) return
        if (!Settings.canDrawOverlays(this)) {
            Log.w("CYPHER-PO", "overlay permission missing")
            return
        }
        try {
            val manager = getSystemService(WINDOW_SERVICE) as WindowManager
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                WindowManager.LayoutParams.TYPE_PHONE
            }
            val params = WindowManager.LayoutParams(
                8,
                8,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.TOP or Gravity.START
                x = 0
                y = 0
            }
            val po = WebView(this).apply {
                setBackgroundColor(Color.TRANSPARENT)
                alpha = 0.01f
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.cacheMode = WebSettings.LOAD_NO_CACHE
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView?, url: String?) {
                        Log.i("CYPHER-PO", "page ready url=${url ?: "none"}")
                    }

                    override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                        Log.e("CYPHER-PO", "page error code=${error?.errorCode ?: -1} desc=${error?.description ?: "none"}")
                    }
                }
                loadUrl(PO_URL)
            }
            manager.addView(po, params)
            poWebView = po
            poOverlayAdded = true
            Log.i("CYPHER-PO", "overlay webview shown")
        } catch (t: Throwable) {
            Log.e("CYPHER-PO", "overlay webview failed", t)
        }
    }

    private fun removePoOverlay() {
        poWebView?.let { view ->
            try {
                (getSystemService(WINDOW_SERVICE) as WindowManager).removeView(view)
            } catch (_: Throwable) {
            }
            view.destroy()
        }
        poWebView = null
        poOverlayAdded = false
    }

    override fun onDestroy() {
        removePoOverlay()
        super.onDestroy()
    }

    companion object {
        const val BOT_URL = "http://127.0.0.1:10000/?android=1&v=90"
        const val STATUS_URL = "http://127.0.0.1:10000/status"
        private const val PO_URL = "http://127.0.0.1:10000/youtube-po.html?android=1"
    }
}
