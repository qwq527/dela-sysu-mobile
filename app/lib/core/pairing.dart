import 'dart:convert';

/// 网关地址与配对令牌：这是手机与 Dela 之间唯一的凭据。
class Pairing {
  const Pairing({required this.baseUrl, required this.token, this.displayName});

  final String baseUrl;
  final String token;
  final String? displayName;

  String get label => displayName ?? (Uri.tryParse(baseUrl)?.host ?? baseUrl);

  Map<String, dynamic> toJson() => {
    'baseUrl': baseUrl,
    'token': token,
    if (displayName != null) 'displayName': displayName,
  };

  factory Pairing.fromJson(Map<String, dynamic> json) => Pairing(
    baseUrl: (json['baseUrl'] ?? json['url']) as String,
    token: json['token'] as String,
    displayName: json['displayName'] as String?,
  );

  /// 生成桌面端展示的配对链接（与 [fromUri] 互逆）。
  String toUri() {
    final payload = jsonEncode({'baseUrl': baseUrl, 'token': token});
    return 'dela://pair?${base64Url.encode(utf8.encode(payload))}';
  }
  /// 解析桌面端展示的配对链接（`dela://pair?<base64url>`）。
  static Pairing? fromUri(String raw) {
    const prefix = 'dela://pair?';
    if (!raw.startsWith(prefix)) return null;
    try {
      final encoded = raw.substring(prefix.length).trim();
      final json = utf8.decode(base64Url.decode(base64Url.normalize(encoded)));
      final data = jsonDecode(json);
      if (data is Map<String, dynamic>) return Pairing.fromJson(data);
    } catch (_) {
      return null;
    }
    return null;
  }
  static Pairing? decode(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    try {
      return Pairing.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return null;
    }
  }
}





