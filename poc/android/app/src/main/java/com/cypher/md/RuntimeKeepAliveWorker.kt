package com.cypher.md

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters

class RuntimeKeepAliveWorker(appContext: Context, params: WorkerParameters) :
    CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        BackgroundScheduler.requestStart(applicationContext)
        BackgroundScheduler.schedule(applicationContext)
        return Result.success()
    }
}
