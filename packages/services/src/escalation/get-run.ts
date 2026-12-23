import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import type { EscalationRun } from "../types";
import { getEscalationRunInWorkspace } from "./internal";
import { getEscalationRunInputSchema } from "./schemas";

export async function getEscalationRun(args: {
  ctx: ServiceContext;
  input: { runId: number };
}): Promise<EscalationRun> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "alerts");

  const parsed = getEscalationRunInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  return getEscalationRunInWorkspace(db, ctx.workspace.id, parsed.runId);
}
