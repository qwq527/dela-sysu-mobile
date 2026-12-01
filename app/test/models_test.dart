import 'package:dela_mobile/core/campus.dart';
import 'package:dela_mobile/core/models.dart';
import 'package:dela_mobile/core/pairing.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('解析带 parts 与工具结果的会话快照', () {
    final chat = WorkspaceChat.fromJson({
      'sessionId': 's1',
      'projectId': null,
      'cwd': 'C:/work',
      'running': false,
      'configured': true,
      'model': 'mock-1',
      'providerName': '本地假模型',
      'effortLevels': <String>[],
      'effort': null,
      'contextUsage': {'tokens': 1200, 'contextWindow': 128000, 'percent': 0.94},
      'messages': [
        {
          'role': 'user',
          'content': '你好',
          'parts': [
            {'type': 'text', 'text': '你好'},
          ],
        },
        {
          'role': 'assistant',
          'content': '',
          'startedAt': 1,
          'finishedAt': 2,
          'parts': [
            {'type': 'reasoning', 'text': '先想想'},
            {'type': 'text', 'text': '这是回答'},
            {
              'type': 'tools',
              'results': [
                {'id': 't1', 'name': 'bash', 'output': {'text': 'ok'}},
              ],
            },
          ],
        },
      ],
    });

    expect(chat.sessionId, 's1');
    expect(chat.model, 'mock-1');
    expect(chat.messages, hasLength(2));
    expect(chat.contextPercent, closeTo(0.94, 0.001));

    final assistant = chat.messages[1];
    expect(assistant.body, '这是回答');
    expect(assistant.reasoning, '先想想');
    expect(assistant.allTools, hasLength(1));
    expect(assistant.allTools.first.name, 'bash');
    expect(assistant.allTools.first.finished, isTrue);
  });

  test('旧消息没有 parts 时退回 content', () {
    final message = ChatMessage.fromJson({'role': 'assistant', 'content': '纯文本回复'});
    expect(message.body, '纯文本回复');
    expect(message.reasoning, isEmpty);
    expect(message.allTools, isEmpty);
  });

  test('工具没有 output 时视为执行中', () {
    final result = ToolResult.fromJson({'id': 't1', 'name': 'bash'});
    expect(result.finished, isFalse);
  });

  test('课表按本地时间解析', () {
    final lesson = Lesson.fromJson({
      'id': 1,
      'title': '高等数学',
      'startAt': '2026-11-25T00:00:00.000Z',
      'endAt': '2026-11-25T01:40:00.000Z',
      'location': '教学楼 A301',
      'teacher': '陈老师',
      'color': '#5B4CDB',
    });
    expect(lesson.title, '高等数学');
    expect(lesson.startAt.isUtc, isFalse);
    expect(lesson.location, '教学楼 A301');
  });

  test('待办解析课程名与截止时间', () {
    final todo = TodoView.fromJson({
      'id': 'todo-1',
      'title': '提交作业',
      'status': 'open',
      'startAt': '2026-11-25T15:59:00.000Z',
      'endAt': '2026-11-25T15:59:00.000Z',
      'courseName': '高等数学',
    });
    expect(todo.title, '提交作业');
    expect(todo.courseName, '高等数学');
    expect(todo.endAt, isNotNull);
  });

  test('会话消息里的图片与附件', () {
    final message = ChatMessage.fromJson({
      'role': 'user',
      'content': '看这张图',
      'images': [
        {'id': 'img-1', 'name': 'red.png'},
      ],
    });
    expect(message.images, hasLength(1));
    expect(message.images.first.name, 'red.png');
  });

  test('工具输出保留图片与详细信息', () {
    final tool = ToolResult.fromJson({
      'id': 't1',
      'name': 'bash',
      'input': {'command': 'ls'},
      'output': {
        'text': 'ok',
        'image': {'mimeType': 'image/png', 'data': 'AAAA'},
      },
    });
    expect(tool.text, 'ok');
    expect(tool.image?.mimeType, 'image/png');
    expect(tool.image?.data, 'AAAA');
  });

  test('逸友区帖子解析', () {
    final post = CommunityPost.fromJson({
      'id': '7d16d3d4-a895-4d1c-8cf8-8514e40c5f10',
      'title': '关于本应用',
      'body': '正文',
      'kind': 'material',
      'course': '高等数学',
      'tags': ['讲义'],
      'author': '同学',
      'createdAt': '2026-11-24T12:00:00.000Z',
      'attachments': [
        {'name': 'lecture.pdf', 'size': 2048},
      ],
    });
    expect(post.isMaterial, isTrue);
    expect(post.course, '高等数学');
    expect(post.attachments.first.name, 'lecture.pdf');

    final page = CommunityPage.fromJson({
      'items': [
        {
          'id': 'a',
          'title': 't',
          'body': '',
          'kind': 'discussion',
          'course': '',
          'author': 'x',
          'createdAt': '2026-11-24T12:00:00.000Z',
        },
      ],
      'total': 3,
      'nextOffset': 20,
    });
    expect(page.items, hasLength(1));
    expect(page.nextOffset, 20);
  });
  test('配对链接往返', () {
    const original = Pairing(baseUrl: 'http://10.0.0.2:47821', token: 'abc');
    final uri = original.toUri();
    expect(uri.startsWith('dela://pair?'), isTrue);
    final parsed = Pairing.fromUri(uri);
    expect(parsed?.baseUrl, original.baseUrl);
    expect(parsed?.token, original.token);
    expect(Pairing.fromUri('https://example.com'), isNull);
  });
}


