import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import 'pairing.dart';

/// 主机列表与当前主机：只存在本机 SharedPreferences 里。
class HostStore {
  static const _hostsKey = 'dela.hosts';
  static const _activeKey = 'dela.activeHost';
  static const _legacyKey = 'dela.pairing';

  static Future<({List<Pairing> hosts, Pairing? active})> load() async {
    final prefs = await SharedPreferences.getInstance();
    final hosts = <Pairing>[];
    final raw = prefs.getString(_hostsKey);
    if (raw != null && raw.isNotEmpty) {
      try {
        for (final item in jsonDecode(raw) as List<dynamic>) {
          if (item is Map<String, dynamic>) hosts.add(Pairing.fromJson(item));
        }
      } catch (_) {
        // 坏数据按空列表处理，不阻塞启动。
      }
    }
    if (hosts.isEmpty) {
      final legacy = Pairing.decode(prefs.getString(_legacyKey));
      if (legacy != null) hosts.add(legacy);
    }
    final activeUrl = prefs.getString(_activeKey);
    final active = hosts.where((host) => host.baseUrl == activeUrl).firstOrNull ?? hosts.firstOrNull;
    return (hosts: hosts, active: active);
  }

  static Future<void> save(List<Pairing> hosts, Pairing? active) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_hostsKey, jsonEncode([for (final host in hosts) host.toJson()]));
    if (active == null) {
      await prefs.remove(_activeKey);
    } else {
      await prefs.setString(_activeKey, active.baseUrl);
    }
  }
}

/// 强调色选择：只存一个下标。
class ThemeStore {
  static const _key = 'dela.accent';

  static Future<int> load() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getInt(_key) ?? 0;
  }

  static Future<void> save(int index) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_key, index);
  }
}
