// Minimal D1 stand-in over bun:sqlite for tests and the load check (not workerd D1).
import type { Database } from "bun:sqlite";

export const d1 = (db: Database) => ({
  prepare: (sql: string) => {
    let args: unknown[] = [];
    const stmt = {
      all: () =>
        Promise.resolve({ results: db.query(sql).all(...(args as never[])) }),
      bind: (...values: unknown[]) => {
        args = values;
        return stmt;
      },
      first: (col?: string) => {
        const row = db.query(sql).get(...(args as never[])) as Record<
          string,
          unknown
        > | null;
        return Promise.resolve(row && col ? row[col] : row);
      },
    };
    return stmt;
  },
});
