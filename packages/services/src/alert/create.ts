import { getPreset } from "@openstatus/alert-adapter";
import { type AlertSource, alertSource } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { InternalServiceError, ValidationError } from "../errors";
import { requireFeature } from "../features";
import { generateAlertSourceSecret, verifyNeedsSecret } from "./internal";
import { CreateAlertSourceInput } from "./schemas";

/** Creates a source from its kind's preset; the row returned carries its secrets. */
export async function createAlertSource(args: {
  ctx: ServiceContext;
  input: CreateAlertSourceInput;
}): Promise<AlertSource> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  const input = CreateAlertSourceInput.parse(args.input);
  const preset = getPreset(input.kind);
  if (!preset) {
    throw new ValidationError(`Unknown alert source kind: ${input.kind}`);
  }

  return withTransaction(ctx, async (tx) => {
    const actorUserId = tryGetActorUserId(ctx.actor);
    const created = await tx
      .insert(alertSource)
      .values({
        workspaceId: ctx.workspace.id,
        name: input.name,
        kind: preset.kind,
        token: generateAlertSourceSecret(),
        verify: preset.verify,
        signingSecret: verifyNeedsSecret(preset.verify)
          ? generateAlertSourceSecret()
          : null,
        decode: preset.decode,
        expireAfterMinutes: preset.expireAfterMinutes,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      })
      .returning()
      .get();
    if (!created) {
      throw new InternalServiceError("Failed to create alert source");
    }
    await emitAudit(tx, ctx, {
      action: "alert_source.create",
      entityType: "alert_source",
      entityId: created.id,
      after: created,
    });
    return created;
  });
}
