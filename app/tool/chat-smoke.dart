// 端到端验证：创建会话 → 发送 → 观察 SSE 事件 → 打开会话看历史。
// 用法: dart run tool/chat-smoke.dart <url> <token>
import 'dart:async';
import 'dart:io';

import 'package:dela_mobile/core/gateway.dart';
import 'package:dela_mobile/core/models.dart';
import 'package:dela_mobile/core/pairing.dart';

Future<void> main(List<String> args) async {
  final client = GatewayClient(pairing: Pairing(baseUrl: args[0], token: args[1]));
  try {
    final created = await client.rpc('create-session', {'projectId': null});
    final chat = WorkspaceChat.fromJson(created as Map<String, dynamic>);
    final id = chat.sessionId!;
    print('session: $id configured=${chat.configured} model=${chat.model}');

    var frames = 0;
    final done = Completer<void>();
    final subscription = client.events(sessionId: id).listen((event) {
      if (event.name == 'agent:session-stream') {
        frames++;
        final message = ChatMessage.fromJson(event.data['message'] as Map<String, dynamic>);
        print('  stream[$frames] ${message.body.length} 字 ${message.streaming ? '(生成中)' : ''}');
      } else if (event.name == 'agent:session-update') {
        final snapshot = WorkspaceChat.fromJson(event.data['chat'] as Map<String, dynamic>);
        print('  snapshot running=${snapshot.running} messages=${snapshot.messages.length}');
      } else if (event.name == 'agent:run-event') {
        print('  run ${event.data['status']} ${event.data['activeTool'] ?? ''}');
      }
      if (frames >= 3 && !done.isCompleted) done.complete();
    });

    await client.rpc('ask', {
      'sessionId': id,
      'text': '你好，简单介绍一下你自己',
      'attachments': <String>[],
      'context': <String>[],
      'comments': <Map<String, dynamic>>[],
    });
    await done.future.timeout(const Duration(seconds: 40), onTimeout: () {});
    await subscription.cancel();

    final opened = WorkspaceChat.fromJson(
      await client.rpc('open-session', {'sessionId': id}) as Map<String, dynamic>,
    );
    print('history: ${opened.messages.length} 条');
    for (final message in opened.messages) {
      print('  ${message.role}: ${message.body.replaceAll('\n', ' ')}');
    }
  } finally {
    client.close();
  }
}
