import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cloud, RefreshCw } from 'lucide-react';
import { errorMessage } from '../../../core/protocol/contract';
import { Alert } from '../../../ui/alert';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
import { Input } from '../../../ui/input';
import { accountDefaultServer, type AccountState } from '../contract';
import { account, accountKey, useAccountAction } from './client';
import { AccountRecords } from './Records';
import { AccountChat, emptyAccountComposer, type AccountComposer } from './Chat';
import { AccountDocuments } from './Documents';
import { AccountSettings } from './Settings';

function Login() {
  const [email, setEmail] = useState('');
  const [origin, setOrigin] = useState(accountDefaultServer);
  const [code, setCode] = useState('');
  const cache = useQueryClient();
  const request = useMutation({ mutationFn: account.sendCode });
  const verify = useMutation({
    mutationFn: account.verify,
    onSuccess: (state) => cache.setQueryData(accountKey, state),
  });
  const pending = request.isPending || verify.isPending;
  const error = request.error ?? verify.error;
  return (
    <Card variant="surface" className="w-full max-w-lg space-y-4">
      <div className="space-y-1">
        <Cloud aria-hidden="true" className="size-5" />
        <h2 className="text-base font-semibold">用邮箱登录</h2>
        <p className="text-sm text-ink-3">
          在已使用账号空间的设备上，用同一个邮箱查看对话、待办、便签和资料。
        </p>
      </div>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (pending) return;
          if (request.data) verify.mutate({ challengeId: request.data.challengeId, code });
          else request.mutate({ email, origin });
        }}
      >
        <label className="block space-y-1 text-sm">
          <span>登录邮箱</span>
          <Input
            type="email"
            required
            maxLength={254}
            value={email}
            disabled={pending || !!request.data}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
          />
        </label>
        {request.data && (
          <label className="block space-y-1 text-sm">
            <span>六位验证码</span>
            <Input
              value={code}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              disabled={pending}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
            />
          </label>
        )}
        <details>
          <summary className="text-sm text-ink-2">服务器地址</summary>
          <Input
            className="mt-2"
            aria-label="账号空间服务器地址"
            type="url"
            value={origin}
            disabled={pending || !!request.data}
            onChange={(event) => setOrigin(event.target.value)}
          />
        </details>
        {error && <Alert role="alert">{errorMessage(error)}</Alert>}
        {request.data && (
          <p role="status" className="text-xs text-ink-3">
            验证码已发送，{request.data.expiresIn / 60} 分钟内有效。
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={pending || (request.data ? code.length !== 6 : !email.trim())}
          >
            {request.isPending
              ? '正在发送'
              : verify.isPending
                ? '正在验证'
                : request.data
                  ? '验证并登录'
                  : '发送验证码'}
          </Button>
          {request.data && (
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                request.reset();
                verify.reset();
                setCode('');
              }}
            >
              重新发送或切换邮箱
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}

const tabs = ['对话', '资料', '记录', '设置'] as const;
function SignedIn({ state }: { state: AccountState }) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('对话');
  const [session, setSession] = useState(
    () => state.snapshot.jobs[0]?.session ?? crypto.randomUUID(),
  );
  const [composers, setComposers] = useState(() => new Map<string, AccountComposer>());
  const [citation, setCitation] = useState<{ fileId: string; page: number }>();
  return (
    <>
      <nav className="flex flex-wrap gap-1 border-b border-line pb-2" aria-label="账号空间功能">
        {tabs.map((item) => (
          <Button
            key={item}
            variant={tab === item ? 'secondary' : 'ghost'}
            aria-current={tab === item ? 'page' : undefined}
            onClick={() => {
              if (item === '资料') setCitation(undefined);
              setTab(item);
            }}
          >
            {item}
          </Button>
        ))}
      </nav>
      {tab === '对话' && (
        <AccountChat
          state={state}
          session={session}
          setSession={setSession}
          composers={composers}
          updateComposer={(id, update) =>
            setComposers((previous) =>
              new Map(previous).set(id, update(previous.get(id) ?? emptyAccountComposer)),
            )
          }
          openSettings={() => setTab('设置')}
          onCitation={(item) => {
            setCitation(item);
            setTab('资料');
          }}
        />
      )}
      {tab === '资料' && <AccountDocuments state={state} citation={citation} />}
      {tab === '记录' && <AccountRecords state={state} />}
      {tab === '设置' && <AccountSettings state={state} />}
    </>
  );
}

export function AccountView() {
  const query = useQuery({ queryKey: accountKey, queryFn: () => account.state() });
  const action = useAccountAction();
  const state = query.data;
  const error = query.error ?? action.error;
  return (
    <main className="mx-auto h-full w-full max-w-6xl space-y-4 overflow-y-auto p-6 max-md:p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">账号空间</h1>
          {state?.identity ? (
            <p className="text-sm text-ink-3 wrap-anywhere">
              {state.identity.email} · {state.connected ? '已连接' : '待同步'}
            </p>
          ) : (
            <p className="text-sm text-ink-3">通过同一个邮箱同步账号资料与对话。</p>
          )}
        </div>
        {state?.identity && (
          <Button
            variant="secondary"
            disabled={action.isPending}
            onClick={() => action.mutate(() => account.sync())}
          >
            <RefreshCw />
            立即同步
          </Button>
        )}
      </header>
      {error && <Alert role="alert">{errorMessage(error)}</Alert>}
      {state?.error && (
        <Alert role="status" tone="neutral">
          {state.error}
        </Alert>
      )}
      {query.isPending && (
        <p role="status" className="text-sm text-ink-3">
          正在读取账号信息
        </p>
      )}
      {state &&
        (state.identity ? <SignedIn key={state.identity.deviceId} state={state} /> : <Login />)}
    </main>
  );
}
