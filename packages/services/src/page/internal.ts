import {
  and,
  db as defaultDb,
  eq,
  inArray,
  isNull,
  ne,
  sql,
} from "@openstatus/db";
import { monitor, page } from "@openstatus/db/src/schema";
import {
  type pageAccessTypes,
  subdomainSafeList,
} from "@openstatus/db/src/schema/pages/constants";

import type { DB } from "../context";
import {
  ConflictError,
  ForbiddenError,
  LimitExceededError,
  NotFoundError,
  ValidationError,
} from "../errors";
import type { Workspace } from "../types";

/** Load a page by id, scoped to the workspace. Throws on miss. */
export async function getPageInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}) {
  const { tx, id, workspaceId } = args;
  const row = await tx
    .select()
    .from(page)
    .where(and(eq(page.id, id), eq(page.workspaceId, workspaceId)))
    .get();
  if (!row) throw new NotFoundError("page", id);
  return row;
}

/**
 * Assert a slug is free — rejects reserved subdomains and already-taken
 * slugs. Optionally exempts a page id (for updates where the current slug
 * shouldn't trip the check).
 */
export async function assertSlugAvailable(args: {
  tx: DB;
  slug: string;
  excludePageId?: number;
}): Promise<void> {
  const { tx, slug, excludePageId } = args;
  if (subdomainSafeList.includes(slug)) {
    throw new ConflictError(
      "This slug is already taken. Please choose another one.",
    );
  }
  const rows = await tx
    .select({ id: page.id })
    .from(page)
    .where(sql`lower(${page.slug}) = ${slug}`)
    .all();
  const conflicts = excludePageId
    ? rows.filter((r) => r.id !== excludePageId)
    : rows;
  if (conflicts.length > 0) {
    throw new ConflictError(
      "This slug is already taken. Please choose another one.",
    );
  }
}

/** Assert no other page, in any workspace, already serves this custom domain. */
export async function assertCustomDomainAvailable(args: {
  tx?: DB;
  customDomain: string | null | undefined;
  excludePageId?: number;
}): Promise<void> {
  const { tx = defaultDb, customDomain, excludePageId } = args;
  if (!customDomain) return;
  const rows = await tx
    .select({ id: page.id })
    .from(page)
    .where(sql`lower(${page.customDomain}) = ${customDomain.toLowerCase()}`)
    .all();
  if (rows.some((r) => r.id !== excludePageId)) {
    throw new ConflictError(
      "This domain is already used by another status page.",
    );
  }
}

export async function assertSenderDomainAvailable(args: {
  tx?: DB;
  senderDomain: string | null | undefined;
  excludePageId?: number;
}): Promise<void> {
  const { tx = defaultDb, senderDomain, excludePageId } = args;
  if (!senderDomain) return;
  const rows = await tx
    .select({ id: page.id })
    .from(page)
    .where(sql`lower(${page.senderDomain}) = ${senderDomain.toLowerCase()}`)
    .all();
  if (rows.some((r) => r.id !== excludePageId)) {
    throw new ConflictError(
      "This sender domain is already used by another status page.",
    );
  }
}

/** Validate monitor ids against the workspace's active (non-soft-deleted) set. */
export async function validateMonitorIdsActive(args: {
  tx: DB;
  workspaceId: number;
  monitorIds: ReadonlyArray<number>;
}): Promise<
  Array<{
    id: number;
    name: string;
    externalName: string | null;
    workspaceId: number | null;
  }>
> {
  const { tx, workspaceId, monitorIds } = args;
  if (monitorIds.length === 0) return [];
  const ids = Array.from(new Set(monitorIds));
  const rows = await tx
    .select({
      id: monitor.id,
      name: monitor.name,
      externalName: monitor.externalName,
      workspaceId: monitor.workspaceId,
    })
    .from(monitor)
    .where(
      and(
        inArray(monitor.id, ids),
        eq(monitor.workspaceId, workspaceId),
        eq(monitor.active, true),
        isNull(monitor.deletedAt),
      ),
    )
    .all();
  if (rows.length !== ids.length) {
    throw new ForbiddenError(
      "You don't have access to all the monitors or some monitors are inactive.",
    );
  }
  return rows;
}

/**
 * Plan gate for the access-type options on create / update. A private page kept
 * by a downgrade is locked too: without the plan it can only turn public.
 */
export function assertAccessTypeAllowed(
  workspace: Workspace,
  args: {
    accessType: (typeof pageAccessTypes)[number];
    passwordProtected?: boolean | null;
    allowedIpRanges?: ReadonlyArray<string> | null;
    allowIndex?: boolean;
  },
  current?: { allowIndex: boolean },
): void {
  const limits = workspace.limits;

  if (
    limits["password-protection"] === false &&
    (args.accessType === "password" || args.passwordProtected === true)
  ) {
    throw new LimitExceededError("password-protection", 0);
  }
  if (
    limits["email-domain-protection"] === false &&
    args.accessType === "email-domain"
  ) {
    throw new LimitExceededError("email-domain-protection", 0);
  }
  if (
    limits["ip-restriction"] === false &&
    args.accessType === "ip-restriction"
  ) {
    throw new LimitExceededError("ip-restriction", 0);
  }
  if (
    args.accessType === "ip-restriction" &&
    (!args.allowedIpRanges || args.allowedIpRanges.length === 0)
  ) {
    throw new ValidationError(
      "At least one IP range is required for IP restriction.",
    );
  }
  // `false` on a page that turns public is reset by the update, not refused.
  if (
    args.allowIndex === false &&
    limits["no-index"] === false &&
    current?.allowIndex !== false
  ) {
    throw new LimitExceededError("no-index", 0);
  }
}

/** Id of a page, in any workspace, still holding `domain` (case-insensitive). */
export async function findCustomDomainHolder(args: {
  domain: string;
  excludePageId?: number;
  db?: DB;
}): Promise<number | undefined> {
  const db = args.db ?? defaultDb;
  const row = await db
    .select({ id: page.id })
    .from(page)
    .where(
      and(
        sql`lower(${page.customDomain}) = ${args.domain.toLowerCase()}`,
        args.excludePageId !== undefined
          ? ne(page.id, args.excludePageId)
          : undefined,
      ),
    )
    .get();
  return row?.id;
}
