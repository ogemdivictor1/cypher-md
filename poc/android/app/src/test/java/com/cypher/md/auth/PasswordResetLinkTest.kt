package com.cypher.md.auth

import java.net.URLEncoder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PasswordResetLinkTest {
    private val host = "demo-cypher.firebaseapp.com"
    private val link = "https://$host/__/auth/links"
    private fun wrapped(action: String) = "$link?link=${URLEncoder.encode(action, "UTF-8")}"

    @Test fun acceptsDirectAndFirebaseWrappedResetActions() {
        assertEquals("test-code", passwordResetCode("$link?mode=resetPassword&oobCode=test-code", host))
        val action = "https://$host/__/auth/action?apiKey=example&mode=resetPassword&oobCode=one%2Btwo&continueUrl=https%3A%2F%2F$host%2F"
        assertEquals("one+two", passwordResetCode(wrapped(action), host))
    }

    @Test fun ignoresOtherActionsProjectsAndMissingOrAmbiguousCodes() {
        for (invalid in listOf(
            "$link?mode=verifyEmail&oobCode=test", "$link?mode=resetPassword",
            "$link?mode=resetPassword&oobCode=a&oobCode=b", "$link?mode=resetPassword&oobCode=%",
            wrapped("https://other.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=example"),
            "http://$host/__/auth/links?mode=resetPassword&oobCode=test",
            "https://$host/other?mode=resetPassword&oobCode=test"
        )) assertNull(passwordResetCode(invalid, host))
    }
}
