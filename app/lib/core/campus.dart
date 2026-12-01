/// 一条课表记录，对应 SYSU 网关的 `/v1/sysu/timetable`。
class Lesson {
  const Lesson({
    required this.id,
    required this.title,
    required this.startAt,
    required this.endAt,
    this.location = '',
    this.teacher = '',
    this.color,
  });

  final int id;
  final String title;
  final DateTime startAt;
  final DateTime endAt;
  final String location;
  final String teacher;
  final String? color;

  bool get running => DateTime.now().isAfter(startAt) && DateTime.now().isBefore(endAt);

  factory Lesson.fromJson(Map<String, dynamic> json) => Lesson(
    id: json['id'] as int? ?? 0,
    title: json['title'] as String? ?? '',
    startAt: DateTime.parse(json['startAt'] as String).toLocal(),
    endAt: DateTime.parse(json['endAt'] as String).toLocal(),
    location: json['location'] as String? ?? '',
    teacher: json['teacher'] as String? ?? '',
    color: json['color'] as String?,
  );
}

class Course {
  const Course({
    required this.projectId,
    required this.name,
    required this.code,
    required this.term,
    required this.teacher,
  });

  final String projectId;
  final String name;
  final String code;
  final String term;
  final String teacher;

  factory Course.fromJson(Map<String, dynamic> json) => Course(
    projectId: json['projectId'] as String? ?? '',
    name: json['name'] as String? ?? '',
    code: json['code'] as String? ?? '',
    term: json['term'] as String? ?? '',
    teacher: json['teacher'] as String? ?? '',
  );
}

/// 逸友区帖子（只读）。
class CommunityAttachment {
  const CommunityAttachment({required this.name, required this.size});

  final String name;
  final int size;

  factory CommunityAttachment.fromJson(Map<String, dynamic> json) => CommunityAttachment(
    name: json['name'] as String? ?? '',
    size: (json['size'] as num?)?.toInt() ?? 0,
  );
}

class CommunityPost {
  const CommunityPost({
    required this.id,
    required this.title,
    required this.body,
    required this.kind,
    required this.course,
    required this.author,
    required this.createdAt,
    this.tags = const [],
    this.attachments = const [],
  });

  final String id;
  final String title;
  final String body;
  final String kind;
  final String course;
  final String author;
  final DateTime? createdAt;
  final List<String> tags;
  final List<CommunityAttachment> attachments;

  bool get isMaterial => kind == 'material';

  factory CommunityPost.fromJson(Map<String, dynamic> json) => CommunityPost(
    id: json['id'] as String? ?? '',
    title: json['title'] as String? ?? '',
    body: json['body'] as String? ?? '',
    kind: json['kind'] as String? ?? 'discussion',
    course: json['course'] as String? ?? '',
    author: json['author'] as String? ?? '同学',
    createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '')?.toLocal(),
    tags: (json['tags'] as List<dynamic>? ?? const []).whereType<String>().toList(),
    attachments: (json['attachments'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(CommunityAttachment.fromJson)
        .toList(),
  );
}

class CommunityPage {
  const CommunityPage({required this.items, required this.total, this.nextOffset});

  final List<CommunityPost> items;
  final int total;
  final int? nextOffset;

  factory CommunityPage.fromJson(Map<String, dynamic> json) => CommunityPage(
    items: (json['items'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(CommunityPost.fromJson)
        .toList(),
    total: (json['total'] as num?)?.toInt() ?? 0,
    nextOffset: (json['nextOffset'] as num?)?.toInt(),
  );
}

/// 一条未完成待办，对应 `/v1/sysu/todos`。
class TodoView {
  const TodoView({
    required this.id,
    required this.title,
    this.courseName,
    this.startAt,
    this.endAt,
  });

  final String id;
  final String title;
  final String? courseName;
  final DateTime? startAt;
  final DateTime? endAt;

  factory TodoView.fromJson(Map<String, dynamic> json) => TodoView(
    id: json['id'] as String? ?? '',
    title: json['title'] as String? ?? '',
    courseName: json['courseName'] as String?,
    startAt: DateTime.tryParse(json['startAt'] as String? ?? '')?.toLocal(),
    endAt: DateTime.tryParse(json['endAt'] as String? ?? '')?.toLocal(),
  );
}
