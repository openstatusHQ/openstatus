import { and, db, eq, isNotNull, isNull } from "@openstatus/db";
import {
  maintenanceUpdate,
  page,
  pageSubscriber,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import { verifiedSenderDomain } from "@openstatus/db/src/schema/pages/constants";

import { getChannel } from "./channels";
import {
  buildMaintenancePageUpdate,
  buildStatusReportPageUpdate,
  maintenanceUpdateWith,
  statusReportUpdateWith,
} from "./page-update";
import type { PageUpdate, Subscription } from "./types";

/**
 * Dispatch notifications for a status report update
 */
export async function dispatchStatusReportUpdate(statusReportUpdateId: number) {
  const update = await db.query.statusReportUpdate.findFirst({
    where: eq(statusReportUpdate.id, statusReportUpdateId),
    with: statusReportUpdateWith,
  });

  if (!update?.statusReport) {
    console.error(`Status report update ${statusReportUpdateId} not found`);
    return;
  }

  const pageUpdate = buildStatusReportPageUpdate(update);
  if (!pageUpdate) {
    console.error(`Status report ${update.statusReport.id} has no page ID`);
    return;
  }

  await dispatchPageUpdate(pageUpdate);
}

/**
 * Dispatch notifications for a maintenance update (the announcement is the first one)
 */
export async function dispatchMaintenanceUpdate(maintenanceUpdateId: number) {
  const update = await db.query.maintenanceUpdate.findFirst({
    where: eq(maintenanceUpdate.id, maintenanceUpdateId),
    with: maintenanceUpdateWith,
  });

  if (!update?.maintenance) {
    console.error(`Maintenance update ${maintenanceUpdateId} not found`);
    return;
  }

  const pageUpdate = buildMaintenancePageUpdate(update);
  if (!pageUpdate) {
    console.error(`Maintenance ${update.maintenance.id} has no page ID`);
    return;
  }

  await dispatchPageUpdate(pageUpdate);
}

/**
 * Dispatch notifications for a page update to all matching subscriptions
 *
 * - Entire page subscriptions (empty componentIds): always notified
 * - Component subscriptions: only notified if any affected component matches
 */
export async function dispatchPageUpdate(pageUpdate: PageUpdate) {
  const affectedComponentIds = pageUpdate.pageComponentIds;

  const pageData = await db
    .select({
      id: page.id,
      name: page.title,
      slug: page.slug,
      customDomain: page.customDomain,
      senderDomain: page.senderDomain,
      senderDomainStatus: page.senderDomainStatus,
    })
    .from(page)
    .where(eq(page.id, pageUpdate.pageId))
    .get();

  if (!pageData) {
    console.error(`Page ${pageUpdate.pageId} not found`);
    return;
  }

  const subscribersWithComponents = await db.query.pageSubscriber.findMany({
    where: and(
      eq(pageSubscriber.pageId, pageUpdate.pageId),
      isNotNull(pageSubscriber.acceptedAt),
      isNull(pageSubscriber.unsubscribedAt),
    ),
    // Deterministic order so the email idempotency fingerprint is stable
    // across dispatches; id breaks same-second createdAt ties.
    orderBy: (subs, { asc }) => [asc(subs.createdAt), asc(subs.id)],
    with: {
      components: true,
    },
  });

  const matchingSubscriptions: Subscription[] = subscribersWithComponents
    .map((sub) => ({
      id: sub.id,
      pageId: sub.pageId,
      pageName: pageData.name,
      pageSlug: pageData.slug,
      customDomain: pageData.customDomain,
      senderDomain: verifiedSenderDomain(pageData),
      channelType: sub.channelType as "email" | "webhook" | "slack",
      email: sub.email ?? undefined,
      webhookUrl: sub.webhookUrl ?? undefined,
      slackChannelId: sub.slackChannelId ?? undefined,
      channelConfig: sub.channelConfig ?? undefined,
      token: sub.token ?? undefined,
      acceptedAt: sub.acceptedAt ?? undefined,
      componentIds: sub.components.map((c) => c.pageComponentId),
    }))
    .filter((sub) => {
      // Entire page subscription matches all updates
      if (sub.componentIds.length === 0) return true;

      // Component subscription: check for overlap
      return affectedComponentIds.some((id) => sub.componentIds.includes(id));
    });

  if (matchingSubscriptions.length === 0) {
    console.log(`No matching subscriptions for page update ${pageUpdate.id}`);
    return;
  }

  const byChannel = matchingSubscriptions.reduce(
    (acc, sub) => {
      if (!acc[sub.channelType]) {
        acc[sub.channelType] = [];
      }
      acc[sub.channelType].push(sub);
      return acc;
    },
    {} as Record<string, Subscription[]>,
  );

  await Promise.allSettled(
    Object.entries(byChannel).map(async ([channelType, subs]) => {
      const channel = getChannel(channelType);
      if (!channel) {
        console.error(`Unknown channel type: ${channelType}`);
        return;
      }

      try {
        await channel.sendNotifications(subs, pageUpdate);
        console.log(`Sent ${subs.length} notifications via ${channelType}`);
      } catch (error) {
        console.error(
          `Failed to send notifications via ${channelType}:`,
          error,
        );
      }
    }),
  );
}
