import { and, eq, isNull } from "@openstatus/db";
import { user } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { NotFoundError } from "../errors";
import { requireFeature } from "../features";
import { MINIMUM_SUPPORTED_APP_VERSION, isAppVersionTooOld } from "./constants";
import { assertActorInWorkspace, requireActorUserId } from "./internal";
import {
  type GetOnCallMobileSessionInput,
  getOnCallMobileSessionInputSchema,
} from "./schemas";

export type OnCallMobileSession = {
  user: { id: string; name: string; email: string | null };
  workspace: { id: string; name: string };
  scopes: string[];
  minimumSupportedAppVersion: string;
  appUpdateRequired: boolean;
};

/**
 * Identity behind the mobile grant: the consenting user, the workspace
 * pinned by the grant, and its scopes. Deliberately not the dashboard
 * session shape — there is no cookie or slug involved.
 */
export async function getOnCallMobileSession(args: {
  ctx: ServiceContext;
  input: GetOnCallMobileSessionInput;
}): Promise<OnCallMobileSession> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");

  const parsed = getOnCallMobileSessionInputSchema.parse(args.input);
  const userId = requireActorUserId(ctx);
  const db = getReadDb(ctx);

  await assertActorInWorkspace(db, ctx);

  const row = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(and(eq(user.id, userId), isNull(user.deletedAt)))
    .get();
  if (!row) {
    throw new NotFoundError("user", userId);
  }

  const scopes =
    ctx.actor.type === "apiKey" || ctx.actor.type === "mcp"
      ? ctx.actor.scopes
      : [];

  return {
    user: {
      id: String(row.id),
      name: row.name ?? "",
      email: row.email ?? null,
    },
    workspace: { id: String(ctx.workspace.id), name: ctx.workspace.name ?? "" },
    scopes,
    minimumSupportedAppVersion: MINIMUM_SUPPORTED_APP_VERSION,
    appUpdateRequired: isAppVersionTooOld(parsed.appVersion),
  };
}
