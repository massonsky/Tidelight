package app.tidelight.mobile

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Presentation
import android.app.WallpaperManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.os.Handler
import android.os.Looper
import android.service.wallpaper.WallpaperService
import android.view.SurfaceHolder
import android.view.MotionEvent
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import app.tauri.plugin.Invoke
import org.json.JSONObject

class LiveWallpaper : WallpaperService() {
    companion object {
        internal const val PREFS = "wallpaper"
        internal const val SCENE = "scene"
        private const val PAGE = "https://appassets.androidplatform.net/assets/index.html#android-wallpaper"

        @SuppressLint("SetJavaScriptEnabled")
        internal fun loadScene(view: WebView, onReady: () -> Unit) {
            val loader = WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(view.context.applicationContext))
                .build()
            view.settings.apply {
                javaScriptEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                domStorageEnabled = false
            }
            view.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest) = true
                override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse =
                    loader.shouldInterceptRequest(request.url) ?: WebResourceResponse("text/plain","UTF-8",null)
                override fun onPageFinished(v: WebView, url: String) = onReady()
            }
            view.loadUrl(PAGE)
        }

        fun configure(host: Activity, invoke: Invoke) {
            val args = invoke.getArgs()
            val scene = args.getJSONObject(SCENE)
            host.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(SCENE, scene.toString()).apply()
            if (!args.optBoolean("preview")) {
                invoke.resolve()
                return
            }
            host.runOnUiThread {
                val preview = Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER)
                    .putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT,
                        ComponentName(host, LiveWallpaper::class.java))
                try {
                    if (runCatching { host.startActivity(preview) }.isFailure) {
                        host.startActivity(Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER))
                    }
                    invoke.resolve()
                } catch (e: RuntimeException) {
                    invoke.reject("На устройстве нет системного выбора живых обоев")
                }
            }
        }
    }

    override fun onCreateEngine(): Engine = SceneEngine()

    private inner class SceneEngine : Engine() {
        private val main = Handler(Looper.getMainLooper())
        private val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        private var display: VirtualDisplay? = null
        private var presentation: Presentation? = null
        private var web: WebView? = null
        private var renderPower: RenderPower? = null
        private var ready = false
        private var running = false
        private var media: MediaBridge? = null
        private var lastImage: String? = null
        private var sampling = false
        private var sentAudio = false
        private var generation = 0
        private val onChange = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
            if (running && ready && key == SCENE) applyScene()
        }

        override fun onCreate(holder: SurfaceHolder) {
            super.onCreate(holder)
            setTouchEventsEnabled(true)
            prefs.registerOnSharedPreferenceChangeListener(onChange)
        }

        override fun onSurfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
            super.onSurfaceChanged(holder, format, width, height)
            releaseRenderer()
            if (isVisible) start()
        }

        override fun onTouchEvent(event: MotionEvent) {
            if (!running || !ready) return
            val frame = surfaceHolder.surfaceFrame
            val release = event.actionMasked == MotionEvent.ACTION_UP ||
                event.actionMasked == MotionEvent.ACTION_CANCEL
            val x = if (release) .5f else event.x / frame.width().coerceAtLeast(1)
            val y = if (release) .5f else event.y / frame.height().coerceAtLeast(1)
            web?.evaluateJavascript("window.wallpaperPoint?.($x,$y)", null)
        }

        override fun onOffsetsChanged(xOffset: Float, yOffset: Float, xStep: Float, yStep: Float,
                                      xPixels: Int, yPixels: Int) {
            if (running && ready && xStep > 0f) {
                web?.evaluateJavascript("window.wallpaperPoint?.($xOffset,0.5)", null)
            }
        }

        override fun onVisibilityChanged(visible: Boolean) {
            super.onVisibilityChanged(visible)
            if (visible) start() else stop()
        }

        @SuppressLint("SetJavaScriptEnabled")
        private fun createRenderer() {
            val frame = surfaceHolder.surfaceFrame
            // A private, non-mirroring display lets WebView composite WebGL
            // directly into the system wallpaper surface without screen capture.
            val output = requireNotNull(getSystemService(DisplayManager::class.java)
                .createVirtualDisplay("Tidelight", frame.width(), frame.height(),
                    resources.displayMetrics.densityDpi, surfaceHolder.surface,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION))
            display = output
            val dialog = Presentation(this@LiveWallpaper, output.display,
                android.R.style.Theme_Material_NoActionBar_Fullscreen)
            presentation = dialog
            dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
            val view = WebView(dialog.context)
            web = view
            renderPower = RenderPower(view)
            dialog.setContentView(view)
            dialog.show()
            dialog.window?.setLayout(-1, -1)
            loadScene(view) {
                if (view === web && !ready) {
                    ready = true
                    if (running) resumeRenderer()
                }
            }
        }

        private fun start() {
            if (running || !surfaceHolder.surface.isValid || surfaceHolder.surfaceFrame.isEmpty) return
            running = true
            try {
                if (web == null) createRenderer() else display?.surface = surfaceHolder.surface
                web?.onResume()
                if (ready) resumeRenderer()
            } catch (e: RuntimeException) {
                android.util.Log.w("Tidelight", "Wallpaper surface unavailable", e)
                releaseRenderer()
            }
        }

        private fun resumeRenderer() {
            renderPower?.run()
            web?.evaluateJavascript("window.wallpaperVisible?.(true)", null)
            applyScene()
        }

        private fun applyScene() {
            val scene = prefs.getString(SCENE, null)
            if (scene == null) {
                setSampling(true)
                return
            }
            val visual = JSONObject(scene)
            setSampling(!visual.optBoolean("paused"))
            web?.evaluateJavascript("window.wallpaperSettings?.(JSON.parse(${JSONObject.quote(scene)}))", null)
            // Vinyl and the automatic cycle use the cover even with a fixed palette.
            val coverMode = visual.optInt("mode") == 6 || visual.optInt("scene") in 10..11
            if (coverMode && media == null) {
                media = MediaBridge(applicationContext)
                refreshCover()
            } else if (!coverMode) {
                clearMedia()
            }
        }

        private fun refreshCover() {
            val source = media ?: return
            source.cover { data ->
                main.post {
                    if (!running || media !== source) return@post
                    if (data != lastImage) {
                        lastImage = data
                        web?.evaluateJavascript("window.wallpaperCover?.(${JSONObject.quote(data)})", null)
                    }
                    main.postDelayed({ if (media === source) refreshCover() }, 1800)
                }
            }
        }

        private fun setSampling(enabled: Boolean) {
            if (sampling == enabled) return
            sampling = enabled
            generation++
            main.removeCallbacks(audio)
            if (enabled) audio.run()
        }

        // At most one sample delivery in flight, with no polling at frame
        // rate when the user has not started playback capture.
        private val audio = object : Runnable {
            override fun run() {
                if (!running || !sampling) return
                val frame = PlaybackService.spectrum()
                if (frame == null && !sentAudio) {
                    main.postDelayed(this, 750)
                    return
                }
                sentAudio = frame != null
                val data = frame?.joinToString(",", "[", "]") ?: "null"
                val view = web ?: return
                val epoch = generation
                view.evaluateJavascript("window.wallpaperAudio?.($data)") {
                    if (running && generation == epoch && view === web) main.postDelayed(this, if (renderPower?.conserve == true) 50L else 33L)
                }
            }
        }

        private fun clearMedia() {
            media?.close()
            media = null
            lastImage = null
        }

        private fun stop() {
            if (!running) return
            running = false
            renderPower?.stop()
            setSampling(false)
            main.removeCallbacksAndMessages(null)
            clearMedia()
            web?.evaluateJavascript("window.wallpaperVisible?.(false)", null)
            web?.onPause()
            display?.surface = null
        }

        private fun releaseRenderer() {
            stop()
            ready = false
            presentation?.dismiss()
            presentation = null
            web?.destroy()
            renderPower = null
            web = null
            display?.release()
            display = null
        }

        override fun onSurfaceDestroyed(holder: SurfaceHolder) {
            releaseRenderer()
            super.onSurfaceDestroyed(holder)
        }

        override fun onDestroy() {
            prefs.unregisterOnSharedPreferenceChangeListener(onChange)
            releaseRenderer()
            super.onDestroy()
        }
    }
}
