package com.cypher.md.ui

import android.util.Patterns
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.MarkEmailRead
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cypher.md.ui.theme.CypherColors
import com.cypher.md.ui.theme.CypherShapes
import com.cypher.md.ui.theme.CypherType
import kotlinx.coroutines.delay

@Composable
private fun RecoveryLayout(title: String, subtitle: String, sentTo: String? = null,
                           footer: @Composable () -> Unit, card: @Composable ColumnScope.() -> Unit) {
    AuthStatusLayout(title, if (sentTo == null) "CYPHER MD · SECURITY" else "RESET LINK DISPATCHED",
        if (sentTo == null) null else Icons.Filled.MarkEmailRead, subtitle = {
            Text(subtitle, style = CypherType.bodyMd, color = CypherColors.OnSurfaceVariant, textAlign = TextAlign.Center)
            if (sentTo != null) Text(sentTo, style = CypherType.monoMd, color = CypherColors.OnSurface, textAlign = TextAlign.Center)
        }, footer = footer, card = card)
}

@Composable
internal fun AuthStatusLayout(title: String, eyebrow: String, badge: ImageVector?, subtitle: @Composable () -> Unit,
                              footer: @Composable () -> Unit, card: @Composable ColumnScope.() -> Unit) {
    val accent = if (badge == null) CypherColors.Primary else CypherColors.Success
    BoxWithConstraints(Modifier.fillMaxSize().imePadding().background(CypherColors.Background), contentAlignment = Alignment.Center) {
        val viewport = maxHeight
        Column(Modifier.widthIn(max = 390.dp).fillMaxWidth().verticalScroll(rememberScrollState())
            .heightIn(min = viewport).padding(16.dp), verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
                Box(Modifier.fillMaxSize().clip(CircleShape)
                    .background(if (badge == null) CypherColors.PrimaryContainer else CypherColors.SuccessContainer)
                    .border(1.dp, accent.copy(alpha = 0.4f), CircleShape), contentAlignment = Alignment.Center) { BrandMark(46) }
                if (badge != null) Icon(badge, contentDescription = null, tint = accent,
                    modifier = Modifier.align(Alignment.BottomEnd).size(22.dp).background(CypherColors.SuccessContainer, CircleShape).padding(2.dp))
            }
            Spacer(Modifier.height(8.dp))
            Text(eyebrow, style = CypherType.monoSm, letterSpacing = 1.4.sp, color = accent)
            Spacer(Modifier.height(4.dp))
            Text(title, style = CypherType.displayLgMobile, color = CypherColors.OnSurface, textAlign = TextAlign.Center)
            Spacer(Modifier.height(4.dp))
            subtitle()
            Spacer(Modifier.height(20.dp))
            Column(Modifier.fillMaxWidth().clip(CypherShapes.xl).background(CypherColors.SurfaceLow)
                .border(1.dp, CypherColors.OutlineVariant, CypherShapes.xl).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp), content = card)
            Spacer(Modifier.height(20.dp))
            footer()
        }
    }
}

@Composable
private fun RecoveryError(text: String) {
    if (text.isNotEmpty()) Text(text, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, style = CypherType.bodySm, color = CypherColors.Error)
}

@Composable
internal fun PasswordRecoveryScreen(flow: PasswordRecovery, signedIn: Boolean, onLeave: () -> Unit) {
    val backLabel = if (signedIn) "Back to account" else "Back to Sign In"
    val footer: @Composable () -> Unit = { FooterLink("Back to", if (signedIn) "account" else "Sign in", onLeave) }
    BackHandler {
        if (flow.page == RecoveryPage.Sent) flow.request(flow.email) else onLeave()
    }
    when (flow.page) {
        RecoveryPage.Request -> {
            var address by rememberSaveable(flow.email) { mutableStateOf(flow.email) }
            RecoveryLayout("Forgot password?", "Enter your account email and we’ll send you a password reset link.", footer = footer) {
                AuthTextField("Email address", address, { address = it }, "you@example.com", KeyboardType.Email)
                RecoveryError(flow.error)
                PrimaryButton(if (flow.busy) "Sending…" else "Send Reset Email", enabled = !flow.busy && Patterns.EMAIL_ADDRESS.matcher(address.trim()).matches()) { flow.send(address) }
            }
        }
        RecoveryPage.Sent -> {
            var showResent by remember { mutableStateOf(false) }
            LaunchedEffect(flow.resends) {
                if (flow.resends > 0) { showResent = true; delay(4000); showResent = false }
            }
            RecoveryLayout("Check your email", "If there’s an account for this address, reset instructions are on their way to", sentTo = flow.email,
                footer = { FooterLink("Wrong email address?", "Try another email", { flow.request(flow.email) }) }) {
                Row(Modifier.fillMaxWidth().background(CypherColors.SurfaceContainer, CypherShapes.md)
                    .border(1.dp, CypherColors.OutlineVariant, CypherShapes.md).padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Filled.Info, null, Modifier.size(18.dp), tint = CypherColors.Primary)
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Didn’t see it yet?", style = CypherType.titleMd, color = CypherColors.OnSurface)
                        Text("Check your spam or promotions folder. If the reset link has expired, request a new email.", style = CypherType.bodySm, color = CypherColors.OnSurfaceVariant)
                    }
                }
                PrimaryButton(backLabel, onClick = onLeave)
                GhostButton(when { flow.busy -> "Sending…"; showResent -> "Reset Email Resent"; else -> "Resend Reset Email" },
                    border = if (showResent) CypherColors.Success else CypherColors.OutlineVariant,
                    enabled = !flow.busy && !showResent) { flow.send(flow.email) }
                RecoveryError(flow.error)
            }
        }
        RecoveryPage.NewPassword -> NewPasswordScreen("Set new password", "Choose a strong password for your operator account.", "Update Password",
            flow.busy, flow.error, flow::update, footer)
        RecoveryPage.CheckingLink -> RecoveryLayout("Checking reset link", "Verifying your link with Firebase…", footer = footer) {
            CircularProgressIndicator(Modifier.size(24.dp).align(Alignment.CenterHorizontally), color = CypherColors.Primary)
        }
        RecoveryPage.LinkError -> RecoveryLayout("Reset link unavailable", "You can request a fresh email to reset your password.", footer = footer) {
            RecoveryError(flow.error)
            if (flow.canRetryLink) GhostButton("Try link again", onClick = flow::checkLink)
            PrimaryButton("Request new reset email") { flow.request(flow.email) }
        }
        RecoveryPage.Closed -> Unit
    }
}

@Composable
internal fun NewPasswordScreen(title: String, subtitle: String, button: String, busy: Boolean, error: String,
                              onSubmit: (String, String) -> Unit, footer: @Composable () -> Unit) {
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    val longEnough = password.length >= 8
    val matches = password.isNotEmpty() && password == confirm
    RecoveryLayout(title, subtitle, footer = footer) {
        AuthTextField("New password", password, { password = it }, "At least 8 characters", KeyboardType.Password, true)
        AuthTextField("Confirm new password", confirm, { confirm = it }, "Re-enter your new password", KeyboardType.Password, true)
        Column(Modifier.fillMaxWidth().background(CypherColors.SurfaceContainer, CypherShapes.md)
            .border(1.dp, CypherColors.OutlineVariant, CypherShapes.md).padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            PasswordRule("At least 8 characters", longEnough)
            PasswordRule("Both passwords match", matches)
        }
        RecoveryError(error)
        PrimaryButton(if (busy) "Saving…" else button, enabled = !busy && longEnough && matches) { onSubmit(password, confirm) }
    }
}

@Composable
private fun PasswordRule(label: String, met: Boolean) {
    val color = if (met) CypherColors.Success else CypherColors.OnSurfaceVariant
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Icon(if (met) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked, if (met) "Met" else "Not met", Modifier.size(16.dp), tint = color)
        Text(label, style = CypherType.bodySm, color = color)
    }
}
