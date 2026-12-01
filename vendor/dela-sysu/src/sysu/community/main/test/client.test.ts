import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { implement } from '../../../../core/protocol/contract';
import { provideTestHostPorts } from '../../../../core/test/host-mock';
import { communityContract, type CommunityDraft } from '../../contract';
import { community } from '../client';

const mail = vi.hoisted(() => ({ address: 'student@mail2.sysu.edu.cn' }));
vi.mock('../../../../modules/mail', () => ({
  getMailState: () => ({ account: { address: mail.address } }),
}));

const identity = {
  id: randomUUID(),
  email: 'student@mail2.sysu.edu.cn',
  nickname: '测试同学',
  verifiedAt: '2026-11-23T00:00:00.000Z',
  expiresAt: '2026-12-23T00:00:00.000Z',
};
const challengeId = randomUUID();
const token = 'c'.repeat(64);
const server = 'http://127.0.0.1:8787';
const request = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const ipc = implement(communityContract, community);
const draft = (): CommunityDraft => ({
  requestId: randomUUID(),
  kind: 'material',
  title: '测试讲义',
  body: '说明',
  course: '测试课程',
  tags: [],
  attachments: [],
  confirmedPublic: true,
});

let db: Database.Database;
let directory: string;
let saved: string;

beforeEach(() => {
  db = new Database(':memory:');
  db.exec('CREATE TABLE workspace_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  directory = mkdtempSync(join(tmpdir(), 'dela-community-test-'));
  saved = join(directory, '附件.pdf');
  mail.address = identity.email;
  request.mockReset();
  provideTestHostPorts({
    database: () => db,
    network: { fetch: request },
    desktop: {
      pickFiles: async () => [],
      pickSavePath: async () => saved,
      reveal: () => {},
      open: async () => {},
      trash: async () => {},
      sendToWindows: () => {},
    },
  });
});

afterEach(async () => {
  await community.forget(undefined);
  db.close();
  rmSync(saved, { force: true });
  rmdirSync(directory);
});

it('将大附件按既有接口发布并原样下载，账号凭据仅发送到对应社区源', async () => {
  const bytes = new Uint8Array(5.5 * 1024 * 1024).fill(97);
  const file = { id: randomUUID(), size: bytes.byteLength, name: '中文讲义.pdf' };
  const post = {
    id: randomUUID(),
    title: '测试讲义',
    body: '说明',
    course: '测试课程',
    kind: 'material',
    tags: [],
    author: { id: identity.id, nickname: identity.nickname },
    createdAt: identity.verifiedAt,
    attachments: [file],
  };
  request.mockImplementation(async (url, init) => {
    expect(new URL(url).origin).toBe(server);
    expect(init?.redirect).toBe('error');
    const headers = new Headers(init?.headers);
    switch (new URL(url).pathname) {
      case '/health':
        return Response.json({ name: '逸友区', version: 1 });
      case '/v1/auth/verify':
        return Response.json({ identity, token });
      case '/v1/me':
        expect(headers.get('authorization')).toBe(`Bearer ${token}`);
        return Response.json(identity);
      case '/v1/posts': {
        expect(headers.get('authorization')).toBe(`Bearer ${token}`);
        const body = JSON.parse(String(init?.body));
        expect(body).not.toHaveProperty('confirmedPublic');
        expect(body.attachments[0].name).toBe(file.name);
        expect(Buffer.from(body.attachments[0].data, 'base64').equals(Buffer.from(bytes))).toBe(
          true,
        );
        return Response.json(post);
      }
      case `/v1/attachments/${file.id}`:
        expect(headers.get('authorization')).toBeNull();
        return new Response(bytes);
      default:
        throw new Error(`Unexpected request ${url}`);
    }
  });
  await ipc.call('configure', server);
  await ipc.call('verify', { challengeId, code: '417225', nickname: identity.nickname });
  expect(
    await ipc.call('publish', { ...draft(), attachments: [{ bytes, name: file.name }] }),
  ).toMatchObject(post);
  expect(await ipc.call('download', file)).toBe(true);
  expect(readFileSync(saved).equals(Buffer.from(bytes))).toBe(true);
});

it('邮箱切换后拒绝发帖，展示的身份不能授权另一个邮箱发布', async () => {
  request.mockImplementation(async (url) =>
    Response.json(url.endsWith('/v1/auth/verify') ? { identity, token } : identity),
  );
  await ipc.call('verify', { challengeId, code: '417225', nickname: identity.nickname });
  mail.address = 'another-student@mail2.sysu.edu.cn';
  await expect(ipc.call('publish', draft())).rejects.toThrow('本机邮箱与当前社区身份不一致');
  expect(request.mock.calls.some(([url]) => url.endsWith('/v1/posts'))).toBe(false);
});
