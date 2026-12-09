package com.cypher.md.auth

import com.cypher.md.auth.AccountIdentity.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class AccountIdentityTest {
    private val uid = "test-uid"
    private val email = "operator@example.test"
    private fun identity(provider: String?, password: Boolean, verified: Any = true,
                         subject: String = uid, claimEmail: String = email): AccountIdentity =
        AccountIdentity.fromFirebase(uid, email, provider, mapOf("sub" to subject, "email" to claimEmail, "email_verified" to verified), password)

    @Test fun googleFirstAndInterruptedSetupNeverRouteToResendBeforePasswordCreation() {
        for (verified in listOf(false, true)) {
            assertEquals(Step.CreatePassword, identity("google.com", password = false, verified = verified).step)
        }
        assertEquals(Step.CheckAccess, identity("password", password = true).step)
        assertEquals(Step.CheckAccess, identity("google.com", password = true).step)
    }

    @Test fun linkingAPasswordDoesNotVerifyAnUnverifiedGoogleAddress() {
        assertEquals(Step.CreatePassword, identity("google.com", false, false).step)
        assertEquals(Step.VerifyEmail, identity("password", true, false).step)
        assertEquals(Step.VerifyEmail, identity("google.com", true, false).step)
        assertEquals(Step.CheckAccess, identity("password", true, true).step)
    }

    @Test fun passwordEnrollmentUsesTheSameBooleanClaimAsFirestore() {
        val claimsWithoutVerification = mapOf<String, Any>("sub" to uid, "email" to email)
        assertEquals(Step.VerifyEmail, AccountIdentity.fromFirebase(uid, email, "password", claimsWithoutVerification, true).step)
        assertEquals(Step.VerifyEmail, identity("password", true, "true").step)
        assertEquals(Step.CheckAccess, identity("password", true, true).step)
    }

    @Test fun mismatchedIdentitiesAndUnsupportedProvidersCannotSelectAnAuthorizedRoute() {
        assertThrows(AccountDenied::class.java) { identity("google.com", true, subject = "other-uid") }
        assertThrows(AccountDenied::class.java) { identity("password", true, claimEmail = "different@example.test") }
        assertThrows(AccountDenied::class.java) { identity("anonymous", true) }
    }
}
