import 'package:material_ui/material_ui.dart';

import '../core/models.dart';

/// 内联工具卡：名称、状态、参数摘要与输出预览，点开看完整输入输出。
class ToolCard extends StatelessWidget {
  const ToolCard({super.key, required this.tool, this.onTap});

  final ToolResult tool;
  final VoidCallback? onTap;

  String get _summary {
    final input = tool.input;
    if (input is Map) {
      for (final key in ['command', 'path', 'file_path', 'query', 'url']) {
        final value = input[key];
        if (value is String && value.isNotEmpty) return value;
      }
    }
    return '';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final preview = (tool.text ?? '').trim();
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: onTap,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(10, 8, 8, 8),
          decoration: BoxDecoration(
            color: scheme.surface,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: scheme.outlineVariant),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(
                    tool.isError ? Icons.error_outline_rounded : Icons.terminal_rounded,
                    size: 14,
                    color: tool.isError ? scheme.error : scheme.onSurfaceVariant,
                  ),
                  const SizedBox(width: 6),
                  Text(
                    tool.name,
                    style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600),
                  ),
                  if (_summary.isNotEmpty) ...[
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        _summary,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.labelSmall?.copyWith(
                          fontFamily: 'monospace',
                          color: scheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                  ] else
                    const Spacer(),
                  Icon(Icons.chevron_right_rounded, size: 16, color: scheme.onSurfaceVariant),
                ],
              ),
              if (preview.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4, left: 20, right: 4),
                  child: Text(
                    preview,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelSmall?.copyWith(
                      fontFamily: 'monospace',
                      height: 1.45,
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
