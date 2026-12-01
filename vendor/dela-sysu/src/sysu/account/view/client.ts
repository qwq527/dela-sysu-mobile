import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createClient } from '../../../core/protocol/contract';
import { accountContract, type AccountState, type CloudJob } from '../contract';

export const account = createClient(accountContract, window.dela?.bridge);
export const accountKey = ['sysu-account', 'state'];
export const activeJob = (job?: CloudJob) =>
  !!job && ['queued', 'running', 'approving', 'cancelling'].includes(job.status);
export const textValue = (value: unknown) => (typeof value === 'string' ? value : '');

export function useAccountAction() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (action: () => Promise<AccountState>) => action(),
    onSuccess: (state) => cache.setQueryData(accountKey, state),
  });
}
