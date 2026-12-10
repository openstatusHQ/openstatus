import { and, eq, isNull, ne } from "@openstatus/db";
import { monitor, page, policy } from "@openstatus/db/src/schema";
import type { PolicyType } from "@openstatus/db/src/schema/policies/constants";
import {
  monitorPolicyConfigurationSchema,
  pagePolicyConfigurationSchema,
} from "@openstatus/db/src/schema/policies/validation";

import { emitAudit } from "../audit";
import type { DB, ServiceContext } from "../context";
import { NotFoundError, ValidationError } from "../errors";

export type PolicyRow = typeof policy.$inferSelect;

export async function getPolicyInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}) {
  const row = await args.tx
    .select()
    .from(policy)
    .where(
      and(eq(policy.id, args.id), eq(policy.workspaceId, args.workspaceId)),
    )
    .get();
  if (!row) throw new NotFoundError("policy", args.id);
  return row;
}

/** Fills the defaults of the type's configuration; rejects fields it does not know. */
export function parseConfiguration(type: PolicyType, value: unknown) {
  const schema =
    type === "page-sla"
      ? pagePolicyConfigurationSchema
      : monitorPolicyConfigurationSchema;
  const parsed = schema.strict().safeParse(value ?? {});
  if (!parsed.success) {
    throw new ValidationError(`Invalid configuration for a ${type} policy.`);
  }
  return parsed.data;
}

/** A policy the caller wants to attach: in the workspace and of the type the slot takes. */
export async function getAttachablePolicy(args: {
  tx: DB;
  id: number;
  workspaceId: number;
  type: PolicyType;
}) {
  const row = await getPolicyInWorkspace(args);
  if (row.type !== args.type) {
    throw new ValidationError(`A ${row.type} policy cannot be attached here.`);
  }
  return row;
}

/** Keeps one default per type: clears the flag on every other policy of `type`. */
export async function clearOtherDefaults(args: {
  tx: DB;
  ctx: ServiceContext;
  type: PolicyType;
  exceptId: number;
}) {
  const { tx, ctx } = args;
  const others = await tx
    .select()
    .from(policy)
    .where(
      and(
        eq(policy.workspaceId, ctx.workspace.id),
        eq(policy.type, args.type),
        eq(policy.isDefault, true),
        ne(policy.id, args.exceptId),
      ),
    )
    .all();
  for (const other of others) {
    const updated = await tx
      .update(policy)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(eq(policy.id, other.id))
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "policy.update",
      entityType: "policy",
      entityId: other.id,
      before: other,
      after: updated,
    });
  }
}

export async function attachedTo(db: DB, workspaceId: number, id: number) {
  const pages = await db
    .select({ id: page.id, title: page.title })
    .from(page)
    .where(and(eq(page.workspaceId, workspaceId), eq(page.slaPolicyId, id)))
    .all();
  const monitors = await db
    .select({ id: monitor.id, name: monitor.name })
    .from(monitor)
    .where(
      and(
        eq(monitor.workspaceId, workspaceId),
        eq(monitor.slaPolicyId, id),
        isNull(monitor.deletedAt),
      ),
    )
    .all();
  return { pages, monitors };
}

/** Own policy, else the workspace default of that type, else none. */
export async function resolvePolicy(args: {
  db: DB;
  workspaceId: number;
  type: PolicyType;
  policyId: number | null;
}): Promise<PolicyRow | null> {
  const row = await args.db
    .select()
    .from(policy)
    .where(
      and(
        eq(policy.workspaceId, args.workspaceId),
        eq(policy.type, args.type),
        args.policyId !== null
          ? eq(policy.id, args.policyId)
          : eq(policy.isDefault, true),
      ),
    )
    .get();
  return row ?? null;
}
