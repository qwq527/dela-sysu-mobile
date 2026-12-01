import 'dart:async';

import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:material_ui/material_ui.dart';

import '../core/campus.dart';
import '../core/gateway.dart';
import 'course_page.dart';
import 'theme.dart';

/// 今天：下一堂课 + 今日课表，数据来自 SYSU 网关的只读接口。
class TodayPage extends StatefulWidget {
  const TodayPage({super.key, required this.client, this.resume});

  final GatewayClient client;
  final ValueListenable<int>? resume;

  @override
  State<TodayPage> createState() => _TodayPageState();
}

class _TodayPageState extends State<TodayPage> {
  List<String> get _todoCourses {
    final names = <String>{};
    for (final todo in _todos) {
      final name = todo.courseName;
      if (name != null && name.isNotEmpty) names.add(name);
    }
    return names.toList()..sort();
  }
  List<Lesson>? _lessons;
  List<TodoView> _todos = const [];
  String? _error;
  bool _loading = true;
  String? _courseFilter;
  Timer? _ticker;
  DateTime _now = DateTime.now();

  @override
  void initState() {
    super.initState();
    widget.resume?.addListener(_load);
    _load();
    _ticker = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted) setState(() => _now = DateTime.now());
    });
  }

  @override
  void dispose() {
    widget.resume?.removeListener(_load);
    _ticker?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final lessons = await widget.client.timetable();
      var todos = const <TodoView>[];
      try {
        todos = await widget.client.todos();
      } catch (_) {
        // 待办读不到不影响课表。
      }
      if (mounted) {
        setState(() {
          _lessons = lessons..sort((a, b) => a.startAt.compareTo(b.startAt));
          _todos = todos;
        });
      }
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Lesson? get _current {
    for (final lesson in _lessons ?? const <Lesson>[]) {
      if (_now.isAfter(lesson.startAt) && _now.isBefore(lesson.endAt)) return lesson;
    }
    return null;
  }

  Lesson? get _next {
    for (final lesson in _lessons ?? const <Lesson>[]) {
      if (lesson.startAt.isAfter(_now)) return lesson;
    }
    return null;
  }

  Future<void> _complete(TodoView todo) async {
    try {
      await widget.client.completeTodo(todo.id);
      if (mounted) setState(() => _todos = _todos.where((item) => item.id != todo.id).toList());
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final today = DateTime.now();
    const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 20,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('今天'),
            Text(
              '${today.month} 月 ${today.day} 日 · 周${weekdays[today.weekday - 1]}',
              style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
            ),
          ],
        ),
        actions: [
          IconButton(onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
          const SizedBox(width: 6),
        ],
      ),
      body: RefreshIndicator(onRefresh: _load, child: _body(theme)),
    );
  }

  Widget _body(ThemeData theme) {
    if (_loading && _lessons == null) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return ListView(
        padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 64),
        children: [
          Icon(Icons.cloud_off_rounded, size: 40, color: theme.colorScheme.outline),
          const SizedBox(height: 14),
          Text('课表读不到', textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
          const SizedBox(height: 8),
          Text(
            _error!,
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 18),
          Center(child: OutlinedButton(onPressed: _load, child: const Text('重试'))),
        ],
      );
    }
    final lessons = _lessons ?? const <Lesson>[];
    final current = _current;
    final next = _next;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
      children: [
        _Highlight(lesson: current, next: next, now: _now),
        if (_todos.isNotEmpty) ...[
          const SizedBox(height: 18),
          Text('今天待办', style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          if (_todoCourses.isNotEmpty) ...[
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                ChoiceChip(
                  label: const Text('全部'),
                  selected: _courseFilter == null,
                  onSelected: (_) => setState(() => _courseFilter = null),
                ),
                for (final course in _todoCourses)
                  ChoiceChip(
                    label: Text(course),
                    selected: _courseFilter == course,
                    onSelected: (_) => setState(
                      () => _courseFilter = _courseFilter == course ? null : course,
                    ),
                  ),
              ],
            ),
          ],
          const SizedBox(height: 8),
          for (final todo in _todos.where(
            (item) => _courseFilter == null || item.courseName == _courseFilter,
          ))
            _TodoTile(todo: todo, onComplete: () => _complete(todo)),
        ],
        const SizedBox(height: 18),
        Text('今日课程', style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        if (lessons.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 40),
            child: Column(
              children: [
                Icon(Icons.beach_access_outlined, size: 34, color: theme.colorScheme.outline),
                const SizedBox(height: 10),
                Text(
                  '今天没有课',
                  style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
                const SizedBox(height: 4),
                Text(
                  '在桌面版 Dela SYSU 导入课表后，这里会自动同步。',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.outline),
                ),
                const SizedBox(height: 8),
                TextButton(onPressed: _load, child: const Text('刷新课表')),
              ],
            ),
          )
        else
          for (final lesson in lessons)
            GestureDetector(
              onTap: lesson.title.isEmpty
                  ? null
                  : () => showModalBottomSheet<void>(
                      context: context,
                      isScrollControlled: true,
                      showDragHandle: true,
                      builder: (_) => CourseSheet(
                        client: widget.client,
                        courseName: lesson.title,
                      ),
                    ),
              child: _LessonTile(lesson: lesson, now: _now),
            ),      ],
    );
  }
}

class _Highlight extends StatelessWidget {
  const _Highlight({required this.lesson, required this.next, required this.now});

  final Lesson? lesson;
  final Lesson? next;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final running = lesson;
    final upcoming = next;
    if (running == null && upcoming == null) {
      return Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: scheme.surfaceContainerHighest.withValues(alpha: 0.5),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          children: [
            Icon(Icons.nights_stay_outlined, color: scheme.onSurfaceVariant),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                '今天的课结束了，休息一下。',
                style: theme.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant),
              ),
            ),
          ],
        ),
      );
    }
    final active = running ?? upcoming!;
    final minutes = active.startAt.difference(now).inMinutes;
    final label = running != null
        ? '正在上课'
        : minutes <= 0
        ? '马上开始'
        : '还有 $minutes 分钟';
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFF5B4CDB), Color(0xFF8B7CF6)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: theme.textTheme.labelMedium?.copyWith(color: Colors.white.withValues(alpha: 0.85)),
          ),
          const SizedBox(height: 6),
          Text(
            active.title,
            style: theme.textTheme.titleLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          Text(
            '${formatClock(active.startAt)} – ${formatClock(active.endAt)}'
            '${active.location.isEmpty ? '' : ' · ${active.location}'}',
            style: theme.textTheme.bodySmall?.copyWith(color: Colors.white.withValues(alpha: 0.9)),
          ),
        ],
      ),
    );
  }
}

class _TodoTile extends StatelessWidget {
  const _TodoTile({required this.todo, required this.onComplete});

  final TodoView todo;
  final VoidCallback onComplete;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final due = todo.endAt;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: theme.cardTheme.color,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: scheme.outlineVariant.withValues(alpha: 0.4)),
      ),
      child: Row(
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: onComplete,
            child: Padding(
              padding: const EdgeInsets.all(2),
              child: Icon(Icons.check_box_outline_blank_rounded, size: 18, color: scheme.primary),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  todo.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w500),
                ),
                if (todo.courseName != null || due != null) ...[
                  const SizedBox(height: 3),
                  Text(
                    [
                      if (todo.courseName != null) todo.courseName!,
                      if (due != null) '${formatClock(due)} 截止',
                    ].join(' · '),
                    style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _LessonTile extends StatelessWidget {
  const _LessonTile({required this.lesson, required this.now});

  final Lesson lesson;
  final DateTime now;

  Color _color(ColorScheme scheme) {
    final value = lesson.color;
    if (value == null || value.length != 7) return scheme.primary;
    final parsed = int.tryParse(value.substring(1), radix: 16);
    return parsed == null ? scheme.primary : Color(0xFF000000 | parsed);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final finished = now.isAfter(lesson.endAt);
    final color = _color(theme.colorScheme);
    final muted = theme.colorScheme.onSurfaceVariant.withValues(alpha: 0.75);
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: theme.cardTheme.color,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 4,
            height: 44,
            decoration: BoxDecoration(
              color: finished ? theme.colorScheme.outlineVariant : color,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          const SizedBox(width: 12),
          SizedBox(
            width: 92,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  formatClock(lesson.startAt),
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: finished ? muted : null,
                  ),
                ),
                Text(
                  formatClock(lesson.endAt),
                  style: theme.textTheme.bodySmall?.copyWith(color: muted),
                ),
              ],
            ),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  lesson.title,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w600,
                    color: finished ? muted : null,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  [
                    if (lesson.location.isNotEmpty) lesson.location,
                    if (lesson.teacher.isNotEmpty) lesson.teacher,
                  ].join(' · '),
                  style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
              ],
            ),
          ),
          if (lesson.running)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: theme.colorScheme.primary.withValues(alpha: 0.1),                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                '上课中',
                style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.primary),
              ),
            ),
        ],
      ),
    );
  }
}








