import { createAuth as createConfiguredAuth } from "@arkbins/auth";
import { createDb } from "@arkbins/db";
import type { Database } from "@arkbins/db";

import { ENV } from "./env.server";

export const getDb = (): Database => createDb(ENV);

export const createAuth = async (database?: Database) => {
  const db = database ?? (await getDb());
  return createConfiguredAuth(ENV, db);
};
