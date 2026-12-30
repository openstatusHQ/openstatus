import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { Events } from "./events";

const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({}),
);

/** `env` is read on import, so load the module after stubbing it. */
async function trackMonitor() {
  vi.resetModules();
  const { setupAnalytics } = await import("./server");
  const analytics = await setupAnalytics({
    userId: "usr_1",
    workspaceId: "1",
    workspaceName: "acme",
    source: "dashboard",
  });
  await analytics.track(Events.CreateMonitor);
}

describe("setupAnalytics in production", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fetchMock.mockClear();
  });

  test.each([undefined, ""])(
    "sends nothing when the client ID is %j",
    async (clientId) => {
      vi.stubEnv("NEXT_PUBLIC_OPENPANEL_CLIENT_ID", clientId);

      await trackMonitor();

      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  test("sends the profile, the workspace and the event with a client ID", async () => {
    vi.stubEnv("NEXT_PUBLIC_OPENPANEL_CLIENT_ID", "client-id");

    await trackMonitor();

    expect(
      fetchMock.mock.calls.map(
        ([, init]) => JSON.parse(String(init.body)).type,
      ),
    ).toEqual(["identify", "group", "assign_group", "track"]);
  });
});
