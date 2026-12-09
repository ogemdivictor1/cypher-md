package com.cypher.md.auth

import android.content.Context
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.cypher.md.BuildConfig
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Source
import java.security.MessageDigest
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit

private const val FREE_DAYS = 30L
data class AccountProfile(val uid: String, val name: String, val email: String, val plan: String, val expiresAt: Long)
class AccountDenied(message: String) : Exception(message)

// All callers of waitForResult are on an IO or Binder thread.
internal fun <T> Task<T>.waitForResult(): T = try {
    Tasks.await(this, 25, TimeUnit.SECONDS)
} catch (e: ExecutionException) { throw (e.cause ?: e) }

internal fun authFailure(operation: String, e: Exception): String {
    val code = when (e) {
        is FirebaseAuthException -> e.errorCode
        is FirebaseFirestoreException -> e.code.name
        else -> e.javaClass.simpleName
    }
    val detail = e.message.orEmpty().replace(Regex("https?://[^\\s]+"), "[endpoint]")
        .replace(Regex("[^\\s@]+@[^\\s@]+|[A-Za-z0-9_./+=-]{24,}"), "[redacted]").take(240)
    Log.w("CYPHER-AUTH", "$operation: $code: $detail\n${e.stackTrace.take(5).joinToString("\n")}")
    return when {
        e is AccountDenied -> e.message ?: "Account access denied."
        code in setOf("ERROR_INVALID_CREDENTIAL", "ERROR_USER_NOT_FOUND", "ERROR_WRONG_PASSWORD", "ERROR_INVALID_LOGIN_CREDENTIALS") -> "Email or password is incorrect."
        code == "ERROR_WEAK_PASSWORD" -> "Choose a stronger password."
        code == "ERROR_INVALID_EMAIL" -> "Enter a valid email address."
        code == "ERROR_EMAIL_ALREADY_IN_USE" -> "Unable to create that account. Try signing in or resetting your password."
        code in setOf("ERROR_ACCOUNT_EXISTS_WITH_DIFFERENT_CREDENTIAL", "ERROR_CREDENTIAL_ALREADY_IN_USE") -> "Sign in with your existing method first, then link Google from your profile."
        code == "PERMISSION_DENIED" -> "This account or device is not authorized. If you changed phones, contact support."
        else -> "${operation} failed ($code). Check your connection and try again."
    }
}

internal fun accountHash(value: String): String = MessageDigest.getInstance("SHA-256")
    .digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }

/** SDK state lives only in the main process. The Node process never receives Firebase tokens. */
class AccountBackend private constructor(context: Context, app: FirebaseApp) {
    val auth = FirebaseAuth.getInstance(app)
    val db = FirebaseFirestore.getInstance(app)
    val deviceKey: String by lazy {
        val id = Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
        if (id.isNullOrBlank()) throw AccountDenied("This phone has no Android device ID.")
        accountHash(id)
    }

    init {
        if (BuildConfig.DEBUG && BuildConfig.AUTH_EMULATOR) {
            auth.useEmulator("10.0.2.2", 9099)
            db.useEmulator("10.0.2.2", 8080)
        }
    }

    fun userDoc(uid: String) = db.collection("users").document(uid)

    /** Shared by interactive onboarding and the runtime gate. Call on IO/Binder threads only. */
    internal fun refreshIdentity(): AccountIdentity? {
        val initial = auth.currentUser ?: return null
        initial.reload().waitForResult()
        val user = auth.currentUser?.takeIf { it.uid == initial.uid } ?: throw AccountDenied("Account changed. Sign in again.")
        val token = user.getIdToken(true).waitForResult()
        val identity = AccountIdentity.fromFirebase(user.uid, user.email, token.signInProvider, token.claims,
            user.providerData.any { it.providerId == "password" })
        if (auth.currentUser?.uid != user.uid) throw AccountDenied("Account changed. Sign in again.")
        Log.i("CYPHER-AUTH", "reload/getIdToken: provider=${identity.provider} profileVerified=${user.isEmailVerified} claimVerified=${identity.verified} passwordLinked=${identity.hasPassword} step=${identity.step}")
        return identity
    }

    /** Only invoked by the signed-in UI after email verification. A failed device claim rolls back both writes. */
    internal fun bind(user: AccountIdentity) {
        requireVerified(user)
        val key = deviceKey
        val ref = userDoc(user.uid)
        db.runTransaction { tx ->
            val current = tx.get(ref)
            val oldKey = current.getString("activeDeviceKey")
            if (current.exists() && (current.getString("status") ?: "active") != "active")
                throw AccountDenied("This account is blocked or inactive.")
            if (oldKey != null && oldKey != key) throw AccountDenied("This account is bound to another phone. Contact support to reset it.")
            if (oldKey == null) {
                if (!current.exists()) tx.set(ref, mapOf(
                    "email" to user.email, "displayName" to auth.currentUser?.displayName.orEmpty().take(100),
                    "activeDeviceKey" to key, "trialStartedAt" to FieldValue.serverTimestamp()
                )) else tx.update(ref, "activeDeviceKey", key)
                tx.set(db.collection("devices").document(key), mapOf(
                    "uid" to user.uid, "model" to Build.MODEL.take(150), "boundAt" to FieldValue.serverTimestamp()
                ))
            }
            true
        }.waitForResult()
    }

    private fun requireVerified(user: AccountIdentity) {
        if (user.step != AccountIdentity.Step.CheckAccess || auth.currentUser?.uid != user.uid) throw AccountDenied("Sign in and complete verification first.")
    }

    internal fun profile(user: AccountIdentity, doc: DocumentSnapshot): AccountProfile {
        requireVerified(user)
        if (!doc.exists() || doc.getString("activeDeviceKey") != deviceKey) throw AccountDenied("Device binding has changed. Sign in again or contact support.")
        if ((doc.getString("status") ?: "active") != "active") throw AccountDenied("This account is blocked or inactive.")
        val expires = if (doc.contains("planExpiresAt")) doc.getTimestamp("planExpiresAt")?.toDate()?.time
            else doc.getTimestamp("trialStartedAt")?.toDate()?.time?.plus(TimeUnit.DAYS.toMillis(FREE_DAYS))
        return AccountProfile(user.uid, doc.getString("displayName").orEmpty().ifBlank { user.email.substringBefore('@') },
            user.email, doc.getString("plan") ?: "free_30d", expires ?: 0L)
    }

    internal fun checkDevice(user: AccountIdentity) {
        val device = db.collection("devices").document(deviceKey).get(Source.SERVER).waitForResult()
        if (device.getString("uid") != user.uid) throw AccountDenied("This phone is not bound to this account.")
        requireVerified(user)
    }

    fun runtimeGrant(): AccountProfile? {
        val user = refreshIdentity() ?: return null
        if (user.step != AccountIdentity.Step.CheckAccess) return null
        val profile = profile(user, userDoc(user.uid).get(Source.SERVER).waitForResult())
        if (profile.expiresAt <= System.currentTimeMillis()) return null
        checkDevice(user) // Firestore checks binding, account status and expiry against request.time.
        return profile
    }

    companion object {
        @Volatile private var instance: AccountBackend? = null
        @Synchronized fun get(context: Context): AccountBackend? {
            instance?.let { return it }
            val ctx = context.applicationContext
            val app = if (BuildConfig.DEBUG && BuildConfig.AUTH_EMULATOR) {
                FirebaseApp.initializeApp(ctx, FirebaseOptions.Builder().setProjectId("demo-cypher")
                    .setApplicationId("1:1234567890:android:1234567890abcdef").setApiKey("demo-emulator-only-key")
                    .build(), "cypher-emulator")
            } else FirebaseApp.initializeApp(ctx) ?: return null
            return AccountBackend(ctx, app).also { instance = it }
        }
    }
}
