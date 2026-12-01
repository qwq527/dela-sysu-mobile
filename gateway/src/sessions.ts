// 会话管理：重命名、置顶、归档。Dela 的标题与可见性都只存在 sessions 表里。
import { hostPorts } from '../../vendor/dela-sysu/src/core/ports';
import { live } from '../../vendor/dela-sysu/src/core/agent/session/live';

export interface SessionMeta {
  id: string;
  title: string;
  updatedAt: string;
  pinned: boolean;
  archived: boolean;
}

function database() {
  return hostPorts().database();
}

function assertIdle(id: string) {
  if (live.get(id)?.run) throw new Error('会话正在运行，先停止再操作');
}

export function renameSession(id: string, title: string): SessionMeta {
  const name = title.trim();
  if (!name) throw new Error('标题不能为空');
  if (name.length > 200) throw new Error('标题最多 200 字');
  const result = database().prepare('UPDATE sessions SET title=? WHERE id=?').run(name, id);
  if (result.changes === 0) throw new Error('会话不存在');
  return sessionMeta(id);
}

export function setSessionVisibility(
  id: string,
  patch: { pinned?: boolean; archived?: boolean },
): SessionMeta {
  if (patch.archived) assertIdle(id);
  const sets: string[] = [];
  const values: unknown[] = [];
  if (patch.pinned !== undefined) {
    sets.push('pinned=?');
    values.push(patch.pinned ? 1 : 0);
  }
  if (patch.archived !== undefined) {
    sets.push('archived=?');
    values.push(patch.archived ? 1 : 0);
  }
  if (sets.length === 0) throw new Error('没有要修改的字段');
  const result = database()
    .prepare(`UPDATE sessions SET ${sets.join(', ')} WHERE id=?`)
    .run(...values, id);
  if (result.changes === 0) throw new Error('会话不存在');
  return sessionMeta(id);
}

export function sessionMeta(id: string): SessionMeta {
  const row = database()
    .prepare(
      'SELECT id, title, updated_at AS updatedAt, pinned, archived FROM sessions WHERE id=?',
    )
    .get(id) as
    | { id: string; title: string; updatedAt: string; pinned: number; archived: number }
    | undefined;
  if (!row) throw new Error('会话不存在');
  return {
    id: row.id,
    title: row.title,
    updatedAt: row.updatedAt,
    pinned: row.pinned === 1,
    archived: row.archived === 1,
  };
}

export function listArchivedSessions(): SessionMeta[] {
  return (
    database()
      .prepare(
        'SELECT id, title, updated_at AS updatedAt, pinned, archived FROM sessions WHERE archived=1 AND parent_id IS NULL ORDER BY updated_at DESC LIMIT 100',
      )
      .all() as { id: string; title: string; updatedAt: string; pinned: number; archived: number }[]
  ).map((row) => ({
    id: row.id,
    title: row.title,
    updatedAt: row.updatedAt,
    pinned: row.pinned === 1,
    archived: true,
  }));
}
export function listChildSessions(parentId: string): SessionMeta[] {
  return (
    database()
      .prepare(
        'SELECT id, title, updated_at AS updatedAt, pinned, archived FROM sessions WHERE parent_id=? ORDER BY updated_at DESC LIMIT 50',
      )
      .all(parentId) as { id: string; title: string; updatedAt: string; pinned: number; archived: number }[]
  ).map((row) => ({
    id: row.id,
    title: row.title,
    updatedAt: row.updatedAt,
    pinned: row.pinned === 1,
    archived: row.archived === 1,
  }));
}

