import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:material_ui/material_ui.dart';

import '../core/gateway.dart';
import '../core/models.dart';
import '../core/pairing.dart';
import 'archived_page.dart';
import 'chat_page.dart';
import 'theme.dart';

class SessionsPage extends StatefulWidget {
  const SessionsPage({
    super.key,
    required this.client,
    required this.pairing,
    this.resume,
    this.onPickHost,
  });

  final GatewayClient client;
  final Pairing pairing;
  final ValueListenable<int>? resume;
  final Future<void> Function()? onPickHost;

  @override
  State<SessionsPage> createState() => _SessionsPageState();
}

class _SessionsPageState extends State<SessionsPage> {
  final _search = TextEditingController();
  List<SessionSummary>? _sessions;
  String? _error;
  bool _loading = true;
  String _query = '';
  Map<String, String> _projects = const {};
  String? _projectId;

  GatewayClient get _client => widget.client;

  @override
  void initState() {
    super.initState();
    widget.resume?.addListener(_load);
    _load();
  }

  @override
  void dispose() {
    widget.resume?.removeListener(_load);
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await _client.rpc('list-sessions', {
        'projectId': _projectId,
        'query': _query,
      });
      final sessions = (result as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .map(SessionSummary.fromJson)
          .toList();
      final projects = await _client.projects().catchError((_) => <String, String>{});
      if (mounted) {
        setState(() {
          _sessions = sessions;
          _projects = projects;
        });
      }
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _rename(SessionSummary session) async {
    final controller = TextEditingController(text: session.title);
    final title = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('重命名对话'),
        content: TextField(controller: controller, autofocus: true),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('取消')),
          FilledButton(
            onPressed: () => Navigator.pop(context, controller.text.trim()),
            child: const Text('保存'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (title == null || title.isEmpty) return;
    try {
      await _client.renameSession(session.id, title);
      await _load();
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  Future<void> _setVisibility(SessionSummary session, {bool? pinned, bool? archived}) async {
    try {
      await _client.setSessionVisibility(session.id, pinned: pinned, archived: archived);
      await _load();
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  Future<void> _openArchived() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => ArchivedPage(client: _client)),
    );
    await _load();
  }

  Future<void> _showActions(SessionSummary session) async {
    final scheme = Theme.of(context).colorScheme;
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  session.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
            ),
            ListTile(
              leading: const Icon(Icons.edit_outlined),
              title: const Text('重命名'),
              onTap: () {
                Navigator.pop(context);
                _rename(session);
              },
            ),
            ListTile(
              leading: Icon(session.pinned ? Icons.push_pin_rounded : Icons.push_pin_outlined),
              title: Text(session.pinned ? '取消置顶' : '置顶'),
              onTap: () {
                Navigator.pop(context);
                _setVisibility(session, pinned: !session.pinned);
              },
            ),
            ListTile(
              leading: Icon(Icons.inventory_2_outlined, color: scheme.error),
              title: Text('归档', style: TextStyle(color: scheme.error)),
              onTap: () {
                Navigator.pop(context);
                _setVisibility(session, archived: true);
              },
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }

  void _submitSearch(String value) {
    final query = value.trim();
    if (query == _query) return;
    setState(() => _query = query);
    _load();
  }

  Future<void> _newChat() async {
    try {
      final result = await _client.rpc('create-session', {'projectId': null});
      final chat = WorkspaceChat.fromJson(result as Map<String, dynamic>);
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => ChatPage(
            client: _client,
            initialChat: chat,
            title: '新对话',
            resume: widget.resume,
          ),
        ),
      );
      await _load();
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  Future<void> _open(SessionSummary session) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChatPage(
          client: _client,
          sessionId: session.id,
          title: session.title,
          resume: widget.resume,
        ),
      ),
    );
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 10, 12, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Dela',
                          style: theme.textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                            letterSpacing: -0.3,
                          ),
                        ),
                        InkWell(
                          borderRadius: BorderRadius.circular(8),
                          onTap: widget.onPickHost == null
                              ? null
                              : () => widget.onPickHost!(),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 2),
                            child: Row(
                              children: [
                                Container(
                                  width: 6,
                                  height: 6,
                                  decoration: BoxDecoration(
                                    color: _error == null
                                        ? const Color(0xFF10B981)
                                        : theme.colorScheme.error,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  widget.pairing.label,
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    color: theme.colorScheme.onSurfaceVariant,
                                  ),
                                ),
                                const SizedBox(width: 3),
                                Icon(
                                  Icons.swap_horiz_rounded,
                                  size: 13,
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  PopupMenuButton<String>(
                    tooltip: '更多',
                    onSelected: (_) => _openArchived(),
                    itemBuilder: (context) => const [
                      PopupMenuItem(value: 'archived', child: Text('已归档')),
                    ],
                    icon: const Icon(Icons.more_horiz_rounded),
                  ),
                  _HeaderButton(icon: Icons.refresh_rounded, onTap: _load),
                  const SizedBox(width: 8),
                  _HeaderButton(icon: Icons.add_rounded, onTap: _newChat, primary: true),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
              child: TextField(
                controller: _search,
                textInputAction: TextInputAction.search,
                onSubmitted: _submitSearch,
                decoration: InputDecoration(
                  hintText: '搜索对话',
                  prefixIcon: const Icon(Icons.search_rounded, size: 20),
                  contentPadding: const EdgeInsets.symmetric(vertical: 12),
                  suffixIcon: _query.isEmpty
                      ? null
                      : IconButton(
                          onPressed: () {
                            _search.clear();
                            _submitSearch('');
                          },
                          icon: const Icon(Icons.close_rounded, size: 18),
                        ),
                ),
              ),
            ),
            if (_projects.isNotEmpty)
              SizedBox(
                height: 36,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: const Text('默认'),
                        selected: _projectId == null,
                        onSelected: (_) {
                          setState(() => _projectId = null);
                          _load();
                        },
                      ),
                    ),
                    for (final entry in _projects.entries)
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(entry.value),
                          selected: _projectId == entry.key,
                          onSelected: (_) {
                            setState(() => _projectId = entry.key);
                            _load();
                          },
                        ),
                      ),
                  ],
                ),
              ),
            Expanded(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 760),
                  child: RefreshIndicator(onRefresh: _load, child: _body(theme)),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _body(ThemeData theme) {
    final scheme = theme.colorScheme;
    if (_loading && _sessions == null) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return ListView(
        padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 80),
        children: [
          Icon(Icons.cloud_off_rounded, size: 44, color: scheme.outline),
          const SizedBox(height: 16),
          Text('连不上 Dela', textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
          const SizedBox(height: 8),
          Text(
            _error!,
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
          ),
          const SizedBox(height: 20),
          Center(child: OutlinedButton(onPressed: _load, child: const Text('重试'))),
        ],
      );
    }
    final sessions = _sessions ?? const <SessionSummary>[];
    if (sessions.isEmpty) {
      return ListView(
        padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 80),
        children: [
          Center(
            child: Container(
              width: 68,
              height: 68,
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [Color(0xFF5B4CDB), Color(0xFF8B7CF6)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(24),
              ),
              alignment: Alignment.center,
              child: const Text(
                'D',
                style: TextStyle(fontSize: 34, height: 1, fontWeight: FontWeight.w800, color: Colors.white),
              ),
            ),
          ),
          const SizedBox(height: 18),
          Text(
            '还没有对话',
            textAlign: TextAlign.center,
            style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          Text(
            '点右上角新建一个。对话记录保存在运行网关的那台设备上。',
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
          ),
        ],
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      itemCount: sessions.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (context, index) {
        final session = sessions[index];
        return Material(
          color: scheme.surface,
          borderRadius: BorderRadius.circular(12),
          child: InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: () => _open(session),
            onLongPress: () => _showActions(session),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
              child: Row(
                children: [
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: scheme.surfaceContainerHighest,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Icon(Icons.forum_outlined, size: 19, color: scheme.primary),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          session.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.titleSmall?.copyWith(
                            fontWeight: FontWeight.w600,
                            fontSize: 14.5,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Row(
                          children: [
                            if (_projects[session.projectId] != null) ...[
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                decoration: BoxDecoration(
                                  color: scheme.surfaceContainerHighest,
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  _projects[session.projectId]!,
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    fontSize: 10,
                                    color: scheme.onSurfaceVariant,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 6),
                            ],
                            Text(
                              formatRelative(session.updatedAt),
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  if (session.pinned)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: Icon(Icons.push_pin_outlined, size: 15, color: scheme.outline),
                    ),
                  Icon(
                    Icons.chevron_right_rounded,
                    size: 20,
                    color: scheme.onSurfaceVariant.withValues(alpha: 0.5),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _HeaderButton extends StatelessWidget {
  const _HeaderButton({required this.icon, required this.onTap, this.primary = false});

  final IconData icon;
  final VoidCallback onTap;
  final bool primary;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return InkWell(
      onTap: onTap,
      customBorder: const CircleBorder(),
      child: Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: primary ? scheme.primary : scheme.surface,
          shape: BoxShape.circle,
          border: primary ? null : Border.all(color: scheme.outlineVariant),
        ),
        child: Icon(icon, size: 20, color: primary ? Colors.white : scheme.onSurface),
      ),
    );
  }
}









