import type { Schema } from '../../../core/ports';

export const courseSchema: Schema = {
  tables: [
    `CREATE TABLE IF NOT EXISTS sysu_course_settings (
      project_id TEXT PRIMARY KEY REFERENCES workspace_entries(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      term TEXT NOT NULL,
      teacher TEXT NOT NULL
    )`,
  ],
};
