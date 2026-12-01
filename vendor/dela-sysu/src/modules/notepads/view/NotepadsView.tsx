import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FilePlus, Pin, Plus, StickyNote } from 'lucide-react';
import { createClient, errorMessage } from '../../../core/protocol/contract';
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
import { calendarColorLabels, calendarColorStyle } from '../../../ui/lib/calendar-colors';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { Textarea } from '../../../ui/textarea';
import { showToast } from '../../../ui/toast';
import { useWorkspaceStore } from '../../workspace/view';
import { notepadColors, notepadContract, type Notepad, type NotepadInput } from '../contract';

const notepads = createClient(notepadContract, window.dela?.bridge);
const key = ['notepads', 'list'];
const emptyNote = (projectId?: string): NotepadInput => ({
  id: crypto.randomUUID(),
  title: '',
  text: '',
  color: 'paper',
  pinned: false,
  courseProjectId: projectId ?? null,
});

function NotepadEditor({
  note,
  close,
  changed,
}: {
  note: NotepadInput;
  close(): void;
  changed(): Promise<void>;
}) {
  const [draft, setDraft] = useState(note);
  const entries = useWorkspaceStore((state) => state.workspace.entries);
  const projects = entries.filter((entry) => entry.kind === 'project' && !entry.remoteId);
  const save = useMutation({ mutationFn: notepads.save, onSuccess: changed });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent size="lg" scroll>
        <DialogHeader>
          <DialogTitle>{note.title || '便签'}</DialogTitle>
          <DialogClose disabled={save.isPending} />
        </DialogHeader>
        <DialogDescription>简短记录，可随时复制成项目中的 Markdown 文件。</DialogDescription>
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!save.isPending) save.mutate(draft);
          }}
        >
          <label className="block space-y-1 text-sm">
            <span>标题</span>
            <Input
              value={draft.title}
              maxLength={120}
              disabled={save.isPending}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>内容</span>
            <Textarea
              value={draft.text}
              rows={8}
              maxLength={200000}
              disabled={save.isPending}
              onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 text-sm">
              <label htmlFor="notepad-color">颜色</label>
              <Select
                value={draft.color}
                disabled={save.isPending}
                onValueChange={(color: NotepadInput['color']) => setDraft({ ...draft, color })}
              >
                <SelectTrigger className="w-full" id="notepad-color">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {notepadColors.map((color) => (
                    <SelectItem key={color} value={color}>
                      {color === 'paper' ? '默认' : calendarColorLabels[color]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 text-sm">
              <label htmlFor="notepad-project">关联课程项目</label>
              <Select
                value={draft.courseProjectId ?? 'none'}
                disabled={save.isPending}
                onValueChange={(value) =>
                  setDraft({ ...draft, courseProjectId: value === 'none' ? null : value })
                }
              >
                <SelectTrigger className="w-full" id="notepad-project">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">无关联</SelectItem>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={draft.pinned}
              disabled={save.isPending}
              onCheckedChange={(pinned) => setDraft({ ...draft, pinned: pinned === true })}
            />
            置顶
          </label>
          {save.isError && <Alert role="alert">{errorMessage(save.error)}</Alert>}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={close} disabled={save.isPending}>
              取消
            </Button>
            <Button
              type="submit"
              disabled={save.isPending || (!draft.title.trim() && !draft.text.trim())}
            >
              保存便签
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Notes({ projectId }: { projectId?: string }) {
  const [courseOnly, setCourseOnly] = useState(!!projectId);
  const [draft, setDraft] = useState<NotepadInput | null>(() =>
    projectId ? emptyNote(projectId) : null,
  );
  const [removing, setRemoving] = useState<Notepad | null>(null);
  const [filter, setFilter] = useState('');
  const cache = useQueryClient();
  const entries = useWorkspaceStore((state) => state.workspace.entries);
  const data = useQuery({ queryKey: key, queryFn: () => notepads.list() });
  const refresh = () => cache.invalidateQueries({ queryKey: key });
  const remove = useMutation({
    mutationFn: notepads.remove,
    onSuccess: () => {
      setRemoving(null);
      return refresh();
    },
  });
  const exportMarkdown = useMutation({
    mutationFn: notepads.copyToMarkdown,
    onSuccess: async (file) => {
      await useWorkspaceStore.getState().refresh();
      showToast({ variant: 'success', title: '已复制为 Markdown', description: file.name });
    },
  });
  const error = data.error ?? remove.error ?? exportMarkdown.error;
  const needle = filter.trim().toLocaleLowerCase();
  const items = (data.data ?? []).filter(
    (note) =>
      (!courseOnly || note.courseProjectId === projectId) &&
      [note.title, note.text].some((value) => value.toLocaleLowerCase().includes(needle)),
  );
  return (
    <main className="mx-auto h-full w-full max-w-5xl space-y-5 overflow-y-auto p-6 max-md:p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">便签</h1>
          <p className="mt-1 text-sm text-ink-3">快速记下要点，保存在本机。</p>
        </div>
        <Button onClick={() => setDraft(emptyNote(courseOnly ? projectId : undefined))}>
          <Plus />
          新建便签
        </Button>
      </header>
      <div className="flex flex-wrap gap-2">
        <Input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="min-w-48 flex-1"
          aria-label="搜索便签"
          placeholder="搜索便签标题或内容"
        />
        {projectId && (
          <Button
            variant="secondary"
            aria-pressed={courseOnly}
            onClick={() => setCourseOnly(!courseOnly)}
          >
            {courseOnly ? '显示全部便签' : '仅显示课程便签'}
          </Button>
        )}
      </div>
      {error && <Alert role="alert">{errorMessage(error)}</Alert>}
      {data.isPending && (
        <p role="status" className="text-sm text-ink-3">
          正在加载便签
        </p>
      )}
      {data.isSuccess && !items.length && (
        <EmptyState icon={StickyNote} title={needle ? '没有匹配的便签' : '还没有便签'} />
      )}
      <section className="grid gap-3 md:grid-cols-2 lg:grid-cols-3" aria-label="便签列表">
        {items.map((note) => {
          const project = entries.find((entry) => entry.id === note.courseProjectId);
          return (
            <Card
              key={note.id}
              variant="surface"
              className="min-w-0 space-y-3"
              style={note.color === 'paper' ? undefined : calendarColorStyle(note.color)}
            >
              <h2 className="flex items-start gap-1 text-sm font-semibold wrap-anywhere">
                {note.pinned && <Pin className="size-4 shrink-0" aria-label="已置顶" />}
                {note.title || '未命名便签'}
              </h2>
              {!!project && <p className="text-xs wrap-anywhere">{project.name}</p>}
              <p className="line-clamp-5 min-h-10 whitespace-pre-wrap text-sm wrap-anywhere">
                {note.text}
              </p>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="secondary" onClick={() => setDraft(note)}>
                  编辑
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={exportMarkdown.isPending}
                  onClick={() => exportMarkdown.mutate(note.id)}
                >
                  <FilePlus />
                  复制为 MD
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    remove.reset();
                    setRemoving(note);
                  }}
                >
                  删除
                </Button>
              </div>
            </Card>
          );
        })}
      </section>
      {draft && (
        <NotepadEditor
          note={draft}
          close={() => setDraft(null)}
          changed={async () => {
            setDraft(null);
            await refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setRemoving(null);
        }}
        title="删除便签？"
        description={removing?.title || '该便签将从本机删除。'}
        confirmLabel="删除"
        destructive
        busy={remove.isPending}
        onConfirm={() => {
          if (removing) remove.mutate(removing.id);
        }}
      />
    </main>
  );
}

export function NotepadsView({ target }: { target: { projectId?: string } }) {
  return <Notes key={target.projectId ?? ''} projectId={target.projectId} />;
}
