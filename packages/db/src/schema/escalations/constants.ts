export const escalationRunStatus = [
  "running",
  "acknowledged",
  "resolved",
  "canceled",
  "completed",
  "failed",
] as const;

export const escalationRunEventType = [
  "triggered",
  "condition_evaluated",
  "loop_iteration",
  "notify_queued",
  "delivery_succeeded",
  "delivery_failed",
  "delivery_skipped",
  "waiting",
  "acknowledged",
  "resolved",
  "canceled",
  "live_state_updated",
  "completed",
  "failed",
] as const;
