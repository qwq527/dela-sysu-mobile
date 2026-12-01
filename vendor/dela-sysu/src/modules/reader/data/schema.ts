import type { Schema } from '../../../core/ports';

export const readerSchema: Schema = {
  tables: [
    `CREATE TABLE IF NOT EXISTS reader_books (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      page INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS reader_annotations (
      book_id TEXT NOT NULL REFERENCES reader_books(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      page INTEGER NOT NULL,
      quote TEXT NOT NULL,
      translation TEXT NOT NULL,
      note TEXT NOT NULL,
      PRIMARY KEY (book_id, id)
    )`,
  ],
};
