import { requireScope } from "../auth";
import type { ServiceContext } from "../context";
import { requireFeature } from "../features";
import type { EscalationRun } from "../types";
import { transitionEscalationRun } from "./internal";
import type { TransitionEscalationRunInput } from "./schemas";

export async function cancelEscalationRun(args: {
  ctx: ServiceContext;
  input: TransitionEscalationRunInput;
}): Promise<EscalationRun> {
  requireScope(args.ctx, "incidents:write");
  requireFeature(args.ctx, "oncall");
  return transitionEscalationRun({
    ...args,
    targetStatus: "canceled",
    allowedStatuses: ["running", "acknowledged"],
    defaultSummary: "Escalation canceled",
  });
}
