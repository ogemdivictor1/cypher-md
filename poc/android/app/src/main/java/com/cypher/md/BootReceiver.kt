package com.cypher.md

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            action == "android.intent.action.QUICKBOOT_POWERON"
        ) {
            Log.i("CYPHER-BG", "boot action=$action")
            // BOOT_COMPLETED / MY_PACKAGE_REPLACED are FGS-start exemptions on
            // Android 12+, so start the runtime directly instead of waiting for
            // WorkManager (which can be deferred or rejected from background).
            val started = BackgroundScheduler.requestStart(context)
            Log.i("CYPHER-BG", "boot direct start requested=$started")
            BackgroundScheduler.schedule(context)
            BackgroundScheduler.enqueueImmediate(context)
        }
    }
}
