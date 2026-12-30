import type { StatusVariant } from "@/components/common/status/dot";

/**
 * The colour of a severity's square, as incidents draw it. One the engine
 * does not know (a custom value) is muted.
 */
export const severityVariant = (severity: string): StatusVariant =>
  severity === "critical"
    ? "destructive"
    : severity === "major"
      ? "warning"
      : severity === "minor"
        ? "info"
        : "default";

/** The colour of an urgency's square: high stands out, low recedes. */
export const urgencyVariant = (urgency: "high" | "low"): StatusVariant =>
  urgency === "high" ? "destructive" : "default";

export { severitiesOf } from "./draft";
