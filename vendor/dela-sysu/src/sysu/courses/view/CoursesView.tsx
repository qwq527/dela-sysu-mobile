import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CircleCheckBig, FilePlus, FolderOpen, Plus, Upload } from 'lucide-react';
import type { Navigate } from '../../../app/module';
import { createClient, errorMessage } from '../../../core/protocol/contract';
import { useWorkspaceStore, workspaceClient } from '../../../modules/workspace/view';
import { todoFinished, useTodoState } from '../../../modules/todo/view';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { dateKey } from '../../../ui/lib/dates';
import { useNow } from '../../../ui/hooks/use-now';
import { coursesContract, type Course, type CourseInput, type CourseState } from '../contract';

const coursesClient = createClient(coursesContract, window.dela?.bridge);
const coursesKey = ['sysu-courses', 'list'];

function CourseEditor({
  course,
  options,
  close,
  saved,
}: {
  course?: Course;
  options: CourseState['available'];
  close(): void;
  saved(): Promise<void>;
}) {
  const [mode, setMode] = useState(course ? course.projectId : 'create');
  const [name, setName] = useState('');
  const [fields, setFields] = useState({
    code: course?.code ?? '',
    term: course?.term ?? '',
    teacher: course?.teacher ?? '',
  });
  const save = useMutation({ mutationFn: coursesClient.save, onSuccess: saved });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{course ? '编辑课程' : '登记课程'}</DialogTitle>
          <DialogClose disabled={save.isPending} />
        </DialogHeader>
        <DialogDescription>
          {course ? course.name : '新建课程项目，或将现有本地项目登记为课程。'}
        </DialogDescription>
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (save.isPending) return;
            const input: CourseInput =
              mode === 'create'
                ? { mode: 'create', name, ...fields }
                : { mode: 'link', projectId: mode, ...fields };
            save.mutate(input);
          }}
        >
          {!course && (
            <div className="space-y-1 text-sm">
              <label htmlFor="sysu-course-project">关联项目</label>
              <Select value={mode} onValueChange={setMode} disabled={save.isPending}>
                <SelectTrigger id="sysu-course-project" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="create">新建本地课程项目</SelectItem>
                  {options.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {mode === 'create' && (
            <label className="block space-y-1 text-sm">
              <span>课程名称</span>
              <Input
                required
                maxLength={200}
                value={name}
                disabled={save.isPending}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          )}
          {(
            [
              ['code', '课程代码', 80],
              ['term', '学期', 80],
              ['teacher', '教师', 120],
            ] as const
          ).map(([key, label, maxLength]) => (
            <label key={key} className="block space-y-1 text-sm">
              <span>{label}（选填）</span>
              <Input
                value={fields[key]}
                maxLength={maxLength}
                disabled={save.isPending}
                onChange={(event) =>
                  setFields((current) => ({ ...current, [key]: event.target.value }))
                }
              />
            </label>
          ))}
          {save.isError && <Alert role="alert">{errorMessage(save.error)}</Alert>}
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={save.isPending} onClick={close}>
              取消
            </Button>
            <Button type="submit" disabled={save.isPending || (mode === 'create' && !name.trim())}>
              {save.isPending ? '正在保存' : '保存课程'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CoursesView({ navigate }: { navigate: Navigate }) {
  const [editor, setEditor] = useState<Course | 'new' | null>(null);
  const [removing, setRemoving] = useState<Course | null>(null);
  const [filter, setFilter] = useState('');
  const queryClient = useQueryClient();
  const courses = useQuery({ queryKey: coursesKey, queryFn: () => coursesClient.list() });
  const todos = useTodoState();
  const now = useNow(60_000);
  const counts = new Map<string, number>();
  for (const item of todos.data?.items ?? []) {
    if (item.projectId && !todoFinished(item, now))
      counts.set(item.projectId, (counts.get(item.projectId) ?? 0) + 1);
  }
  const invalidate = () => queryClient.invalidateQueries({ queryKey: coursesKey });
  const unregister = useMutation({
    mutationFn: coursesClient.unregister,
    onSuccess: () => {
      setRemoving(null);
      return invalidate();
    },
  });
  const openProject = (projectId: string) => navigate({ page: 'projects', entryId: projectId });
  const projectAction = useMutation({
    mutationFn: async ({ course, action }: { course: Course; action: 'import' | 'note' }) => {
      if (action === 'import') await workspaceClient.importFiles(course.projectId);
      else
        await workspaceClient.create({
          kind: 'file',
          parentId: course.projectId,
          name: `${dateKey(new Date())} 课堂笔记.md`,
          text: `# ${course.name}\n\n## 本节重点\n\n## 问题与思考\n\n## 复习清单\n`,
        });
      return course.projectId;
    },
    onSuccess: async (id) => {
      await useWorkspaceStore.getState().refresh();
      openProject(id);
    },
  });
  const keyword = filter.trim().toLocaleLowerCase();
  const items = (courses.data?.items ?? []).filter((course) =>
    [course.name, course.term, course.code, course.teacher].some((text) =>
      text.toLocaleLowerCase().includes(keyword),
    ),
  );
  const error = courses.error ?? unregister.error ?? projectAction.error;

  return (
    <main className="mx-auto h-full w-full max-w-5xl space-y-5 overflow-y-auto p-6 max-md:p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">我的课程</h1>
          <p className="text-sm text-ink-3">把课件、课堂笔记和 AI 会话放在同一个本地项目。</p>
        </div>
        <Button disabled={!courses.data} onClick={() => setEditor('new')}>
          <Plus />
          登记课程
        </Button>
      </header>
      <Input
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        aria-label="搜索课程"
        placeholder="搜索名称、代码、学期或教师"
      />
      {error && <Alert role="alert">{errorMessage(error)}</Alert>}
      {courses.isPending && (
        <p role="status" className="text-sm text-ink-3">
          正在加载课程
        </p>
      )}
      {courses.isSuccess && !items.length && (
        <EmptyState icon={BookOpen} title={keyword ? '没有匹配的课程' : '还没有登记课程'} />
      )}
      <section className="grid gap-3 lg:grid-cols-2" aria-label="课程列表">
        {items.map((course) => (
          <Card key={course.projectId} variant="surface" className="min-w-0 space-y-3">
            <div className="space-y-1">
              <h2 className="text-base font-semibold wrap-anywhere">{course.name}</h2>
              <p className="text-xs text-ink-3 wrap-anywhere">
                {[course.term, course.code, course.teacher].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="secondary" onClick={() => openProject(course.projectId)}>
                <FolderOpen />
                打开项目
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate({ page: 'todo', projectId: course.projectId })}
              >
                <CircleCheckBig />
                课程待办{counts.get(course.projectId) ? `（${counts.get(course.projectId)}）` : ''}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={projectAction.isPending}
                onClick={() => projectAction.mutate({ course, action: 'import' })}
              >
                <Upload />
                导入资料
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={projectAction.isPending}
                onClick={() => projectAction.mutate({ course, action: 'note' })}
              >
                <FilePlus />
                新建课记
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => navigate({ page: 'notepads', projectId: course.projectId })}
              >
                新建便签
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditor(course)}>
                编辑
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  unregister.reset();
                  setRemoving(course);
                }}
              >
                取消登记
              </Button>
            </div>
          </Card>
        ))}
      </section>
      {editor && courses.data && (
        <CourseEditor
          course={editor === 'new' ? undefined : editor}
          options={courses.data.available}
          close={() => setEditor(null)}
          saved={async () => {
            setEditor(null);
            await Promise.all([invalidate(), useWorkspaceStore.getState().refresh()]);
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => {
          if (!open && !unregister.isPending) setRemoving(null);
        }}
        title="取消登记此课程？"
        description="项目、文件与会话会继续保留在工作台。"
        confirmLabel="取消登记"
        busy={unregister.isPending}
        onConfirm={() => {
          if (removing) unregister.mutate(removing.projectId);
        }}
      />
    </main>
  );
}
