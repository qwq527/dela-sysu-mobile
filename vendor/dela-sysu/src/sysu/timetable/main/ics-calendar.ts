import ICAL from 'ical.js';
import { parseCalendarImport, type CalendarImportResult } from './calendar-import';
import type { CalendarEventInput } from '../contract';

type Component = InstanceType<typeof ICAL.Component>;
type Time = InstanceType<typeof ICAL.Time>;

export interface IcsImportOptions {
  readonly rangeStart: string;
  readonly rangeEnd: string;
}

export interface IcsCalendarImportResult extends CalendarImportResult {
  readonly sourceEventCount: number;
  readonly recurringCount: number;
}

const DAY = 86400000;
const MAX_ITERATIONS = 20000;

export function parseIcsCalendar(text: string, options: IcsImportOptions): IcsCalendarImportResult {
  if (!options.rangeStart.endsWith('Z') || !options.rangeEnd.endsWith('Z')) {
    throw new Error('导入区间必须使用 UTC Z 日期时间。');
  }
  const range = parseCalendarImport(
    JSON.stringify([{ title: '导入区间', startAt: options.rangeStart, endAt: options.rangeEnd }]),
  ).events[0]!;
  const from = Date.parse(range.startAt);
  const until = Date.parse(range.endAt);
  if (until - from > 366 * DAY) throw new Error('导入区间不能超过 366 天。');

  let calendar: Component;
  try {
    calendar = new ICAL.Component(ICAL.parse(text.replace(/^\uFEFF/, '')));
  } catch {
    throw new Error('ICS 格式无效，请选择完整的 iCalendar 文件。');
  }
  if (calendar.name !== 'vcalendar' || calendar.getFirstPropertyValue('version') !== '2.0') {
    throw new Error('文件必须是 VERSION:2.0 的 VCALENDAR。');
  }
  if (calendar.getFirstPropertyValue('method') === 'CANCEL') {
    throw new Error('不支持 METHOD:CANCEL 通知文件，请导出完整日历。');
  }

  const shanghai = new ICAL.Timezone({ tzid: 'Asia/Shanghai' });
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const offsets = new Map<number, number>();
  shanghai.utcOffset = (time: Time) => {
    const wall = Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
    const cached = offsets.get(wall);
    if (cached !== undefined) return cached;
    const wallAt = (epoch: number) => {
      const parts = Object.fromEntries(
        formatter.formatToParts(epoch).map((part) => [part.type, part.value]),
      );
      return Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour),
        Number(parts.minute),
        Number(parts.second),
      );
    };
    const possibleOffsets = new Set(
      [-DAY, 0, DAY].map((delta) => (wallAt(wall + delta) - wall - delta) / 1000),
    );
    const matches = [...possibleOffsets].filter((offset) => wallAt(wall - offset * 1000) === wall);
    if (!matches.length)
      throw new Error('Asia/Shanghai 日期时间落在夏令时跳过的时段，请检查源日程。');
    const offset = Math.max(...matches);
    offsets.set(wall, offset);
    return offset;
  };

  const zones = calendar.getAllSubcomponents('vtimezone');
  const zoneIds = new Set<string>();
  let timezoneWork = 0;
  for (const zone of zones) {
    const id = zone.getFirstPropertyValue('tzid');
    if (typeof id !== 'string' || !id || zoneIds.has(id))
      throw new Error('VTIMEZONE 缺少唯一的 TZID。');
    zoneIds.add(id);
    for (const observance of zone.getAllSubcomponents()) {
      if (!['standard', 'daylight'].includes(observance.name))
        throw new Error(`时区 ${id} 包含不支持的定义。`);
      for (const ruleProperty of observance.getAllProperties('rrule')) {
        const rule = ruleProperty.getFirstValue();
        if (!(rule instanceof ICAL.Recur) || rule.freq !== 'YEARLY')
          throw new Error(`时区 ${id} 仅支持年度夏令时规则。`);
        const allowed = new Set(['BYMONTH', 'BYDAY', 'BYMONTHDAY']);
        if (
          Object.keys(rule.parts).some((part) => !allowed.has(part)) ||
          (rule.parts.BYDAY && rule.parts.BYMONTHDAY) ||
          Object.values(rule.parts).some(
            (values) => !Array.isArray(values) || values.length !== 1,
          ) ||
          (rule.parts.BYDAY ?? []).some((day) => !/^[+-]?[1-5]?(MO|TU|WE|TH|FR|SA|SU)$/.test(day))
        ) {
          throw new Error(`时区 ${id} 的年度规则过于复杂，请导出带完整时区定义的标准日历。`);
        }
        const first = observance.getFirstPropertyValue('dtstart');
        if (!(first instanceof ICAL.Time)) throw new Error(`时区 ${id} 缺少 DTSTART。`);
        timezoneWork += Math.max(
          0,
          Math.max(new Date(until).getUTCFullYear(), new Date().getUTCFullYear()) + 5 - first.year,
        );
        if (timezoneWork > MAX_ITERATIONS) throw new Error('时区定义超过计算预算，请缩减源日历。');
      }
    }
  }

  const components = calendar.getAllSubcomponents('vevent');
  const selected = new Map<string, Component>();
  let duplicateCount = 0;
  for (const component of components) {
    const uid = component.getFirstPropertyValue('uid');
    if (typeof uid !== 'string' || !uid.trim()) throw new Error('VEVENT 缺少 UID，无法可靠去重。');
    const fail = (message: string): never => {
      throw new Error(`日程 ${uid}：${message}`);
    };
    for (const property of component.getAllProperties()) {
      if (property.type === 'date' || property.type === 'date-time') {
        const tzid = property.getFirstParameter('tzid');
        if (tzid && property.type === 'date') fail('全日 DATE 不能带 TZID。');
        if (tzid && tzid !== 'Asia/Shanghai' && !zoneIds.has(tzid))
          fail(`TZID ${tzid} 缺少 VTIMEZONE 定义。`);
        for (const raw of property.toJSON().slice(3) as unknown[]) {
          if (!validCalendarDate(raw, property.type === 'date'))
            fail(`${property.name.toUpperCase()} 日期无效。`);
          if (tzid && typeof raw === 'string' && raw.endsWith('Z'))
            fail('UTC Z 时间不能同时带 TZID。');
        }
        for (const value of property.getValues() as unknown[]) {
          if (value instanceof ICAL.Time && value.zone === ICAL.Timezone.localTimezone)
            value.zone = shanghai;
        }
      }
    }
    if (component.hasProperty('exrule')) fail('不支持 EXRULE，请使用 EXDATE。');
    if (component.getFirstProperty('recurrence-id')?.getFirstParameter('range'))
      fail('不支持 RANGE=THISANDFUTURE，请导出逐次例外。');
    if (component.hasProperty('dtend') && component.hasProperty('duration'))
      fail('DTEND 与 DURATION 不能同时出现。');
    if (component.getAllProperties('rrule').length > 1) fail('每个事件只支持一条 RRULE。');
    for (const property of component.getAllProperties('rdate')) {
      if (property.type === 'period') fail('不支持 RDATE;VALUE=PERIOD，请改用独立事件。');
    }
    for (const property of component.getAllProperties('rrule')) {
      const rawRule = property.toJSON()[3] as Record<string, unknown>;
      const allowedRuleParts = new Set(['freq', 'interval', 'count', 'until', 'byday', 'wkst']);
      if (
        Object.keys(rawRule).some((part) => !allowedRuleParts.has(part)) ||
        (rawRule.interval !== undefined &&
          (!Number.isInteger(rawRule.interval) || Number(rawRule.interval) < 1)) ||
        (rawRule.count !== undefined &&
          (!Number.isInteger(rawRule.count) || Number(rawRule.count) < 1))
      ) {
        fail('周重复规则仅支持有效的 INTERVAL、COUNT 或 UNTIL、BYDAY 与 WKST。');
      }
      if (
        rawRule.until !== undefined &&
        !validCalendarDate(rawRule.until, component.getFirstProperty('dtstart')?.type === 'date')
      )
        fail('RRULE UNTIL 日期无效。');
      const rule = property.getFirstValue();
      if (!(rule instanceof ICAL.Recur) || rule.freq !== 'WEEKLY')
        fail('当前仅支持 FREQ=WEEKLY 的重复日程。');
      const weekly = rule as InstanceType<typeof ICAL.Recur>;
      if (
        Object.keys(weekly.parts).some((part) => part !== 'BYDAY') ||
        (weekly.parts.BYDAY ?? []).some((day) => !/^(MO|TU|WE|TH|FR|SA|SU)$/.test(String(day))) ||
        !Number.isInteger(weekly.interval) ||
        weekly.interval < 1 ||
        (weekly.count !== null && (!Number.isInteger(weekly.count) || weekly.count < 1)) ||
        (weekly.count !== null && weekly.until !== null)
      ) {
        fail('周重复规则仅支持 INTERVAL、COUNT 或 UNTIL、BYDAY 与 WKST。');
      }
      if (weekly.until && weekly.until.zone === ICAL.Timezone.localTimezone)
        weekly.until.zone = shanghai;
    }
    const recurrence = component.getFirstPropertyValue('recurrence-id');
    const key = JSON.stringify([
      uid,
      recurrence instanceof ICAL.Time ? recurrenceKey(recurrence) : 'master',
    ]);
    const previous = selected.get(key);
    if (!previous) {
      selected.set(key, component);
      continue;
    }
    duplicateCount += 1;
    const revision = (entry: Component) => {
      const sequence = entry.getFirstPropertyValue('sequence');
      const stamp = entry.getFirstPropertyValue('dtstamp');
      return [
        typeof sequence === 'number' ? sequence : 0,
        stamp instanceof ICAL.Time ? stamp.toUnixTime() : 0,
      ];
    };
    const nextVersion = revision(component);
    const oldVersion = revision(previous);
    const difference = nextVersion[0]! - oldVersion[0]! || nextVersion[1]! - oldVersion[1]!;
    if (difference > 0) selected.set(key, component);
    else if (difference === 0 && component.toString() !== previous.toString())
      fail('同一 UID 和修订版本存在冲突，请保留最新完整日历。');
  }

  const groups = new Map<string, { master?: Component; exceptions: Map<string, Component> }>();
  for (const component of selected.values()) {
    const uid = String(component.getFirstPropertyValue('uid'));
    const group: { master?: Component; exceptions: Map<string, Component> } = groups.get(uid) ?? {
      exceptions: new Map<string, Component>(),
    };
    const recurrence = component.getFirstPropertyValue('recurrence-id');
    if (recurrence instanceof ICAL.Time) group.exceptions.set(recurrenceKey(recurrence), component);
    else group.master = component;
    groups.set(uid, group);
  }

  const events: CalendarEventInput[] = [];
  const contentKeys = new Set<string>();
  let recurringCount = 0;
  let iterations = 0;
  const append = (component: Component, start: Time, end: Time) => {
    if (component.getFirstPropertyValue('status') === 'CANCELLED') return;
    const startEpoch = start.toUnixTime() * 1000;
    const endEpoch = end.toUnixTime() * 1000;
    if (!Number.isFinite(startEpoch) || !Number.isFinite(endEpoch) || endEpoch <= startEpoch)
      throw new Error(
        `日程 ${String(component.getFirstPropertyValue('uid'))}：结束时间必须晚于开始时间。`,
      );
    if (startEpoch >= until || endEpoch <= from) return;
    const title = component.getFirstPropertyValue('summary');
    const location = component.getFirstPropertyValue('location');
    const normalized = parseCalendarImport(
      JSON.stringify([
        {
          title,
          startAt: new Date(startEpoch).toISOString(),
          endAt: new Date(endEpoch).toISOString(),
          ...(location === null ? {} : { location }),
        },
      ]),
    ).events[0]!;
    const key = JSON.stringify([
      normalized.title,
      normalized.startAt,
      normalized.endAt,
      normalized.location ?? '',
    ]);
    if (contentKeys.has(key)) {
      duplicateCount += 1;
      return;
    }
    contentKeys.add(key);
    events.push(normalized);
    if (events.length > 500)
      throw new Error('导入区间展开后超过 500 条日程，请缩短区间；未导入任何日程。');
  };
  for (const [uid, group] of groups) {
    if (!group.master) throw new Error(`日程 ${uid}：RECURRENCE-ID 缺少对应的主事件。`);
    if (group.master.getFirstPropertyValue('status') === 'CANCELLED') continue;
    const master = new ICAL.Event(group.master, { exceptions: [], strictExceptions: true });
    if (!(master.startDate instanceof ICAL.Time)) throw new Error(`日程 ${uid}：缺少 DTSTART。`);
    if (master.endDate.isDate !== master.startDate.isDate)
      throw new Error(`日程 ${uid}：DTSTART 与 DTEND 的日期类型必须一致。`);
    if (master.endDate.toUnixTime() <= master.startDate.toUnixTime())
      throw new Error(`日程 ${uid}：请提供晚于开始时间的 DTEND 或正 DURATION。`);
    for (const component of group.exceptions.values()) {
      if (component.getFirstPropertyValue('status') === 'CANCELLED') continue;
      const exception = new ICAL.Event(component, { exceptions: [] });
      if (!(exception.startDate instanceof ICAL.Time))
        throw new Error(`日程 ${uid} 的例外缺少 DTSTART。`);
      append(component, exception.startDate, exception.endDate);
    }
    if (!master.isRecurring()) {
      if (!group.exceptions.has(recurrenceKey(master.startDate)))
        append(group.master, master.startDate, master.endDate);
      continue;
    }
    recurringCount += 1;
    const excluded = new Set<string>();
    for (const property of group.master.getAllProperties('exdate')) {
      for (const value of property.getValues() as Time[]) {
        if (value.isDate !== master.startDate.isDate)
          throw new Error(`日程 ${uid}：EXDATE 必须与 DTSTART 使用相同日期类型。`);
        excluded.add(recurrenceKey(value));
      }
    }
    group.master.removeAllProperties('exdate');
    const visited = new Set<string>();
    const initialKey = recurrenceKey(master.startDate);
    if (!excluded.has(initialKey) && !group.exceptions.has(initialKey)) {
      append(group.master, master.startDate, master.endDate);
      visited.add(initialKey);
    }
    const iterator = master.iterator();
    while (true) {
      if (++iterations > MAX_ITERATIONS)
        throw new Error(
          '重复日程超过 20,000 次计算预算，请使用较新的课程起始日期或缩减源日历；未导入任何日程。',
        );
      const occurrence = iterator.next();
      if (!occurrence) break;
      if (occurrence.toUnixTime() * 1000 >= until) break;
      const key = recurrenceKey(occurrence);
      if (visited.has(key) || excluded.has(key) || group.exceptions.has(key)) continue;
      visited.add(key);
      if (master.startDate.isDate) {
        const dayCount =
          (Date.UTC(master.endDate.year, master.endDate.month - 1, master.endDate.day) -
            Date.UTC(master.startDate.year, master.startDate.month - 1, master.startDate.day)) /
          DAY;
        const end = occurrence.clone();
        end.day += dayCount;
        append(group.master, occurrence, end);
      } else {
        const detail = master.getOccurrenceDetails(occurrence);
        append(group.master, detail.startDate, detail.endDate);
      }
    }
  }
  events.sort((a, b) => a.startAt.localeCompare(b.startAt) || a.title.localeCompare(b.title));
  return { events, duplicateCount, sourceEventCount: components.length, recurringCount };
}

function recurrenceKey(time: Time): string {
  return `${time.isDate ? 'date' : 'time'}:${time.toUnixTime()}`;
}

function validCalendarDate(value: unknown, dateOnly: boolean): boolean {
  if (typeof value !== 'string') return false;
  const match = (
    dateOnly ? /^(\d{4})-(\d{2})-(\d{2})$/ : /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z?$/
  ).exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return (
    year >= 100 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= ICAL.Time.daysInMonth(month, year) &&
    (dateOnly || (Number(match[4]) <= 23 && Number(match[5]) <= 59 && Number(match[6]) <= 59))
  );
}
