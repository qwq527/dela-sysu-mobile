import 'package:material_ui/material_ui.dart';

import '../core/gateway.dart';
import '../core/models.dart';

/// Skills 列表：展示内置与用户目录的技能，并支持开关。
class SkillsPage extends StatefulWidget {
  const SkillsPage({super.key, required this.client});

  final GatewayClient client;

  @override
  State<SkillsPage> createState() => _SkillsPageState();
}

class _SkillsPageState extends State<SkillsPage> {
  List<SkillView>? _skills;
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
      final skills = await widget.client.skills();
      if (mounted) setState(() => _skills = skills);
    } catch (error) {
      if (mounted) setState(() => _error = '$error');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggle(SkillView skill, bool enabled) async {
    setState(() {
      _skills = [
        for (final item in _skills ?? const <SkillView>[])
          if (item.id == skill.id)
            SkillView(
              id: item.id,
              name: item.name,
              description: item.description,
              origin: item.origin,
              enabled: enabled,
            )
          else
            item,
      ];
    });
    try {
      final skills = await widget.client.setSkillEnabled(skill.id, enabled);
      if (mounted) setState(() => _skills = skills);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
        await _load();
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Skills'),
        actions: [
          IconButton(onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      body: _loading && _skills == null
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(child: Text(_error!, style: TextStyle(color: scheme.error)))
          : (_skills ?? const []).isEmpty
          ? Center(
              child: Text(
                '还没有 Skill',
                style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
              ),
            )
          : ListView.separated(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              itemCount: _skills!.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, index) {
                final skill = _skills![index];
                return Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  decoration: BoxDecoration(
                    color: scheme.surface,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: scheme.outlineVariant),
                  ),
                  child: SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    value: skill.enabled,
                    onChanged: (value) => _toggle(skill, value),
                    title: Text(
                      skill.name,
                      style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w600),
                    ),
                    subtitle: Text(
                      skill.description.isEmpty
                          ? _originLabel(skill.origin)
                          : '${_originLabel(skill.origin)} · ${skill.description}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                  ),
                );
              },
            ),
    );
  }

  String _originLabel(String origin) => switch (origin) {
    'builtin' => '内置',
    'user' => '本机目录',
    'project' => '项目',
    _ => origin,
  };
}
