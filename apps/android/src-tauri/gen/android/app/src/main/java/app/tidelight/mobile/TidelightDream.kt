package app.tidelight.mobile

import android.service.dreams.DreamService
import android.view.ViewGroup
import android.webkit.WebView
import org.json.JSONObject

// Android owns activation, dismissal and display brightness. No MediaProjection
// request, media metadata, desktop controls or Tauri IPC on the idle display.
class TidelightDream : DreamService() {
    private var web: WebView? = null
    private var power: RenderPower? = null
    private var ready = false
    private var running = false
    private var sent = false
    private var epoch = 0

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = false
        isFullscreen = true
        isScreenBright = false
        val view = WebView(this)
        web = view
        power = RenderPower(view)
        setContentView(view)
        LiveWallpaper.loadScene(view) {
            if (web === view && !ready) {
                ready = true
                if (running) resumeScene()
            }
        }
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        running = true
        if (ready) resumeScene()
    }

    private fun resumeScene() {
        val view = web ?: return
        view.onResume()
        power?.run()
        val raw = getSharedPreferences(LiveWallpaper.PREFS, MODE_PRIVATE)
            .getString(LiveWallpaper.SCENE, null)
        if (raw != null) {
            val scene = runCatching { JSONObject(raw).put("paused", false).toString() }.getOrNull()
            if (scene != null) {
                view.evaluateJavascript("window.wallpaperSettings?.(JSON.parse(${JSONObject.quote(scene)}))", null)
            }
        }
        view.evaluateJavascript("window.wallpaperVisible?.(true)", null)
        sample.run()
    }

    private val sample = object : Runnable {
        override fun run() {
            val view = web ?: return
            if (!running) return
            val frame = PlaybackService.spectrum()
            if (frame == null && !sent) {
                view.postDelayed(this, 1000L)
                return
            }
            sent = frame != null
            val current = epoch
            val data = frame?.joinToString(",", "[", "]") ?: "null"
            view.evaluateJavascript("window.wallpaperAudio?.($data)") {
                if (running && epoch == current && web === view)
                    view.postDelayed(this, if (power?.conserve == true) 66L else 33L)
            }
        }
    }

    private fun stopScene() {
        running = false
        epoch++
        power?.stop()
        web?.removeCallbacks(sample)
        web?.evaluateJavascript("window.wallpaperVisible?.(false)", null)
        web?.onPause()
    }

    override fun onDreamingStopped() {
        stopScene()
        super.onDreamingStopped()
    }

    override fun onDetachedFromWindow() {
        stopScene()
        ready = false
        val view = web
        web = null
        power = null
        (view?.parent as? ViewGroup)?.removeView(view)
        view?.destroy()
        super.onDetachedFromWindow()
    }
}
