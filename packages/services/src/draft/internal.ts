import { and, eq, max } from "@openstatus/db";
import {
  DRAFT_MAX_TTL_MS,
  type Draft,
  type DraftAuthor,
  type DraftEntityType,
  draft,
  maintenance,
  maintenanceUpdate,
  statusReport,
  statusReportUpdate,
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

/**
 * Names one version of a draft's content. `updatedAt` has second resolution,
 * so an edit in the same second is told apart by the input's hash (FNV-1a).
 */
export function draftVersionOf(
  row: Pick<Draft, "updatedAt" | "input">,
): string {
  let hash = 0x811c9dc5;
  const text = JSON.stringify(row.input);
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${row.updatedAt.getTime()}-${(hash >>> 0).toString(16)}`;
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

const latest = (...dates: (Date | null | undefined)[]): Date =>
  new Date(Math.max(0, ...dates.map((d) => d?.getTime() ?? 0)));

/**
 * When the subject row or its newest update last changed (a back-dated update
 * does not bump its parent), or `null` when it is gone. Second resolution.
 */
export async function loadSubjectVersion(
  tx: DB,
  workspaceId: number,
  type: DraftEntityType,
  id: number,
): Promise<Date | null> {
  if (type === "status_report") {
    const row = await tx
      .select({ updatedAt: statusReport.updatedAt })
      .from(statusReport)
      .where(
        and(eq(statusReport.id, id), eq(statusReport.workspaceId, workspaceId)),
      )
      .get();
    if (!row) return null;
    const updates = await tx
      .select({ updatedAt: max(statusReportUpdate.updatedAt) })
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.statusReportId, id))
      .get();
    return latest(row.updatedAt, updates?.updatedAt);
  }
  const row = await tx
    .select({ updatedAt: maintenance.updatedAt })
    .from(maintenance)
    .where(
      and(eq(maintenance.id, id), eq(maintenance.workspaceId, workspaceId)),
    )
    .get();
  if (!row) return null;
  const updates = await tx
    .select({ updatedAt: max(maintenanceUpdate.updatedAt) })
    .from(maintenanceUpdate)
    .where(eq(maintenanceUpdate.maintenanceId, id))
    .get();
  return latest(row.updatedAt, updates?.updatedAt);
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
): Promise<void> {
  await emitAudit(tx, ctx, {
    action: "draft.update",
    entityType: "draft",
    entityId: after.id,
    before,
    after,
    metadata: { verb: after.verb },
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
): Promise<Draft> {
  const discarded = await tx
    .update(draft)
    .set({ status: "discarded", updatedAt: new Date(), updatedBy })
    .where(eq(draft.id, row.id))
    .returning()
    .get();
  await emitDraftChanged(tx, ctx, row, discarded);
  return discarded;
}
