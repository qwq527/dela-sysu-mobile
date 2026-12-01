import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { Navigate } from '../../../app/module';
import { errorMessage } from '../../../core/protocol/contract';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import {
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog';
import { Input } from '../../../ui/input';
import { communityDefaultServer, type CommunityState } from '../contract';
import { communityClient } from './client';

export function ConnectionDialog({
  state,
  navigate,
  changed,
  close,
}: {
  state: CommunityState;
  navigate: Navigate;
  changed(state: CommunityState): void;
  close(): void;
}) {
  const [url, setUrl] = useState(state.serverUrl);
  const [nickname, setNickname] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'delete' | 'forget' | null>(null);
  const action = useMutation({
    mutationFn: (operation: () => Promise<void>) => operation(),
    onError: (cause) => setError(errorMessage(cause)),
  });
  const busy = action.isPending;
  const run = (operation: () => Promise<void>) => {
    setError('');
    setNotice('');
    action.mutate(operation);
  };

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !busy && !confirm) close();
        }}
      >
        <DialogContent size="lg" scroll aria-busy={busy}>
          <DialogHeader>
            <DialogTitle>连接与身份</DialogTitle>
            <DialogClose disabled={busy} />
          </DialogHeader>
          <DialogDescription>
            浏览和下载公开资料无需登录。发布前，请在 Dela
            连接你自己的中大学生邮箱，再完成验证码验证。
          </DialogDescription>
          <div className="mt-4 space-y-3">
            {state.connectionError && <Alert role="alert">{state.connectionError}</Alert>}
            {state.identity ? (
              <div className="space-y-3">
                <p className="text-sm">已验证 · {state.identity.nickname}</p>
                <p className="text-xs text-ink-3 wrap-anywhere">
                  {state.identity.email} · 发帖时只公开昵称
                </p>
                {state.localMailAddress !== state.identity.email && (
                  <Alert>本机连接的邮箱与该身份不同。请连接对应邮箱，或退出后验证新邮箱。</Alert>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        changed(await communityClient.logout());
                        setChallengeId('');
                      })
                    }
                  >
                    退出登录
                  </Button>
                  <Button variant="ghost" disabled={busy} onClick={() => setConfirm('delete')}>
                    注销社区账号
                  </Button>
                </div>
              </div>
            ) : state.hasLocalSession ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      changed(await communityClient.state());
                    })
                  }
                >
                  重新检查登录
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => setConfirm('forget')}>
                  忘记本机社区登录
                </Button>
              </div>
            ) : state.localMailAddress && state.serverUrl ? (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!challengeId) return;
                  run(async () => {
                    changed(await communityClient.verify({ challengeId, code, nickname }));
                    close();
                  });
                }}
              >
                <p className="text-sm wrap-anywhere">验证邮箱 · {state.localMailAddress}</p>
                <label className="block space-y-1 text-sm">
                  <span>公开昵称</span>
                  <Input
                    value={nickname}
                    maxLength={40}
                    disabled={busy}
                    onChange={(event) => setNickname(event.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const sent = await communityClient.requestCode();
                      setCode('');
                      setChallengeId(sent.challengeId);
                      setNotice(
                        sent.retryAfter
                          ? `验证码已发送，${sent.retryAfter} 秒后可重新发送。`
                          : '验证码已发送。',
                      );
                    })
                  }
                >
                  {challengeId ? '重新发送验证码' : '发送邮箱验证码'}
                </Button>
                {challengeId && (
                  <label className="block space-y-1 text-sm">
                    <span>六位验证码</span>
                    <Input
                      value={code}
                      maxLength={6}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      disabled={busy}
                      onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                    />
                  </label>
                )}
                <Button
                  disabled={busy || !challengeId || code.length !== 6 || !nickname.trim()}
                  type="submit"
                >
                  验证并登录
                </Button>
              </form>
            ) : !state.localMailAddress ? (
              <div className="space-y-2">
                <p className="text-sm text-ink-2">
                  在 Dela 邮箱中连接你的 @mail2.sysu.edu.cn 地址。
                </p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (navigate({ page: 'mail' })) close();
                  }}
                >
                  前往邮箱
                </Button>
              </div>
            ) : (
              <Alert tone="neutral">保存社区服务器地址后即可验证邮箱。</Alert>
            )}
            {notice && (
              <Alert tone="neutral" role="status">
                {notice}
              </Alert>
            )}
            {error && <Alert role="alert">{error}</Alert>}
            <details className="rounded-card bg-inset p-3 text-sm">
              <summary>社区服务器</summary>
              <form
                className="mt-3 space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  run(async () => {
                    const saved = await communityClient.configure(url);
                    setUrl(saved.serverUrl);
                    setChallengeId('');
                    changed(saved);
                    setNotice(saved.serverUrl ? '服务器连接正常。' : '已停止连接逸友区。');
                  });
                }}
              >
                <Input
                  aria-label="社区服务器地址"
                  value={url}
                  maxLength={500}
                  disabled={busy || state.hasLocalSession}
                  placeholder={communityDefaultServer}
                  onChange={(event) => setUrl(event.target.value)}
                />
                <p className="text-xs text-ink-3">
                  清空并保存可停止连接。更换服务器前请退出当前账号。
                </p>
                <Button type="submit" variant="secondary" disabled={busy || state.hasLocalSession}>
                  保存并检查连接
                </Button>
              </form>
            </details>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(null);
        }}
        title={confirm === 'delete' ? '注销逸友区账号？' : '忘记本机社区登录？'}
        description={
          confirm === 'delete'
            ? '服务器会删除你的社区身份、帖子和附件，无法恢复。'
            : '只清除本机登录记录。服务器上的会话将按原期限到期。'
        }
        confirmLabel={confirm === 'delete' ? '注销账号' : '忘记登录'}
        destructive
        busy={busy}
        onConfirm={() =>
          run(async () => {
            try {
              changed(
                await (confirm === 'delete'
                  ? communityClient.deleteAccount()
                  : communityClient.forget()),
              );
            } finally {
              setConfirm(null);
            }
          })
        }
      />
    </>
  );
}
