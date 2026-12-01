import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { z } from 'zod';
import { hostPorts } from '../../../core/ports';
import { previewFileResponse } from '../../../modules/workspace';
import { cloudId, fileDigest, fileSize, type AccountFile } from '../contract';
import { accountKey } from './cache';
import { gatewayRequest } from './gateway';
import type { AccountSpace } from './space';

const chunkSize = 196608;
const allowedExtensions = new Set([
  'pdf',
  'docx',
  'txt',
  'md',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'webp',
]);
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const fileStart = z.object({ id: cloudId, complete: z.boolean() });
const chunk = z.object({
  id: cloudId,
  size: z.number().int().nonnegative().max(fileSize),
  sha: fileDigest,
  data: z.base64().max(262144),
});
const safeName = (name: string) => name.replace(/[<>:"/\\|?*]/g, '_').trim();

export async function uploadFile(
  space: AccountSpace,
  path: string,
  name = basename(path),
): Promise<string> {
  const connection = space.connection();
  if (!allowedExtensions.has(extname(name).slice(1).toLowerCase()) || name.length > 200)
    throw new Error('仅支持 PDF、DOCX、TXT、Markdown、CSV 和常见图片格式');
  const file = await stat(path);
  if (!file.isFile() || file.size <= 0 || file.size > fileSize)
    throw new Error('请选择 30 MB 以内的非空文件');
  const bytes = await readFile(path);
  if (bytes.length !== file.size) throw new Error('文件已改变，请重新选择');
  const sha = hash(bytes);
  const uploads = space.saved().uploads;
  const opId = uploads[sha] ?? randomUUID();
  uploads[sha] = opId;
  space.persist();
  const upload = await gatewayRequest(connection, '/v2/files/start', fileStart, {
    opId,
    name,
    size: bytes.length,
    sha,
  });
  if (!upload.complete) {
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      await gatewayRequest(connection, '/v2/files/chunk', z.unknown(), {
        id: upload.id,
        offset,
        data: bytes.subarray(offset, offset + chunkSize).toString('base64'),
      });
    }
    await gatewayRequest(connection, '/v2/files/complete', z.object({ id: cloudId }), {
      id: upload.id,
    });
  }
  delete uploads[sha];
  space.persist();
  return upload.id;
}

function chooseFile(space: AccountSpace, id: string): AccountFile {
  const file = space.saved().snapshot.files.find((item) => item.id === id);
  if (!file) throw new Error('账号资料不存在，请刷新');
  return file;
}

function pdfPath(space: AccountSpace, file: AccountFile) {
  return join(
    hostPorts().paths.userData(),
    'account-pdf-cache',
    accountKey(space.connection()),
    file.sha + '.pdf',
  );
}

async function downloadBytes(space: AccountSpace, file: AccountFile): Promise<Buffer> {
  const connection = space.connection();
  const bytes = Buffer.alloc(file.size);
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const params = new URLSearchParams({ id: file.id, offset: String(offset) });
    const result = await gatewayRequest(connection, '/v2/files/read?' + params, chunk);
    const part = Buffer.from(result.data, 'base64');
    if (
      result.id !== file.id ||
      result.size !== file.size ||
      result.sha !== file.sha ||
      part.byteLength !== Math.min(chunkSize, file.size - offset)
    )
      throw new Error('资料分块校验失败');
    part.copy(bytes, offset);
  }
  if (hash(bytes) !== file.sha) throw new Error('下载文件的 SHA256 与服务器记录不一致');
  return bytes;
}

async function openPdf(space: AccountSpace, id: string) {
  const file = chooseFile(space, id);
  if (file.mime !== 'application/pdf') throw new Error('版式预览仅对 PDF 开放');
  const path = pdfPath(space, file);
  const existing = await readFile(path).catch(() => null);
  if (!existing || existing.length !== file.size || hash(existing) !== file.sha) {
    const bytes = await downloadBytes(space, file);
    await mkdir(dirname(path), { recursive: true });
    const temp = path + '.' + randomUUID() + '.part';
    try {
      await writeFile(temp, bytes, { flag: 'wx' });
      await rename(temp, path);
    } finally {
      await rm(temp, { force: true });
    }
  }
  return `dela-resource://account-pdf/${accountKey(space.connection())}/${encodeURIComponent(id)}`;
}

async function exportFile(space: AccountSpace, id: string) {
  const file = chooseFile(space, id);
  const name = safeName(file.name);
  const { desktop, workspaceClient } = hostPorts();
  const path = await desktop.pickSavePath(workspaceClient(), {
    title: '保存账号资料',
    defaultPath: name,
    extension: extname(name).slice(1) || 'bin',
  });
  if (!path) return false;
  await writeFile(path, await downloadBytes(space, file));
  return true;
}

async function exportAnnotations(space: AccountSpace, id: string) {
  const file = chooseFile(space, id);
  const annotations = space
    .saved()
    .snapshot.records.filter(
      (item) => item.kind === 'annotation' && !item.deleted && item.data.fileId === id,
    );
  const out = [
    `# ${file.name}`,
    ...annotations.map(({ data }) =>
      [
        `## 第 ${data.page} 页`,
        typeof data.quote === 'string' ? data.quote : '',
        typeof data.translation === 'string' ? data.translation : '',
        typeof data.note === 'string' ? data.note : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    ),
  ].join('\n\n');
  const { desktop, workspaceClient } = hostPorts();
  const path = await desktop.pickSavePath(workspaceClient(), {
    title: '导出文献批注',
    defaultPath: safeName(file.name) + ' 批注.md',
    extension: 'md',
  });
  if (!path) return false;
  await writeFile(path, out, 'utf8');
  return true;
}

export function fileHandlers(space: AccountSpace) {
  return {
    openPdf: (id: string) => space.run(() => openPdf(space, id)),
    exportFile: (id: string) => space.run(() => exportFile(space, id)),
    exportAnnotations: (id: string) => space.run(() => exportAnnotations(space, id)),
    importFiles: () =>
      space.run(async () => {
        space.connection();
        const { desktop, workspaceClient } = hostPorts();
        const owner = workspaceClient();
        if (!owner) return [];
        const paths = await desktop.pickFiles(owner);
        const ids: string[] = [];
        try {
          for (const path of paths) ids.push(await uploadFile(space, path));
        } finally {
          if (paths.length) await space.sync();
        }
        return ids;
      }),
  };
}

export async function accountPdf(space: AccountSpace, request: Request, url: URL) {
  try {
    const [key, id] = url.pathname.slice(1).split('/').map(decodeURIComponent);
    const connection = space.connection();
    if (key !== accountKey(connection)) return new Response(null, { status: 404 });
    const file = chooseFile(space, cloudId.parse(id));
    if (file.mime !== 'application/pdf') return new Response(null, { status: 404 });
    return await previewFileResponse(pdfPath(space, file), request);
  } catch {
    return new Response(null, { status: 404 });
  }
}
