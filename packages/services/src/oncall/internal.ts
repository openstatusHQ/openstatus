import { and, eq } from "@openstatus/db";
import { oncallDevice, usersToWorkspaces } from "@openstatus/db/src/schema";

import { type DB, type ServiceContext, tryGetActorUserId } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import type { OncallDeviceRow } from "./public-device";

/**
 * Device verbs are bound to the OAuth grant that authenticated the mobile
 * app. A dashboard session actor has no grant and can never register a
 * device — that binding is what makes per-device revocation possible.
 */
export function requireGrantId(ctx: ServiceContext): number {
  if (ctx.grantId == null) {
    throw new ForbiddenError(
      "On-call device operations require a mobile OAuth grant",
    );
  }
  return ctx.grantId;
}

export function requireActorUserId(ctx: ServiceContext): number {
  const userId = tryGetActorUserId(ctx.actor);
  if (userId == null) {
    throw new ForbiddenError("On-call operations require a user actor");
  }
  return userId;
}

/**
 * A grant can outlive workspace membership (member removed after consent).
 * Device/session verbs still require current membership.
 */
export async function assertActorInWorkspace(
  db: DB,
  ctx: ServiceContext,
): Promise<void> {
  const userId = requireActorUserId(ctx);
  const membership = await db
    .select({ userId: usersToWorkspaces.userId })
    .from(usersToWorkspaces)
    .where(
      and(
        eq(usersToWorkspaces.userId, userId),
        eq(usersToWorkspaces.workspaceId, ctx.workspace.id),
      ),
    )
    .get();
  if (!membership) {
    throw new ForbiddenError("Actor is not a member of this workspace");
  }
}

/** The caller's own device row, scoped to workspace + user + grant. */
export async function getOwnDevice(
  db: DB,
  ctx: ServiceContext,
  installationId: string,
): Promise<OncallDeviceRow> {
  const grantId = requireGrantId(ctx);
  const userId = requireActorUserId(ctx);
  const row = await db
    .select()
    .from(oncallDevice)
    .where(
      and(
        eq(oncallDevice.installationId, installationId),
        eq(oncallDevice.workspaceId, ctx.workspace.id),
        eq(oncallDevice.userId, userId),
        eq(oncallDevice.grantId, grantId),
      ),
    )
    .get();
  if (!row) {
    throw new NotFoundError("oncall_device", installationId);
  }
  return row;
}
