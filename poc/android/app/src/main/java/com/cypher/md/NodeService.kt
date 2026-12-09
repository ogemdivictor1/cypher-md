package com.cypher.md

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.TextView
import com.cypher.md.auth.RuntimeAccessProvider
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipInputStream

class NodeService : Service() {

    private val running = AtomicBoolean(false)
    private var wakeLock: PowerManager.WakeLock? = null
    private var overlayView: View? = null
    private var expiryWatchdog: Thread? = null
    private val main = Handler(Looper.getMainLooper())
    private val expire = Runnable { stopSelf() }
    private var accountDir: File? = null
    private var destroyed = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.channel_name),
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(NOTIFICATION_ID, buildNotification(getString(R.string.notification_starting)))
        if (expiryWatchdog == null) startAccessWatchdog()
        return START_NOT_STICKY
    }

    private fun startAuthorized(dataDir: File) {
        if (nodeStartedInProcess || !running.compareAndSet(false, true)) return
        accountDir = dataDir
        nodeStartedInProcess = true
        val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CYPHER-MD:node").apply { acquire() }
        val registered = hasRegisteredSession()
        showLinkOverlay(registered)
        if (!registered) watchRegistration()
        MediaBridge.start()

        Thread({
            try {
                val botDir = File(filesDir, "bot")
                dataDir.mkdirs()
                preparePayload(botDir)
                val tmpDir = File(cacheDir, "node-tmp/${dataDir.name}").apply { mkdirs() }
                NodeBridge.configure(
                    tmpDir.absolutePath,
                    dataDir.absolutePath,
                    botDir.absolutePath,
                    dataDir.absolutePath
                )
                updateNotification("Runtime running")
                val entry = File(botDir, "android-entry.js").absolutePath
                val exit = NodeBridge.startNodeWithArguments(arrayOf("node", entry))
                Log.i(TAG, "node exited with $exit")
            } catch (t: Throwable) {
                Log.e(TAG, "node runtime failed", t)
            } finally {
                running.set(false)
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }, "node-runtime").start()

    }

    private fun startAccessWatchdog() {
        expiryWatchdog = Thread({
            try {
                while (!Thread.currentThread().isInterrupted) {
                    val grant = RuntimeAccessProvider.check(this)
                    val account = grant?.getString("account") ?: break
                    val expiry = grant.getLong("expiry")
                    val left = expiry - System.currentTimeMillis()
                    if (!account.matches(Regex("[0-9a-f]{64}")) || left <= 0) break
                    main.post {
                        if (!destroyed) {
                            val dir = File(filesDir, "accounts/$account")
                            if ((accountDir != null && accountDir != dir) || expiry <= System.currentTimeMillis()) stopSelf()
                            else {
                                main.removeCallbacks(expire)
                                main.postDelayed(expire, expiry - System.currentTimeMillis())
                                startAuthorized(dir)
                            }
                        }
                    }
                    Thread.sleep(minOf(left, 300_000L))
                }
            } catch (_: InterruptedException) { return@Thread }
            catch (e: Exception) { Log.e(TAG, "Runtime access IPC failed", e) }
            main.post { if (!destroyed) stopSelf() }
        }, "account-access").apply { start() }
    }

    private fun preparePayload(target: File) {
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val installed = prefs.getInt(KEY_VERSION, -1)
        val manifest = File(target, "manifest.json")
        if (installed == BuildConfig.VERSION_CODE && manifest.exists()) return

        updateNotification("Extracting bot payload")
        if (target.exists()) target.deleteRecursively()
        target.mkdirs()

        assets.open(PAYLOAD_ASSET).use { raw ->
            ZipInputStream(raw.buffered()).use { zip ->
                while (true) {
                    val entry = zip.nextEntry ?: break
                    val out = File(target, entry.name)
                    val root = target.canonicalFile
                    if (!out.canonicalFile.path.startsWith(root.path + File.separator)) {
                        zip.closeEntry()
                        continue
                    }
                    if (entry.isDirectory) {
                        out.mkdirs()
                    } else {
                        out.parentFile?.mkdirs()
                        FileOutputStream(out).use { fos -> zip.copyTo(fos) }
                    }
                    zip.closeEntry()
                }
            }
        }

        // Write the extraction marker NodeService checks before skipping a
        // re-extract. build-payload.sh no longer packs manifest.json into the
        // zip, so without this every service start would wipe and re-extract
        // the ~15 MB payload.
        File(target, "manifest.json").writeText(
            """{"versionCode":${BuildConfig.VERSION_CODE},"builtAt":${System.currentTimeMillis()}}"""
        )
        prefs.edit().putInt(KEY_VERSION, BuildConfig.VERSION_CODE).apply()
    }

    private fun buildNotification(text: String): Notification {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val intent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            flags
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle(getString(R.string.notification_title))
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentIntent(intent)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification(text))
    }

    private fun hasRegisteredSession(): Boolean {
        val root = File(accountDir ?: return false, "auth_info")
        return root.listFiles()?.any { dir ->
            val creds = File(dir, "creds.json")
            creds.exists() && creds.readText().contains("\"registered\":true")
        } ?: false
    }

    private fun watchRegistration() {
        Thread({
            while (!Thread.currentThread().isInterrupted) {
                if (hasRegisteredSession()) {
                    Handler(Looper.getMainLooper()).post { compactLinkOverlay() }
                    Log.i(TAG, "session registered, overlay compacted")
                    break
                }
                try {
                    Thread.sleep(3000)
                } catch (_: InterruptedException) {
                    break
                }
            }
        }, "overlay-watch").start()
    }

    private fun showLinkOverlay(compact: Boolean) {
        if (!Settings.canDrawOverlays(this)) {
            Log.w(TAG, "overlay permission missing")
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
                if (compact) 2 else 260,
                if (compact) 2 else 84,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT
            )
            params.gravity = Gravity.TOP or Gravity.END
            params.y = 140
            val view = TextView(this).apply {
                text = if (compact) "" else "CYPHER linking..."
                setTextColor(Color.WHITE)
                setBackgroundColor(Color.argb(190, 18, 18, 18))
                setPadding(
                    if (compact) 0 else 20,
                    if (compact) 0 else 12,
                    if (compact) 0 else 20,
                    if (compact) 0 else 12
                )
                alpha = if (compact) 0.01f else 1.0f
            }
            manager.addView(view, params)
            overlayView = view
            Log.i(TAG, "overlay shown")
        } catch (t: Throwable) {
            Log.e(TAG, "overlay failed", t)
        }
    }

    private fun compactLinkOverlay() {
        val view = overlayView ?: return
        try {
            val manager = getSystemService(WINDOW_SERVICE) as WindowManager
            val params = view.layoutParams as WindowManager.LayoutParams
            params.width = 2
            params.height = 2
            manager.updateViewLayout(view, params)
            (view as? TextView)?.apply {
                text = ""
                setPadding(0, 0, 0, 0)
                alpha = 0.01f
            }
        } catch (t: Throwable) {
            Log.e(TAG, "overlay compact failed", t)
        }
    }

    private fun removeLinkOverlay() {
        overlayView?.let { view ->
            try {
                val manager = getSystemService(WINDOW_SERVICE) as WindowManager
                manager.removeView(view)
            } catch (_: Throwable) {}
        }
        overlayView = null
    }

    override fun onDestroy() {
        destroyed = true
        main.removeCallbacks(expire)
        expiryWatchdog?.interrupt()
        expiryWatchdog = null
        removeLinkOverlay()
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        super.onDestroy()
        if (nodeStartedInProcess) {
            Log.i(TAG, "node runtime process exiting")
            android.os.Process.killProcess(android.os.Process.myPid())
        }
    }

    companion object {
        private const val TAG = "NodeService"
        private const val CHANNEL_ID = "cypher_node"
        private const val NOTIFICATION_ID = 1
        private const val PREFS = "cypher_poc"
        private const val KEY_VERSION = "payload_version"
        private const val PAYLOAD_ASSET = "bot-payload.zip"
        @Volatile private var nodeStartedInProcess = false
    }
}
