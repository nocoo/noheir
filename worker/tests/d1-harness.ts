import { Database, type SQLQueryBindings } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";

export interface D1Harness {
  sqlite: Database;
  d1: D1Database;
  close: () => void;
}

export function createD1Harness(seedUsers = true): D1Harness {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");

  const dir = new URL("../db/migrations/", import.meta.url);
  for (const name of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(new URL(name, dir), "utf8"));
  }

  if (seedUsers) {
    sqlite.exec(
      "INSERT INTO users(id,email,provider_account_id) VALUES('owner','owner@test','google-owner'),('other','other@test','google-other')",
    );
  }

  const statement = (sql: string, values: unknown[] = []): D1PreparedStatement => {
    const params = values as SQLQueryBindings[];
    const execute = () => {
      const stmt = sqlite.prepare(sql);
      const isReader = stmt.columnNames.length > 0;
      const results = isReader ? stmt.all(...params) : [];
      const changes = isReader ? 0 : stmt.run(...params).changes;
      return { success: true, results, meta: { changes } };
    };
    return {
      bind: (...next: unknown[]) => statement(sql, next),
      all: async () => execute(),
      run: async () => execute(),
      first: async (column?: string) => {
        const row = sqlite.prepare(sql).get(...params) as Record<string, unknown> | null;
        return (column ? row?.[column] : row) ?? null;
      },
      raw: async () => sqlite.prepare(sql).values(...params),
      _execute: execute,
      _sql: sql,
    } as unknown as D1PreparedStatement;
  };

  const d1 = {
    prepare: statement,
    batch: async (statements: D1PreparedStatement[]) =>
      sqlite.transaction(() =>
        statements.map((s) => (s as unknown as { _execute: () => unknown })._execute()),
      )(),
  } as D1Database;

  return { sqlite, d1, close: () => sqlite.close() };
}
