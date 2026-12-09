package com.cypher.md.ui

import android.util.Patterns
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.cypher.md.BuildConfig
import com.cypher.md.auth.authFailure
import com.cypher.md.auth.passwordResetCode
import com.cypher.md.auth.waitForResult
import com.google.firebase.auth.ActionCodeSettings
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal enum class RecoveryPage { Closed, Request, Sent, CheckingLink, NewPassword, LinkError }

/** Retained by SessionViewModel across rotation. Action codes and passwords never enter saved state. */
internal class PasswordRecovery(
    private val auth: FirebaseAuth?, private val scope: CoroutineScope,
    private val onPasswordChanged: (String) -> Unit
) {
    var page by mutableStateOf(RecoveryPage.Closed); private set
    var email by mutableStateOf(""); private set
    var busy by mutableStateOf(false); private set
    var error by mutableStateOf(""); private set
    var resends by mutableStateOf(0); private set
    private var code: String? = null
    private var job: Job? = null

    fun close() {
        job?.cancel(); job = null
        code = null; email = ""; busy = false; resends = 0; error = ""; page = RecoveryPage.Closed
    }

    fun request(address: String) {
        close(); email = address.trim(); page = RecoveryPage.Request
    }

    private fun run(operation: String, body: suspend (FirebaseAuth) -> Unit) {
        if (busy) return
        val backend = auth ?: run { error = "Firebase is not configured for this build."; return }
        busy = true; error = ""
        job = scope.launch {
            try { body(backend) }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                val diagnostic = authFailure(operation, e)
                val invalid = e is FirebaseAuthException && e.errorCode in setOf("ERROR_INVALID_ACTION_CODE", "ERROR_EXPIRED_ACTION_CODE", "ERROR_USER_NOT_FOUND", "ERROR_USER_DISABLED")
                error = if (invalid) "This reset link is invalid or has expired. Request a new email." else diagnostic
                if (page == RecoveryPage.CheckingLink || (page == RecoveryPage.NewPassword && invalid)) {
                    page = RecoveryPage.LinkError
                    if (invalid) code = null
                }
            } finally { if (kotlinx.coroutines.currentCoroutineContext()[Job]?.isCancelled != true) busy = false }
        }
    }

    fun send(address: String) {
        if (page != RecoveryPage.Request && page != RecoveryPage.Sent) return
        val to = address.trim()
        if (!Patterns.EMAIL_ADDRESS.matcher(to).matches()) { error = "Enter a valid email address."; return }
        val repeat = page == RecoveryPage.Sent
        run("Send password reset email") { backend ->
            val settings = ActionCodeSettings.newBuilder().setUrl("https://${BuildConfig.AUTH_LINK_HOST}/")
                .setAndroidPackageName(BuildConfig.APPLICATION_ID, false, null).setHandleCodeInApp(true).build()
            try { withContext(Dispatchers.IO) { backend.sendPasswordResetEmail(to, settings).waitForResult() } }
            catch (e: FirebaseAuthException) {
                if (e.errorCode != "ERROR_USER_NOT_FOUND") throw e
                authFailure("Send password reset email", e)
            }
            // Same result for an unknown email; do not disclose whether the account exists.
            email = to; if (repeat) resends++; page = RecoveryPage.Sent
        }
    }

    fun openLink(link: String) {
        close()
        code = passwordResetCode(link, BuildConfig.AUTH_LINK_HOST)
        if (code == null) { page = RecoveryPage.LinkError; error = "This is not a valid CYPHER-MD password reset link."; return }
        checkLink()
    }

    val canRetryLink get() = code != null && page == RecoveryPage.LinkError

    fun checkLink() {
        val action = code ?: return
        page = if (auth == null) RecoveryPage.LinkError else RecoveryPage.CheckingLink
        run("Verify password reset link") { backend ->
            email = withContext(Dispatchers.IO) { backend.verifyPasswordResetCode(action).waitForResult() }
            page = RecoveryPage.NewPassword
        }
    }

    fun update(password: String, confirmation: String) {
        val action = code ?: return
        if (page != RecoveryPage.NewPassword || password.length < 8 || password != confirmation) return
        run("Update password") { backend ->
            withContext(Dispatchers.IO) { backend.confirmPasswordReset(action, password).waitForResult() }
            val address = email
            code = null; page = RecoveryPage.Closed; email = ""
            onPasswordChanged(address)
        }
    }
}
