import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../core/pairing.dart';
import '../core/gateway.dart';
import '../core/runtime.dart';
import 'mcp_page.dart';
import 'skills_page.dart';
import 'theme.dart';

class SettingsPage extends StatelessWidget {
  const SettingsPage({
    super.key,
    required this.pairing,
    required this.onUnpair,
    this.onPickHost,
    this.onLocalHost,
    this.accentIndex = 0,
    this.onAccentChanged,
    this.embedded = false,
  });

  final Future<void> Function()? onPickHost;
  final ValueChanged<Pairing>? onLocalHost;
  final int accentIndex;
  final ValueChanged<int>? onAccentChanged;

  final Pairing pairing;
  final Future<void> Function() onUnpair;
  /// 作为底部标签页时不再自己 pop，交给根状态切回配对页。
  final bool embedded;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('设置')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
        children: [
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.lan_outlined),
                  title: const Text('网关地址'),
                  subtitle: Text(pairing.baseUrl),
                ),
                const Divider(height: 1),
                const ListTile(
                  leading: Icon(Icons.sync_alt_rounded),
                  title: Text('协议版本'),
                  subtitle: Text('Agent Protocol v1'),
                ),
                if (onPickHost != null) ...[
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.devices_other_rounded),
                    title: const Text('切换主机'),
                    subtitle: const Text('手机本机、电脑或服务器'),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: () => onPickHost!(),
                  ),
                ],
              ],
            ),
          ),
          Card(
            child: ListTile(
              leading: const Icon(Icons.monitor_heart_outlined),
              title: const Text('诊断信息'),
              subtitle: const Text('网关版本、Node、ripgrep 与数据路径'),
              trailing: const Icon(Icons.chevron_right_rounded),
              onTap: () => _showDiagnostics(context, pairing),
            ),
          ),
          Card(
            child: ListTile(
              leading: const Icon(Icons.psychology_alt_outlined),
              title: const Text('Skills'),
              subtitle: const Text('内置与自定义技能的开关'),
              trailing: const Icon(Icons.chevron_right_rounded),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => SkillsPage(client: GatewayClient(pairing: pairing)),
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: ListTile(
              leading: const Icon(Icons.hub_outlined),
              title: const Text('MCP 服务器'),
              subtitle: const Text('接入外部工具与数据源'),
              trailing: const Icon(Icons.chevron_right_rounded),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => McpPage(client: GatewayClient(pairing: pairing)),
                ),
              ),
            ),
          ),
          if (onLocalHost != null) ...[
            const SizedBox(height: 16),
            _RuntimeCard(onLocalHost: onLocalHost!),
          ],
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('外观', style: theme.textTheme.titleSmall),
                  const SizedBox(height: 10),
                  if (onAccentChanged != null)
                    Wrap(
                      spacing: 12,
                      runSpacing: 10,
                      children: [
                        for (var index = 0; index < DelaTheme.accents.length; index++)
                          GestureDetector(
                            onTap: () => onAccentChanged!(index),
                            child: Container(
                              width: 38,
                              height: 38,
                              decoration: BoxDecoration(
                                color: DelaTheme.accents[index],
                                shape: BoxShape.circle,
                                border: Border.all(
                                  color: accentIndex == index
                                      ? theme.colorScheme.onSurface
                                      : Colors.transparent,
                                  width: 2.5,
                                ),
                              ),
                              child: accentIndex == index
                                  ? const Icon(Icons.check_rounded, size: 18, color: Colors.white)
                                  : null,
                            ),
                          ),
                      ],
                    ),
                  const SizedBox(height: 8),
                  Text(
                    '强调色：${DelaTheme.accentNames[accentIndex % DelaTheme.accentNames.length]}',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('数据在哪里', style: theme.textTheme.titleSmall),
                  const SizedBox(height: 8),
                  Text(
                    '会话、附件与模型配置都留在运行网关的设备上，手机只是客户端。\n'
                    '网关目前默认只监听 127.0.0.1；要让手机连上，需要用 --lan 启动并处于同一局域网。',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                      height: 1.5,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: theme.colorScheme.error,
              minimumSize: const Size.fromHeight(50),
            ),
            onPressed: () async {
              final confirmed = await showDialog<bool>(
                context: context,
                builder: (context) => AlertDialog(
                  title: const Text('断开这台手机？'),
                  content: const Text('只删除手机本地的配对信息，不会影响电脑上的会话与配置。'),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('取消')),
                    FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('断开')),
                  ],
                ),
              );
              if (confirmed != true) return;
              await onUnpair();
              if (!embedded && context.mounted) {
                Navigator.of(context).popUntil((route) => route.isFirst);
              }
            },
            icon: const Icon(Icons.link_off_rounded),
            label: const Text('断开连接'),
          ),
          const SizedBox(height: 24),
          Center(
            child: Text(
              'Dela 中大版 0.21.0 · 独立于上游的实验版本',
              style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.outline),
            ),
          ),
        ],
      ),
    );
  }
}
/// 手机本机运行时状态卡：安装/启动/停止/日志。
class _RuntimeCard extends StatefulWidget {
  const _RuntimeCard({required this.onLocalHost});

  final ValueChanged<Pairing> onLocalHost;

  @override
  State<_RuntimeCard> createState() => _RuntimeCardState();
}

class _RuntimeCardState extends State<_RuntimeCard> {
  Map<String, dynamic> _status = const {};
  bool _loading = true;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _refresh();
    if (RuntimeBridge.supported) {
      _poll = Timer.periodic(const Duration(seconds: 3), (_) => _refresh(silent: true));
    }
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _refresh({bool silent = false}) async {
    if (!RuntimeBridge.supported) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    try {
      final status = await RuntimeBridge.status();
      if (mounted) {
        setState(() {
          _status = status;
          if (silent) _loading = false;
        });
      }
    } catch (_) {
      // 通道不可用（旧版本或非 Android）时保持未安装状态。
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String get _stateText {
    if (!RuntimeBridge.supported) return '仅 Android 支持';
    if (_loading) return '读取状态…';
    if (_status['healthy'] == true) return '运行中 · 127.0.0.1:${_status['port'] ?? 47821}';
    if (_status['running'] == true) return '启动中（Node 冷启动约 20–60 秒）';
    if (_status['installed'] == true) return '已安装，未启动';
    return '未安装（首次解压约 300 MB）';
  }

  Future<void> _start() async {
    final pairing = await startLocalRuntime(context);
    if (pairing != null) widget.onLocalHost(pairing);
    await _refresh();
  }

  Future<void> _stop() async {
    try {
      await RuntimeBridge.stop();
    } catch (_) {}
    await _refresh();
  }

  Future<void> _restart() async {
    await _stop();
    await _start();
  }

  Future<void> _showLog() async {
    String text;
    try {
      text = await RuntimeBridge.log();
    } catch (error) {
      text = '$error';
    }
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('运行时日志'),
        content: SizedBox(
          width: double.maxFinite,
          height: 360,
          child: SingleChildScrollView(
            child: SelectableText(
              text.isEmpty ? '还没有日志' : text,
              style: const TextStyle(fontFamily: 'monospace', fontSize: 11, height: 1.5),
            ),
          ),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('关闭'))],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final healthy = _status['healthy'] == true;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  Icons.phone_android_rounded,
                  size: 18,
                  color: healthy ? const Color(0xFF16A34A) : scheme.onSurfaceVariant,
                ),
                const SizedBox(width: 8),
                Text('手机本机', style: theme.textTheme.titleSmall),
                const Spacer(),
                Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: healthy ? const Color(0xFF16A34A) : scheme.outline,
                    shape: BoxShape.circle,
                  ),
                ),
                const SizedBox(width: 5),
                Flexible(
                  child: Text(
                    _stateText,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                  ),
                ),
              ],
            ),
            if (RuntimeBridge.supported) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  FilledButton(
                    onPressed: _start,
                    child: const Text('安装并启动'),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton(onPressed: _stop, child: const Text('停止')),
                  const SizedBox(width: 8),
                  OutlinedButton(onPressed: _restart, child: const Text('重启')),
                  const SizedBox(width: 8),
                  TextButton(onPressed: _showLog, child: const Text('日志')),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
Future<void> _showDiagnostics(BuildContext context, Pairing pairing) async {
  Map<String, dynamic> data;
  try {
    data = await GatewayClient(pairing: pairing).diagnostics();
  } catch (error) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
    }
    return;
  }
  if (!context.mounted) return;
  final lines = data.entries.map((entry) => '${entry.key}: ${entry.value}').join('\n');
  await showDialog<void>(
    context: context,
    builder: (context) => AlertDialog(
      title: const Text('诊断信息'),
      content: SizedBox(
        width: double.maxFinite,
        height: 320,
        child: SingleChildScrollView(
          child: SelectableText(
            lines,
            style: const TextStyle(fontFamily: 'monospace', fontSize: 12, height: 1.6),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () {
            Clipboard.setData(ClipboardData(text: lines));
            Navigator.pop(context);
          },
          child: const Text('复制'),
        ),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('关闭')),
      ],
    ),
  );
}





