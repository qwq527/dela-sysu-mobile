import type { SchedulePreview } from '../contract';
import { parseCalendarImport } from './calendar-import';
import { documentDate, parseDocumentCalendar } from './document-calendar-import';
import { parseIcsCalendar, type IcsImportOptions } from './ics-calendar';
import { normalizeSysuTimetable } from './sysu-timetable-import';
import { readWordTables } from './word-table';

export function previewWord(bytes: Uint8Array, semesterStart?: string): SchedulePreview {
  const word = readWordTables(bytes);
  if (!word)
    throw new Error('请选择中大教务系统导出的 Word 课表或 DOCX。旧版二进制 DOC 请先另存为 DOCX。');
  const school = normalizeSysuTimetable(word.tables);
  if (!school) return parseDocumentCalendar(word.text, { semesterStart });

  if (
    !semesterStart ||
    !documentDate(semesterStart) ||
    new Date(`${semesterStart}T00:00:00Z`).getUTCDay() !== 1
  )
    throw new Error('请填写本学期第一周的周一。');
  const monday = Date.parse(`${semesterStart}T00:00:00Z`);
  const events = school.lessons.flatMap((lesson) =>
    lesson.weeks.map((week) => {
      const day = new Date(monday + ((week - 1) * 7 + lesson.weekday - 1) * 86400000)
        .toISOString()
        .slice(0, 10);
      return {
        title: lesson.title,
        startAt: new Date(`${day}T${lesson.startTime}:00+08:00`).toISOString(),
        endAt: new Date(`${day}T${lesson.endTime}:00+08:00`).toISOString(),
        location: lesson.location,
        teacher: lesson.teacher,
      };
    }),
  );
  if (events.length > 500) throw new Error('每次最多导入 500 堂课，请拆分课表。');
  return {
    events: events.sort((a, b) => a.startAt.localeCompare(b.startAt)),
    duplicateCount: 0,
    recognizedRowCount: school.sourceBlockCount,
    warnings: school.warnings,
    issues: [],
  };
}

export function previewCalendar(
  format: 'ics' | 'json',
  text: string,
  range?: IcsImportOptions,
): SchedulePreview {
  if (format === 'ics') {
    if (!range) throw new Error('请填写 ICS 导入区间。');
    const result = parseIcsCalendar(text, range);
    return { ...result, recognizedRowCount: result.sourceEventCount, issues: [] };
  }
  const result = parseCalendarImport(text);
  return { ...result, recognizedRowCount: result.events.length, issues: [] };
}
