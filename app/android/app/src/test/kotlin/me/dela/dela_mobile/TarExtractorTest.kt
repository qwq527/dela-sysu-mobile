package me.dela.dela_mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.zip.GZIPInputStream

/**
 * 用真实的运行时包验证解压逻辑：PAX 长路径、符号链接、可执行位、ELF 架构。
 * 不依赖 Android 设备，`./gradlew :app:testDebugUnitTest` 就能跑。
 */
class TarExtractorTest {
    private val asset = File("src/main/assets/runtime/dela-runtime-arm64.tar.gz.bin")

    @Test
    fun extractsRealRuntimeBundle() {
        assertTrue("缺少运行时 asset：${asset.absolutePath}", asset.isFile)
        val target = Files.createTempDirectory("dela-runtime-test").toFile()
        try {
            GZIPInputStream(asset.inputStream(), 64 * 1024).use { stream ->
                TarExtractor.extract(stream, target)
            }

            val count = target.walkTopDown().count { it.isFile }
            assertTrue("解压出的文件太少：$count", count > 8000)

            val node = File(target, "rootfs/opt/node/bin/node")
            assertTrue("缺少 node", node.isFile)
            assertEquals("Node 不是 AArch64", 0xB7, machine(node.readBytes()))

            val proot = File(target, "proot/proot")
            assertTrue("缺少 proot", proot.isFile)
            assertEquals("PRoot 不是 AArch64", 0xB7, machine(proot.readBytes()))

            val osRelease = File(target, "rootfs/usr/lib/os-release")
            assertTrue("缺少 os-release", osRelease.isFile)
            assertTrue(osRelease.readText().contains("Ubuntu 24.04.5"))

            val deep = File(target, "rootfs/opt/dela/node_modules/@earendil-works/pi-ai/package.json")
            assertTrue("长路径依赖没有解出来：${deep.absolutePath}", deep.isFile)

            val start = File(target, "rootfs/opt/dela/start.sh")
            assertTrue("缺少 start.sh", start.isFile)
            assertTrue(start.readText().contains("main.cjs"))

            val talloc = File(target, "proot/lib/libtalloc.so.2")
            assertTrue("libtalloc.so.2 没有还原", talloc.exists() || Files.isSymbolicLink(talloc.toPath()))

            assertTrue("proot 没有可执行位", proot.canExecute())
            assertTrue("node 没有可执行位", node.canExecute())
        } finally {
            target.deleteRecursively()
        }
    }

    private fun machine(bytes: ByteArray): Int {
        assertEquals("不是 ELF", 0x7F, bytes[0].toInt() and 0xFF)
        return (bytes[18].toInt() and 0xFF) or ((bytes[19].toInt() and 0xFF) shl 8)
    }
}
