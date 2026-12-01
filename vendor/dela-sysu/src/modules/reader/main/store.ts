import { createHash, randomUUID } from 'node:crypto';
import { open, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { hostPorts } from '../../../core/ports';
import type { Annotation, Book, BookState } from '../contract';

const libraryPath = () => join(hostPorts().paths.userData(), 'reading-library', 'pdf');
const bookColumns = 'id, title, page, updated_at AS updatedAt';
const pdfLimit = 64 * 1024 * 1024;

export function bookPath(id: string): string {
  return join(libraryPath(), `${id}.pdf`);
}

export function bookOf(id: string): Book | undefined {
  return hostPorts()
    .database()
    .prepare(`SELECT ${bookColumns} FROM reader_books WHERE id=?`)
    .get(id) as Book | undefined;
}

export function listBooks(): Book[] {
  return hostPorts()
    .database()
    .prepare(`SELECT ${bookColumns} FROM reader_books ORDER BY updated_at DESC`)
    .all() as Book[];
}

export async function importBook(): Promise<Book | null> {
  const { desktop, workspaceClient, database } = hostPorts();
  const owner = workspaceClient();
  if (!owner) return null;
  const files = await desktop.pickFiles(owner);
  if (!files.length) return null;
  if (files.length !== 1) throw new Error('每次请选择一份 PDF');
  const source = files[0]!;
  const file = await open(source, 'r');
  let bytes: Buffer;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 5 || stat.size > pdfLimit)
      throw new Error('请选择 64 MB 以内的 PDF 文件');
    bytes = Buffer.alloc(stat.size);
    const { bytesRead } = await file.read(bytes, 0, stat.size, 0);
    if (bytesRead !== stat.size || (await file.stat()).size !== stat.size)
      throw new Error('PDF 正在被修改，请保存文件后重试');
  } finally {
    await file.close();
  }
  if (bytes.subarray(0, 1024).indexOf('%PDF-') < 0) throw new Error('所选文件不是 PDF');
  const id = createHash('sha256').update(bytes).digest('hex');
  const temporary = join(libraryPath(), `${randomUUID()}.tmp`);
  await mkdir(libraryPath(), { recursive: true });
  try {
    await writeFile(temporary, bytes, { flag: 'wx' });
    await rename(temporary, bookPath(id));
  } finally {
    await rm(temporary, { force: true });
  }
  database()
    .prepare('INSERT OR IGNORE INTO reader_books (id, title, updated_at) VALUES (?, ?, ?)')
    .run(id, basename(source).replace(/\.pdf$/i, ''), new Date().toISOString());
  return bookOf(id)!;
}

export function readBook(id: string): BookState {
  const book = bookOf(id);
  if (!book) throw new Error('文献已不在书架中');
  const annotations = hostPorts()
    .database()
    .prepare(
      'SELECT id, page, quote, translation, note FROM reader_annotations WHERE book_id=? ORDER BY page, rowid',
    )
    .all(id) as Annotation[];
  return { book, annotations };
}

export function recordPage({ id, page }: { id: string; page: number }): undefined {
  hostPorts()
    .database()
    .prepare('UPDATE reader_books SET page=?, updated_at=? WHERE id=? AND page<>?')
    .run(page, new Date().toISOString(), id, page);
  return undefined;
}

export function saveAnnotation({ bookId, annotation }: { bookId: string; annotation: Annotation }) {
  const { id, page, quote, translation, note } = annotation;
  hostPorts()
    .database()
    .prepare(
      `INSERT INTO reader_annotations (book_id, id, page, quote, translation, note) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (book_id, id) DO UPDATE SET page=excluded.page, quote=excluded.quote, translation=excluded.translation, note=excluded.note`,
    )
    .run(bookId, id, page, quote, translation, note);
  return readBook(bookId);
}

export function removeAnnotation({ bookId, id }: { bookId: string; id: string }) {
  hostPorts()
    .database()
    .prepare('DELETE FROM reader_annotations WHERE book_id=? AND id=?')
    .run(bookId, id);
  return readBook(bookId);
}
