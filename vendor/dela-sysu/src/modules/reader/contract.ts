import { z } from 'zod';
import { defineContract } from '../../core/protocol/contract';

export const bookId = z.string().regex(/^[a-f0-9]{64}$/);
const page = z.number().int().min(1).max(100000);
const annotation = z.object({
  id: z.uuid(),
  page,
  quote: z.string().max(12000),
  translation: z.string().max(32000),
  note: z.string().max(16000),
});
export type Annotation = z.infer<typeof annotation>;
export interface Book {
  id: string;
  title: string;
  page: number;
  updatedAt: string;
}
export interface BookState {
  book: Book;
  annotations: Annotation[];
}

export const readerContract = defineContract('reader', {
  list: { input: z.undefined(), output: z.custom<Book[]>() },
  importPdf: { input: z.undefined(), output: z.custom<Book | null>() },
  state: { input: bookId, output: z.custom<BookState>() },
  page: { input: z.object({ id: bookId, page }), output: z.undefined() },
  saveAnnotation: {
    input: z.object({
      bookId,
      annotation: annotation.refine(
        (value) => !!(value.quote.trim() || value.translation.trim() || value.note.trim()),
        '请填写批注或引用原文',
      ),
    }),
    output: z.custom<BookState>(),
  },
  removeAnnotation: { input: z.object({ bookId, id: z.uuid() }), output: z.custom<BookState>() },
  translate: { input: z.string().trim().min(1).max(12000), output: z.string() },
});

declare module '../../app/module' {
  interface NavTargets {
    reader: { bookId?: string };
  }
}
