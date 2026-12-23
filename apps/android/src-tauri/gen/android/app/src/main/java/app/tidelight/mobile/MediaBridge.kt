package app.tidelight.mobile

import android.app.Activity
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Base64
import app.tauri.plugin.Invoke
import java.io.ByteArrayOutputStream
import java.util.UUID

// Android accepts an enabled listener as the caller of getActiveSessions.
// No notification data is needed or inspected.
class SessionAccess : NotificationListenerService()

class MediaBridge(private val host: Context) {
    private val listener = ComponentName(host, SessionAccess::class.java)
    private val manager = host.getSystemService(MediaSessionManager::class.java)
    private val access get() = host.getSystemService(NotificationManager::class.java)
        .isNotificationListenerAccessGranted(listener)
    private val thread = HandlerThread("Tidelight sessions").apply { start() }
    private val worker = Handler(thread.looper)
    private var current: MediaController? = null
    private var sessionId = ""
    private var key = ""
    private var identity = emptyList<Any?>()
    private var metadata: MediaMetadata? = null
    private var art = ""
    private var artId = ""
    private var dirty = true
    private val callback = object : MediaController.Callback() {
        override fun onMetadataChanged(value: MediaMetadata?) { dirty = true }
        override fun onSessionDestroyed() { dirty = true }
    }

    fun openSettings(host: Activity, invoke: Invoke) {
        host.runOnUiThread {
            val detail = if (Build.VERSION.SDK_INT >= 30) {
                Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                    .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listener.flattenToString())
            } else null
            try {
                if (detail == null || runCatching { host.startActivity(detail) }.isFailure) {
                    host.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                }
                invoke.resolve()
            } catch (e: RuntimeException) {
                invoke.reject("Откройте доступ к уведомлениям для Tidelight в настройках Android")
            }
        }
    }

    // All controller state and artwork decoding stay on the same worker.
    private fun select(controller: MediaController?) {
        if (controller?.sessionToken == current?.sessionToken) return
        current?.unregisterCallback(callback)
        current = controller
        sessionId = UUID.randomUUID().toString()
        key = ""
        identity = emptyList()
        metadata = null
        art = ""
        artId = ""
        dirty = true
        controller?.registerCallback(callback, worker)
    }

    private fun active(): MediaController? {
        val sessions = manager.getActiveSessions(listener)
        // Keep Android's priority order within a playback state.
        val best = sessions.minByOrNull {
            when (it.playbackState?.state) {
                PlaybackState.STATE_PLAYING -> 0
                PlaybackState.STATE_BUFFERING, PlaybackState.STATE_CONNECTING -> 1
                PlaybackState.STATE_PAUSED -> 2
                else -> 3
            }
        }
        select(best)
        return current
    }

    private fun artwork(meta: MediaMetadata?): String {
        if (meta == null) return ""
        return runCatching {
            val description = meta.description
            val original = description.iconBitmap ?: run {
                val uri = description.iconUri ?: return ""
                if (uri.scheme != "content" && uri.scheme != "android.resource") return ""
                val source = ImageDecoder.createSource(host.contentResolver, uri)
                ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                    decoder.setTargetSampleSize((maxOf(info.size.width, info.size.height) / 256).coerceAtLeast(1))
                }
            }
            val ratio = minOf(1.0, 256.0 / maxOf(original.width, original.height))
            val cover = Bitmap.createScaledBitmap(original,
                (original.width * ratio).toInt().coerceAtLeast(1),
                (original.height * ratio).toInt().coerceAtLeast(1), true)
            val bytes = ByteArrayOutputStream()
            if (!cover.compress(Bitmap.CompressFormat.JPEG, 86, bytes)) return ""
            "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
        }.getOrDefault("")
    }

    private fun trackIdentity(meta: MediaMetadata?) = listOf(
        meta?.description?.mediaId, meta?.description?.title?.toString(),
        meta?.description?.subtitle?.toString(), meta?.getString(MediaMetadata.METADATA_KEY_ALBUM),
        meta?.getLong(MediaMetadata.METADATA_KEY_DURATION)
    )

    private fun updateMetadata(controller: MediaController) {
        if (!dirty) return
        val next = controller.metadata
        val nextIdentity = trackIdentity(next)
        if (nextIdentity != identity) {
            identity = nextIdentity
            key = UUID.randomUUID().toString()
        }
        metadata = next
        val image = artwork(next)
        if (image != art) {
            art = image
            artId = if (art.isEmpty()) "" else UUID.randomUUID().toString()
        }
        dirty = false
    }

    private fun controls(state: PlaybackState?): Map<String, Boolean> {
        val flags = state?.actions ?: 0L
        fun has(mask: Long) = flags and mask != 0L
        return mapOf(
            "play" to has(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PLAY_PAUSE),
            "pause" to has(PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE),
            "next" to has(PlaybackState.ACTION_SKIP_TO_NEXT),
            "previous" to has(PlaybackState.ACTION_SKIP_TO_PREVIOUS),
            "seek" to has(PlaybackState.ACTION_SEEK_TO)
        )
    }

    private fun track(controller: MediaController, knownArt: String): Map<String, Any?> {
        updateMetadata(controller)
        val meta = metadata
        val info = meta?.description
        val state = controller.playbackState
        val playing = state?.state == PlaybackState.STATE_PLAYING
        val duration = meta?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.takeIf { it > 0 }
        val position = state?.position?.takeIf { it >= 0 }?.let {
            val elapsed = if (playing && state.lastPositionUpdateTime > 0)
                (SystemClock.elapsedRealtime() - state.lastPositionUpdateTime).coerceAtLeast(0) else 0L
            (it + (elapsed * state.playbackSpeed).toLong()).coerceIn(0L, duration ?: Long.MAX_VALUE)
        }
        val pkg = controller.packageName
        val name = runCatching {
            host.packageManager.getApplicationInfo(pkg, 0).loadLabel(host.packageManager).toString()
        }.getOrDefault(pkg)
        return mapOf(
            "id" to sessionId, "transportKey" to key, "app" to pkg, "player" to name,
            "title" to (meta?.getString(MediaMetadata.METADATA_KEY_TITLE) ?: info?.title?.toString() ?: name),
            "artist" to (meta?.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: info?.subtitle?.toString()),
            "album" to meta?.getString(MediaMetadata.METADATA_KEY_ALBUM),
            "url" to info?.mediaUri?.toString()?.takeIf { it.startsWith("https://") },
            "playing" to playing, "controls" to controls(state),
            "duration" to duration?.div(1000.0), "position" to position?.div(1000.0),
            "artId" to artId, "art" to art.takeIf { it.isNotEmpty() && artId != knownArt },
            "metadata" to mapOf("Приложение" to pkg, "Жанр" to meta?.getString(MediaMetadata.METADATA_KEY_GENRE))
        )
    }

    // Wallpaper needs only the image. Keep metadata and controls in the app.
    fun cover(callback: (String) -> Unit) {
        worker.post {
            val image = runCatching {
                if (access) active()?.let { updateMetadata(it); art }
                else { select(null); null }
            }.getOrNull()
            callback(image.orEmpty())
        }
    }

    fun snapshot(invoke: Invoke) {
        worker.post {
            try {
                if (!access) {
                    select(null)
                    invoke.resolveObject(mapOf("access" to false))
                } else {
                    val known = invoke.getArgs().optString("knownArt")
                    val song = active()?.let { track(it, known) }
                    invoke.resolveObject(mapOf("access" to true, "track" to song))
                }
            } catch (e: Exception) {
                select(null)
                invoke.reject("Не удалось получить данные плеера")
            }
        }
    }

    fun control(invoke: Invoke) {
        worker.post {
            try {
                val args = invoke.getArgs()
                val controller = if (access) active() else null
                if (controller == null || args.getString("id") != sessionId ||
                    args.getString("key") != key || identity != trackIdentity(controller.metadata)) {
                    dirty = true
                    invoke.reject("Трек уже сменился")
                    return@post
                }
                val action = args.getString("action")
                require(controls(controller.playbackState)[action] == true)
                val transport = controller.transportControls
                when (action) {
                    "play" -> transport.play()
                    "pause" -> transport.pause()
                    "next" -> transport.skipToNext()
                    "previous" -> transport.skipToPrevious()
                    "seek" -> {
                        val end = requireNotNull(metadata).getLong(MediaMetadata.METADATA_KEY_DURATION)
                        val seconds = args.getDouble("position")
                        require(seconds.isFinite() && end > 0)
                        transport.seekTo((seconds * 1000).toLong().coerceIn(0L, end))
                    }
                }
                invoke.resolve()
            } catch (e: Exception) {
                invoke.reject("Плеер не поддерживает эту команду")
            }
        }
    }

    fun close() {
        worker.post { select(null) }
        thread.quitSafely()
    }
}
