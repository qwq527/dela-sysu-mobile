// 用真实网关验证客户端：`dart run tool/smoke.dart <url> <token>`。
import 'dart:io';

import 'package:dela_mobile/core/gateway.dart';
import 'package:dela_mobile/core/models.dart';
import 'package:dela_mobile/core/pairing.dart';

Future<void> main(List<String> args) async {
  if (args.length < 2) {
    stderr.writeln('用法: dart run tool/smoke.dart <url> <token>');
    exit(64);
  }
  final client = GatewayClient(pairing: Pairing(baseUrl: args[0], token: args[1]));
  try {
    final health = await client.health();
    print('health: $health');
    await client.handshake();
    print('handshake: ok');

    final sessions = await client.rpc('list-sessions', {'projectId': null, 'query': ''});
    print('sessions: ${(sessions as List).length} 条');

    final created = await client.rpc('create-session', {'projectId': null});
    final chat = WorkspaceChat.fromJson(created as Map<String, dynamic>);
    print('created: ${chat.sessionId} model="${chat.model}" configured=${chat.configured}');

    final opened = await client.rpc('open-session', {'sessionId': chat.sessionId});
    final reopened = WorkspaceChat.fromJson(opened as Map<String, dynamic>);
    print('reopened: ${reopened.sessionId} messages=${reopened.messages.length}');

    final models = await client.rpc('list-models');
    print('models: ${(models as List).length} 个提供商');

    final first = await client.events().first.timeout(const Duration(seconds: 8));
    print('sse: ${first.name} ${first.data}');
    print('smoke ok');
  } finally {
    client.close();
  }
}
