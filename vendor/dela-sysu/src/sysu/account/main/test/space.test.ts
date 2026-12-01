import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { provideTestHostPorts } from '../../../../core/test/host-mock';
import { AccountSpace } from '../space';

it('retains an offline change across restart and preserves it until its conflict is resolved', async () => {
  const local = new Map<string, string>();
  const origin = 'http://127.0.0.1:8790';
  let offline = false;
  const sent = vi.fn<(input: { opId: string; baseRevision: number }) => void>();
  const challengeId = randomUUID();
  const email = 'fixture@mail2.sysu.edu.cn';
  const id = randomUUID();
  let record = {
    id,
    kind: 'note',
    revision: 1,
    deleted: false,
    data: { title: 'Remote version' },
    updated: 1,
  };
  const snapshot = () => ({
    records: [
      record,
      { id: randomUUID(), kind: 'session', revision: 1, deleted: false, data: {}, updated: 1 },
    ],
    files: [],
    jobs: [],
    devices: [],
    model: { configured: false },
    serverTime: 1,
  });
  provideTestHostPorts({
    secrets: {
      read: (name) => local.get(name) ?? null,
      write: (name, value) => {
        local.set(name, value);
      },
      remove: (name) => {
        local.delete(name);
      },
    },
    network: {
      async fetch(url, init) {
        if (offline) throw new Error('offline fixture');
        const success = (data: unknown) => Response.json({ success: true, data, error: null });
        expect(new URL(url).origin).toBe(origin);
        switch (new URL(url).pathname) {
          case '/v1/email/send':
            return success({ challengeId, expiresIn: 600, retryAfter: 60 });
          case '/v1/email/verify':
            return success({
              username: email,
              token: 'a'.repeat(64),
              deviceId: randomUUID(),
              accountId: randomUUID(),
            });
          case '/v2/records': {
            const input = JSON.parse(String(init?.body));
            sent(input);
            if (input.baseRevision !== record.revision) return success({ conflict: true, record });
            record = { ...record, data: input.data, revision: record.revision + 1 };
            return success({ conflict: false, record });
          }
          case '/v2/snapshot':
            return success(snapshot());
          default:
            throw new Error('Unexpected gateway route');
        }
      },
    },
  });
  let account = new AccountSpace();
  await account.sendCode({ origin, email });
  expect((await account.verify({ challengeId, code: '123456' })).connected).toBe(true);
  offline = true;
  account.queueRecord({
    id,
    kind: 'note',
    data: { title: 'Offline edit' },
    baseRevision: 1,
    deleted: false,
  });
  expect((await account.sync()).connected).toBe(false);
  account = new AccountSpace();
  expect(account.state().pending[0]?.change.data.title).toBe('Offline edit');
  offline = false;
  record = { ...record, revision: 2 };
  expect((await account.sync()).pending[0]?.conflict?.revision).toBe(2);
  await account.sync();
  expect(sent).toHaveBeenCalledTimes(1);
  const resolved = await account.resolveRecord('note', id, true);
  expect(resolved.pending).toHaveLength(0);
  expect(resolved.snapshot.records[0]?.data.title).toBe('Offline edit');
  expect(sent.mock.calls[1]?.[0].opId).not.toBe(sent.mock.calls[0]?.[0].opId);
});
