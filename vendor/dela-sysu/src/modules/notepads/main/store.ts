import { hostPorts } from '../../../core/ports';
import { createWorkspaceEntry } from '../../workspace';
import type { Notepad, NotepadInput } from '../contract';

type Row = Omit<Notepad, 'pinned'> & { pinned: number };
const fields =
  'id, title, body AS text, color, pinned, course_project_id AS courseProjectId, updated_at AS updatedAt';

export function listNotepads(): Notepad[] {
  const rows = hostPorts()
    .database()
    .prepare(`SELECT ${fields} FROM quick_notepads ORDER BY pinned DESC, updated_at DESC`)
    .all() as Row[];
  return rows.map((note) => ({ ...note, pinned: !!note.pinned }));
}

export function saveNotepad(note: NotepadInput): Notepad {
  const { database, projects } = hostPorts();
  if (note.courseProjectId && !projects.local().some(({ id }) => id === note.courseProjectId))
    throw new Error('请选一个现有的本地项目');
  const updatedAt = new Date().toISOString();
  database()
    .prepare(
      `INSERT INTO quick_notepads (id, title, body, color, pinned, course_project_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET title=excluded.title, body=excluded.body, color=excluded.color,
       pinned=excluded.pinned, course_project_id=excluded.course_project_id, updated_at=excluded.updated_at`,
    )
    .run(
      note.id,
      note.title,
      note.text,
      note.color,
      Number(note.pinned),
      note.courseProjectId,
      updatedAt,
    );
  return { ...note, updatedAt };
}

export function removeNotepad(id: string): undefined {
  hostPorts().database().prepare('DELETE FROM quick_notepads WHERE id=?').run(id);
  return undefined;
}

export function copyNotepadToMarkdown(id: string) {
  const note = hostPorts()
    .database()
    .prepare(`SELECT ${fields} FROM quick_notepads WHERE id=?`)
    .get(id) as Row | undefined;
  if (!note) throw new Error('便签可能已被删除，请刷新');
  const title = note.title || '未命名便签';
  const filename = title.replace(/[<>:"/\\|?*]/g, '_').trim();
  return createWorkspaceEntry({
    parentId: note.courseProjectId,
    name: `${filename}.md`,
    kind: 'file',
    text: `# ${title}\n\n${note.text}\n`,
  });
}
