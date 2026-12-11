import { describe, expect, it } from "vitest";

import {
  PRIVATE_LOCATION_STALE_MS,
  getPrivateLocationState,
} from "./private-location-state";

const now = new Date("2026-12-11T10:00:00Z");
const recent = new Date(now.getTime() - 60 * 1000);
const stale = new Date(now.getTime() - PRIVATE_LOCATION_STALE_MS - 60 * 1000);

describe("getPrivateLocationState", () => {
  it("says never connected when the agent has not reached us", () => {
    const state = getPrivateLocationState(
      { lastSeenAt: null, monitors: [{ active: true }] },
      now,
    );
    expect(state.kind).toBe("never-connected");
    expect(state.hint).toContain("OPENSTATUS_KEY");
  });

  it("says not reporting once the last contact is stale", () => {
    expect(
      getPrivateLocationState(
        { lastSeenAt: stale, monitors: [{ active: true }] },
        now,
      ).kind,
    ).toBe("unreachable");
  });

  // The stored status stays `error` until the next cron run; a fresh contact must not read as down.
  it("treats a fresh contact as connected whatever the stored status", () => {
    expect(
      getPrivateLocationState(
        { lastSeenAt: recent, monitors: [{ active: true }] },
        now,
      ).kind,
    ).toBe("online");
  });

  it("says connected but idle when no active monitor is assigned", () => {
    for (const monitors of [[], [{ active: false }]]) {
      expect(
        getPrivateLocationState({ lastSeenAt: recent, monitors }, now).kind,
      ).toBe("idle");
    }
  });

  it("says online when connected with an active monitor", () => {
    expect(
      getPrivateLocationState(
        { lastSeenAt: recent, monitors: [{ active: true }] },
        now,
      ),
    ).toMatchObject({ kind: "online", hint: null });
  });
});
