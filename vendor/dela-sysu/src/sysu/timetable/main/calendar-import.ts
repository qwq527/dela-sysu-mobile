import { calendarEventColors, type CalendarEventColor, type CalendarEventInput } from '../contract';

export interface CalendarImportResult {
  readonly events: CalendarEventInput[];
  readonly duplicateCount: number;
}

export function parseCalendarImport(text: string): CalendarImportResult {
  if (text.length > 2 * 1024 * 1024) throw new Error('日程文件不能超过 2 MB。');
  const source = text.replace(/^\uFEFF/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : '';
    const position = /position (\d+)/.exec(message);
    const reportedLine = /line (\d+)/.exec(message);
    const line = position
      ? source.slice(0, Number(position[1])).split('\n').length
      : reportedLine
        ? Number(reportedLine[1])
        : source.split('\n').length;
    throw new Error(`第 ${line} 行：JSON 格式无效，请检查引号、逗号和括号。`);
  }
  if (!Array.isArray(parsed)) throw new Error('第 1 行：日历文件必须是 JSON 数组。');

  if (parsed.length > 500) throw new Error('每次最多导入 500 条日程。');
  const itemLines: number[] = [];
  let line = 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let expectingItem = false;
  for (const char of source) {
    if (char === '\n') line += 1;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (depth === 1 && expectingItem && !/\s/.test(char) && char !== ']') {
      itemLines.push(line);
      expectingItem = false;
    }
    if (char === '"') inString = true;
    else if (char === '[' || char === '{') {
      depth += 1;
      if (depth === 1) expectingItem = true;
    } else if (char === ']' || char === '}') depth -= 1;
    else if (char === ',' && depth === 1) expectingItem = true;
  }

  const events: CalendarEventInput[] = [];
  const seen = new Set<string>();
  let duplicateCount = 0;
  for (const [index, item] of parsed.entries()) {
    const fail = (message: string): never => {
      throw new Error(`第 ${itemLines[index] ?? 1} 行，第 ${index + 1} 条：${message}`);
    };
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      fail('日历事件必须是对象。');
    }
    const record = item as Record<string, unknown>;
    if (
      typeof record.title !== 'string' ||
      !record.title.trim() ||
      record.title.trim().length > 120
    ) {
      fail('title 必须是 1–120 字的事件名称。');
    }
    const title = (record.title as string).trim();
    const startAt = parseZonedDateTime(record.startAt);
    const endAt = parseZonedDateTime(record.endAt);
    if (!startAt) fail('startAt 必须是有效且带时区的日期时间，例如 2026-11-03T08:00:00+08:00。');
    if (!endAt) fail('endAt 必须是有效且带时区的日期时间，例如 2026-11-03T09:00:00+08:00。');
    if (Date.parse(endAt!) <= Date.parse(startAt!)) fail('endAt 必须晚于 startAt。');
    if (
      record.location !== undefined &&
      (typeof record.location !== 'string' || record.location.trim().length > 120)
    ) {
      fail('location 必须是不超过 120 字的地点。');
    }
    if (
      record.color !== undefined &&
      !calendarEventColors.includes(record.color as CalendarEventColor)
    ) {
      fail(`color 必须是以下颜色之一：${calendarEventColors.join('、')}。`);
    }
    const location = typeof record.location === 'string' ? record.location.trim() : '';
    const key = JSON.stringify([title, startAt, endAt, location]);
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    events.push({
      title,
      startAt: startAt!,
      endAt: endAt!,
      ...(location ? { location } : {}),
      ...(record.color !== undefined ? { color: record.color as CalendarEventColor } : {}),
    });
  }
  return { events, duplicateCount };
}

function parseZonedDateTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(
      text,
    );
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (
    year < 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth[month - 1]! ||
    Number(match[4]) > 23 ||
    Number(match[5]) > 59 ||
    Number(match[6]) > 59 ||
    Number(match[7] ?? 0) > 23 ||
    Number(match[8] ?? 0) > 59
  )
    return null;
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}
