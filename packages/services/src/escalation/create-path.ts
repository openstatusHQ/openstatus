import { escalationPath } from "@openstatus/db/src/schema";
import {
  extractAlertSourceIds,
  extractChannelNotificationIds,
  hasAlertSourceTriggers,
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
import { ConflictError, ValidationError } from "../errors";
import { requireFeature } from "../features";
import type { EscalationPath } from "../types";
import {
  assertAlertSourcesInWorkspace,
  assertNotificationsInWorkspace,
  formatValidationErrors,
  isUniqueConstraintError,
} from "./internal";
import {
  type CreateEscalationPathInput,
  createEscalationPathInputSchema,
} from "./schemas";

export async function createEscalationPath(args: {
  ctx: ServiceContext;
  input: CreateEscalationPathInput;
}): Promise<EscalationPath> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");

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
  const sourceIds = extractAlertSourceIds(normalized);
  const hasAlertTriggers = hasAlertSourceTriggers(normalized);
  const userId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    await assertNotificationsInWorkspace(tx, ctx.workspace.id, channelIds);
    await assertAlertSourcesInWorkspace(tx, ctx.workspace.id, sourceIds);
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
          hasAlertTriggers,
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
