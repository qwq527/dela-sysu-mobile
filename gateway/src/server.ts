// HTTP + SSE 传输层：把 Dela 的 agentContract 原样映射成手机可调用的接口，并提供 SYSU 只读数据。
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { relative } from 'node:path';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { AGENT_PROTOCOL_VERSION } from '../../vendor/dela-sysu/src/core/protocol/agent';
import { hostPorts } from '../../vendor/dela-sysu/src/core/ports';
import { errorMessage } from '../../vendor/dela-sysu/src/core/protocol/contract';
import { agentProtocol } from '../../vendor/dela-sysu/src/core/agent/protocol';
import { preloadPi } from '../../vendor/dela-sysu/src/core/agent/session/store';
import type { EventHub } from './hub';
import { listCourses, listLessons, listTodos, setTodoDone, todayRange } from './sysu';
import { listSkills, setSkillEnabled } from '../../vendor/dela-sysu/src/core/capabilities/skills';
import {
  addMcpServer,
  listMcpServers,
  refreshMcpServer,
  removeMcpServer,
  updateMcpServer,
} from '../../vendor/dela-sysu/src/core/capabilities/mcp';
import { listCommunityPosts, readCommunityPost } from './community';
import {
  listArchivedSessions,
  listChildSessions as listChildren,
  renameSession,
  setSessionVisibility,
} from './sessions';
import { permissionLabels, permissionModes, type ApprovalHub, type PermissionMode } from './permissions';
import type { QuestionHub } from './questions';
import { stageChatMedia } from '../../vendor/dela-sysu/src/core/agent/media';

export interface GatewayOptions {
  host: string;
  port: number;
  token: string;
  pairingCode?: string;
  hub: EventHub;
  approvals: ApprovalHub;
  questions: QuestionHub;
  onListening?: (port: number) => void;
}

/** 单条请求上限：媒体走单独接口，这里只收 JSON。 */
const maxBodyBytes = 8 * 1024 * 1024;

export function startGateway(options: GatewayOptions) {
  const server = createServer((request, response) => {
    void handle(request, response, options).catch((error: unknown) => {
      if (!response.headersSent) sendJson(response, 500, { error: errorMessage(error) });
      else response.end();
    });
  });
  return new Promise<{ port: number; close: () => Promise<void> }>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : options.port;
      options.onListening?.(port);
      resolve({
        port,
        close: () =>
          new Promise<void>((done) => {
            options.hub.closeAll();
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

async function handle(request: IncomingMessage, response: ServerResponse, options: GatewayOptions) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`);
  setCors(response);

  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }

  if (url.pathname === '/v1/health') {
    sendJson(response, 200, {
      ok: true,
      protocolVersion: AGENT_PROTOCOL_VERSION,
      product: 'dela-sysu-mobile',
    });
    return;
  }

  if (url.pathname === '/v1/pair' && request.method === 'POST') {
    const code = url.searchParams.get('code') ?? '';
    if (!options.pairingCode || code !== options.pairingCode) {
      sendJson(response, 401, { error: '配对码不对' });
      return;
    }
    const host = request.headers.host ?? `127.0.0.1:${options.port}`;
    sendJson(response, 200, { result: { url: `http://${host}`, token: options.token } });
    return;
  }
  if (!authorized(request, url, options.token)) {
    sendJson(response, 401, { error: '配对令牌无效' });
    return;
  }

  if (url.pathname === '/v1/events') {
    const session = url.searchParams.get('session');
    const lastEventId =
      request.headers['last-event-id'] ?? url.searchParams.get('lastEventId') ?? null;
    streamEvents(request, response, options.hub, session, lastEventId);
    return;
  }

  if (url.pathname === '/v1/mobile/mode') {
    if (request.method === 'GET') {
      const sessionId = url.searchParams.get('session') ?? '';
      sendJson(response, 200, {
        result: {
          mode: options.approvals.modeOf(sessionId),
          modes: permissionModes.map((mode) => ({ mode, label: permissionLabels[mode] })),
        },
      });
      return;
    }
    if (request.method === 'POST') {
      const body = JSON.parse(await readBody(request)) as { sessionId?: string; mode?: PermissionMode };
      if (!body.sessionId || !body.mode || !permissionModes.includes(body.mode)) {
        sendJson(response, 400, { error: '缺少 sessionId 或 mode 不合法' });
        return;
      }
      sendJson(response, 200, { result: { mode: options.approvals.setMode(body.sessionId, body.mode) } });
      return;
    }
  }

  if (url.pathname === '/v1/mobile/mcp' && request.method === 'GET') {
    sendJson(response, 200, { result: listMcpServers() });
    return;
  }

  if (url.pathname === '/v1/mobile/mcp/add' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as Record<string, unknown>;
    try {
      sendJson(response, 200, { result: await addMcpServer(body as never) });
    } catch (error) {
      sendJson(response, 400, { error: errorMessage(error) });
    }
    return;
  }

  if (url.pathname === '/v1/mobile/mcp/remove' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as { id?: string };
    if (!body.id) {
      sendJson(response, 400, { error: '缺少 id' });
      return;
    }
    try {
      sendJson(response, 200, { result: await removeMcpServer(body.id) });
    } catch (error) {
      sendJson(response, 400, { error: errorMessage(error) });
    }
    return;
  }

  if (url.pathname === '/v1/mobile/mcp/toggle' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as { id?: string; enabled?: boolean };
    if (!body.id || typeof body.enabled !== 'boolean') {
      sendJson(response, 400, { error: '缺少 id 或 enabled' });
      return;
    }
    try {
      sendJson(response, 200, { result: await updateMcpServer(body.id, { enabled: body.enabled }) });
    } catch (error) {
      sendJson(response, 400, { error: errorMessage(error) });
    }
    return;
  }

  if (url.pathname === '/v1/mobile/mcp/refresh' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as { id?: string };
    if (!body.id) {
      sendJson(response, 400, { error: '缺少 id' });
      return;
    }
    try {
      sendJson(response, 200, { result: await refreshMcpServer(body.id) });
    } catch (error) {
      sendJson(response, 400, { error: errorMessage(error) });
    }
    return;
  }
  if (url.pathname === '/v1/mobile/files' && request.method === 'GET') {
    const sessionId = url.searchParams.get('session') ?? '';
    const query = (url.searchParams.get('query') ?? '').toLowerCase();
    const row = hostPorts()
      .database()
      .prepare('SELECT cwd FROM sessions WHERE id=?')
      .get(sessionId) as { cwd: string | null } | undefined;
    if (!row?.cwd) {
      sendJson(response, 400, { error: '会话没有工作目录' });
      return;
    }
    const skip = new Set(['node_modules', '.git', 'build', '.dart_tool', 'dist', '.gradle']);
    const files: string[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > 6 || files.length >= 800) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (files.length >= 800) return;
        if (skip.has(entry.name)) continue;
        const full = `${dir}/${entry.name}`;
        if (entry.isDirectory()) {
          walk(full, depth + 1);
        } else if (entry.isFile()) {
          const rel = relative(row.cwd!, full).replaceAll('\\', '/');
          if (!query || rel.toLowerCase().includes(query)) files.push(rel);
        }
      }
    };
    walk(row.cwd, 0);
    sendJson(response, 200, { result: files.sort() });
    return;
  }
  if (url.pathname === '/v1/mobile/projects' && request.method === 'GET') {
    const rows = hostPorts()
      .database()
      .prepare('SELECT id, name FROM workspace_entries ORDER BY name')
      .all() as { id: string; name: string }[];
    sendJson(response, 200, { result: rows });
    return;
  }
  if (url.pathname === '/v1/mobile/skills' && request.method === 'GET') {
    try {
      const skills = await listSkills();
      sendJson(response, 200, {
        result: skills.map((skill) => ({
          id: skill.id,
          name: skill.name,
          description: skill.description,
          enabled: skill.enabled,
          origin: skill.origin,
          group: skill.group ?? null,
        })),
      });
    } catch (error) {
      sendJson(response, 500, { error: errorMessage(error) });
    }
    return;
  }

  if (url.pathname === '/v1/mobile/skills/toggle' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as { id?: string; enabled?: boolean };
    if (!body.id || typeof body.enabled !== 'boolean') {
      sendJson(response, 400, { error: '缺少 id 或 enabled' });
      return;
    }
    try {
      const skills = await setSkillEnabled(body.id, body.enabled);
      sendJson(response, 200, {
        result: skills.map((skill) => ({
          id: skill.id,
          name: skill.name,
          description: skill.description,
          enabled: skill.enabled,
          origin: skill.origin,
        })),
      });
    } catch (error) {
      sendJson(response, 400, { error: errorMessage(error) });
    }
    return;
  }
  if (url.pathname === '/v1/mobile/pairing' && request.method === 'GET') {
    const host = request.headers.host ?? `127.0.0.1:${options.port}`;
    const payload = { url: `http://${host}`, token: options.token };
    const uri = 'dela://pair?' + Buffer.from(JSON.stringify(payload)).toString('base64url');
    sendJson(response, 200, {
      result: { url: payload.baseUrl, baseUrl: payload.baseUrl, token: payload.token, uri },
    });
    return;
  }
  if (url.pathname === '/v1/mobile/diagnostics' && request.method === 'GET') {
    let rg: string | null = null;
    try {
      const result = spawnSync('rg', ['--version'], { encoding: 'utf8', timeout: 3000 });
      if (result.status === 0) rg = (result.stdout ?? '').split('\n')[0] ?? null;
    } catch {
      rg = null;
    }
    sendJson(response, 200, {
      result: {
        product: 'dela-sysu-mobile',
        protocolVersion: AGENT_PROTOCOL_VERSION,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        pid: process.pid,
        uptimeSeconds: Math.round(process.uptime()),
        memoryMB: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        profile: process.env.DELA_MOBILE_HOME ?? null,
        cwd: process.cwd(),
        rg,
      },
    });
    return;
  }
  if (url.pathname === '/v1/mobile/pending' && request.method === 'GET') {
    const sessionId = url.searchParams.get('session') ?? '';
    sendJson(response, 200, { result: options.approvals.pendingOf(sessionId) });
    return;
  }

  if (url.pathname === '/v1/mobile/approval' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as {
      id?: string;
      decision?: 'allow' | 'deny' | 'allow-session';
    };
    if (!body.id || !body.decision) {
      sendJson(response, 400, { error: '缺少 id 或 decision' });
      return;
    }
    const resolved = options.approvals.decide(body.id, body.decision);
    sendJson(response, resolved ? 200 : 404, { result: { resolved } });
    return;
  }

  if (url.pathname === '/v1/mobile/media' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as {
      name?: string;
      data?: string;
      mimeType?: string;
    };
    if (!body.name || !body.data) {
      sendJson(response, 400, { error: '缺少文件名或内容' });
      return;
    }
    try {
      const bytes = Buffer.from(body.data, 'base64');
      if (bytes.length === 0 || bytes.length > 20 * 1024 * 1024) {
        sendJson(response, 400, { error: '图片大小不合法' });
        return;
      }
      const view = stageChatMedia(body.name, bytes);
      sendJson(response, 200, { result: view });
    } catch (error) {
      sendJson(response, 400, { error: errorMessage(error) });
    }
    return;
  }

  if (url.pathname === '/v1/mobile/answer' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as { id?: string; answer?: string };
    if (!body.id || typeof body.answer !== 'string') {
      sendJson(response, 400, { error: '缺少 id 或 answer' });
      return;
    }
    const resolved = options.questions.answer(body.id, body.answer);
    sendJson(response, resolved ? 200 : 404, { result: { resolved } });
    return;
  }

  if (url.pathname === '/v1/sysu/courses') {
    sendJson(response, 200, { result: listCourses() });
    return;
  }

  if (url.pathname === '/v1/sysu/timetable') {
    const today = todayRange();
    const from = url.searchParams.get('from') ?? today.from;
    const to = url.searchParams.get('to') ?? today.to;
    sendJson(response, 200, { result: listLessons(from, to), from, to });
    return;
  }

  if (url.pathname === '/v1/sysu/todos') {
    const from = url.searchParams.get('from') ?? undefined;
    const to = url.searchParams.get('to') ?? undefined;
    const projectId = url.searchParams.get('projectId') ?? undefined;
    sendJson(response, 200, { result: listTodos(from, to, projectId) });
    return;
  }

  if (url.pathname === '/v1/sysu/todos/complete' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as { id?: string; done?: boolean };
    if (!body.id) {
      sendJson(response, 400, { error: '缺少待办 id' });
      return;
    }
    const result = setTodoDone(body.id, body.done ?? true);
    sendJson(response, result ? 200 : 404, result ? { result } : { error: '待办不存在' });
    return;
  }

  if (url.pathname === '/v1/mobile/session/rename' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as { sessionId?: string; title?: string };
    if (!body.sessionId || typeof body.title !== 'string') {
      sendJson(response, 400, { error: '缺少 sessionId 或 title' });
      return;
    }
    try {
      sendJson(response, 200, { result: renameSession(body.sessionId, body.title) });
    } catch (error) {
      sendJson(response, 400, { error: errorMessage(error) });
    }
    return;
  }

  if (url.pathname === '/v1/mobile/session/visibility' && request.method === 'POST') {
    const body = JSON.parse(await readBody(request)) as {
      sessionId?: string;
      pinned?: boolean;
      archived?: boolean;
    };
    if (!body.sessionId) {
      sendJson(response, 400, { error: '缺少 sessionId' });
      return;
    }
    try {
      sendJson(response, 200, {
        result: setSessionVisibility(body.sessionId, {
          pinned: body.pinned,
          archived: body.archived,
        }),
      });
    } catch (error) {
      sendJson(response, 400, { error: errorMessage(error) });
    }
    return;
  }

  if (url.pathname === '/v1/mobile/sessions/children' && request.method === 'GET') {
    const parent = url.searchParams.get('session') ?? '';
    if (!parent) {
      sendJson(response, 400, { error: '缺少 session' });
      return;
    }
    sendJson(response, 200, { result: listChildren(parent) });
    return;
  }
  if (url.pathname === '/v1/mobile/sessions/archived') {
    sendJson(response, 200, { result: listArchivedSessions() });
    return;
  }

  if (url.pathname === '/v1/sysu/community') {
    try {
      const result = await listCommunityPosts({
        query: url.searchParams.get('query') ?? '',
        course: url.searchParams.get('course') ?? '',
        offset: Number(url.searchParams.get('offset') ?? 0),
      });
      sendJson(response, 200, { result });
    } catch (error) {
      sendJson(response, 502, { error: errorMessage(error) });
    }
    return;
  }

  if (url.pathname.startsWith('/v1/sysu/community/')) {
    const id = url.pathname.slice('/v1/sysu/community/'.length);
    try {
      sendJson(response, 200, { result: await readCommunityPost(id) });
    } catch (error) {
      sendJson(response, 502, { error: errorMessage(error) });
    }
    return;
  }

  const method = url.pathname.startsWith('/v1/') ? url.pathname.slice(4) : '';
  if (request.method !== 'POST' || !method) {
    sendJson(response, 404, { error: '接口不存在' });
    return;
  }

  const body = await readBody(request);
  let input: unknown = {};
  if (body.length > 0) {
    try {
      input = JSON.parse(body);
    } catch {
      sendJson(response, 400, { error: '请求体不是合法 JSON' });
      return;
    }
  }

  try {
    await preloadPi();
    if (method === 'ask' || method === 'ask-sidechat') {
      const sessionId =
        typeof (input as { sessionId?: unknown })?.sessionId === 'string'
          ? (input as { sessionId: string }).sessionId
          : typeof (input as { parentId?: unknown })?.parentId === 'string'
            ? (input as { parentId: string }).parentId
            : '';
      if (sessionId) {
        await options.approvals.attach(sessionId);
      }
    }
    const result = await agentProtocol.call(method, input);
    sendJson(response, 200, { result: result ?? null });
  } catch (error) {
    sendJson(response, 400, { error: errorMessage(error) });
  }
}

function streamEvents(
  request: IncomingMessage,
  response: ServerResponse,
  hub: EventHub,
  session: string | null,
  lastEventId: string | null,
) {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  response.write(`retry: 2000\nevent: ready\ndata: {"protocolVersion":${AGENT_PROTOCOL_VERSION}}\n\n`);
  const remove = hub.add(response, session, lastEventId);
  const heartbeat = setInterval(() => response.write(': ping\n\n'), 20_000);
  heartbeat.unref();
  request.on('close', () => {
    clearInterval(heartbeat);
    remove();
  });
}

function payload_with_uri(payload: { url: string; token: string }, uri: string) {
  return { ...payload, uri };
}

function authorized(request: IncomingMessage, url: URL, token: string): boolean {
  const header = request.headers.authorization;
  const candidate = header?.startsWith('Bearer ') ? header.slice(7) : url.searchParams.get('token');
  if (!candidate) return false;
  const expected = Buffer.from(token);
  const given = Buffer.from(candidate);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        reject(new Error('请求体过大'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  });
  response.end(text);
}

function setCors(response: ServerResponse) {
  // 手机 WebView 与浏览器调试都从 file:// 或 localhost 出发，令牌本身是凭据。
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}












