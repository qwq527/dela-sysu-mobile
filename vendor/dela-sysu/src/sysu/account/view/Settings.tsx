import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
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
import { Input } from '../../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import type { AccountState } from '../contract';
import { account, useAccountAction } from './client';

function Transfer({ close }: { close(): void }) {
  const preview = useQuery({
    queryKey: ['sysu-account', 'transfer-preview'],
    queryFn: () => account.transferPreview(),
  });
  const [categories, setCategories] = useState({
    notes: false,
    todos: false,
    courses: false,
    events: false,
  });
  const [books, setBooks] = useState<string[]>([]);
  const [sessions, setSessions] = useState<string[]>([]);
  const [model, setModel] = useState('none');
  const action = useMutation({ mutationFn: account.transfer });
  const select = (items: string[], id: string, selected: boolean) =>
    selected ? [...new Set([...items, id])] : items.filter((item) => item !== id);
  const selected =
    Object.values(categories).some(Boolean) ||
    books.length > 0 ||
    sessions.length > 0 ||
    model !== 'none';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !action.isPending) close();
      }}
    >
      <DialogContent size="xl" scroll>
        <DialogHeader>
          <DialogTitle>导入本机资料</DialogTitle>
          <DialogClose disabled={action.isPending} />
        </DialogHeader>
        <DialogDescription>
          只上传勾选的内容。选择本机模型会将其 API Key 提交到账号服务器加密保存。
        </DialogDescription>
        {preview.data && (
          <div className="mt-4 space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ['notes', '便签'],
                  ['todos', '待办'],
                  ['courses', '课程'],
                  ['events', '课表日程'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={categories[key]}
                    disabled={action.isPending || preview.data![key] === 0}
                    onCheckedChange={(checked) =>
                      setCategories({ ...categories, [key]: checked === true })
                    }
                  />
                  {label}（{preview.data![key]}）
                </label>
              ))}
            </div>
            {[
              { title: '文献与批注', items: preview.data.books, values: books, set: setBooks },
              {
                title: '本机会话文字',
                items: preview.data.sessions,
                values: sessions,
                set: setSessions,
              },
            ].map(
              (group) =>
                group.items.length > 0 && (
                  <details key={group.title} className="space-y-2 text-sm">
                    <summary>
                      {group.title}（已选 {group.values.length}）
                    </summary>
                    <div className="max-h-44 space-y-2 overflow-y-auto">
                      {group.items.map(({ id, title }) => (
                        <label key={id} className="flex items-center gap-2">
                          <Checkbox
                            checked={group.values.includes(id)}
                            disabled={action.isPending}
                            onCheckedChange={(checked) =>
                              group.set(select(group.values, id, checked === true))
                            }
                          />
                          <span className="wrap-anywhere">{title || '未命名'}</span>
                        </label>
                      ))}
                    </div>
                  </details>
                ),
            )}
            <div className="space-y-1">
              <label htmlFor="account-transfer-model" className="text-sm">
                本机模型
              </label>
              <Select value={model} onValueChange={setModel} disabled={action.isPending}>
                <SelectTrigger id="account-transfer-model" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">保留当前账号模型</SelectItem>
                  {preview.data.models.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name} · {item.model}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
        {preview.isPending && (
          <p className="mt-3 text-sm text-ink-3" role="status">
            正在读取本机资料清单
          </p>
        )}
        {(preview.error || action.error) && (
          <Alert className="mt-3" role="alert">
            {errorMessage(preview.error ?? action.error)}
          </Alert>
        )}
        {action.isSuccess && (
          <Alert className="mt-3" tone="neutral" role="status">
            已处理 {action.data} 项。记录页可查看同步状态。
          </Alert>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={action.isPending} onClick={close}>
            关闭
          </Button>
          <Button
            disabled={!selected || !preview.data || action.isPending}
            onClick={() =>
              action.mutate({
                ...categories,
                books,
                sessions,
                ...(model !== 'none' ? { modelId: model } : {}),
              })
            }
          >
            {action.isPending ? '正在导入' : '确认上传所选内容'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AccountSettings({ state }: { state: AccountState }) {
  const saved = state.snapshot.model;
  const [baseUrl, setBaseUrl] = useState(saved.baseUrl ?? '');
  const [model, setModel] = useState(saved.model ?? '');
  const [apiKey, setApiKey] = useState('');
  const [vision, setVision] = useState(saved.vision ?? false);
  const [webSearch, setWebSearch] = useState(saved.webSearch ?? false);
  const [confirm, setConfirm] = useState<{ label: string; run: () => Promise<AccountState> }>();
  const [transfer, setTransfer] = useState(false);
  const action = useAccountAction();
  return (
    <section className="space-y-4" aria-label="账号设置">
      <Card variant="surface" className="space-y-3">
        <h2 className="text-base font-semibold">账号模型</h2>
        <p className="text-xs text-ink-3">账号对话由服务器执行。模型参数和密钥由账号服务器保存。</p>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!action.isPending)
              action.mutate(
                () => account.saveModel({ baseUrl, model, apiKey, vision, webSearch }),
                { onSuccess: () => setApiKey('') },
              );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span>API 地址</span>
              <Input
                type="url"
                required
                maxLength={1000}
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span>模型名称</span>
              <Input
                required
                maxLength={150}
                value={model}
                onChange={(event) => setModel(event.target.value)}
              />
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span>API Key</span>
            <Input
              type="password"
              autoComplete="off"
              maxLength={4096}
              value={apiKey}
              placeholder={saved.configured ? '留空沿用已保存的密钥' : '填写该模型服务的密钥'}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={vision} onCheckedChange={(value) => setVision(value === true)} />
              模型可识别图片
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={webSearch}
                onCheckedChange={(value) => setWebSearch(value === true)}
              />
              DeepSeek 联网检索
            </label>
          </div>
          <Button type="submit" disabled={action.isPending}>
            保存账号模型
          </Button>
        </form>
      </Card>
      <Card variant="surface" className="space-y-3">
        <h2 className="text-base font-semibold">同步与设备</h2>
        <p className="text-xs text-ink-3 wrap-anywhere">{state.identity?.origin}</p>
        <Button variant="secondary" onClick={() => setTransfer(true)}>
          选择本机资料导入
        </Button>
        <ul className="divide-y divide-line">
          {state.snapshot.devices.map((device) => (
            <li
              key={device.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <span>
                {device.name} {state.identity?.deviceId === device.id ? '· 本机' : ''}
              </span>
              {state.identity?.deviceId !== device.id && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setConfirm({ label: '撤销设备登录', run: () => account.revoke(device.id) })
                  }
                >
                  撤销登录
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            onClick={() =>
              setConfirm({ label: '退出账号空间', run: () => account.logout({ localOnly: false }) })
            }
          >
            退出登录
          </Button>
          {!state.connected && (
            <Button
              variant="ghost"
              onClick={() =>
                setConfirm({
                  label: '离线退出本机',
                  run: () => account.logout({ localOnly: true }),
                })
              }
            >
              离线退出本机
            </Button>
          )}
        </div>
        {action.error && <Alert role="alert">{errorMessage(action.error)}</Alert>}
      </Card>
      {transfer && <Transfer close={() => setTransfer(false)} />}
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open && !action.isPending) setConfirm(undefined);
        }}
        title={confirm?.label}
        description={
          confirm?.label === '离线退出本机'
            ? '本机登录将清除。服务端设备会话将按原期限到期，待同步修改保留在本机。'
            : '此设备将需要重新验证邮箱。账号中的资料和记录会保留。'
        }
        confirmLabel="确认"
        destructive
        busy={action.isPending}
        onConfirm={() => {
          if (confirm) action.mutate(confirm.run, { onSettled: () => setConfirm(undefined) });
        }}
      />
    </section>
  );
}
