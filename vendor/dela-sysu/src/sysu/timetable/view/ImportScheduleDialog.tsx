import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { errorMessage } from '../../../core/protocol/contract';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog';
import { Input } from '../../../ui/input';
import { Textarea } from '../../../ui/textarea';
import { importFileLimit, type SchedulePreview } from '../contract';
import {
  addScheduleDays,
  dayFrom,
  scheduleClient,
  shanghaiClock,
  shanghaiDay,
} from './schedule-client';

type Source =
  | { kind: 'word'; bytes: Uint8Array<ArrayBuffer>; name: string }
  | { kind: 'text' | 'ics' | 'json'; text: string; name: string };

export function ImportScheduleDialog({
  close,
  onSave,
}: {
  close(): void;
  onSave(firstDate: string, result: { imported: number; skipped: number }): void;
}) {
  const [source, setSource] = useState<Source>({ kind: 'text', text: '', name: '' });
  const [start, setStart] = useState('');
  const [end, setEnd] = useState(addScheduleDays(shanghaiDay.format(new Date()), 120));
  const [preview, setPreview] = useState<SchedulePreview | null>(null);
  const [error, setError] = useState('');
  const load = useMutation({
    mutationFn: async (file: File): Promise<Source> => {
      if (!file.size || file.size > importFileLimit)
        throw new Error('请选择 2 MB 以内的非空课表文件。');
      const extension = file.name.split('.').at(-1)?.toLowerCase();
      if (extension === 'ics' || extension === 'json')
        return { kind: extension, text: await file.text(), name: file.name };
      if (extension === 'txt' || extension === 'tsv')
        return { kind: 'text', text: await file.text(), name: file.name };
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (extension === 'pdf') {
        const { extractSchedulePdf } = await import('./extract-pdf');
        return { kind: 'text', text: await extractSchedulePdf(bytes), name: file.name };
      }
      return { kind: 'word', bytes, name: file.name };
    },
    onSuccess: setSource,
    onError: (cause) => setError(errorMessage(cause)),
  });
  const recognize = useMutation({
    mutationFn: async () => {
      if (source.kind === 'word')
        return scheduleClient.word({ bytes: source.bytes, semesterStart: start || undefined });
      if (source.kind === 'text')
        return scheduleClient.text({ text: source.text, semesterStart: start || undefined });
      if (source.kind === 'ics' && (!start || !end || end < start))
        throw new Error('请填写有效的 ICS 起止日期。');
      return scheduleClient.calendar({
        format: source.kind,
        text: source.text,
        range:
          source.kind === 'ics'
            ? {
                rangeStart: new Date(dayFrom(start)).toISOString(),
                rangeEnd: new Date(dayFrom(addScheduleDays(end, 1))).toISOString(),
              }
            : undefined,
      });
    },
    onSuccess: setPreview,
    onError: (cause) => setError(errorMessage(cause)),
  });
  const save = useMutation({
    mutationFn: (selection: SchedulePreview) => scheduleClient.save([...selection.events]),
    onSuccess: (result, selection) =>
      onSave(shanghaiDay.format(new Date(selection.events[0]!.startAt)), result),
    onError: (cause) => setError(errorMessage(cause)),
  });
  const busy = load.isPending || recognize.isPending || save.isPending;
  const startLabel = source.kind === 'ics' ? '导入起始日期' : '第一周的周一';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent size="xl" scroll aria-busy={busy}>
        <DialogHeader>
          <DialogTitle>导入课表</DialogTitle>
          <DialogClose disabled={busy} />
        </DialogHeader>
        <DialogDescription>
          支持中大教务导出的 Word 课表、可复制文字的 PDF，以及
          DOCX、ICS、JSON。请核对日期、钟点和地点后导入。
        </DialogDescription>
        <div className="mt-4 space-y-4">
          <label className="block space-y-1 text-sm">
            <span>课表文件</span>
            <Input
              type="file"
              accept=".doc,.docx,.pdf,.ics,.json,.txt,.tsv"
              disabled={busy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!file) return;
                setPreview(null);
                setError('');
                setSource({ kind: 'text', text: '', name: '' });
                load.mutate(file);
              }}
            />
          </label>
          {source.name && <p className="text-xs text-ink-3 wrap-anywhere">{source.name}</p>}
          {(source.kind === 'word' || source.kind === 'text' || source.kind === 'ics') && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span>{startLabel}</span>
                <Input
                  type="date"
                  value={start}
                  disabled={busy}
                  onChange={(event) => {
                    setStart(event.target.value);
                    setPreview(null);
                  }}
                />
              </label>
              {source.kind === 'ics' && (
                <label className="space-y-1 text-sm">
                  <span>导入结束日期</span>
                  <Input
                    type="date"
                    value={end}
                    disabled={busy}
                    onChange={(event) => {
                      setEnd(event.target.value);
                      setPreview(null);
                    }}
                  />
                </label>
              )}
            </div>
          )}
          {source.kind === 'text' && (
            <label className="block space-y-1 text-sm">
              <span>课表文字</span>
              <Textarea
                rows={5}
                maxLength={200000}
                value={source.text}
                disabled={busy}
                placeholder="例如：2026-09-07 08:00–09:40 课程名称 @ 教室"
                onChange={(event) => {
                  setSource({ ...source, text: event.target.value });
                  setPreview(null);
                }}
              />
            </label>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={busy || (source.kind !== 'word' && !source.text.trim())}
            onClick={() => {
              setError('');
              setPreview(null);
              recognize.mutate();
            }}
          >
            {load.isPending ? '正在读取文件' : recognize.isPending ? '正在识别课程' : '识别课程'}
          </Button>
          {error && <Alert role="alert">{error}</Alert>}
          {preview && (
            <section className="space-y-2" aria-label="导入预览" aria-live="polite">
              <h3 className="text-sm font-semibold">
                {preview.events.length} 堂课待导入
                {preview.duplicateCount ? `，合并 ${preview.duplicateCount} 条重复项` : ''}
              </h3>
              {preview.warnings?.map((warning) => (
                <Alert key={warning} tone="neutral">
                  {warning}
                </Alert>
              ))}
              {!!preview.issues.length && (
                <details className="rounded-card bg-inset p-3 text-xs text-ink-2">
                  <summary>{preview.issues.length} 行待核对，将跳过这些行</summary>
                  <ul className="mt-2 max-h-44 space-y-2 overflow-y-auto">
                    {preview.issues.map((issue) => (
                      <li key={issue.line} className="wrap-anywhere">
                        第 {issue.line} 行 · {issue.message}
                        <br />
                        {issue.text}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-card bg-inset px-3 text-sm">
                {preview.events.map((item, index) => (
                  <li key={index} className="space-y-1 py-2">
                    <div className="wrap-anywhere font-medium">{item.title}</div>
                    <div className="wrap-anywhere text-xs text-ink-3">
                      {shanghaiDay.format(new Date(item.startAt))} ·{' '}
                      {shanghaiClock.format(new Date(item.startAt))}
                      {'–'}
                      {shanghaiClock.format(new Date(item.endAt))}
                      {item.location && ` · ${item.location}`}
                      {item.teacher && ` · ${item.teacher}`}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={close}>
            取消
          </Button>
          <Button
            disabled={busy || !preview?.events.length}
            onClick={() => {
              if (!preview) return;
              setError('');
              save.mutate(preview);
            }}
          >
            {save.isPending ? '正在导入' : '确认导入预览中的课程'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
