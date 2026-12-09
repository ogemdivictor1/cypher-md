package com.cypher.md.auth

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Binder
import android.os.Bundle
import android.os.Process

/** Private IPC to the main-process Firebase session; never use multiprocess SharedPreferences for auth. */
class RuntimeAccessProvider : ContentProvider() {
    override fun onCreate() = true
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
        check(Binder.getCallingUid() == Process.myUid() && method == "check")
        val grant = try { AccountBackend.get(requireNotNull(context))?.runtimeGrant() }
        catch (e: Exception) { authFailure("Runtime authorization", e); null }
        return Bundle().apply {
            if (grant != null) { putString("account", accountHash(grant.uid)); putLong("expiry", grant.expiresAt) }
        }
    }
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0

    companion object {
        fun check(context: Context): Bundle? = context.contentResolver.call(Uri.parse("content://${context.packageName}.runtime-access"), "check", null, null)
    }
}
