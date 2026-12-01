import 'package:material_ui/material_ui.dart';

/// 轻量 Markdown：标题、列表、引用、代码块、表格、加粗与行内代码。
/// 只覆盖对话里最常见的写法，不引入完整解析器。
class MarkdownText extends StatelessWidget {
  const MarkdownText(this.text, {super.key, this.style});

  final String text;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final base =
        (style ?? theme.textTheme.bodyMedium)?.copyWith(height: 1.62, fontSize: 15) ??
        const TextStyle(fontSize: 15, height: 1.62);
    final blocks = _parse(text);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < blocks.length; i++)
          Padding(
            padding: EdgeInsets.only(top: i == 0 ? 0 : blocks[i].topGap),
            child: blocks[i].build(context, base),
          ),
      ],
    );
  }
}

enum _Kind { paragraph, heading, bullet, numbered, quote, code, table }

class _Block {
  _Block(this.kind, this.text, {this.level = 0, this.index = 1, this.table});

  final _Kind kind;
  final String text;
  final int level;
  final int index;
  final List<List<String>>? table;

  double get topGap =>
      kind == _Kind.heading || kind == _Kind.table ? 12 : kind == _Kind.code ? 10 : 8;

  Widget build(BuildContext context, TextStyle base) {
    final scheme = Theme.of(context).colorScheme;
    switch (kind) {
      case _Kind.heading:
        return Text(
          text,
          style: base.copyWith(
            fontWeight: FontWeight.w700,
            fontSize: level == 1 ? 18 : 16,
            height: 1.4,
          ),
        );
      case _Kind.code:
        return Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: scheme.surfaceContainerHighest,
            borderRadius: BorderRadius.circular(12),
          ),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: SelectableText(
              text,
              style: base.copyWith(
                fontFamily: 'monospace',
                fontSize: 12.5,
                height: 1.5,
                color: scheme.onSurface,
              ),
            ),
          ),
        );
      case _Kind.quote:
        return Container(
          padding: const EdgeInsets.only(left: 10),
          decoration: BoxDecoration(
            border: Border(left: BorderSide(color: scheme.outlineVariant, width: 3)),
          ),
          child: SelectableText.rich(
            TextSpan(
              style: base.copyWith(color: scheme.onSurfaceVariant),
              children: _inline(context, text, base),
            ),
          ),
        );
      case _Kind.bullet:
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 8, right: 8, left: 2),
              child: Container(
                width: 4,
                height: 4,
                decoration: BoxDecoration(color: scheme.onSurfaceVariant, shape: BoxShape.circle),
              ),
            ),
            Expanded(
              child: SelectableText.rich(TextSpan(style: base, children: _inline(context, text, base))),
            ),
          ],
        );
      case _Kind.numbered:
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 22,
              child: Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Text('$index.', style: base.copyWith(color: scheme.onSurfaceVariant)),
              ),
            ),
            Expanded(
              child: SelectableText.rich(TextSpan(style: base, children: _inline(context, text, base))),
            ),
          ],
        );
      case _Kind.table:
        return _buildTable(context, base);
      case _Kind.paragraph:
        return SelectableText.rich(TextSpan(style: base, children: _inline(context, text, base)));
    }
  }

  Widget _buildTable(BuildContext context, TextStyle base) {
    final rows = table ?? const <List<String>>[];
    if (rows.isEmpty) return const SizedBox.shrink();
    final scheme = Theme.of(context).colorScheme;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Table(
        defaultColumnWidth: const IntrinsicColumnWidth(),
        border: TableBorder.all(color: scheme.outlineVariant, width: 0.8),
        children: [
          for (var row = 0; row < rows.length; row++)
            TableRow(
              decoration: row == 0 ? BoxDecoration(color: scheme.surfaceContainerHighest) : null,
              children: [
                for (final cell in rows[row])
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                    child: SelectableText.rich(
                      TextSpan(
                        style: base.copyWith(
                          fontSize: 13.5,
                          height: 1.45,
                          fontWeight: row == 0 ? FontWeight.w700 : null,
                        ),
                        children: _inline(context, cell, base),
                      ),
                    ),
                  ),
              ],
            ),
        ],
      ),
    );
  }
}

List<_Block> _parse(String source) {
  final blocks = <_Block>[];
  final lines = source.replaceAll('\r\n', '\n').split('\n');
  var index = 0;
  var number = 1;
  while (index < lines.length) {
    final line = lines[index];
    final trimmed = line.trim();
    if (trimmed.isEmpty) {
      index++;
      continue;
    }
    if (trimmed.startsWith('```')) {
      final code = StringBuffer();
      index++;
      while (index < lines.length && !lines[index].trim().startsWith('```')) {
        code.writeln(lines[index]);
        index++;
      }
      index++;
      blocks.add(_Block(_Kind.code, code.toString().trimRight()));
      number = 1;
      continue;
    }
    final heading = RegExp(r'^(#{1,6})\s+(.*)$').firstMatch(trimmed);
    if (heading != null) {
      blocks.add(_Block(_Kind.heading, heading.group(2)!, level: heading.group(1)!.length));
      index++;
      continue;
    }
    if (trimmed.startsWith('|') &&
        index + 1 < lines.length &&
        lines[index + 1].contains('-') &&
        RegExp(r'^\|?[\s:|-]+\|?$').hasMatch(lines[index + 1].trim())) {
      final rows = <List<String>>[_splitRow(trimmed)];
      index += 2;
      while (index < lines.length && lines[index].trim().startsWith('|')) {
        rows.add(_splitRow(lines[index].trim()));
        index++;
      }
      blocks.add(_Block(_Kind.table, '', table: rows));
      number = 1;
      continue;
    }
    if (trimmed.startsWith('> ')) {
      blocks.add(_Block(_Kind.quote, trimmed.substring(2)));
      index++;
      continue;
    }
    final bullet = RegExp(r'^[-*]\s+(.*)$').firstMatch(trimmed);
    if (bullet != null) {
      blocks.add(_Block(_Kind.bullet, bullet.group(1)!));
      index++;
      continue;
    }
    final numbered = RegExp(r'^(\d+)[.)]\s+(.*)$').firstMatch(trimmed);
    if (numbered != null) {
      number = int.tryParse(numbered.group(1)!) ?? number;
      blocks.add(_Block(_Kind.numbered, numbered.group(2)!, index: number));
      number++;
      index++;
      continue;
    }
    blocks.add(_Block(_Kind.paragraph, trimmed));
    number = 1;
    index++;
  }
  return blocks;
}

List<String> _splitRow(String line) {
  var text = line.trim();
  if (text.startsWith('|')) text = text.substring(1);
  if (text.endsWith('|')) text = text.substring(0, text.length - 1);
  return text.split('|').map((cell) => cell.trim()).toList();
}

/// 加粗、行内代码与链接的最小实现；其余按原样显示。
List<TextSpan> _inline(BuildContext context, String text, TextStyle base) {
  final scheme = Theme.of(context).colorScheme;
  final pattern = RegExp(r'(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))');
  final spans = <TextSpan>[];
  var cursor = 0;
  for (final match in pattern.allMatches(text)) {
    if (match.start > cursor) spans.add(TextSpan(text: text.substring(cursor, match.start)));
    final token = match.group(0)!;
    if (token.startsWith('**')) {
      spans.add(
        TextSpan(
          text: token.substring(2, token.length - 2),
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
      );
    } else if (token.startsWith('`')) {
      spans.add(
        TextSpan(
          text: token.substring(1, token.length - 1),
          style: base.copyWith(
            fontFamily: 'monospace',
            fontSize: 13,
            backgroundColor: scheme.surfaceContainerHighest,
          ),
        ),
      );
    } else {
      final link = RegExp(r'\[([^\]]+)\]\(([^)]+)\)').firstMatch(token)!;
      spans.add(
        TextSpan(
          text: link.group(1),
          style: TextStyle(color: scheme.primary, decoration: TextDecoration.underline),
        ),
      );
    }
    cursor = match.end;
  }
  if (cursor < text.length) spans.add(TextSpan(text: text.substring(cursor)));
  if (spans.isEmpty) spans.add(TextSpan(text: text));
  return spans;
}
