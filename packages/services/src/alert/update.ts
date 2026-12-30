import { and, eq } from "@openstatus/db";
import { type AlertSource, alertSource } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { deepEqual } from "../audit/emit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ValidationError } from "../errors";
import { requireFeature } from "../features";
import {
  generateAlertSourceSecret,
  getAlertSourceInWorkspace,
  verifyNeedsSecret,
} from "./internal";
import { UpdateAlertSourceInput } from "./schemas";

/** The kind is fixed; a signing mode without a secret gets a generated one. */
export async function updateAlertSource(args: {
  ctx: ServiceContext;
  input: UpdateAlertSourceInput;
}): Promise<AlertSource> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  const input = UpdateAlertSourceInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getAlertSourceInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    if (input.decode && existing.kind !== "webhook") {
      throw new ValidationError("Only a webhook source sets its decoding.");
    }
    if (input.verify && existing.kind !== "webhook") {
      throw new ValidationError("Only a webhook source sets its verification.");
    }

    const verify = input.verify ?? existing.verify;
    if (verifyNeedsSecret(verify) && !verify.header) {
      throw new ValidationError(`A ${verify.mode} check names its header.`);
    }
    let signingSecret = input.signingSecret ?? existing.signingSecret;
    if (verifyNeedsSecret(verify) && !signingSecret) {
      signingSecret = generateAlertSourceSecret();
    }
    const next = {
      name: input.name ?? existing.name,
      status: input.status ?? existing.status,
      verify,
      signingSecret,
      mapping: input.mapping === undefined ? existing.mapping : input.mapping,
      decode: input.decode ?? existing.decode,
    };
    // safe because `next` is the object literal above: it has no other keys
    const keys = Object.keys(next) as (keyof typeof next)[];
    const unchanged = keys.every((key) => deepEqual(next[key], existing[key]));
    if (unchanged) return existing;

    const updated = await tx
      .update(alertSource)
      .set({
        ...next,
        updatedBy: tryGetActorUserId(ctx.actor),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(alertSource.id, existing.id),
          eq(alertSource.workspaceId, ctx.workspace.id),
        ),
      )
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "alert_source.update",
      entityType: "alert_source",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return updated;
  });
}
