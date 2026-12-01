// SYSU 特有数据：课表、课程、待办。只读 SQL，避开模块入口里的 Electron 依赖。
import { z } from 'zod';
import { getDatabase } from '../../vendor/dela-sysu/src/app/main/database';
import { registerCommandDomain } from '../../vendor/dela-sysu/src/core/capabilities/commands';
import { page, tool } from '../../vendor/dela-sysu/src/core/capabilities/domain-tools';

export interface TimetableLesson {
  id: number;
  title: string;
  startAt: string;
  endAt: string;
  location: string;
  teacher: string;
  color: string | null;
}

export function listLessons(rangeStart: string, rangeEnd: string): TimetableLesson[] {
  return getDatabase()
    .prepare(
      `SELECT id, title, start_at AS startAt, end_at AS endAt, location, teacher, color
       FROM sysu_timetable_events WHERE start_at < ? AND end_at > ?
       ORDER BY start_at, end_at, title`,
    )
    .all(new Date(rangeEnd).toISOString(), new Date(rangeStart).toISOString()) as TimetableLesson[];
}

export interface CourseItem {
  projectId: string;
  name: string;
  code: string;
  term: string;
  teacher: string;
}

/** 课程 = workspace 里的项目 + sysu_course_settings 的元数据。 */
export function listCourses(): CourseItem[] {
  return getDatabase()
    .prepare(
      `SELECT e.id AS projectId, e.name AS name, c.code AS code, c.term AS term, c.teacher AS teacher
       FROM sysu_course_settings c JOIN workspace_entries e ON e.id = c.project_id
       ORDER BY c.term DESC, e.name`,
    )
    .all() as CourseItem[];
}

/** 今天的课：按本地时区取当天 00:00 到次日 00:00。 */
export function todayRange(now = new Date()): { from: string; to: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { from: start.toISOString(), to: end.toISOString() };
}

interface StoredTodoTime {
  kind: 'due' | 'span' | 'allDay';
  at?: string;
  start?: string;
  end?: string;
  startDate?: string;
  endDate?: string;
}

interface StoredTodo {
  id: string;
  title: string;
  notes?: string;
  time?: StoredTodoTime | null;
  status?: 'open' | 'done' | 'unknown';
  projectId?: string;
  createdAt?: string;
}

export interface TodoView {
  id: string;
  title: string;
  notes: string;
  status: string;
  timeKind: string | null;
  startAt: string | null;
  endAt: string | null;
  projectId: string | null;
  courseName: string | null;
}

function todoWindow(time: StoredTodoTime | null | undefined): [number, number] | null {
  if (!time) return null;
  if (time.kind === 'due' && time.at) return [Date.parse(time.at), Date.parse(time.at)];
  if (time.kind === 'span' && time.start && time.end)
    return [Date.parse(time.start), Date.parse(time.end)];
  if (time.kind === 'allDay' && time.startDate && time.endDate) {
    const start = new Date(`${time.startDate}T00:00:00`);
    const end = new Date(`${time.endDate}T00:00:00`);
    end.setDate(end.getDate() + 1);
    return [start.getTime(), end.getTime()];
  }
  return null;
}

/** 未完成待办，按时间区间过滤；没有时间的待办只在不限范围时返回。 */
export function listTodos(from?: string, to?: string, projectId?: string): TodoView[] {
  const rows = getDatabase()
    .prepare('SELECT id, data FROM todo_items')
    .all() as { id: string; data: string }[];
  const courses = new Map(listCourses().map((course) => [course.projectId, course.name]));
  const fromAt = from ? Date.parse(from) : -Infinity;
  const toAt = to ? Date.parse(to) : Infinity;
  const items: TodoView[] = [];
  for (const row of rows) {
    let item: StoredTodo;
    try {
      item = JSON.parse(row.data) as StoredTodo;
    } catch {
      continue;
    }
    if (item.status === 'done') continue;
    if (projectId && item.projectId !== projectId) continue;
    const window = todoWindow(item.time ?? null);
    if (!window && (from || to)) continue;
    if (window && (window[1] < fromAt || window[0] >= toAt)) continue;
    items.push({
      id: row.id,
      title: item.title ?? '未命名待办',
      notes: item.notes ?? '',
      status: item.status ?? 'open',
      timeKind: item.time?.kind ?? null,
      startAt: window ? new Date(window[0]).toISOString() : null,
      endAt: window ? new Date(window[1]).toISOString() : null,
      projectId: item.projectId ?? null,
      courseName: item.projectId ? (courses.get(item.projectId) ?? null) : null,
    });
  }
  return items.sort((a, b) => {
    const left = a.startAt ? Date.parse(a.startAt) : Infinity;
    const right = b.startAt ? Date.parse(b.startAt) : Infinity;
    return left === right ? a.title.localeCompare(b.title) : left - right;
  });
}

/** 完成 / 取消完成一条待办；写回 todo_items.data 的 status 字段。 */
export function setTodoDone(id: string, done: boolean): { id: string; done: boolean } | null {
  const db = getDatabase();
  const row = db.prepare('SELECT id, data FROM todo_items WHERE id = ?').get(id) as
    | { id: string; data: string }
    | undefined;
  if (!row) return null;
  const item = JSON.parse(row.data) as StoredTodo;
  item.status = done ? 'done' : 'open';
  db.prepare('UPDATE todo_items SET data = ? WHERE id = ?').run(JSON.stringify(item), id);
  return { id, done };
}

const coursesSkill = `# 中大课程

本机「Dela 中大版」里的课程列表：课程就是工作区里的项目，带有课程代码、学期与教师。

## 什么时候用
- 用户问「我这学期有哪些课」「某门课的代码/老师」。
- 需要把会话或文件归到某门课程时，先用 list_courses 找到 projectId。

## 注意
- 课程数据只在本机，不要猜测；查不到就是没有登记。
- 课程资料是项目目录里的文件，用 ls/read 查看，不要编造文件名。`;

const todoSkill = `# 中大待办与截止时间

本机待办：个人安排的作业、DDL、考试等。时间有三种：截止（due）、时段（span）、全天（allDay）。

## 什么时候用
- 用户问「这周有什么作业」「今天还有什么要做」「某门课的截止时间」。
- 回答时给出标题、课程名与时间；没有时间的待办单独说。

## 注意
- 默认只看未完成；需要范围时传 rangeStart / rangeEnd（UTC ISO）。
- 待办数据只在本机，不要编造。`;

/** 命令域在启动时注册一次，Agent 经 dela 命令桥调用。 */
export function registerSysuCommands(): void {
  registerCommandDomain({
    name: 'sysu-courses',
    description: '读取本机已登记的中大课程',
    skill: { name: 'sysu-courses', files: [{ path: 'SKILL.md', content: coursesSkill }] },
    commands: {
      list_courses: tool('列出本机课程（名称、代码、学期、教师、projectId）', z.object({}).strict(), () =>
        page(listCourses(), 0, 100),
      ),
    },
  });

  registerCommandDomain({
    name: 'sysu-todo',
    description: '读取本机待办与截止时间',
    skill: { name: 'sysu-todo', files: [{ path: 'SKILL.md', content: todoSkill }] },
    commands: {
      list_todos: tool(
        '列出未完成待办；可按 UTC ISO 时间区间与课程 projectId 过滤',
        z
          .object({
            rangeStart: z.string().datetime().optional(),
            rangeEnd: z.string().datetime().optional(),
            projectId: z.string().optional(),
          })
          .strict(),
        ({ rangeStart, rangeEnd, projectId }) =>
          page(listTodos(rangeStart, rangeEnd, projectId), 0, 100),
      ),
    },
  });
}

