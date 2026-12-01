import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '../../../core/protocol/contract';
import { ChatMarkdown } from '../../../modules/chat/view';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import type { CloudJob } from '../contract';
import { account, activeJob, useAccountAction } from './client';

export function useCloudJob(device: string | undefined, seed?: CloudJob) {
  return useQuery({
    queryKey: ['sysu-account', 'job', device, seed?.id],
    queryFn: () => account.readJob(seed!.id),
    enabled: !!seed,
    placeholderData: seed,
    refetchInterval: (query) => (activeJob(query.state.data ?? seed) ? 1600 : false),
  });
}

export function AccountJob({
  device,
  job,
  onCitation,
}: {
  device?: string;
  job: CloudJob;
  onCitation(item: { fileId: string; page: number }): void;
}) {
  const action = useAccountAction();
  const cache = useQueryClient();
  const apply = (run: Parameters<typeof action.mutate>[0]) =>
    action.mutate(run, {
      onSuccess: () => {
        void cache.invalidateQueries({ queryKey: ['sysu-account', 'job', device, job.id] });
      },
    });
  return (
    <section className="space-y-2 rounded-card border border-line p-3" aria-label="账号任务">
      {job.stage && (
        <p className="text-xs text-ink-3" role="status">
          {job.stage}
        </p>
      )}
      {job.text && (
        <ChatMarkdown mode={activeJob(job) ? 'streaming' : 'static'}>{job.text}</ChatMarkdown>
      )}
      {(job.error || action.error) && (
        <Alert role="alert">{job.error ?? errorMessage(action.error)}</Alert>
      )}
      {job.citations?.map((citation, index) => (
        <Button key={index} variant="outline" size="sm" onClick={() => onCitation(citation)}>
          {citation.name} · {citation.page}
        </Button>
      ))}
      {job.approval && job.status === 'approving' && (
        <div className="space-y-2 rounded-card bg-inset p-3">
          <p className="text-sm font-medium">
            确认 AI 写入{job.approval.action === 'create_todo' ? '待办' : '记录'}
          </p>
          <p className="text-sm wrap-anywhere">{job.approval.title}</p>
          <p className="whitespace-pre-wrap text-sm wrap-anywhere">{job.approval.content}</p>
          <div className="flex gap-2">
            {[false, true].map((approve) => (
              <Button
                key={String(approve)}
                variant={approve ? 'default' : 'secondary'}
                disabled={action.isPending}
                onClick={() =>
                  apply(() =>
                    account.approveJob({
                      id: job.id,
                      approvalId: job.approval!.id,
                      approve,
                    }),
                  )
                }
              >
                {approve ? '确认写入' : '拒绝'}
              </Button>
            ))}
          </div>
        </div>
      )}
      {activeJob(job) && (
        <Button
          variant="secondary"
          size="sm"
          disabled={action.isPending}
          onClick={() => apply(() => account.stopJob(job.id))}
        >
          停止
        </Button>
      )}
    </section>
  );
}
