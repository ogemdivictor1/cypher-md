package com.cypher.md

import android.graphics.Bitmap
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Native media helper for the Node bot. Decodes a short video into:
 *  - a sequence of 512x512 square JPEG frames (sticker animation source)
 *  - the audio track converted to 16-bit PCM inside a WAV file (Opus source)
 *
 * Runs inside the NodeService process. It is intentionally synchronous per
 * request; the bridge dispatches each request on its own thread and the bot
 * only issues one sticker conversion at a time.
 */
object VideoStickerProcessor {
    private const val TAG = "CYPHER-MEDIA"
    private const val MAX_FRAMES = 60
    private const val FRAME_THREADS = 4

    fun process(videoPath: String, outDir: String, maxMs: Long, fps: Int, size: Int): JSONObject {
        val video = File(videoPath)
        if (!video.exists()) throw IllegalArgumentException("video not found: $videoPath")

        val out = File(outDir).apply { mkdirs() }
        out.listFiles()?.forEach { f ->
            if (f.name.startsWith("frame_") || f.name == "audio.wav") f.delete()
        }

        var durationMs = 0L
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(videoPath)
            durationMs = retriever
                .extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                ?.toLongOrNull() ?: 0L
        } catch (t: Throwable) {
            Log.w(TAG, "metadata duration failed: ${t.message}")
        } finally {
            try {
                retriever.release()
            } catch (_: Throwable) {
            }
        }
        if (durationMs <= 0L) durationMs = maxMs
        val effectiveMs = minOf(durationMs, maxMs)
        val safeFps = fps.coerceIn(1, 30)
        val desiredFrames = maxOf(1, ((effectiveMs / 1000.0) * safeFps).toInt())
        val targetFrames = minOf(MAX_FRAMES, desiredFrames)
        val frameIntervalMs = maxOf(1L, effectiveMs / targetFrames)

        Log.i(
            TAG,
            "videoToSticker start durationMs=$durationMs effectiveMs=$effectiveMs " +
                "fps=$safeFps targetFrames=$targetFrames frameIntervalMs=$frameIntervalMs size=$size"
        )

        var framePaths = try {
            extractFramesParallel(videoPath, out, frameIntervalMs, targetFrames, size, FRAME_THREADS)
        } catch (t: Throwable) {
            Log.e(TAG, "parallel frame decode failed: ${t.message}", t)
            JSONArray()
        }
        if (framePaths.length() == 0) {
            Log.w(TAG, "falling back to single-thread frame extraction")
            framePaths = extractFramesByRetriever(videoPath, out, frameIntervalMs, targetFrames, size)
        }
        val saved = framePaths.length()
        if (saved == 0) throw IllegalStateException("no frames decoded from video")
        val frameMs = if (saved > 0) maxOf(1L, effectiveMs / saved) else frameIntervalMs

        val result = JSONObject()
            .put("ok", true)
            .put("frameCount", saved)
            .put("framePaths", framePaths)
            .put("frameMs", frameMs)
            .put("size", size)
            .put("durationMs", effectiveMs)

        val wav = File(out, "audio.wav")
        val audio = try {
            extractAudioToWav(videoPath, wav, effectiveMs)
        } catch (t: Throwable) {
            Log.e(TAG, "audio extract failed: ${t.message}", t)
            null
        }
        if (audio != null) {
            result.put("audioWav", wav.absolutePath)
            result.put("audioSampleRate", audio.first)
            result.put("audioChannels", audio.second)
        } else {
            result.put("audioWav", "")
        }

        Log.i(TAG, "videoToSticker done frames=$saved audio=${audio != null}")
        return result
    }

    private fun extractFramesParallel(
        path: String,
        out: File,
        frameIntervalMs: Long,
        targetFrames: Int,
        size: Int,
        threads: Int
    ): JSONArray {
        val results = arrayOfNulls<File>(targetFrames)
        val workerCount = threads.coerceIn(1, targetFrames)
        val perWorker = (targetFrames + workerCount - 1) / workerCount
        val workers = ArrayList<Thread>(workerCount)
        for (w in 0 until workerCount) {
            val start = w * perWorker
            val end = minOf(targetFrames, start + perWorker)
            if (start >= end) break
            val worker = Thread {
                val retriever = MediaMetadataRetriever()
                try {
                    retriever.setDataSource(path)
                    for (i in start until end) {
                        val tUs = i * frameIntervalMs * 1000L
                        val frame = try {
                            retriever.getFrameAtTime(tUs, MediaMetadataRetriever.OPTION_CLOSEST)
                        } catch (t: Throwable) {
                            Log.w(TAG, "frame extract failed at ${tUs}us: ${t.message}")
                            null
                        } ?: continue
                        try {
                            val scaled = centerCropScaled(frame, size)
                            val file = File(out, String.format("frame_%04d.jpg", i))
                            FileOutputStream(file).use { fos ->
                                scaled.compress(Bitmap.CompressFormat.JPEG, 82, fos)
                            }
                            results[i] = file
                            if (scaled !== frame) scaled.recycle()
                        } catch (t: Throwable) {
                            Log.w(TAG, "frame save failed at ${tUs}us: ${t.message}")
                        } finally {
                            frame.recycle()
                        }
                    }
                } catch (t: Throwable) {
                    Log.e(TAG, "worker frame extraction failed: ${t.message}", t)
                } finally {
                    try {
                        retriever.release()
                    } catch (_: Throwable) {
                    }
                }
            }
            worker.name = "sticker-frame-$w"
            workers.add(worker)
        }
        Log.i(TAG, "parallel frame extraction start workers=$workerCount frames=$targetFrames")
        workers.forEach { it.start() }
        workers.forEach {
            try {
                it.join()
            } catch (_: InterruptedException) {
            }
        }
        val paths = JSONArray()
        for (f in results) {
            if (f != null && f.exists() && f.length() > 0L) paths.put(f.absolutePath)
        }
        Log.i(TAG, "parallel frame extraction done frames=${paths.length()}/$targetFrames")
        return paths
    }

    private fun extractFramesByRetriever(
        path: String,
        out: File,
        frameIntervalMs: Long,
        targetFrames: Int,
        size: Int
    ): JSONArray {
        val paths = JSONArray()
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(path)
            var saved = 0
            for (i in 0 until targetFrames) {
                val tUs = i * frameIntervalMs * 1000L
                val frame = try {
                    retriever.getFrameAtTime(tUs, MediaMetadataRetriever.OPTION_CLOSEST)
                } catch (t: Throwable) {
                    Log.w(TAG, "getFrameAtTime failed at ${tUs}us: ${t.message}")
                    null
                } ?: continue
                val scaled = centerCropScaled(frame, size)
                val file = File(out, String.format("frame_%04d.jpg", saved))
                FileOutputStream(file).use { fos ->
                    scaled.compress(Bitmap.CompressFormat.JPEG, 82, fos)
                }
                paths.put(file.absolutePath)
                saved++
                if (scaled !== frame) scaled.recycle()
                frame.recycle()
            }
        } finally {
            try {
                retriever.release()
            } catch (_: Throwable) {
            }
        }
        return paths
    }

    private fun centerCropScaled(src: Bitmap, size: Int): Bitmap {
        val edge = minOf(src.width, src.height)
        val x = (src.width - edge) / 2
        val y = (src.height - edge) / 2
        val cropped = if (src.width == edge && src.height == edge) {
            src
        } else {
            Bitmap.createBitmap(src, x, y, edge, edge)
        }
        val scaled = Bitmap.createScaledBitmap(cropped, size, size, true)
        if (cropped !== src && cropped !== scaled) cropped.recycle()
        return scaled
    }

    private fun MediaFormat.intOr(key: String, def: Int): Int =
        if (containsKey(key)) {
            try {
                getInteger(key)
            } catch (_: Throwable) {
                def
            }
        } else def

    private fun extractAudioToWav(path: String, out: File, maxMs: Long): Pair<Int, Int>? {
        val extractor = MediaExtractor()
        var decoder: MediaCodec? = null
        try {
            extractor.setDataSource(path)
            var trackIndex = -1
            var format: MediaFormat? = null
            for (i in 0 until extractor.trackCount) {
                val f = extractor.getTrackFormat(i)
                val mime = f.getString(MediaFormat.KEY_MIME) ?: continue
                if (mime.startsWith("audio/")) {
                    trackIndex = i
                    format = f
                    break
                }
            }
            if (trackIndex < 0 || format == null) {
                Log.w(TAG, "no audio track in video")
                return null
            }
            val mediaFormat = format
            extractor.selectTrack(trackIndex)
            val mime = mediaFormat.getString(MediaFormat.KEY_MIME)!!
            Log.i(TAG, "audio track mime=$mime")

            val codec = MediaCodec.createDecoderByType(mime)
            decoder = codec
            codec.configure(mediaFormat, null, null, 0)
            codec.start()

            val pcm = ByteArrayOutputStream()
            var sampleRate = mediaFormat.intOr(MediaFormat.KEY_SAMPLE_RATE, 48000)
            var channels = mediaFormat.intOr(MediaFormat.KEY_CHANNEL_COUNT, 1)
            var pcmEncoding = mediaFormat.intOr(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)

            val info = MediaCodec.BufferInfo()
            var inputDone = false
            var outputDone = false
            val maxPcmBytes = ((maxMs + 250L) * 48000L * 2L * 2L)
                .coerceAtMost(Int.MAX_VALUE.toLong())
                .toInt()

            while (!outputDone) {
                if (!inputDone) {
                    val inIndex = codec.dequeueInputBuffer(10_000)
                    if (inIndex >= 0) {
                        val buf = codec.getInputBuffer(inIndex)
                        if (buf == null) {
                            codec.queueInputBuffer(inIndex, 0, 0, 0, 0)
                        } else {
                            val sz = extractor.readSampleData(buf, 0)
                            if (sz < 0) {
                                codec.queueInputBuffer(
                                    inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM
                                )
                                inputDone = true
                            } else {
                                codec.queueInputBuffer(inIndex, 0, sz, extractor.sampleTime, 0)
                                extractor.advance()
                            }
                        }
                    }
                }

                val outIndex = codec.dequeueOutputBuffer(info, 10_000)
                when {
                    outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val of = codec.outputFormat
                        sampleRate = of.intOr(MediaFormat.KEY_SAMPLE_RATE, sampleRate)
                        channels = of.intOr(MediaFormat.KEY_CHANNEL_COUNT, channels)
                        pcmEncoding = of.intOr(MediaFormat.KEY_PCM_ENCODING, pcmEncoding)
                        Log.i(
                            TAG,
                            "audio out format sampleRate=$sampleRate channels=$channels pcmEncoding=$pcmEncoding"
                        )
                    }

                    outIndex >= 0 -> {
                        if (info.size > 0) {
                            val buf = codec.getOutputBuffer(outIndex)
                            if (buf != null) {
                                buf.position(info.offset)
                                buf.limit(info.offset + info.size)
                                val chunk = ByteArray(info.size)
                                buf.get(chunk)
                                appendAsInt16(pcm, chunk, pcmEncoding)
                            }
                        }
                        codec.releaseOutputBuffer(outIndex, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) {
                            outputDone = true
                        } else if (pcm.size() >= maxPcmBytes) {
                            Log.i(TAG, "audio capped at maxPcmBytes=$maxPcmBytes")
                            outputDone = true
                        }
                    }
                }
            }

            val pcmBytes = pcm.toByteArray()
            if (pcmBytes.isEmpty()) {
                Log.w(TAG, "audio decode produced no PCM")
                return null
            }
            writeWav(out, pcmBytes, sampleRate, channels)
            Log.i(TAG, "audio wav bytes=${pcmBytes.size} sampleRate=$sampleRate channels=$channels")
            return Pair(sampleRate, channels)
        } finally {
            try {
                decoder?.stop()
            } catch (_: Throwable) {
            }
            try {
                decoder?.release()
            } catch (_: Throwable) {
            }
            try {
                extractor.release()
            } catch (_: Throwable) {
            }
        }
    }

    private fun appendAsInt16(sink: ByteArrayOutputStream, chunk: ByteArray, encoding: Int) {
        if (encoding == AudioFormat.ENCODING_PCM_FLOAT) {
            val fb = ByteBuffer.wrap(chunk).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            val out = ByteArray(fb.remaining() * 2)
            val ob = ByteBuffer.wrap(out).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
            while (fb.hasRemaining()) {
                val sample = fb.get().coerceIn(-1f, 1f)
                ob.put((sample * 32767f).toInt().toShort())
            }
            sink.write(out)
        } else {
            sink.write(chunk)
        }
    }

    private fun writeWav(out: File, pcm: ByteArray, sampleRate: Int, channels: Int) {
        val dataLen = pcm.size
        val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
        header.put("RIFF".toByteArray(Charsets.US_ASCII))
        header.putInt(36 + dataLen)
        header.put("WAVE".toByteArray(Charsets.US_ASCII))
        header.put("fmt ".toByteArray(Charsets.US_ASCII))
        header.putInt(16)
        header.putShort(1.toShort())
        header.putShort(channels.toShort())
        header.putInt(sampleRate)
        header.putInt(sampleRate * channels * 2)
        header.putShort((channels * 2).toShort())
        header.putShort(16.toShort())
        header.put("data".toByteArray(Charsets.US_ASCII))
        header.putInt(dataLen)
        FileOutputStream(out).use { fos ->
            fos.write(header.array())
            fos.write(pcm)
        }
    }
}
