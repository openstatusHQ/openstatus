import { and, eq } from "@openstatus/db";
import {
  type AlertEvent,
  alertEvent,
  alertSource,
} from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import {
  InternalServiceError,
  NotFoundError,
  PreconditionFailedError,
} from "../errors";
import { requireFeature } from "../features";
import { insertAcceptedEvent } from "./internal";
import { ReplayAlertEventInput } from "./schemas";

/**
 * Queues a failed event's body again as a new event received when the
 * original was, so it applies in its place; the failed one stays as it is.
 */
export async function replayAlertEvent(args: {
  ctx: ServiceContext;
  input: ReplayAlertEventInput;
}): Promise<AlertEvent> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  const input = ReplayAlertEventInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const failed = await tx
      .select()
      .from(alertEvent)
      .where(
        and(
          eq(alertEvent.id, input.id),
          eq(alertEvent.workspaceId, ctx.workspace.id),
        ),
      )
      .get();
    if (!failed) throw new NotFoundError("alert_event", input.id);
    if (failed.status !== "failed" || failed.body === null) {
      throw new PreconditionFailedError(
        "Only a failed event that still has its body can be replayed.",
      );
    }
    // no delivery id: the original holds it
    const replayed = await insertAcceptedEvent(tx, {
      workspaceId: failed.workspaceId,
      sourceId: failed.sourceId,
      deliveryId: null,
      headers: failed.headers,
      body: failed.body,
      receivedAt: failed.receivedAt,
    });
    if (!replayed) {
      throw new InternalServiceError("Failed to replay alert event");
    }
    // now, not the original's time: the body trim reads it as activity
    await tx
      .update(alertSource)
      .set({ lastReceivedAt: new Date() })
      .where(eq(alertSource.id, replayed.sourceId));
    const { body: _body, headers: _headers, ...snapshot } = replayed;
    await emitAudit(tx, ctx, {
      action: "alert_event.create",
      entityType: "alert_event",
      entityId: replayed.id,
      after: snapshot,
      metadata: { replayOf: failed.id },
    });
    return replayed;
  });
}
