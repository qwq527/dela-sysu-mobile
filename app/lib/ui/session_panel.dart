import 'package:material_ui/material_ui.dart';

import '../core/gateway.dart';
import '../core/models.dart';
import 'chat_page.dart';
import 'theme.dart';

/// 会话列表面板：抽屉与宽屏双栏共用。
class SessionPanel extends StatefulWidget {
  const SessionPanel({
    super.key,
    required this.client,
    this.currentSessionId,
    this.onSelect,
  });

  final GatewayClient client;
  final String? currentSessionId;
  final ValueChanged<SessionSummary>? onSelect;

  @override
  State<SessionPanel> createState() => _SessionPanelState();
}

class _SessionPanelState extends State<SessionPanel> {
  List<SessionSummary>? _sessions;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final result = await widget.client.rpc('list-sessions', {'projectId': null, 'query': ''});
      final sessions = (result as List<dynamic>)
          .whereType<Map<String, dynamic>>()
          .map(SessionSummary.fromJson)
          .toList();
      if (mounted) setState(() => _sessions = sessions);
    } catch (_) {
      // 加载失败不影响当前对话。
    }
  }

  void _open(SessionSummary session) {
    if (session.id == widget.currentSessionId) return;
    final onSelect = widget.onSelect;
    if (onSelect != null) {
      onSelect(session);
      return;
    }
    Navigator.pop(context);
    Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(
        builder: (_) => ChatPage(
          client: widget.client,
          sessionId: session.id,
          title: session.title,
        ),
      ),
    );
  }

  Future<void> _newChat() async {
    try {
      final result = await widget.client.rpc('create-session', {'projectId': null});
      if (!mounted) return;
      final snapshot = WorkspaceChat.fromJson(result as Map<String, dynamic>);
      Navigator.pop(context);
      Navigator.of(context).pushReplacement(
        MaterialPageRoute<void>(
          builder: (_) => ChatPage(
            client: widget.client,
            sessionId: snapshot.sessionId,
            initialChat: snapshot,
          ),
        ),
      );
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Material(
      color: theme.colorScheme.surface,
      child: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 14, 10, 8),
              child: Row(
                children: [
                  Text(
                    'Dela',
                    style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const Spacer(),
                  IconButton(
                    tooltip: '新对话',
                    onPressed: _newChat,
                    icon: const Icon(Icons.add_rounded),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: _sessions == null
                  ? const Center(child: CircularProgressIndicator())
                  : ListView.builder(
                      itemCount: _sessions!.length,
                      itemBuilder: (context, index) {
                        final session = _sessions![index];
                        return ListTile(
                          dense: true,
                          selected: session.id == widget.currentSessionId,
                          leading: const Icon(Icons.forum_outlined, size: 18),
                          title: Text(
                            session.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 13.5),
                          ),
                          subtitle: Text(
                            formatRelative(session.updatedAt),
                            style: const TextStyle(fontSize: 11),
                          ),
                          onTap: () => _open(session),
                        );
                      },
                    ),
            ),
            const Divider(height: 1),
            ListTile(
              leading: const Icon(Icons.list_rounded, size: 20),
              title: const Text('全部会话', style: TextStyle(fontSize: 13.5)),
              onTap: () {
                Navigator.pop(context);
                Navigator.of(context).maybePop();
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// 抽屉形式：窄屏使用。
class SessionDrawer extends StatelessWidget {
  const SessionDrawer({super.key, required this.client, this.currentSessionId});

  final GatewayClient client;
  final String? currentSessionId;

  @override
  Widget build(BuildContext context) => Drawer(
    child: SessionPanel(client: client, currentSessionId: currentSessionId),
  );
}
