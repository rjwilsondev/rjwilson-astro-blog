import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

type SqlValue = string | number | null;

interface StatementSync {
  run(...params: SqlValue[]): { changes: number };
  all(...params: SqlValue[]): Record<string, unknown>[];
  get(...params: SqlValue[]): Record<string, unknown> | undefined;
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): StatementSync;
}

const databaseCtor = DatabaseSync as unknown as new (
  path: string,
) => SqliteDatabase;

export class SqliteD1 {
  readonly batchCalls: number[] = [];
  private readonly db: SqliteDatabase;

  constructor() {
    this.db = new databaseCtor(":memory:");
    this.db.exec(
      readFileSync(
        new URL("../migrations/0400_post_views.sql", import.meta.url),
        "utf8",
      ),
    );
  }

  asBinding(): D1Database {
    return this as unknown as D1Database;
  }

  tableCount(table: "post_views" | "post_view_uniques_daily"): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get();
    return Number(row?.n ?? 0);
  }

  prepare(sql: string): SqliteStatement {
    return new SqliteStatement(this.db, sql);
  }

  async batch<T>(statements: SqliteStatement[]): Promise<D1Result<T>[]> {
    this.batchCalls.push(statements.length);
    this.db.exec("BEGIN");
    try {
      const results = statements.map((statement) => statement.execute<T>());
      this.db.exec("COMMIT");
      return results;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

class SqliteStatement {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly sql: string,
    private readonly params: SqlValue[] = [],
  ) {}

  bind(...values: unknown[]): SqliteStatement {
    const params = values.map((value): SqlValue => {
      if (typeof value === "string" || typeof value === "number") return value;
      if (value == null) return null;
      return String(value);
    });
    return new SqliteStatement(this.db, this.sql, params);
  }

  async first<T>(): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params);
    return (row as T | undefined) ?? null;
  }

  async all<T>(): Promise<D1Result<T>> {
    return result(this.db.prepare(this.sql).all(...this.params) as T[], 0);
  }

  async run<T>(): Promise<D1Result<T>> {
    return this.execute<T>();
  }

  execute<T>(): D1Result<T> {
    const statement = this.db.prepare(this.sql);
    if (returnsRows(this.sql)) {
      const rows = statement.all(...this.params) as T[];
      return result(rows, 0);
    }
    const info = statement.run(...this.params);
    return result<T>([], info.changes);
  }
}

function returnsRows(sql: string): boolean {
  return /\breturning\b/i.test(sql) || /^\s*(select|with)\b/i.test(sql);
}

function result<T>(results: T[], changes: number): D1Result<T> {
  return {
    success: true,
    results,
    meta: {
      duration: 0,
      size_after: 0,
      rows_read: results.length,
      rows_written: changes,
      last_row_id: 0,
      changed_db: changes > 0,
      changes,
    },
  };
}
