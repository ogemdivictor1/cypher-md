package com.cypher.md.auth

/** An in-memory decision from the Firebase SDK's freshly refreshed ID token, never from the picker. */
internal class AccountIdentity private constructor(
    val uid: String, val email: String, val provider: String, val verified: Boolean, val hasPassword: Boolean
) {
    enum class Step { CreatePassword, VerifyEmail, CheckAccess }

    val step: Step = when {
        // Linking a password is onboarding only. It cannot start the bot or enroll the device.
        provider == "google.com" && !hasPassword -> Step.CreatePassword
        !verified -> Step.VerifyEmail
        hasPassword -> Step.CheckAccess
        else -> throw AccountDenied("The password sign-in method could not be confirmed. Sign in again.")
    }

    companion object {
        fun fromFirebase(uid: String, address: String?, provider: String?, claims: Map<String, Any>, hasPassword: Boolean): AccountIdentity {
            val email = claims["email"] as? String
            if (claims["sub"] != uid || email.isNullOrBlank() || !email.equals(address, ignoreCase = true))
                throw AccountDenied("The account changed during verification. Sign in again.")
            if (provider != "google.com" && provider != "password") throw AccountDenied("Sign in with Google or email/password.")
            return AccountIdentity(uid, email, provider, claims["email_verified"] == true, hasPassword)
        }
    }
}
