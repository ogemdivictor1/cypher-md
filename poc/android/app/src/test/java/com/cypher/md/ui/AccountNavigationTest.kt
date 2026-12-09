package com.cypher.md.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class AccountNavigationTest {
    @Test fun launchRestorationUsesSplashButSubmittingEitherSignedOutFormKeepsItMounted() {
        assertEquals(AccountStage.Startup, AccountNavigation(AccountStage.Startup).checking(sameAccount = false).screen)
        val submitting = AccountNavigation(AccountStage.SignedOut).checking(sameAccount = false)
        assertEquals(AccountStage.SignedOut, submitting.screen)
        assertEquals(AccountStage.Checking, submitting.stage)
        assertEquals(AccountStage.SignedOut, submitting.checking(sameAccount = true).screen)
    }

    @Test fun returningFromVerificationOrCompletingOnboardingRechecksWithoutReplayingTheSplash() {
        for (form in listOf(AccountStage.VerifyEmail, AccountStage.EmailVerified, AccountStage.SetPassword,
                            AccountStage.ConfirmPassword, AccountStage.Problem)) {
            val refreshing = AccountNavigation(form).checking(sameAccount = true)
            assertEquals(form, refreshing.screen)
            assertEquals(AccountStage.Checking, refreshing.stage)
            assertNotEquals(AccountStage.Startup, refreshing.checking(sameAccount = false).screen)
        }
    }

    @Test fun protectedContentAndAnotherAccountsDetailsAreHiddenDuringRevalidation() {
        assertEquals(AccountStage.Checking, AccountNavigation(AccountStage.Ready).checking(sameAccount = true).screen)
        assertEquals(AccountStage.Checking, AccountNavigation(AccountStage.Ready).checking(sameAccount = false).screen)
        assertEquals(AccountStage.Checking, AccountNavigation(AccountStage.EmailVerified).checking(sameAccount = false).screen)
    }
}
