import { and, asc, eq } from "@openstatus/db";
import { escalationRunEvent } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import type { EscalationRunEvent } from "../types";
import { getEscalationRunInWorkspace } from "./internal";
import { listEscalationRunEventsInputSchema } from "./schemas";

export async function listEscalationRunEvents(args: {
  ctx: ServiceContext;
  input: { runId: number };
}): Promise<EscalationRunEvent[]> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");

  const parsed = listEscalationRunEventsInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  await getEscalationRunInWorkspace(db, ctx.workspace.id, parsed.runId);

  return db
    .select()
    .from(escalationRunEvent)
    .where(
      and(
        eq(escalationRunEvent.runId, parsed.runId),
        eq(escalationRunEvent.workspaceId, ctx.workspace.id),
      ),
    )
    .orderBy(asc(escalationRunEvent.id))
    .all();
}
