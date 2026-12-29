import { and, eq, isNull } from "@openstatus/db";
import { escalationPath } from "@openstatus/db/src/schema";
import {
  extractAlertSourceIds,
  extractChannelNotificationIds,
  extractUserIds,
  normalizeEscalationPath,
  validateEscalationPath,
} from "@openstatus/escalation";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConcurrentUpdateError, ValidationError } from "../errors";
import { requireFeature } from "../features";
import type { EscalationPath } from "../types";
import {
  assertAlertSourcesInWorkspace,
  assertNotificationsInWorkspace,
  assertUsersInWorkspace,
  formatValidationErrors,
  getEscalationPathInWorkspace,
} from "./internal";
import {
  type UpdateEscalationPathInput,
  updateEscalationPathInputSchema,
} from "./schemas";

export async function updateEscalationPath(args: {
  ctx: ServiceContext;
  input: UpdateEscalationPathInput;
}): Promise<EscalationPath> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");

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
    const existing = await getEscalationPathInWorkspace(
      tx,
      ctx.workspace.id,
      parsed.id,
    );

    if (
      normalizedDef !== undefined &&
      parsed.version !== undefined &&
      parsed.version !== existing.version
    ) {
      throw new ConcurrentUpdateError(
        "This path was changed since you opened it. Save again to replace those changes, or discard yours.",
      );
    }

    if (normalizedDef !== undefined) {
      const channelIds = extractChannelNotificationIds(normalizedDef);
      await assertNotificationsInWorkspace(tx, ctx.workspace.id, channelIds);
      const targetUserIds = extractUserIds(normalizedDef);
      await assertUsersInWorkspace(tx, ctx.workspace.id, targetUserIds);
      const sourceIds = extractAlertSourceIds(normalizedDef);
      await assertAlertSourcesInWorkspace(tx, ctx.workspace.id, sourceIds);
    }

    const definitionChanged =
      normalizedDef !== undefined &&
      JSON.stringify(normalizedDef) !== JSON.stringify(existing.definition);
    const nextVersion = definitionChanged
      ? existing.version + 1
      : existing.version;

    const updated = await tx
      .update(escalationPath)
      .set({
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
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
          // the row read above: a write in between must not be replaced
          eq(escalationPath.version, existing.version),
          isNull(escalationPath.deletedAt),
        ),
      )
      .returning()
      .get();

    if (!updated) {
      throw new ConcurrentUpdateError(
        `Escalation path #${existing.id} changed concurrently`,
      );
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
