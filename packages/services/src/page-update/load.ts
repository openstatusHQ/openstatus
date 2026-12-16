import { db as defaultDb, inArray } from "@openstatus/db";
import {
  maintenanceUpdate,
  pageSubscriber,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import { verifiedSenderDomain } from "@openstatus/db/src/schema/pages/constants";
import {
  type PageUpdate,
  type Subscription,
  buildMaintenancePageUpdate,
  buildStatusReportPageUpdate,
  maintenanceUpdateWith,
  statusReportUpdateWith,
} from "@openstatus/subscriptions";

import type { DB } from "../context";
import {
  type PageUpdateDeliveryPayload,
  type PageUpdateType,
  pageUpdateSubjectKey,
} from "./kinds";

/** What the loader reads of a claimed delivery row. */
export type DeliveryRowRef = {
  subjectKey: string;
  payload: PageUpdateDeliveryPayload;
  /** Unix seconds. */
  createdAt: number;
};

/**
 * What a claim of delivery rows needs, read once for the whole claim. A
 * missing entry means the update or subscriber no longer exists.
 */
export type PageUpdateDeliveries = {
  /** Keyed by `pageUpdateSubjectKey`, built from the update row read now. */
  updates: Map<string, PageUpdate>;
  /** Every claimed subscriber that still exists, whatever its state. */
  subscribers: Map<number, Subscription>;
};

/** Reads the current text and addresses, so a retry after an edit sends the edit. */
export async function loadPageUpdateDeliveries(args: {
  rows: ReadonlyArray<DeliveryRowRef>;
  /** Defaults to the primary client. */
  db?: DB;
}): Promise<PageUpdateDeliveries> {
  const db = args.db ?? defaultDb;
  const ids = (type: PageUpdateType) => [
    ...new Set(
      args.rows
        .filter((r) => r.payload.type === type)
        .map((r) => r.payload.updateId),
    ),
  ];
  const reportUpdateIds = ids("status_report_update");
  const maintenanceUpdateIds = ids("maintenance_update");
  const subscriberIds = [
    ...new Set(args.rows.map((r) => r.payload.subscriberId)),
  ];

  const [reportUpdates, maintenanceUpdates, subscribers] = await Promise.all([
    reportUpdateIds.length > 0
      ? db.query.statusReportUpdate.findMany({
          where: inArray(statusReportUpdate.id, reportUpdateIds),
          with: statusReportUpdateWith,
        })
      : [],
    maintenanceUpdateIds.length > 0
      ? db.query.maintenanceUpdate.findMany({
          where: inArray(maintenanceUpdate.id, maintenanceUpdateIds),
          with: maintenanceUpdateWith,
        })
      : [],
    subscriberIds.length > 0
      ? db.query.pageSubscriber.findMany({
          where: inArray(pageSubscriber.id, subscriberIds),
          with: {
            page: {
              columns: {
                id: true,
                title: true,
                slug: true,
                customDomain: true,
                senderDomain: true,
                senderDomainStatus: true,
              },
            },
            components: { columns: { pageComponentId: true } },
          },
        })
      : [],
  ]);

  const updates = new Map<string, PageUpdate>();
  for (const update of reportUpdates) {
    const built = buildStatusReportPageUpdate(update);
    if (built) {
      updates.set(
        pageUpdateSubjectKey(
          "status_report_update",
          update.id,
          update.createdAt,
        ),
        built,
      );
    }
  }
  for (const update of maintenanceUpdates) {
    const built = buildMaintenancePageUpdate(update);
    if (built) {
      updates.set(
        pageUpdateSubjectKey("maintenance_update", update.id, update.createdAt),
        built,
      );
    }
  }

  const subscriberMap = new Map<number, Subscription>();
  for (const sub of subscribers) {
    if (!sub.page) continue;
    subscriberMap.set(sub.id, {
      id: sub.id,
      pageId: sub.pageId,
      pageName: sub.page.title,
      pageSlug: sub.page.slug,
      customDomain: sub.page.customDomain,
      senderDomain: verifiedSenderDomain(sub.page),
      channelType: sub.channelType,
      email: sub.email ?? undefined,
      webhookUrl: sub.webhookUrl ?? undefined,
      slackChannelId: sub.slackChannelId ?? undefined,
      channelConfig: sub.channelConfig ?? undefined,
      token: sub.token ?? undefined,
      acceptedAt: sub.acceptedAt ?? undefined,
      unsubscribedAt: sub.unsubscribedAt ?? undefined,
      createdAt: sub.createdAt ?? undefined,
      componentIds: sub.components.map((c) => c.pageComponentId),
    });
  }

  return { updates, subscribers: subscriberMap };
}

export type ResolvedDelivery =
  | { status: "ready"; pageUpdate: PageUpdate; subscription: Subscription }
  | {
      status: "skip";
      reason:
        | "update_gone"
        | "subscriber_gone"
        | "unsubscribed"
        | "not_accepted"
        | "page_changed";
    };

/**
 * Looked up by the row's own subject key, so a row whose update was deleted and
 * whose id was reused never sends the new one.
 */
export function resolvePageUpdateDelivery(
  deliveries: PageUpdateDeliveries,
  row: DeliveryRowRef,
): ResolvedDelivery {
  const { payload } = row;
  const pageUpdate = deliveries.updates.get(row.subjectKey);
  if (!pageUpdate) return { status: "skip", reason: "update_gone" };
  const subscription = deliveries.subscribers.get(payload.subscriberId);
  if (!subscription) return { status: "skip", reason: "subscriber_gone" };
  // Subscriber ids are reused: one created after the row is not the one the
  // row was written for.
  if (
    subscription.createdAt &&
    Math.floor(subscription.createdAt.getTime() / 1000) > row.createdAt
  ) {
    return { status: "skip", reason: "subscriber_gone" };
  }
  if (subscription.unsubscribedAt) {
    return { status: "skip", reason: "unsubscribed" };
  }
  if (!subscription.acceptedAt) {
    return { status: "skip", reason: "not_accepted" };
  }
  if (subscription.pageId !== pageUpdate.pageId) {
    return { status: "skip", reason: "page_changed" };
  }
  return { status: "ready", pageUpdate, subscription };
}
