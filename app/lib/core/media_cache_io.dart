import 'dart:io';
import 'dart:typed_data';

import 'package:path_provider/path_provider.dart';

Directory? _dir;

Future<Directory?> _ensure() async {
  if (_dir != null) return _dir;
  try {
    final base = await getApplicationCacheDirectory();
    final dir = Directory('${base.path}/dela-media');
    if (!dir.existsSync()) dir.createSync(recursive: true);
    _dir = dir;
  } catch (_) {
    _dir = null;
  }
  return _dir;
}

File? _file(String id) {
  final dir = _dir;
  if (dir == null) return null;
  return File('${dir.path}/$id.img');
}

Future<Uint8List?> read(String id) async {
  await _ensure();
  final file = _file(id);
  if (file == null || !file.existsSync()) return null;
  try {
    return await file.readAsBytes();
  } catch (_) {
    return null;
  }
}

Future<void> write(String id, Uint8List bytes) async {
  await _ensure();
  final file = _file(id);
  if (file == null) return;
  try {
    await file.writeAsBytes(bytes, flush: false);
    await _evict(file.parent);
  } catch (_) {
    // 缓存失败不影响显示。
  }
}

/// 简单容量控制：超过 64 MB 时按修改时间删到 48 MB 以下。
Future<void> _evict(Directory dir) async {
  try {
    final files = dir
        .listSync()
        .whereType<File>()
        .toList()
      ..sort((a, b) => a.statSync().modified.compareTo(b.statSync().modified));
    var total = files.fold<int>(0, (sum, file) => sum + file.lengthSync());
    const limit = 64 * 1024 * 1024;
    const target = 48 * 1024 * 1024;
    if (total <= limit) return;
    for (final file in files) {
      if (total <= target) break;
      final size = file.lengthSync();
      file.deleteSync();
      total -= size;
    }
  } catch (_) {
    // 忽略清理失败。
  }
}
