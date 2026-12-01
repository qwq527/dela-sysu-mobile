import 'package:material_ui/material_ui.dart';

import '../core/gateway.dart';
import '../core/pairing.dart';
import 'pairing_qr.dart';

/// 配对页：输入网关地址与令牌，握手通过才算连上。
class PairingPage extends StatefulWidget {
  const PairingPage({super.key, required this.onPaired});

  final ValueChanged<Pairing> onPaired;

  @override
  State<PairingPage> createState() => _PairingPageState();
}

class _PairingPageState extends State<PairingPage> {
  final _url = TextEditingController(text: 'http://127.0.0.1:47821');
  final _code = TextEditingController();
  final _token = TextEditingController();
  bool _busy = false;
  bool _obscure = true;
  String? _error;

  @override
  void dispose() {
    _url.dispose();
    _code.dispose();
    _token.dispose();
    super.dispose();
  }

  void _showQr() {
    final url = _url.text.trim();
    final token = _token.text.trim();
    if (url.isEmpty || token.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('先填好网关地址与令牌')),
      );
      return;
    }
    showPairingQr(context, Pairing(baseUrl: url, token: token));
  }
  Future<void> _pasteLink() async {
    final controller = TextEditingController();
    final value = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('粘贴配对链接'),
        content: TextField(
          controller: controller,
          autofocus: true,
          maxLines: 3,
          decoration: const InputDecoration(hintText: 'dela://pair?...'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('取消')),
          FilledButton(
            onPressed: () => Navigator.pop(context, controller.text.trim()),
            child: const Text('填入'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (value == null || value.isEmpty) return;
    final pairing = Pairing.fromUri(value);
    if (pairing == null) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('链接格式不对，应形如 dela://pair?…')),
        );
      }
      return;
    }
    setState(() {
      _url.text = pairing.baseUrl;
      _token.text = pairing.token;
    });
  }
  Future<void> _connect() async {
    final baseUrl = _url.text.trim().replaceAll(RegExp(r'/+$'), '');
    var token = _token.text.trim();
    final code = _code.text.trim();
    if (!baseUrl.startsWith('http://') && !baseUrl.startsWith('https://')) {
      setState(() => _error = '地址要以 http:// 或 https:// 开头');
      return;
    }
    if (token.isEmpty && code.length == 6) {
      setState(() {
        _busy = true;
        _error = null;
      });
      try {
        final paired = await GatewayClient.pairWithCode(baseUrl, code);
        token = paired.token;
        _token.text = token;
      } catch (error) {
        if (mounted) setState(() { _busy = false; _error = ''; });
        return;
      }
    }
    if (token.length < 16) {
      setState(() => _error = '请输入网关启动时显示的 6 位配对码');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final pairing = Pairing(baseUrl: baseUrl, token: token);
    final client = GatewayClient(pairing: pairing);
    try {
      final health = await client.health();
      if (health['protocolVersion'] != 1) {
        throw const GatewayException('网关协议版本不是 1，请升级两端');
      }
      await client.handshake();
      if (!mounted) return;
      widget.onPaired(pairing);
      if (Navigator.of(context).canPop()) Navigator.of(context).pop();
    } catch (error) {
      setState(() => _error = error.toString());
    } finally {
      client.close();
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 32),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 76,
                      height: 76,
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          colors: [scheme.primary, scheme.tertiary],
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                        ),
                        borderRadius: BorderRadius.circular(24),
                      ),
                      alignment: Alignment.center,
                      child: const Text(
                        'D',
                        style: TextStyle(
                          fontSize: 40,
                          height: 1,
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 22),
                  Text(
                    '连接 Dela',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    '填好电脑的网关地址和 6 位配对码。\n配对码会打印在网关终端，也在 mobile-gateway.json 中。',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
                  ),
                  const SizedBox(height: 28),
                  TextField(
                    controller: _url,
                    enabled: !_busy,
                    keyboardType: TextInputType.url,
                    autocorrect: false,
                    decoration: const InputDecoration(
                      labelText: '网关地址',
                      hintText: 'http://192.168.1.10:47821',
                      prefixIcon: Icon(Icons.lan_outlined),
                    ),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: _code,
                    enabled: !_busy,
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    decoration: const InputDecoration(
                      labelText: '配对码',
                      helperText: '网关启动日志 / mobile-gateway.json 里的 6 位数字',
                      counterText: '',
                    ),
                  ),
                  const SizedBox(height: 4),
                  ExpansionTile(
                    tilePadding: EdgeInsets.zero,
                    title: const Text('高级：令牌 / 二维码 / 链接', style: TextStyle(fontSize: 13)),
                    children: [
                      TextField(
                        controller: _token,
                        enabled: !_busy,
                        obscureText: _obscure,
                        autocorrect: false,
                        decoration: InputDecoration(
                          labelText: '配对令牌',
                          hintText: '64 位十六进制',
                          prefixIcon: const Icon(Icons.key_outlined),
                          suffixIcon: IconButton(
                            onPressed: () => setState(() => _obscure = !_obscure),
                            icon: Icon(
                              _obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                            ),
                          ),
                        ),
                      ),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          TextButton(onPressed: _busy ? null : _showQr, child: const Text('显示二维码')),
                          TextButton(
                            onPressed: _busy ? null : _pasteLink,
                            child: const Text('粘贴配对链接'),
                          ),
                        ],
                      ),
                    ],
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 14),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: scheme.errorContainer,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        _error!,
                        style: TextStyle(color: scheme.onErrorContainer, fontSize: 13),
                      ),
                    ),
                  ],
                  const SizedBox(height: 22),

                  FilledButton(
                    onPressed: _busy ? null : _connect,
                    child: _busy
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text('连接'),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    '同一局域网可以直接用电脑的内网地址；出门在外需要中继，后续版本提供。',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}







