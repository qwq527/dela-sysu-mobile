import 'package:material_ui/material_ui.dart';

import 'core/notifications.dart';
import 'core/pairing.dart';
import 'core/store.dart';
import 'ui/home_page.dart';
import 'ui/pairing_page.dart';
import 'ui/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await NotificationService.init();
  final stored = await HostStore.load();
  final accentIndex = await ThemeStore.load();
  runApp(DelaApp(initialHosts: stored.hosts, initialActive: stored.active, accentIndex: accentIndex));
}

class DelaApp extends StatefulWidget {
  const DelaApp({
    super.key,
    this.initialHosts = const [],
    this.initialActive,
    this.accentIndex = 0,
  });

  final int accentIndex;
  final List<Pairing> initialHosts;
  final Pairing? initialActive;

  @override
  State<DelaApp> createState() => _DelaAppState();
}

class _DelaAppState extends State<DelaApp> {
  late List<Pairing> _hosts;
  Pairing? _active;
  late int _accentIndex;

  @override
  void initState() {
    super.initState();
    _hosts = [...widget.initialHosts];
    _active = widget.initialActive;
    _accentIndex = widget.accentIndex;
  }

  Future<void> _addHost(Pairing pairing) async {
    final hosts = [
      for (final host in _hosts)
        if (host.baseUrl != pairing.baseUrl) host,
      pairing,
    ];
    setState(() {
      _hosts = hosts;
      _active = pairing;
    });
    await HostStore.save(hosts, pairing);
  }

  Future<void> _selectHost(Pairing pairing) async {
    if (pairing.baseUrl == _active?.baseUrl) return;
    setState(() => _active = pairing);
    await HostStore.save(_hosts, pairing);
  }

  Future<void> _removeActive() async {
    final remaining = _hosts.where((host) => host.baseUrl != _active?.baseUrl).toList();
    final next = remaining.isEmpty ? null : remaining.first;
    setState(() {
      _hosts = remaining;
      _active = next;
    });
    await HostStore.save(remaining, next);
  }

  Future<void> _addFromPairingPage() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => PairingPage(onPaired: _addHost),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final active = _active;
    return MaterialApp(
      title: 'Dela 中大版',
      debugShowCheckedModeBanner: false,
      theme: DelaTheme.light(accentColor: DelaTheme.accents[_accentIndex]),
      darkTheme: DelaTheme.dark(accentColor: DelaTheme.accents[_accentIndex]),
      themeMode: ThemeMode.system,
      home: AnimatedSwitcher(
        duration: const Duration(milliseconds: 220),
        child: active == null
            ? PairingPage(key: const ValueKey('pairing'), onPaired: _addHost)
            : HomeShell(
                key: ValueKey(active.baseUrl),
                pairing: active,
                hosts: _hosts,
                onSelectHost: _selectHost,
                onAddHost: _addFromPairingPage,
                onUnpair: _removeActive,
                onLocalHost: _addHost,
                accentIndex: _accentIndex,
                onAccentChanged: (index) async {
                  setState(() => _accentIndex = index);
                  await ThemeStore.save(index);
                },
              ),
      ),
    );
  }
}


