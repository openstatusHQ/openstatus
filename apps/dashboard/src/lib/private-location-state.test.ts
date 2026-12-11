import { describe, expect, it } from "vitest";

import { getPrivateLocationState } from "./private-location-state";

const seen = new Date("2026-12-11T10:00:00Z");

describe("getPrivateLocationState", () => {
  it("says never connected when the agent has not reached us", () => {
    const state = getPrivateLocationState({
      status: "error",
      lastSeenAt: null,
      monitors: [{ active: true }],
    });
    expect(state.kind).toBe("never-connected");
    expect(state.hint).toContain("OPENSTATUS_KEY");
  });

  it("says not reporting when the heartbeat went stale", () => {
    const state = getPrivateLocationState({
      status: "error",
      lastSeenAt: seen,
      monitors: [{ active: true }],
    });
    expect(state.kind).toBe("unreachable");
  });

  it("says connected but idle when no active monitor is assigned", () => {
    expect(
      getPrivateLocationState({
        status: "active",
        lastSeenAt: seen,
        monitors: [],
      }).kind,
    ).toBe("idle");
    expect(
      getPrivateLocationState({
        status: "active",
        lastSeenAt: seen,
        monitors: [{ active: false }],
      }).kind,
    ).toBe("idle");
  });

  it("says online when connected with an active monitor", () => {
    const state = getPrivateLocationState({
      status: "active",
      lastSeenAt: seen,
      monitors: [{ active: true }],
    });
    expect(state).toMatchObject({ kind: "online", hint: null });
  });
});
