import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, FileUp, Trash2 } from 'lucide-react';
import { errorMessage } from '../../../core/protocol/contract';
import { Alert } from '../../../ui/alert';
import { Badge } from '../../../ui/badge';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
import { ConfirmDialog } from '../../../ui/dialog';
import { EmptyState } from '../../../ui/empty-state';
import { DatePicker } from '../../../ui/date-picker';
import { useNow } from '../../../ui/hooks/use-now';
import { calendarColorStyle, colorFor } from '../../../ui/lib/calendar-colors';
import { dateKey, weekDays } from '../../../ui/lib/dates';
import type { Lesson } from '../contract';
import { ImportScheduleDialog } from './ImportScheduleDialog';
import {
  addScheduleDays,
  dayFrom,
  scheduleClient,
  shanghaiClock,
  shanghaiDay,
} from './schedule-client';

export function TimetableView() {
  const now = useNow(60_000);
  const today = shanghaiDay.format(now);
  const [day, setDay] = useState(today);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteLesson, setDeleteLesson] = useState<Lesson | null>(null);
  const [message, setMessage] = useState('');
  const client = useQueryClient();
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addScheduleDays(day, -weekday);
  const key = ['sysu-timetable', 'list', monday];
  const lessons = useQuery({
    queryKey: key,
    queryFn: () =>
      scheduleClient.list({
        rangeStart: new Date(dayFrom(monday)).toISOString(),
        rangeEnd: new Date(dayFrom(addScheduleDays(monday, 7))).toISOString(),
      }),
  });
  const week = weekDays.map((label, index) => {
    const date = addScheduleDays(monday, index);
    const start = dayFrom(date);
    const end = dayFrom(addScheduleDays(date, 1));
    const items = (lessons.data ?? []).filter(
      (item) => Date.parse(item.startAt) < end && Date.parse(item.endAt) > start,
    );
    return { label, date, items };
  });
  const selected = week[weekday]!.items;
  const nextClass = day === today ? selected.find((item) => Date.parse(item.startAt) > now) : null;
  const nextDayWithClass = week.slice(weekday + 1).find(({ items }) => items.length > 0);
  const weekCount = lessons.data?.length ?? 0;
  const remove = useMutation({
    mutationFn: scheduleClient.remove,
    onSuccess: () => {
      setDeleteLesson(null);
      return client.invalidateQueries({ queryKey: ['sysu-timetable', 'list'] });
    },
  });

  return (
    <main className="mx-auto h-full w-full max-w-5xl space-y-5 overflow-y-auto p-6 max-md:p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">中大课表</h1>
          <p className="text-sm text-ink-3">课程保存在本机，按北京时间显示。</p>
        </div>
        <Button onClick={() => setImportOpen(true)}>
          <FileUp />
          导入课表
        </Button>
      </header>
      <Card variant="surface" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="上一周"
            onClick={() => setDay(addScheduleDays(day, -7))}
          >
            <ChevronLeft />
          </Button>
          <DatePicker
            aria-label="查看日期"
            value={new Date(`${day}T00:00:00`)}
            onValueChange={(date) => setDay(dateKey(date))}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="下一周"
            onClick={() => setDay(addScheduleDays(day, 7))}
          >
            <ChevronRight />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setDay(today)}>
            今天
          </Button>
        </div>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label="选择星期">
          {week.map(({ label, date, items }) => (
            <Button
              key={date}
              variant={day === date ? 'default' : 'ghost'}
              className="h-auto min-w-0 flex-col gap-1 px-1 py-2"
              aria-pressed={day === date}
              aria-label={`${date} ${label}${lessons.isSuccess ? `，${items.length} 堂课` : ''}`}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => setDay(date)}
            >
              <span className="text-xs">{label}</span>
              <span>{Number(date.slice(-2))}</span>
              <span className="text-xs tabular-nums">
                {items.length ? `${items.length} 堂` : '—'}
              </span>
            </Button>
          ))}
        </div>
        {lessons.isSuccess && (
          <p className="text-xs text-ink-3">本周共 {weekCount} 堂课 · 北京时间</p>
        )}
      </Card>
      {message && (
        <Alert tone="neutral" role="status">
          {message}
        </Alert>
      )}
      <section className="space-y-3" aria-label="当天课程">
        <h2 className="text-sm font-semibold">
          {day} · {weekDays[weekday]}
          {lessons.isSuccess && ` · ${selected.length} 堂课`}
        </h2>
        {lessons.isPending && (
          <p role="status" className="text-sm text-ink-3">
            正在加载课程
          </p>
        )}
        {lessons.isError && (
          <Alert
            role="alert"
            action={
              <Button variant="ghost" size="sm" onClick={() => void lessons.refetch()}>
                重试
              </Button>
            }
          >
            {errorMessage(lessons.error)}
          </Alert>
        )}
        {remove.isError && <Alert role="alert">{errorMessage(remove.error)}</Alert>}
        {lessons.isSuccess && !selected.length && (
          <div className="space-y-2 text-center">
            <EmptyState icon={CalendarDays} title="当天没有已导入的课程" />
            {nextDayWithClass && (
              <Button size="sm" variant="secondary" onClick={() => setDay(nextDayWithClass.date)}>
                查看{nextDayWithClass.label}的课程
              </Button>
            )}
          </div>
        )}
        {selected.map((item) => (
          <Card key={item.id} variant="surface" className="flex items-start gap-3">
            <div
              className="rounded-control px-2 py-1 text-xs tabular-nums"
              style={calendarColorStyle(item.color ?? colorFor(item.title))}
            >
              {shanghaiClock.format(new Date(item.startAt))}–
              {shanghaiClock.format(new Date(item.endAt))}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="wrap-anywhere text-sm font-medium">{item.title}</h3>
                {day === today &&
                Date.parse(item.startAt) <= now &&
                Date.parse(item.endAt) > now ? (
                  <Badge size="2xs" tone="accent">
                    正在上课
                  </Badge>
                ) : item.id === nextClass?.id ? (
                  <Badge size="2xs" dot={false}>
                    下一堂
                  </Badge>
                ) : null}
              </div>
              <p className="wrap-anywhere text-xs text-ink-3">
                {[item.location, item.teacher].filter(Boolean).join(' · ')}
              </p>
              {shanghaiDay.format(new Date(item.endAt)) !==
                shanghaiDay.format(new Date(item.startAt)) && (
                <p className="text-xs text-ink-3">
                  {shanghaiDay.format(new Date(item.startAt))} 至{' '}
                  {shanghaiDay.format(new Date(item.endAt))}
                </p>
              )}
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`移除课程 ${item.title}`}
              onClick={() => {
                remove.reset();
                setDeleteLesson(item);
              }}
            >
              <Trash2 />
            </Button>
          </Card>
        ))}
      </section>
      {importOpen && (
        <ImportScheduleDialog
          close={() => setImportOpen(false)}
          onSave={(date, result) => {
            setDay(date);
            setImportOpen(false);
            setMessage(`已导入 ${result.imported} 堂课，跳过 ${result.skipped} 条已存在的课程。`);
            void client.invalidateQueries({ queryKey: ['sysu-timetable', 'list'] });
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleteLesson}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setDeleteLesson(null);
        }}
        title="移除这堂课？"
        description={deleteLesson?.title}
        confirmLabel="移除"
        destructive
        busy={remove.isPending}
        onConfirm={() => {
          if (deleteLesson) remove.mutate(deleteLesson.id);
        }}
      />
    </main>
  );
}
