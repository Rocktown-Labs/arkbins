// Minimal SQL executor so repositories can run on D1 now and a Postgres
// driver later. Callers bind positional parameters; no dialect pragmas.

export interface SqlStatement {
  bind: (...values: unknown[]) => SqlStatement;
  first: <T>(column?: string) => Promise<T | null>;
  run: () => Promise<unknown>;
  all: <T>() => Promise<{ results: T[] }>;
}

export interface SqlDatabase {
  prepare: (sql: string) => SqlStatement;
}

export const isUniqueViolation = (error: unknown) => {
  if (!(error instanceof Error)) {
    return false;
  }
  return /unique|duplicate key/iu.test(error.message);
};
