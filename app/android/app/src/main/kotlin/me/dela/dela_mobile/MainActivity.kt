package me.dela.dela_mobile

import android.os.Handler
import android.os.Looper
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.Executors

class MainActivity : FlutterActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        // 允许 adb 触发本机运行：am start ... --ez startRuntime true
        if (intent?.getBooleanExtra("startRuntime", false) == true) {
            worker.execute {
                try {
                    RuntimeManager.install(this)
                    RuntimeService.start(this)
                } catch (error: Exception) {
                    android.util.Log.e("DelaRuntime", "auto start failed", error)
                }
            }
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "status" -> result.success(status())
                    "install" -> worker.execute {
                        try {
                            RuntimeManager.install(this)
                            main.post { result.success(status()) }
                        } catch (error: Exception) {
                            main.post { result.error("install", error.message, null) }
                        }
                    }
                    "start" -> {
                        RuntimeService.start(this)
                        result.success(status())
                    }
                    "stop" -> {
                        RuntimeService.stop(this)
                        result.success(status())
                    }
                    "token" -> result.success(RuntimeManager.token(this))
                    "log" -> result.success(RuntimeManager.log(this))
                    else -> result.notImplemented()
                }
            }
    }

    private fun status(): Map<String, Any> = mapOf(
        "installed" to RuntimeManager.isInstalled(this),
        "running" to RuntimeManager.isRunning(),
        "healthy" to RuntimeManager.healthy(),
        "port" to RuntimeManager.PORT,
    )

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "dela/runtime"
    }
}
