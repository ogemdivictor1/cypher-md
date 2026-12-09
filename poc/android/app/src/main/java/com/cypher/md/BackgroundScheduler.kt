package com.cypher.md

import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.cypher.md.auth.AccountBackend
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/**
 * Keeps the Node runtime alive across process death, reboots and OEM battery managers.
 * WorkManager re-checks entitlement and restarts [NodeService] without a UI.
 */
object BackgroundScheduler {
    private const val TAG = "CYPHER-BG"
    private const val PERIODIC = "cypher-runtime-periodic"
    private const val IMMEDIATE = "cypher-runtime-immediate"

    fun schedule(context: Context) {
        try {
            val request = PeriodicWorkRequestBuilder<RuntimeKeepAliveWorker>(15, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
            Log.i(TAG, "periodic work scheduled (15m)")
        } catch (t: Throwable) {
            Log.e(TAG, "periodic schedule failed", t)
        }
    }

    fun enqueueImmediate(context: Context) {
        try {
            val request = OneTimeWorkRequestBuilder<RuntimeKeepAliveWorker>().build()
            WorkManager.getInstance(context).enqueueUniqueWork(IMMEDIATE, ExistingWorkPolicy.REPLACE, request)
            Log.i(TAG, "immediate work enqueued")
        } catch (t: Throwable) {
            Log.e(TAG, "immediate enqueue failed", t)
        }
    }

    fun requestStart(context: Context): Boolean {
        // This only admits the service to its online authorization check. No cached expiry grants access.
        val user = AccountBackend.get(context)?.auth?.currentUser ?: return false
        if (user.providerData.none { it.providerId == "password" }) return false
        return try {
            val intent = Intent(context, NodeService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
            Log.i(TAG, "runtime authorization requested")
            true
        } catch (t: Throwable) {
            Log.e(TAG, "runtime start failed (background FGS restricted?)", t)
            false
        }
    }
}
