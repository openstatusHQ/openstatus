import { and, asc, eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import {
  assertActorInWorkspace,
  requireActorUserId,
  requireGrantId,
} from "./internal";
import { type PublicOnCallDevice, toPublicOnCallDevice } from "./public-device";

/** Only the caller's own devices, bound to the caller's grant. */
export async function listMyDevices(args: {
  ctx: ServiceContext;
}): Promise<PublicOnCallDevice[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");
  const grantId = requireGrantId(ctx);
  const userId = requireActorUserId(ctx);

  const db = getReadDb(ctx);
  await assertActorInWorkspace(db, ctx);

  const rows = await db
    .select()
    .from(oncallDevice)
    .where(
      and(
        eq(oncallDevice.workspaceId, ctx.workspace.id),
        eq(oncallDevice.userId, userId),
        eq(oncallDevice.grantId, grantId),
      ),
    )
    .orderBy(asc(oncallDevice.id))
    .all();

  return rows.map(toPublicOnCallDevice);
}
