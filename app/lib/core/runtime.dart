import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/foundation.dart' show TargetPlatform, defaultTargetPlatform, kIsWeb;
import 'package:flutter/services.dart';

import 'pairing.dart';

/// 手机本机运行时：Flutter 只负责触发解压/启动，真正的进程在 Android 侧。
class RuntimeBridge {
  static const _channel = MethodChannel('dela/runtime');
  static bool get supported => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  static Future<Map<String, dynamic>> status() async {
    final result = await _channel.invokeMethod<Map<dynamic, dynamic>>('status');
    return result?.map((key, value) => MapEntry('$key', value)) ?? const {};
  }

  static Future<void> install() => _channel.invokeMethod<void>('install');

  static Future<void> start() => _channel.invokeMethod<void>('start');

  static Future<void> stop() => _channel.invokeMethod<void>('stop');

  static Future<String?> token() => _channel.invokeMethod<String>('token');

  static Future<String> log() async => await _channel.invokeMethod<String>('log') ?? '';
}

/// 首次安装 + 启动 + 等健康检查，成功后返回本机主机。
Future<Pairing?> startLocalRuntime(BuildContext context) async {
  if (!RuntimeBridge.supported) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('本机运行目前只在 Android 上提供')),
    );
    return null;
  }

  String message = '准备运行时…';
  unawaited(showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (context) => StatefulBuilder(
      builder: (context, setState) => AlertDialog(
        title: const Text('在本机运行'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const LinearProgressIndicator(),
            const SizedBox(height: 14),
            Text(message, style: const TextStyle(fontSize: 13)),
            const SizedBox(height: 6),
            const Text(
              '首次需要解压约 300 MB，之后启动会在几秒内完成。',
              style: TextStyle(fontSize: 11, color: Color(0xFF81858C)),
            ),
          ],
        ),
      ),
    ),
  ));

  try {
    final status = await RuntimeBridge.status();
    if (status['installed'] != true) {
      message = '解压运行时（约 300 MB）…';
      await RuntimeBridge.install();
    }
    message = '启动网关…';
    await RuntimeBridge.start();

    message = '等待网关就绪…';
    for (var attempt = 0; attempt < 120; attempt++) {
      await Future<void>.delayed(const Duration(seconds: 1));
      final current = await RuntimeBridge.status();
      if (current['healthy'] == true) {
        final token = await RuntimeBridge.token();
        if (token == null || token.isEmpty) {
          message = '网关已启动，但还没写出令牌，稍后再试';
          return null;
        }
        if (context.mounted) Navigator.of(context).pop();
        return Pairing(
          baseUrl: 'http://127.0.0.1:${current['port'] ?? 47821}',
          token: token,
          displayName: '手机本机',
        );
      }
      if (attempt == 30) message = '还在启动，Node 冷启动可能要 20–60 秒…';
    }
    message = '启动超时，日志：${(await RuntimeBridge.log()).split('\n').last}';
    return null;
  } catch (error) {
    message = '启动失败：$error';
    return null;
  } finally {
    if (context.mounted) Navigator.of(context).maybePop();
  }
}


