import {
  type Assertion,
  DnsRecordAssertion,
  HeaderAssertion,
  JsonBodyAssertion,
  StatusAssertion,
  TextBodyAssertion,
  serialize,
} from "@openstatus/assertions";
import { and, eq, inArray, isNull, notInArray } from "@openstatus/db";
import {
  monitor,
  monitorStatusTable,
  monitorTag,
  notification,
  privateLocation,
  privateLocationMonitorStatus,
} from "@openstatus/db/src/schema";
import {
  freeFlyRegions,
  monitorRegions,
} from "@openstatus/db/src/schema/constants";
import { regionDict } from "@openstatus/regions";
import { statusRegions, uniqueRegions } from "@openstatus/utils";
import { z } from "zod";

import { auditFingerprint } from "../audit/redact";
import type { DB, ServiceContext } from "../context";
import {
  ForbiddenError,
  LimitExceededError,
  NotFoundError,
  ValidationError,
} from "../errors";
import { isFeatureEnabled } from "../features";
import { resolveOpenMonitorIncidents } from "../monitor-incident/internal";
import { toBase64Url } from "../oauth/crypto";
import type { Workspace } from "../types";

/** Load a monitor by id, scoped to the workspace and excluding soft-deleted. */
export async function getMonitorInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}) {
  const { tx, id, workspaceId } = args;
  const row = await tx
    .select()
    .from(monitor)
    .where(
      and(
        eq(monitor.id, id),
        eq(monitor.workspaceId, workspaceId),
        isNull(monitor.deletedAt),
      ),
    )
    .get();
  if (!row) throw new NotFoundError("monitor", id);
  return row;
}

/** Like getMonitorInWorkspace, but a monitor deleted since still resolves (it owns its frozen months). */
export async function getMonitorInWorkspaceIncludingDeleted(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}) {
  const row = await args.tx
    .select({ workspaceId: monitor.workspaceId })
    .from(monitor)
    .where(
      and(eq(monitor.id, args.id), eq(monitor.workspaceId, args.workspaceId)),
    )
    .get();
  if (!row) throw new NotFoundError("monitor", args.id);
  return row;
}

/** First of `ids` that is not a live monitor of the workspace, if any. */
export async function findMissingMonitorId(args: {
  tx: DB;
  workspaceId: number;
  ids: number[];
}): Promise<number | undefined> {
  const ids = [...new Set(args.ids)];
  if (ids.length === 0) return undefined;
  const rows = await args.tx
    .select({ id: monitor.id })
    .from(monitor)
    .where(
      and(
        inArray(monitor.id, ids),
        eq(monitor.workspaceId, args.workspaceId),
        isNull(monitor.deletedAt),
      ),
    )
    .all();
  const found = new Set(rows.map((r) => r.id));
  return ids.find((id) => !found.has(id));
}

/**
 * Run before the update that pauses the monitors: a paused monitor is not
 * failing and its open outages auto-resolve. Stale per-region failures would
 * reopen an outage on resume before any check ran, so they reset too.
 */
export async function resetMonitorsForPause(args: {
  tx: DB;
  ctx: ServiceContext;
  monitorIds: number[];
}): Promise<void> {
  const { tx, ctx, monitorIds } = args;
  if (monitorIds.length === 0) return;
  await tx
    .update(monitor)
    .set({ status: "active" })
    .where(
      and(
        inArray(monitor.id, monitorIds),
        eq(monitor.workspaceId, ctx.workspace.id),
      ),
    )
    .run();
  await tx
    .update(monitorStatusTable)
    .set({ status: "active" })
    .where(inArray(monitorStatusTable.monitorId, monitorIds))
    .run();
  await tx
    .update(privateLocationMonitorStatus)
    .set({ status: "active" })
    .where(inArray(privateLocationMonitorStatus.monitorId, monitorIds))
    .run();
  await resolveOpenMonitorIncidents({ tx, ctx, monitorIds });
}

/**
 * Run after an update that may have changed the monitor's regions: a removed
 * region's row would be read as its last status if the region were added back.
 */
export async function pruneRegionStatuses(args: {
  tx: DB;
  before: { regions: string };
  after: { id: number; jobType: string; regions: string };
}): Promise<void> {
  const { tx, before, after } = args;
  if (before.regions === after.regions) return;
  const kept = statusRegions({
    jobType: after.jobType,
    regions: uniqueRegions(after.regions),
  });
  await tx
    .delete(monitorStatusTable)
    .where(
      and(
        eq(monitorStatusTable.monitorId, after.id),
        notInArray(monitorStatusTable.region, kept),
      ),
    )
    .run();
}

/** Validate that tag ids exist and belong to the workspace. */
export async function validateTagIds(args: {
  tx: DB;
  workspaceId: number;
  tagIds: ReadonlyArray<number>;
}): Promise<number[]> {
  const { tx, workspaceId, tagIds } = args;
  if (tagIds.length === 0) return [];
  const ids = Array.from(new Set(tagIds));
  const rows = await tx
    .select({ id: monitorTag.id })
    .from(monitorTag)
    .where(
      and(inArray(monitorTag.id, ids), eq(monitorTag.workspaceId, workspaceId)),
    )
    .all();
  const valid = new Set(rows.map((r) => r.id));
  for (const id of ids) {
    if (!valid.has(id))
      throw new ForbiddenError(`Tag ${id} is not accessible.`);
  }
  return ids;
}

/** Validate that notification ids exist and belong to the workspace. */
export async function validateNotificationIds(args: {
  tx: DB;
  workspaceId: number;
  notificationIds: ReadonlyArray<number>;
}): Promise<number[]> {
  const { tx, workspaceId, notificationIds } = args;
  if (notificationIds.length === 0) return [];
  const ids = Array.from(new Set(notificationIds));
  const rows = await tx
    .select({ id: notification.id })
    .from(notification)
    .where(
      and(
        inArray(notification.id, ids),
        eq(notification.workspaceId, workspaceId),
      ),
    )
    .all();
  const valid = new Set(rows.map((r) => r.id));
  for (const id of ids) {
    if (!valid.has(id)) {
      throw new ForbiddenError(`Notification ${id} is not accessible.`);
    }
  }
  return ids;
}

/** Validate that private location ids exist and belong to the workspace. */
export async function validatePrivateLocationIds(args: {
  tx: DB;
  workspaceId: number;
  privateLocationIds: ReadonlyArray<number>;
}): Promise<number[]> {
  const { tx, workspaceId, privateLocationIds } = args;
  if (privateLocationIds.length === 0) return [];
  const ids = Array.from(new Set(privateLocationIds));
  const rows = await tx
    .select({ id: privateLocation.id })
    .from(privateLocation)
    .where(
      and(
        inArray(privateLocation.id, ids),
        eq(privateLocation.workspaceId, workspaceId),
      ),
    )
    .all();
  const valid = new Set(rows.map((r) => r.id));
  for (const id of ids) {
    if (!valid.has(id)) {
      throw new ForbiddenError(`Private location ${id} is not accessible.`);
    }
  }
  return ids;
}

/** Translate UI `{key,value}[]` headers into the stored JSON string, or `null`. */
export function headersToDbJson(
  headers: ReadonlyArray<{ key: string; value: string }> | undefined,
): string | undefined {
  if (headers === undefined) return undefined;
  return JSON.stringify(headers);
}

/**
 * Build an `Assertion[]` from a UI discriminated-union list and serialise to
 * the stored JSON string. `null` means "no assertions configured".
 */
export function serialiseAssertions(
  list: ReadonlyArray<{ type: string } & Record<string, unknown>> | undefined,
): string {
  const assertions: Assertion[] = [];
  for (const a of list ?? []) {
    if (a.type === "status") assertions.push(new StatusAssertion(a as never));
    else if (a.type === "header")
      assertions.push(new HeaderAssertion(a as never));
    else if (a.type === "textBody")
      assertions.push(new TextBodyAssertion(a as never));
    else if (a.type === "jsonBody")
      assertions.push(new JsonBodyAssertion(a as never));
    else if (a.type === "dnsRecord")
      assertions.push(new DnsRecordAssertion(a as never));
  }
  return serialize(assertions);
}

/**
 * Pick the default regions for a new monitor based on the workspace's plan.
 * Matches the old tRPC "randomly choose 4 free regions / 6 paid regions,
 * excluding deprecated" logic.
 */
export function pickDefaultRegions(workspace: Workspace): {
  regions: string[];
  periodicity: "30m" | "1m";
} {
  const selectable =
    workspace.plan === "free" ? freeFlyRegions : monitorRegions;
  const count = workspace.plan === "free" ? 4 : 6;
  const gcpEnabled = isFeatureEnabled(workspace, "gcp-regions");
  const regions = [...selectable]
    .filter((r) => {
      const info = regionDict[r];
      return !info.deprecated && (gcpEnabled || info.provider !== "gcp");
    })
    .sort(() => 0.5 - Math.random())
    .slice(0, count);
  // Self-hosted instances have no public probes, and a stored cloud region
  // stops private-location failures from opening outages.
  const isSelfHost = z.stringbool().catch(false).parse(process.env.SELF_HOST);
  return {
    regions: isSelfHost ? [] : regions,
    periodicity: workspace.plan === "free" ? "30m" : "1m",
  };
}

/**
 * Drop the retired regions a monitor still stores from the list a client sends
 * back. They get no checker task and no form lists them, so a client that
 * echoes the stored regions cannot remove them, and the plan check would
 * reject every save. A retired region the monitor does not have is kept, so
 * adding one still fails that check.
 */
export function dropStoredRetiredRegions(
  regions: ReadonlyArray<string>,
  stored: string,
): string[] {
  const storedRegions = new Set<string>(uniqueRegions(stored));
  return regions.filter(
    (r) =>
      !(
        storedRegions.has(r) &&
        regionDict[r as keyof typeof regionDict]?.deprecated
      ),
  );
}

/** The `timeout` column's default: what a monitor created without one gets. */
const DEFAULT_TIMEOUT_MS = 45_000;

/**
 * A check slower than `timeout` fails, so a higher degraded threshold is never
 * reached. `timeout` left `undefined` means the column default.
 */
export function assertDegradedWithinTimeout(args: {
  timeout?: number;
  degradedAfter?: number | null;
}) {
  const timeout = args.timeout ?? DEFAULT_TIMEOUT_MS;
  if (args.degradedAfter != null && args.degradedAfter > timeout) {
    throw new ValidationError(
      `Degraded threshold (${args.degradedAfter}ms) cannot be higher than the timeout (${timeout}ms)`,
    );
  }
}

/**
 * Enforce the plan's periodicity, region-count and region-access limits on
 * a monitor's scheduling. Shared by every path that writes them so a clone
 * (or a source that predates a downgrade) can't carry out-of-plan values.
 * A field left `undefined` isn't being written and isn't checked, so a
 * partial update of a monitor that predates a downgrade still goes through.
 *
 * `storedRegions` is what the monitor has now. Those pass the region-access
 * check: a workspace's stored region list can lag behind the regions create
 * picks by default, and rejecting them would block every save of the form,
 * which sends the regions back with each periodicity change. They still count
 * against `max-regions`.
 */
export function assertSchedulingWithinPlan(
  workspace: Pick<Workspace, "id" | "limits">,
  scheduling: { periodicity?: string; regions?: ReadonlyArray<string> },
  storedRegions = "",
): void {
  const { limits } = workspace;
  const { periodicity, regions } = scheduling;
  if (
    periodicity !== undefined &&
    !limits.periodicity.includes(
      periodicity as (typeof limits)["periodicity"][number],
    )
  ) {
    throw new LimitExceededError("periodicity", limits.periodicity.length);
  }
  if (regions === undefined) return;
  if (limits["max-regions"] < regions.length) {
    throw new LimitExceededError("max-regions", limits["max-regions"]);
  }
  const stored = new Set<string>(uniqueRegions(storedRegions));
  if (
    !isFeatureEnabled(workspace, "gcp-regions") &&
    regions.some(
      (r) =>
        !stored.has(r) &&
        regionDict[r as keyof typeof regionDict]?.provider === "gcp",
    )
  ) {
    throw new ForbiddenError("Feature not enabled: gcp-regions");
  }
  if (
    !regions.every(
      (r) =>
        stored.has(r) ||
        // A workspace's stored list can still name a retired region.
        (!regionDict[r as keyof typeof regionDict]?.deprecated &&
          limits.regions.includes(r as (typeof limits)["regions"][number])),
    )
  ) {
    throw new LimitExceededError("regions", limits.regions.length);
  }
}

// The token authenticates pings; keep a fingerprint so a rotation still diffs
// without storing any of it. Web Crypto keeps this module Edge-safe.
export async function monitorAuditSnapshot<
  T extends { heartbeatToken: string | null },
>(row: T): Promise<T> {
  if (!row.heartbeatToken) return row;
  return { ...row, heartbeatToken: await auditFingerprint(row.heartbeatToken) };
}

// Ping details are private and a heartbeat has no latency to chart, so the
// public monitor pages never show one.
export function assertHeartbeatNotPublic(
  row: { jobType: string },
  isPublic: boolean | undefined,
) {
  if (row.jobType === "heartbeat" && isPublic) {
    throw new ValidationError("Heartbeat monitors cannot be public");
  }
}

export function generateHeartbeatToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}
