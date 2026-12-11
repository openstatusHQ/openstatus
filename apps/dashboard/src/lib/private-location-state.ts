// Same as STALE_THRESHOLD_MS in apps/workflows/src/cron/private-location-health.ts.
export const PRIVATE_LOCATION_STALE_MS = 30 * 60 * 1000;

/** Derived from `lastSeenAt`, not the cron-written status, which lags a fresh connection by a cron run. */
export type PrivateLocationState = {
  kind: "never-connected" | "unreachable" | "idle" | "online";
  label: string;
  hint: string | null;
  tone: "success" | "destructive" | "muted";
};

export function getPrivateLocationState(
  location: {
    lastSeenAt: Date | null;
    monitors: { active: boolean | null }[];
  },
  now: Date = new Date(),
): PrivateLocationState {
  if (location.lastSeenAt === null) {
    return {
      kind: "never-connected",
      label: "Never connected",
      hint: "Check OPENSTATUS_KEY and the ingest URL",
      tone: "destructive",
    };
  }

  if (
    now.getTime() - location.lastSeenAt.getTime() >
    PRIVATE_LOCATION_STALE_MS
  ) {
    return {
      kind: "unreachable",
      label: "Not reporting",
      hint: "Check the agent is running",
      tone: "destructive",
    };
  }

  if (!location.monitors.some((m) => m.active)) {
    return {
      kind: "idle",
      label: "Connected",
      hint: "Assign a monitor to this location",
      tone: "muted",
    };
  }

  return { kind: "online", label: "Online", hint: null, tone: "success" };
}
