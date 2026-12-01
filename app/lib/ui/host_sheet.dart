import 'package:material_ui/material_ui.dart';

import '../core/pairing.dart';

/// 主机切换弹层：手机本机、电脑、服务器都只是列表里的一项。
Future<Pairing?> showHostSwitcher(
  BuildContext context, {
  required List<Pairing> hosts,
  required Pairing? active,
  required ValueChanged<Pairing> onSelect,
  required Future<void> Function() onAdd,
}) {
  return showModalBottomSheet<Pairing>(
    context: context,
    showDragHandle: true,
    builder: (context) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text('切换主机', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
          ),
          for (final host in hosts)
            ListTile(
              leading: Icon(
                _isLocal(host.baseUrl) ? Icons.phone_iphone_rounded : Icons.computer_rounded,
                size: 22,
              ),
              title: Text(
                host.label,
                style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600),
              ),
              subtitle: Text(
                host.baseUrl,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 11.5),
              ),
              trailing: host.baseUrl == active?.baseUrl
                  ? Icon(Icons.check_circle_rounded, color: Theme.of(context).colorScheme.primary)
                  : null,
              onTap: () {
                onSelect(host);
                Navigator.pop(context, host);
              },
            ),
          const Divider(height: 1),
          ListTile(
            leading: const Icon(Icons.add_rounded),
            title: const Text('添加主机', style: TextStyle(fontSize: 14.5)),
            onTap: () async {
              Navigator.pop(context);
              await onAdd();
            },
          ),
          const SizedBox(height: 8),
        ],
      ),
    ),
  );
}

bool _isLocal(String baseUrl) {
  final host = Uri.tryParse(baseUrl)?.host ?? '';
  return host == '127.0.0.1' || host == 'localhost' || host.startsWith('192.168.') || host.startsWith('10.');
}
