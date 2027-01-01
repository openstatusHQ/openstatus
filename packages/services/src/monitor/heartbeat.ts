import {
  and,
  db as defaultDb,
  eq,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from "@openstatus/db";
import {
  type HeartbeatPingKind,
  monitor,
  monitorHeartbeatState,
  selectMonitorSchema,
} from "@openstatus/db/src/schema";
import { dataRetentionCutoff } from "@openstatus/db/src/schema/plan/utils";
import { z } from "zod";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type DB,
  type ServiceContext,
  defaultTb,
  withTransaction,
} from "../context";
import { ForbiddenError, ValidationError } from "../errors";
import type { Monitor } from "../types";
import { emitEvent } from "../webhook/emit";
import {
  generateHeartbeatToken,
  getMonitorInWorkspace,
  monitorAuditSnapshot,
} from "./internal";
import {
  GetMonitorInput,
  ListHeartbeatPingsInput,
  RegenerateHeartbeatTokenInput,
  UpdateMonitorHeartbeatInput,
} from "./schemas";

export type HeartbeatState = {
  lastPingAt: Date | null;
  /** `fail` when the last ping was a `/fail`; null before the first ping. */
  lastPingKind: HeartbeatPingKind | null;
  nextDueAt: Date | null;
};

export function heartbeatDeadline(
  from: Date,
  config: { heartbeatPeriod: number | null; heartbeatGrace: number | null },
): Date {
  const seconds = (config.heartbeatPeriod ?? 0) + (config.heartbeatGrace ?? 0);
  return new Date(from.getTime() + seconds * 1000);
}

export function heartbeatConfigChanged(
  before: { heartbeatPeriod: number | null; heartbeatGrace: number | null },
  after: { heartbeatPeriod: number | null; heartbeatGrace: number | null },
): boolean {
  return (
    before.heartbeatPeriod !== after.heartbeatPeriod ||
    before.heartbeatGrace !== after.heartbeatGrace
  );
}

function assertHeartbeat(row: { jobType: string; id: number }) {
  if (row.jobType !== "heartbeat") {
    throw new ValidationError(`Monitor ${row.id} is not a heartbeat monitor`);
  }
}

/**
 * Re-anchor the deadline of a heartbeat that has been pinged at least once:
 * on `last-ping` after a config change, on `now` when it is resumed.
 * A heartbeat still waiting for its first ping keeps a NULL deadline.
 * A down heartbeat keeps its deadline on a config change: the sweep reads a
 * future deadline as "pinged again", and only a ping may recover it.
 */
export async function syncHeartbeatDeadline(args: {
  tx: DB;
  row: {
    id: number;
    jobType: string;
    status: string;
    heartbeatPeriod: number | null;
    heartbeatGrace: number | null;
  };
  anchor: "last-ping" | "now";
}): Promise<void> {
  const { tx, row, anchor } = args;
  if (row.jobType !== "heartbeat") return;
  if (anchor === "last-ping" && row.status === "error") return;

  const state = await tx
    .select()
    .from(monitorHeartbeatState)
    .where(eq(monitorHeartbeatState.monitorId, row.id))
    .get();
  if (!state?.lastPingAt) return;

  const from = anchor === "now" ? new Date() : state.lastPingAt;
  await tx
    .update(monitorHeartbeatState)
    .set({
      nextDueAt: heartbeatDeadline(from, row),
      // a resume starts fresh: a failure reported before the pause no longer counts
      ...(anchor === "now" ? { lastPingKind: "success" as const } : {}),
    })
    .where(eq(monitorHeartbeatState.monitorId, row.id));
}

export async function updateMonitorHeartbeat(args: {
  ctx: ServiceContext;
  input: UpdateMonitorHeartbeatInput;
}): Promise<Monitor> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorHeartbeatInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    assertHeartbeat(existing);

    const updated = await tx
      .update(monitor)
      .set({
        heartbeatPeriod: input.heartbeatPeriod,
        heartbeatGrace: input.heartbeatGrace,
        updatedAt: new Date(),
      })
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();

    // An unchanged save must not undo the fresh deadline a resume granted.
    if (heartbeatConfigChanged(existing, updated)) {
      await syncHeartbeatDeadline({ tx, row: updated, anchor: "last-ping" });
    }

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

    return selectMonitorSchema.parse(updated);
  });
}

export async function regenerateHeartbeatToken(args: {
  ctx: ServiceContext;
  input: RegenerateHeartbeatTokenInput;
}): Promise<Monitor> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = RegenerateHeartbeatTokenInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    assertHeartbeat(existing);

    const updated = await tx
      .update(monitor)
      .set({ heartbeatToken: generateHeartbeatToken(), updatedAt: new Date() })
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();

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

    return selectMonitorSchema.parse(updated);
  });
}

export async function getHeartbeatState(args: {
  ctx: ServiceContext;
  input: GetMonitorInput;
}): Promise<HeartbeatState> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const input = GetMonitorInput.parse(args.input);
  const db = ctx.db ?? defaultDb;

  const existing = await getMonitorInWorkspace({
    tx: db,
    id: input.id,
    workspaceId: ctx.workspace.id,
  });
  assertHeartbeat(existing);

  const state = await db
    .select()
    .from(monitorHeartbeatState)
    .where(eq(monitorHeartbeatState.monitorId, existing.id))
    .get();

  return {
    lastPingAt: state?.lastPingAt ?? null,
    lastPingKind: state?.lastPingAt ? state.lastPingKind : null,
    nextDueAt: state?.nextDueAt ?? null,
  };
}

export type HeartbeatPingResult =
  | { kind: "not-found" }
  | { kind: "paused"; monitorId: number; workspaceId: number }
  | { kind: "recorded"; monitorId: number; workspaceId: number };

/**
 * The public ping write: authenticated by the token alone and not audited,
 * like a check result. Only the deadline drives alerting; the sweep in
 * `apps/workflows` applies the transitions.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- public ping authenticated by its token, not audited like a check result
export async function recordHeartbeatPing(args: {
  token: string;
  at: Date;
  /** `fail` (the `/fail` URL) still resets the deadline, but keeps the heartbeat down. */
  kind?: HeartbeatPingKind;
  db?: DB;
}): Promise<HeartbeatPingResult> {
  const db = args.db ?? defaultDb;
  const row = await db
    .select({
      id: monitor.id,
      workspaceId: monitor.workspaceId,
      active: monitor.active,
      heartbeatPeriod: monitor.heartbeatPeriod,
      heartbeatGrace: monitor.heartbeatGrace,
    })
    .from(monitor)
    .where(
      and(
        eq(monitor.heartbeatToken, args.token),
        eq(monitor.jobType, "heartbeat"),
        isNull(monitor.deletedAt),
      ),
    )
    .get();
  if (!row?.workspaceId) return { kind: "not-found" };

  const ids = { monitorId: row.id, workspaceId: row.workspaceId };
  if (!row.active) return { kind: "paused", ...ids };

  const nextDueAt = heartbeatDeadline(args.at, row);
  const lastPingKind = args.kind ?? "success";
  await db
    .insert(monitorHeartbeatState)
    .values({
      monitorId: row.id,
      lastPingAt: args.at,
      firstPingAt: args.at,
      lastPingKind,
      nextDueAt,
    })
    .onConflictDoUpdate({
      target: monitorHeartbeatState.monitorId,
      set: {
        lastPingAt: args.at,
        // only a row that never pinged; one from before the column stays NULL
        // for the backfill rather than taking a late ping as its first
        firstPingAt: sql`CASE WHEN ${monitorHeartbeatState.lastPingAt} IS NULL THEN ${args.at.getTime()} ELSE ${monitorHeartbeatState.firstPingAt} END`,
        lastPingKind,
        nextDueAt,
      },
      // a slower, older ping must not pull the deadline back
      setWhere: or(
        isNull(monitorHeartbeatState.lastPingAt),
        lt(monitorHeartbeatState.lastPingAt, args.at),
      ),
    });
  return { kind: "recorded", ...ids };
}

export type HeartbeatPingLog = {
  id: string;
  timestamp: number;
  ip: string | null;
  method: string;
  userAgent: string | null;
  headers: Record<string, string>;
  body: string | null;
  bodyTruncated: boolean;
  kind: HeartbeatPingKind;
};

const storedHeaders = z.record(z.string(), z.string());

function parseHeaders(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    return storedHeaders.catch({}).parse(JSON.parse(raw));
  } catch {
    // stored cut at 4 KB, so the JSON can be incomplete
    return {};
  }
}

/**
 * Newest first; headers were redacted at capture time. `totalSize` counts the
 * whole window and is set only when the caller pages with `offset`.
 */
export async function listHeartbeatPings(args: {
  ctx: ServiceContext;
  input: ListHeartbeatPingsInput;
}): Promise<{
  data: HeartbeatPingLog[];
  nextCursor: number | null;
  totalSize?: number;
}> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const input = ListHeartbeatPingsInput.parse(args.input);
  // pings are the heartbeat's response logs, behind the same entitlement
  if (!ctx.workspace.limits["response-logs"]) {
    throw new ForbiddenError("Response logs are not enabled on this plan.");
  }
  const db = ctx.db ?? defaultDb;

  const existing = await getMonitorInWorkspace({
    tx: db,
    id: input.monitorId,
    workspaceId: ctx.workspace.id,
  });
  assertHeartbeat(existing);

  // pings have no storage TTL, so the plan's retention is enforced on read
  const cutoff = dataRetentionCutoff(
    ctx.workspace.limits["data-retention"],
  ).getTime();
  if (
    (input.toTimestamp !== undefined && input.toTimestamp < cutoff) ||
    (input.cursor !== undefined && input.cursor <= cutoff)
  ) {
    return {
      data: [],
      nextCursor: null,
      totalSize: input.offset !== undefined ? 0 : undefined,
    };
  }

  const tb = ctx.tb ?? defaultTb;
  const window = {
    monitorId: String(existing.id),
    fromDate: Math.max(input.fromTimestamp ?? cutoff, cutoff),
    toDate: input.toTimestamp,
    kinds: input.kinds?.length ? input.kinds : undefined,
  };
  const result = await tb.heartbeatList({
    ...window,
    cursor: input.cursor,
    offset: input.offset,
    limit: input.limit,
  });

  let totalSize: number | undefined;
  if (input.offset !== undefined) {
    totalSize = result.data[0]?.total;
    // The count rides on the rows, so a page past the end carries none.
    if (totalSize === undefined && input.offset > 0) {
      const first = await tb.heartbeatList({ ...window, offset: 0, limit: 1 });
      totalSize = first.data[0]?.total;
    }
    totalSize ??= 0;
  }

  const data = result.data.map((row) => ({
    id: row.id,
    timestamp: row.timestamp,
    ip: row.ip,
    method: row.method,
    userAgent: row.userAgent,
    headers: parseHeaders(row.headers),
    body: row.body,
    bodyTruncated: row.bodyTruncated === 1,
    kind: row.kind,
  }));
  const last = data.at(-1);
  return {
    data,
    nextCursor: data.length === input.limit && last ? last.timestamp : null,
    totalSize,
  };
}

export type HeartbeatPingState = {
  at: Date;
  kind: HeartbeatPingKind;
  nextDueAt: Date | null;
};

/** Last ping per heartbeat monitor in the workspace; monitors never pinged are absent. */
export async function listHeartbeatStates(args: {
  ctx: ServiceContext;
  input: { monitorIds: number[] };
}): Promise<Map<number, HeartbeatPingState>> {
  const { ctx } = args;
  requireScope(ctx, "monitors:read");
  const ids = args.input.monitorIds;
  if (ids.length === 0) return new Map();

  const rows = await (ctx.db ?? defaultDb)
    .select({
      monitorId: monitorHeartbeatState.monitorId,
      lastPingAt: monitorHeartbeatState.lastPingAt,
      lastPingKind: monitorHeartbeatState.lastPingKind,
      nextDueAt: monitorHeartbeatState.nextDueAt,
    })
    .from(monitorHeartbeatState)
    .innerJoin(monitor, eq(monitor.id, monitorHeartbeatState.monitorId))
    .where(
      and(
        inArray(monitorHeartbeatState.monitorId, ids),
        eq(monitor.workspaceId, ctx.workspace.id),
        eq(monitor.jobType, "heartbeat"),
        isNull(monitor.deletedAt),
      ),
    )
    .all();

  const states = new Map<number, HeartbeatPingState>();
  for (const row of rows) {
    if (row.lastPingAt) {
      states.set(row.monitorId, {
        at: row.lastPingAt,
        kind: row.lastPingKind,
        nextDueAt: row.nextDueAt,
      });
    }
  }
  return states;
}
