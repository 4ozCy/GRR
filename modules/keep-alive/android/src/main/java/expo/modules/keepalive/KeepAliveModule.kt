package expo.modules.keepalive

import android.content.Intent
import android.os.Build
import android.os.PowerManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class KeepAliveModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("KeepAlive")

    // Call while the app is in the foreground: Android 12+ refuses to start a foreground service from the background.
    Function("start") { title: String, text: String, progress: Int, max: Int ->
      val intent = Intent(context, KeepAliveService::class.java)
        .putExtra(KeepAliveService.EXTRA_TITLE, title)
        .putExtra(KeepAliveService.EXTRA_TEXT, text)
        .putExtra(KeepAliveService.EXTRA_PROGRESS, progress)
        .putExtra(KeepAliveService.EXTRA_MAX, max)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
    }

    // Updates the running service's notification in place. Safe from the background.
    Function("update") { title: String, text: String, progress: Int, max: Int ->
      KeepAliveService.notify(context, title, text, progress, max)
    }

    Function("stop") {
      context.stopService(Intent(context, KeepAliveService::class.java))
    }

    // True when the user has set the app to unrestricted battery use, so Android won't freeze it in the background.
    Function("isUnrestricted") {
      context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)
    }
  }
}
