import { parseCalendarImport, type CalendarImportResult } from './calendar-import';
import type {
  CalendarEventInput,
  DocumentCalendarPreview,
  DocumentImportOptions,
} from '../contract';

const DAY = 86400000;
const datePattern = /\d{4}(?:[-/.]\d{1,2}[-/.]\d{1,2}|年\d{1,2}月\d{1,2}日)/g;
const timePattern = /\b(\d{1,2}[:：]\d{2})\s*[-–—~～至]\s*(\d{1,2}[:：]\d{2})\b/;
const aliases: Record<string, string> = {
  课程: 'title',
  课程名称: 'title',
  课程名: 'title',
  活动: 'title',
  名称: 'title',
  title: 'title',
  日期: 'date',
  上课日期: 'date',
  date: 'date',
  开始: 'start',
  开始时间: 'start',
  起始时间: 'start',
  start: 'start',
  结束: 'end',
  结束时间: 'end',
  end: 'end',
  时间: 'time',
  上课时间: 'time',
  时段: 'time',
  time: 'time',
  星期: 'weekday',
  星期几: 'weekday',
  周几: 'weekday',
  weekday: 'weekday',
  周次: 'weeks',
  上课周次: 'weeks',
  教学周: 'weeks',
  weeks: 'weeks',
  地点: 'location',
  教室: 'location',
  上课地点: 'location',
  上课教室: 'location',
  location: 'location',
  节次: 'periods',
  上课节次: 'periods',
  periods: 'periods',
};

export function documentDate(value: string): string | null {
  const parts = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(value.trim());
  if (!parts) return null;
  const canonical = `${parts[1]}-${parts[2]!.padStart(2, '0')}-${parts[3]!.padStart(2, '0')}`;
  const epoch = Date.parse(`${canonical}T00:00:00Z`);
  return Number.isFinite(epoch) && new Date(epoch).toISOString().slice(0, 10) === canonical
    ? canonical
    : null;
}

function clock(value: string): string {
  const match = /^(\d{1,2})[:：](\d{2})$/.exec(value.trim());
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59)
    throw new Error('时间须为 00:00–23:59 的钟点；仅有“第几节”时请先按本校区实际时段补全。');
  return `${match[1]!.padStart(2, '0')}:${match[2]}`;
}

function weeks(value: string): number[] {
  const odd = /单/.test(value);
  const even = /双/.test(value);
  if (odd && even) throw new Error('周次不能同时指定单周和双周。');
  const text = value.replace(/[第周()（）单双\s]/g, '').replace(/[–—~～至]/g, '-');
  if (!/^\d+(?:-\d+)?(?:[,，、]\d+(?:-\d+)?)*$/.test(text))
    throw new Error('周次须明确填写，如 1-16周、1,3,5周或 1-16周(单)。');
  const result = new Set<number>();
  for (const part of text.split(/[,，、]/)) {
    const [first, last = first] = part.split('-').map(Number) as [number, number?];
    if (first < 1 || last! < first || last! > 53) throw new Error('周次须在 1–53 内且范围递增。');
    for (let week = first; week <= last!; week++) {
      if ((!odd || week % 2 === 1) && (!even || week % 2 === 0)) result.add(week);
    }
  }
  if (!result.size) throw new Error('周次没有包含任何上课周。');
  return [...result].sort((a, b) => a - b);
}

export function parseDocumentCalendar(
  text: string,
  options: DocumentImportOptions = {},
): DocumentCalendarPreview {
  if (text.length > 200000) throw new Error('提取文字不能超过 20 万字，请拆分文档。');
  const semester = options.semesterStart ? documentDate(options.semesterStart) : null;
  if (options.semesterStart && (!semester || new Date(`${semester}T00:00:00Z`).getUTCDay() !== 1))
    throw new Error('第一周周一须为真实的周一日期，格式为 YYYY-MM-DD。');
  const events: CalendarEventInput[] = [];
  const issues: DocumentCalendarPreview['issues'][number][] = [];
  let columns: string[] | undefined;
  let recognizedRowCount = 0;
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim().replace(/\*\*/g, '');
    if (!line || /^\|?[\s:|-]+\|?$/.test(line) || /^!\[.*\]\(.*\)$/.test(line)) continue;
    const cells = (
      line.includes('|') ? line.replace(/^\|/, '').replace(/\|$/, '').split('|') : line.split('\t')
    ).map((cell) => cell.trim().replace(/<br\s*\/?>/gi, ' '));
    const header = cells.map((cell) => aliases[cell.toLowerCase().replace(/\s/g, '')] ?? '');
    if (
      header.includes('title') &&
      header.some((key) => ['date', 'weekday', 'time', 'start', 'periods'].includes(key))
    ) {
      columns = header;
      continue;
    }
    try {
      let title: string;
      let location = '';
      let start: string;
      let end: string;
      let dates: string[];
      if (columns && cells.length > 1) {
        if (cells.length !== columns.length)
          throw new Error('表格列数与表头不一致，请修正提取文字后重新识别。');
        const row = Object.fromEntries(columns.map((key, column) => [key, cells[column] ?? '']));
        title = row.title!;
        location = row.location ?? '';
        if (row.time) {
          const times = timePattern.exec(row.time);
          if (!times || times[0] !== row.time) throw new Error('时间列须明确填写 HH:mm-HH:mm。');
          start = clock(times[1]!);
          end = clock(times[2]!);
        } else {
          start = clock(row.start ?? '');
          end = clock(row.end ?? '');
        }
        if (row.date) {
          const date = documentDate(row.date);
          if (!date) throw new Error('日期无效，请填写含四位年份的真实日期。');
          dates = [date];
        } else {
          const day = /^(?:星期|周)?([一二三四五六日天1-7])$/.exec(row.weekday ?? '');
          if (!day) throw new Error('星期须明确填写周一至周日（或 1–7）。');
          if (!semester) throw new Error('每周课程需要先填写“第一周周一”，不会猜测开学日期。');
          const weekday = /^\d$/.test(day[1]!)
            ? Number(day[1])
            : '一二三四五六日'.indexOf(day[1]!.replace('天', '日')) + 1;
          dates = weeks(row.weeks ?? '').map((week) =>
            new Date(Date.parse(`${semester}T00:00:00Z`) + ((week - 1) * 7 + weekday - 1) * DAY)
              .toISOString()
              .slice(0, 10),
          );
        }
      } else {
        const foundDates = [...line.matchAll(datePattern)];
        const times = timePattern.exec(line);
        if (foundDates.length !== 1 || !times)
          throw new Error('未识别为带明确日期和起止钟点的行，或带表头的课程表。');
        const date = documentDate(foundDates[0]![0]);
        if (!date) throw new Error('日期无效，请填写含四位年份的真实日期。');
        dates = [date];
        start = clock(times[1]!);
        end = clock(times[2]!);
        const remaining = line
          .replace(foundDates[0]![0], '')
          .replace(times[0], '')
          .trim()
          .replace(/^[|\s]+|[|\s]+$/g, '');
        const place = /(?:\s+@|[|\t]|\s*(?:地点|教室)[:：])\s*(.+)$/.exec(remaining);
        location = place?.[1]?.trim() ?? '';
        title = (place ? remaining.slice(0, place.index) : remaining).trim();
      }
      if (end <= start)
        throw new Error('结束钟点须晚于开始钟点；跨日课程请拆成明确日期的两条记录。');
      const rowEvents = dates.map((date) => ({
        title,
        startAt: `${date}T${start}:00+08:00`,
        endAt: `${date}T${end}:00+08:00`,
        ...(location ? { location } : {}),
      }));
      const parsed = parseCalendarImport(JSON.stringify(rowEvents));
      if (events.length + parsed.events.length > 500)
        throw new Error('展开后超过 500 条日程，请缩小周次或拆分文档。');
      events.push(...parsed.events);
      recognizedRowCount++;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (/500/.test(message)) throw new Error(`第 ${index + 1} 行：${message}`);
      issues.push({ line: index + 1, text: raw, message });
    }
  }
  const parsed: CalendarImportResult = parseCalendarImport(JSON.stringify(events));
  return { ...parsed, issues, recognizedRowCount };
}
