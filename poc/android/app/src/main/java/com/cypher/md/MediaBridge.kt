package com.cypher.md

import android.util.Log
import org.json.JSONObject
import java.io.BufferedReader
import java.io.IOException
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket

/**
 * Minimal line-delimited JSON bridge on 127.0.0.1 so the Node runtime can ask
 * the Android side to do media work (video decode, PCM extraction) that is not
 * possible from nodejs-mobile.
 *
 * Protocol: one UTF-8 JSON line in, one UTF-8 JSON line out.
 * Request:  {"action":"videoToSticker","video":"/abs","outDir":"/abs","maxMs":6500,"fps":10,"size":512}
 * Response: {"ok":true,"framePaths":[...],"frameMs":100,"audioWav":"/abs", ...}
 */
object MediaBridge {
    private const val TAG = "CYPHER-MEDIA"
    const val DEFAULT_PORT = 10081

    @Volatile
    private var running = false

    fun start(port: Int = DEFAULT_PORT) {
        if (running) return
        running = true
        Thread({
            var server: ServerSocket? = null
            try {
                server = ServerSocket(port, 16, InetAddress.getByName("127.0.0.1"))
                Log.i(TAG, "bridge listening 127.0.0.1:$port")
                while (running) {
                    val socket = try {
                        server.accept()
                    } catch (t: Throwable) {
                        Log.w(TAG, "bridge accept stopped: ${t.message}")
                        break
                    }
                    Thread({ handle(socket) }, "media-bridge-conn").start()
                }
            } catch (t: Throwable) {
                Log.e(TAG, "bridge server failed: ${t.message}", t)
                running = false
            } finally {
                try {
                    server?.close()
                } catch (_: Throwable) {
                }
            }
        }, "media-bridge").start()
    }

    fun stop() {
        running = false
    }

    private fun handle(socket: Socket) {
        socket.use { s ->
            try {
                val reader = BufferedReader(InputStreamReader(s.getInputStream(), Charsets.UTF_8))
                val line = reader.readLine() ?: return@use
                Log.i(TAG, "bridge request chars=${line.length}")
                val res = try {
                    dispatch(JSONObject(line))
                } catch (t: Throwable) {
                    Log.e(TAG, "bridge action failed: ${t.message}", t)
                    JSONObject().put("ok", false).put("error", t.message ?: t.toString())
                }
                val bytes = (res.toString() + "\n").toByteArray(Charsets.UTF_8)
                val out = s.getOutputStream()
                out.write(bytes)
                out.flush()
            } catch (e: IOException) {
                Log.e(TAG, "bridge io error: ${e.message}", e)
            }
        }
    }

    private fun dispatch(req: JSONObject): JSONObject {
        val action = req.optString("action")
        return when (action) {
            "videoToSticker" -> VideoStickerProcessor.process(
                req.getString("video"),
                req.getString("outDir"),
                req.optLong("maxMs", 6500L),
                req.optInt("fps", 10),
                req.optInt("size", 512)
            )

            "ping" -> JSONObject().put("ok", true).put("pong", true)
            else -> JSONObject().put("ok", false).put("error", "unknown action: $action")
        }
    }
}
