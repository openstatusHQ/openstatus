import { eq } from "@openstatus/db";
import {
  monitor,
  monitorTagsToMonitors,
  notificationsToMonitors,
  privateLocationToMonitors,
} from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ValidationError } from "../errors";
import { emitEvent } from "../webhook/emit";
import {
  assertSchedulingWithinPlan,
  dropStoredRetiredRegions,
  getMonitorInWorkspace,
  monitorAuditSnapshot,
  pruneRegionStatuses,
  validateNotificationIds,
  validatePrivateLocationIds,
  validateTagIds,
} from "./internal";
import {
  UpdateMonitorNotifiersInput,
  UpdateMonitorSchedulingRegionsInput,
  UpdateMonitorTagsInput,
} from "./schemas";

/**
 * Update the monitor's `regions` / `periodicity` + private-location set in
 * a single transaction. Enforces plan limits on periodicity, region count,
 * and individual region access.
 */
export async function updateMonitorSchedulingRegions(args: {
  ctx: ServiceContext;
  input: UpdateMonitorSchedulingRegionsInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorSchedulingRegionsInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    if (existing.jobType === "heartbeat") {
      throw new ValidationError(
        "Heartbeat monitors have no regions to schedule",
      );
    }
    const regions = dropStoredRetiredRegions(input.regions, existing.regions);
    assertSchedulingWithinPlan(
      ctx.workspace.limits,
      { periodicity: input.periodicity, regions },
      existing.regions,
    );

    const validatedLocations = await validatePrivateLocationIds({
      tx,
      workspaceId: ctx.workspace.id,
      privateLocationIds: input.privateLocations,
    });

    const updated = await tx
      .update(monitor)
      .set({
        regions: regions.join(","),
        periodicity: input.periodicity,
        updatedAt: new Date(),
      })
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();
    await pruneRegionStatuses({ tx, before: existing, after: updated });

    await tx
      .delete(privateLocationToMonitors)
      .where(eq(privateLocationToMonitors.monitorId, existing.id));
    if (validatedLocations.length > 0) {
      await tx.insert(privateLocationToMonitors).values(
        validatedLocations.map((privateLocationId) => ({
          monitorId: existing.id,
          privateLocationId,
        })),
      );
    }

    // `before`/`after` carry the `regions` + `periodicity` diff.
    // Private-location membership lives in a join table and isn't
    // reflected in the snapshot — documented gap, not a bug.
    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: await monitorAuditSnapshot(existing),
      after: await monitorAuditSnapshot(updated),
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });
  });
}

/** Replace the full monitor-tag association set. */
export async function updateMonitorTags(args: {
  ctx: ServiceContext;
  input: UpdateMonitorTagsInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorTagsInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const validatedTags = await validateTagIds({
      tx,
      workspaceId: ctx.workspace.id,
      tagIds: input.tags,
    });

    // Capture the pre-mutation tag set *before* the delete — tag
    // membership lives on the join table so the "before" snapshot must
    // be read while the old rows still exist.
    const existingTagIds = (
      await tx
        .select({ tagId: monitorTagsToMonitors.monitorTagId })
        .from(monitorTagsToMonitors)
        .where(eq(monitorTagsToMonitors.monitorId, existing.id))
        .all()
    ).map((r) => r.tagId);

    await tx
      .delete(monitorTagsToMonitors)
      .where(eq(monitorTagsToMonitors.monitorId, existing.id));
    if (validatedTags.length > 0) {
      await tx.insert(monitorTagsToMonitors).values(
        validatedTags.map((tagId) => ({
          monitorId: existing.id,
          monitorTagId: tagId,
        })),
      );
    }

    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: { tagIds: [...existingTagIds].sort() },
      after: { tagIds: [...validatedTags].sort() },
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });
  });
}

/** Replace the full monitor-to-notification association set. */
export async function updateMonitorNotifiers(args: {
  ctx: ServiceContext;
  input: UpdateMonitorNotifiersInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorNotifiersInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const validatedNotifiers = await validateNotificationIds({
      tx,
      workspaceId: ctx.workspace.id,
      notificationIds: input.notifiers,
    });

    // Capture the pre-mutation notifier set *before* the delete — the
    // relation lives on the join table so reading it after we'd wipe
    // the old rows would record the new state as the "before".
    const existingNotifierIds = (
      await tx
        .select({ notificationId: notificationsToMonitors.notificationId })
        .from(notificationsToMonitors)
        .where(eq(notificationsToMonitors.monitorId, existing.id))
        .all()
    ).map((r) => r.notificationId);

    await tx
      .delete(notificationsToMonitors)
      .where(eq(notificationsToMonitors.monitorId, existing.id));
    if (validatedNotifiers.length > 0) {
      await tx.insert(notificationsToMonitors).values(
        validatedNotifiers.map((notificationId) => ({
          monitorId: existing.id,
          notificationId,
        })),
      );
    }

    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: { notificationIds: [...existingNotifierIds].sort() },
      after: { notificationIds: [...validatedNotifiers].sort() },
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });
  });
}
