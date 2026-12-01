import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/gateway.dart';
import '../core/media_cache.dart';
import '../core/models.dart';
import 'markdown_text.dart';
import 'session_panel.dart';
import 'theme.dart';
import 'tool_card.dart';

class ChatPage extends StatefulWidget {
  const ChatPage({
    super.key,
    required this.client,
    this.initialChat,
    this.sessionId,
    this.title,
    this.readOnly = false,
    this.resume,
  });

  final GatewayClient client;
  final WorkspaceChat? initialChat;
  final String? sessionId;
  final String? title;
  final bool readOnly;
  final ValueListenable<int>? resume;

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  WorkspaceChat? _chat;
  Map<String, TurnChanges> _changes = const {};
  List<SessionSummary> _children = const [];
  StreamSubscription<GatewayEvent>? _events;
  String? _error;
  bool _offline = false;
  bool _sending = false;
  String _mode = 'workspace';
  bool _approvalShowing = false;
  bool _questionShowing = false;
  final List<({String id, String name, Uint8List bytes})> _pendingImages = [];
  DateTime? _runStartedAt;
  Timer? _ticker;

  static const _modeLabels = {
    'read-only': '只读',
    'plan': '计划',
    'workspace': '工作区',
    'full': '完全权限',
  };

  String? get _sessionId => _chat?.sessionId ?? widget.sessionId;

  @override
  void initState() {
    super.initState();
    widget.resume?.addListener(_onResume);
    _scroll.addListener(() {
      if (!_scroll.hasClients) return;
      final distance = _scroll.position.maxScrollExtent - _scroll.position.pixels;
      _stickToBottom = distance < 80;
    });
    final initial = widget.initialChat;
    if (initial != null) {
      _chat = initial;
      _subscribe();
      _loadMode();
      unawaited(_loadChanges());
      unawaited(_loadChildren());
    } else {
      _load();
    }
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && (_chat?.running ?? false)) setState(() {});
    });
  }

  @override
  void dispose() {
    widget.resume?.removeListener(_onResume);
    _events?.cancel();
    _ticker?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  /// 回前台：重新取快照并重订阅，避免停在过期状态。
  void _onResume() {
    if (widget.sessionId != null) {
      _load();
    } else {
      _subscribe();
    }
  }

  Future<void> _load() async {
    final id = widget.sessionId;
    if (id == null) return;
    try {
      final result = await widget.client.rpc('open-session', {'sessionId': id});
      if (!mounted) return;
      setState(() {
        _chat = WorkspaceChat.fromJson(result as Map<String, dynamic>);
        _error = null;
      });
      _subscribe();
      _loadMode();
      unawaited(_loadChanges());
      unawaited(_loadChildren());
      _scrollToBottom(force: true);
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    }
  }

  void _subscribe() {
    final id = _sessionId;
    if (id == null) return;
    _events?.cancel();
    _events = widget.client.events(sessionId: id).listen(_onEvent);
  }

  Future<void> _loadChanges() async {
    final id = _sessionId;
    if (id == null) return;
    try {
      final turns = await widget.client.listTurnChanges(id);
      if (!mounted) return;
      setState(() {
        _changes = {for (final turn in turns) turn.turnId: turn};
      });
    } catch (_) {
      // 改动读不到不影响对话本身。
    }
  }

  TurnChanges? _changesAt(WorkspaceChat chat, int index) {
    String? turn;
    for (var i = 0; i <= index && i < chat.messages.length; i++) {
      final message = chat.messages[i];
      if (message.turnId != null) turn = message.turnId;
    }
    if (turn == null) return null;
    return _changes[turn];
  }


  Future<void> _retryLast() async {
    final chat = _chat;
    if (chat == null || chat.running) return;
    String? text;
    for (final message in chat.messages.reversed) {
      if (message.isUser && message.body.isNotEmpty) {
        text = message.body;
        break;
      }
    }
    if (text == null) return;
    setState(() {
      _editingDraft = text;
      _input.text = text!;
    });
    await _send();
  }
  Future<void> _showChildren() async {
    final child = await showModalBottomSheet<SessionSummary>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text('子 Agent', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            ),
            for (final item in _children)
              ListTile(
                dense: true,
                leading: const Icon(Icons.smart_toy_outlined, size: 18),
                title: Text(item.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text(formatRelative(item.updatedAt)),
                trailing: const Icon(Icons.chevron_right_rounded, size: 16),
                onTap: () => Navigator.pop(context, item),
              ),
          ],
        ),
      ),
    );
    if (child == null || !mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChatPage(
          client: widget.client,
          sessionId: child.id,
          title: child.title,
          readOnly: true,
        ),
      ),
    );
  }
  Future<void> _loadChildren() async {
    final id = _sessionId;
    if (id == null || widget.readOnly) return;
    try {
      final list = await widget.client.children(id);
      if (mounted) setState(() => _children = list);
    } catch (_) {
      // 子 Agent 列表读不到不影响主对话。
    }
  }

  Future<void> _loadMode() async {
    final id = _sessionId;
    if (id == null) return;
    try {
      final mode = await widget.client.mode(id);
      if (mounted) setState(() => _mode = mode);
    } catch (_) {
      // 模式读不到就沿用默认值，不打断对话。
    }
  }

  Future<void> _changeMode(String mode) async {
    final id = _sessionId;
    if (id == null) return;
    try {
      final applied = await widget.client.setMode(id, mode);
      if (mounted) setState(() => _mode = applied);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  Future<void> _askApproval(Map<String, dynamic> data) async {
    if (_approvalShowing || !mounted) return;
    _approvalShowing = true;
    try {
      final title = data['title'] as String? ?? '执行工具';
      final detail = data['detail'] as String? ?? '';
      final tool = data['toolName'] as String? ?? '';
      final decision = await showDialog<String>(
        context: context,
        barrierDismissible: false,
        builder: (context) => AlertDialog(
          icon: const Icon(Icons.shield_outlined),
          title: Text(title),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (detail.isNotEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: Theme.of(context).colorScheme.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: SelectableText(
                    detail,
                    style: const TextStyle(fontFamily: 'monospace', fontSize: 13),
                  ),
                ),
              const SizedBox(height: 12),
              Text(
                '权限模式：${_modeLabels[_mode] ?? _mode}。允许后本次工具会立即执行。',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, 'deny'), child: const Text('拒绝')),
            TextButton(
              onPressed: () => Navigator.pop(context, 'allow-session'),
              child: Text('本会话允许 $tool'),
            ),
            FilledButton(onPressed: () => Navigator.pop(context, 'allow'), child: const Text('本次允许')),
          ],
        ),
      );
      if (decision == null) return;
      await widget.client.resolveApproval(data['id'] as String, decision);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    } finally {
      _approvalShowing = false;
    }
  }

  Future<void> _askQuestion(Map<String, dynamic> data) async {
    if (_questionShowing || !mounted) return;
    _questionShowing = true;
    final controller = TextEditingController();
    try {
      final question = data['question'] as String? ?? '';
      final options = (data['options'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList();
      final answer = await showDialog<String>(
        context: context,
        barrierDismissible: false,
        builder: (context) => AlertDialog(
          icon: const Icon(Icons.help_outline_rounded),
          title: const Text('Dela 想问你'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(question),
              if (options.isNotEmpty) ...[
                const SizedBox(height: 14),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final option in options)
                      ActionChip(
                        label: Text(option),
                        onPressed: () => Navigator.pop(context, option),
                      ),
                  ],
                ),
              ],
              const SizedBox(height: 14),
              TextField(
                controller: controller,
                minLines: 1,
                maxLines: 3,
                decoration: const InputDecoration(hintText: '也可以自己写一个回答'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, '（暂时不回答）'),
              child: const Text('先跳过'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(
                context,
                controller.text.trim().isEmpty ? '（没有回答）' : controller.text.trim(),
              ),
              child: const Text('回答'),
            ),
          ],
        ),
      );
      if (answer == null) return;
      await widget.client.answerQuestion(data['id'] as String, answer);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    } finally {
      controller.dispose();
      _questionShowing = false;
    }
  }

  void _onEvent(GatewayEvent event) {
    if (!mounted) return;
    final name = event.name;
    if (name == 'ready') {
      setState(() => _offline = false);
      return;
    }
    if (name == 'socket-error' || name == 'socket-retry') {
      setState(() => _offline = true);
      return;
    }
    if (name == 'mobile:approval-request') {
      unawaited(_askApproval(event.data));
      return;
    }
    if (name == 'mobile:question-request') {
      unawaited(_askQuestion(event.data));
      return;
    }
    if (name == 'mobile:mode') {
      if (event.data['sessionId'] == _sessionId) {
        setState(() => _mode = event.data['mode'] as String? ?? _mode);
      }
      return;
    }
    if (name == 'agent:session-update') {
      final chat = event.data['chat'];
      if (chat is Map<String, dynamic>) {
        setState(() {
          _chat = WorkspaceChat.fromJson(chat);
          _offline = false;
        });
        _scrollToBottom();
      }
      return;
    }
    if (name == 'agent:session-stream') {
      final raw = event.data['message'];
      if (raw is Map<String, dynamic>) _upsert(ChatMessage.fromJson(raw));
      return;
    }
    if (name == 'agent:run-event') {
      final status = event.data['status'] as String? ?? '';
      final running = const {'pending', 'running', 'waiting_input'}.contains(status);
      if (!running) {
        unawaited(_loadChanges());
        unawaited(_loadChildren());
      }
      setState(() {
        _chat = _chat?.copyWith(running: running, activeTool: event.data['activeTool'] as String?);
        if (running && _runStartedAt == null) _runStartedAt = DateTime.now();
        if (!running) _runStartedAt = null;
      });
      return;
    }
    if (name == 'agent:queue') {
      final queued = (event.data['queued'] as List<dynamic>? ?? const []).whereType<String>();
      setState(() => _queued = queued.toList());
    }
  }

  List<String> _queued = const [];
  final List<String> _contextRefs = [];
  int _visibleMessages = 60;

  void _upsert(ChatMessage message) {
    final chat = _chat;
    if (chat == null) return;
    final messages = [...chat.messages];
    final key = message.entryId ?? message.turnId;
    var index = key == null
        ? -1
        : messages.indexWhere((item) => (item.entryId ?? item.turnId) == key);
    if (index < 0 &&
        messages.isNotEmpty &&
        !messages.last.isUser &&
        messages.last.streaming) {
      index = messages.length - 1;
    }
    if (index >= 0) {
      messages[index] = message;
    } else {
      messages.add(message);
    }
    setState(() => _chat = chat.copyWith(messages: messages));
    _scrollToBottom();
  }


  Future<void> _showFiles() async {
    final id = _sessionId;
    if (id == null) return;
    List<String> files;
    try {
      files = await widget.client.files(id);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
      return;
    }
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (context) => SafeArea(
        child: SizedBox(
          height: 420,
          child: Column(
            children: [
              const Padding(
                padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text('引用文件', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                ),
              ),
              Expanded(
                child: files.isEmpty
                    ? const Center(child: Text('工作目录里没有文件'))
                    : ListView.builder(
                        itemCount: files.length,
                        itemBuilder: (context, index) {
                          final path = files[index];
                          return ListTile(
                            dense: true,
                            leading: const Icon(Icons.insert_drive_file_outlined, size: 18),
                            title: Text(path, maxLines: 1, overflow: TextOverflow.ellipsis),
                            onTap: () {
                              if (!_contextRefs.contains(path)) _contextRefs.add(path);
                              Navigator.pop(context);
                              setState(() {});
                            },
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
  Future<void> _showCommands() async {
    final id = _sessionId;
    if (id == null) return;
    List<String> names;
    try {
      final result = await widget.client.rpc('list-commands', {});
      names = (result as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .map((item) => item['name'] as String? ?? '')
          .where((name) => name == 'compact' || name == 'reload')
          .toList();
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
      return;
    }
    if (!mounted) return;
    final pick = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text('命令', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            ),
            for (final name in names)
              ListTile(
                leading: const Icon(Icons.terminal_rounded, size: 20),
                title: Text('/$name'),
                subtitle: Text(name == 'compact' ? '压缩上下文' : '重新加载 Skills'),
                onTap: () => Navigator.pop(context, name),
              ),
          ],
        ),
      ),
    );
    if (pick == null || !mounted) return;
    try {
      final result = await widget.client.rpc('run-command', {
        'sessionId': id,
        'name': pick,
        'args': '',
      });
      if (mounted) {
        setState(() => _chat = WorkspaceChat.fromJson(result as Map<String, dynamic>));
      }
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }
  Future<void> _openAttachmentSheet() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('拍照'),
              onTap: () => Navigator.pop(context, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('从相册选择'),
              onTap: () => Navigator.pop(context, ImageSource.gallery),
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (source != null) await _pickImage(source);
  }

  Future<void> _pickImage(ImageSource source) async {
    try {
      final file = await ImagePicker().pickImage(
        source: source,
        maxWidth: 1600,
        imageQuality: 85,
      );
      if (file == null) return;
      final bytes = await file.readAsBytes();
      final uploaded = await widget.client.uploadImage(bytes, file.name);
      if (!mounted) return;
      setState(() => _pendingImages.add((id: uploaded.id, name: uploaded.name, bytes: bytes)));
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  String? _editingDraft;
  bool _stickToBottom = true;
  final GlobalKey<ScaffoldState> _scaffoldKey = GlobalKey<ScaffoldState>();

  void _startEdit(String text) {
    setState(() {
      _editingDraft = text;
      _input.text = text;
      _input.selection = TextSelection.collapsed(offset: text.length);
    });
  }

  Future<void> _send() async {
    final id = _sessionId;
    final text = _input.text.trim();
    if (id == null || text.isEmpty || _sending) return;
    setState(() {
      _sending = true;
      _runStartedAt = DateTime.now();
    });
    _input.clear();
    try {
      final tokens = _pendingImages.map((image) => '![${image.name}](dela-img:${image.id})').join('\\n');
      final result = await widget.client.rpc('ask', {
        'sessionId': id,
        'text': tokens.isEmpty ? text : '$tokens\\n$text',
        'attachments': <String>[],
        'context': _contextRefs,
        'comments': <Map<String, dynamic>>[],
        if (_editingDraft != null) 'replaceLastUser': true,
      });
      if (!mounted) return;
      final snapshot = result as Map<String, dynamic>;
      final queued = (snapshot['queued'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList();
      setState(() {
        _chat = WorkspaceChat.fromJson(snapshot);
        _pendingImages.clear();
        _contextRefs.clear();
        _editingDraft = null;
        // 运行中被 steer 的消息不在快照里，靠队列条展示，避免“发出去了但看不到”。
        if (queued.isNotEmpty) _queued = queued;
      });
      _scrollToBottom(force: true);
    } catch (error) {
      if (mounted) {
        _input.text = text;
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _stop() async {
    final id = _sessionId;
    if (id == null) return;
    try {
      await widget.client.rpc('cancel-run', {'sessionId': id});
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  Future<void> _pickModel() async {
    final id = _sessionId;
    if (id == null) return;
    try {
      final result = await widget.client.rpc('list-models');
      final providers = (result as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .map(ModelProvider.fromJson)
          .toList();
      if (!mounted) return;
      if (providers.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('这台设备上还没有可用的模型，先在电脑上的 Dela 里配置')),
        );
        return;
      }
      final selection = await showModalBottomSheet<({String providerId, String model})>(
        context: context,
        showDragHandle: true,
        builder: (context) => ListView(
          shrinkWrap: true,
          children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text('选择模型', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            ),
            for (final provider in providers)
              for (final model in provider.models)
                ListTile(
                  title: Text(model),
                  subtitle: Text(provider.name),
                  trailing: _chat?.model == model ? const Icon(Icons.check_rounded) : null,
                  onTap: () => Navigator.pop(context, (providerId: provider.id, model: model)),
                ),
          ],
        ),
      );
      if (selection == null) return;
      final updated = await widget.client.rpc('set-model', {
        'sessionId': id,
        'providerId': selection.providerId,
        'model': selection.model,
      });
      if (mounted) setState(() => _chat = WorkspaceChat.fromJson(updated as Map<String, dynamic>));
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  void _scrollToBottom({bool force = false}) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      final position = _scroll.position;
      if (!force && (!_stickToBottom || position.maxScrollExtent - position.pixels > 240)) {
        return;
      }
      _scroll.animateTo(
        position.maxScrollExtent,
        duration: const Duration(milliseconds: 220),
        curve: Curves.easeOut,
      );
    });
  }

  String get _title => widget.title ?? '对话';

  Future<void> _showUsage(WorkspaceChat chat) async {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final percent = chat.contextPercent ?? 0;
    String k(int? value) {
      if (value == null) return '—';
      if (value < 1000) return '$value';
      return '${(value / 1000).toStringAsFixed(value < 10000 ? 1 : 0)}K';
    }

    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Text('上下文用量', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  const Spacer(),
                  Text(
                    '${percent.toStringAsFixed(1)}%',
                    style: TextStyle(fontSize: 13, color: scheme.onSurfaceVariant),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: (percent / 100).clamp(0.0, 1.0),
                  minHeight: 6,
                  backgroundColor: scheme.surfaceContainerHighest,
                ),
              ),
              const SizedBox(height: 14),
              if (chat.contextTokens == null && chat.contextWindow == null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Text(
                    '当前模型没有返回 token 用量。',
                    style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
                  ),
                ),
              _UsageRow(label: '已用 tokens', value: k(chat.contextTokens)),
              _UsageRow(label: '上下文窗口', value: k(chat.contextWindow)),
              _UsageRow(label: '本轮输入', value: k(chat.inputTokens)),
              _UsageRow(label: '缓存命中', value: k(chat.cachedTokens)),
              _UsageRow(label: '模型', value: '${chat.providerName ?? ''} ${chat.model}'.trim()),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
  }
  String get _statusText {
    final chat = _chat;
    if (_offline) return '重连中';
    if (chat == null) return '连接中';
    if (chat.running) return chat.activeTool == null ? '生成中' : '${chat.activeTool} 运行中';
    if (!chat.configured) return '未配置模型';
    final base = chat.providerName ?? '空闲';
    final percent = chat.contextPercent;
    if (percent == null) return base;
    return '$base · 上下文 ${percent.toStringAsFixed(1)}%';
  }

  Color get _statusColor {
    final chat = _chat;
    if (_offline) return const Color(0xFFEF4444);
    if (chat == null) return const Color(0xFF9CA3AF);
    if (chat.running) return const Color(0xFFF59E0B);
    if (!chat.configured) return const Color(0xFFEF4444);
    return const Color(0xFF10B981);
  }

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.sizeOf(context).width >= 840) {
      return Scaffold(
        body: SafeArea(
          child: Row(
            children: [
              SizedBox(
                width: 300,
                child: SessionPanel(
                  client: widget.client,
                  currentSessionId: _sessionId,
                ),
              ),
              const VerticalDivider(width: 1),
              Expanded(child: _buildChat(context)),
            ],
          ),
        ),
      );
    }
    return _buildChat(context);
  }

  Widget _buildChat(BuildContext context) {
    final theme = Theme.of(context);
    final chat = _chat;
    return Scaffold(
      key: _scaffoldKey,
      drawer: SessionDrawer(client: widget.client, currentSessionId: _sessionId),
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            _header(theme, chat),
            if (chat != null && !chat.configured)
              _Notice(
                icon: Icons.key_off_outlined,
                text: '这台设备上还没有配置模型，先在电脑上的 Dela 里添加模型服务。',
              ),
            if (_error != null) _Notice(icon: Icons.error_outline_rounded, text: _error!, error: true),
            Expanded(child: _messages(theme, chat)),
            if (chat != null && chat.tasks.isNotEmpty)
              _TaskBar(
                tasks: chat.tasks,
                client: widget.client,
                sessionId: widget.sessionId,
              ),
            if (_children.isNotEmpty)
              GestureDetector(
                onTap: _showChildren,
                child: Container(
                  margin: const EdgeInsets.symmetric(horizontal: 12),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.surface,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: theme.colorScheme.outlineVariant),
                  ),
                  child: Row(
                    children: [
                      Icon(Icons.smart_toy_outlined, size: 15, color: theme.colorScheme.onSurfaceVariant),
                      const SizedBox(width: 7),
                      Text(
                        '子 Agent ${_children.length} 个',
                        style: theme.textTheme.labelSmall,
                      ),
                      const Spacer(),
                      Icon(Icons.chevron_right_rounded, size: 16, color: theme.colorScheme.onSurfaceVariant),
                    ],
                  ),
                ),
              ),
            if (widget.readOnly)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                color: theme.colorScheme.surfaceContainerHighest,
                child: Text(
                  '子 Agent 会话 · 只读',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              )
            else
              if (_mode == 'plan')
              Container(
                margin: const EdgeInsets.symmetric(horizontal: 12),
                padding: const EdgeInsets.fromLTRB(12, 2, 6, 2),
                decoration: BoxDecoration(
                  color: theme.colorScheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Icon(Icons.map_outlined, size: 14, color: theme.colorScheme.onSurfaceVariant),
                    const SizedBox(width: 6),
                    const Expanded(
                      child: Text('计划模式：只读建议，确认后再执行', style: TextStyle(fontSize: 11)),
                    ),
                    TextButton(onPressed: () => _changeMode('workspace'), child: const Text('切到工作区')),
                    if (!(chat?.running ?? true) && (chat?.messages.isNotEmpty ?? false))
                      FilledButton(
                        onPressed: () async {
                          await _changeMode('workspace');
                          setState(() => _input.text = '按上面的计划执行');
                          await _send();
                        },
                        child: const Text('执行计划'),
                      ),
                  ],
                ),
              ),
            _composer(theme, chat),
          ],
        ),
      ),
    );
  }

  Widget _header(ThemeData theme, WorkspaceChat? chat) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      child: Row(
        children: [
          _CircleButton(
            icon: Icons.menu_rounded,
            onTap: () => _scaffoldKey.currentState?.openDrawer(),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: GestureDetector(
              onTap: () {
                final current = _chat;
                if (current != null) _showUsage(current);
              },
              child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              decoration: BoxDecoration(
                color: theme.colorScheme.surface,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: theme.colorScheme.outlineVariant),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    _title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  Row(
                    children: [
                      Container(
                        width: 6,
                        height: 6,
                        decoration: BoxDecoration(color: _statusColor, shape: BoxShape.circle),
                      ),
                      const SizedBox(width: 5),
                      Flexible(
                        child: GestureDetector(
                          onTap: chat == null ? null : () => _showUsage(chat),
                          child: Text(
                          _statusText,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                            fontSize: 10.5,
                          ),
                          ),
                        ),
                      ),
                    ],
                  ),
        ],
      ),
            ),
          ),
          ),
          const SizedBox(width: 8),
          _PillButton(
            onTap: _pickModel,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.auto_awesome_rounded, size: 13, color: theme.colorScheme.primary),
                const SizedBox(width: 4),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 76),
                  child: Text(
                    chat == null || chat.model.isEmpty ? '模型' : chat.model,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600),
                  ),
                ),
                Icon(Icons.expand_more_rounded, size: 14, color: theme.colorScheme.onSurfaceVariant),
              ],
            ),
          ),
          const SizedBox(width: 6),
          PopupMenuButton<String>(
            tooltip: '权限模式',
            onSelected: _changeMode,
            itemBuilder: (context) => [
              for (final entry in _modeLabels.entries)
                PopupMenuItem(
                  value: entry.key,
                  child: Row(
                    children: [
                      Icon(
                        _mode == entry.key
                            ? Icons.radio_button_checked
                            : Icons.radio_button_unchecked,
                        size: 18,
                      ),
                      const SizedBox(width: 8),
                      Text(entry.value),
                    ],
                  ),
                ),
            ],
            child: Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                color: theme.colorScheme.surface,
                shape: BoxShape.circle,
                border: Border.all(color: theme.colorScheme.outlineVariant),
              ),
              child: Icon(
                _mode == 'full'
                    ? Icons.gpp_maybe_outlined
                    : _mode == 'read-only'
                    ? Icons.lock_outline_rounded
                    : Icons.shield_outlined,
                size: 18,
                color: _mode == 'full'
                    ? theme.colorScheme.primary
                    : theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
    );
  }

  int _messageStart(WorkspaceChat chat) =>
      chat.messages.length > _visibleMessages ? chat.messages.length - _visibleMessages : 0;

  int _itemCount(WorkspaceChat chat) {
    final start = _messageStart(chat);
    final offset = start > 0 ? 1 : 0;
    return chat.messages.length - start + offset + (chat.running ? 1 : 0);
  }
  Widget _messages(ThemeData theme, WorkspaceChat? chat) {
    if (chat == null) {
      return const Center(child: CircularProgressIndicator());
    }
    if (chat.messages.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 40),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 64,
                height: 64,
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: [Color(0xFF4176E6), Color(0xFF7AAAFF)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(22),
                ),
                alignment: Alignment.center,
                child: const Text(
                  'D',
                  style: TextStyle(fontSize: 32, height: 1, fontWeight: FontWeight.w800, color: Colors.white),
                ),
              ),
              const SizedBox(height: 16),
              Text(
                '问 Dela 任何事',
                style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 6),
              Text(
                '它会在电脑上读写文件、跑命令，并把结果带回来。',
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
              ),
            ],
          ),
        ),
      );
    }
    return ListView.builder(
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
      itemCount: _itemCount(chat),
      itemBuilder: (context, index) {
        final start = _messageStart(chat);
        final offset = start > 0 ? 1 : 0;
        if (start > 0 && index == 0) {
          return Center(
            child: TextButton(
              onPressed: () => setState(() => _visibleMessages += 60),
              child: const Text('加载更早的消息'),
            ),
          );
        }
        final messageIndex = start + index - offset;
        final lastUser = chat.messages.lastIndexWhere((item) => item.isUser);
        final lastAssistant = chat.messages.lastIndexWhere((item) => !item.isUser);
        if (messageIndex >= chat.messages.length) {
          return _Thinking(activeTool: chat.activeTool);
        }
        return _MessageTile(
          message: chat.messages[messageIndex],
          client: widget.client,
          sessionId: widget.sessionId,
          changes: _changesAt(chat, messageIndex),
          onEditResend: messageIndex == lastUser ? _startEdit : null,
          onRetry: !chat.running && messageIndex == lastAssistant ? _retryLast : null,
        );
      },
    );
  }

  Widget _composer(ThemeData theme, WorkspaceChat? chat) {
    final running = chat?.running ?? false;
    final scheme = theme.colorScheme;
    final elapsed = _runStartedAt == null
        ? null
        : DateTime.now().difference(_runStartedAt!).inSeconds;
    final canSend = _input.text.trim().isNotEmpty || _pendingImages.isNotEmpty;
    return Padding(
      padding: EdgeInsets.fromLTRB(12, 4, 12, 8 + MediaQuery.of(context).padding.bottom * 0.2),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_editingDraft != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  Icon(Icons.edit_outlined, size: 14, color: scheme.onSurfaceVariant),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      '将替换上一条消息，重新发送',
                      style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                  ),
                  TextButton(
                    onPressed: () => setState(() {
                      _editingDraft = null;
                      _input.clear();
                    }),
                    child: const Text('取消编辑'),
                  ),
                ],
              ),
            ),          if (_contextRefs.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Wrap(
                spacing: 6,
                runSpacing: 4,
                children: [
                  for (final path in _contextRefs)
                    InputChip(
                      label: Text(
                        path,
                        style: const TextStyle(fontSize: 11),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      onDeleted: () => setState(() => _contextRefs.remove(path)),
                    ),
                ],
              ),
            ),          if (_queued.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      '已排队 ${_queued.length} 条，本轮结束后送达',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                  ),
                  TextButton(
                    onPressed: () async {
                      final id = _sessionId;
                      if (id == null) return;
                      try {
                        await widget.client.withdrawQueued(id);
                        if (mounted) setState(() => _queued = const []);
                      } catch (error) {
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
                        }
                      }
                    },
                    child: const Text('撤回'),
                  ),
                ],
              ),
            ),
          if (_pendingImages.isNotEmpty)
            SizedBox(
              height: 62,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.only(bottom: 8),
                itemCount: _pendingImages.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (context, index) {
                  final image = _pendingImages[index];
                  return Stack(
                    children: [
                      ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: Image.memory(image.bytes, width: 54, height: 54, fit: BoxFit.cover),
                      ),
                      Positioned(
                        right: -4,
                        top: -4,
                        child: GestureDetector(
                          onTap: () => setState(() => _pendingImages.removeAt(index)),
                          child: Container(
                            padding: const EdgeInsets.all(2),
                            decoration: BoxDecoration(
                              color: scheme.surface,
                              shape: BoxShape.circle,
                              border: Border.all(color: scheme.outlineVariant),
                            ),
                            child: Icon(Icons.close_rounded, size: 12, color: scheme.onSurface),
                          ),
                        ),
                      ),
                    ],
                  );
                },
              ),
            ),
          if (running)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(
                color: scheme.surface,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: scheme.outlineVariant),
              ),
              child: Row(
                children: [
                  const SizedBox(
                    width: 12,
                    height: 12,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      chat?.activeTool == null ? '正在处理…' : '${chat!.activeTool} 运行中',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.labelSmall?.copyWith(fontFamily: 'monospace'),
                    ),
                  ),
                  if (elapsed != null)
                    Text(
                      '0:${elapsed.toString().padLeft(2, '0')}',
                      style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                ],
              ),
            ),
          Container(
            padding: const EdgeInsets.fromLTRB(6, 6, 6, 6),
            decoration: BoxDecoration(
              color: scheme.surface,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: scheme.outlineVariant),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                _CircleButton(
                  icon: Icons.add_rounded,
                  size: 38,
                  filled: false,
                  onTap: _openAttachmentSheet,
                ),
                _CircleButton(
                  icon: Icons.terminal_rounded,
                  size: 38,
                  filled: false,
                  onTap: _showCommands,
                ),
                _CircleButton(
                  icon: Icons.alternate_email_rounded,
                  size: 38,
                  filled: false,
                  onTap: _showFiles,
                ),
                Expanded(
                  child: TextField(
                    controller: _input,
                    minLines: 1,
                    maxLines: 5,
                    onChanged: (_) => setState(() {}),
                    textCapitalization: TextCapitalization.sentences,
                    decoration: InputDecoration(
                      hintText: running ? '输入补充，当前步骤后送达' : '发消息给 Dela',
                      filled: false,
                      border: InputBorder.none,
                      enabledBorder: InputBorder.none,
                      focusedBorder: InputBorder.none,
                      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                    ),
                    onSubmitted: (_) => _send(),
                  ),
                ),
                const SizedBox(width: 4),
                GestureDetector(
                  onTap: running ? _stop : (canSend ? _send : null),
                  child: Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: running
                          ? scheme.primary
                          : canSend
                          ? scheme.primary
                          : scheme.surfaceContainerHighest,
                      shape: BoxShape.circle,
                    ),
                    child: _sending
                        ? const Padding(
                            padding: EdgeInsets.all(11),
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : Icon(
                            running ? Icons.stop_rounded : Icons.arrow_upward_rounded,
                            size: 20,
                            color: running || canSend ? Colors.white : scheme.onSurfaceVariant,
                          ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CircleButton extends StatelessWidget {
  const _CircleButton({
    required this.icon,
    required this.onTap,
    this.size = 40,
    this.filled = true,
  });

  final IconData icon;
  final VoidCallback? onTap;
  final double size;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return InkWell(
      onTap: onTap,
      customBorder: const CircleBorder(),
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: filled ? scheme.surface : Colors.transparent,
          shape: BoxShape.circle,
          border: filled ? Border.all(color: scheme.outlineVariant) : null,
        ),
        child: Icon(icon, size: 20, color: scheme.onSurface),
      ),
    );
  }
}

class _PillButton extends StatelessWidget {
  const _PillButton({required this.child, required this.onTap});

  final Widget child;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        height: 40,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(
          color: scheme.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: scheme.outlineVariant),
        ),
        child: Center(child: child),
      ),
    );
  }
}

class _MessageTile extends StatefulWidget {
  const _MessageTile({
    required this.message,
    required this.client,
    this.changes,
    this.sessionId,
    this.onEditResend,
    this.onRetry,
  });

  final ChatMessage message;
  final GatewayClient client;
  final TurnChanges? changes;
  final String? sessionId;
  final ValueChanged<String>? onEditResend;
  final VoidCallback? onRetry;

  @override
  State<_MessageTile> createState() => _MessageTileState();
}

class _MessageTileState extends State<_MessageTile> {
  bool _reasoningOpen = false;
  bool _toolsOpen = true;

  Future<void> _showAssistantActions(BuildContext context) async {
    final action = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.copy_rounded),
              title: const Text('复制'),
              onTap: () => Navigator.pop(context, 'copy'),
            ),
            if (widget.onRetry != null)
              ListTile(
                leading: const Icon(Icons.refresh_rounded),
                title: const Text('重试这条回答'),
                onTap: () => Navigator.pop(context, 'retry'),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (!context.mounted || action == null) return;
    if (action == 'copy') {
      Clipboard.setData(ClipboardData(text: widget.message.body));
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已复制回复')));
    } else if (action == 'retry') {
      widget.onRetry?.call();
    }
  }
  Future<void> _showUserActions(BuildContext context) async {
    final action = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.copy_rounded),
              title: const Text('复制'),
              onTap: () => Navigator.pop(context, 'copy'),
            ),
            if (widget.onEditResend != null)
              ListTile(
                leading: const Icon(Icons.edit_outlined),
                title: const Text('编辑并重发'),
                onTap: () => Navigator.pop(context, 'edit'),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (!context.mounted || action == null) return;
    if (action == 'copy') {
      Clipboard.setData(ClipboardData(text: widget.message.body));
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已复制')));
    } else if (action == 'edit') {
      widget.onEditResend?.call(widget.message.body);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final message = widget.message;
    final scheme = theme.colorScheme;
    if (message.isUser) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Align(
            alignment: Alignment.centerRight,
            child: GestureDetector(
              onLongPress: () => _showUserActions(context),
              child: Container(
              margin: const EdgeInsets.only(bottom: 14, left: 52),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
              decoration: BoxDecoration(
                color: scheme.surfaceContainerHighest,
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(20),
                  topRight: Radius.circular(20),
                  bottomLeft: Radius.circular(20),
                  bottomRight: Radius.circular(6),
                ),
              ),
              child: SelectableText(
                message.body,
                style: TextStyle(color: scheme.onPrimaryContainer, height: 1.45, fontSize: 14.5),
              ),
            ),
            ),
          ),
          if (message.images.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: _MessageImages(client: widget.client, images: message.images),
            ),
        ],
      );
    }

    final reasoning = message.reasoning;
    final tools = message.allTools;
    return GestureDetector(
      onLongPress: () => _showAssistantActions(context),
      child: Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (tools.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => setState(() => _toolsOpen = !_toolsOpen),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.check_circle_outline_rounded, size: 14, color: scheme.onSurfaceVariant),
                      const SizedBox(width: 6),
                      Text(
                        '${message.streaming ? '执行中' : '已完成'} · ${tools.length} 次工具调用',
                        style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                      ),
                      const SizedBox(width: 2),
                      Icon(
                        _toolsOpen ? Icons.expand_less_rounded : Icons.expand_more_rounded,
                        size: 16,
                        color: scheme.onSurfaceVariant,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          if (_toolsOpen && tools.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Column(
                children: [
                  for (final tool in tools)
                    ToolCard(tool: tool, onTap: () => _showToolSheet(context, tool)),
                ],
              ),
            ),
          if (reasoning.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: InkWell(
                borderRadius: BorderRadius.circular(10),
                onTap: () => setState(() => _reasoningOpen = !_reasoningOpen),
                child: Row(
                  children: [
                    Icon(Icons.auto_awesome_rounded, size: 13, color: scheme.onSurfaceVariant),
                    const SizedBox(width: 5),
                    Text(
                      '思考过程',
                      style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                    Icon(
                      _reasoningOpen ? Icons.expand_less_rounded : Icons.expand_more_rounded,
                      size: 15,
                      color: scheme.onSurfaceVariant,
                    ),
                  ],
                ),
              ),
            ),
          if (_reasoningOpen && reasoning.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8, left: 2),
              child: Text(
                reasoning,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: scheme.onSurfaceVariant,
                  height: 1.55,
                ),
              ),
            ),
          if (message.body.isEmpty && message.streaming)
            Row(
              children: [
                const SizedBox(
                  width: 12,
                  height: 12,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
                const SizedBox(width: 8),
                Text(
                  '思考中…',
                  style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
                ),
              ],
            )
          else if (message.body.isNotEmpty)
            MarkdownText(message.body),
          if (message.images.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: _MessageImages(client: widget.client, images: message.images),
            ),
          if (widget.changes != null && widget.changes!.files.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: _ChangesCard(
                changes: widget.changes!,
                client: widget.client,
                sessionId: widget.sessionId,
              ),
            ),
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(
              children: [
                if (message.startedAt != null)
                  Text(
                    formatClock(message.startedAt!),
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: scheme.onSurfaceVariant.withValues(alpha: 0.6),
                    ),
                  ),
                if (message.interrupted || message.stopped) ...[
                  const SizedBox(width: 6),
                  Text(
                    message.stopped ? '已停止' : '已中断',
                    style: theme.textTheme.labelSmall?.copyWith(color: scheme.error),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
      ),
    );
  }
}

class _Thinking extends StatelessWidget {
  const _Thinking({this.activeTool});

  final String? activeTool;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    Widget bar(double factor) => FractionallySizedBox(
      widthFactor: factor,
      alignment: Alignment.centerLeft,
      child: Container(
        height: 10,
        margin: const EdgeInsets.only(bottom: 6),
        decoration: BoxDecoration(
          color: scheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(5),
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          bar(1),
          bar(0.86),
          bar(0.55),
          Row(
            children: [
              const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2)),
              const SizedBox(width: 8),
              Text(
                activeTool == null ? '正在处理…' : '$activeTool 运行中…',
                style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.icon, required this.text, this.error = false});

  final IconData icon;
  final String text;
  final bool error;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final color = error ? scheme.error : scheme.tertiary;
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.symmetric(horizontal: 12),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Icon(icon, size: 15, color: color),
          const SizedBox(width: 8),
          Expanded(
            child: Text(text, style: TextStyle(fontSize: 11.5, color: color, height: 1.4)),
          ),
        ],
      ),
    );
  }
}

class _TaskBar extends StatefulWidget {
  const _TaskBar({required this.tasks, required this.client, this.sessionId});

  final List<BackgroundTask> tasks;
  final GatewayClient client;
  final String? sessionId;

  @override
  State<_TaskBar> createState() => _TaskBarState();
}

class _TaskBarState extends State<_TaskBar> {
  bool _open = false;

  String _elapsed(BackgroundTask task) {
    final started = task.startedAt;
    if (started == null) return '运行中';
    final diff = DateTime.now().difference(started);
    if (diff.inMinutes < 1) return '${diff.inSeconds} 秒';
    if (diff.inHours < 1) return '${diff.inMinutes} 分 ${diff.inSeconds % 60} 秒';
    return '${diff.inHours} 小时 ${diff.inMinutes % 60} 分';
  }

  Future<void> _stop(BackgroundTask task) async {
    final id = widget.sessionId;
    if (id == null) return;
    try {
      await widget.client.stopTask(id, task.id);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('已请求停止：${task.label}')),
        );
      }
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final count = widget.tasks.length;
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.symmetric(horizontal: 12),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      decoration: BoxDecoration(
        color: scheme.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: scheme.outlineVariant),
      ),
      child: Column(
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: () => setState(() => _open = !_open),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                children: [
                  Icon(Icons.dns_outlined, size: 14, color: scheme.onSurfaceVariant),
                  const SizedBox(width: 6),
                  Text(
                    '后台任务 $count 个',
                    style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600),
                  ),
                  const Spacer(),
                  if (widget.tasks.isEmpty)
                    Text('无', style: theme.textTheme.labelSmall)
                  else
                    Text(
                      widget.tasks.map((task) => task.label).join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                  const SizedBox(width: 4),
                  Icon(
                    _open ? Icons.expand_less_rounded : Icons.expand_more_rounded,
                    size: 16,
                    color: scheme.onSurfaceVariant,
                  ),
                ],
              ),
            ),
          ),
          if (_open)
            for (final task in widget.tasks)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  children: [
                    Icon(
                      task.kind == 'bash' ? Icons.terminal_rounded : Icons.smart_toy_outlined,
                      size: 15,
                      color: scheme.onSurfaceVariant,
                    ),
                    const SizedBox(width: 7),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            task.label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.labelMedium,
                          ),
                          Text(
                            _elapsed(task),
                            style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      tooltip: '停止',
                      onPressed: () => _stop(task),
                      icon: Icon(Icons.stop_circle_outlined, size: 18, color: scheme.error),
                    ),
                  ],
                ),
              ),
        ],
      ),
    );
  }
}
Future<void> _showToolSheet(BuildContext context, ToolResult tool) {
  final theme = Theme.of(context);
  final scheme = theme.colorScheme;
  final input = tool.input == null ? '' : const JsonEncoder.withIndent('  ').convert(tool.input);
  final output = tool.text ?? '';
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (context) => ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.75),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Icon(
                  tool.isError ? Icons.error_outline_rounded : Icons.terminal_rounded,
                  size: 18,
                  color: tool.isError ? scheme.error : scheme.primary,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    tool.name,
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                      fontFamily: 'monospace',
                    ),
                  ),
                ),
                Text(
                  tool.isError ? '失败' : (tool.finished ? '完成' : '执行中'),
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: tool.isError ? scheme.error : scheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
            if (input.isNotEmpty) ...[
              const SizedBox(height: 14),
              Text('输入', style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant)),
              const SizedBox(height: 6),
              Flexible(
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: scheme.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: SingleChildScrollView(
                    child: SelectableText(
                      input,
                      style: theme.textTheme.bodySmall?.copyWith(fontFamily: 'monospace', height: 1.5),
                    ),
                  ),
                ),
              ),
            ],
            if (output.isNotEmpty) ...[
              const SizedBox(height: 14),
              Row(
                children: [
                  Text('输出', style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant)),
                  const Spacer(),
                  TextButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: output));
                      Navigator.of(context).pop();
                    },
                    icon: const Icon(Icons.copy_rounded, size: 14),
                    label: const Text('复制'),
                  ),
                ],
              ),
              Flexible(
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: scheme.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: SingleChildScrollView(
                    child: SelectableText(
                      output,
                      style: theme.textTheme.bodySmall?.copyWith(fontFamily: 'monospace', height: 1.5),
                    ),
                  ),
                ),
              ),
            ],
            if (tool.image != null) ...[
              const SizedBox(height: 14),
              Text('图片', style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant)),
              const SizedBox(height: 6),
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: Image.memory(base64Decode(tool.image!.data), fit: BoxFit.contain),
              ),
            ],
          ],
        ),
      ),
    ),
  );
}

class _MessageImages extends StatefulWidget {
  const _MessageImages({required this.client, required this.images});

  final GatewayClient client;
  final List<({String id, String name})> images;

  @override
  State<_MessageImages> createState() => _MessageImagesState();
}

class _MessageImagesState extends State<_MessageImages> {
  static final Map<String, Uint8List?> _cache = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    for (final image in widget.images) {
      if (_cache.containsKey(image.id)) continue;
      try {
        final cached = await MediaCache.read(image.id);
        if (cached != null) {
          _cache[image.id] = cached;
        } else {
          final url = await widget.client.mediaPreview(image.id);
          final bytes = url == null ? null : base64Decode(url.split(',').last);
          _cache[image.id] = bytes;
          if (bytes != null) await MediaCache.write(image.id, bytes);
        }
      } catch (_) {
        _cache[image.id] = null;
      }
      if (mounted) setState(() {});
    }
  }

  @override
  Widget build(BuildContext context) {
    final bytes = [
      for (final image in widget.images)
        if (_cache[image.id] != null) _cache[image.id]!,
    ];
    if (bytes.isEmpty) {
      return Row(
        children: [
          Icon(Icons.image_outlined, size: 14, color: Theme.of(context).colorScheme.outline),
          const SizedBox(width: 4),
          Text(
            '${widget.images.length} 张图片',
            style: Theme.of(context).textTheme.labelSmall,
          ),
        ],
      );
    }
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        for (final data in bytes)
          GestureDetector(
            onTap: () => _openFullscreen(context, data),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Image.memory(data, width: 148, height: 148, fit: BoxFit.cover),
            ),
          ),
      ],
    );
  }
}
/// 一轮结束后的文件改动卡：默认一行，点开看文件与 diff。
class _ChangesCard extends StatefulWidget {
  const _ChangesCard({required this.changes, required this.client, this.sessionId});

  final TurnChanges changes;
  final GatewayClient client;
  final String? sessionId;

  @override
  State<_ChangesCard> createState() => _ChangesCardState();
}

class _ChangesCardState extends State<_ChangesCard> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final changes = widget.changes;
    final count = changes.files.length;
    return Container(
      decoration: BoxDecoration(
        color: scheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: scheme.outlineVariant),
      ),
      child: Column(
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(10),
            onTap: widget.sessionId == null ? null : () => setState(() => _open = !_open),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Row(
                children: [
                  Icon(Icons.description_outlined, size: 16, color: scheme.onSurfaceVariant),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      '已改动 $count 个文件',
                      style: theme.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w600),
                    ),
                  ),
                  if (changes.added + changes.deleted > 0)
                    Text(
                      '+${changes.added} -${changes.deleted}',
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: scheme.onSurfaceVariant,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                  const SizedBox(width: 4),
                  Icon(
                    _open ? Icons.expand_less_rounded : Icons.expand_more_rounded,
                    size: 18,
                    color: scheme.onSurfaceVariant,
                  ),
                ],
              ),
            ),
          ),
          if (_open)
            for (final file in changes.files)
              InkWell(
                onTap: file.textDiff ? () => _openDiff(context, file) : null,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 2, 10, 8),
                  child: Row(
                    children: [
                      Icon(
                        switch (file.status) {
                          'added' => Icons.add_circle_outline_rounded,
                          'deleted' => Icons.remove_circle_outline_rounded,
                          _ => Icons.edit_outlined,
                        },
                        size: 15,
                        color: scheme.onSurfaceVariant,
                      ),
                      const SizedBox(width: 7),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              file.path,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodySmall,
                            ),
                            Text(
                              '${switch (file.status) { 'added' => '新增', 'deleted' => '删除', _ => '修改' }}'
                              ' · +${file.added} -${file.deleted}',
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Icon(
                        file.textDiff ? Icons.chevron_right_rounded : Icons.lock_outline_rounded,
                        size: 15,
                        color: scheme.onSurfaceVariant,
                      ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }

  Future<void> _openDiff(BuildContext context, FileChange file) async {
    final id = widget.sessionId;
    if (id == null) return;
    FileChangeDetail? detail;
    String? error;
    try {
      detail = await widget.client.readTurnFileChange(id, widget.changes.turnId, file.path);
    } catch (caught) {
      error = '$caught';
    }
    if (!context.mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.7,
        maxChildSize: 0.95,
        builder: (context, controller) => Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  file.path,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                ),
              ),
            ),
            Expanded(
              child: error != null
                  ? Center(child: Text(error, style: const TextStyle(color: Color(0xFFEC1313))))
                  : detail == null
                  ? const Center(child: CircularProgressIndicator())
                  : SingleChildScrollView(
                      controller: controller,
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                      child: _DiffView(detail: detail),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
class _DiffView extends StatefulWidget {
  const _DiffView({required this.detail});

  final FileChangeDetail detail;

  @override
  State<_DiffView> createState() => _DiffViewState();
}

class _DiffViewState extends State<_DiffView> {
  bool _full = false;

  @override
  Widget build(BuildContext context) {
    final detail = widget.detail;
    final patch = detail.patch ?? detail.note ?? '';
    final full = detail.after ?? detail.before ?? '';
    final text = _full ? (full.isEmpty ? patch : full) : (patch.isEmpty ? full : patch);
    final lines = text.split('\n');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            SegmentedButton<bool>(
              showSelectedIcon: false,
              style: const ButtonStyle(visualDensity: VisualDensity.compact),
              segments: const [
                ButtonSegment(value: false, label: Text('差异')),
                ButtonSegment(value: true, label: Text('全文')),
              ],
              selected: {_full},
              onSelectionChanged: (selection) => setState(() => _full = selection.first),
            ),
            const Spacer(),
            IconButton(
              tooltip: '复制',
              onPressed: () {
                Clipboard.setData(ClipboardData(text: text));
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('已复制文件内容')),
                );
              },
              icon: const Icon(Icons.copy_rounded, size: 18),
            ),
          ],
        ),
        const SizedBox(height: 6),
        for (final line in lines)
          Container(
            width: double.infinity,
            color: !_full && line.startsWith('+')
                ? const Color(0x1416A34A)
                : !_full && line.startsWith('-')
                ? const Color(0x14EF4444)
                : null,
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
            child: SelectableText(
              line,
              style: const TextStyle(fontFamily: 'monospace', fontSize: 12, height: 1.5),
            ),
          ),
      ],
    );
  }
}
class _UsageRow extends StatelessWidget {
  const _UsageRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        children: [
          Text(
            label,
            style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
          const Spacer(),
          Text(value, style: theme.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}
void _openFullscreen(BuildContext context, Uint8List data) {
  showDialog<void>(
    context: context,
    barrierColor: Colors.black,
    builder: (context) => GestureDetector(
      onTap: () => Navigator.of(context).pop(),
      child: Container(
        color: Colors.black,
        alignment: Alignment.center,
        child: InteractiveViewer(
          minScale: 0.8,
          maxScale: 4,
          child: Image.memory(data, fit: BoxFit.contain),
        ),
      ),
    ),
  );
}




























