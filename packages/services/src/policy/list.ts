import { asc, db as defaultDb, eq } from "@openstatus/db";
import { policy } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import type { ServiceContext } from "../context";
import { attachedTo, getPolicyInWorkspace, type PolicyRow } from "./internal";
import { GetPolicyInput } from "./schemas";

export type PolicyWithRelations = PolicyRow & {
  pages: { id: number; title: string }[];
  monitors: { id: number; name: string }[];
};

export async function listPolicies(args: {
  ctx: ServiceContext;
}): Promise<PolicyWithRelations[]> {
  const { ctx } = args;
  requireScope(ctx, "pages:read");
  const db = ctx.db ?? defaultDb;
  const rows = await db
    .select()
    .from(policy)
    .where(eq(policy.workspaceId, ctx.workspace.id))
    .orderBy(asc(policy.name))
    .all();
  // a workspace holds a handful of policies
  return Promise.all(
    rows.map(async (row) => ({
      ...row,
      ...(await attachedTo(db, ctx.workspace.id, row.id)),
    })),
  );
}

export async function getPolicy(args: {
  ctx: ServiceContext;
  input: GetPolicyInput;
}): Promise<PolicyWithRelations> {
  const { ctx } = args;
  requireScope(ctx, "pages:read");
  const input = GetPolicyInput.parse(args.input);
  const db = ctx.db ?? defaultDb;
  const row = await getPolicyInWorkspace({
    tx: db,
    id: input.id,
    workspaceId: ctx.workspace.id,
  });
  return { ...row, ...(await attachedTo(db, ctx.workspace.id, row.id)) };
}
