import type { PubSub } from "@google-cloud/pubsub";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { env } from "../env";
import {
  createPublisher,
  isAuthorizedDomain,
  sendCheckerTasks,
} from "./checker";
import type { CheckerPublisher } from "./checker-payload";

const {
  listMonitorsToCheckMock,
  listMonitorRegionStatusesMock,
  countPausedMonitorsMock,
} = vi.hoisted(() => ({
  listMonitorsToCheckMock: vi.fn(),
  listMonitorRegionStatusesMock: vi.fn(),
  countPausedMonitorsMock: vi.fn(),
}));

// the module opens an embedded replica file on import; these tests never query
vi.mock("../lib/db", () => ({ db: {} }));
vi.mock("@openstatus/services/monitor", () => ({
  listMonitorsToCheck: listMonitorsToCheckMock,
  listMonitorRegionStatuses: listMonitorRegionStatusesMock,
  countPausedMonitors: countPausedMonitorsMock,
}));

function rawMonitorRow(
  overrides: Record<string, string | number | boolean | null>,
) {
  return {
    id: 1,
    workspaceId: 7,
    jobType: "http",
    status: "active",
    regions: "ams",
    url: "https://example.com",
    method: "GET",
    body: "",
    headers: "",
    timeout: 45000,
    degradedAfter: null,
    assertions: null,
    otelEndpoint: null,
    otelHeaders: null,
    retry: 3,
    followRedirects: true,
    grpcService: null,
    grpcTls: "tls",
    ...overrides,
  };
}

describe("isAuthorizedDomain", () => {
  test("accepts urls on the site domain only", () => {
    expect(isAuthorizedDomain(`${env().SITE_URL}/api/checker`)).toBe(true);
    expect(isAuthorizedDomain("https://example.com/api/checker")).toBe(false);
  });
});

describe("sendCheckerTasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    countPausedMonitorsMock.mockResolvedValue(0);
  });

  test("returns skipped when publisher is null", async () => {
    const result = await sendCheckerTasks("1m", { publisher: null });
    expect(result).toEqual({
      success: 0,
      failed: 0,
      invalid: 0,
      skipped: true,
    });
    expect(listMonitorsToCheckMock).not.toHaveBeenCalled();
  });

  test("reads every status in one call before publishing and skips poison rows", async () => {
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, regions: "ams" }),
      rawMonitorRow({ id: 2, headers: "{bad-json" }),
      rawMonitorRow({ id: 3, regions: "iad" }),
    ]);
    listMonitorRegionStatusesMock.mockResolvedValueOnce([
      { monitorId: 1, region: "ams", status: "error" },
    ]);

    const published: { topic: string; monitorId: string; status: string }[] =
      [];
    const publisher: CheckerPublisher = {
      publish: async (topic, data, attributes) => {
        const payload = JSON.parse(data.toString());
        published.push({
          topic,
          monitorId: attributes.monitorId,
          status: payload.status,
        });
        return "1";
      },
    };

    const result = await sendCheckerTasks("1m", {
      publisher,
      now: 1_700_000_000_000,
    });

    expect(result).toEqual({
      success: 2,
      failed: 0,
      invalid: 1,
      skipped: false,
    });
    expect(listMonitorRegionStatusesMock).toHaveBeenCalledTimes(1);
    expect(listMonitorRegionStatusesMock).toHaveBeenCalledWith({
      db: {},
      monitorIds: [1, 3],
    });
    expect(published).toEqual([
      { topic: "checker-ams", monitorId: "1", status: "error" },
      { topic: "checker-iad", monitorId: "3", status: "active" },
    ]);
  });

  // The route retries a thrown dispatch from scratch, so a read failing after
  // some monitors were published would send those monitors twice.
  test("publishes nothing when the status read fails", async () => {
    listMonitorsToCheckMock.mockResolvedValue(
      Array.from({ length: 600 }, (_, i) =>
        rawMonitorRow({ id: i + 1, regions: "ams" }),
      ),
    );
    // fails on any read that covers monitor 300, i.e. not the first 250
    listMonitorRegionStatusesMock.mockImplementation(
      async ({ monitorIds }: { monitorIds: number[] }) => {
        if (monitorIds.includes(300)) throw new Error("SQLITE_BUSY");
        return [];
      },
    );
    const publish = vi.fn(async () => "1");

    await expect(
      sendCheckerTasks("1m", { publisher: { publish } }),
    ).rejects.toThrow("SQLITE_BUSY");
    expect(publish).not.toHaveBeenCalled();
  });

  test("does not throw once publishing has started, even if every publish fails", async () => {
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, regions: "ams,iad" }),
      rawMonitorRow({ id: 2, regions: "fra", assertions: "{not-json" }),
    ]);
    listMonitorRegionStatusesMock.mockResolvedValueOnce([]);
    countPausedMonitorsMock.mockRejectedValueOnce(new Error("count failed"));
    const publisher: CheckerPublisher = {
      publish: () => Promise.reject(new Error("pubsub down")),
    };

    const result = await sendCheckerTasks("1m", { publisher });
    expect(result).toMatchObject({ success: 0, failed: 3 });
  });

  test("throws if every monitor row fails validation", async () => {
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, headers: "{bad-json" }),
    ]);
    const publisher: CheckerPublisher = {
      publish: async () => "1",
    };

    await expect(sendCheckerTasks("1m", { publisher })).rejects.toThrow(
      "all monitor rows failed validation",
    );
  });
});

describe("createPublisher", () => {
  test("flushes every topic and closes the pubsub client idempotently", async () => {
    const flushAms = vi.fn().mockResolvedValue(undefined);
    const flushIad = vi.fn().mockResolvedValue(undefined);
    const closePubSub = vi.fn().mockResolvedValue(undefined);
    const topics = new Map([
      [
        "checker-ams",
        {
          publishMessage: vi.fn().mockResolvedValue("1"),
          flush: flushAms,
        },
      ],
      [
        "checker-iad",
        {
          publishMessage: vi.fn().mockResolvedValue("2"),
          flush: flushIad,
        },
      ],
    ]);
    const fakePubSub = {
      topic: vi.fn((name: string) => topics.get(name)),
      close: closePubSub,
    } as unknown as PubSub;

    const managed = createPublisher(fakePubSub);
    await managed.publish("checker-ams", Buffer.from("{}"), {});
    await managed.publish("checker-iad", Buffer.from("{}"), {});

    await managed.close();
    await managed.close();

    expect(flushAms).toHaveBeenCalledTimes(1);
    expect(flushIad).toHaveBeenCalledTimes(1);
    expect(closePubSub).toHaveBeenCalledTimes(1);
  });
});
