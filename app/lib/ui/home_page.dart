import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../core/gateway.dart';
import '../core/notifications.dart';
import '../core/pairing.dart';
import 'campus_page.dart';
import 'host_sheet.dart';
import 'sessions_page.dart';
import 'settings_page.dart';
import 'today_page.dart';

/// 底部四栏：对话 / 今天 / 校园 / 我的。客户端只在这里创建一次，四个页面共用。
class HomeShell extends StatefulWidget {
  const HomeShell({
    super.key,
    required this.pairing,
    required this.hosts,
    required this.onSelectHost,
    required this.onAddHost,
    required this.onUnpair,
    this.onLocalHost,
    this.accentIndex = 0,
    this.onAccentChanged,
  });

  final Pairing pairing;
  final List<Pairing> hosts;
  final ValueChanged<Pairing> onSelectHost;
  final Future<void> Function() onAddHost;
  final Future<void> Function() onUnpair;
  final int accentIndex;
  final ValueChanged<int>? onAccentChanged;
  final ValueChanged<Pairing>? onLocalHost;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> with WidgetsBindingObserver {
  late final GatewayClient _client;
  StreamSubscription<GatewayEvent>? _events;
  final ValueNotifier<int> _resume = ValueNotifier<int>(0);
  int _index = 0;
  bool _foreground = true;

  @override
  void initState() {
    super.initState();
    _client = GatewayClient(pairing: widget.pairing);
    WidgetsBinding.instance.addObserver(this);
    _events = _client.events().listen(_onEvent);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _events?.cancel();
    _resume.dispose();
    _client.close();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final foreground = state == AppLifecycleState.resumed;
    if (foreground && !_foreground) {
      // 回前台：让各页重新取快照并重订阅 SSE。
      _resume.value++;
    }
    if (!foreground && _foreground && state == AppLifecycleState.paused) {
      _foreground = false;
    }
    if (foreground) _foreground = true;
  }

  /// 应用在后台时才发通知：审批、提问、跑完三件事。
  void _onEvent(GatewayEvent event) {
    if (_foreground) return;
    final name = event.name;
    if (name == 'mobile:approval-request') {
      final title = event.data['title'] as String? ?? '工具调用';
      final detail = event.data['detail'] as String? ?? '';
      unawaited(
        NotificationService.show(
          title: 'Dela 等你确认',
          body: detail.isEmpty ? title : '$title：$detail',
        ),
      );
      return;
    }
    if (name == 'mobile:question-request') {
      unawaited(
        NotificationService.show(
          title: 'Dela 想问你',
          body: event.data['question'] as String? ?? '需要你的选择',
        ),
      );
      return;
    }
    if (name == 'agent:run-event') {
      final status = event.data['status'] as String?;
      if (status == 'completed') {
        unawaited(NotificationService.show(title: 'Dela 已完成', body: '回到应用查看结果'));
      } else if (status == 'failed') {
        unawaited(NotificationService.show(title: 'Dela 运行失败', body: '回到应用查看原因'));
      }
    }
  }

  Future<void> _pickHost() async {
    await showHostSwitcher(
      context,
      hosts: widget.hosts,
      active: widget.pairing,
      onSelect: widget.onSelectHost,
      onAdd: widget.onAddHost,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(
        index: _index,
        children: [
          SessionsPage(
            client: _client,
            pairing: widget.pairing,
            resume: _resume,
            onPickHost: _pickHost,
          ),
          TodayPage(client: _client, resume: _resume),
          CampusPage(client: _client, resume: _resume),
          SettingsPage(
            pairing: widget.pairing,
            onUnpair: widget.onUnpair,
            onPickHost: _pickHost,
            onLocalHost: widget.onLocalHost,
            accentIndex: widget.accentIndex,
            onAccentChanged: widget.onAccentChanged,
            embedded: true,
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (index) => setState(() => _index = index),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.forum_outlined),
            selectedIcon: Icon(Icons.forum_rounded),
            label: '对话',
          ),
          NavigationDestination(
            icon: Icon(Icons.today_outlined),
            selectedIcon: Icon(Icons.today_rounded),
            label: '今天',
          ),
          NavigationDestination(
            icon: Icon(Icons.school_outlined),
            selectedIcon: Icon(Icons.school_rounded),
            label: '校园',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded),
            label: '我的',
          ),
        ],
      ),
    );
  }
}




