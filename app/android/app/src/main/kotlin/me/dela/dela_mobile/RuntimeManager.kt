package me.dela.dela_mobile

import android.content.Context
import android.util.Log
import java.io.File
import java.net.InetSocketAddress
import java.net.Socket
import java.util.zip.GZIPInputStream

/**
 * 手机本机运行时：解压 assets 里的 arm64 包，用 PRoot 启动网关。
 * 这里所有路径都在应用私有目录里，卸载应用即清理。
 */
object RuntimeManager {
    const val PORT = 47821
    private const val ASSET = "runtime/dela-runtime-arm64.tar.gz.bin"
    private const val TAG = "DelaRuntime"

    @Volatile
    private var process: Process? = null

    fun runtimeDir(context: Context): File = File(context.filesDir, "runtime")

    fun rootfs(context: Context): File = File(runtimeDir(context), "rootfs")

    fun proot(context: Context): File = File(runtimeDir(context), "proot/proot")

    fun isInstalled(context: Context): Boolean =
        File(rootfs(context), "opt/node/bin/node").isFile && proot(context).isFile

    fun install(context: Context, onProgress: (Long) -> Unit = {}): File {
        val target = runtimeDir(context)
        if (isInstalled(context)) return target
        target.mkdirs()
        context.assets.open(ASSET).use { raw ->
            GZIPInputStream(raw, 64 * 1024).use { tar ->
                TarExtractor.extract(tar, target, onProgress)
            }
        }
        proot(context).setExecutable(true, false)
        File(target, "rootfs/opt/node/bin/node").setExecutable(true, false)
        File(target, "proot/loader").setExecutable(true, false)
        Log.i(TAG, "runtime extracted to $target")
        return target
    }

    fun start(context: Context): Boolean {
        if (process?.isAlive == true) return true
        if (!isInstalled(context)) return false
        val dir = runtimeDir(context)
        val tmp = File(dir, "tmp").apply { mkdirs() }
        val log = File(dir, "runtime.log")
        val prootArgs = listOf(
            "--link2symlink",
            "-0",
            "-r", rootfs(context).absolutePath,
            "-b", "/dev",
            "-b", "/proc",
            "-b", "/sys",
            "-b", "${tmp.absolutePath}:/tmp",
            "-w", "/opt/dela",
            "/bin/sh", "/opt/dela/start.sh",
        )
        val libDir = File(dir, "proot/lib").absolutePath
        val env = mapOf(
            "LD_LIBRARY_PATH" to libDir,
            "PROOT_NO_SECCOMP" to "1",
            "HOME" to "/root",
            "TMPDIR" to "/tmp",
            "DELA_MOBILE_HOME" to "/root/.dela-mobile",
        )

        fun launch(command: List<String>): Process {
            val builder = ProcessBuilder(command)
            builder.environment().putAll(env)
            builder.redirectErrorStream(true)
            builder.redirectOutput(ProcessBuilder.Redirect.appendTo(log))
            return builder.start()
        }

        // SELinux 可能禁止直接执行应用私有目录里的 ELF：先直接跑，起不来再经 linker64 加载。
        var started = launch(listOf(proot(context).absolutePath) + prootArgs)
        Thread.sleep(800)
        if (!started.isAlive) {
            File(dir, "runtime.log").appendText("\n[host] 直接执行 proot 失败，改用 linker64\n")
            val linker = File("/system/bin/linker64")
            if (linker.exists()) {
                started = launch(
                    listOf(linker.absolutePath, "--library-path", libDir, proot(context).absolutePath) + prootArgs,
                )
            }
        }
        process = started
        Log.i(TAG, "runtime started")
        return true
    }

    fun stop() {
        process?.let { proc ->
            proc.destroy()
            if (!proc.waitFor(5, java.util.concurrent.TimeUnit.SECONDS)) proc.destroyForcibly()
        }
        process = null
    }

    fun isRunning(): Boolean = process?.isAlive == true

    fun healthy(timeoutMs: Int = 800): Boolean = try {
        Socket().use { socket ->
            socket.connect(InetSocketAddress("127.0.0.1", PORT), timeoutMs)
            true
        }
    } catch (_: Exception) {
        false
    }

    /** 网关首次启动会把令牌写进 profile；客户端据此完成配对。 */
    fun token(context: Context): String? {
        val file = File(rootfs(context), "root/.dela-mobile/mobile-gateway.json")
        if (!file.isFile) return null
        val text = file.readText()
        return Regex("\"token\"\\s*:\\s*\"([^\"]+)\"").find(text)?.groupValues?.get(1)
    }

    fun log(context: Context): String {
        val file = File(runtimeDir(context), "runtime.log")
        return if (file.isFile) file.readText().takeLast(4000) else ""
    }
}



