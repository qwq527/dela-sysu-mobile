import { z } from 'zod';
import { defineContract } from '../../core/protocol/contract';
import { calendarColors, type CalendarColor } from '../../ui/lib/calendar-colors';

export { calendarColors as calendarEventColors, type CalendarColor as CalendarEventColor };

export const importFileLimit = 2 * 1024 * 1024;
const instant = z.iso.datetime();
export const scheduleRange = z
  .object({ rangeStart: instant, rangeEnd: instant })
  .refine(
    ({ rangeStart, rangeEnd }) => Date.parse(rangeStart) < Date.parse(rangeEnd),
    '结束时间须晚于开始时间',
  );

const lessonInput = z
  .object({
    title: z.string().trim().min(1).max(120),
    startAt: instant.transform((value) => new Date(value).toISOString()),
    endAt: instant.transform((value) => new Date(value).toISOString()),
    location: z.string().trim().max(120).optional(),
    teacher: z.string().trim().max(120).optional(),
    color: z.enum(calendarColors).optional(),
  })
  .refine(({ startAt, endAt }) => startAt < endAt, '结束时间须晚于开始时间');

export type CalendarEventInput = z.infer<typeof lessonInput>;
export type Lesson = Omit<CalendarEventInput, 'location' | 'teacher' | 'color'> & {
  id: number;
  location: string;
  teacher: string;
  color: CalendarColor | null;
};

export interface DocumentImportOptions {
  readonly semesterStart?: string;
}

export interface DocumentCalendarPreview {
  readonly events: readonly CalendarEventInput[];
  readonly duplicateCount: number;
  readonly recognizedRowCount: number;
  readonly issues: readonly { line: number; text: string; message: string }[];
}

export interface SchedulePreview extends DocumentCalendarPreview {
  readonly warnings?: readonly string[];
}

const semesterStart = z.iso.date().optional();
const preview = z.custom<SchedulePreview>();
const bytes = z
  .instanceof(Uint8Array)
  .refine(
    (value) => value.byteLength > 0 && value.byteLength <= importFileLimit,
    '课表文件须大于 0 字节且不超过 2 MB',
  );

export const scheduleContract = defineContract('sysu-timetable', {
  list: { input: scheduleRange, output: z.custom<Lesson[]>() },
  word: { input: z.object({ bytes, semesterStart }), output: preview },
  text: {
    input: z.object({ text: z.string().max(200000), semesterStart }),
    output: preview,
  },
  calendar: {
    input: z.object({
      format: z.enum(['ics', 'json']),
      text: z.string().max(importFileLimit),
      range: scheduleRange.optional(),
    }),
    output: preview,
  },
  save: {
    input: z.array(lessonInput).min(1).max(500),
    output: z.object({ imported: z.number(), skipped: z.number() }),
  },
  remove: { input: z.number().int().positive(), output: z.undefined() },
});

declare module '../../app/module' {
  interface NavTargets {
    sysuTimetable: {};
  }
}
