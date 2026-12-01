import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import 'campus.dart';
import 'models.dart';
import 'pairing.dart';

class GatewayException implements Exception {
  const GatewayException(this.message, {this.statusCode});

  final String message;
  final int? statusCode;

  @override
  String toString() => message;
}

/// 网关推送的一条事件；name 形如 `agent:session-stream`。
class GatewayEvent {
  const GatewayEvent(this.name, this.data);

  final String name;
  final Map<String, dynamic> data;
}

/// Agent 协议的 HTTP + SSE 客户端。协议本体在 Dela 的 core/protocol/agent.ts。
class GatewayClient {
  GatewayClient({required this.pairing, http.Client? client})
    : _client = client ?? http.Client(),
      _base = pairing.baseUrl.replaceAll(RegExp(r'/+$'), '');

  final Pairing pairing;
  final http.Client _client;
  final String _base;

  Uri _uri(String path, [Map<String, String>? query]) =>
      Uri.parse('$_base$path').replace(queryParameters: query);

  Map<String, String> get _headers => {
    'Authorization': 'Bearer ${pairing.token}',
    'Content-Type': 'application/json',
  };

  Future<Map<String, dynamic>> health() async {
    final response = await _client
        .get(_uri('/v1/health'))
        .timeout(const Duration(seconds: 8));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '网关无响应');
    }
    return body;
  }

  /// 握手：协议主版本不一致时 Dela 会明确拒绝，避免两端错配。
  Future<void> handshake() async {
    await rpc('handshake', {'protocolVersion': 1});
  }

  Future<dynamic> rpc(String method, [Map<String, dynamic> input = const {}]) async {
    final response = await _client
        .post(_uri('/v1/$method'), headers: _headers, body: jsonEncode(input))
        .timeout(const Duration(seconds: 60));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(
        body['error'] as String? ?? '请求失败（${response.statusCode}）',
        statusCode: response.statusCode,
      );
    }
    return body['result'];
  }

  /// 订阅事件流。断线自动重连，取消订阅即停止。
  Map<String, String>? _eventQuery(String? sessionId, String lastEventId) {
    final query = <String, String>{};
    if (sessionId != null) query['session'] = sessionId;
    if (lastEventId.isNotEmpty) query['lastEventId'] = lastEventId;
    return query.isEmpty ? null : query;
  }
  Stream<GatewayEvent> events({String? sessionId}) async* {
    var attempt = 0;
    var lastEventId = '';
    while (true) {
      final request = http.Request(
        'GET',
        _uri('/v1/events', _eventQuery(sessionId, lastEventId)),
      );
      request.headers['Authorization'] = 'Bearer ${pairing.token}';
      request.headers['Accept'] = 'text/event-stream';
      try {
        final response = await _client.send(request);
        if (response.statusCode != 200) {
          throw GatewayException('事件流被拒绝（${response.statusCode}）');
        }
        attempt = 0;
        final data = StringBuffer();
        var name = 'message';
        await for (final line
            in response.stream.transform(utf8.decoder).transform(const LineSplitter())) {
          if (line.isEmpty) {
            if (data.isNotEmpty) {
              try {
                final decoded = jsonDecode(data.toString());
                if (decoded is Map<String, dynamic>) {
                  yield GatewayEvent(name, decoded);
                }
              } catch (_) {
                // 单帧解析失败不能拖垮整条流。
              }
            }
            data.clear();
            name = 'message';
          } else if (line.startsWith('id:')) {
            lastEventId = line.substring(3).trim();
          } else if (line.startsWith('event:')) {
            name = line.substring(6).trim();
          } else if (line.startsWith('data:')) {
            data.write(line.substring(5).trimLeft());
          }
        }
      } catch (error) {
        yield GatewayEvent('socket-error', {'message': error.toString()});
      }
      attempt++;
      final delay = Duration(seconds: attempt > 5 ? 30 : 1 << attempt);
      yield GatewayEvent('socket-retry', {'afterSeconds': delay.inSeconds});
      await Future<void>.delayed(delay);
    }
  }

  /// 权限模式：只读 / 工作区 / 完全权限，按会话保存。
  Future<String> mode(String sessionId) async {
    final response = await _client
        .get(_uri('/v1/mobile/mode', {'session': sessionId}), headers: _headers)
        .timeout(const Duration(seconds: 10));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '权限模式读取失败');
    }
    return (body['result'] as Map<String, dynamic>?)?['mode'] as String? ?? 'workspace';
  }

  Future<String> setMode(String sessionId, String mode) async {
    final response = await _client
        .post(
          _uri('/v1/mobile/mode'),
          headers: _headers,
          body: jsonEncode({'sessionId': sessionId, 'mode': mode}),
        )
        .timeout(const Duration(seconds: 10));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '权限模式设置失败');
    }
    return (body['result'] as Map<String, dynamic>?)?['mode'] as String? ?? mode;
  }

  /// 工具执行前的确认：allow / deny / allow-session（本会话内同类工具不再询问）。
  Future<void> resolveApproval(String id, String decision) async {
    final response = await _client
        .post(
          _uri('/v1/mobile/approval'),
          headers: _headers,
          body: jsonEncode({'id': id, 'decision': decision}),
        )
        .timeout(const Duration(seconds: 10));
    if (response.statusCode != 200) {
      final body = _decode(response);
      throw GatewayException(body['error'] as String? ?? '确认失败');
    }
  }

  /// 回答 Agent 主动提出的问题。
  Future<void> answerQuestion(String id, String answer) async {
    final response = await _client
        .post(
          _uri('/v1/mobile/answer'),
          headers: _headers,
          body: jsonEncode({'id': id, 'answer': answer}),
        )
        .timeout(const Duration(seconds: 10));
    if (response.statusCode != 200) {
      final body = _decode(response);
      throw GatewayException(body['error'] as String? ?? '回答失败');
    }
  }

  /// 上传图片到网关的会话媒体目录，返回可放进 `ask.attachments` 的 id。
  Future<({String id, String name})> uploadImage(Uint8List bytes, String name) async {
    final response = await _client
        .post(
          _uri('/v1/mobile/media'),
          headers: _headers,
          body: jsonEncode({'name': name, 'data': base64Encode(bytes)}),
        )
        .timeout(const Duration(seconds: 60));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '图片上传失败');
    }
    final result = body['result'] as Map<String, dynamic>? ?? const {};
    return (id: result['id'] as String? ?? '', name: result['name'] as String? ?? name);
  }

  /// 读取会话媒体的预览（data URL）。
  Future<String?> mediaPreview(String id) async {
    final result = await rpc('read-media-preview', {'id': id});
    return result as String?;
  }


  /// 会话管理：重命名、置顶、归档。
  Future<void> renameSession(String sessionId, String title) async {
    final response = await _client
        .post(
          _uri('/v1/mobile/session/rename'),
          headers: _headers,
          body: jsonEncode({'sessionId': sessionId, 'title': title}),
        )
        .timeout(const Duration(seconds: 10));
    if (response.statusCode != 200) {
      throw GatewayException(_decode(response)['error'] as String? ?? '重命名失败');
    }
  }

  Future<void> setSessionVisibility(
    String sessionId, {
    bool? pinned,
    bool? archived,
  }) async {
    final response = await _client
        .post(
          _uri('/v1/mobile/session/visibility'),
          headers: _headers,
          body: jsonEncode(_visibilityPayload(sessionId, pinned, archived)),
        )
        .timeout(const Duration(seconds: 10));
    if (response.statusCode != 200) {
      throw GatewayException(_decode(response)['error'] as String? ?? '操作失败');
    }
  }

  Map<String, dynamic> _visibilityPayload(String sessionId, bool? pinned, bool? archived) {
    final payload = <String, dynamic>{'sessionId': sessionId};
    if (pinned != null) payload['pinned'] = pinned;
    if (archived != null) payload['archived'] = archived;
    return payload;
  }

  Future<List<SessionSummary>> archivedSessions() async {
    final response = await _client
        .get(_uri('/v1/mobile/sessions/archived'), headers: _headers)
        .timeout(const Duration(seconds: 15));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '读取归档失败');
    }
    return (body['result'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(SessionSummary.fromJson)
        .toList();
  }
  /// 本轮改动：文件列表 + 增删行统计。
  Future<List<TurnChanges>> listTurnChanges(String sessionId) async {
    final result = await rpc('list-turn-changes', {'sessionId': sessionId});
    return (result as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(TurnChanges.fromJson)
        .toList();
  }

  /// 单个文件的完整改动（patch / before / after）。
  Future<FileChangeDetail?> readTurnFileChange(
    String sessionId,
    String turnId,
    String path,
  ) async {
    final result = await rpc('read-turn-file-change', {
      'sessionId': sessionId,
      'turnId': turnId,
      'path': path,
    });
    if (result is! Map<String, dynamic>) return null;
    return FileChangeDetail.fromJson(result);
  }

  /// 撤回排队中的消息。
  Future<void> withdrawQueued(String sessionId) async {
    await rpc('withdraw-queued', {'sessionId': sessionId});
  }

  /// 停止一个后台任务。
  Future<void> stopTask(String sessionId, String taskId) async {
    await rpc('stop-task', {'sessionId': sessionId, 'taskId': taskId});
  }
  /// 父会话派出的子 Agent 会话。
  Future<List<SessionSummary>> children(String sessionId) async {
    final response = await _client
        .get(_uri('/v1/mobile/sessions/children?session=$sessionId'), headers: _headers)
        .timeout(const Duration(seconds: 10));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '读取子 Agent 失败');
    }
    return (body['result'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(SessionSummary.fromJson)
        .toList();
  }
  /// 列出 Skills（内置与用户目录）。
  Future<List<SkillView>> skills() async {
    final response = await _client
        .get(_uri('/v1/mobile/skills'), headers: _headers)
        .timeout(const Duration(seconds: 15));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '读取 Skills 失败');
    }
    return (body['result'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(SkillView.fromJson)
        .toList();
  }

  Future<List<SkillView>> setSkillEnabled(String id, bool enabled) async {
    final response = await _client
        .post(
          _uri('/v1/mobile/skills/toggle'),
          headers: _headers,
          body: jsonEncode({'id': id, 'enabled': enabled}),
        )
        .timeout(const Duration(seconds: 15));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '切换失败');
    }
    return (body['result'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(SkillView.fromJson)
        .toList();
  }
  /// MCP 服务器列表与增删。
  Future<List<McpServer>> mcpServers() async => _mcpList(await _mcpGet('/v1/mobile/mcp'));

  Future<List<McpServer>> addMcpServer(Map<String, dynamic> input) async =>
      _mcpList(await _mcpPost('/v1/mobile/mcp/add', input));

  Future<List<McpServer>> removeMcpServer(String id) async =>
      _mcpList(await _mcpPost('/v1/mobile/mcp/remove', {'id': id}));

  Future<List<McpServer>> toggleMcpServer(String id, bool enabled) async =>
      _mcpList(await _mcpPost('/v1/mobile/mcp/toggle', {'id': id, 'enabled': enabled}));

  Future<List<McpServer>> refreshMcpServer(String id) async =>
      _mcpList(await _mcpPost('/v1/mobile/mcp/refresh', {'id': id}));

  List<McpServer> _mcpList(Map<String, dynamic> body) =>
      (body['result'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(McpServer.fromJson)
          .toList();

  Future<Map<String, dynamic>> _mcpGet(String path) async {
    final response = await _client.get(_uri(path), headers: _headers).timeout(
      const Duration(seconds: 20),
    );
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? 'MCP 请求失败');
    }
    return body;
  }

  Future<Map<String, dynamic>> _mcpPost(String path, Map<String, dynamic> input) async {
    final response = await _client
        .post(_uri(path), headers: _headers, body: jsonEncode(input))
        .timeout(const Duration(seconds: 20));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? 'MCP 请求失败');
    }
    return body;
  }
  /// 工作区项目（课程）列表：id → 名称。
  Future<Map<String, String>> projects() async {
    final response = await _client
        .get(_uri('/v1/mobile/projects'), headers: _headers)
        .timeout(const Duration(seconds: 10));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '读取项目失败');
    }
    return {
      for (final item in (body['result'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>())
        (item['id'] as String? ?? ''): (item['name'] as String? ?? ''),
    };
  }
  /// 会话工作目录下的文件（@ 引用用）。
  Future<List<String>> files(String sessionId, {String query = ''}) async {
    final response = await _client
        .get(
          _uri('/v1/mobile/files', {'session': sessionId, 'query': query}),
          headers: _headers,
        )
        .timeout(const Duration(seconds: 20));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '读取文件失败');
    }
    return (body['result'] as List<dynamic>? ?? const []).whereType<String>().toList();
  }
  /// 用网关启动时显示的 6 位配对码换令牌。
  static Future<Pairing> pairWithCode(String baseUrl, String code) async {
    final uri = Uri.parse('$baseUrl/v1/pair').replace(queryParameters: {'code': code});
    final response = await http.post(uri).timeout(const Duration(seconds: 15));
    final body = jsonDecode(response.body);
    if (body is! Map<String, dynamic>) throw const GatewayException('配对失败');
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '配对码不对');
    }
    final result = body['result'] as Map<String, dynamic>? ?? const {};
    final url = (result['url'] as String? ?? baseUrl).replaceAll(RegExp(r'/+$'), '');
    final token = result['token'] as String?;
    if (token == null || token.isEmpty) throw const GatewayException('配对失败');
    return Pairing(baseUrl: url, token: token);
  }
  /// 网关诊断信息，用于排查本机运行 / 依赖问题。
  Future<Map<String, dynamic>> diagnostics() async {
    final response = await _client
        .get(_uri('/v1/mobile/diagnostics'), headers: _headers)
        .timeout(const Duration(seconds: 10));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '读取诊断失败');
    }
    return (body['result'] as Map<String, dynamic>?) ?? const {};
  }
  /// 逸友区：公开帖子列表（只读）。
  Future<CommunityPage> communityPosts({String query = '', String course = '', int offset = 0}) async {
    final response = await _client
        .get(
          _uri('/v1/sysu/community', {
            'query': query,
            'course': course,
            'offset': '$offset',
          }),
          headers: _headers,
        )
        .timeout(const Duration(seconds: 25));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '逸友区读取失败');
    }
    return CommunityPage.fromJson(body['result'] as Map<String, dynamic>);
  }

  Future<CommunityPost> communityPost(String id) async {
    final response = await _client
        .get(_uri('/v1/sysu/community/$id'), headers: _headers)
        .timeout(const Duration(seconds: 25));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '帖子读取失败');
    }
    return CommunityPost.fromJson(body['result'] as Map<String, dynamic>);
  }

  /// 今天的课（或指定区间）。SYSU 网关直接读 dela.db，不经过 Agent。
  Future<List<Lesson>> timetable({DateTime? from, DateTime? to}) async {
    final response = await _client
        .get(_uri('/v1/sysu/timetable', _rangeQuery(from, to)), headers: _headers)
        .timeout(const Duration(seconds: 20));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '课表读取失败');
    }
    return (body['result'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(Lesson.fromJson)
        .toList();
  }

  Future<List<Course>> courses() async {
    final response = await _client
        .get(_uri('/v1/sysu/courses'), headers: _headers)
        .timeout(const Duration(seconds: 20));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '课程读取失败');
    }
    return (body['result'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(Course.fromJson)
        .toList();
  }

  /// 标记待办完成；done=false 表示恢复未完成。
  Future<void> completeTodo(String id, {bool done = true}) async {
    final response = await _client
        .post(
          _uri('/v1/sysu/todos/complete'),
          headers: _headers,
          body: jsonEncode({'id': id, 'done': done}),
        )
        .timeout(const Duration(seconds: 15));
    if (response.statusCode != 200) {
      final body = _decode(response);
      throw GatewayException(body['error'] as String? ?? '待办更新失败');
    }
  }

  /// 今天待办（或指定区间）。
  Future<List<TodoView>> todos({DateTime? from, DateTime? to}) async {
    final response = await _client
        .get(_uri('/v1/sysu/todos', _rangeQuery(from, to)), headers: _headers)
        .timeout(const Duration(seconds: 20));
    final body = _decode(response);
    if (response.statusCode != 200) {
      throw GatewayException(body['error'] as String? ?? '待办读取失败');
    }
    return (body['result'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(TodoView.fromJson)
        .toList();
  }

  Map<String, String>? _rangeQuery(DateTime? from, DateTime? to) {
    if (from == null && to == null) return null;
    return {
      if (from != null) 'from': from.toUtc().toIso8601String(),
      if (to != null) 'to': to.toUtc().toIso8601String(),
    };
  }

  Map<String, dynamic> _decode(http.Response response) {    if (response.bodyBytes.isEmpty) return const {};
    final text = utf8.decode(response.bodyBytes, allowMalformed: true);
    final decoded = jsonDecode(text);
    if (decoded is Map<String, dynamic>) return decoded;
    throw const GatewayException('网关返回了无法识别的数据');
  }

  void close() => _client.close();
}















