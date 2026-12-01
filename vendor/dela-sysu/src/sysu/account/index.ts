import { z } from 'zod';
import { defineModule } from '../../app/module';
import { registerSecretLabel } from '../../core/ports';
import { implement } from '../../core/protocol/contract';
import { registerPreviewHost } from '../../modules/workspace';
import { excludeFromBackup } from '../../modules/settings';
import { accountContract, cloudFileText, searchResult } from './contract';
import { accountCredential } from './main/cache';
import { accountPdf, fileHandlers } from './main/files';
import { gatewayRequest } from './main/gateway';
import { AccountSpace } from './main/space';
import { transferLocal, transferPreview } from './main/transfer';

const space = new AccountSpace();
const syncInterval = 30000;

export const sysuAccountModule = defineModule({
  id: 'sysu-account',
  ipc: implement(accountContract, {
    state: () => space.state(),
    sync: () => space.refresh(),
    sendCode: (input) => space.run(() => space.sendCode(input)),
    verify: (input) => space.run(() => space.verify(input)),
    logout: ({ localOnly }) => space.run(() => space.logout(localOnly)),
    revoke: (id) =>
      space.run(async () => {
        if (space.connection().identity.deviceId === id) return space.logout(false);
        await gatewayRequest(space.connection(), '/v2/devices/revoke', z.unknown(), { id });
        return space.sync();
      }),
    saveRecord: (input) =>
      space.run(() => {
        space.queueRecord(input);
        return space.sync();
      }),
    resolveRecord: ({ kind, id, keepMine }) =>
      space.run(() => space.resolveRecord(kind, id, keepMine)),
    saveModel: (input) => space.run(() => space.model(input)),
    startJob: (input) => space.run(() => space.startJob(input)),
    readJob: (id) => space.run(() => space.readJob(id)),
    stopJob: (id) => space.run(() => space.stopJob(id)),
    approveJob: (input) =>
      space.run(async () => {
        await gatewayRequest(space.connection(), '/v2/jobs/approve', z.unknown(), input);
        return space.sync();
      }),
    messages: (input) => space.run(() => space.messages(input)),
    ...fileHandlers(space),
    fileText: ({ id, page }) =>
      space.run(() =>
        gatewayRequest(
          space.connection(),
          '/v2/files/text?' + new URLSearchParams({ id, page: String(page) }),
          cloudFileText,
        ),
      ),
    searchFiles: ({ id, q }) =>
      space.run(() =>
        gatewayRequest(
          space.connection(),
          '/v2/files/search?' + new URLSearchParams({ q, ...(id ? { id } : {}) }),
          z.array(searchResult),
        ),
      ),
    deleteFile: (id) =>
      space.run(async () => {
        await gatewayRequest(space.connection(), '/v2/files/delete', z.unknown(), { id });
        return space.sync();
      }),
    transferPreview,
    transfer: (input) => space.run(() => transferLocal(space, input)),
  }),
  register() {
    registerSecretLabel(accountCredential, '账号空间登录信息');
    excludeFromBackup('account-pdf-cache');
    registerPreviewHost('account-pdf', (request, url) => accountPdf(space, request, url));
  },
  start() {
    const tick = () => {
      void space.refresh().catch(() => undefined);
    };
    tick();
    const timer = setInterval(tick, syncInterval);
    return () => clearInterval(timer);
  },
});
