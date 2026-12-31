import { and, eq, inArray, isNull } from "@openstatus/db";
import {
  monitor,
  page,
  pageComponent,
  pageComponentGroup,
  pageSubscriber,
  pageSubscriberToPageComponent,
  selectPageSubscriberSchema,
} from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import type { DB, ServiceContext } from "../context";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { findMissingMonitorId } from "../monitor/internal";

/** Assert a page is in the workspace. Throws `ForbiddenError` otherwise. */
export async function assertPageInWorkspace(args: {
  tx: DB;
  pageId: number;
  workspaceId: number;
}): Promise<void> {
  const { tx, pageId, workspaceId } = args;
  const row = await tx
    .select({ id: page.id })
    .from(page)
    .where(and(eq(page.id, pageId), eq(page.workspaceId, workspaceId)))
    .get();
  if (!row) throw new ForbiddenError("You don't have access to this page.");
}

/** Load a component by id, scoped to the workspace. */
export async function getPageComponentInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}) {
  const { tx, id, workspaceId } = args;
  const row = await tx
    .select()
    .from(pageComponent)
    .where(
      and(eq(pageComponent.id, id), eq(pageComponent.workspaceId, workspaceId)),
    )
    .get();
  if (!row) throw new NotFoundError("page_component", id);
  return row;
}

/**
 * Assert a group exists and sits on `pageId`. Workspace scope alone isn't
 * enough — a group from a sibling page would otherwise be accepted and the
 * component would render under a group it isn't on. Reported as not-found
 * so the check doesn't confirm the group exists on another page.
 */
export async function assertGroupOnPage(args: {
  tx: DB;
  groupId: number;
  pageId: number;
  workspaceId: number;
}): Promise<void> {
  const { tx, groupId, pageId, workspaceId } = args;
  const row = await tx
    .select({ pageId: pageComponentGroup.pageId })
    .from(pageComponentGroup)
    .where(
      and(
        eq(pageComponentGroup.id, groupId),
        eq(pageComponentGroup.workspaceId, workspaceId),
      ),
    )
    .get();
  if (!row || row.pageId !== pageId) {
    throw new NotFoundError("page_component_group", groupId);
  }
}

/** Throws `NotFoundError` for the first id that is not a live monitor of the workspace. */
export async function validateMonitorIds(args: {
  tx: DB;
  workspaceId: number;
  monitorIds: ReadonlyArray<number>;
}): Promise<void> {
  const missing = await findMissingMonitorId({
    tx: args.tx,
    workspaceId: args.workspaceId,
    ids: [...args.monitorIds],
  });
  if (missing !== undefined) throw new NotFoundError("monitor", missing);
}

// Ping details are private and a heartbeat has no latency to chart, so the
// public monitor pages never show one.
export async function assertNoPublicHeartbeat(args: {
  tx: DB;
  workspaceId: number;
  monitorIds: ReadonlyArray<number>;
}): Promise<void> {
  if (args.monitorIds.length === 0) return;
  const row = await args.tx
    .select({ id: monitor.id })
    .from(monitor)
    .where(
      and(
        eq(monitor.workspaceId, args.workspaceId),
        eq(monitor.jobType, "heartbeat"),
        inArray(monitor.id, [...args.monitorIds]),
      ),
    )
    .get();
  if (row) {
    throw new ValidationError("Heartbeat monitors cannot be public");
  }
}

/**
 * Unsubscribe active component-scoped subscribers whose every subscribed
 * component is in `componentIds`. Without this, `ON DELETE CASCADE` on
 * `page_subscriber_to_page_component` drops their last scope row, and empty
 * scope means "entire page" — silently widening their notifications.
 */
export async function unsubscribeOrphanedSubscribers(args: {
  tx: DB;
  ctx: ServiceContext;
  componentIds: ReadonlyArray<number>;
}): Promise<void> {
  const { tx, ctx, componentIds } = args;
  if (componentIds.length === 0) return;

  const affectedRows = await tx
    .select({
      pageSubscriberId: pageSubscriberToPageComponent.pageSubscriberId,
    })
    .from(pageSubscriberToPageComponent)
    .where(
      inArray(pageSubscriberToPageComponent.pageComponentId, [...componentIds]),
    )
    .all();
  const affectedIds = [
    ...new Set(affectedRows.map((row) => row.pageSubscriberId)),
  ];
  if (affectedIds.length === 0) return;

  const removedSet = new Set(componentIds);
  const allScopeRows = await tx
    .select({
      pageSubscriberId: pageSubscriberToPageComponent.pageSubscriberId,
      pageComponentId: pageSubscriberToPageComponent.pageComponentId,
    })
    .from(pageSubscriberToPageComponent)
    .where(inArray(pageSubscriberToPageComponent.pageSubscriberId, affectedIds))
    .all();

  const stillScopedIds = new Set(
    allScopeRows
      .filter((row) => !removedSet.has(row.pageComponentId))
      .map((row) => row.pageSubscriberId),
  );
  const orphanedIds = affectedIds.filter((id) => !stillScopedIds.has(id));
  if (orphanedIds.length === 0) return;

  const activeOrphans = await tx
    .select()
    .from(pageSubscriber)
    .where(
      and(
        inArray(pageSubscriber.id, orphanedIds),
        isNull(pageSubscriber.unsubscribedAt),
      ),
    )
    .all();
  if (activeOrphans.length === 0) return;

  const now = new Date();
  for (const existing of activeOrphans) {
    const updated = await tx
      .update(pageSubscriber)
      .set({ unsubscribedAt: now, updatedAt: now })
      .where(eq(pageSubscriber.id, existing.id))
      .returning()
      .get();
    if (!updated) continue;

    const { token: _bt, ...before } =
      selectPageSubscriberSchema.parse(existing);
    const { token: _at, ...after } = selectPageSubscriberSchema.parse(updated);
    await emitAudit(tx, ctx, {
      action: "page_subscriber.update",
      entityType: "page_subscriber",
      entityId: existing.id,
      before,
      after,
    });
  }
}
