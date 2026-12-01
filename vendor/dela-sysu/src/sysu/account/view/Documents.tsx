import { Suspense, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, Expand, Upload } from 'lucide-react';
import { errorMessage } from '../../../core/protocol/contract';
import { PdfReader } from '../../../modules/preview/view';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
import { ConfirmDialog } from '../../../ui/dialog';
import { EmptyState } from '../../../ui/empty-state';
import { Input } from '../../../ui/input';
import { Textarea } from '../../../ui/textarea';
import { cn } from '../../../ui/lib/cn';
import type { AccountFile, AccountState, CloudJob, JobInput, RecordChange } from '../contract';
import { account, activeJob, textValue, useAccountAction } from './client';
import { AccountJob, useCloudJob } from './Job';

type Selection = { fileId: string; page: number };

function DocumentReader({
  file,
  state,
  initialPage,
  close,
  open,
}: {
  file: AccountFile;
  state: AccountState;
  initialPage?: number;
  close(): void;
  open(selection: Selection): void;
}) {
  const position = state.snapshot.records.find(
    (item) => item.kind === 'position' && item.id === file.id,
  );
  const [page, setPage] = useState(initialPage ?? Number(position?.data.page ?? 1));
  const [preview, setPreview] = useState<{ url: string; page: number }>();
  const [focus, setFocus] = useState(false);
  const [draft, setDraft] = useState<RecordChange>();
  const [question, setQuestion] = useState('');
  const [seed, setSeed] = useState<CloudJob>();
  const [session] = useState(() => crypto.randomUUID());
  const device = state.identity?.deviceId;
  const current = useCloudJob(device, seed);
  const action = useAccountAction();
  const txt = useQuery({
    queryKey: ['sysu-account', 'file-text', device, file.id, page],
    queryFn: () => account.fileText({ id: file.id, page }),
    placeholderData: keepPreviousData,
  });
  const pdf = useMutation({
    mutationFn: () => account.openPdf(file.id),
    onSuccess: (url) => setPreview({ url, page }),
  });
  const ask = useMutation({ mutationFn: account.startJob, onSuccess: setSeed });
  const annotationRows = new Map<string, RecordChange>();
  for (const record of state.snapshot.records) {
    if (record.kind === 'annotation' && record.data.fileId === file.id && !record.deleted) {
      annotationRows.set(record.id, {
        id: record.id,
        kind: record.kind,
        data: record.data,
        deleted: false,
        baseRevision: record.revision,
      });
    }
  }
  for (const { change } of state.pending) {
    if (change.kind !== 'annotation' || change.data.fileId !== file.id) continue;
    if (change.deleted) annotationRows.delete(change.id);
    else annotationRows.set(change.id, change);
  }
  const annotations = [...annotationRows.values()].filter((item) => item.data.page === page);
  const pending = activeJob(current.data ?? seed);
  const error = txt.error ?? action.error ?? pdf.error ?? ask.error ?? current.error;
  const newDraft = (quote = ''): RecordChange => ({
    kind: 'annotation',
    id: crypto.randomUUID(),
    baseRevision: 0,
    deleted: false,
    data: { fileId: file.id, page, quote, note: '', translation: '' },
  });
  const runJob = (mode: JobInput['mode'], text: string) =>
    ask.mutate({ session, mode, text, files: mode === 'translate' ? [] : [file.id] });
  const navigatePage = (number: number) => {
    setPage(number);
    setDraft(undefined);
    setPreview((value) => (value ? { ...value, page: number } : undefined));
  };
  return (
    <section
      className={cn('space-y-3', focus && 'fixed inset-0 z-drawer overflow-y-auto bg-surface p-4')}
      aria-label="账号文献阅读"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={close}>
          <ArrowLeft />
          返回资料库
        </Button>
        <h2 className="min-w-0 flex-1 break-words text-sm font-semibold">{file.name}</h2>
        <Button variant="ghost" aria-pressed={focus} onClick={() => setFocus(!focus)}>
          <Expand />
          {focus ? '退出专注' : '专注阅读'}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="icon-sm"
          variant="secondary"
          aria-label="上一页"
          disabled={page <= 1}
          onClick={() => navigatePage(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <span className="text-xs text-ink-3">
          第 {page} {file.mime === 'application/pdf' ? '页' : '段'} / {txt.data?.pages || '—'}
        </span>
        <Button
          size="icon-sm"
          variant="secondary"
          aria-label="下一页"
          disabled={page >= (txt.data?.pages ?? 1)}
          onClick={() => navigatePage(page + 1)}
        >
          <ChevronRight />
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={action.isPending || !txt.data?.pages}
          onClick={() =>
            action.mutate(() =>
              account.saveRecord({
                kind: 'position',
                id: file.id,
                baseRevision: position?.revision ?? 0,
                deleted: false,
                data: { fileId: file.id, page },
              }),
            )
          }
        >
          保存阅读位置
        </Button>
        {file.mime === 'application/pdf' && (
          <Button
            variant="ghost"
            size="sm"
            disabled={pdf.isPending}
            onClick={() => (preview ? setPreview(undefined) : pdf.mutate())}
          >
            {preview ? '切换文字' : '查看 PDF'}
          </Button>
        )}
      </div>
      {error && <Alert role="alert">{errorMessage(error)}</Alert>}
      {preview ? (
        <div className="flex h-96 overflow-hidden rounded-card border border-line">
          <Suspense fallback={<p role="status">正在载入 PDF</p>}>
            <PdfReader
              key={preview.page}
              url={preview.url}
              initialScroll={() => preview.page - 1}
              onPageChange={setPage}
            />
          </Suspense>
        </div>
      ) : (
        <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-card bg-inset p-3 text-sm wrap-anywhere">
          {txt.data?.text || file.warning || '此页没有可提取的文字'}
        </pre>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card variant="surface" className="space-y-3">
          <h3 className="text-sm font-semibold">批注与翻译</h3>
          {!draft && (
            <Button variant="secondary" size="sm" onClick={() => setDraft(newDraft())}>
              新建批注
            </Button>
          )}
          {draft && (
            <div className="space-y-2">
              <Textarea
                aria-label="摘录原文"
                placeholder="粘贴要翻译或批注的文字"
                value={textValue(draft.data.quote)}
                maxLength={30000}
                rows={3}
                onChange={(event) =>
                  setDraft({ ...draft, data: { ...draft.data, quote: event.target.value } })
                }
              />
              <Textarea
                aria-label="批注"
                placeholder="阅读笔记"
                value={textValue(draft.data.note)}
                maxLength={30000}
                rows={3}
                onChange={(event) =>
                  setDraft({ ...draft, data: { ...draft.data, note: event.target.value } })
                }
              />
              <Textarea
                aria-label="译文"
                placeholder="保存的译文"
                value={textValue(draft.data.translation)}
                maxLength={30000}
                rows={2}
                onChange={(event) =>
                  setDraft({ ...draft, data: { ...draft.data, translation: event.target.value } })
                }
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pending || ask.isPending || !textValue(draft.data.quote).trim()}
                  onClick={() => runJob('translate', textValue(draft.data.quote))}
                >
                  翻译选段
                </Button>
                <Button
                  size="sm"
                  disabled={
                    action.isPending ||
                    !txt.data?.pages ||
                    ![draft.data.quote, draft.data.note, draft.data.translation].some((item) =>
                      textValue(item).trim(),
                    )
                  }
                  onClick={() =>
                    action.mutate(() => account.saveRecord(draft), {
                      onSuccess: () => setDraft(undefined),
                    })
                  }
                >
                  保存批注
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDraft(undefined)}>
                  取消编辑
                </Button>
              </div>
            </div>
          )}
          {annotations.map((item) => (
            <div key={item.id} className="space-y-1 border-t border-line pt-2">
              {[item.data.quote, item.data.translation, item.data.note]
                .map(textValue)
                .filter(Boolean)
                .map((text, index) => (
                  <p key={index} className="whitespace-pre-wrap text-sm wrap-anywhere">
                    {text}
                  </p>
                ))}
              <Button variant="ghost" size="sm" onClick={() => setDraft(item)}>
                编辑
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={action.isPending}
                onClick={() => action.mutate(() => account.saveRecord({ ...item, deleted: true }))}
              >
                删除
              </Button>
            </div>
          ))}
          {state.pending
            .filter((item) => item.change.data.fileId === file.id)
            .map((item) => (
              <Alert key={item.change.id} tone="neutral">
                {item.conflict !== undefined ? (
                  <>
                    <p className="mb-1">此文献记录在两端有不同版本。</p>
                    <details className="mb-1">
                      <summary>查看两个版本</summary>
                      <pre className="whitespace-pre-wrap wrap-anywhere">
                        {JSON.stringify(item.change.data, null, 2)}
                      </pre>
                      <pre className="whitespace-pre-wrap wrap-anywhere">
                        {JSON.stringify(item.conflict?.data ?? null, null, 2)}
                      </pre>
                    </details>
                    <div className="flex flex-wrap gap-1">
                      {[false, true].map((keepMine) => (
                        <Button
                          key={String(keepMine)}
                          size="sm"
                          variant="secondary"
                          disabled={action.isPending}
                          onClick={() =>
                            action.mutate(() =>
                              account.resolveRecord({
                                kind: item.change.kind,
                                id: item.change.id,
                                keepMine,
                              }),
                            )
                          }
                        >
                          {keepMine ? '保留本机' : '采用服务器版本'}
                        </Button>
                      ))}
                    </div>
                  </>
                ) : (
                  item.error || '待同步文献记录'
                )}
              </Alert>
            ))}
        </Card>
        <Card variant="surface" className="space-y-3">
          <h3 className="text-sm font-semibold">针对本文提问</h3>
          <Textarea
            value={question}
            aria-label="文献问题"
            maxLength={30000}
            rows={3}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <Button
            size="sm"
            disabled={!question.trim() || pending || ask.isPending}
            onClick={() => runJob('document', question)}
          >
            提问
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending || ask.isPending}
            onClick={() => runJob('summary', '概括本文的主要内容，给出文献中的依据。')}
          >
            总结
          </Button>
          {current.data && <AccountJob device={device} job={current.data} onCitation={open} />}
          {current.data?.status === 'completed' && draft && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setDraft({
                  ...draft,
                  data: { ...draft.data, translation: current.data!.text.slice(0, 30000) },
                })
              }
            >
              将结果填入译文
            </Button>
          )}
        </Card>
      </div>
    </section>
  );
}

export function AccountDocuments({
  state,
  citation,
}: {
  state: AccountState;
  citation?: Selection;
}) {
  const [opened, setOpened] = useState<Selection | null>(null);
  const [dismissed, setDismissed] = useState<Selection>();
  const [filter, setFilter] = useState('');
  const [deleting, setDeleting] = useState<AccountFile>();
  const selection = opened ?? (citation !== dismissed ? citation : undefined);
  const active = state.snapshot.files.find((file) => file.id === selection?.fileId);
  const listed = state.snapshot.files.filter((file) =>
    file.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const action = useAccountAction();
  const files = useMutation({ mutationFn: () => account.importFiles() });
  const search = useMutation({ mutationFn: account.searchFiles });
  const exportFile = useMutation({
    mutationFn: (input: { id: string; annotations?: boolean }) =>
      input.annotations ? account.exportAnnotations(input.id) : account.exportFile(input.id),
  });
  const error = action.error ?? files.error ?? search.error ?? exportFile.error;
  if (active && selection)
    return (
      <DocumentReader
        key={active.id + ':' + selection.page}
        file={active}
        initialPage={selection.page || undefined}
        state={state}
        open={setOpened}
        close={() => {
          setOpened(null);
          setDismissed(citation);
        }}
      />
    );
  return (
    <section className="space-y-3" aria-label="账号资料库">
      <div className="flex flex-wrap gap-2">
        <Input
          aria-label="搜索账号资料"
          placeholder="筛选文件名，或检索正文"
          className="min-w-48 flex-1"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <Button
          variant="secondary"
          disabled={search.isPending || !filter.trim()}
          onClick={() => search.mutate({ q: filter })}
        >
          检索正文
        </Button>
        <Button disabled={files.isPending} onClick={() => files.mutate()}>
          <Upload />
          {files.isPending ? '正在上传' : '导入资料'}
        </Button>
      </div>
      {error && <Alert role="alert">{errorMessage(error)}</Alert>}
      {search.data && (
        <div className="space-y-2">
          {search.data.length === 0 && <p className="text-sm text-ink-3">没有匹配的正文片段</p>}
          {search.data.map((hit, index) => (
            <Card variant="surface" key={index} className="space-y-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setOpened({ fileId: hit.id, page: hit.page })}
              >
                {hit.name} · {hit.page}
              </Button>
              <p className="line-clamp-3 text-xs text-ink-3 wrap-anywhere">{hit.text}</p>
            </Card>
          ))}
        </div>
      )}
      {listed.length === 0 && <EmptyState icon={BookOpen} title="暂无匹配资料" />}
      <div className="grid gap-3 lg:grid-cols-2">
        {listed.map((file) => (
          <Card key={file.id} variant="surface" className="space-y-2">
            <h3 className="text-sm font-semibold wrap-anywhere">{file.name}</h3>
            {file.warning && <p className="text-xs text-ink-3 wrap-anywhere">{file.warning}</p>}
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setOpened({ fileId: file.id, page: 0 })}
              >
                阅读
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={exportFile.isPending}
                onClick={() => exportFile.mutate({ id: file.id })}
              >
                保存原件
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={exportFile.isPending}
                onClick={() => exportFile.mutate({ id: file.id, annotations: true })}
              >
                导出批注
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDeleting(file)}>
                删除
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(value) => {
          if (!value) setDeleting(undefined);
        }}
        title="删除账号资料？"
        description="资料、阅读进度和关联批注会从账号空间移除。"
        destructive
        confirmLabel="删除"
        busy={action.isPending}
        onConfirm={() => {
          if (deleting)
            action.mutate(() => account.deleteFile(deleting.id), {
              onSuccess: () => setDeleting(undefined),
            });
        }}
      />
    </section>
  );
}
