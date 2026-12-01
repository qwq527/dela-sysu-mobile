import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:material_ui/material_ui.dart';

import '../core/campus.dart';
import '../core/gateway.dart';
import 'markdown_text.dart';
import 'theme.dart';

/// 校园：逸友区公开帖子（只读，发帖与身份验证留给桌面端）。
class CampusPage extends StatefulWidget {
  const CampusPage({super.key, required this.client, this.resume});

  final GatewayClient client;
  final ValueListenable<int>? resume;

  @override
  State<CampusPage> createState() => _CampusPageState();
}

class _CampusPageState extends State<CampusPage> {
  final _search = TextEditingController();
  List<CommunityPost> _posts = const [];
  int? _nextOffset;
  int _total = 0;
  String _query = '';
  String? _error;
  bool _loading = true;
  bool _loadingMore = false;

  @override
  void initState() {
    super.initState();
    widget.resume?.addListener(_reload);
    _reload();
  }

  @override
  void dispose() {
    widget.resume?.removeListener(_reload);
    _search.dispose();
    super.dispose();
  }

  Future<void> _reload() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await widget.client.communityPosts(query: _query);
      if (!mounted) return;
      setState(() {
        _posts = page.items;
        _total = page.total;
        _nextOffset = page.nextOffset;
      });
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadMore() async {
    final offset = _nextOffset;
    if (offset == null || _loadingMore) return;
    setState(() => _loadingMore = true);
    try {
      final page = await widget.client.communityPosts(query: _query, offset: offset);
      if (!mounted) return;
      setState(() {
        _posts = [..._posts, ...page.items];
        _nextOffset = page.nextOffset;
      });
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error')));
      }
    } finally {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  void _submit(String value) {
    final query = value.trim();
    if (query == _query) return;
    _query = query;
    _reload();
  }

  Future<void> _open(CommunityPost post) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => _CommunityDetailPage(client: widget.client, post: post),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 10, 12, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '校园',
                          style: theme.textTheme.headlineSmall?.copyWith(
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.5,
                          ),
                        ),
                        Text(
                          _total > 0 ? '逸友区 · $_total 条公开分享' : '逸友区 · 公开分享',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: scheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                  _CircleIcon(icon: Icons.refresh_rounded, onTap: _reload),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
              child: TextField(
                controller: _search,
                textInputAction: TextInputAction.search,
                onSubmitted: _submit,
                decoration: InputDecoration(
                  hintText: '搜索课程、资料或问题',
                  prefixIcon: const Icon(Icons.search_rounded, size: 20),
                  contentPadding: const EdgeInsets.symmetric(vertical: 12),
                  suffixIcon: _query.isEmpty
                      ? null
                      : IconButton(
                          onPressed: () {
                            _search.clear();
                            _submit('');
                          },
                          icon: const Icon(Icons.close_rounded, size: 18),
                        ),
                ),
              ),
            ),
            Expanded(child: _body(theme)),
          ],
        ),
      ),
    );
  }

  Widget _body(ThemeData theme) {
    final scheme = theme.colorScheme;
    if (_loading && _posts.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null && _posts.isEmpty) {
      return ListView(
        padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 64),
        children: [
          Icon(Icons.cloud_off_rounded, size: 40, color: scheme.outline),
          const SizedBox(height: 14),
          Text('逸友区读不到', textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
          const SizedBox(height: 8),
          Text(
            _error!,
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
          ),
          const SizedBox(height: 18),
          Center(child: OutlinedButton(onPressed: _reload, child: const Text('重试'))),
        ],
      );
    }
    if (_posts.isEmpty) {
      return ListView(
        padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 72),
        children: [
          Icon(Icons.school_outlined, size: 40, color: scheme.outline),
          const SizedBox(height: 14),
          Text('还没有公开分享', textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
          const SizedBox(height: 6),
          Text(
            _query.isEmpty ? '同学们发布后，这里会出现公开资料与讨论。' : '换个关键词试试。',
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
          ),
        ],
      );
    }
    return RefreshIndicator(
      onRefresh: _reload,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        itemCount: _posts.length + (_nextOffset == null ? 0 : 1),
        separatorBuilder: (_, _) => const SizedBox(height: 8),
        itemBuilder: (context, index) {
          if (index >= _posts.length) {
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Center(
                child: _loadingMore
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : TextButton(onPressed: _loadMore, child: const Text('加载更多')),
              ),
            );
          }
          return _PostCard(post: _posts[index], onTap: () => _open(_posts[index]));
        },
      ),
    );
  }
}

class _PostCard extends StatelessWidget {
  const _PostCard({required this.post, required this.onTap});

  final CommunityPost post;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final accent = post.isMaterial ? const Color(0xFF0E7490) : scheme.primary;
    return Material(
      color: scheme.surface,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: accent.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      post.isMaterial ? '资料' : '讨论',
                      style: theme.textTheme.labelSmall?.copyWith(color: accent),
                    ),
                  ),
                  const SizedBox(width: 8),
                  if (post.course.isNotEmpty)
                    Flexible(
                      child: Text(
                        post.course,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                      ),
                    ),
                  const Spacer(),
                  Text(
                    post.createdAt == null ? '' : formatRelative(post.createdAt!),
                    style: theme.textTheme.labelSmall?.copyWith(color: scheme.outline),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                post.title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w600,
                  fontSize: 14.5,
                  height: 1.35,
                ),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Icon(Icons.person_outline_rounded, size: 13, color: scheme.onSurfaceVariant),
                  const SizedBox(width: 3),
                  Text(
                    post.author,
                    style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                  ),
                  if (post.attachments.isNotEmpty) ...[
                    const SizedBox(width: 10),
                    Icon(Icons.attach_file_rounded, size: 13, color: scheme.onSurfaceVariant),
                    Text(
                      '${post.attachments.length}',
                      style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                  ],
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CommunityDetailPage extends StatefulWidget {
  const _CommunityDetailPage({required this.client, required this.post});

  final GatewayClient client;
  final CommunityPost post;

  @override
  State<_CommunityDetailPage> createState() => _CommunityDetailPageState();
}

class _CommunityDetailPageState extends State<_CommunityDetailPage> {
  late CommunityPost _post = widget.post;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    // 列表里的正文可能被截断，进详情再取一次完整内容。
    _refresh();
  }

  Future<void> _refresh() async {
    setState(() => _loading = true);
    try {
      final post = await widget.client.communityPost(widget.post.id);
      if (mounted) setState(() => _post = post);
    } catch (_) {
      // 列表数据也能看，失败就保持原样。
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
              child: Row(
                children: [
                  _CircleIcon(
                    icon: Icons.arrow_back_rounded,
                    onTap: () => Navigator.of(context).maybePop(),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      _post.isMaterial ? '资料详情' : '讨论详情',
                      style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                    ),
                  ),
                  if (_loading)
                    const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
                children: [
                  Text(
                    _post.title,
                    style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700, height: 1.35),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Text(
                        _post.author,
                        style: theme.textTheme.labelSmall?.copyWith(color: scheme.onSurfaceVariant),
                      ),
                      if (_post.course.isNotEmpty) ...[
                        const SizedBox(width: 8),
                        Text(
                          _post.course,
                          style: theme.textTheme.labelSmall?.copyWith(color: scheme.primary),
                        ),
                      ],
                      if (_post.createdAt != null) ...[
                        const SizedBox(width: 8),
                        Text(
                          formatRelative(_post.createdAt!),
                          style: theme.textTheme.labelSmall?.copyWith(color: scheme.outline),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (_post.body.isNotEmpty)
                    MarkdownText(_post.body, style: theme.textTheme.bodyMedium)
                  else
                    Text('这条分享没有正文。', style: theme.textTheme.bodySmall),
                  if (_post.attachments.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    Text('附件', style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                    const SizedBox(height: 8),
                    for (final file in _post.attachments)
                      Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        decoration: BoxDecoration(
                          color: scheme.surface,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: scheme.outlineVariant),
                        ),
                        child: Row(
                          children: [
                            Icon(Icons.insert_drive_file_outlined, size: 16, color: scheme.primary),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                file.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: theme.textTheme.bodySmall,
                              ),
                            ),
                            Text(
                              '${(file.size / 1024).ceil()} KB',
                              style: theme.textTheme.labelSmall?.copyWith(color: scheme.outline),
                            ),
                          ],
                        ),
                      ),
                    Text(
                      '手机端暂不支持下载附件，可在电脑上的 Dela 里打开。',
                      style: theme.textTheme.labelSmall?.copyWith(color: scheme.outline),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CircleIcon extends StatelessWidget {
  const _CircleIcon({required this.icon, required this.onTap});

  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return InkWell(
      onTap: onTap,
      customBorder: const CircleBorder(),
      child: Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: scheme.surface,
          shape: BoxShape.circle,
          border: Border.all(color: scheme.outlineVariant),
        ),
        child: Icon(icon, size: 20, color: scheme.onSurface),
      ),
    );
  }
}
/// 公开入口：让其他页面（如课程详情）打开帖子详情。
class CommunityPostPage extends StatelessWidget {
  const CommunityPostPage({super.key, required this.client, required this.post});

  final GatewayClient client;
  final CommunityPost post;

  @override
  Widget build(BuildContext context) => _CommunityDetailPage(client: client, post: post);
}
