import { and, eq, isNull, ne } from "@openstatus/db";
import { monitor, page, slaPolicy } from "@openstatus/db/src/schema";
import type { SlaPolicyType } from "@openstatus/db/src/schema/sla_policies/constants";
import {
  monitorPolicyConfigurationSchema,
  pagePolicyConfigurationSchema,
} from "@openstatus/db/src/schema/sla_policies/validation";

import { emitAudit } from "../audit";
import type { DB, ServiceContext } from "../context";
import { NotFoundError, ValidationError } from "../errors";

export type SlaPolicyRow = typeof slaPolicy.$inferSelect;

export async function getSlaPolicyInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}) {
  const row = await args.tx
    .select()
    .from(slaPolicy)
    .where(
      and(
        eq(slaPolicy.id, args.id),
        eq(slaPolicy.workspaceId, args.workspaceId),
      ),
    )
    .get();
  if (!row) throw new NotFoundError("sla_policy", args.id);
  return row;
}

/** Fills the defaults of the type's configuration; rejects fields it does not know. */
export function parseConfiguration(type: SlaPolicyType, value: unknown) {
  const schema =
    type === "page"
      ? pagePolicyConfigurationSchema
      : monitorPolicyConfigurationSchema;
  const parsed = schema.strict().safeParse(value ?? {});
  if (!parsed.success) {
    throw new ValidationError(`Invalid configuration for a ${type} policy.`);
  }
  return parsed.data;
}

/** A policy the caller wants to attach: in the workspace and of the right type. */
export async function getAttachablePolicy(args: {
  tx: DB;
  id: number;
  workspaceId: number;
  type: SlaPolicyType;
}) {
  const row = await getSlaPolicyInWorkspace(args);
  if (row.type !== args.type) {
    throw new ValidationError(
      `A ${row.type} policy cannot be attached to a ${args.type}.`,
    );
  }
  return row;
}

/** Keeps one default per type: clears the flag on every other policy of `type`. */
export async function clearOtherDefaults(args: {
  tx: DB;
  ctx: ServiceContext;
  type: SlaPolicyType;
  exceptId: number;
}) {
  const { tx, ctx } = args;
  const others = await tx
    .select()
    .from(slaPolicy)
    .where(
      and(
        eq(slaPolicy.workspaceId, ctx.workspace.id),
        eq(slaPolicy.type, args.type),
        eq(slaPolicy.isDefault, true),
        ne(slaPolicy.id, args.exceptId),
      ),
    )
    .all();
  for (const other of others) {
    const updated = await tx
      .update(slaPolicy)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(eq(slaPolicy.id, other.id))
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "sla_policy.update",
      entityType: "sla_policy",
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
export async function resolveSlaPolicy(args: {
  db: DB;
  workspaceId: number;
  type: SlaPolicyType;
  policyId: number | null;
}): Promise<SlaPolicyRow | null> {
  const row = await args.db
    .select()
    .from(slaPolicy)
    .where(
      and(
        eq(slaPolicy.workspaceId, args.workspaceId),
        eq(slaPolicy.type, args.type),
        args.policyId !== null
          ? eq(slaPolicy.id, args.policyId)
          : eq(slaPolicy.isDefault, true),
      ),
    )
    .get();
  return row ?? null;
}
