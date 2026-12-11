/** The stored status only knows `active`/`error` and starts at `error`, so this splits never-connected, stopped-reporting and idle. */
export type PrivateLocationState = {
  kind: "never-connected" | "unreachable" | "idle" | "online";
  label: string;
  hint: string | null;
  tone: "success" | "destructive" | "muted";
};

export function getPrivateLocationState(location: {
  status: string;
  lastSeenAt: Date | null;
  monitors: { active: boolean | null }[];
}): PrivateLocationState {
  if (location.lastSeenAt === null) {
    return {
      kind: "never-connected",
      label: "Never connected",
      hint: "No agent has reached openstatus with this token yet. Check that OPENSTATUS_KEY matches the token and that the agent can reach the ingest URL, then read the agent's logs.",
      tone: "destructive",
    };
  }

  if (location.status === "error") {
    return {
      kind: "unreachable",
      label: "Not reporting",
      hint: "The agent has stopped contacting openstatus. Check that it is running and can reach the ingest URL.",
      tone: "destructive",
    };
  }

  if (!location.monitors.some((m) => m.active)) {
    return {
      kind: "idle",
      label: "Connected",
      hint: "The agent is connected but has no active monitor to check. Assign one to this location.",
      tone: "muted",
    };
  }

  return { kind: "online", label: "Online", hint: null, tone: "success" };
}
