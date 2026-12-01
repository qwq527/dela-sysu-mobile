import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { errorMessage } from '../../../core/protocol/contract';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
import { Checkbox } from '../../../ui/checkbox';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog';
import { EmptyState } from '../../../ui/empty-state';
import { Input } from '../../../ui/input';
import { Textarea } from '../../../ui/textarea';
import type { AccountState, PendingRecord, RecordChange, RecordKind } from '../contract';
import { account, textValue, useAccountAction } from './client';

const kinds = ['note', 'todo', 'event', 'course'] as const satisfies readonly RecordKind[];
const labels = { note: '便签', todo: '待办', event: '日程', course: '课程' };
type Kind = (typeof kinds)[number];
type Row = { change: RecordChange; pending?: PendingRecord };

function RecordForm({ initial, close }: { initial: RecordChange; close(): void }) {
  const [draft, setDraft] = useState(initial);
  const action = useAccountAction();
  const change = (fields: RecordChange['data']) =>
    setDraft((value) => ({ ...value, data: { ...value.data, ...fields } }));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !action.isPending) close();
      }}
    >
      <DialogContent size="lg" scroll>
        <DialogHeader>
          <DialogTitle>编辑账号记录</DialogTitle>
          <DialogClose disabled={action.isPending} />
        </DialogHeader>
        <DialogDescription>保存后同步到同一账号登录的其他设备。</DialogDescription>
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (action.isPending) return;
            action.mutate(() => account.saveRecord(draft), { onSuccess: close });
          }}
        >
          <label className="block space-y-1 text-sm">
            <span>标题</span>
            <Input
              value={textValue(draft.data.title)}
              maxLength={200}
              required
              onChange={(event) => change({ title: event.target.value })}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>内容</span>
            <Textarea
              value={textValue(draft.data.content)}
              rows={6}
              maxLength={30000}
              onChange={(event) => change({ content: event.target.value })}
            />
          </label>
          {draft.kind === 'event' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {(['start', 'end'] as const).map((field) => (
                <label key={field} className="block space-y-1 text-sm">
                  <span>{field === 'start' ? '开始时间' : '结束时间'}</span>
                  <Input
                    placeholder="2026-11-24T14:00+08:00"
                    value={textValue(draft.data[field])}
                    onChange={(event) => change({ [field]: event.target.value })}
                  />
                </label>
              ))}
              <label className="block space-y-1 text-sm sm:col-span-2">
                <span>地点</span>
                <Input
                  value={textValue(draft.data.location)}
                  onChange={(event) => change({ location: event.target.value })}
                />
              </label>
            </div>
          )}
          {draft.kind === 'todo' && (
            <>
              <label className="block space-y-1 text-sm">
                <span>截止时间</span>
                <Input
                  placeholder="2026-11-24T14:00+08:00"
                  value={textValue(draft.data.dueAt)}
                  onChange={(event) => change({ dueAt: event.target.value })}
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={draft.data.completed === true}
                  onCheckedChange={(value) => change({ completed: value === true })}
                />
                已完成
              </label>
            </>
          )}
          {action.error && <Alert role="alert">{errorMessage(action.error)}</Alert>}
          <DialogFooter>
            <Button variant="ghost" type="button" disabled={action.isPending} onClick={close}>
              取消
            </Button>
            <Button
              type="submit"
              disabled={action.isPending || !textValue(draft.data.title).trim()}
            >
              保存记录
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AccountRecords({ state }: { state: AccountState }) {
  const [kind, setKind] = useState<Kind>('note');
  const [filter, setFilter] = useState('');
  const [editor, setEditor] = useState<RecordChange | null>(null);
  const [deleting, setDeleting] = useState<RecordChange | null>(null);
  const [comparison, setComparison] = useState<PendingRecord | null>(null);
  const action = useAccountAction();
  const rows = new Map<string, Row>();
  for (const item of state.snapshot.records) {
    if (item.kind !== kind || item.deleted) continue;
    rows.set(item.id, {
      change: {
        id: item.id,
        kind,
        data: item.data,
        deleted: false,
        baseRevision: item.revision,
      },
    });
  }
  for (const pending of state.pending) {
    if (pending.change.kind === kind)
      rows.set(pending.change.id, { change: pending.change, pending });
  }
  const matches = [...rows.values()].filter(({ change }) =>
    [change.data.title, change.data.content].some((text) =>
      textValue(text).toLowerCase().includes(filter.trim().toLowerCase()),
    ),
  );
  return (
    <section className="space-y-3" aria-label="同步记录">
      <div className="flex flex-wrap items-center gap-2">
        {kinds.map((key) => (
          <Button
            key={key}
            variant={key === kind ? 'secondary' : 'ghost'}
            aria-pressed={key === kind}
            onClick={() => setKind(key)}
          >
            {labels[key]}
          </Button>
        ))}
        <Button
          onClick={() =>
            setEditor({ id: crypto.randomUUID(), kind, data: {}, deleted: false, baseRevision: 0 })
          }
        >
          <Plus />
          新建{labels[kind]}
        </Button>
      </div>
      <Input
        aria-label="搜索账号记录"
        placeholder="搜索标题和内容"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      {action.error && <Alert role="alert">{errorMessage(action.error)}</Alert>}
      {matches.length === 0 && <EmptyState icon={Search} title="暂无匹配记录" />}
      <div className="grid gap-3 lg:grid-cols-2">
        {matches.map(({ change, pending }) => (
          <Card key={change.id} variant="surface" className="min-w-0 space-y-2">
            <h3 className="text-sm font-semibold wrap-anywhere">
              {textValue(change.data.title) || '未命名'}
            </h3>
            <p className="whitespace-pre-wrap text-xs text-ink-3 wrap-anywhere">
              {[change.data.start, change.data.dueAt, change.data.location]
                .map(textValue)
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="line-clamp-4 whitespace-pre-wrap text-sm wrap-anywhere">
              {textValue(change.data.content)}
            </p>
            {pending && (
              <Alert tone="neutral" role="status">
                {pending.conflict !== undefined
                  ? '两端版本不同'
                  : pending.error || (change.deleted ? '待同步删除' : '待同步')}
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              {pending?.conflict !== undefined ? (
                <Button variant="secondary" size="sm" onClick={() => setComparison(pending)}>
                  比较并解决
                </Button>
              ) : (
                <>
                  {change.kind === 'todo' && !change.deleted && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={action.isPending}
                      onClick={() =>
                        action.mutate(() =>
                          account.saveRecord({
                            ...change,
                            data: { ...change.data, completed: change.data.completed !== true },
                          }),
                        )
                      }
                    >
                      {change.data.completed === true ? '标记为未完成' : '标记为已完成'}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditor({ ...change, deleted: false })}
                  >
                    {change.deleted ? '恢复编辑' : '编辑'}
                  </Button>
                  {!change.deleted && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={action.isPending}
                      onClick={() => setDeleting(change)}
                    >
                      删除
                    </Button>
                  )}
                </>
              )}
            </div>
          </Card>
        ))}
      </div>
      {editor && <RecordForm initial={editor} close={() => setEditor(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="删除账号记录？"
        description="删除会同步到其他设备。"
        destructive
        confirmLabel="删除"
        busy={action.isPending}
        onConfirm={() => {
          if (deleting)
            action.mutate(() => account.saveRecord({ ...deleting, deleted: true }), {
              onSuccess: () => setDeleting(null),
            });
        }}
      />
      {comparison && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !action.isPending) setComparison(null);
          }}
        >
          <DialogContent size="xl" scroll>
            <DialogHeader>
              <DialogTitle>处理记录冲突</DialogTitle>
              <DialogClose />
            </DialogHeader>
            <DialogDescription>请选择用于下次同步的版本。</DialogDescription>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                { name: '本机修改', item: comparison.change },
                { name: '服务器版本', item: comparison.conflict },
              ].map(({ name, item }) => (
                <Card key={name} variant="surface" className="min-w-0">
                  <h3 className="text-sm font-semibold">{name}</h3>
                  <pre className="mt-2 whitespace-pre-wrap text-xs wrap-anywhere">
                    {item?.deleted || !item ? '已删除' : JSON.stringify(item.data, null, 2)}
                  </pre>
                </Card>
              ))}
            </div>
            {action.error && <Alert role="alert">{errorMessage(action.error)}</Alert>}
            <DialogFooter>
              {[false, true].map((keepMine) => (
                <Button
                  key={String(keepMine)}
                  variant={keepMine ? 'default' : 'secondary'}
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate(
                      () =>
                        account.resolveRecord({
                          kind: comparison.change.kind,
                          id: comparison.change.id,
                          keepMine,
                        }),
                      { onSuccess: () => setComparison(null) },
                    )
                  }
                >
                  {keepMine ? '保留本机修改' : '采用服务器版本'}
                </Button>
              ))}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
