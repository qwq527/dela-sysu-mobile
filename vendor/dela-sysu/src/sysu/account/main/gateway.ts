import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { z } from 'zod';
import { hostPorts } from '../../../core/ports';
import { accountEmail } from '../contract';

export const gatewayIdentity = z.object({
  username: accountEmail,
  deviceId: z.uuid(),
  accountId: z.uuid(),
  token: z.string().regex(/^[0-9a-f]{64}$/),
});
const keysSchema = z.object({ privateKey: z.base64(), publicKey: z.base64() });
export const connectionSchema = z.object({
  identity: gatewayIdentity,
  keys: keysSchema,
  origin: z.string(),
});
export type GatewayConnection = z.infer<typeof connectionSchema>;
export type DeviceKeys = z.infer<typeof keysSchema>;

export function deviceKeys(): DeviceKeys {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
    publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
}

export function gatewayOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('请输入账号空间的 HTTPS 地址');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    url.pathname !== '/'
  )
    throw new Error('请输入带端口或域名的 HTTPS 地址。本机测试可使用 127.0.0.1。');
  return url.origin;
}

export class GatewayError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

export async function gatewayRequest<T>(
  destination: string | GatewayConnection,
  path: string,
  schema: z.ZodType<T>,
  input?: Record<string, unknown>,
): Promise<T> {
  const origin = typeof destination === 'string' ? destination : destination.origin;
  const url = new URL(path, origin);
  if (url.origin !== origin) throw new Error('账号空间请求地址与登录服务器不同');
  const method = input ? 'POST' : 'GET';
  const body = input ? JSON.stringify(input) : '';
  const headers = new Headers({ accept: 'application/json' });
  if (input) headers.set('content-type', 'application/json');
  if (typeof destination !== 'string') {
    const time = String(Date.now());
    const nonce = randomUUID();
    const digest = createHash('sha256').update(body).digest('hex');
    const proof = [method, url.pathname + url.search, time, nonce, digest].join('\n');
    headers.set('authorization', 'Bearer ' + destination.identity.token);
    headers.set('x-dela-ts', time);
    headers.set('x-dela-nonce', nonce);
    headers.set(
      'x-dela-signature',
      sign('sha256', Buffer.from(proof), {
        key: Buffer.from(destination.keys.privateKey, 'base64'),
        format: 'der',
        type: 'pkcs8',
      }).toString('base64'),
    );
  }
  const response = await hostPorts().network.fetch(url.href, {
    method,
    headers,
    redirect: 'error',
    ...(body ? { body } : {}),
    signal: AbortSignal.timeout(path === '/v2/files/complete' ? 65000 : 30000),
  });
  const envelope = z
    .object({
      success: z.boolean(),
      data: z.unknown().optional(),
      error: z.object({ message: z.string(), code: z.string().optional() }).nullish(),
    })
    .safeParse(await response.json().catch(() => null));
  if (!envelope.success || !response.ok || !envelope.data.success) {
    const detail = envelope.success ? envelope.data.error : null;
    throw new GatewayError(
      detail?.message ?? `账号服务响应错误（HTTP ${response.status}）`,
      response.status,
      detail?.code,
    );
  }
  return schema.parse(envelope.data.data);
}
