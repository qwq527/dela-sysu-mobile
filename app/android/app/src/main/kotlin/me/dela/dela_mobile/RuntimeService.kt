package me.dela.dela_mobile

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import java.util.concurrent.Executors

/** 前台服务：本机网关在应用退到后台时也要活着。 */
class RuntimeService : Service() {
    private val worker = Executors.newSingleThreadExecutor()
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            RuntimeManager.stop()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        createChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
        if (!RuntimeManager.start(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        worker.execute { awaitHealthy() }
        return START_STICKY
    }

    /** 启动后最多等 120 秒；超时就认为失败并停掉进程，状态卡会显示日志。 */
    private fun awaitHealthy() {
        repeat(120) {
            Thread.sleep(1000)
            if (RuntimeManager.healthy()) {
                android.util.Log.i("DelaRuntime", "runtime healthy after ${it + 1}s")
                return
            }
            if (!RuntimeManager.isRunning()) {
                android.util.Log.e("DelaRuntime", "runtime process exited")
                return
            }
        }
        android.util.Log.e("DelaRuntime", "runtime not healthy after 120s")
        RuntimeManager.stop()
        stopSelf()
    }

    override fun onDestroy() {
        worker.shutdownNow()
        RuntimeManager.stop()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, "本机运行", NotificationManager.IMPORTANCE_LOW),
        )
    }

    private fun buildNotification() =
        android.app.Notification.Builder(this, CHANNEL)
            .setContentTitle("Dela 正在本机运行")
            .setContentText("网关监听 127.0.0.1:${RuntimeManager.PORT}")
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setOngoing(true)
            .build()

    companion object {
        private const val CHANNEL = "dela-runtime"
        private const val NOTIFICATION_ID = 4101
        const val ACTION_START = "me.dela.dela_mobile.RUNTIME_START"
        const val ACTION_STOP = "me.dela.dela_mobile.RUNTIME_STOP"

        fun start(context: Context) {
            val intent = Intent(context, RuntimeService::class.java).setAction(ACTION_START)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            context.startService(Intent(context, RuntimeService::class.java).setAction(ACTION_STOP))
        }
    }
}

