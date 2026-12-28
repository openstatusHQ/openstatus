import { createClient } from "@libsql/client";
import { schema } from "@openstatus/db";
import { drizzle } from "drizzle-orm/libsql";

import { env } from "../env";

const file =
  env().NODE_ENV === "development" ? "./dev.db" : "///app/data/replica.db";
const client = createClient({
  url: `file:${file}`,
  syncUrl: env().DATABASE_URL,
  authToken: env().DATABASE_AUTH_TOKEN,
  syncInterval: 60,
});

/**
 * The primary client, for the generic outbox runtime: claims and settles must
 * not read from the replica, which can be a minute behind.
 */
export { db as primaryDb } from "@openstatus/db";

export const db = drizzle({
  client: client,
  schema,
});
