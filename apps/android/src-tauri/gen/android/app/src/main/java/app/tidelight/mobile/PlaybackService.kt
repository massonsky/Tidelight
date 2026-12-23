package app.tidelight.mobile

import android.annotation.SuppressLint
import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.*
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.Looper
import kotlin.concurrent.thread

class PlaybackService : Service() {
    companion object {
        // Read the live analyzer only while the consented service is running.
        private var instance: PlaybackService? = null
        fun spectrum(): FloatArray? = instance?.wallpaperSpectrum()
    }
    private external fun wallpaperSpectrum(): FloatArray
    private external fun samples(pcm: FloatArray)
    private external fun finished(reason: String)

    private val main = Handler(Looper.getMainLooper())
    private var projection: MediaProjection? = null
    private var recorder: AudioRecord? = null
    private var reader: Thread? = null
    @Volatile private var reading = false
    private var reason = "Захват остановлен"

    override fun onBind(intent: Intent?) = null

    private fun showNotification() {
        val channel = "playback"
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(channel, "Визуализация звука", NotificationManager.IMPORTANCE_LOW))
        val stop = PendingIntent.getService(this, 0,
            Intent(this, PlaybackService::class.java).setAction("stop"),
            PendingIntent.FLAG_IMMUTABLE)
        val notification = Notification.Builder(this, channel)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("Tidelight")
            .setContentText("Визуализация звука приложений")
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Остановить", stop).build())
            .build()
        startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
    }

    @Suppress("DEPRECATION")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "stop") {
            stopSelf()
            return START_NOT_STICKY
        }
        if (projection != null) return START_NOT_STICKY
        try {
            showNotification()
            val data = requireNotNull(requireNotNull(intent).getParcelableExtra<Intent>("projection"))
            val manager = getSystemService(MediaProjectionManager::class.java)
            val session = requireNotNull(manager.getMediaProjection(Activity.RESULT_OK, data))
            projection = session
            session.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() { stopSelf() }
            }, main)
            startReader(session, intent.getIntExtra("rate", 0), intent.getIntExtra("hop", 0))
        } catch (e: RuntimeException) {
            reason = "Не удалось подключить звук. Повторите попытку."
            stopSelf()
        }
        return START_NOT_STICKY
    }

    // Permission is checked by PlaybackPlugin before the system consent prompt.
    @SuppressLint("MissingPermission")
    private fun startReader(session: MediaProjection, rate: Int, frames: Int) {
        require(rate > 0 && frames > 0)
        val capture = AudioPlaybackCaptureConfiguration.Builder(session)
            .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
            .addMatchingUsage(AudioAttributes.USAGE_GAME)
            .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
            .build()
        val format = AudioFormat.Builder().setSampleRate(rate)
            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
            .setEncoding(AudioFormat.ENCODING_PCM_FLOAT).build()
        val input = AudioRecord.Builder().setAudioFormat(format)
            .setAudioPlaybackCaptureConfig(capture).build()
        recorder = input
        input.startRecording()
        check(input.recordingState == AudioRecord.RECORDSTATE_RECORDING)
        instance = this
        reading = true
        reader = thread(name = "Tidelight PCM") {
            val hop = FloatArray(frames)
            var offset = 0
            try {
                while (reading) {
                    val count = input.read(hop, offset, hop.size - offset, AudioRecord.READ_BLOCKING)
                    if (count <= 0) break
                    offset += count
                    if (offset == hop.size) {
                        samples(hop)
                        offset = 0
                    }
                }
            } catch (_: IllegalStateException) {
                // Revoking the projection can interrupt an in-flight read.
            } finally {
                main.post { if (reading) stopSelf() }
            }
        }
    }

    override fun onDestroy() {
        instance = null
        reading = false
        runCatching { recorder?.stop() }
        reader?.join(500)
        recorder?.release()
        projection?.stop()
        finished(reason)
        super.onDestroy()
    }
}
