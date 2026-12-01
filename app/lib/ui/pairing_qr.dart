import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../core/pairing.dart';

/// 配对二维码：内容与 `dela://pair?…` 链接一致，另一台设备可直接扫码/粘贴。
class PairingQrDialog extends StatelessWidget {
  const PairingQrDialog({super.key, required this.pairing});

  final Pairing pairing;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final uri = pairing.toUri();
    return AlertDialog(
      title: const Text('配对二维码'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(12),
            ),
            child: QrImageView(data: uri, size: 220, backgroundColor: Colors.white),
          ),
          const SizedBox(height: 10),
          SelectableText(
            uri,
            maxLines: 3,
            style: theme.textTheme.labelSmall?.copyWith(fontFamily: 'monospace'),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () {
            Clipboard.setData(ClipboardData(text: uri));
            Navigator.pop(context);
          },
          child: const Text('复制链接'),
        ),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('关闭')),
      ],
    );
  }
}

Future<void> showPairingQr(BuildContext context, Pairing pairing) =>
    showDialog<void>(context: context, builder: (_) => PairingQrDialog(pairing: pairing));
