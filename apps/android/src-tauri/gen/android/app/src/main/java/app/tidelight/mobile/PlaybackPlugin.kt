package app.tidelight.mobile

import android.Manifest
import android.content.ContentValues
import android.provider.MediaStore
import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjectionManager
import androidx.activity.result.ActivityResult
import app.tauri.PermissionState
import app.tauri.annotation.*
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@TauriPlugin(permissions = [
    Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "audio")
])
class PlaybackPlugin(private val host: Activity) : Plugin(host) {
    private val media = MediaBridge(host)

    private val documents = java.util.concurrent.Executors.newSingleThreadExecutor()

    @Command
    fun importPreset(invoke: Invoke) = pickDocument(invoke, "onPreset")

    @Command
    fun importLyrics(invoke: Invoke) = pickDocument(invoke, "onLyrics")

    private fun pickDocument(invoke: Invoke, callback: String) {
        // Providers can report .tidelight and .lrc as generic binary files.
        // Validate the selected content without requesting storage access.
        val picker = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        try {
            startActivityForResult(invoke, picker, callback)
        } catch (_: RuntimeException) {
            invoke.reject("Не удалось открыть выбор документа")
        }
    }

    @ActivityCallback
    fun onPreset(invoke: Invoke, result: ActivityResult) =
        readDocument(invoke, result, Utf8Document.PRESET)

    @ActivityCallback
    fun onLyrics(invoke: Invoke, result: ActivityResult) =
        readDocument(invoke, result, Utf8Document.LYRICS)

    private fun readDocument(invoke: Invoke, result: ActivityResult, limit: Int) {
        if (result.resultCode == Activity.RESULT_CANCELED) {
            invoke.resolveObject(mapOf("cancelled" to true))
            return
        }
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null || uri.scheme != "content") {
            invoke.reject("Не удалось получить документ")
            return
        }
        documents.execute {
            try {
                val text = checkNotNull(host.contentResolver.openInputStream(uri)).use { Utf8Document.read(it, limit) }
                invoke.resolveObject(mapOf("data" to text))
            } catch (_: Utf8Document.TooLarge) {
                invoke.reject("Максимальный размер файла ${limit / 1024} КБ")
            } catch (_: Exception) {
                invoke.reject("Не удалось прочитать документ UTF-8")
            }
        }
    }

    @Command
    fun exportPreset(invoke: Invoke) {
        val data = invoke.getArgs().getString("data")
        documents.execute { savePreset(invoke, data) }
    }

    private fun savePreset(invoke: Invoke, data: String) {
        val name = "Tidelight-${System.currentTimeMillis()}.tidelight"
        val resolver = host.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        try {
            val uri = checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
            try {
                checkNotNull(resolver.openOutputStream(uri)).use { it.write(data.toByteArray()) }
                values.clear()
                values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                check(resolver.update(uri, values, null, null) > 0)
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }
            val actual = runCatching {
                resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                }
            }.getOrNull()
            invoke.resolveObject(mapOf("name" to (actual ?: name)))
        } catch (_: Exception) {
            invoke.reject("Не удалось записать пресет в Загрузки")
        }
    }

    @Command
    fun wallpaperScene(invoke: Invoke) = LiveWallpaper.configure(host, invoke)

    @Command
    fun dreamSettings(invoke: Invoke) {
        host.runOnUiThread {
            try {
                host.startActivity(Intent(android.provider.Settings.ACTION_DREAM_SETTINGS))
                invoke.resolve()
            } catch (_: RuntimeException) {
                invoke.reject("Системный выбор заставки недоступен")
            }
        }
    }

    @Command
    fun mediaAccess(invoke: Invoke) = media.openSettings(host, invoke)

    @Command
    fun mediaSessions(invoke: Invoke) = media.snapshot(invoke)

    @Command
    fun mediaControl(invoke: Invoke) = media.control(invoke)

    override fun onDestroy(activity: androidx.appcompat.app.AppCompatActivity) {
        documents.shutdownNow()
        media.close()
    }

    @Command
    fun startCapture(invoke: Invoke) {
        if (getPermissionState("audio") == PermissionState.GRANTED) {
            requestProjection(invoke)
        } else {
            requestPermissionForAlias("audio", invoke, "requestProjection")
        }
    }

    @PermissionCallback
    fun requestProjection(invoke: Invoke) {
        if (getPermissionState("audio") != PermissionState.GRANTED) {
            invoke.reject("Android не разрешил доступ к звуку")
            return
        }
        try {
            val manager = host.getSystemService(MediaProjectionManager::class.java)
            startActivityForResult(invoke, manager.createScreenCaptureIntent(), "onProjection")
        } catch (_: RuntimeException) {
            invoke.reject("Не удалось запросить доступ к звуку")
        }
    }

    @ActivityCallback
    fun onProjection(invoke: Invoke, result: ActivityResult) {
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            invoke.reject("Захват отменён")
            return
        }
        host.runOnUiThread {
            val capture = PlaybackService.capture
            val main = android.os.Handler(android.os.Looper.getMainLooper())
            val id = capture.begin { error ->
                main.removeCallbacksAndMessages(null)
                if (error == null) invoke.resolve() else invoke.reject(error)
            }
            if (id == 0L) {
                invoke.reject("Захват уже запущен или останавливается")
                return@runOnUiThread
            }
            main.postDelayed({
                if (capture.waiting(id)) capture.finish(id, "Истекло время подключения звука")
            }, 10000)
            try {
                checkNotNull(host.startForegroundService(Intent(host, PlaybackService::class.java)
                    .putExtra("request", id)
                    .putExtra("projection", data)
                    .putExtra("rate", invoke.getArgs().getInt("rate"))
                    .putExtra("hop", invoke.getArgs().getInt("hop"))))
            } catch (_: RuntimeException) {
                capture.finish(id, "Не удалось запустить захват")
            }
        }
    }

    @Command
    fun captureStatus(invoke: Invoke) {
        host.runOnUiThread {
            val capture = PlaybackService.capture
            invoke.resolveObject(mapOf("active" to capture.running(), "starting" to capture.starting()))
        }
    }

    @Command
    fun stopCapture(invoke: Invoke) {
        host.runOnUiThread {
            PlaybackService.capture.cancelStart("Захват отменён")
            try {
                host.stopService(Intent(host, PlaybackService::class.java))
                invoke.resolve()
            } catch (_: RuntimeException) {
                invoke.reject("Не удалось остановить захват")
            }
        }
    }
}
