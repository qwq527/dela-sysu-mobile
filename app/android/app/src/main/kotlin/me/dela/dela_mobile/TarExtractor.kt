package me.dela.dela_mobile

import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import java.io.File
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption

/**
 * 用 commons-compress 解运行时包：目录、普通文件、符号链接、硬链接、PAX 长路径都由库处理。
 * 只需要额外做三件事：路径越界检查、符号链接还原、可执行位。
 */
object TarExtractor {
    fun extract(input: InputStream, root: File, onProgress: (Long) -> Unit = {}) {
        val rootPath = root.absoluteFile.toPath().normalize()
        root.mkdirs()
        var lastReport = 0L
        TarArchiveInputStream(input).use { tar ->
            while (true) {
                val entry = tar.nextEntry ?: break
                val name = entry.name.removePrefix("./").trimEnd('/')
                if (name.isEmpty() || name == ".") continue
                val output = File(root, name)
                val normalized = try {
                    output.toPath().toAbsolutePath().normalize()
                } catch (_: Exception) {
                    continue
                }
                if (!normalized.startsWith(rootPath)) continue

                when {
                    entry.isDirectory -> output.mkdirs()
                    entry.isSymbolicLink -> createSymlink(output.toPath(), entry.linkName)
                    entry.isLink -> copyHardlink(root, output, entry.linkName)
                    else -> {
                        output.parentFile?.mkdirs()
                        output.outputStream().use { sink ->
                            tar.copyTo(sink)
                        }
                        if (entry.mode and 0b001_001_001 != 0) output.setExecutable(true, false)
                        val size = output.length()
                        if (size - lastReport > 8L * 1024 * 1024) {
                            lastReport = size
                            onProgress(size)
                        }
                    }
                }
            }
        }
        onProgress(root.walkTopDown().filter { it.isFile }.sumOf { it.length() })
    }

    private fun createSymlink(path: Path, link: String) {
        try {
            Files.deleteIfExists(path)
            Files.createSymbolicLink(path, path.fileSystem.getPath(link))
        } catch (_: Exception) {
            // 文件系统不支持符号链接时退化成复制目标。
            val source = path.parent?.resolve(link)?.normalize()
            if (source != null && Files.exists(source)) {
                Files.copy(source, path, StandardCopyOption.REPLACE_EXISTING)
            }
        }
    }

    private fun copyHardlink(root: File, output: File, link: String) {
        val source = File(root, link.removePrefix("./"))
        if (source.isFile) {
            output.parentFile?.mkdirs()
            Files.copy(source.toPath(), output.toPath(), StandardCopyOption.REPLACE_EXISTING)
        }
    }
}
