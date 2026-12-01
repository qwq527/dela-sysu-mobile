import { writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { z } from 'zod';
import { hostPorts } from '../../../core/ports';
import type { Handlers } from '../../../core/protocol/contract';
import { getMailState } from '../../../modules/mail';
import {
  challengeSchema,
  communityDefaultServer,
  communityEmailSchema,
  communityFileLimit,
  communityIdentitySchema,
  communityPageSchema,
  communityPostSchema,
  type communityContract,
  type CommunityState,
} from '../contract';

export const communitySecret = 'sysu-community';
const settingKey = 'sysu-community-server';
const sessionSchema = z.object({ origin: z.string(), token: z.string().regex(/^[a-f0-9]{64}$/) });
type Session = z.infer<typeof sessionSchema>;

function normalizeOrigin(input: string) {
  if (!input) return '';
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('请填写完整的社区 HTTPS 地址');
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    url.pathname !== '/'
  )
    throw new Error('社区地址只填写 HTTPS 域名和端口，本机测试可用 http://127.0.0.1:8787');
  return url.origin;
}

function server() {
  const row = hostPorts()
    .database()
    .prepare('SELECT value FROM workspace_settings WHERE key=?')
    .get(settingKey) as { value: string } | undefined;
  return normalizeOrigin(row?.value ?? communityDefaultServer);
}

function session(): Session | null {
  const value = hostPorts().secrets.read(communitySecret);
  return value ? sessionSchema.parse(JSON.parse(value)) : null;
}

function localStudentEmail(): string | null {
  const result = communityEmailSchema.safeParse(getMailState().account?.address);
  return result.success ? result.data : null;
}

function requireStudentEmail(): string {
  const email = localStudentEmail();
  if (!email) throw new Error('请在 Dela 的「邮箱」连接你自己的中大学生邮箱，再验证逸友区身份');
  return email;
}

function requireSession() {
  const current = session();
  if (!current || current.origin !== server()) throw new Error('请先验证中大学生邮箱并登录逸友区');
  return current;
}

async function fetchCommunity(origin: string, path: string, init: RequestInit = {}) {
  if (!origin) throw new Error('请先在逸友区的「连接与身份」设置服务器地址');
  try {
    return await hostPorts().network.fetch(origin + path, { ...init, redirect: 'error' });
  } catch {
    throw new Error('无法连接逸友区，请检查网络和社区地址后重试');
  }
}

async function readBody(response: Response, limit: number): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  if (Number(response.headers.get('content-length') ?? 0) > limit) {
    await response.body.cancel();
    throw new Error('社区返回的内容超过允许大小');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, total);
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error('社区返回的内容超过允许大小');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

async function request(
  path: string,
  {
    origin = server(),
    method = 'GET',
    body,
    credential,
  }: { origin?: string; method?: string; body?: unknown; credential?: Session } = {},
) {
  const response = await fetchCommunity(origin, path, {
    method,
    signal: AbortSignal.timeout(body === undefined ? 15000 : 60000),
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(credential ? { Authorization: `Bearer ${credential.token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401 && credential && session()?.token === credential.token)
    hostPorts().secrets.remove(communitySecret);
  const bytes = await readBody(response, 2 * 1024 * 1024);
  if (response.status === 413) throw new Error('社区服务器拒绝了附件大小，请减少附件后重试');
  let content: unknown;
  try {
    content = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error(response.ok ? '社区响应格式无效' : `社区请求失败（HTTP ${response.status}）`);
  }
  if (!response.ok) {
    const parsed = z.object({ error: z.string().max(300) }).safeParse(content);
    throw new Error(parsed.success ? parsed.data.error : `社区请求失败（HTTP ${response.status}）`);
  }
  return content;
}

async function state(): Promise<CommunityState> {
  const serverUrl = server();
  const localMailAddress = localStudentEmail();
  try {
    const saved = session();
    const identity =
      saved && saved.origin === serverUrl
        ? communityIdentitySchema.parse(
            await request('/v1/me', { origin: saved.origin, credential: saved }),
          )
        : null;
    return {
      serverUrl,
      localMailAddress,
      identity,
      hasLocalSession: !!saved,
      connectionError: null,
    };
  } catch (error) {
    const hasLocalSession = (() => {
      try {
        return !!session();
      } catch {
        return true;
      }
    })();
    return {
      serverUrl,
      localMailAddress,
      identity: null,
      hasLocalSession,
      connectionError: error instanceof Error ? error.message : '社区连接失败',
    };
  }
}

function forget() {
  hostPorts().secrets.remove(communitySecret);
  return state();
}

export const community: Handlers<typeof communityContract> = {
  state,
  async configure(input) {
    const origin = normalizeOrigin(input);
    const saved = session();
    if (saved && saved.origin !== origin) throw new Error('更换服务器前，请先退出当前逸友区账号');
    if (origin)
      z.object({ name: z.literal('逸友区'), version: z.literal(1) }).parse(
        await request('/health', { origin }),
      );
    hostPorts()
      .database()
      .prepare('INSERT OR REPLACE INTO workspace_settings(key, value) VALUES (?, ?)')
      .run(settingKey, origin);
    return state();
  },
  async list({ query, course, kind, offset }) {
    const params = new URLSearchParams({ query, course, offset: String(offset) });
    if (kind) params.set('kind', kind);
    return communityPageSchema.parse(await request(`/v1/posts?${params}`));
  },
  async read(id) {
    return communityPostSchema.parse(await request(`/v1/posts/${id}`));
  },
  async requestCode() {
    return challengeSchema.parse(
      await request('/v1/auth/code', {
        method: 'POST',
        body: { email: requireStudentEmail() },
      }),
    );
  },
  async verify(input) {
    const email = requireStudentEmail();
    const origin = server();
    const result = z
      .object({ token: sessionSchema.shape.token, identity: communityIdentitySchema })
      .parse(await request('/v1/auth/verify', { origin, method: 'POST', body: input }));
    if (result.identity.email !== email || server() !== origin || localStudentEmail() !== email)
      throw new Error('邮箱或社区地址已改变，请重新获取验证码');
    hostPorts().secrets.write(communitySecret, JSON.stringify({ origin, token: result.token }));
    return {
      serverUrl: origin,
      localMailAddress: email,
      identity: result.identity,
      hasLocalSession: true,
      connectionError: null,
    };
  },
  async logout() {
    const credential = requireSession();
    await request('/v1/auth/logout', { origin: credential.origin, method: 'POST', credential });
    return forget();
  },
  forget,
  async deleteAccount() {
    const credential = requireSession();
    await request('/v1/me', { origin: credential.origin, method: 'DELETE', credential });
    return forget();
  },
  async publish({ attachments, ...input }) {
    const email = requireStudentEmail();
    const credential = requireSession();
    const identity = communityIdentitySchema.parse(
      await request('/v1/me', { origin: credential.origin, credential }),
    );
    if (
      identity.email !== email ||
      localStudentEmail() !== email ||
      session()?.token !== credential.token
    )
      throw new Error('本机邮箱与当前社区身份不一致，请重新验证');
    return communityPostSchema.parse(
      await request('/v1/posts', {
        origin: credential.origin,
        credential,
        method: 'POST',
        body: {
          requestId: input.requestId,
          title: input.title,
          body: input.body,
          kind: input.kind,
          course: input.course,
          tags: input.tags,
          attachments: attachments.map(({ name, bytes }) => ({
            name,
            data: Buffer.from(bytes).toString('base64'),
          })),
        },
      }),
    );
  },
  async remove(id) {
    const credential = requireSession();
    await request(`/v1/posts/${id}`, { origin: credential.origin, method: 'DELETE', credential });
    return undefined;
  },
  async download(file) {
    const name = file.name.replace(/[<>:"/\\|?*]/g, '_');
    const { desktop, workspaceClient } = hostPorts();
    const path = await desktop.pickSavePath(workspaceClient(), {
      title: '保存逸友区资料',
      defaultPath: name,
      extension: extname(name).slice(1) || 'bin',
    });
    if (!path) return false;
    const response = await fetchCommunity(server(), `/v1/attachments/${file.id}`, {
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('资料已删除或下载失败');
    }
    const bytes = await readBody(response, communityFileLimit);
    if (bytes.length !== file.size)
      throw new Error('附件大小与帖子中的记录不一致，请刷新帖子后重试');
    await writeFile(path, bytes);
    return true;
  },
};
