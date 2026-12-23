package app.tidelight.mobile

import android.os.PowerManager
import android.webkit.WebView

// The activity and the standalone wallpaper have independent lifetimes.
// Only sample power state while the corresponding surface is visible.
class RenderPower(private val view: WebView) : Runnable {
    private val power = view.context.getSystemService(PowerManager::class.java)
    var conserve = false
        private set

    override fun run() {
        view.removeCallbacks(this)
        conserve = power.isPowerSaveMode ||
            power.currentThermalStatus >= PowerManager.THERMAL_STATUS_MODERATE
        // Repeat after navigation too: the first sample can precede page load.
        view.evaluateJavascript("window.tidelightConserve = $conserve", null)
        view.postDelayed(this, 5000)
    }

    fun stop() {
        view.removeCallbacks(this)
    }
}
