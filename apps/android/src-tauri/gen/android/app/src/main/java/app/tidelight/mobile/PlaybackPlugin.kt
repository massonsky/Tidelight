package app.tidelight.mobile

import android.Manifest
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

    @Command
    fun wallpaperScene(invoke: Invoke) = LiveWallpaper.configure(host, invoke)

    @Command
    fun mediaAccess(invoke: Invoke) = media.openSettings(host, invoke)

    @Command
    fun mediaSessions(invoke: Invoke) = media.snapshot(invoke)

    @Command
    fun mediaControl(invoke: Invoke) = media.control(invoke)

    override fun onDestroy(activity: androidx.appcompat.app.AppCompatActivity) {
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
        val manager = host.getSystemService(MediaProjectionManager::class.java)
        startActivityForResult(invoke, manager.createScreenCaptureIntent(), "onProjection")
    }

    @ActivityCallback
    fun onProjection(invoke: Invoke, result: ActivityResult) {
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            invoke.reject("Захват отменён")
            return
        }
        try {
            host.startForegroundService(Intent(host, PlaybackService::class.java)
                .putExtra("projection", data)
                .putExtra("rate", invoke.getArgs().getInt("rate"))
                .putExtra("hop", invoke.getArgs().getInt("hop")))
            invoke.resolve()
        } catch (e: RuntimeException) {
            invoke.reject("Не удалось запустить захват", e)
        }
    }

    @Command
    fun stopCapture(invoke: Invoke) {
        host.stopService(Intent(host, PlaybackService::class.java))
        invoke.resolve()
    }
}
