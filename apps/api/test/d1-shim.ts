// @ts-nocheck
// Node's sqlite types are not part of the Worker compilation. This file is the
// test double for D1 and is executed by Vitest, which runs in Node.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const emptyMeta = {
  duration: 0,
  size_after: 0,
  rows_read: 0,
  rows_written: 0,
  last_row_id: 0,
  changed_db: true,
  changes: 0,
};

class SqliteStatement {
  private params = [];

  constructor(
    private readonly db,
    private readonly sql,
  ) {}

  bind(...values) {
    this.params = values;
    return this;
  }

  first() {
    const row = this.db.prepare(this.sql).get(...this.params);
    return Promise.resolve(row ?? null);
  }

  all() {
    const results = this.db.prepare(this.sql).all(...this.params);
    return Promise.resolve({ results, success: true, meta: { ...emptyMeta } });
  }

  run() {
    const info = this.db.prepare(this.sql).run(...this.params);
    return Promise.resolve({
      results: [],
      success: true,
      meta: { ...emptyMeta, changes: Number(info.changes) },
    });
  }
}

class SqliteD1 {
  constructor(private readonly db) {}

  prepare(query) {
    return new SqliteStatement(this.db, query);
  }
}

/** Applies the contact migration to an in-memory SQLite database. */
export function createContactTestDatabase(): D1Database {
  const db = new DatabaseSync(":memory:");
  const sql = readFileSync(
    new URL("../migrations/0200_contact_submissions.sql", import.meta.url),
    "utf8",
  );
  db.exec(sql);
  return new SqliteD1(db) as unknown as D1Database;
}
