import 'package:material_ui/material_ui.dart';

import '../core/campus.dart';
import '../core/gateway.dart';
import '../core/models.dart';
import 'campus_page.dart';
import 'chat_page.dart';
import 'theme.dart';

/// 课程详情：把课表、待办、会话与逸友区资料聚在一起。
class CourseSheet extends StatefulWidget {
  const CourseSheet({super.key, required this.client, required this.courseName});

  final GatewayClient client;
  final String courseName;

  @override
  State<CourseSheet> createState() => _CourseSheetState();
}

class _CourseSheetState extends State<CourseSheet> {
  Course? _course;
  List<TodoView> _todos = const [];
  List<SessionSummary> _sessions = const [];
  List<CommunityPost> _posts = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final courses = await widget.client.courses();
      final course = courses.where((item) => item.name == widget.courseName).firstOrNull;
      final todos = await widget.client.todos();
      final sessions = course == null
          ? <SessionSummary>[]
          : (await widget.client.rpc('list-sessions', {
              'projectId': course.projectId,
              'query': '',
            }))
              .whereType<Map<String, dynamic>>()
              .map(SessionSummary.fromJson)
              .toList();
      List<CommunityPost> posts = const [];
      try {
        final page = await widget.client.communityPosts(course: widget.courseName);
        posts = page.items;
      } catch (_) {
        // 逸友区不可达时不影响其他部分。
      }
      if (!mounted) return;
      setState(() {
        _course = course;
        _todos = todos.where((todo) => todo.courseName == widget.courseName).toList();
        _sessions = sessions;
        _posts = posts;
      });
    } catch (error) {
      if (mounted) setState(() => _error = '$error');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.75,
      maxChildSize: 0.95,
      builder: (context, controller) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        widget.courseName,
                        style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      if (_course != null)
                        Text(
                          [
                            if (_course!.code.isNotEmpty) _course!.code,
                            if (_course!.teacher.isNotEmpty) _course!.teacher,
                          ].join(' · '),
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: scheme.onSurfaceVariant,
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                ? Center(child: Text(_error!, style: TextStyle(color: scheme.error)))
                : ListView(
                    controller: controller,
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                    children: [
                      _sectionTitle(theme, '待办 ${_todos.length}'),
                      if (_todos.isEmpty) _empty(theme, '这门课没有未完成待办'),
                      for (final todo in _todos)
                        Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: scheme.surface,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: scheme.outlineVariant),
                          ),
                          child: Text(todo.title, style: theme.textTheme.bodyMedium),
                        ),
                      _sectionTitle(theme, '会话 ${_sessions.length}'),
                      if (_sessions.isEmpty) _empty(theme, '还没有这门课的对话'),
                      for (final session in _sessions)
                        ListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          leading: const Icon(Icons.forum_outlined, size: 18),
                          title: Text(session.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                          subtitle: Text(formatRelative(session.updatedAt)),
                          onTap: () {
                            Navigator.of(context).push(
                              MaterialPageRoute<void>(
                                builder: (_) => ChatPage(
                                  client: widget.client,
                                  sessionId: session.id,
                                  title: session.title,
                                ),
                              ),
                            );
                          },
                        ),
                      _sectionTitle(theme, '逸友区资料 ${_posts.length}'),
                      if (_posts.isEmpty) _empty(theme, '逸友区还没有这门课的资料'),
                      for (final post in _posts)
                        ListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          leading: const Icon(Icons.menu_book_outlined, size: 18),
                          title: Text(post.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                          subtitle: Text(
                            post.createdAt == null
                                ? post.author
                                : '${post.author} · ${formatRelative(post.createdAt!)}',
                          ),
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => CommunityPostPage(
                                client: widget.client,
                                post: post,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _sectionTitle(ThemeData theme, String text) => Padding(
    padding: const EdgeInsets.only(top: 14, bottom: 6),
    child: Text(text, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
  );

  Widget _empty(ThemeData theme, String text) => Text(
    text,
    style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
  );
}



