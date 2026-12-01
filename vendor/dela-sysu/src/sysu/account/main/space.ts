import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { emit, hostPorts } from '../../../core/ports';
import {
  type AccountState,
  type JobInput,
  type ModelInput,
  type RecordChange,
  type RecordKind,
  cloudSnapshot,
  cloudRecord,
  cloudJob,
  cloudMessage,
  challenge,
  accountContract,
} from '../contract';
import {
  connectionSchema,
  gatewayIdentity,
  GatewayError,
  gatewayOrigin,
  gatewayRequest,
  deviceKeys,
  type DeviceKeys,
  type GatewayConnection,
} from './gateway';
import { type AccountCache, accountCredential, emptyCache, readCache, writeCache } from './cache';

const recordResult = z.object({ conflict: z.boolean(), record: cloudRecord.nullable() });
const terminalJob = new Set(['completed', 'failed', 'cancelled', 'interrupted']);

export class AccountSpace {
  private current: GatewayConnection | null | undefined;
  private cache: AccountCache = emptyCache();
  private online = false;
  private problem = '';
  private awaiting?: { origin: string; keys: DeviceKeys; email: string; id: string };
  private tail: Promise<unknown> = Promise.resolve();
  private refreshing?: Promise<AccountState>;

  run<T>(action: () => Promise<T> | T): Promise<T> {
    const result = this.tail.then(action);
    this.tail = result.catch(() => undefined);
    return result;
  }

  private load(): GatewayConnection | null {
    if (this.current !== undefined) return this.current;
    const data = hostPorts().secrets.read(accountCredential);
    const connection = data ? connectionSchema.parse(JSON.parse(data)) : null;
    this.cache = connection ? readCache(connection) : emptyCache();
    this.current = connection;
    return connection;
  }

  connection(): GatewayConnection {
    const connection = this.load();
    if (!connection) throw new Error('请先用邮箱登录账号空间');
    return connection;
  }

  state(): AccountState {
    const connection = this.load();
    return {
      identity: connection
        ? {
            email: connection.identity.username,
            origin: connection.origin,
            deviceId: connection.identity.deviceId,
          }
        : null,
      snapshot: this.cache.snapshot,
      pending: this.cache.records.map(({ change, conflict, error }) => ({
        change,
        ...(conflict !== undefined ? { conflict } : {}),
        ...(error ? { error } : {}),
      })),
      pendingJobs: this.cache.jobs.map(({ body, error }) => ({
        id: body.id,
        session: body.session,
        status: error ? 'failed' : 'queued',
        stage: error ? '尚未提交' : '等待联网提交',
        text: '',
        ...(error ? { error } : {}),
      })),
      lastSync: this.cache.lastSync,
      error: this.problem,
      connected: this.online,
    };
  }

  saved(): AccountCache {
    this.connection();
    return this.cache;
  }

  persist() {
    writeCache(this.connection(), this.cache);
  }

  publish() {
    const state = this.state();
    emit(accountContract, 'state', state);
    return state;
  }

  async sendCode({ origin: raw, email }: { origin: string; email: string }) {
    if (this.load()) throw new Error('请先退出当前账号');
    const origin = gatewayOrigin(raw);
    const keys =
      this.awaiting?.origin === origin && this.awaiting.email === email
        ? this.awaiting.keys
        : deviceKeys();
    const sent = await gatewayRequest(origin, '/v1/email/send', challenge, {
      email,
      publicKey: keys.publicKey,
      kind: 'desktop',
      name: 'Dela SYSU Windows',
    });
    this.awaiting = { origin, keys, email, id: sent.challengeId };
    return sent;
  }

  async verify({ challengeId, code }: { challengeId: string; code: string }) {
    const attempt = this.awaiting;
    if (this.load() || !attempt || challengeId !== attempt.id)
      throw new Error('请重新发送邮箱验证码');
    const identity = await gatewayRequest(attempt.origin, '/v1/email/verify', gatewayIdentity, {
      challengeId,
      code,
      publicKey: attempt.keys.publicKey,
    });
    if (identity.username !== attempt.email) throw new Error('验证结果与本次登录的邮箱不一致');
    const connection = { origin: attempt.origin, identity, keys: attempt.keys };
    const cache = readCache(connection);
    hostPorts().secrets.write(accountCredential, JSON.stringify(connection));
    this.current = connection;
    this.cache = cache;
    this.awaiting = undefined;
    return this.sync();
  }

  async logout(localOnly: boolean) {
    const connection = this.connection();
    if (!localOnly) {
      try {
        await gatewayRequest(connection, '/v2/devices/revoke', z.unknown(), {
          id: connection.identity.deviceId,
        });
      } catch (error) {
        if (!(error instanceof GatewayError) || error.status !== 401) throw error;
      }
    }
    hostPorts().secrets.remove(accountCredential);
    this.current = null;
    this.cache = emptyCache();
    this.awaiting = undefined;
    this.online = false;
    this.problem = '';
    return this.publish();
  }

  refresh(): Promise<AccountState> {
    this.refreshing ??= this.run(() => this.sync()).finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  queueRecord(change: RecordChange) {
    this.connection();
    if (Buffer.byteLength(JSON.stringify(change.data)) > 100000)
      throw new Error('账号记录内容不得超过 100 KB');
    const previous = this.cache.records.find(
      ({ change: saved }) => saved.id === change.id && saved.kind === change.kind,
    );
    if (previous && previous.conflict !== undefined) throw new Error('请先处理此记录的同步冲突');
    this.cache.records = this.cache.records.filter((entry) => entry !== previous);
    this.cache.records.push({
      change: {
        ...change,
        baseRevision: previous?.change.baseRevision ?? change.baseRevision,
        opId: randomUUID(),
      },
    });
    this.persist();
  }

  async resolveRecord(kind: RecordKind, id: string, keepMine: boolean) {
    this.connection();
    const record = this.cache.records.find(
      (entry) => entry.change.kind === kind && entry.change.id === id,
    );
    if (!record || record.conflict === undefined) throw new Error('冲突已处理，请刷新');
    if (keepMine) {
      record.change.baseRevision = record.conflict?.revision ?? 0;
      record.change.opId = randomUUID();
      delete record.conflict;
    } else {
      this.cache.records = this.cache.records.filter((entry) => entry !== record);
    }
    this.persist();
    return this.sync();
  }

  async sync(): Promise<AccountState> {
    const connection = this.load();
    if (!connection) return this.state();
    try {
      for (const record of [...this.cache.records]) {
        if (record.conflict !== undefined || record.error) continue;
        try {
          const result = await gatewayRequest(
            connection,
            '/v2/records',
            recordResult,
            record.change,
          );
          if (result.conflict) record.conflict = result.record;
          else {
            if (result.record) {
              const { kind, id } = result.record;
              this.cache.snapshot.records = [
                ...this.cache.snapshot.records.filter(
                  (entry) => entry.kind !== kind || entry.id !== id,
                ),
                result.record,
              ];
            }
            this.cache.records = this.cache.records.filter((entry) => entry !== record);
          }
        } catch (error) {
          if (!(error instanceof GatewayError) || ![400, 403, 404, 413].includes(error.status))
            throw error;
          record.error = error.message;
        }
        this.persist();
      }
      for (const job of [...this.cache.jobs]) {
        if (job.error) continue;
        try {
          const accepted = await gatewayRequest(connection, '/v2/jobs', cloudJob, job.body);
          this.cache.snapshot.jobs = [
            accepted,
            ...this.cache.snapshot.jobs.filter((item) => item.id !== accepted.id),
          ];
          this.cache.jobs = this.cache.jobs.filter((entry) => entry !== job);
        } catch (error) {
          if (
            !(error instanceof GatewayError) ||
            ![400, 403, 404, 409, 410, 413].includes(error.status)
          )
            throw error;
          job.error = error.message;
        }
        this.persist();
      }
      this.cache.snapshot = await gatewayRequest(connection, '/v2/snapshot', cloudSnapshot);
      this.cache.lastSync = Date.now();
      this.persist();
      this.online = true;
      this.problem = '';
    } catch (error) {
      this.online = false;
      this.problem =
        error instanceof GatewayError && error.status === 401
          ? '账号登录已失效。请退出后重新验证同一个邮箱。'
          : error instanceof Error
            ? error.message
            : '账号空间同步失败';
    }
    return this.publish();
  }

  async model(input: ModelInput) {
    await gatewayRequest(this.connection(), '/v2/models', cloudSnapshot.shape.model, input);
    return this.sync();
  }

  async startJob(input: JobInput) {
    this.connection();
    if (!this.cache.snapshot.model.configured) throw new Error('请先在账号设置配置专用模型');
    const id = randomUUID();
    this.cache.jobs = this.cache.jobs.filter(
      ({ body, error }) => !error || body.session !== input.session,
    );
    this.cache.jobs.push({ body: { ...input, id } });
    this.persist();
    const result = await this.sync();
    const job =
      result.snapshot.jobs.find((item) => item.id === id) ??
      result.pendingJobs.find((item) => item.id === id);
    if (!job) throw new Error('任务已提交，请刷新账号空间');
    return job;
  }

  async readJob(id: string) {
    const queued = this.state().pendingJobs.find((job) => job.id === id);
    if (queued) return queued;
    const job = await gatewayRequest(
      this.connection(),
      '/v2/jobs/get?' + new URLSearchParams({ id }),
      cloudJob,
    );
    if (terminalJob.has(job.status)) {
      this.cache.snapshot.jobs = this.cache.snapshot.jobs.map((item) =>
        item.id === id ? job : item,
      );
    }
    return job;
  }

  async stopJob(id: string) {
    const connection = this.connection();
    const local = this.cache.jobs.find((job) => job.body.id === id);
    try {
      await gatewayRequest(connection, '/v2/jobs/cancel', z.unknown(), { id });
    } catch (error) {
      if (!local || !(error instanceof GatewayError) || error.code !== 'JOB_NOT_FOUND') throw error;
    }
    if (local) {
      this.cache.jobs = this.cache.jobs.filter((job) => job !== local);
      this.persist();
    }
    return this.sync();
  }

  async messages({ session, before }: { session: string; before?: number }) {
    const params = new URLSearchParams({
      session,
      ...(before !== undefined ? { before: String(before) } : {}),
    });
    try {
      const messages = await gatewayRequest(
        this.connection(),
        '/v2/messages?' + params,
        z.array(cloudMessage),
      );
      if (before === undefined) {
        this.cache.messages = { ...this.cache.messages, [session]: messages };
        this.persist();
      }
      return messages;
    } catch (error) {
      const cached =
        before === undefined && Object.hasOwn(this.cache.messages, session)
          ? this.cache.messages[session]
          : undefined;
      if (cached !== undefined) return cached;
      throw error;
    }
  }
}
