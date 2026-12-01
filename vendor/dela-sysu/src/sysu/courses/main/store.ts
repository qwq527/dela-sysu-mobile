import { hostPorts } from '../../../core/ports';
import { createWorkspaceEntry } from '../../../modules/workspace';
import type { Course, CourseInput, CourseState } from '../contract';

export function listCourses(): CourseState {
  const { projects, database } = hostPorts();
  const rows = database()
    .prepare('SELECT project_id AS projectId, code, term, teacher FROM sysu_course_settings')
    .all() as Omit<Course, 'name'>[];
  const byId = new Map(rows.map((row) => [row.projectId, row]));
  const items: Course[] = [];
  const available: CourseState['available'] = [];
  for (const project of projects.local()) {
    const row = byId.get(project.id);
    if (row) items.push({ name: project.name, ...row });
    else available.push({ id: project.id, name: project.name });
  }
  return { items, available };
}

export function saveCourse(input: CourseInput): Course {
  const { projects, database } = hostPorts();
  const project =
    input.mode === 'create'
      ? createWorkspaceEntry({ parentId: null, name: input.name, kind: 'project' })
      : projects.local().find(({ id }) => id === input.projectId);
  if (!project) throw new Error('请选择已登记的本地项目');
  const { code, term, teacher } = input;
  database()
    .prepare(
      `INSERT INTO sysu_course_settings (project_id, code, term, teacher) VALUES (?, ?, ?, ?)
      ON CONFLICT (project_id) DO UPDATE SET code = excluded.code, term = excluded.term, teacher = excluded.teacher`,
    )
    .run(project.id, code, term, teacher);
  return { projectId: project.id, name: project.name, code, term, teacher };
}

export function unregisterCourse(id: string): undefined {
  hostPorts().database().prepare('DELETE FROM sysu_course_settings WHERE project_id = ?').run(id);
  return undefined;
}
