import { Suspense, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpenText,
  Copy,
  Expand,
  Languages,
  Minimize,
  Plus,
  Upload,
} from 'lucide-react';
import type { Navigate } from '../../../app/module';
import { createClient, errorMessage } from '../../../core/protocol/contract';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
import { ConfirmDialog } from '../../../ui/dialog';
import { EmptyState } from '../../../ui/empty-state';
import { Input } from '../../../ui/input';
import { SegmentedControl } from '../../../ui/segmented-control';
import { Textarea } from '../../../ui/textarea';
import { cn } from '../../../ui/lib/cn';
import { showToast } from '../../../ui/toast';
import { PdfReader } from '../../preview/view';
import { readerContract, type Annotation, type BookState } from '../contract';

const readerClient = createClient(readerContract, window.dela?.bridge);
const booksKey = ['reader', 'list'];
const bookKey = (id: string) => ['reader', 'state', id];
const newAnnotation = (page: number): Annotation => ({
  id: crypto.randomUUID(),
  page,
  quote: '',
  translation: '',
  note: '',
});

function FocusReader({ state, back }: { state: BookState; back(): void }) {
  const { book, annotations } = state;
  const [focus, setFocus] = useState(false);
  const [panel, setPanel] = useState(true);
  const [page, setPage] = useState(book.page);
  const [jump, setJump] = useState({ page: book.page, sequence: 0 });
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [deleting, setDeleting] = useState<Annotation | null>(null);
  const [leave, setLeave] = useState(false);
  const [scope, setScope] = useState<'all' | 'page'>('all');
  const pageAnnotations = annotations.filter((item) => item.page === page);
  const visibleAnnotations = scope === 'all' ? annotations : pageAnnotations;
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: readerClient.saveAnnotation,
    onSuccess: (next) => {
      cache.setQueryData(bookKey(book.id), next);
      setDraft(null);
    },
  });
  const remove = useMutation({
    mutationFn: readerClient.removeAnnotation,
    onSuccess: (next, input) => {
      cache.setQueryData(bookKey(book.id), next);
      if (draft?.id === input.id) setDraft(null);
      setDeleting(null);
    },
  });
  const translate = useMutation({
    mutationFn: readerClient.translate,
    onSuccess: (result, original) =>
      setDraft((current) =>
        current && current.quote.trim() === original
          ? { ...current, translation: result }
          : current,
      ),
  });
  const error = save.error ?? remove.error ?? translate.error;
  const busy = save.isPending || remove.isPending || translate.isPending;
  const showPage = (number: number) =>
    setJump((previous) => ({
      page: number,
      sequence: previous.sequence + 1,
    }));
  const capture = (target: HTMLElement) => {
    if (busy || draft) return;
    const selection = target.ownerDocument.getSelection();
    if (
      !selection?.anchorNode ||
      !selection.focusNode ||
      !target.contains(selection.anchorNode) ||
      !target.contains(selection.focusNode)
    )
      return;
    const quote = selection.toString().trim();
    if (!quote) return;
    const anchor = selection.anchorNode.parentElement?.closest('[data-page-number]');
    const sourcePage = Number(anchor?.getAttribute('data-page-number')) || page;
    const selected = quote.slice(0, 12000);
    setPanel(true);
    setDraft({ ...newAnnotation(sourcePage), quote: selected });
  };
  const copyAnnotations = async () => {
    const markdown = [
      `# ${book.title.replace(/\s+/g, ' ')}`,
      ...annotations.map((item) =>
        [
          `## 第 ${item.page} 页`,
          item.quote &&
            item.quote
              .split('\n')
              .map((line) => `> ${line}`)
              .join('\n'),
          item.translation && `**译文**\n\n${item.translation}`,
          item.note && `**批注**\n\n${item.note}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      ),
    ].join('\n\n');
    try {
      await navigator.clipboard.writeText(markdown);
      showToast({ variant: 'success', title: '已复制批注为 Markdown' });
    } catch (cause) {
      showToast({ variant: 'error', title: '复制批注失败', description: errorMessage(cause) });
    }
  };

  return (
    <section
      aria-label="文献精读"
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface',
        focus && 'fixed inset-0 z-drawer',
      )}
      onKeyDown={(event) => {
        if (focus && event.key === 'Escape') {
          event.stopPropagation();
          setFocus(false);
        }
      }}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="返回书架"
          disabled={busy}
          onClick={() => {
            if (draft) setLeave(true);
            else back();
          }}
        >
          <ArrowLeft />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold" title={book.title}>
          {book.title}
        </h1>
        <span className="shrink-0 text-xs text-ink-3">第 {page} 页</span>
        <Button variant="ghost" size="sm" aria-pressed={panel} onClick={() => setPanel(!panel)}>
          批注
        </Button>
        <Button variant="secondary" size="sm" aria-pressed={focus} onClick={() => setFocus(!focus)}>
          {focus ? <Minimize /> : <Expand />}
          {focus ? '退出专注' : '专注阅读'}
        </Button>
      </header>
      <div className={cn('relative flex min-h-0 flex-1', panel && 'max-md:flex-col')}>
        <div
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          onPointerUp={(event) => capture(event.currentTarget)}
          onKeyUp={(event) => {
            if (event.shiftKey) capture(event.currentTarget);
          }}
        >
          <Suspense
            fallback={
              <p role="status" className="p-4 text-sm text-ink-3">
                正在载入 PDF
              </p>
            }
          >
            <PdfReader
              key={jump.sequence}
              url={`dela-resource://reader/${book.id}`}
              initialScroll={() => jump.page - 1}
              onPageChange={(page) => {
                setPage(page);
                void readerClient.page({ id: book.id, page }).catch((cause) =>
                  showToast({
                    variant: 'error',
                    title: '阅读位置保存失败',
                    description: errorMessage(cause),
                  }),
                );
              }}
            />
          </Suspense>
        </div>
        {panel && (
          <aside
            className="w-80 shrink-0 space-y-3 overflow-y-auto border-l border-line p-3 max-md:max-h-72 max-md:w-full max-md:border-t max-md:border-l-0"
            aria-label="批注与翻译"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">批注</h2>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !!draft}
                onClick={() => setDraft(newAnnotation(page))}
              >
                <Plus />
                新建
              </Button>
            </div>
            {annotations.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-1">
                <SegmentedControl
                  aria-label="筛选批注"
                  options={['all', 'page']}
                  labels={{
                    all: `全部 ${annotations.length}`,
                    page: `本页 ${pageAnnotations.length}`,
                  }}
                  value={scope}
                  onValueChange={setScope}
                />
                <Button size="sm" variant="ghost" onClick={() => void copyAnnotations()}>
                  <Copy />
                  复制整本批注
                </Button>
              </div>
            )}
            {error && <Alert role="alert">{errorMessage(error)}</Alert>}
            {draft ? (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!busy) save.mutate({ bookId: book.id, annotation: draft });
                }}
              >
                <p className="text-xs text-ink-3">第 {draft.page} 页</p>
                <label className="block space-y-1 text-sm">
                  <span>原文选段</span>
                  <Textarea
                    rows={3}
                    value={draft.quote}
                    disabled={busy}
                    maxLength={12000}
                    onChange={(event) =>
                      setDraft({ ...draft, quote: event.target.value, translation: '' })
                    }
                  />
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy || !draft.quote.trim()}
                  onClick={() => translate.mutate(draft.quote.trim())}
                >
                  <Languages />
                  {translate.isPending ? '正在翻译' : '翻译选段'}
                </Button>
                <p className="text-xs text-ink-3">翻译只发送当前选段给已配置的模型。</p>
                {draft.translation && (
                  <label className="block space-y-1 text-sm">
                    <span>译文</span>
                    <Textarea
                      rows={4}
                      value={draft.translation}
                      disabled={busy}
                      maxLength={32000}
                      onChange={(event) => setDraft({ ...draft, translation: event.target.value })}
                    />
                  </label>
                )}
                <label className="block space-y-1 text-sm">
                  <span>阅读笔记</span>
                  <Textarea
                    rows={4}
                    value={draft.note}
                    disabled={busy}
                    maxLength={16000}
                    onChange={(event) => setDraft({ ...draft, note: event.target.value })}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={
                      busy ||
                      ![draft.note, draft.quote, draft.translation].some((value) => value.trim())
                    }
                  >
                    保存批注
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setDraft(null)}
                  >
                    取消编辑
                  </Button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-ink-3">选中 PDF 文字，或在当前页新建批注。</p>
            )}
            {scope === 'page' && visibleAnnotations.length === 0 && (
              <p className="text-xs text-ink-3">本页还没有批注。</p>
            )}
            <ul className="space-y-2">
              {visibleAnnotations.map((item) => (
                <li key={item.id}>
                  <Card variant="surface" className="space-y-2">
                    <Button variant="ghost" size="sm" onClick={() => showPage(item.page)}>
                      第 {item.page} 页
                    </Button>
                    {item.quote && (
                      <blockquote className="border-l border-line pl-2 text-xs text-ink-3 wrap-anywhere">
                        {item.quote}
                      </blockquote>
                    )}
                    {item.translation && (
                      <p className="text-sm text-ink-2 whitespace-pre-wrap wrap-anywhere">
                        {item.translation}
                      </p>
                    )}
                    {item.note && (
                      <p className="text-sm whitespace-pre-wrap wrap-anywhere">{item.note}</p>
                    )}
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy || !!draft}
                        onClick={() => setDraft(item)}
                      >
                        修改
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => setDeleting(item)}
                      >
                        删除
                      </Button>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleting(null);
        }}
        title="删除批注？"
        description={`将移除第 ${deleting?.page ?? page} 页的这条批注。`}
        confirmLabel="删除"
        destructive
        busy={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate({ bookId: book.id, id: deleting.id });
        }}
      />
      <ConfirmDialog
        open={leave}
        onOpenChange={setLeave}
        title="返回书架？"
        description="当前编辑的批注尚未保存。"
        confirmLabel="放弃编辑并返回"
        onConfirm={back}
      />
    </section>
  );
}

export function ReaderView({
  target,
  navigate,
}: {
  target: { bookId?: string };
  navigate: Navigate;
}) {
  const [filter, setFilter] = useState('');
  const cache = useQueryClient();
  const books = useQuery({
    queryKey: booksKey,
    queryFn: () => readerClient.list(),
    enabled: !target.bookId,
  });
  const state = useQuery({
    queryKey: bookKey(target.bookId ?? ''),
    queryFn: () => readerClient.state(target.bookId!),
    enabled: !!target.bookId,
  });
  const importPdf = useMutation({
    mutationFn: () => readerClient.importPdf(),
    onSuccess: async (book) => {
      if (!book) return;
      await cache.invalidateQueries({ queryKey: booksKey });
      navigate({ page: 'reader', bookId: book.id });
    },
  });
  const back = () => {
    void cache.invalidateQueries({ queryKey: ['reader'] });
    navigate({ page: 'reader' });
  };
  if (target.bookId && state.data)
    return <FocusReader key={target.bookId} state={state.data} back={back} />;
  const keyword = filter.trim().toLocaleLowerCase();
  const items = (books.data ?? []).filter((book) =>
    book.title.toLocaleLowerCase().includes(keyword),
  );
  const error = importPdf.error ?? (target.bookId ? state.error : books.error);
  return (
    <main className="mx-auto h-full w-full max-w-5xl space-y-5 overflow-y-auto p-6 max-md:p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">文献阅读</h1>
          <p className="text-sm text-ink-3">阅读本机 PDF，保存阅读位置、选段译文和批注。</p>
        </div>
        {target.bookId ? (
          <Button variant="secondary" onClick={back}>
            返回书架
          </Button>
        ) : (
          <Button disabled={importPdf.isPending} onClick={() => importPdf.mutate()}>
            <Upload />
            导入 PDF
          </Button>
        )}
      </header>
      {error && <Alert role="alert">{errorMessage(error)}</Alert>}
      {target.bookId && state.isPending && (
        <p role="status" className="text-sm text-ink-3">
          正在打开文献
        </p>
      )}
      {!target.bookId && (
        <>
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            aria-label="搜索文献"
            placeholder="搜索文献标题"
          />
          {books.isPending && (
            <p role="status" className="text-sm text-ink-3">
              正在加载书架
            </p>
          )}
          {books.isSuccess && !items.length && (
            <EmptyState
              icon={BookOpenText}
              title={keyword ? '没有匹配的文献' : '书架中还没有文献'}
            />
          )}
          <section className="grid gap-3 lg:grid-cols-2" aria-label="书架">
            {items.map((book) => (
              <Card key={book.id} variant="surface" className="flex items-start gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="text-sm font-medium wrap-anywhere">{book.title}</h2>
                  <p className="text-xs text-ink-3">读到第 {book.page} 页</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void cache.invalidateQueries({ queryKey: bookKey(book.id) });
                    navigate({ page: 'reader', bookId: book.id });
                  }}
                >
                  继续阅读
                </Button>
              </Card>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
