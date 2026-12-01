// better-sqlite3 的兼容层：用 Node 24 内置的 node:sqlite 实现同一套同步 API。
// 这样手机运行时不再需要 linux-arm64 的原生模块，网关只依赖 Node 本身。
import { DatabaseSync, type StatementSync } from 'node:sqlite';

type Params = unknown[];
type Row = Record<string, unknown>;

class Statement {
  constructor(
    private readonly stmt: StatementSync,
    private readonly pluckMode = false,
  ) {}

  get sourceSQL(): string {
    return (this.stmt as unknown as { sourceSQL?: string }).sourceSQL ?? '';
  }

  pluck() {
    return new Statement(this.stmt, true);
  }

  raw() {
    return this;
  }

  get(...params: Params): unknown {
    const row = this.stmt.get(...(normalize(params) as never[])) as Row | undefined;
    return this.pluckMode ? (row ? Object.values(row)[0] : undefined) : row;
  }

  all(...params: Params): unknown[] {
    const rows = this.stmt.all(...(normalize(params) as never[])) as Row[];
    return this.pluckMode ? rows.map((row) => Object.values(row)[0]) : rows;
  }

  run(...params: Params) {
    const result = this.stmt.run(...(normalize(params) as never[]));
    return {
      changes: Number(result.changes),
      lastInsertRowid: Number(result.lastInsertRowid),
    };
  }

  iterate(...params: Params) {
    const iterator = this.stmt.iterate(...(normalize(params) as never[]));
    if (!this.pluckMode) return iterator;
    return (function* plucked() {
      for (const row of iterator) yield Object.values(row as Row)[0];
    })();
  }
}

function normalize(params: Params): Params {
  return params.map((value) => {
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (value === undefined) return null;
    return value;
  });
}

export default class Database {
  private readonly raw: DatabaseSync;
  private depth = 0;

  constructor(filename: string, options?: { readonly?: boolean; fileMustExist?: boolean }) {
    this.raw = new DatabaseSync(filename, {
      readOnly: options?.readonly ?? false,
    });
  }

  get open(): boolean {
    return this.raw.isOpen;
  }

  get inTransaction(): boolean {
    return this.depth > 0;
  }

  pragma(source: string, options?: { simple?: boolean }): unknown {
    const rows = this.raw.prepare(`PRAGMA ${source}`).all() as Row[];
    if (!options?.simple) return rows;
    if (rows.length === 0) return undefined;
    const values = Object.values(rows[0]);
    return values.length ? values[0] : undefined;
  }

  exec(sql: string): this {
    this.raw.exec(sql);
    return this;
  }

  prepare(sql: string): Statement {
    return new Statement(this.raw.prepare(sql));
  }

  transaction<T extends (...args: never[]) => unknown>(fn: T): T {
    const run = (...args: never[]) => {
      const savepoint = `dela_sp_${this.depth}`;
      if (this.depth === 0) this.raw.exec('BEGIN');
      else this.raw.exec(`SAVEPOINT ${savepoint}`);
      this.depth++;
      try {
        const result = fn(...args);
        this.depth--;
        if (this.depth === 0) this.raw.exec('COMMIT');
        else this.raw.exec(`RELEASE ${savepoint}`);
        return result;
      } catch (error) {
        this.depth--;
        if (this.depth === 0) this.raw.exec('ROLLBACK');
        else this.raw.exec(`ROLLBACK TO ${savepoint}`);
        throw error;
      }
    };
    return run as unknown as T;
  }

  close(): void {
    this.raw.close();
  }
}
