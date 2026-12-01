/// Dela Agent 协议的视图模型：字段与 `dela/src/core/protocol/agent.ts` 一一对应。
library;

class SessionSummary {
  const SessionSummary({
    required this.id,
    required this.title,
    required this.updatedAt,
    this.pinned = false,
    this.projectId,
  });

  final String id;
  final String title;
  final DateTime updatedAt;
  final bool pinned;
  final String? projectId;

  factory SessionSummary.fromJson(Map<String, dynamic> json) => SessionSummary(
    id: json['id'] as String,
    title: json['title'] as String? ?? '新对话',
    updatedAt:
        DateTime.tryParse(json['updatedAt'] as String? ?? '')?.toLocal() ?? DateTime.now(),
    pinned: json['pinned'] as bool? ?? false,
    projectId: json['projectId'] as String?,
  );
}

class ToolResult {
  const ToolResult({
    required this.id,
    required this.name,
    this.input,
    this.text,
    this.details,
    this.image,
    this.isError = false,
    this.finished = true,
  });

  final String id;
  final String name;
  final Object? input;
  final String? text;
  final Object? details;
  /// 工具返回的图片（base64，不带 data: 前缀）。
  final ({String mimeType, String data})? image;
  final bool isError;
  final bool finished;

  factory ToolResult.fromJson(Map<String, dynamic> json) {
    final output = json['output'] as Map<String, dynamic>?;
    final image = output?['image'] as Map<String, dynamic>?;
    return ToolResult(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? 'tool',
      input: json['input'],
      text: output?['text'] as String?,
      details: output?['details'],
      image: image == null
          ? null
          : (
              mimeType: image['mimeType'] as String? ?? 'image/png',
              data: image['data'] as String? ?? '',
            ),
      isError: output?['isError'] as bool? ?? false,
      finished: output != null,
    );
  }
}

class MessagePart {
  const MessagePart({required this.type, this.text = '', this.tools = const []});

  final String type;
  final String text;
  final List<ToolResult> tools;

  factory MessagePart.fromJson(Map<String, dynamic> json) {
    final type = json['type'] as String? ?? 'text';
    return MessagePart(
      type: type,
      text: json['text'] as String? ?? '',
      tools: type == 'tools'
          ? (json['results'] as List<dynamic>? ?? const [])
                .whereType<Map<String, dynamic>>()
                .map(ToolResult.fromJson)
                .toList()
          : const [],
    );
  }
}

class ChatMessage {
  const ChatMessage({
    required this.role,
    required this.content,
    this.parts = const [],
    this.tools = const [],
    this.images = const [],
    this.startedAt,
    this.finishedAt,
    this.interrupted = false,
    this.stopped = false,
    this.entryId,
    this.turnId,
  });

  final String role;
  final String content;
  final List<MessagePart> parts;
  final List<ToolResult> tools;
  final List<({String id, String name})> images;
  final DateTime? startedAt;
  final DateTime? finishedAt;
  final bool interrupted;
  final bool stopped;
  final String? entryId;
  final String? turnId;

  bool get isUser => role == 'user';

  bool get streaming => startedAt != null && finishedAt == null && !interrupted && !stopped;

  /// 正文：优先按 parts 还原顺序，旧数据退回 content。
  String get body {
    if (parts.isEmpty) return content;
    return parts
        .where((part) => part.type == 'text')
        .map((part) => part.text)
        .where((text) => text.isNotEmpty)
        .join('\n\n');
  }

  String get reasoning => parts
      .where((part) => part.type == 'reasoning')
      .map((part) => part.text)
      .join('\n\n');

  List<ToolResult> get allTools => [
    ...tools,
    ...parts.where((part) => part.type == 'tools').expand((part) => part.tools),
  ];

  factory ChatMessage.fromJson(Map<String, dynamic> json) => ChatMessage(
    role: json['role'] as String? ?? 'assistant',
    content: json['content'] as String? ?? '',
    parts: (json['parts'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(MessagePart.fromJson)
        .toList(),
    tools: (json['toolResults'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(ToolResult.fromJson)
        .toList(),
    images: (json['images'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map((item) => (id: item['id'] as String? ?? '', name: item['name'] as String? ?? ''))
        .toList(),
    startedAt: _millis(json['startedAt']),
    finishedAt: _millis(json['finishedAt']),
    interrupted: json['interrupted'] as bool? ?? false,
    stopped: json['stopped'] as bool? ?? false,
    entryId: json['entryId'] as String?,
    turnId: json['turnId'] as String?,
  );

  static DateTime? _millis(Object? value) =>
      value is num ? DateTime.fromMillisecondsSinceEpoch(value.toInt()) : null;
}

class BackgroundTask {
  const BackgroundTask({
    required this.id,
    required this.kind,
    required this.label,
    this.startedAt,
  });

  final String id;
  final String kind;
  final String label;
  final DateTime? startedAt;

  factory BackgroundTask.fromJson(Map<String, dynamic> json) => BackgroundTask(
    id: json['id'] as String? ?? '',
    kind: json['kind'] as String? ?? 'bash',
    label: json['label'] as String? ?? '后台任务',
    startedAt: (json['startedAt'] as num?) == null
        ? null
        : DateTime.fromMillisecondsSinceEpoch((json['startedAt'] as num).toInt()),
  );
}

class WorkspaceChat {
  const WorkspaceChat({
    required this.sessionId,
    required this.messages,
    required this.running,
    required this.configured,
    required this.model,
    this.providerName,
    this.activeTool,
    this.queued = const [],
    this.tasks = const [],
    this.effortLevels = const [],
    this.effort,
    this.contextPercent,
    this.contextTokens,
    this.contextWindow,
    this.inputTokens,
    this.cachedTokens,
    this.error,
  });

  final String? sessionId;
  final List<ChatMessage> messages;
  final bool running;
  final bool configured;
  final String model;
  final String? providerName;
  final String? activeTool;
  final List<String> queued;
  final List<BackgroundTask> tasks;
  final List<String> effortLevels;
  final String? effort;
  final double? contextPercent;
  final int? contextTokens;
  final int? contextWindow;
  final int? inputTokens;
  final int? cachedTokens;
  final String? error;

  WorkspaceChat copyWith({List<ChatMessage>? messages, bool? running, String? activeTool}) =>
      WorkspaceChat(
        sessionId: sessionId,
        messages: messages ?? this.messages,
        running: running ?? this.running,
        configured: configured,
        model: model,
        providerName: providerName,
        activeTool: activeTool ?? this.activeTool,
        queued: queued,
        tasks: tasks,
        effortLevels: effortLevels,
        effort: effort,
        contextPercent: contextPercent,
        contextTokens: contextTokens,
        contextWindow: contextWindow,
        inputTokens: inputTokens,
        cachedTokens: cachedTokens,
        error: error,
      );

  factory WorkspaceChat.fromJson(Map<String, dynamic> json) {
    final usage = json['contextUsage'] as Map<String, dynamic>?;
    return WorkspaceChat(
      sessionId: json['sessionId'] as String?,
      messages: (json['messages'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ChatMessage.fromJson)
          .toList(),
      running: json['running'] as bool? ?? false,
      configured: json['configured'] as bool? ?? false,
      model: json['model'] as String? ?? '',
      providerName: json['providerName'] as String?,
      activeTool: json['activeTool'] as String?,
      queued: (json['queued'] as List<dynamic>? ?? const []).whereType<String>().toList(),
      tasks: (json['tasks'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(BackgroundTask.fromJson)
          .toList(),
      effortLevels: (json['effortLevels'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      effort: json['effort'] as String?,
      contextPercent: (usage?['percent'] as num?)?.toDouble(),
    );
  }
}

class ModelProvider {
  const ModelProvider({required this.id, required this.name, required this.models});

  final String id;
  final String name;
  final List<String> models;

  factory ModelProvider.fromJson(Map<String, dynamic> json) => ModelProvider(
    id: json['id'] as String,
    name: json['name'] as String? ?? json['id'] as String,
    models: (json['models'] as List<dynamic>? ?? const []).whereType<String>().toList(),
  );
}
/// 一轮里被改动的文件汇总，来自 agent 协议的 list-turn-changes。
class FileChange {
  const FileChange({
    required this.path,
    required this.status,
    this.added = 0,
    this.deleted = 0,
    this.textDiff = false,
  });

  final String path;
  final String status;
  final int added;
  final int deleted;
  final bool textDiff;

  factory FileChange.fromJson(Map<String, dynamic> json) {
    final stat = json['stat'] as Map<String, dynamic>?;
    return FileChange(
      path: json['path'] as String? ?? '',
      status: json['status'] as String? ?? 'modified',
      added: (stat?['added'] as num?)?.toInt() ?? 0,
      deleted: (stat?['deleted'] as num?)?.toInt() ?? 0,
      textDiff: json['textDiff'] as bool? ?? false,
    );
  }
}

class TurnChanges {
  const TurnChanges({
    required this.turnId,
    required this.files,
    required this.state,
    this.runStatus = 'completed',
  });

  final String turnId;
  final List<FileChange> files;
  final String state;
  final String runStatus;

  int get added => files.fold(0, (sum, file) => sum + file.added);
  int get deleted => files.fold(0, (sum, file) => sum + file.deleted);

  factory TurnChanges.fromJson(Map<String, dynamic> json) => TurnChanges(
    turnId: json['turnId'] as String? ?? '',
    files: (json['files'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(FileChange.fromJson)
        .toList(),
    state: json['state'] as String? ?? 'complete',
    runStatus: json['runStatus'] as String? ?? 'completed',
  );
}

class FileChangeDetail {
  const FileChangeDetail({required this.path, this.patch, this.before, this.after, this.note});

  final String path;
  final String? patch;
  final String? before;
  final String? after;
  final String? note;

  factory FileChangeDetail.fromJson(Map<String, dynamic> json) => FileChangeDetail(
    path: json['path'] as String? ?? '',
    patch: json['patch'] as String?,
    before: json['before'] as String?,
    after: json['after'] as String?,
    note: json['note'] as String?,
  );
}
/// 一个 Skill（内置或用户/项目目录）。
class SkillView {
  const SkillView({
    required this.id,
    required this.name,
    required this.description,
    required this.origin,
    required this.enabled,
  });

  final String id;
  final String name;
  final String description;
  final String origin;
  final bool enabled;

  factory SkillView.fromJson(Map<String, dynamic> json) => SkillView(
    id: json['id'] as String? ?? '',
    name: json['name'] as String? ?? '',
    description: json['description'] as String? ?? '',
    origin: json['origin'] as String? ?? 'builtin',
    enabled: json['enabled'] as bool? ?? true,
  );
}
/// MCP 服务器（来自 Dela 的 mcp.json）。
class McpServer {
  const McpServer({
    required this.id,
    required this.name,
    required this.transport,
    required this.enabled,
    required this.status,
    this.toolCount,
    this.error,
  });

  final String id;
  final String name;
  final String transport;
  final bool enabled;
  final String status;
  final int? toolCount;
  final String? error;

  factory McpServer.fromJson(Map<String, dynamic> json) => McpServer(
    id: json['id'] as String? ?? '',
    name: json['name'] as String? ?? '',
    transport: json['transport'] as String? ?? 'stdio',
    enabled: json['enabled'] as bool? ?? true,
    status: json['status'] as String? ?? 'disconnected',
    toolCount: (json['toolCount'] as num?)?.toInt(),
    error: json['error'] as String?,
  );
}
