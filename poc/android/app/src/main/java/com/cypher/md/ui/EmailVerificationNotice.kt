package com.cypher.md.ui

/** One-shot UI notice for an observed unverified account. Never used to grant access. */
internal class EmailVerificationNotice(
    private val pendingUid: () -> String?,
    private val save: (String?) -> Unit
) {
    fun awaiting(uid: String) {
        if (pendingUid() != uid) save(uid)
    }

    fun clear() { if (pendingUid() != null) save(null) }

    fun consumeAfterAuthorization(uid: String, passwordSignIn: Boolean): Boolean {
        val pending = pendingUid() ?: return false
        save(null)
        return passwordSignIn && pending == uid
    }
}
