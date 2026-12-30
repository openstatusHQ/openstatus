import { db as defaultDb, inArray } from "@openstatus/db";
import { environmentVariable } from "@openstatus/db/src/schema";

import type { DrizzleClient } from "../context";
import { retryRead } from "../retry";

type ReadDb = Pick<DrizzleClient, "select">;

const DEFAULT_CHUNK_SIZE = 500;

/**
 * Variables of the given workspaces, keyed by workspace id, for the checker
 * dispatch. A workspace without variables has no entry. Issues no query for
 * an empty list.
 */
export async function loadVariablesForDispatch(args: {
  workspaceIds: readonly number[];
  db?: ReadDb;
  chunkSize?: number;
}): Promise<Map<number, Record<string, string>>> {
  const byWorkspace = new Map<number, Record<string, string>>();
  const ids = [...new Set(args.workspaceIds)];
  if (ids.length === 0) return byWorkspace;
  const db = args.db ?? defaultDb;
  const chunkSize = Math.max(1, args.chunkSize ?? DEFAULT_CHUNK_SIZE);
  for (let i = 0; i < ids.length; i += chunkSize) {
    const rows = await retryRead(() =>
      db
        .select({
          workspaceId: environmentVariable.workspaceId,
          key: environmentVariable.key,
          value: environmentVariable.value,
        })
        .from(environmentVariable)
        .where(
          inArray(environmentVariable.workspaceId, ids.slice(i, i + chunkSize)),
        )
        .all(),
    );
    for (const row of rows) {
      let variables = byWorkspace.get(row.workspaceId);
      if (!variables) {
        // safe because a null-prototype object is a plain record; without a prototype a key named `__proto__` stays an own entry
        variables = Object.create(null) as Record<string, string>;
        byWorkspace.set(row.workspaceId, variables);
      }
      variables[row.key] = row.value;
    }
  }
  return byWorkspace;
}
