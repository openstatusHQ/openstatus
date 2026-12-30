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
  loadVariablesForDispatchMock,
  logs,
} = vi.hoisted(() => ({
  listMonitorsToCheckMock: vi.fn(),
  listMonitorRegionStatusesMock: vi.fn(),
  countPausedMonitorsMock: vi.fn(),
  loadVariablesForDispatchMock: vi.fn(),
  logs: [] as {
    level: string;
    message: string;
    properties: Record<string, unknown>;
  }[],
}));

vi.mock("@logtape/logtape", () => ({
  getLogger: () => {
    const record =
      (level: string) =>
      (message: string, properties: Record<string, unknown> = {}) =>
        logs.push({ level, message, properties });
    return {
      info: record("info"),
      warn: record("warn"),
      error: record("error"),
    };
  },
}));

const dispatchEvent = () =>
  logs.find((l) => l.message === "checker_dispatch")?.properties;

// the module opens an embedded replica file on import; these tests never query
vi.mock("../lib/db", () => ({ db: {} }));
vi.mock("@openstatus/services/monitor", () => ({
  listMonitorsToCheck: listMonitorsToCheckMock,
  listMonitorRegionStatuses: listMonitorRegionStatusesMock,
  countPausedMonitors: countPausedMonitorsMock,
}));
vi.mock("@openstatus/services/environment-variable", () => ({
  loadVariablesForDispatch: loadVariablesForDispatchMock,
}));

// Stands in for the environment_variable table, read the way the real loader returns it.
let variableRows: { workspaceId: number; key: string; value: string }[] = [];

function recordingPublisher() {
  const payloads: { monitorId: string; payload: Record<string, unknown> }[] =
    [];
  const publisher: CheckerPublisher = {
    publish: async (_topic, data, attributes) => {
      payloads.push({
        monitorId: attributes.monitorId,
        payload: JSON.parse(data.toString()),
      });
      return "1";
    },
  };
  return { publisher, payloads };
}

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
    logs.length = 0;
    countPausedMonitorsMock.mockResolvedValue(0);
    variableRows = [];
    loadVariablesForDispatchMock.mockImplementation(
      async ({ workspaceIds }: { workspaceIds: number[] }) => {
        const byWorkspace = new Map<number, Record<string, string>>();
        for (const row of variableRows) {
          if (!workspaceIds.includes(row.workspaceId)) continue;
          const variables = byWorkspace.get(row.workspaceId) ?? {};
          variables[row.key] = row.value;
          byWorkspace.set(row.workspaceId, variables);
        }
        return byWorkspace;
      },
    );
  });

  test("returns skipped when publisher is null", async () => {
    const result = await sendCheckerTasks("1m", { publisher: null });
    expect(result).toEqual({
      success: 0,
      failed: 0,
      invalid: 0,
      held: 0,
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
      held: 0,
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

describe("sendCheckerTasks with environment variables", () => {
  beforeEach(() => {
    logs.length = 0;
    listMonitorRegionStatusesMock.mockResolvedValue([]);
  });

  test("publishes url, header values and body resolved", async () => {
    variableRows = [
      { workspaceId: 7, key: "HOST", value: "api.example.com" },
      { workspaceId: 7, key: "TOKEN", value: "t0ken" },
    ];
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({
        id: 1,
        method: "POST",
        url: "https://{{HOST}}/health",
        headers: JSON.stringify([
          { key: "Authorization", value: "Bearer {{TOKEN}}" },
          { key: "{{TOKEN}}", value: "name stays" },
        ]),
        body: '{"token":"{{TOKEN}}"}',
      }),
    ]);
    const { publisher, payloads } = recordingPublisher();

    await sendCheckerTasks("1m", { publisher });

    expect(loadVariablesForDispatchMock).toHaveBeenCalledWith({
      db: {},
      workspaceIds: [7],
    });
    expect(payloads).toHaveLength(1);
    expect(payloads[0]?.payload).toMatchObject({
      url: "https://api.example.com/health",
      headers: [
        { key: "Authorization", value: "Bearer t0ken" },
        { key: "{{TOKEN}}", value: "name stays" },
      ],
      body: '{"token":"t0ken"}',
    });
  });

  test("a changed value reaches the next dispatch without touching the monitor", async () => {
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, url: "https://{{HOST}}/health" }),
    ]);
    const { publisher, payloads } = recordingPublisher();

    variableRows = [{ workspaceId: 7, key: "HOST", value: "old.example.com" }];
    await sendCheckerTasks("1m", { publisher });
    variableRows = [{ workspaceId: 7, key: "HOST", value: "new.example.com" }];
    await sendCheckerTasks("1m", { publisher });

    expect(payloads.map((p) => p.payload.url)).toEqual([
      "https://old.example.com/health",
      "https://new.example.com/health",
    ]);
  });

  test("reads no variables when no monitor has a placeholder", async () => {
    variableRows = [{ workspaceId: 7, key: "HOST", value: "api.example.com" }];
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, url: "https://example.com/{{" }),
      rawMonitorRow({ id: 2, body: "{{ not a key }}" }),
    ]);
    const { publisher, payloads } = recordingPublisher();

    await sendCheckerTasks("1m", { publisher });

    expect(loadVariablesForDispatchMock).not.toHaveBeenCalled();
    expect(payloads.map((p) => p.payload.url)).toEqual([
      "https://example.com/{{",
      "https://example.com",
    ]);
  });

  test("publishes an unknown key as written", async () => {
    variableRows = [{ workspaceId: 7, key: "HOST", value: "api.example.com" }];
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, url: "https://{{HOST}}/{{MISSING}}" }),
    ]);
    const { publisher, payloads } = recordingPublisher();

    await sendCheckerTasks("1m", { publisher });

    expect(payloads[0]?.payload.url).toBe(
      "https://api.example.com/{{MISSING}}",
    );
  });

  test("a monitor never gets another workspace's value", async () => {
    variableRows = [
      { workspaceId: 7, key: "HOST", value: "seven.example.com" },
      { workspaceId: 8, key: "HOST", value: "eight.example.com" },
      { workspaceId: 8, key: "ONLY_EIGHT", value: "leak" },
    ];
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({
        id: 1,
        workspaceId: 7,
        url: "https://{{HOST}}/{{ONLY_EIGHT}}",
      }),
      rawMonitorRow({ id: 2, workspaceId: 8, url: "https://{{HOST}}/" }),
      rawMonitorRow({ id: 3, workspaceId: 9, url: "https://{{HOST}}/" }),
    ]);
    const { publisher, payloads } = recordingPublisher();

    await sendCheckerTasks("1m", { publisher });

    expect(
      Object.fromEntries(payloads.map((p) => [p.monitorId, p.payload.url])),
    ).toEqual({
      "1": "https://seven.example.com/{{ONLY_EIGHT}}",
      "2": "https://eight.example.com/",
      "3": "https://{{HOST}}/",
    });
  });

  test("a failed variables read holds the templated monitors and sends the rest", async () => {
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, url: "https://{{HOST}}/" }),
      rawMonitorRow({ id: 2, url: "https://plain.example.com/" }),
      rawMonitorRow({ id: 3, headers: '[{"key":"A","value":"{{TOKEN}}"}]' }),
      rawMonitorRow({
        id: 4,
        workspaceId: 8,
        url: "https://other.example.com",
      }),
    ]);
    loadVariablesForDispatchMock.mockRejectedValueOnce(
      new Error("no such table: environment_variable"),
    );
    const { publisher, payloads } = recordingPublisher();

    const result = await sendCheckerTasks("1m", { publisher });

    expect(result).toEqual({
      success: 2,
      failed: 0,
      invalid: 0,
      held: 2,
      skipped: false,
    });
    expect(payloads.map((p) => p.monitorId)).toEqual(["2", "4"]);
    expect(JSON.stringify(payloads)).not.toContain("{{");
    expect(dispatchEvent()).toMatchObject({
      variable_lookup_failed_count: 2,
      variable_url_refused_count: 0,
      success_count: 2,
    });
    expect(logs).toContainEqual(
      expect.objectContaining({
        level: "error",
        properties: expect.objectContaining({
          error_message: "no such table: environment_variable",
          held_count: 2,
        }),
      }),
    );
  });

  test("a failed variables read with every monitor templated publishes nothing", async () => {
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, url: "https://{{HOST}}/" }),
      rawMonitorRow({ id: 2, body: "{{TOKEN}}" }),
    ]);
    loadVariablesForDispatchMock.mockRejectedValueOnce(
      new Error("SQLITE_BUSY"),
    );
    const publish = vi.fn(async () => "1");

    const result = await sendCheckerTasks("1m", { publisher: { publish } });

    expect(result).toEqual({
      success: 0,
      failed: 0,
      invalid: 0,
      held: 2,
      skipped: false,
    });
    expect(publish).not.toHaveBeenCalled();
    expect(dispatchEvent()).toMatchObject({
      variable_lookup_failed_count: 2,
      success_count: 0,
      failed_count: 0,
    });
  });

  test("a successful variables read reports nothing held", async () => {
    variableRows = [{ workspaceId: 7, key: "HOST", value: "api.example.com" }];
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({ id: 1, url: "https://{{HOST}}/" }),
      rawMonitorRow({ id: 2 }),
    ]);
    const { publisher, payloads } = recordingPublisher();

    const result = await sendCheckerTasks("1m", { publisher });

    expect(result).toMatchObject({ success: 2, held: 0 });
    expect(payloads.map((p) => p.payload.url)).toEqual([
      "https://api.example.com/",
      "https://example.com",
    ]);
    expect(dispatchEvent()).toMatchObject({
      variable_lookup_failed_count: 0,
      variable_url_refused_count: 0,
    });
    expect(logs.filter((l) => l.level === "error")).toEqual([]);
  });

  test("a value that points the url at a private address is not inserted", async () => {
    variableRows = [
      { workspaceId: 7, key: "HOST", value: "169.254.169.254" },
      { workspaceId: 7, key: "TOKEN", value: "t0ken" },
      { workspaceId: 8, key: "HOST", value: "api.example.com" },
    ];
    listMonitorsToCheckMock.mockResolvedValue([
      rawMonitorRow({
        id: 1,
        url: "http://{{HOST}}/latest/meta-data",
        headers: '[{"key":"Authorization","value":"Bearer {{TOKEN}}"}]',
      }),
      rawMonitorRow({ id: 2, workspaceId: 8, url: "https://{{HOST}}/" }),
      rawMonitorRow({ id: 3, url: "https://www.openstatus.dev" }),
    ]);
    const { publisher, payloads } = recordingPublisher();

    const result = await sendCheckerTasks("1m", { publisher });

    expect(result).toMatchObject({ success: 3, failed: 0, held: 0 });
    expect(
      Object.fromEntries(payloads.map((p) => [p.monitorId, p.payload.url])),
    ).toEqual({
      "1": "http://{{HOST}}/latest/meta-data",
      "2": "https://api.example.com/",
      "3": "https://www.openstatus.dev",
    });
    expect(payloads[0]?.payload.headers).toEqual([
      { key: "Authorization", value: "Bearer t0ken" },
    ]);
    expect(dispatchEvent()).toMatchObject({ variable_url_refused_count: 1 });
    const warning = logs.find((l) => l.level === "warn");
    expect(warning?.properties).toEqual({ monitor_id: 1, workspace_id: 7 });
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
