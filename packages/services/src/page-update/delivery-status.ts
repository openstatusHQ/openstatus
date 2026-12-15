import { and, desc, eq, inArray, sql } from "@openstatus/db";
import type { RequiredScope } from "@openstatus/db/src/schema";
import {
  maintenance,
  maintenanceUpdate,
  outbox,
  outboxDeadLetter,
  outboxSummary,
  page,
  pageSubscriber,
  statusReport,
  statusReportUpdate,
} from "@openstatus/db/src/schema";
import { z } from "zod";

import { matchesScope, requireScope } from "../auth";
import { type DB, type ServiceContext, getReadDb } from "../context";
import { NotFoundError } from "../errors";
import {
  type PageUpdateType,
  pageUpdateEmail,
  pageUpdateFanout,
  pageUpdateSubjectKey,
  pageUpdateTypes,
} from "./kinds";

// Counts are recipients: every channel writes one row per subscriber. The
// fan-out row shares the subject key but is no recipient, so it is left out of
// every count and only decides `queued`, `failed` and `partial`.

export const GetPageUpdateDeliveryInput = z.object({
  type: z.enum(pageUpdateTypes),
  updateId: z.number().int().positive(),
});
export type GetPageUpdateDeliveryInput = z.input<
  typeof GetPageUpdateDeliveryInput
>;

/** The most update ids one list call takes; the dashboard sends the newest. */
export const MAX_DELIVERY_UPDATE_IDS = 2_000;

/** Update ids per read: two statements each, with a bounded `IN` list. */
const DELIVERY_READ_CHUNK = 200;

/** A timeline's worth of updates; the dashboard asks once per timeline. */
export const ListPageUpdateDeliveriesInput = z.object({
  type: z.enum(pageUpdateTypes),
  updateIds: z.array(z.number().int().positive()).max(MAX_DELIVERY_UPDATE_IDS),
});
export type ListPageUpdateDeliveriesInput = z.input<
  typeof ListPageUpdateDeliveriesInput
>;

export const ListPageUpdateFailuresInput = GetPageUpdateDeliveryInput.extend({
  limit: z.number().int().min(1).max(200).default(50),
});
export type ListPageUpdateFailuresInput = z.input<
  typeof ListPageUpdateFailuresInput
>;

/**
 * `none`: never went through the outbox. `queued`: only the fan-out row exists.
 * `failed`: the fan-out was dead-lettered before writing any recipient row.
 */
export type PageUpdateDeliveryState =
  | "none"
  | "queued"
  | "sending"
  | "failed"
  | "done";

export type PageUpdateDelivery = {
  state: PageUpdateDeliveryState;
  delivered: number;
  pending: number;
  failed: number;
  skipped: number;
  canceled: number;
  /** The fan-out died after writing some rows: the rest were never sent anything. */
  partial: boolean;
};

export type PageUpdateChannel = "email" | "webhook" | "slack";

export type PageUpdateFailure = {
  id: number;
  /** `fanout`: the update was never expanded into deliveries. */
  channel: PageUpdateChannel | "fanout";
  /** `null` for a deleted subscriber, the fan-out, or a caller without `subscribers:read`. */
  recipient: string | null;
  finalError: string | null;
  attempts: number;
  diedAt: Date;
};

const CHANNEL_BY_KIND: Record<string, PageUpdateChannel> = {
  "page_update.email": "email",
  "page_update.webhook": "webhook",
  "page_update.slack": "slack",
};

const FANOUT = pageUpdateFanout.kind;

/** Like `requireScope`, but answers instead of throwing. */
function holdsScope(ctx: ServiceContext, scope: RequiredScope): boolean {
  const { actor } = ctx;
  if (actor.type !== "apiKey" && actor.type !== "mcp") return true;
  return matchesScope(actor.scopes, scope);
}

/** The subject key of each of these updates that exists in the workspace. */
async function subjectKeysInWorkspace(args: {
  db: DB;
  type: PageUpdateType;
  updateIds: number[];
  workspaceId: number;
}): Promise<Map<number, string>> {
  const { db, type, updateIds, workspaceId } = args;
  if (updateIds.length === 0) return new Map();
  const rows =
    type === "status_report_update"
      ? await db
          .select({
            id: statusReportUpdate.id,
            createdAt: statusReportUpdate.createdAt,
          })
          .from(statusReportUpdate)
          .innerJoin(
            statusReport,
            eq(statusReport.id, statusReportUpdate.statusReportId),
          )
          .where(
            and(
              inArray(statusReportUpdate.id, updateIds),
              eq(statusReport.workspaceId, workspaceId),
            ),
          )
          .all()
      : await db
          .select({
            id: maintenanceUpdate.id,
            createdAt: maintenanceUpdate.createdAt,
          })
          .from(maintenanceUpdate)
          .innerJoin(
            maintenance,
            eq(maintenance.id, maintenanceUpdate.maintenanceId),
          )
          .where(
            and(
              inArray(maintenanceUpdate.id, updateIds),
              eq(maintenance.workspaceId, workspaceId),
            ),
          )
          .all();
  return new Map(
    rows.map((r) => [r.id, pageUpdateSubjectKey(type, r.id, r.createdAt)]),
  );
}

/** Throws `NotFoundError` unless the update exists in the caller's workspace. */
async function subjectKeyInWorkspace(args: {
  db: DB;
  type: PageUpdateType;
  updateId: number;
  workspaceId: number;
}): Promise<string> {
  const keys = await subjectKeysInWorkspace({
    ...args,
    updateIds: [args.updateId],
  });
  const key = keys.get(args.updateId);
  if (!key) throw new NotFoundError(args.type, args.updateId);
  return key;
}

type Tally = {
  delivered: number;
  skipped: number;
  canceled: number;
  pending: number;
  failed: number;
};

const emptyTally = (): Tally => ({
  delivered: 0,
  skipped: 0,
  canceled: 0,
  pending: 0,
  failed: 0,
});

/**
 * Summary plus `outbox` plus `outbox_dead_letter`: a row is in exactly one, so
 * retention does not change the totals. One statement, so all read one state.
 */
async function readDeliveries(args: {
  db: DB;
  workspaceId: number;
  subjectKeys: string[];
}): Promise<Map<string, PageUpdateDelivery>> {
  const { db, workspaceId, subjectKeys } = args;
  const result = new Map<string, PageUpdateDelivery>();
  if (subjectKeys.length === 0) return result;

  const keys = sql.join(
    subjectKeys.map((k) => sql`${k}`),
    sql`, `,
  );
  const rows = await db.all<{
    subject: string;
    fanout: number;
    delivered: number | null;
    skipped: number | null;
    canceled: number | null;
    pending: number | null;
    failed: number | null;
  }>(sql`
    SELECT ${outbox.subjectKey} AS subject, ${outbox.kind} = ${FANOUT} AS fanout,
      sum(${outbox.deliveryStatus} = 'settled' AND ${outbox.outcome} = 'delivered') AS delivered,
      sum(${outbox.deliveryStatus} = 'settled' AND ${outbox.outcome} = 'skipped') AS skipped,
      sum(${outbox.deliveryStatus} = 'settled' AND ${outbox.outcome} = 'canceled') AS canceled,
      sum(${outbox.deliveryStatus} = 'pending') AS pending,
      0 AS failed
    FROM ${outbox}
    WHERE ${outbox.workspaceId} = ${workspaceId} AND ${outbox.subjectKey} IN (${keys})
    GROUP BY 1, 2
    UNION ALL
    SELECT ${outboxDeadLetter.subjectKey}, ${outboxDeadLetter.kind} = ${FANOUT},
      0, 0, 0, 0, count(*)
    FROM ${outboxDeadLetter}
    WHERE ${outboxDeadLetter.workspaceId} = ${workspaceId} AND ${outboxDeadLetter.subjectKey} IN (${keys})
    GROUP BY 1, 2
    UNION ALL
    SELECT ${outboxSummary.subjectKey}, ${outboxSummary.kind} = ${FANOUT},
      sum(${outboxSummary.delivered}), sum(${outboxSummary.skipped}),
      sum(${outboxSummary.canceled}), 0, sum(${outboxSummary.failed})
    FROM ${outboxSummary}
    WHERE ${outboxSummary.workspaceId} = ${workspaceId} AND ${outboxSummary.subjectKey} IN (${keys})
    GROUP BY 1, 2
  `);

  const tallies = new Map<string, { recipients: Tally; fanout: Tally }>();
  for (const row of rows) {
    const entry = tallies.get(row.subject) ?? {
      recipients: emptyTally(),
      fanout: emptyTally(),
    };
    const tally = Number(row.fanout) ? entry.fanout : entry.recipients;
    tally.delivered += Number(row.delivered ?? 0);
    tally.skipped += Number(row.skipped ?? 0);
    tally.canceled += Number(row.canceled ?? 0);
    tally.pending += Number(row.pending ?? 0);
    tally.failed += Number(row.failed ?? 0);
    tallies.set(row.subject, entry);
  }

  for (const key of subjectKeys) {
    const entry = tallies.get(key);
    if (!entry) {
      result.set(key, { state: "none", ...emptyTally(), partial: false });
      continue;
    }
    const counts = entry.recipients;
    const recipients =
      counts.delivered +
      counts.pending +
      counts.failed +
      counts.skipped +
      counts.canceled;
    const fanoutPending = entry.fanout.pending > 0;
    // retention rolls a dead fan-out into the summary's `failed`
    const fanoutFailed = entry.fanout.failed > 0;

    let state: PageUpdateDeliveryState;
    if (counts.pending > 0) state = "sending";
    // the fan-out expands in slices, so it can still be pending once the
    // first slice is delivered
    else if (fanoutPending) state = recipients > 0 ? "sending" : "queued";
    else if (fanoutFailed && recipients === 0) state = "failed";
    else state = "done";

    result.set(key, {
      state,
      delivered: counts.delivered,
      pending: counts.pending,
      failed: counts.failed,
      skipped: counts.skipped,
      canceled: counts.canceled,
      partial: fanoutFailed && !fanoutPending && recipients > 0,
    });
  }
  return result;
}

/** Recipient counts of one update. */
export async function getPageUpdateDelivery(args: {
  ctx: ServiceContext;
  input: GetPageUpdateDeliveryInput;
}): Promise<PageUpdateDelivery> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  const input = GetPageUpdateDeliveryInput.parse(args.input);
  const db = getReadDb(ctx);
  const key = await subjectKeyInWorkspace({
    db,
    type: input.type,
    updateId: input.updateId,
    workspaceId: ctx.workspace.id,
  });
  const deliveries = await readDeliveries({
    db,
    workspaceId: ctx.workspace.id,
    subjectKeys: [key],
  });
  // safe because readDeliveries answers for every key it is given
  return deliveries.get(key) as PageUpdateDelivery;
}

/** An id that is not an update of the caller's workspace is left out. */
export async function listPageUpdateDeliveries(args: {
  ctx: ServiceContext;
  input: ListPageUpdateDeliveriesInput;
}): Promise<Map<number, PageUpdateDelivery>> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  const input = ListPageUpdateDeliveriesInput.parse(args.input);
  const db = getReadDb(ctx);
  const ids = [...new Set(input.updateIds)];
  const result = new Map<number, PageUpdateDelivery>();
  for (let i = 0; i < ids.length; i += DELIVERY_READ_CHUNK) {
    const keys = await subjectKeysInWorkspace({
      db,
      type: input.type,
      updateIds: ids.slice(i, i + DELIVERY_READ_CHUNK),
      workspaceId: ctx.workspace.id,
    });
    const deliveries = await readDeliveries({
      db,
      workspaceId: ctx.workspace.id,
      subjectKeys: [...keys.values()],
    });
    for (const [updateId, key] of keys) {
      const delivery = deliveries.get(key);
      if (delivery) result.set(updateId, delivery);
    }
  }
  return result;
}

function webhookHost(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    // never show the raw string: a webhook URL can carry a secret
    return "invalid URL";
  }
}

function slackChannel(sub: {
  channelConfig: string | null;
  name: string | null;
  slackChannelId: string | null;
}): string | null {
  try {
    const config = JSON.parse(sub.channelConfig ?? "{}") as {
      channelName?: unknown;
    };
    if (typeof config.channelName === "string" && config.channelName) {
      return `#${config.channelName}`;
    }
  } catch {
    // fall through to the stored label
  }
  return sub.name ?? sub.slackChannelId;
}

/**
 * Only as long as the dead letters live (90 days); counts outlive it in
 * `outbox_summary`. A dead fan-out is listed as channel `fanout`.
 */
export async function listPageUpdateFailures(args: {
  ctx: ServiceContext;
  input: ListPageUpdateFailuresInput;
}): Promise<PageUpdateFailure[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  const input = ListPageUpdateFailuresInput.parse(args.input);
  const db = getReadDb(ctx);
  const subjectKey = await subjectKeyInWorkspace({
    db,
    type: input.type,
    updateId: input.updateId,
    workspaceId: ctx.workspace.id,
  });
  const showRecipients = holdsScope(ctx, "subscribers:read");

  const dead = await db
    .select({
      id: outboxDeadLetter.id,
      kind: outboxDeadLetter.kind,
      payload: outboxDeadLetter.payload,
      attempts: outboxDeadLetter.attempts,
      finalError: outboxDeadLetter.finalError,
      diedAt: outboxDeadLetter.diedAt,
    })
    .from(outboxDeadLetter)
    .where(
      and(
        eq(outboxDeadLetter.subjectKey, subjectKey),
        eq(outboxDeadLetter.workspaceId, ctx.workspace.id),
      ),
    )
    .orderBy(desc(outboxDeadLetter.diedAt), desc(outboxDeadLetter.id))
    .limit(input.limit)
    .all();

  type Entry = {
    row: (typeof dead)[number];
    channel: PageUpdateFailure["channel"];
    subscriberId: number | null;
  };
  const entries = dead.flatMap((row): Entry[] => {
    if (row.kind === FANOUT) {
      return [{ row, channel: "fanout", subscriberId: null }];
    }
    const channel = CHANNEL_BY_KIND[row.kind];
    if (!channel) return [];
    // every delivery kind shares the email kind's payload schema
    const payload = pageUpdateEmail.payload.safeParse(row.payload);
    return [
      {
        row,
        channel,
        subscriberId: payload.success ? payload.data.subscriberId : null,
      },
    ];
  });

  const ids = showRecipients
    ? Array.from(
        new Set(
          entries.flatMap((e) =>
            e.subscriberId === null ? [] : [e.subscriberId],
          ),
        ),
      )
    : [];
  const subscribers =
    ids.length > 0
      ? await db
          .select({
            id: pageSubscriber.id,
            email: pageSubscriber.email,
            webhookUrl: pageSubscriber.webhookUrl,
            channelConfig: pageSubscriber.channelConfig,
            slackChannelId: pageSubscriber.slackChannelId,
            name: pageSubscriber.name,
          })
          .from(pageSubscriber)
          .innerJoin(page, eq(page.id, pageSubscriber.pageId))
          .where(
            and(
              inArray(pageSubscriber.id, ids),
              eq(page.workspaceId, ctx.workspace.id),
            ),
          )
          .all()
      : [];
  const byId = new Map(subscribers.map((s) => [s.id, s]));

  return entries.map(({ row, channel, subscriberId }) => {
    const sub = subscriberId === null ? undefined : byId.get(subscriberId);
    let recipient: string | null = null;
    if (sub && channel !== "fanout") {
      if (channel === "email") recipient = sub.email;
      else if (channel === "webhook") recipient = webhookHost(sub.webhookUrl);
      else recipient = slackChannel(sub);
    }
    return {
      id: row.id,
      channel,
      recipient,
      finalError: row.finalError,
      attempts: row.attempts,
      diedAt: new Date(row.diedAt * 1000),
    };
  });
}
