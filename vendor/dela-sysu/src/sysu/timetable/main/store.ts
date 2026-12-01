import { hostPorts } from '../../../core/ports';
import type { CalendarEventInput, Lesson } from '../contract';

export function listLessons({ rangeStart, rangeEnd }: { rangeStart: string; rangeEnd: string }) {
  return hostPorts()
    .database()
    .prepare(
      `SELECT id, title, start_at AS startAt, end_at AS endAt, location, teacher, color
       FROM sysu_timetable_events WHERE start_at < ? AND end_at > ?
       ORDER BY start_at, end_at, title`,
    )
    .all(new Date(rangeEnd).toISOString(), new Date(rangeStart).toISOString()) as Lesson[];
}

export function saveLessons(events: CalendarEventInput[]) {
  const db = hostPorts().database();
  const insert = db.prepare(
    `INSERT INTO sysu_timetable_events (title, start_at, end_at, location, teacher, color)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (start_at, end_at, title, location) DO NOTHING
       RETURNING id`,
  );
  return db.transaction(() => {
    let imported = 0;
    for (const item of events) {
      const saved = insert.get(
        item.title,
        item.startAt,
        item.endAt,
        item.location ?? '',
        item.teacher ?? '',
        item.color ?? null,
      );
      if (saved) imported++;
    }
    return { imported, skipped: events.length - imported };
  })();
}

export function removeLesson(id: number): undefined {
  hostPorts().database().prepare('DELETE FROM sysu_timetable_events WHERE id = ?').run(id);
  return undefined;
}
