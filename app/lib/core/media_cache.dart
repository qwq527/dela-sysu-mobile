import 'dart:typed_data';

import 'media_cache_stub.dart' if (dart.library.io) 'media_cache_io.dart' as impl;

/// 消息图片的本地缓存：有磁盘时落盘，Web 上退化为内存。
class MediaCache {
  static Future<Uint8List?> read(String id) => impl.read(id);

  static Future<void> write(String id, Uint8List bytes) => impl.write(id, bytes);
}
