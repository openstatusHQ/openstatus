import { asc, db as defaultDb, eq } from "@openstatus/db";
import { slaPolicy } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import type { ServiceContext } from "../context";
import {
  attachedTo,
  getSlaPolicyInWorkspace,
  type SlaPolicyRow,
} from "./internal";
import { GetSlaPolicyInput } from "./schemas";

export type SlaPolicyWithRelations = SlaPolicyRow & {
  pages: { id: number; title: string }[];
  monitors: { id: number; name: string }[];
};

export async function listSlaPolicies(args: {
  ctx: ServiceContext;
}): Promise<SlaPolicyWithRelations[]> {
  const { ctx } = args;
  requireScope(ctx, "pages:read");
  const db = ctx.db ?? defaultDb;
  const rows = await db
    .select()
    .from(slaPolicy)
    .where(eq(slaPolicy.workspaceId, ctx.workspace.id))
    .orderBy(asc(slaPolicy.name))
    .all();
  // a workspace holds a handful of policies
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      ...(await attachedTo(db, ctx.workspace.id, row.id)),
    })),
  );
}

export async function getSlaPolicy(args: {
  ctx: ServiceContext;
  input: GetSlaPolicyInput;
}): Promise<SlaPolicyWithRelations> {
  const { ctx } = args;
  requireScope(ctx, "pages:read");
  const input = GetSlaPolicyInput.parse(args.input);
  const db = ctx.db ?? defaultDb;
  const row = await getSlaPolicyInWorkspace({
    tx: db,
    id: input.id,
    workspaceId: ctx.workspace.id,
  });
  return { ...row, ...(await attachedTo(db, ctx.workspace.id, row.id)) };
}
