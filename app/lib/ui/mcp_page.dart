import 'package:material_ui/material_ui.dart';

import '../core/gateway.dart';
import '../core/models.dart';

/// MCP 服务器：列出、启停、刷新、删除与新增。
class McpPage extends StatefulWidget {
  const McpPage({super.key, required this.client});

  final GatewayClient client;

  @override
  State<McpPage> createState() => _McpPageState();
}

class _McpPageState extends State<McpPage> {
  List<McpServer>? _servers;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final servers = await widget.client.mcpServers();
      if (mounted) setState(() => _servers = servers);
    } catch (error) {
      if (mounted) setState(() => _error = '$error');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggle(McpServer server, bool enabled) async {
    try {
      final servers = await widget.client.toggleMcpServer(server.id, enabled);
      if (mounted) setState(() => _servers = servers);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  Future<void> _remove(McpServer server) async {
    try {
      final servers = await widget.client.removeMcpServer(server.id);
      if (mounted) setState(() => _servers = servers);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  Future<void> _refreshServer(McpServer server) async {
    try {
      final servers = await widget.client.refreshMcpServer(server.id);
      if (mounted) setState(() => _servers = servers);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  Future<void> _add() async {
    final name = TextEditingController();
    final target = TextEditingController();
    var stdio = true;
    final result = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          title: const Text('添加 MCP 服务器'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: name,
                decoration: const InputDecoration(labelText: '名称'),
              ),
              const SizedBox(height: 8),
              SegmentedButton<bool>(
                segments: const [
                  ButtonSegment(value: true, label: Text('stdio')),
                  ButtonSegment(value: false, label: Text('http')),
                ],
                selected: {stdio},
                onSelectionChanged: (value) => setState(() => stdio = value.first),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: target,
                decoration: InputDecoration(
                  labelText: stdio ? '命令（可带参数）' : 'URL',
                  hintText: stdio ? 'npx -y @modelcontextprotocol/server-filesystem /tmp' : 'https://…',
                ),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('添加')),
          ],
        ),
      ),
    );
    if (result != true || !mounted) {
      name.dispose();
      target.dispose();
      return;
    }
    final raw = target.text.trim();
    final parts = raw.split(RegExp(r'\s+')).where((part) => part.isNotEmpty).toList();
    final input = stdio
        ? {
            'name': name.text.trim(),
            'transport': 'stdio',
            'command': parts.isEmpty ? '' : parts.first,
            'args': parts.skip(1).toList(),
          }
        : {'name': name.text.trim(), 'transport': 'http', 'url': raw};
    name.dispose();
    target.dispose();
    try {
      final servers = await widget.client.addMcpServer(input);
      if (mounted) setState(() => _servers = servers);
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
    return Scaffold(
      appBar: AppBar(
        title: const Text('MCP'),
        actions: [
          IconButton(onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(onPressed: _add, icon: const Icon(Icons.add_rounded)),
        ],
      ),
      body: _loading && _servers == null
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(child: Text(_error!, style: TextStyle(color: scheme.error)))
          : (_servers ?? const []).isEmpty
          ? Center(
              child: Text(
                '还没有 MCP 服务器',
                style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
              ),
            )
          : ListView.separated(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              itemCount: _servers!.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, index) {
                final server = _servers![index];
                final healthy = server.status == 'connected';
                return Container(
                  padding: const EdgeInsets.fromLTRB(14, 6, 6, 6),
                  decoration: BoxDecoration(
                    color: scheme.surface,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: scheme.outlineVariant),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Text(
                                  server.name,
                                  style: theme.textTheme.titleSmall?.copyWith(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  server.transport,
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    color: scheme.onSurfaceVariant,
                                  ),
                                ),
                              ],
                            ),
                            Text(
                              server.error ?? _statusText(server),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: healthy ? const Color(0xFF16A34A) : scheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Switch(
                        value: server.enabled,
                        onChanged: (value) => _toggle(server, value),
                      ),
                      IconButton(
                        tooltip: '刷新',
                        onPressed: () => _refreshServer(server),
                        icon: const Icon(Icons.sync_rounded, size: 18),
                      ),
                      IconButton(
                        tooltip: '删除',
                        onPressed: () => _remove(server),
                        icon: Icon(Icons.delete_outline_rounded, size: 18, color: scheme.error),
                      ),
                    ],
                  ),
                );
              },
            ),
    );
  }

  String _statusText(McpServer server) {
    final count = server.toolCount;
    return switch (server.status) {
      'connected' => '已连接${count == null ? '' : ' · $count 个工具'}',
      'connecting' => '连接中',
      'error' => '连接失败',
      _ => '未连接',
    };
  }
}
