import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

export interface RawSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
}

interface InternalStatement {
  readonly __sql: string;
  readonly __params: unknown[];
  bind(...nextParams: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(col?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface TestD1Handle {
  d1: D1Database;
  rawDb: RawSqliteDatabase;
  applyMigrations(upToPrefix?: string): string[];
}

/**
 * Real in-memory SQLite database wrapped in the Cloudflare D1 interface:
 * - Enforces `PRAGMA foreign_keys = ON` (matching Cloudflare D1)
 * - Supports `.prepare()`, `.exec()`, and transactional `.batch()` (`BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`)
 * - Exposes `rawDb` for `EXPLAIN QUERY PLAN` assertions and phased migration testing.
 */
export function createSqliteTestD1(opts: { applyAllMigrations?: boolean } = {}): TestD1Handle {
  const req = createRequire(import.meta.url);
  const { DatabaseSync } = req("node:sqlite") as {
    DatabaseSync: new (filename: string) => RawSqliteDatabase;
  };

  const rawDb = new DatabaseSync(":memory:");
  rawDb.exec("PRAGMA foreign_keys = ON;");

  const migrationsDir = path.resolve(__dirname, "../../migrations");
  const applied = new Set<string>();

  function applyMigrations(upToPrefix?: string): string[] {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    const newlyApplied: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      if (upToPrefix && file.slice(0, upToPrefix.length) > upToPrefix) break;
      rawDb.exec(fs.readFileSync(path.join(migrationsDir, file), "utf8"));
      applied.add(file);
      newlyApplied.push(file);
    }
    return newlyApplied;
  }

  if (opts.applyAllMigrations !== false) {
    applyMigrations();
  }

  function executeStatementSync(sql: string, params: unknown[]) {
    const trimmed = sql.trimStart();
    const isSelectLike =
      /^SELECT\b/i.test(trimmed) ||
      /^WITH\b/i.test(trimmed) ||
      /^PRAGMA\b/i.test(trimmed) ||
      /^EXPLAIN\b/i.test(trimmed) ||
      /\bRETURNING\b/i.test(trimmed);

    if (isSelectLike) {
      const results = rawDb.prepare(sql).all(...params);
      return {
        results,
        success: true,
        meta: { changes: 0, last_row_id: 0 },
      };
    }

    const info = rawDb.prepare(sql).run(...params);
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
      },
    };
  }

  function wrapStatement(sql: string, params: unknown[] = []): InternalStatement {
    return {
      __sql: sql,
      __params: params,
      bind(...nextParams: unknown[]) {
        return wrapStatement(sql, nextParams) as unknown as D1PreparedStatement;
      },
      async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
        const row = rawDb.prepare(sql).get(...params);
        if (!row) return null;
        if (col) return (row[col] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>() {
        const results = rawDb.prepare(sql).all(...params) as T[];
        return { results, success: true, meta: {} } as D1Result<T>;
      },
      async run<T = Record<string, unknown>>() {
        const info = rawDb.prepare(sql).run(...params);
        return {
          results: [] as T[],
          success: true,
          meta: {
            changes: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
          },
        } as unknown as D1Result<T>;
      },
    };
  }

  const d1 = {
    prepare(sql: string) {
      return wrapStatement(sql);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      rawDb.exec("BEGIN IMMEDIATE");
      try {
        const out: D1Result<T>[] = [];
        for (const stmt of statements) {
          const internal = stmt as unknown as InternalStatement;
          out.push(
            executeStatementSync(internal.__sql, internal.__params) as unknown as D1Result<T>
          );
        }
        rawDb.exec("COMMIT");
        return out;
      } catch (err) {
        try {
          rawDb.exec("ROLLBACK");
        } catch {
          // ignore if already rolled back
        }
        throw err;
      }
    },
    async exec(query: string) {
      rawDb.exec(query);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { d1, rawDb, applyMigrations };
}
