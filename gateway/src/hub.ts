// SSE 事件中心：把 Dela 的 broadcaster 频道转成手机可订阅的事件流。
import type { ServerResponse } from 'node:http';

interface Client {
  response: ServerResponse;
  /** 只订阅某个会话时，服务端先过滤，省流量。 */
  sessionId: string | null;
  /** 背压时暂停非快照事件，快照永远写入。 */
  blocked: boolean;
}

/** 整条会话快照，丢了会让手机停在旧状态，任何情况下都不能丢。 */
const snapshotChannels = new Set(['agent:session-update', 'agent:sidechat-update']);

export class EventHub {
  private readonly clients = new Set<Client>();
  /** 最近的事件，供断线重连按 Last-Event-ID 回放。 */
  private readonly history: { id: number; channel: string; payload: unknown; sessionId: string | null }[] = [];
  private sequence = 0;

  add(response: ServerResponse, sessionId: string | null, lastEventId?: string | null): () => void {
    const client: Client = { response, sessionId, blocked: false };
    this.clients.add(client);
    response.on('drain', () => (client.blocked = false));
    response.on('close', () => this.clients.delete(client));
    const since = lastEventId ? Number(lastEventId) : Number.NaN;
    if (Number.isFinite(since)) {
      for (const event of this.history) {
        if (event.id <= since) continue;
        if (sessionId && event.sessionId && event.sessionId !== sessionId) continue;
        response.write(frameOf(event));
      }
    }
    return () => this.clients.delete(client);
  }

  get size(): number {
    return this.clients.size;
  }

  send(channel: string, ...args: unknown[]): void {
    const payload = args[0];
    const sessionId = sessionOf(payload);
    this.sequence += 1;
    const event = { id: this.sequence, channel, payload, sessionId };
    this.history.push(event);
    if (this.history.length > 500) this.history.splice(0, this.history.length - 500);
    const frame = frameOf(event);
    for (const client of this.clients) {
      if (client.sessionId && sessionId && client.sessionId !== sessionId) continue;
      if (client.blocked && !snapshotChannels.has(channel)) continue;
      if (!client.response.write(frame)) client.blocked = true;
    }
  }

  closeAll(): void {
    for (const client of this.clients) client.response.end();
    this.clients.clear();
  }
}

function frameOf(event: { id: number; channel: string; payload: unknown }): string {
  return 'id: ' + event.id + '\nevent: ' + event.channel + '\ndata: ' + JSON.stringify(event.payload ?? null) + '\n\n';
}

function sessionOf(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const value = (payload as { sessionId?: unknown }).sessionId;
  return typeof value === 'string' ? value : null;
}

