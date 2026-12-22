import { and, asc, eq, inArray, isNull } from "@openstatus/db";
import { escalationPath, notification } from "@openstatus/db/src/schema";
import {
  type EscalationDescribeLabels,
  type SimulationResult,
  describeEscalationPath,
  extractChannelNotificationIds,
  normalizeEscalationPath,
  simulateEscalationPath,
  validateEscalationPath,
} from "@openstatus/escalation";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  getReadDb,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { requireFeature } from "../features";
import type { EscalationPath } from "../types";
import {
  type CreateEscalationPathInput,
  type DryRunEscalationPathInput,
  type UpdateEscalationPathInput,
  assertNotificationsInWorkspace,
  createEscalationPathInputSchema,
  deleteEscalationPathInputSchema,
  dryRunEscalationPathInputSchema,
  getEscalationPathInputSchema,
  isUniqueConstraintError,
  listEscalationPathsInputSchema,
  updateEscalationPathInputSchema,
} from "./schemas";

function formatValidationErrors(
  errors: readonly { code: string; message: string }[],
): string {
  return errors.map((e) => `[${e.code}] ${e.message}`).join("; ");
}

export async function createEscalationPath(args: {
  ctx: ServiceContext;
  input: CreateEscalationPathInput;
}): Promise<EscalationPath> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "oncall");

  const parsed = createEscalationPathInputSchema.parse(args.input);
  const normalized = normalizeEscalationPath(parsed.definition);
  const validation = validateEscalationPath(normalized);
  if (!validation.valid) {
    throw new ValidationError(
      `Invalid escalation path: ${formatValidationErrors(validation.errors)}`,
      validation.errors,
    );
  }

  const channelIds = extractChannelNotificationIds(normalized);
  const userId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    await assertNotificationsInWorkspace(tx, ctx.workspace.id, channelIds);
    let created: EscalationPath | undefined;
    try {
      created = await tx
        .insert(escalationPath)
        .values({
          workspaceId: ctx.workspace.id,
          name: parsed.name,
          slug: parsed.slug,
          description: parsed.description ?? null,
          enabled: parsed.enabled ?? true,
          definition: normalized,
          version: 1,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning()
        .get();
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictError(
          `Escalation path slug "${parsed.slug}" already exists in workspace`,
        );
      }
      throw err;
    }

    if (!created) {
      throw new Error("Failed to insert escalation path");
    }

    await emitAudit(tx, ctx, {
      action: "escalation_path.create",
      entityType: "escalation_path",
      entityId: created.id,
      after: created,
    });

    return created;
  });
}

export async function updateEscalationPath(args: {
  ctx: ServiceContext;
  input: UpdateEscalationPathInput;
}): Promise<EscalationPath> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "oncall");

  const parsed = updateEscalationPathInputSchema.parse(args.input);
  const userId = tryGetActorUserId(ctx.actor);

  let normalizedDef =
    parsed.definition !== undefined
      ? normalizeEscalationPath(parsed.definition)
      : undefined;
  if (normalizedDef !== undefined) {
    const validation = validateEscalationPath(normalizedDef);
    if (!validation.valid) {
      throw new ValidationError(
        `Invalid escalation path: ${formatValidationErrors(validation.errors)}`,
        validation.errors,
      );
    }
  }

  return withTransaction(ctx, async (tx) => {
    const existing = await tx
      .select()
      .from(escalationPath)
      .where(
        and(
          eq(escalationPath.id, parsed.id),
          eq(escalationPath.workspaceId, ctx.workspace.id),
          isNull(escalationPath.deletedAt),
        ),
      )
      .get();

    if (!existing) {
      throw new NotFoundError("escalation_path", parsed.id);
    }

    if (normalizedDef !== undefined) {
      const channelIds = extractChannelNotificationIds(normalizedDef);
      await assertNotificationsInWorkspace(tx, ctx.workspace.id, channelIds);
    }

    const definitionChanged =
      normalizedDef !== undefined &&
      JSON.stringify(normalizedDef) !== JSON.stringify(existing.definition);
    const nextVersion = definitionChanged
      ? existing.version + 1
      : existing.version;

    let updated: EscalationPath | undefined;
    try {
      updated = await tx
        .update(escalationPath)
        .set({
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.slug !== undefined ? { slug: parsed.slug } : {}),
          ...(parsed.description !== undefined
            ? { description: parsed.description }
            : {}),
          ...(parsed.enabled !== undefined ? { enabled: parsed.enabled } : {}),
          ...(normalizedDef !== undefined ? { definition: normalizedDef } : {}),
          version: nextVersion,
          updatedBy: userId,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(escalationPath.id, existing.id),
            eq(escalationPath.workspaceId, ctx.workspace.id),
            isNull(escalationPath.deletedAt),
          ),
        )
        .returning()
        .get();
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictError(
          `Escalation path slug "${parsed.slug}" already exists in workspace`,
        );
      }
      throw err;
    }

    if (!updated) {
      throw new NotFoundError("escalation_path", parsed.id);
    }

    await emitAudit(tx, ctx, {
      action: "escalation_path.update",
      entityType: "escalation_path",
      entityId: updated.id,
      before: existing,
      after: updated,
    });

    return updated;
  });
}

export async function deleteEscalationPath(args: {
  ctx: ServiceContext;
  input: { id: number };
}): Promise<EscalationPath> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "oncall");

  const parsed = deleteEscalationPathInputSchema.parse(args.input);
  const userId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    const existing = await tx
      .select()
      .from(escalationPath)
      .where(
        and(
          eq(escalationPath.id, parsed.id),
          eq(escalationPath.workspaceId, ctx.workspace.id),
          isNull(escalationPath.deletedAt),
        ),
      )
      .get();

    if (!existing) {
      throw new NotFoundError("escalation_path", parsed.id);
    }

    const now = new Date();
    const deleted = await tx
      .update(escalationPath)
      .set({
        deletedAt: now,
        updatedBy: userId,
        updatedAt: now,
      })
      .where(
        and(
          eq(escalationPath.id, existing.id),
          eq(escalationPath.workspaceId, ctx.workspace.id),
          isNull(escalationPath.deletedAt),
        ),
      )
      .returning()
      .get();

    if (!deleted) {
      throw new NotFoundError("escalation_path", parsed.id);
    }

    await emitAudit(tx, ctx, {
      action: "escalation_path.delete",
      entityType: "escalation_path",
      entityId: existing.id,
      before: existing,
    });

    return deleted;
  });
}

export type EscalationPathWithDescription = EscalationPath & {
  descriptionMarkdown: string;
};

export async function getEscalationPath(args: {
  ctx: ServiceContext;
  input: { id: number };
}): Promise<EscalationPathWithDescription> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = getEscalationPathInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  const row = await db
    .select()
    .from(escalationPath)
    .where(
      and(
        eq(escalationPath.id, parsed.id),
        eq(escalationPath.workspaceId, ctx.workspace.id),
        isNull(escalationPath.deletedAt),
      ),
    )
    .get();

  if (!row) {
    throw new NotFoundError("escalation_path", parsed.id);
  }

  const channelIds = extractChannelNotificationIds(row.definition);
  const channels: NonNullable<EscalationDescribeLabels["channels"]> = {};
  if (channelIds.length > 0) {
    const channelRows = await db
      .select({
        id: notification.id,
        name: notification.name,
        provider: notification.provider,
      })
      .from(notification)
      .where(
        and(
          eq(notification.workspaceId, ctx.workspace.id),
          inArray(notification.id, channelIds),
        ),
      )
      .all();
    for (const ch of channelRows) {
      channels[ch.id] = { name: ch.name, provider: ch.provider };
    }
  }

  return {
    ...row,
    descriptionMarkdown: describeEscalationPath(row.definition, {
      title: row.name,
      channels,
    }),
  };
}

export async function listEscalationPaths(args: {
  ctx: ServiceContext;
  input?: { enabled?: boolean };
}): Promise<EscalationPath[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = listEscalationPathsInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  const conditions = [
    eq(escalationPath.workspaceId, ctx.workspace.id),
    isNull(escalationPath.deletedAt),
  ];
  if (parsed?.enabled !== undefined) {
    conditions.push(eq(escalationPath.enabled, parsed.enabled));
  }

  return db
    .select()
    .from(escalationPath)
    .where(and(...conditions))
    .orderBy(asc(escalationPath.id))
    .all();
}

export async function dryRunEscalationPath(args: {
  ctx: ServiceContext;
  input: DryRunEscalationPathInput;
}): Promise<SimulationResult> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = dryRunEscalationPathInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  let definition = parsed.definition;
  if (parsed.pathId !== undefined) {
    const row = await db
      .select()
      .from(escalationPath)
      .where(
        and(
          eq(escalationPath.id, parsed.pathId),
          eq(escalationPath.workspaceId, ctx.workspace.id),
          isNull(escalationPath.deletedAt),
        ),
      )
      .get();
    if (!row) {
      throw new NotFoundError("escalation_path", parsed.pathId);
    }
    definition = row.definition;
  }

  if (!definition) {
    throw new ValidationError("Missing escalation path definition");
  }

  const normalized = normalizeEscalationPath(definition);
  const validation = validateEscalationPath(normalized);
  if (!validation.valid) {
    throw new ValidationError(
      `Invalid escalation path: ${formatValidationErrors(validation.errors)}`,
      validation.errors,
    );
  }

  const scheduleResponses: Record<
    number,
    { onCallUserIds: number[]; hasOverride: boolean }
  > = {};
  if (parsed.scenario.scheduleResponses) {
    for (const [id, resp] of Object.entries(
      parsed.scenario.scheduleResponses,
    )) {
      scheduleResponses[Number(id)] = resp;
    }
  }

  return simulateEscalationPath(normalized, {
    trigger: parsed.scenario.trigger,
    startAt: parsed.scenario.startAt,
    ...(parsed.scenario.acknowledgeAtSeconds !== undefined
      ? { acknowledgeAtSeconds: parsed.scenario.acknowledgeAtSeconds }
      : {}),
    ...(parsed.scenario.resolveAtSeconds !== undefined
      ? { resolveAtSeconds: parsed.scenario.resolveAtSeconds }
      : {}),
    ...(parsed.scenario.liveStateChanges !== undefined
      ? { liveStateChanges: parsed.scenario.liveStateChanges }
      : {}),
    ...(Object.keys(scheduleResponses).length > 0 ? { scheduleResponses } : {}),
    ...(parsed.scenario.maxVirtualSeconds !== undefined
      ? { maxVirtualSeconds: parsed.scenario.maxVirtualSeconds }
      : {}),
  });
}
