import { z } from 'zod';
import { hostPorts } from '../../../core/ports';
import { usableLlmProviders } from '../../../core/agent/providers';
import { openSession } from '../../../core/agent/session/commands';
import { listSessions } from '../../../core/agent/session/store';
import { listNotepads } from '../../../modules/notepads';
import { bookPath, listBooks, readBook } from '../../../modules/reader';
import { getTodoState } from '../../../modules/todo';
import { listCourses } from '../../courses';
import { listLessons } from '../../timetable';
import { type RecordChange, type LocalTransferPreview, transferInput } from '../contract';
import { uploadFile } from './files';
import { gatewayRequest } from './gateway';
import type { AccountSpace } from './space';

const localEvents = () =>
  listLessons({
    rangeStart: '0001-01-01T00:00:00.000Z',
    rangeEnd: '9999-12-31T23:59:59.999Z',
  });
const personalTodos = () => getTodoState().items.filter((item) => item.source === 'personal');
const localSessions = () =>
  [
    ...listSessions(null, ''),
    ...hostPorts()
      .projects.local()
      .flatMap((project) => listSessions(project.id, '')),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

export function transferPreview(): LocalTransferPreview {
  return {
    notes: listNotepads().length,
    todos: personalTodos().length,
    courses: listCourses().items.length,
    events: localEvents().length,
    books: listBooks().map(({ id, title }) => ({ id, title })),
    sessions: localSessions()
      .slice(0, 200)
      .map(({ id, title }) => ({ id, title })),
    models: usableLlmProviders().flatMap((provider) =>
      provider.models[0]
        ? [{ id: provider.id, name: provider.name, model: provider.models[0] }]
        : [],
    ),
  };
}

export async function transferLocal(space: AccountSpace, selected: z.infer<typeof transferInput>) {
  const connection = space.connection();
  const recent = await space.sync();
  if (!recent.connected) throw new Error('请联网后再导入本机资料');
  const known = new Set([
    ...recent.snapshot.records.map((item) => `${item.kind}:${item.id}`),
    ...recent.pending.map(({ change }) => `${change.kind}:${change.id}`),
  ]);
  let imported = 0;
  const queue = (kind: RecordChange['kind'], id: string, data: RecordChange['data']) => {
    const key = `${kind}:${id}`;
    if (known.has(key)) return;
    space.queueRecord({ kind, id, data, baseRevision: 0, deleted: false });
    known.add(key);
    imported++;
  };
  if (selected.notes) {
    const notes = listNotepads();
    const long = notes.find((note) => note.text.length > 30000);
    if (long)
      throw new Error(
        `便签“${long.title || '未命名'}”超过账号空间单条 3 万字的限制，请拆分后再导入`,
      );
    for (const note of notes)
      queue('note', 'desktop.' + note.id, {
        title: note.title || '未命名便签',
        content: note.text,
      });
  }
  if (selected.todos) {
    for (const item of personalTodos()) {
      const dueAt =
        item.time?.kind === 'due'
          ? item.time.at
          : item.time?.kind === 'span'
            ? item.time.end
            : item.time?.kind === 'allDay'
              ? item.time.endDate + 'T23:59:59+08:00'
              : '';
      queue('todo', 'desktop.todo.' + item.id, {
        title: item.title,
        content: item.notes,
        completed: item.status === 'done',
        dueAt,
      });
    }
  }
  if (selected.courses) {
    for (const course of listCourses().items)
      queue('course', 'desktop.project.' + course.projectId, {
        title: course.name,
        content: [course.code, course.term, course.teacher].filter(Boolean).join(' · '),
      });
  }
  if (selected.events) {
    for (const event of localEvents())
      queue('event', 'desktop.event.' + event.id, {
        title: event.title,
        start: event.startAt,
        end: event.endAt,
        location: event.location,
        content: event.teacher,
      });
  }
  for (const id of new Set(selected.books)) {
    const { book, annotations } = readBook(id);
    const fileId = await uploadFile(space, bookPath(id), book.title.slice(0, 195) + '.pdf');
    queue('position', fileId, { fileId, page: book.page });
    for (const annotation of annotations)
      queue('annotation', 'desktop.' + annotation.id, { ...annotation, fileId });
  }
  if (selected.sessions.length) {
    const sessions = new Map(localSessions().map((session) => [session.id, session.title]));
    for (const id of new Set(selected.sessions)) {
      const title = sessions.get(id);
      if (title === undefined) throw new Error('本机会话已移除，请重新选择');
      const source = openSession(id);
      if (source.running || source.compacting) throw new Error('请等待本机会话完成后再导入');
      const textTooLong = source.messages.some(({ content }) => content.length > 30000);
      if (textTooLong) throw new Error(`会话“${title}”中有消息超过账号空间的单条长度限制`);
      for (const [index, message] of source.messages.entries()) {
        if (!message.content.trim()) continue;
        await gatewayRequest(connection, '/v2/messages/import', z.unknown(), {
          session: 'desktop.' + id,
          id: `desktop.${id}.${index}`,
          title: title.slice(0, 120),
          text: message.content,
          role: message.role,
        });
      }
      imported++;
    }
  }
  if (selected.modelId) {
    const provider = usableLlmProviders().find((item) => item.id === selected.modelId);
    const model = provider?.models[0];
    if (!provider || !model || !provider.baseUrl)
      throw new Error('请选择已经启用并填好 API 地址的模型');
    await gatewayRequest(connection, '/v2/models', z.unknown(), {
      baseUrl: provider.baseUrl,
      model,
      apiKey: provider.apiKey,
      vision: provider.modelConfigs?.[model]?.vision ?? false,
      webSearch: false,
    });
    imported++;
  }
  await space.sync();
  return imported;
}
