import { useState } from 'react';
import { useInfiniteQuery, useIsMutating, useMutation } from '@tanstack/react-query';
import { ArrowUp, Paperclip, Plus } from 'lucide-react';
import { errorMessage } from '../../../core/protocol/contract';
import { ChatMarkdown } from '../../../modules/chat/view';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import { Checkbox } from '../../../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { Textarea } from '../../../ui/textarea';
import type { AccountState, CloudJob, JobInput } from '../contract';
import { account, activeJob, textValue } from './client';
import { AccountJob, useCloudJob } from './Job';

export interface AccountComposer {
  text: string;
  files: string[];
  mode: JobInput['mode'];
}

export const emptyAccountComposer: AccountComposer = { text: '', files: [], mode: 'agent' };

export function AccountChat({
  state,
  session,
  setSession,
  composers,
  updateComposer,
  openSettings,
  onCitation,
}: {
  state: AccountState;
  session: string;
  setSession(value: string): void;
  composers: ReadonlyMap<string, AccountComposer>;
  updateComposer(id: string, update: (previous: AccountComposer) => AccountComposer): void;
  openSettings(): void;
  onCitation(item: { fileId: string; page: number }): void;
}) {
  const [attachments, setAttachments] = useState(false);
  const [submitted, setSubmitted] = useState<CloudJob>();
  const composer = composers.get(session) ?? emptyAccountComposer;
  const files = composer.files.filter((id) => state.snapshot.files.some((file) => file.id === id));
  const allJobs = [...state.pendingJobs, ...state.snapshot.jobs];
  const titles = new Map(
    state.snapshot.records
      .filter((record) => record.kind === 'session' && !record.deleted)
      .map((record) => [record.id, textValue(record.data.title)]),
  );
  const sessions = [
    ...new Set([
      session,
      ...titles.keys(),
      ...allJobs.map((job) => job.session),
      ...composers.keys(),
    ]),
  ];
  const seed =
    submitted?.session === session
      ? (allJobs.find((item) => item.id === submitted.id) ?? submitted)
      : allJobs.find((item) => item.session === session);
  const device = state.identity?.deviceId;
  const query = useCloudJob(device, seed);
  const job = query.data ?? seed;
  const pending = activeJob(job);
  const messages = useInfiniteQuery({
    queryKey: ['sysu-account', 'messages', device, session, job?.id, job?.status],
    queryFn: ({ pageParam }) => account.messages({ session, before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => (page.length >= 80 ? page[0]?.seq : undefined),
  });
  const history = messages.data?.pages.slice().reverse().flat() ?? [];
  const sendKey = ['sysu-account', 'send', device];
  const sending = useIsMutating({ mutationKey: sendKey }) > 0;
  const send = useMutation({
    mutationKey: sendKey,
    mutationFn: account.startJob,
    onSuccess: (job, input) => {
      setSubmitted(job);
      if (job.status !== 'failed') {
        updateComposer(input.session, (current) =>
          current.text === input.text ? { ...current, text: '', files: [] } : current,
        );
      }
    },
  });
  const upload = useMutation({
    mutationFn: (_session: string) => account.importFiles(),
    onSuccess: (added, origin) => {
      updateComposer(origin, (current) => ({
        ...current,
        files: [...new Set([...current.files, ...added])].slice(0, 5),
      }));
    },
  });
  const error = send.error ?? upload.error ?? messages.error ?? query.error;
  const switchTo = (value: string) => {
    setSession(value);
    setAttachments(false);
  };
  return (
    <section className="space-y-3" aria-label="账号对话">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={session} onValueChange={switchTo}>
          <SelectTrigger aria-label="账号会话" className="min-w-48 max-w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sessions.map((id, index) => (
              <SelectItem key={id} value={id}>
                {titles.get(id) ||
                  composers.get(id)?.text.trim().slice(0, 42) ||
                  (id === session && history[0]?.text
                    ? history[0].text.slice(0, 42)
                    : allJobs.some((item) => item.session === id)
                      ? `账号会话 ${index + 1}`
                      : '新会话')}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="secondary" onClick={() => switchTo(crypto.randomUUID())}>
          <Plus />
          新会话
        </Button>
      </div>
      {error && <Alert role="alert">{errorMessage(error)}</Alert>}
      {messages.hasNextPage && (
        <Button
          variant="ghost"
          disabled={messages.isFetchingNextPage}
          onClick={() => void messages.fetchNextPage()}
        >
          加载更早消息
        </Button>
      )}
      <div className="max-h-96 space-y-3 overflow-y-auto" aria-label="对话消息">
        {history.map((item) => (
          <article
            key={item.id}
            className={
              item.role === 'user'
                ? 'ml-auto max-w-3xl rounded-card bg-inset p-3'
                : 'mr-auto max-w-3xl p-3'
            }
          >
            <p className="mb-1 text-xs text-ink-3">{item.role === 'user' ? '你' : 'Dela'}</p>
            {item.role === 'user' ? (
              <p className="whitespace-pre-wrap wrap-anywhere">{item.text}</p>
            ) : (
              <ChatMarkdown>{item.text}</ChatMarkdown>
            )}
            {item.citations?.map((entry, index) => (
              <Button key={index} variant="outline" size="sm" onClick={() => onCitation(entry)}>
                {entry.name} · {entry.page}
              </Button>
            ))}
          </article>
        ))}
        {job &&
          (pending ||
            job.status !== 'completed' ||
            !history.some((message) => message.text === job.text)) && (
            <AccountJob device={device} job={job} onCitation={onCitation} />
          )}
      </div>
      {messages.isSuccess && !history.length && !job && (
        <p className="text-sm text-ink-3">输入问题，或选一份账号资料开始阅读。</p>
      )}
      {!state.snapshot.model.configured && (
        <Alert
          tone="neutral"
          action={
            <Button size="sm" variant="secondary" onClick={openSettings}>
              配置账号模型
            </Button>
          }
        >
          保存模型设置后即可发送消息。
        </Alert>
      )}
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            state.snapshot.model.configured &&
            composer.text.trim() &&
            !pending &&
            !sending &&
            !upload.isPending
          )
            send.mutate({ session, text: composer.text, files, mode: composer.mode });
        }}
      >
        <Textarea
          value={composer.text}
          aria-label="账号对话输入"
          placeholder="输入问题，或选择资料一起提问"
          rows={3}
          maxLength={30000}
          onChange={(event) => {
            const text = event.target.value;
            updateComposer(session, (current) => ({ ...current, text }));
          }}
        />
        {attachments && (
          <div className="max-h-40 space-y-2 overflow-y-auto rounded-card bg-inset p-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={upload.isPending}
              onClick={() => upload.mutate(session)}
            >
              上传资料
            </Button>
            {state.snapshot.files.map((file) => (
              <label key={file.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  disabled={!files.includes(file.id) && files.length >= 5}
                  checked={files.includes(file.id)}
                  onCheckedChange={(checked) =>
                    updateComposer(session, (current) => ({
                      ...current,
                      files:
                        checked === true
                          ? [...files, file.id]
                          : files.filter((id) => id !== file.id),
                    }))
                  }
                />
                <span className="wrap-anywhere">{file.name}</span>
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            aria-expanded={attachments}
            onClick={() => setAttachments(!attachments)}
          >
            <Paperclip />
            资料{files.length ? `（${files.length}）` : ''}
          </Button>
          <Select
            value={composer.mode}
            onValueChange={(mode: JobInput['mode']) =>
              updateComposer(session, (current) => ({ ...current, mode }))
            }
          >
            <SelectTrigger aria-label="账号对话模式">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="agent">学习助手</SelectItem>
              <SelectItem value="chat">普通对话</SelectItem>
              <SelectItem value="document">文献问答</SelectItem>
              <SelectItem value="summary">总结</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="submit"
            disabled={
              !state.snapshot.model.configured ||
              !composer.text.trim() ||
              pending ||
              sending ||
              upload.isPending
            }
          >
            <ArrowUp />
            发送
          </Button>
        </div>
      </form>
    </section>
  );
}
