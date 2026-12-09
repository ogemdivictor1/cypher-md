package com.cypher.md.ui

import android.app.Activity
import android.app.Application
import android.content.Intent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.cypher.md.NodeService
import com.cypher.md.auth.*
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.auth.UserProfileChangeRequest
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.MetadataChanges
import com.google.firebase.firestore.Source
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class SessionViewModel(app: Application) : AndroidViewModel(app) {
    private val backend = AccountBackend.get(app)
    private val onboarding = app.getSharedPreferences("cypher_onboarding", android.content.Context.MODE_PRIVATE)
    private val verificationNotice = EmailVerificationNotice(
        { onboarding.getString("awaitingVerificationUid", null) },
        { uid -> onboarding.edit().putString("awaitingVerificationUid", uid).apply() }
    )
    private var registration: ListenerRegistration? = null
    private var watchedUid: String? = null
    private var navigation by mutableStateOf(AccountNavigation(AccountStage.Startup))
    var stage: AccountStage
        get() = navigation.stage
        private set(value) { navigation = AccountNavigation(value) }
    internal val screen get() = navigation.screen
    private var started = false
    var busy by mutableStateOf(false); private set
    var message by mutableStateOf(""); private set
    var profile by mutableStateOf<AccountProfile?>(null); private set
    var email by mutableStateOf(""); private set
    var googleLinked by mutableStateOf(false); private set
    var verificationMailSent by mutableStateOf(false); private set
    private var attemptedMailUid: String? = null
    val loggedIn get() = stage == AccountStage.Ready && profile != null
    val planExpiresAt get() = profile?.expiresAt ?: 0L
    val configured get() = backend != null
    internal val recovery = PasswordRecovery(backend?.auth, viewModelScope) { address ->
        val current = backend?.auth?.currentUser
        if (current == null || current.email.equals(address, ignoreCase = true)) {
            backend?.auth?.signOut()
            clear(AccountStage.SignedOut)
            email = address
        }
        message = "Password updated. Use your new CYPHER-MD password to sign in."
    }

    fun leaveRecovery() {
        recovery.close()
        if (stage == AccountStage.ConfirmPassword) logout()
    }

    private val authListener = FirebaseAuth.AuthStateListener { auth ->
        if (!busy && (stage == AccountStage.Startup || watchedUid != auth.currentUser?.uid)) refresh()
    }

    fun start() {
        if (started) return
        started = true
        if (backend == null) {
            stage = AccountStage.Problem
            message = "This build needs the Firebase Android configuration for com.cypher.md."
        } else backend.auth.addAuthStateListener(authListener)
    }

    private fun run(operation: String, work: suspend (AccountBackend) -> Unit) {
        val b = backend ?: return
        if (busy) return
        busy = true
        message = ""
        viewModelScope.launch {
            try { work(b) }
            catch (_: GetCredentialCancellationException) { /* Picker dismissed; remain on the current screen. */ }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                message = authFailure(operation, e)
                if (b.auth.currentUser == null) clear(AccountStage.SignedOut)
                else if (stage == AccountStage.Startup || stage == AccountStage.Checking || stage == AccountStage.SignedOut) clear(AccountStage.Problem)
            } finally { busy = false }
        }
    }

    private fun clear(next: AccountStage) {
        if (next == AccountStage.SignedOut) {
            verificationNotice.clear()
            attemptedMailUid = null
        }
        registration?.remove(); registration = null
        profile = null
        getApplication<Application>().stopService(Intent(getApplication(), NodeService::class.java))
        watchedUid = backend?.auth?.currentUser?.uid
        email = backend?.auth?.currentUser?.email.orEmpty()
        googleLinked = false
        stage = next
    }

    fun refresh() = run("Check account") { open(it) }

    private suspend fun open(b: AccountBackend) {
        registration?.remove(); registration = null
        navigation = navigation.checking(sameAccount = watchedUid == b.auth.currentUser?.uid)
        val user = withContext(Dispatchers.IO) { b.refreshIdentity() } ?: return clear(AccountStage.SignedOut)
        watchedUid = user.uid
        email = user.email
        when (user.step) {
            AccountIdentity.Step.CreatePassword -> {
                verificationNotice.clear()
                return clear(AccountStage.SetPassword)
            }
            AccountIdentity.Step.VerifyEmail -> return awaitVerification(b, user.uid)
            AccountIdentity.Step.CheckAccess -> {
                if (onboarding.getString("verificationMailUid", null) == user.uid) onboarding.edit().remove("verificationMailUid").apply()
                attemptedMailUid = null
            }
        }
        val passwordSignIn = user.provider == EmailAuthProvider.PROVIDER_ID
        val p = withContext(Dispatchers.IO) {
            if (!passwordSignIn && !b.userDoc(user.uid).get(Source.SERVER).waitForResult().exists()) return@withContext null
            b.bind(user)
            val current = b.profile(user, b.userDoc(user.uid).get(Source.SERVER).waitForResult())
            if (current.expiresAt > System.currentTimeMillis()) b.checkDevice(user)
            current
        } ?: return clear(AccountStage.ConfirmPassword)
        if (b.auth.currentUser?.uid != user.uid) return clear(AccountStage.SignedOut)
        googleLinked = b.auth.currentUser?.providerData?.any { it.providerId == GoogleAuthProvider.PROVIDER_ID } == true
        profile = p
        stage = if (verificationNotice.consumeAfterAuthorization(user.uid, passwordSignIn)) AccountStage.EmailVerified else AccountStage.Ready
        registration = b.userDoc(user.uid).addSnapshotListener(MetadataChanges.INCLUDE) { doc, error ->
            if (b.auth.currentUser?.uid != user.uid || (stage != AccountStage.Ready && stage != AccountStage.EmailVerified)) return@addSnapshotListener
            try {
                if (error != null) throw error
                if (doc == null || doc.metadata.isFromCache || doc.metadata.hasPendingWrites()) return@addSnapshotListener
                profile = b.profile(user, doc)
                if (planExpiresAt <= System.currentTimeMillis()) getApplication<Application>().stopService(Intent(getApplication(), NodeService::class.java))
            } catch (e: Exception) {
                message = authFailure("Account update", e)
                clear(AccountStage.Problem)
            }
        }
    }

    fun login(address: String, password: String) = run("Sign in") { b ->
        withContext(Dispatchers.IO) { b.auth.signInWithEmailAndPassword(address.trim(), password).waitForResult() }
        open(b)
    }

    fun signup(name: String, address: String, password: String) = run("Create account") { b ->
        val user = withContext(Dispatchers.IO) { requireNotNull(b.auth.createUserWithEmailAndPassword(address.trim(), password).waitForResult().user) }
        awaitVerification(b, user.uid)
        withContext(Dispatchers.IO) {
            if (name.isNotBlank()) user.updateProfile(UserProfileChangeRequest.Builder().setDisplayName(name.trim().take(100)).build()).waitForResult()
        }
    }

    fun google(activity: Activity, link: Boolean) = run(if (link) "Link Google" else "Google sign-in") { b ->
        val selected = pickGoogleAccount(activity)
        val credential = GoogleAuthProvider.getCredential(selected.idToken, null)
        withContext(Dispatchers.IO) {
            if (link) {
                val user = b.auth.currentUser ?: throw AccountDenied("Sign in to link Google.")
                if (!selected.id.equals(user.email, ignoreCase = true)) throw AccountDenied("Choose the Google account matching your CYPHER-MD email.")
                user.linkWithCredential(credential).waitForResult()
            } else b.auth.signInWithCredential(credential).waitForResult()
        }
        open(b)
    }

    fun completePassword(password: String) = run("Complete password setup") { b ->
        val user = b.auth.currentUser ?: throw AccountDenied("Sign in again.")
        val address = user.email ?: throw AccountDenied("The selected Google account has no email address.")
        val link = stage == AccountStage.SetPassword
        check(link || stage == AccountStage.ConfirmPassword)
        if (link && password.length < 8) throw AccountDenied("Use at least 8 characters for your CYPHER-MD password.")
        withContext(Dispatchers.IO) {
            user.reload().waitForResult()
            val credential = EmailAuthProvider.getCredential(address, password)
            // Never replace a password on an existing account or merge accounts by matching email.
            if (link && user.providerData.none { it.providerId == EmailAuthProvider.PROVIDER_ID }) user.linkWithCredential(credential).waitForResult()
            // Authenticate the SAME UID with password before first enrollment. Reauthentication can retain
            // the previous token's sign_in_provider, so use an actual password sign-in here.
            val signed = b.auth.signInWithEmailAndPassword(address, password).waitForResult().user
            if (signed?.uid != user.uid) { b.auth.signOut(); throw AccountDenied("Account identity changed. Sign in again.") }
        }
        open(b)
    }

    private suspend fun awaitVerification(b: AccountBackend, uid: String) {
        verificationNotice.awaiting(uid)
        clear(AccountStage.VerifyEmail)
        verificationMailSent = onboarding.getString("verificationMailUid", null) == uid
        if (!verificationMailSent && attemptedMailUid != uid) sendVerification(b, uid)
    }

    private suspend fun sendVerification(b: AccountBackend, uid: String) {
        val current = b.auth.currentUser?.takeIf { it.uid == uid } ?: throw AccountDenied("Sign in again.")
        attemptedMailUid = uid
        try {
            withContext(Dispatchers.IO) { current.sendEmailVerification().waitForResult() }
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { message = authFailure("Send verification email", e); return }
        if (b.auth.currentUser?.uid != uid) return
        onboarding.edit().putString("verificationMailUid", uid).apply()
        verificationMailSent = true
        message = "Verification email sent. Open the link, then return here."
    }

    fun resend() = run("Send verification email") { b ->
        if (stage == AccountStage.VerifyEmail) b.auth.currentUser?.let { sendVerification(b, it.uid) }
    }

    fun logout() = run("Sign out") { b ->
        b.auth.signOut()
        clear(AccountStage.SignedOut)
        CredentialManager.create(getApplication<Application>()).clearCredentialState(ClearCredentialStateRequest())
    }

    override fun onCleared() {
        registration?.remove(); backend?.auth?.removeAuthStateListener(authListener)
        super.onCleared()
    }
}
