import { monitor, selectMonitorSchema } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { InternalServiceError } from "../errors";
import { assertWithinLimit } from "../limits";
import type { Monitor } from "../types";
import { emitEvent } from "../webhook/emit";
import {
  assertDegradedWithinTimeout,
  assertSchedulingWithinPlan,
  generateHeartbeatToken,
  getMonitorInWorkspace,
  monitorAuditSnapshot,
} from "./internal";
import { CloneMonitorInput } from "./schemas";

/**
 * Duplicate a monitor. Fails with `LimitExceededError` when cloning would
 * push the workspace past its monitor quota, or when the source's
 * periodicity / regions are outside the current plan (e.g. after a downgrade).
 */
export async function cloneMonitor(args: {
  ctx: ServiceContext;
  input: CloneMonitorInput;
}): Promise<Monitor> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = CloneMonitorInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    await assertWithinLimit({
      tx,
      workspaceId: ctx.workspace.id,
      limit: "monitors",
    });

    const source = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    if (source.jobType !== "heartbeat") {
      assertSchedulingWithinPlan(ctx.workspace.limits, {
        periodicity: source.periodicity,
        regions: source.regions.split(",").filter(Boolean),
      });
    }

    // A source saved before the rule existed must not produce a second
    // monitor that breaks it.
    assertDegradedWithinTimeout(source);

    const { id: _id, status: _status, ...rest } = source;
    const row = await tx
      .insert(monitor)
      .values({
        ...rest,
        // Don't inherit the source's current health — a freshly cloned
        // monitor hasn't been checked yet; let the next check settle it.
        status: "active",
        name: `${source.name} (Copy)`,
        heartbeatToken: source.heartbeatToken ? generateHeartbeatToken() : null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning()
      .get();
    if (!row) {
      throw new InternalServiceError(`failed to clone monitor ${source.id}`);
    }

    await emitAudit(tx, ctx, {
      action: "monitor.create",
      entityType: "monitor",
      entityId: row.id,
      after: await monitorAuditSnapshot(row),
      metadata: { clonedFromMonitorId: source.id },
    });
    await emitEvent(tx, ctx, {
      type: "monitor.created",
      data: { monitor: String(row.id) },
    });

    return selectMonitorSchema.parse(row);
  });
}
