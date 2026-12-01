// 无界面宿主端口：纯 Node 实现，手机与开发机都用这一份。
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import type {
  BundledResource,
  ClientHandle,
  Desktop,
  HostPorts,
  SecretNamespace,
} from '../../vendor/dela-sysu/src/core/ports';
import { getDatabase } from '../../vendor/dela-sysu/src/app/main/database';
import type { EventHub } from './hub';

export interface ProfilePaths {
  root: string;
  home: string;
  documents: string;
  temp: string;
}

/** SYSU 桌面版的数据目录；网关默认另开一份，避免两个进程写同一个 dela.db。 */
export function resolveProfile(): ProfilePaths {
  const home = process.env.USERPROFILE ?? homedir();
  const appData = process.env.APPDATA ?? join(home, 'AppData', 'Roaming');
  const root = process.env.DELA_MOBILE_HOME ?? join(appData, 'DelaSYSUMobile');
  mkdirSync(root, { recursive: true });
  return { root, home, documents: join(home, 'Documents'), temp: tmpdir() };
}

const bundledInRepo: Record<BundledResource, string> = {
  'dela-helper': join('vendor', 'dela-helper'),
  'remote-rg': join('.build', 'remote-rg'),
  openssh: join('vendor', 'openssh'),
};

function loadSecretKey(root: string): Buffer {
  const path = join(root, '.secret-key');
  if (existsSync(path)) {
    const key = readFileSync(path);
    if (key.length !== 32) throw new Error(`凭据密钥损坏：${path}`);
    return key;
  }
  const key = randomBytes(32);
  writeFileSync(path, key, { mode: 0o600 });
  return key;
}

function locateBash(): string {
  if (process.env.DELA_BASH) return process.env.DELA_BASH;
  for (const candidate of [
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
    '/bin/bash',
    '/usr/bin/bash',
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return 'bash';
}

/** PNG/JPEG 直接 base64；会话里的图片预览量很小，不值得为缩放引入原生依赖。 */
function previewDataUrl(source: string | Buffer): string | null {
  try {
    const bytes = typeof source === 'string' ? readFileSync(source) : source;
    if (bytes.length < 8) return null;
    const mime = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

export function createHostPorts(hub: EventHub, profile: ProfilePaths): HostPorts {
  const key = loadSecretKey(profile.root);
  const secretPath = (namespace: SecretNamespace) => join(profile.root, `${namespace}.sealed`);

  const writeSealed = (namespace: SecretNamespace, plaintext: string) => {
    const path = secretPath(namespace);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const sealed = Buffer.concat([
      iv,
      cipher.getAuthTag(),
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      if (existsSync(path)) copyFileSync(path, `${path}.bak`);
      writeFileSync(temporary, sealed, { mode: 0o600 });
      renameSync(temporary, path);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  };

  const readSealed = (namespace: SecretNamespace): string | null => {
    const path = secretPath(namespace);
    if (!existsSync(path)) return null;
    const sealed = readFileSync(path);
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
  };

  const desktop: Desktop = {
    async pickFiles() {
      return [];
    },
    async pickSavePath() {
      return null;
    },
    reveal: () => {},
    open: async () => {},
    trash: async () => {},
    sendToWindows: () => {},
  };

  return {
    paths: {
      userData: () => profile.root,
      home: () => profile.home,
      documents: () => profile.documents,
      temp: () => profile.temp,
      storage: () => join(profile.root, 'storage'),
      setStorage: () => {},
      // SYSU 把配置放在 userData/config；不注入会把内置 skills 写进上游桌面的 ~/.dela。
      configRoot: () => process.env.DELA_CONFIG_ROOT ?? join(profile.root, 'config'),
      bundled: (name) => join(process.cwd(), 'dela-sysu', bundledInRepo[name]),
      bash: locateBash,
    },
    secrets: {
      write: writeSealed,
      read: readSealed,
      remove(namespace) {
        const path = secretPath(namespace);
        if (existsSync(path)) unlinkSync(path);
      },
    },
    notifier: {
      notifyRunFinished: () => {},
      show: () => {},
    },
    broadcaster: {
      subscribe: () => {},
      send: (channel, ...args) => hub.send(channel, ...args),
    },
    imageCodec: { previewDataUrl },
    desktop,
    network: { fetch: (url, init) => fetch(url, init) },
    database: getDatabase,
    workspaceClient: (): ClientHandle | null => null,
    projects: {
      find(id) {
        const row = getDatabase()
          .prepare(
            "SELECT id, name, local_path AS path FROM workspace_entries WHERE id = ? AND kind = 'project'",
          )
          .get(id) as { id: string; name: string; path: string | null } | undefined;
        return row ? { name: row.name, path: row.path } : null;
      },
      local() {
        return getDatabase()
          .prepare(
            "SELECT id, name, local_path AS path FROM workspace_entries WHERE kind = 'project' AND local_path IS NOT NULL ORDER BY name",
          )
          .all() as { id: string; name: string; path: string }[];
      },
      remoteOf: () => null,
    },
  };
}

