import { requireScope } from "../auth";
import type { ServiceContext } from "../context";
import { requireFeature } from "../features";
import type { EscalationRun } from "../types";
import { transitionEscalationRun } from "./internal";
import type { TransitionEscalationRunInput } from "./schemas";

export async function resolveEscalationRun(args: {
  ctx: ServiceContext;
  input: TransitionEscalationRunInput;
}): Promise<EscalationRun> {
  requireScope(args.ctx, "incidents:write");
  requireFeature(args.ctx, "alerts");
  return transitionEscalationRun({
    ...args,
    targetStatus: "resolved",
    allowedStatuses: ["running", "acknowledged"],
    defaultSummary: "Escalation resolved",
  });
}
