package expo.modules.keepalive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/**
 * Holds the app in the foreground while repos are being deleted, so Android doesn't freeze the JS thread
 * when the user leaves the app. Shows an ongoing progress notification and keeps the CPU awake.
 */
class KeepAliveService : Service() {
  companion object {
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_PROGRESS = "progress"
    const val EXTRA_MAX = "max"
    private const val CHANNEL = "ghrr_progress"
    private const val NOTIFICATION_ID = 4201
    // Long enough for any real run; the wake lock lets go on its own if the service never stops.
    private const val WAKE_LOCK_MS = 60 * 60 * 1000L

    @Volatile private var running = false

    private fun ensureChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = context.getSystemService(NotificationManager::class.java)
      if (nm.getNotificationChannel(CHANNEL) == null) {
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Delete progress", NotificationManager.IMPORTANCE_LOW))
      }
    }

    fun build(context: Context, title: String, text: String, progress: Int, max: Int): Notification {
      ensureChannel(context)
      val builder =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(context, CHANNEL)
        else @Suppress("DEPRECATION") Notification.Builder(context)
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val tap = launch?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      }
      return builder
        .setSmallIcon(android.R.drawable.stat_sys_upload)
        .setContentTitle(title)
        .setContentText(text)
        .setProgress(max, progress, max <= 0)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(tap)
        .build()
    }

    fun notify(context: Context, title: String, text: String, progress: Int, max: Int) {
      if (!running) return
      context.getSystemService(NotificationManager::class.java)
        .notify(NOTIFICATION_ID, build(context, title, text, progress, max))
    }
  }

  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val n = build(
      this,
      intent?.getStringExtra(EXTRA_TITLE) ?: "Deleting repos",
      intent?.getStringExtra(EXTRA_TEXT) ?: "",
      intent?.getIntExtra(EXTRA_PROGRESS, 0) ?: 0,
      intent?.getIntExtra(EXTRA_MAX, 0) ?: 0,
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(NOTIFICATION_ID, n)
    }
    running = true
    if (wakeLock == null) {
      wakeLock = getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ghrr:delete")
        .apply { acquire(WAKE_LOCK_MS) }
    }
    // If Android kills the process, the JS run is gone too, so don't restart an empty service.
    return START_NOT_STICKY
  }

  // Android 15 caps dataSync services; stop cleanly instead of crashing when the cap hits.
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    running = false
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    stopForeground(STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }
}
