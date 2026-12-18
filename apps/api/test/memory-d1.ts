import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));

interface BoundStatement {
  sql: string;
  values: unknown[];
  run(): D1Result;
}

/**
 * D1 stand-in backed by Node's SQLite. `batch()` is one transaction, which
 * is what the reaction toggle relies on for the row plus the rollup.
 */
export class MemoryD1Database {
  readonly sqlite = new DatabaseSync(":memory:");
  batchCalls = 0;

  constructor() {
    const files = readdirSync(migrationsDir)
      .filter((name) => name.endsWith(".sql"))
      .sort();
    for (const name of files) {
      this.sqlite.exec(readFileSync(path.join(migrationsDir, name), "utf8"));
    }
  }

  prepare(query: string): D1PreparedStatement {
    const statement: BoundStatement = {
      sql: query,
      values: [],
      run: () => this.execute(statement),
    };
    const prepared = {
      bind: (...values: unknown[]) => {
        statement.values = values;
        return prepared;
      },
      first: async <T>(colName?: string): Promise<T | null> => {
        const result = statement.run();
        const row = result.results[0] as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      run: async () => statement.run(),
      all: async () => statement.run(),
      raw: async () => {
        const result = statement.run();
        return result.results.map((row) =>
          Object.values(row as Record<string, unknown>),
        );
      },
    };
    return prepared as D1PreparedStatement;
  }

  async batch<T = unknown>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    this.batchCalls += 1;
    this.sqlite.exec("BEGIN");
    const results: D1Result<T>[] = [];
    try {
      for (const statement of statements) {
        const executed = await (
          statement as unknown as { run: () => Promise<D1Result<T>> }
        ).run();
        results.push(executed);
      }
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(query: string): Promise<D1ExecResult> {
    this.sqlite.exec(query);
    return { count: 0, duration: 0 };
  }

  private execute(statement: BoundStatement): D1Result {
    const prepared = this.sqlite.prepare(statement.sql);
    const select = /^\s*select\b/i.test(statement.sql);
    if (select) {
      const rows = prepared.all(...statement.values) as Record<
        string,
        unknown
      >[];
      return result(rows, 0);
    }
    const info = prepared.run(...statement.values);
    return result([], Number(info.changes));
  }
}

export function createMemoryD1(): D1Database & MemoryD1Database {
  return new MemoryD1Database() as D1Database & MemoryD1Database;
}

function result(rows: Record<string, unknown>[], changes: number): D1Result {
  return {
    success: true,
    results: rows,
    meta: {
      duration: 0,
      size_after: 0,
      rows_read: rows.length,
      rows_written: changes,
      last_row_id: 0,
      changed_db: changes > 0,
      changes,
    },
  };
}
