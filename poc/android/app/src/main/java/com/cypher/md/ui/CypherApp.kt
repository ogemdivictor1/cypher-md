package com.cypher.md.ui

import android.annotation.SuppressLint
import android.os.Build
import android.util.Log
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.RocketLaunch
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.cypher.md.MainActivity
import com.cypher.md.R
import com.cypher.md.ui.theme.CypherColors
import com.cypher.md.ui.theme.CypherShapes
import com.cypher.md.ui.theme.CypherType
import com.cypher.md.ui.theme.SpaceMono
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.ceil
import kotlin.math.max

private enum class Overlay { Plans, Logout }

@Composable
fun CypherApp(
    state: SessionViewModel,
    onGoogle: (link: Boolean) -> Unit,
    overlayGranted: Boolean,
    onRequestOverlay: () -> Unit,
    onStartRuntime: () -> Unit,
    onStopRuntime: () -> Unit
) {
    val profile = state.profile
    val screen = state.screen
    var signup by remember(screen) { mutableStateOf(false) }
    var tab by remember(profile?.uid) { mutableStateOf(Tab.Node) }
    var overlay by remember(profile?.uid) { mutableStateOf<Overlay?>(null) }
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(state) {
        // Compose the launch frame before restoring the account, even when the user is signed out.
        withFrameNanos { }
        state.start()
    }
    LaunchedEffect(state.planExpiresAt) {
        do {
            now = System.currentTimeMillis()
            val left = state.planExpiresAt - now
            if (left <= 0) break
            delay(minOf(left, 30_000L))
        } while (true)
    }
    val active = state.loggedIn && state.planExpiresAt > now
    LaunchedEffect(state.stage, active, overlayGranted) {
        if (active && overlayGranted) onStartRuntime()
        else if (state.stage != AccountStage.Startup && state.stage != AccountStage.Checking) onStopRuntime()
    }
    BackHandler(enabled = overlay != null) { overlay = null }
    BackHandler(enabled = overlay == null && state.loggedIn && tab != Tab.Node) { tab = Tab.Node }
    BackHandler(enabled = signup && !state.busy) { signup = false }
    Surface(modifier = Modifier.fillMaxSize(), color = CypherColors.Background) {
        Box(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
            if (state.recovery.page != RecoveryPage.Closed) {
                PasswordRecoveryScreen(state.recovery, state.loggedIn, state::leaveRecovery)
                return@Box
            }
            when (screen) {
                AccountStage.Startup -> SplashScreen()
                AccountStage.Checking -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        CircularProgressIndicator(color = CypherColors.Primary)
                        Text("Checking account…", style = CypherType.bodyMd, color = CypherColors.OnSurfaceVariant)
                    }
                }
                AccountStage.SignedOut -> if (signup) SignupScreen(state, { onGoogle(false) }, { signup = false })
                    else LoginScreen(state, { onGoogle(false) }, { signup = true })
                AccountStage.EmailVerified -> if (profile != null) {
                    val status = when {
                        profile.expiresAt <= now -> "Email confirmed · plan inactive"
                        profile.plan == TRIAL_PLAN_ID -> "Free trial & bot node access enabled"
                        else -> "Plan active · bot node access enabled"
                    }
                    EmailVerifiedScreen(profile.email, status, busy = state.busy, onContinue = state::refresh, onSwitch = state::logout)
                }
                AccountStage.Ready -> if (profile != null) {
                    if (active && !overlayGranted) OverlayPermissionGate(onRequestOverlay) else {
                        val posts = rememberPosts(profile.uid, overlay == null && (tab == Tab.Updates || tab == Tab.Profile))
                        val offers = rememberOffers(profile.uid, overlay == Overlay.Plans || (overlay == null && (tab == Tab.Promos || tab == Tab.Profile || tab == Tab.Updates)))
                        ShellContent(tab, profile.name, profile.email, profile.plan, max(0L, ceil((profile.expiresAt - now).toDouble() / DAY_MS).toLong()),
                            profile.expiresAt, emptyList(), posts, offers, active, state.googleLinked, state.message, { onGoogle(true) },
                            { tab = it }, { overlay = Overlay.Plans }, { overlay = Overlay.Logout })
                        when (overlay) {
                            Overlay.Plans -> PlansScreen(offers) { overlay = null }
                            Overlay.Logout -> LogoutScreen(onCancel = { overlay = null }, onLogout = state::logout)
                            null -> {}
                        }
                    }
                }
                else -> AccountSetupScreen(state, screen)
            }
        }
    }
}

@Composable
private fun ShellContent(
    tab: Tab,
    name: String,
    email: String,
    planId: String,
    daysLeft: Long,
    planExpiresAt: Long,
    payments: List<Payment>,
    posts: PublishedFeed<Announcement>,
    offers: PublishedFeed<Sale>,
    premiumActive: Boolean,
    googleLinked: Boolean,
    accountMessage: String,
    onLinkGoogle: () -> Unit,
    onSelectTab: (Tab) -> Unit,
    onOpenPlans: () -> Unit,
    onOpenLogout: () -> Unit
) {
    var ready by remember(premiumActive) { mutableStateOf(false) }
    LaunchedEffect(premiumActive) {
        while (premiumActive && !ready) {
            ready = pingBotStatus()
            if (!ready) delay(1200)
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(CypherColors.Background)) {
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            // The WebView is always mounted while the shell is alive so the bot
            // runtime survives tab switches; other tabs are drawn on top of it.
            if (premiumActive) BotRuntimeWebView(ready = ready, modifier = Modifier.fillMaxSize())

            if (premiumActive && !ready) {
                StartingRuntime()
            } else if (!premiumActive && tab == Tab.Node) {
                LockOverlay(onOpenPlans = onOpenPlans)
            }

            if (tab != Tab.Node) {
                Box(modifier = Modifier.fillMaxSize().background(CypherColors.Background)) {
                    when (tab) {
                        Tab.Updates -> AnnouncementsScreen(posts, offers, onOpenPlans = onOpenPlans, onOpenPromos = { onSelectTab(Tab.Promos) })
                        Tab.Promos -> PromosScreen(offers, onOpenPlans = onOpenPlans)
                        Tab.Profile -> ProfileScreen(
                            name = name,
                            email = email,
                            planId = planId,
                            daysLeft = daysLeft,
                            planExpiresAt = planExpiresAt,
                            payments = payments,
                            posts = posts,
                            offers = offers,
                            premiumActive = premiumActive,
                            googleLinked = googleLinked,
                            accountMessage = accountMessage,
                            onLinkGoogle = onLinkGoogle,
                            onOpenPlans = onOpenPlans,
                            onOpenPromos = { onSelectTab(Tab.Promos) },
                            onOpenAnnouncements = { onSelectTab(Tab.Updates) },
                            onLogout = onOpenLogout
                        )
                        Tab.Node -> {}
                    }
                }
            }
        }
        BottomNavBar(current = tab, onSelect = onSelectTab)
    }
}

@Composable
internal fun BrandMark(size: Int = 52) {
    androidx.compose.foundation.Image(
        painter = painterResource(R.drawable.splash_logo),
        contentDescription = "CYPHER MD",
        contentScale = ContentScale.Fit,
        modifier = Modifier.size(size.dp)
    )
}

@Composable
private fun SplashScreen() {
    Box(
        modifier = Modifier.fillMaxSize().background(CypherColors.Background),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            BrandMark(92)
            Spacer(Modifier.height(18.dp))
            Text(
                text = "CYPHER MD",
                style = CypherType.displayLg,
                letterSpacing = 4.sp,
                color = CypherColors.OnSurface
            )
            Spacer(Modifier.height(8.dp))
            Text(
                text = "PHONE-HOSTED WHATSAPP BOT",
                style = CypherType.monoSm,
                letterSpacing = 1.4.sp,
                color = CypherColors.OnSurfaceVariant
            )
        }
    }
}

@Composable
private fun AuthScaffold(
    title: String,
    subtitle: String,
    card: @Composable ColumnScope.() -> Unit,
    footer: @Composable () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CypherColors.Background)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Spacer(Modifier.height(28.dp))
        Box(
            modifier = Modifier
                .size(64.dp)
                .clip(CircleShape)
                .background(CypherColors.SurfaceContainer)
                .border(2.dp, CypherColors.Primary, CircleShape),
            contentAlignment = Alignment.Center
        ) {
            BrandMark(44)
        }
        Spacer(Modifier.height(12.dp))
        Text(
            text = "CYPHER MD · WHATSAPP BOT",
            style = CypherType.monoSm,
            letterSpacing = 2.sp,
            color = CypherColors.Primary
        )
        Spacer(Modifier.height(6.dp))
        Text(title, style = CypherType.displayLgMobile, color = CypherColors.OnSurface)
        Spacer(Modifier.height(4.dp))
        Text(subtitle, style = CypherType.bodyMd, color = CypherColors.OnSurfaceVariant, textAlign = TextAlign.Center)
        Spacer(Modifier.height(20.dp))

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(CypherShapes.lg)
                .background(CypherColors.SurfaceLow)
                .border(1.dp, CypherColors.OutlineVariant, CypherShapes.lg)
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            content = card
        )

        Spacer(Modifier.height(18.dp))
        footer()
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun LoginScreen(state: SessionViewModel, onGoogle: () -> Unit, onSignup: () -> Unit) {
    var email by remember { mutableStateOf(state.email) }
    var password by remember { mutableStateOf("") }

    AuthScaffold(
        title = "Welcome back",
        subtitle = "Sign in to manage your Android bot node and license.",
        card = {
            GoogleButton("Sign in with Google", enabled = !state.busy, onClick = onGoogle)
            OrDivider()
            AuthTextField(
                label = "Email address",
                value = email,
                onValueChange = { email = it },
                placeholder = "operator@cyphermd.app",
                keyboardType = KeyboardType.Email
            )
            AuthTextField(
                label = "Password",
                value = password,
                onValueChange = { password = it },
                placeholder = "Enter your password",
                keyboardType = KeyboardType.Password,
                isPassword = true,
                labelTrailing = {
                    Text(
                        "Forgot password?",
                        style = CypherType.labelSm,
                        color = CypherColors.Primary,
                        modifier = Modifier.clip(CypherShapes.sm).clickable(enabled = !state.busy) { state.recovery.request(email) }.padding(2.dp)
                    )
                }
            )
            AccountNotice(state)
            PrimaryButton("Sign In", enabled = !state.busy && email.isNotBlank() && password.isNotEmpty()) { state.login(email, password) }
        },
        footer = { FooterLink("Don't have an account?", "Sign up", onSignup, enabled = !state.busy) }
    )
}

@Composable
private fun SignupScreen(state: SessionViewModel, onGoogle: () -> Unit, onLogin: () -> Unit) {
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    AuthScaffold(
        title = "Create account",
        subtitle = "Set up your CYPHER MD operator profile in seconds.",
        card = {
            GoogleButton("Sign up with Google", enabled = !state.busy, onClick = onGoogle)
            OrDivider()
            AuthTextField(
                label = "Display name",
                value = name,
                onValueChange = { name = it },
                placeholder = "Cypher Operator",
                keyboardType = KeyboardType.Text
            )
            AuthTextField(
                label = "Email address",
                value = email,
                onValueChange = { email = it },
                placeholder = "operator@cyphermd.app",
                keyboardType = KeyboardType.Email
            )
            AuthTextField(
                label = "Create password",
                value = password,
                onValueChange = { password = it },
                placeholder = "Minimum 8 characters",
                keyboardType = KeyboardType.Password,
                isPassword = true
            )
            AccountNotice(state)
            PrimaryButton("Create Account", enabled = !state.busy && email.isNotBlank() && password.length >= 8) { state.signup(name, email, password) }
        },
        footer = { FooterLink("Already have an account?", "Sign in", onLogin, enabled = !state.busy) }
    )
}

@Composable
private fun AccountNotice(state: SessionViewModel) {
    if (state.busy) CircularProgressIndicator(modifier = Modifier.size(20.dp), color = CypherColors.Primary)
    if (state.message.isNotEmpty()) Text(state.message, style = CypherType.bodySm, color = CypherColors.OnSurface)
}

@Composable
private fun AccountSetupScreen(state: SessionViewModel, screen: AccountStage) {
    if (screen == AccountStage.SetPassword) {
        NewPasswordScreen(title = "Create your CYPHER-MD password", subtitle = "Use a new password for CYPHER-MD. Next time you can use Google or this email and password.",
            button = "Create Password", busy = state.busy, error = state.message,
            onSubmit = { password, _ -> state.completePassword(password) }, footer = { FooterLink("Use another account?", "Sign out", state::logout, enabled = !state.busy) })
        return
    }
    var password by remember(screen) { mutableStateOf("") }
    val title = when (screen) {
        AccountStage.ConfirmPassword -> "Confirm your CYPHER-MD password"
        AccountStage.VerifyEmail -> "Verify your email"
        else -> "Account access"
    }
    AuthScaffold(title, state.email, card = {
        when (screen) {
            AccountStage.ConfirmPassword -> {
                Text("Enter your existing app password to finish account setup.", color = CypherColors.OnSurfaceVariant)
                AuthTextField("CYPHER-MD password", password, { password = it }, "Your app password", KeyboardType.Password, true)
                PrimaryButton("Continue", enabled = !state.busy && password.isNotEmpty()) { state.completePassword(password) }
                FooterLink("Forgot your password?", "Reset", { state.recovery.request(state.email) }, enabled = !state.busy)
            }
            AccountStage.VerifyEmail -> {
                Text(if (state.verificationMailSent) "Open the verification link in your inbox, then return here." else "Verify this address with an email link before opening your account.", color = CypherColors.OnSurfaceVariant)
                PrimaryButton("I verified my email", enabled = !state.busy, onClick = state::refresh)
                GhostButton(if (state.verificationMailSent) "Resend verification email" else "Send verification email", enabled = !state.busy, onClick = state::resend)
            }
            else -> if (state.configured) PrimaryButton("Try again", enabled = !state.busy, onClick = state::refresh)
        }
        AccountNotice(state)
    }, footer = { if (state.configured && !state.busy) FooterLink("Use another account?", "Sign out", state::logout) })
}

@Composable
internal fun AuthTextField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    keyboardType: KeyboardType = KeyboardType.Text,
    isPassword: Boolean = false,
    labelTrailing: (@Composable () -> Unit)? = null
) {
    var reveal by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = CypherType.labelMd, color = CypherColors.OnSurface, modifier = Modifier.weight(1f))
            labelTrailing?.invoke()
        }
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            placeholder = { Text(placeholder, style = CypherType.bodyMd, color = CypherColors.OnSurfaceVariant) },
            singleLine = true,
            shape = CypherShapes.md,
            keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
            visualTransformation = if (isPassword && !reveal) PasswordVisualTransformation() else VisualTransformation.None,
            trailingIcon = if (isPassword) {
                {
                    IconButton(onClick = { reveal = !reveal }) {
                        Icon(
                            imageVector = if (reveal) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                            contentDescription = if (reveal) "Hide password" else "Show password",
                            tint = CypherColors.OnSurfaceVariant
                        )
                    }
                }
            } else null,
            colors = authFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
private fun authFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = CypherColors.Primary,
    unfocusedBorderColor = CypherColors.OutlineVariant,
    focusedContainerColor = CypherColors.SurfaceLowest,
    unfocusedContainerColor = CypherColors.SurfaceLowest,
    focusedTextColor = CypherColors.OnSurface,
    unfocusedTextColor = CypherColors.OnSurface,
    cursorColor = CypherColors.Primary
)

@Composable
private fun GoogleButton(label: String, enabled: Boolean, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(50.dp)
            .clip(CypherShapes.md)
            .background(CypherColors.SurfaceHigh)
            .border(1.dp, CypherColors.OutlineVariant, CypherShapes.md)
            .clickable(enabled = enabled, onClick = onClick),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        GoogleMark(20.dp)
        Spacer(Modifier.width(8.dp))
        Text(label, style = CypherType.labelLg, color = CypherColors.OnSurface)
    }
}

@Composable
private fun GoogleMark(size: Dp = 20.dp) {
    Canvas(modifier = Modifier.size(size)) {
        val s = this.size.minDimension
        val stroke = s * 0.20f
        val d = s - stroke
        val topLeft = Offset(stroke / 2f, stroke / 2f)
        val arcSize = Size(d, d)
        drawArc(Color(0xFF4285F4), -20f, 90f, false, topLeft, arcSize, style = Stroke(stroke))
        drawArc(Color(0xFF34A853), 70f, 80f, false, topLeft, arcSize, style = Stroke(stroke))
        drawArc(Color(0xFFFBBC05), 150f, 70f, false, topLeft, arcSize, style = Stroke(stroke))
        drawArc(Color(0xFFEA4335), 220f, 70f, false, topLeft, arcSize, style = Stroke(stroke))
        drawRect(
            color = Color(0xFF4285F4),
            topLeft = Offset(s * 0.5f, s * 0.44f),
            size = Size(s * 0.5f, stroke)
        )
    }
}

@Composable
private fun OrDivider() {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        HorizontalDivider(modifier = Modifier.weight(1f), color = CypherColors.OutlineVariant)
        Text("OR EMAIL", style = CypherType.labelSm, color = CypherColors.OnSurfaceVariant)
        HorizontalDivider(modifier = Modifier.weight(1f), color = CypherColors.OutlineVariant)
    }
}

@Composable
internal fun FooterLink(prefix: String, action: String, onAction: () -> Unit, enabled: Boolean = true) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(prefix, style = CypherType.bodyMd, color = CypherColors.OnSurfaceVariant)
        Spacer(Modifier.width(4.dp))
        Text(
            action,
            style = CypherType.labelMd,
            color = if (enabled) CypherColors.Primary else CypherColors.OnSurfaceVariant,
            modifier = Modifier.clip(CypherShapes.sm).clickable(enabled = enabled, onClick = onAction).padding(2.dp)
        )
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun BotRuntimeWebView(ready: Boolean, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val webView = remember {
        WebView(context).apply {
            setBackgroundColor(android.graphics.Color.parseColor("#0B0D12"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    Log.i("CYPHER-WEB", "page finished url=${url ?: "none"}")
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    Log.e(
                        "CYPHER-WEB",
                        "page error code=${error?.errorCode ?: -1} desc=${error?.description ?: "none"} " +
                            "main=${request?.isForMainFrame ?: false} url=${request?.url ?: "none"}"
                    )
                }
            }
        }
    }

    LaunchedEffect(ready) {
        if (ready) {
            Log.i("CYPHER-WEB", "server ready, loading ${MainActivity.BOT_URL}")
            webView.loadUrl(MainActivity.BOT_URL)
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            webView.stopLoading()
            webView.destroy()
        }
    }

    AndroidView(factory = { webView }, modifier = modifier)
}

@Composable
private fun OverlayPermissionGate(onRequestOverlay: () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(CypherColors.Background)
            .padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().widthIn(max = 380.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(72.dp)
                    .clip(CircleShape)
                    .background(CypherColors.SurfaceContainer)
                    .border(2.dp, CypherColors.Primary, CircleShape),
                contentAlignment = Alignment.Center
            ) { BrandMark(52) }
            Text("Permission required", style = CypherType.headlineMd, color = CypherColors.OnSurface)
            Text(
                "CYPHER MD needs \u201cDisplay over other apps\u201d. It draws a tiny overlay that stops the phone from freezing the bot in the background. Without it the WhatsApp session disconnects and commands stop.",
                style = CypherType.bodyMd,
                color = CypherColors.OnSurfaceVariant,
                textAlign = TextAlign.Center
            )
            PrimaryButton("Enable Display over other apps", icon = Icons.Filled.Lock) { onRequestOverlay() }
            Text(
                "Enable the toggle, then come back here.",
                style = CypherType.bodySm,
                color = CypherColors.OnSurfaceVariant,
                textAlign = TextAlign.Center
            )
        }
    }
}

@Composable
private fun StartingRuntime() {
    Box(
        modifier = Modifier.fillMaxSize().background(CypherColors.Background).padding(16.dp),
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(CypherShapes.lg)
                .background(CypherColors.SurfaceLowest.copy(alpha = 0.5f))
                .dashedBorder(CypherColors.OutlineVariant, 16.dp),
            contentAlignment = Alignment.Center
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                CircularProgressIndicator(color = CypherColors.Primary)
                Spacer(Modifier.height(16.dp))
                Text("Starting bot runtime…", style = CypherType.titleMd, color = CypherColors.OnSurface)
                Spacer(Modifier.height(6.dp))
                Text("Extracting the bot and connecting…", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
            }
        }
    }
}

@Composable
private fun LockOverlay(onOpenPlans: () -> Unit) {
    Box(
        modifier = Modifier.fillMaxSize().background(CypherColors.Background.copy(alpha = 0.94f)),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(64.dp)
                    .clip(CypherShapes.lg)
                    .background(CypherColors.ErrorContainer)
                    .border(1.dp, CypherColors.Error.copy(alpha = 0.4f), CypherShapes.lg),
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Filled.Lock, contentDescription = null, tint = CypherColors.Error, modifier = Modifier.size(28.dp))
            }
            Text("Premium expired", style = CypherType.headlineMd, color = CypherColors.OnSurface)
            Text(
                "The bot runtime has been stopped. It cannot restart until your plan is renewed. Your WhatsApp session is kept.",
                style = CypherType.bodyMd,
                color = CypherColors.OnSurfaceVariant,
                textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(4.dp))
            PrimaryButton("Renew plan", icon = Icons.Filled.RocketLaunch) { onOpenPlans() }
        }
    }
}

@Composable
private fun AdPopup(sale: Sale, onDismiss: () -> Unit, onClaim: () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.8f))
            .padding(16.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 358.dp)
                .clip(CypherShapes.lg)
                .background(CypherColors.SurfaceContainer)
                .border(1.dp, CypherColors.Primary.copy(alpha = 0.6f), CypherShapes.lg)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(176.dp)
                    .background(
                        androidx.compose.ui.graphics.Brush.linearGradient(
                            listOf(Color(0xFF6B2A00), CypherColors.PrimaryContainer, CypherColors.SurfaceLow)
                        )
                    )
            ) {
                Icon(
                    Icons.Filled.RocketLaunch,
                    contentDescription = null,
                    tint = Color.White.copy(alpha = 0.12f),
                    modifier = Modifier.align(Alignment.BottomEnd).size(130.dp)
                )
                Row(
                    modifier = Modifier.align(Alignment.TopStart).fillMaxWidth().padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Pill("FLASH SALE · ${sale.percentOff}% OFF", fg = CypherColors.OnPrimary, bg = CypherColors.Primary)
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(CypherColors.SurfaceLowest.copy(alpha = 0.9f))
                            .border(1.dp, CypherColors.OutlineVariant, CircleShape)
                            .clickable { onDismiss() },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Filled.Close, contentDescription = "Close", tint = CypherColors.OnSurface, modifier = Modifier.size(18.dp))
                    }
                }
            }
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("LIMITED OFFER", style = CypherType.monoSm, color = CypherColors.Primary)
                    Text("Ends in ${daysUntil(sale.endsAt)}d", style = CypherType.monoSm, color = CypherColors.OnSurfaceVariant)
                }
                Text(sale.label, style = CypherType.headlineMd, color = CypherColors.OnSurface)
                Text(
                    sale.subtitle,
                    style = CypherType.bodyMd,
                    color = CypherColors.OnSurfaceVariant
                )
                PrimaryButton("Claim ${sale.percentOff}% Off Now", icon = Icons.Filled.RocketLaunch) { onClaim() }
                GhostButton("Maybe later") { onDismiss() }
            }
        }
    }
}

@Composable
private fun PremiumUnlockedOverlay(planName: String, device: String, onOpenNode: () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(CypherColors.Background.copy(alpha = 0.85f))
            .padding(16.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 358.dp)
                .clip(CypherShapes.lg)
                .background(CypherColors.SurfaceContainer)
                .border(1.dp, CypherColors.Primary.copy(alpha = 0.5f), CypherShapes.lg)
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(80.dp)
                    .clip(CircleShape)
                    .background(CypherColors.SuccessContainer)
                    .border(2.dp, CypherColors.Success, CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Filled.LockOpen, contentDescription = null, tint = CypherColors.Success, modifier = Modifier.size(36.dp))
            }
            Pill(
                "PREMIUM UNLOCKED",
                fg = CypherColors.OnSuccessContainer,
                bg = CypherColors.SuccessContainer,
                border = CypherColors.Success.copy(alpha = 0.3f)
            )
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Congratulations!", style = CypherType.headlineLg, color = CypherColors.OnSurface)
                Text(
                    "Your $planName CYPHER MD license is active. All WhatsApp bot modules and node slots are ready.",
                    style = CypherType.bodyMd,
                    color = CypherColors.OnSurfaceVariant,
                    textAlign = TextAlign.Center
                )
            }
            Panel {
                Column(modifier = Modifier.padding(14.dp)) {
                    KeyValueRow("Plan", planName, mono = false)
                    KeyValueRow("Status", "ACTIVE", CypherColors.Success)
                    KeyValueRow("Device", device)
                }
            }
            PrimaryButton("Open Bot Node", icon = Icons.Filled.RocketLaunch) { onOpenNode() }
        }
    }
}

private fun Modifier.dashedBorder(color: Color, corner: Dp, width: Dp = 1.dp): Modifier = drawBehind {
    val stroke = Stroke(
        width = width.toPx(),
        pathEffect = PathEffect.dashPathEffect(floatArrayOf(14f, 12f), 0f)
    )
    drawRoundRect(
        color = color,
        style = stroke,
        cornerRadius = CornerRadius(corner.toPx(), corner.toPx())
    )
}

private suspend fun pingBotStatus(): Boolean = withContext(Dispatchers.IO) {
    try {
        val connection = URL(MainActivity.STATUS_URL).openConnection() as HttpURLConnection
        connection.connectTimeout = 1200
        connection.readTimeout = 1200
        val ok = connection.responseCode == 200
        connection.disconnect()
        ok
    } catch (_: Exception) {
        false
    }
}
