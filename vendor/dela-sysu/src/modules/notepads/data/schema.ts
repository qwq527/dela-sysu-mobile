import type { Schema } from '../../../core/ports';

export const notepadSchema: Schema = {
  tables: [
    `CREATE TABLE IF NOT EXISTS quick_notepads (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      color TEXT NOT NULL,
      pinned INTEGER NOT NULL,
      course_project_id TEXT REFERENCES workspace_entries(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    )`,
  ],
};
