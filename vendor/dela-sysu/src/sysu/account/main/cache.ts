import { createHash } from 'node:crypto';
import { z } from 'zod';
import { hostPorts } from '../../../core/ports';
import {
  cloudMessage,
  cloudRecord,
  cloudSnapshot,
  jobInput,
  recordChange,
  cloudId,
} from '../contract';
import type { GatewayConnection } from './gateway';

export const accountCredential = 'sysu-account-credentials';
const pendingRecord = z.object({
  change: recordChange.extend({ opId: cloudId }),
  conflict: cloudRecord.nullish(),
  error: z.string().optional(),
});
const queuedJob = z.object({
  body: jobInput.extend({ id: cloudId }),
  error: z.string().optional(),
});
const cacheSchema = z.object({
  snapshot: cloudSnapshot,
  records: z.array(pendingRecord),
  jobs: z.array(queuedJob),
  messages: z.record(z.string(), z.array(cloudMessage)),
  uploads: z.record(z.string(), cloudId),
  lastSync: z.number(),
});
export type AccountCache = z.infer<typeof cacheSchema>;

export function accountKey(connection: GatewayConnection): string {
  return createHash('sha256')
    .update(JSON.stringify([connection.origin, connection.identity.accountId]))
    .digest('hex');
}

export function emptyCache(): AccountCache {
  return {
    snapshot: {
      records: [],
      files: [],
      jobs: [],
      devices: [],
      model: { configured: false },
      serverTime: 0,
    },
    records: [],
    jobs: [],
    messages: {},
    uploads: {},
    lastSync: 0,
  };
}

export function readCache(connection: GatewayConnection): AccountCache {
  const raw = hostPorts().secrets.read('sysu-account-cache-' + accountKey(connection));
  return raw ? cacheSchema.parse(JSON.parse(raw)) : emptyCache();
}

export function writeCache(connection: GatewayConnection, cache: AccountCache): void {
  hostPorts().secrets.write('sysu-account-cache-' + accountKey(connection), JSON.stringify(cache));
}
