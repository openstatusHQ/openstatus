import { and, asc, eq } from "@openstatus/db";
import {
  DRAFT_MAX_TTL_MS,
  type Draft,
  type DraftAuthor,
  type DraftEntityType,
  draft,
  maintenance,
  maintenanceUpdate,
  maintenancesToPageComponents,
  statusReport,
  statusReportUpdate,
  statusReportsToPageComponents,
} from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { isCredential } from "../auth";
import type { DB, ServiceContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { emitEvent } from "../webhook/emit";
import { type AnyDraftable, type DraftSummary, findDraftable } from "./define";

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

/** A draft row plus what every surface derives from it. */
export type DraftView = Draft & {
  /** Past `expiresAt` while still pending: it can no longer be published. */
  expired: boolean;
  /** Title and text from the stored input; null when the verb is no longer registered. */
  summary: DraftSummary | null;
  /** Names this version of the draft; it changes with every edit. */
  version: string;
};

export function isExpired(row: Draft, now = new Date()): boolean {
  return row.status === "pending" && row.expiresAt.getTime() <= now.getTime();
}

export function toDraftView(row: Draft, now = new Date()): DraftView {
  const registration = findDraftable(row.verb);
  let summary: DraftSummary | null = null;
  if (registration) {
    const parsed = registration.schema.safeParse(row.input);
    if (parsed.success) summary = registration.summarize(parsed.data);
  }
  return {
    ...row,
    expired: isExpired(row, now),
    summary,
    version: draftVersionOf(row),
  };
}

/** The version a caller reads and sends back: the row's revision, as an opaque string. */
export function draftVersionOf(row: Pick<Draft, "revision">): string {
  return String(row.revision);
}

/** Refuses a write made on another version than the one the caller read. */
export function assertVersion(row: Draft, version: string | undefined): void {
  if (version !== undefined && version !== draftVersionOf(row)) {
    throw new ConflictError(
      `Draft ${row.id} was edited after you read it. Read it again first.`,
    );
  }
}

export function getRegistration(verb: string): AnyDraftable {
  const registration = findDraftable(verb);
  if (!registration) {
    throw new ConflictError(
      `The verb ${verb} is no longer draftable. Discard this draft.`,
    );
  }
  return registration;
}

/** An agent turn, or a credential acting on its own, drafts as `agent`. */
export function draftedByOf(ctx: ServiceContext): DraftAuthor {
  return ctx.via === "agent" || isCredential(ctx) ? "agent" : "user";
}

/** Dates become ISO strings, as the row stores them; the schema coerces them back. */
export function toStoredInput(input: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(input)) as Record<string, unknown>;
}

export function parseInput<I>(registration: AnyDraftable, input: unknown): I {
  const parsed = registration.schema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.message, parsed.error);
  }
  return parsed.data as I;
}

/**
 * The default expiry of a new draft. A moment from the input that is already
 * past (a maintenance scheduled for earlier today) falls back to 24 hours.
 */
export function defaultExpiresAt(
  registration: AnyDraftable,
  input: unknown,
  now: Date,
): Date {
  const { ttl } = registration;
  let at: Date;
  if (typeof ttl === "function") {
    const fromInput = ttl(input);
    at =
      fromInput.getTime() > now.getTime()
        ? fromInput
        : new Date(now.getTime() + DEFAULT_TTL_MS);
  } else {
    at = new Date(now.getTime() + ttl.hours * 60 * 60 * 1000);
  }
  return clampExpiresAt(at, now);
}

/** No draft stays publishable for more than 30 days after it was created. */
export function clampExpiresAt(at: Date, createdAt: Date): Date {
  const latest = createdAt.getTime() + DRAFT_MAX_TTL_MS;
  return at.getTime() > latest ? new Date(latest) : at;
}

/** A caller's expiry: in the future, and within 30 days of the draft's creation. */
export function assertExpiresAt(at: Date, createdAt: Date, now: Date): void {
  if (at.getTime() <= now.getTime()) {
    throw new ValidationError("expiresAt must be in the future.");
  }
  if (at.getTime() > createdAt.getTime() + DRAFT_MAX_TTL_MS) {
    throw new ValidationError(
      "A draft can be kept for at most 30 days after it was created.",
    );
  }
}

// Web Crypto: this package runs on every runtime, so no node built-in.
async function fingerprintOf(parts: unknown): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(parts)),
  );
  return [...new Uint8Array(digest).slice(0, 16)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * A hash of the subject's public content, its updates and its components, or
 * `null` when the row is gone. Content, not `updatedAt` alone: that has
 * second resolution and says nothing of a deleted update or a removed
 * component. Named columns: a column added to these tables later must not
 * make every pending draft stale at deploy.
 */
export async function loadSubjectFingerprint(
  tx: DB,
  workspaceId: number,
  type: DraftEntityType,
  id: number,
): Promise<string | null> {
  switch (type) {
    case "status_report": {
      const row = await tx
        .select({
          status: statusReport.status,
          title: statusReport.title,
          pageId: statusReport.pageId,
          updatedAt: statusReport.updatedAt,
        })
        .from(statusReport)
        .where(
          and(
            eq(statusReport.id, id),
            eq(statusReport.workspaceId, workspaceId),
          ),
        )
        .get();
      if (!row) return null;
      const updates = await tx
        .select({
          id: statusReportUpdate.id,
          status: statusReportUpdate.status,
          date: statusReportUpdate.date,
          message: statusReportUpdate.message,
          updatedAt: statusReportUpdate.updatedAt,
        })
        .from(statusReportUpdate)
        .where(eq(statusReportUpdate.statusReportId, id))
        .orderBy(asc(statusReportUpdate.id))
        .all();
      const components = await tx
        .select({ id: statusReportsToPageComponents.pageComponentId })
        .from(statusReportsToPageComponents)
        .where(eq(statusReportsToPageComponents.statusReportId, id))
        .orderBy(asc(statusReportsToPageComponents.pageComponentId))
        .all();
      return fingerprintOf([row, updates, components]);
    }
    case "maintenance": {
      const row = await tx
        .select({
          title: maintenance.title,
          from: maintenance.from,
          to: maintenance.to,
          pageId: maintenance.pageId,
          updatedAt: maintenance.updatedAt,
        })
        .from(maintenance)
        .where(
          and(eq(maintenance.id, id), eq(maintenance.workspaceId, workspaceId)),
        )
        .get();
      if (!row) return null;
      const updates = await tx
        .select({
          id: maintenanceUpdate.id,
          date: maintenanceUpdate.date,
          message: maintenanceUpdate.message,
          updatedAt: maintenanceUpdate.updatedAt,
        })
        .from(maintenanceUpdate)
        .where(eq(maintenanceUpdate.maintenanceId, id))
        .orderBy(asc(maintenanceUpdate.id))
        .all();
      const components = await tx
        .select({ id: maintenancesToPageComponents.pageComponentId })
        .from(maintenancesToPageComponents)
        .where(eq(maintenancesToPageComponents.maintenanceId, id))
        .orderBy(asc(maintenancesToPageComponents.pageComponentId))
        .all();
      return fingerprintOf([row, updates, components]);
    }
    default: {
      // a new entity type fails to compile here until it has a loader
      const unknown: never = type;
      throw new Error(`no subject loader for ${String(unknown)}`);
    }
  }
}

export async function getDraftInWorkspace(
  tx: DB,
  workspaceId: number,
  id: number,
): Promise<Draft> {
  const row = await tx
    .select()
    .from(draft)
    .where(and(eq(draft.id, id), eq(draft.workspaceId, workspaceId)))
    .get();
  if (!row) throw new NotFoundError("draft", id);
  return row;
}

/** The audit row and the webhook event of a change to a draft row. */
export async function emitDraftChanged(
  tx: DB,
  ctx: ServiceContext,
  before: Draft,
  after: Draft,
  /** Why, when it is not a person's own choice: `expired`, `abandoned`. */
  reason?: string,
): Promise<void> {
  await emitAudit(tx, ctx, {
    action: "draft.update",
    entityType: "draft",
    entityId: after.id,
    before,
    after,
    metadata: { verb: after.verb, ...(reason ? { reason } : {}) },
  });
  await emitEvent(tx, ctx, {
    type: "draft.updated",
    data: { draft: String(after.id) },
  });
}

/** Marks a pending draft discarded, with its audit row and event. */
export async function discardRow(
  tx: DB,
  ctx: ServiceContext,
  row: Draft,
  updatedBy: number | null,
  reason?: string,
): Promise<Draft> {
  const discarded = await tx
    .update(draft)
    .set({ status: "discarded", updatedAt: new Date(), updatedBy })
    .where(eq(draft.id, row.id))
    .returning()
    .get();
  await emitDraftChanged(tx, ctx, row, discarded, reason);
  return discarded;
}
