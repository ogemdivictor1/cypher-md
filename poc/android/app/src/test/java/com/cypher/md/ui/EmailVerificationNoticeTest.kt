package com.cypher.md.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EmailVerificationNoticeTest {
    private var stored: String? = null
    private fun recreate() = EmailVerificationNotice({ stored }, { stored = it })

    @Test fun returningFromMailAfterProcessDeathShowsNoticeOnceForTheSamePasswordAccount() {
        recreate().awaiting("new-user")
        assertTrue(recreate().consumeAfterAuthorization("new-user", passwordSignIn = true))
        assertFalse(recreate().consumeAfterAuthorization("new-user", passwordSignIn = true))
    }

    @Test fun switchingAccountsGoogleSignInAndExplicitLogoutDoNotReplayTheNotice() {
        recreate().awaiting("a")
        assertFalse(recreate().consumeAfterAuthorization("b", passwordSignIn = true))
        assertFalse(recreate().consumeAfterAuthorization("a", passwordSignIn = true))
        recreate().awaiting("a")
        assertFalse(recreate().consumeAfterAuthorization("a", passwordSignIn = false))
        assertFalse(recreate().consumeAfterAuthorization("a", passwordSignIn = true))
        recreate().awaiting("a")
        recreate().clear()
        assertFalse(recreate().consumeAfterAuthorization("a", passwordSignIn = true))
    }
}
