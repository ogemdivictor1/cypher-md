package com.cypher.md.ui

enum class AccountStage { Startup, Checking, SignedOut, VerifyEmail, EmailVerified, SetPassword, ConfirmPassword, Ready, Problem }

/** The visible form can stay mounted during a check, but the session is not Ready until it succeeds. */
internal data class AccountNavigation(val stage: AccountStage, val screen: AccountStage = stage) {
    fun checking(sameAccount: Boolean): AccountNavigation {
        if (stage == AccountStage.Startup) return this
        val pendingScreen = when {
            screen == AccountStage.SignedOut -> AccountStage.SignedOut
            !sameAccount || screen == AccountStage.Ready -> AccountStage.Checking
            else -> screen
        }
        return AccountNavigation(AccountStage.Checking, pendingScreen)
    }
}
