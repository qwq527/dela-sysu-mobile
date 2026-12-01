import type { Schema } from '../../../core/ports';

export const scheduleSchema: Schema = {
  tables: [
    `CREATE TABLE IF NOT EXISTS sysu_timetable_events (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      teacher TEXT NOT NULL DEFAULT '',
      color TEXT,
      UNIQUE (start_at, end_at, title, location)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_sysu_timetable_events_dates ON sysu_timetable_events(start_at, end_at)',
  ],
};
