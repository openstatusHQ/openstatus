import { readFileSync } from "node:fs";

import { selectMonitorSchema } from "@openstatus/db/src/schema";
import { regionDict } from "@openstatus/regions";
import { describe, expect, test } from "vitest";
import { z } from "zod";

import {
  type CheckerPublisher,
  type TaskInput,
  buildCronCheckerPayload,
  buildTaskInputs,
  checkerTopic,
  parseDispatchMonitors,
  publishCheckerTasks,
} from "./checker-payload";

const monitorRow = (
  overrides: Record<string, string | number | boolean | null>,
) =>
  selectMonitorSchema.parse({
    id: 42,
    jobType: "http",
    periodicity: "1m",
    status: "active",
    active: true,
    regions: "ams",
    url: "https://example.com",
    name: "example",
    externalName: null,
    description: "",
    headers: '[{"key":"x-api-key","value":"secret"}]',
    body: "",
    method: "GET",
    workspaceId: 7,
    timeout: 45000,
    degradedAfter: null,
    assertions: null,
    otelEndpoint: null,
    otelHeaders: null,
    public: false,
    retry: 3,
    followRedirects: true,
    grpcService: null,
    grpcTls: "tls",
    heartbeatToken: null,
    heartbeatPeriod: null,
    heartbeatGrace: null,
    heartbeatCron: null,
    heartbeatTz: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null,
    ...overrides,
  });

const input = (
  overrides: Partial<TaskInput> & Pick<TaskInput, "row">,
): TaskInput => ({
  timestamp: 1_700_000_000_000,
  status: "active",
  region: "ams",
  ...overrides,
});

type Published = {
  topic: string;
  payload: ReturnType<typeof buildCronCheckerPayload>;
  attributes: Record<string, string>;
};

const recordingPublisher = (failTopics: string[] = []) => {
  const published: Published[] = [];
  const publisher: CheckerPublisher = {
    publish: async (topic, data, attributes) => {
      if (failTopics.includes(topic)) {
        throw new Error(`topic ${topic} not found`);
      }
      published.push({
        topic,
        payload: JSON.parse(data.toString()),
        attributes,
      });
      return String(published.length);
    },
  };
  return { published, publisher };
};

describe("buildCronCheckerPayload", () => {
  test("http keeps the request shape the checker binds", () => {
    const payload = buildCronCheckerPayload(
      input({
        row: monitorRow({
          assertions:
            '[{"version":"v1","type":"status","compare":"eq","target":200}]',
        }),
        status: "error",
      }),
    );

    expect(payload).toMatchObject({
      workspaceId: "7",
      monitorId: "42",
      url: "https://example.com",
      method: "GET",
      cronTimestamp: 1_700_000_000_000,
      headers: [{ key: "x-api-key", value: "secret" }],
      status: "error",
      assertions: [
        { version: "v1", type: "status", compare: "eq", target: 200 },
      ],
      trigger: "cron",
      retry: 3,
      followRedirects: true,
    });
  });

  test.each(["tcp", "dns", "icmp"] as const)(
    "%s sends the url as uri",
    (jobType) => {
      const payload = buildCronCheckerPayload(
        input({ row: monitorRow({ jobType, url: "example.com:443" }) }),
      );

      expect(payload).toMatchObject({
        monitorId: "42",
        uri: "example.com:443",
        trigger: "cron",
      });
      expect(payload).not.toHaveProperty("url");
    },
  );

  test("grpc sends headers as a map and defaults tls", () => {
    const payload = buildCronCheckerPayload(
      input({
        row: monitorRow({
          jobType: "grpc",
          url: "grpc.example.com:443",
          grpcService: "health",
          grpcTls: null,
        }),
      }),
    );

    expect(payload).toMatchObject({
      uri: "grpc.example.com:443",
      service: "health",
      tls: "tls",
      headers: { "x-api-key": "secret" },
    });
  });
});

describe("buildTaskInputs", () => {
  const timestamp = 1_700_000_000_000;

  test("one task per region, with that region's last status", () => {
    const row = monitorRow({ regions: "ams,iad" });
    const inputs = buildTaskInputs({
      monitors: [row],
      statusesByMonitor: new Map([[42, [{ region: "iad", status: "error" }]]]),
      periodicity: "1m",
      timestamp,
    });

    expect(inputs).toEqual([
      { row, timestamp, status: "active", region: "ams" },
      { row, timestamp, status: "error", region: "iad" },
    ]);
  });

  // A region reports only a change from the status it is sent. Sending "active"
  // to a region added while the monitor was down kept that monitor down.
  test("a region without a status row resumes from the monitor's status", () => {
    const row = monitorRow({ regions: "fra,ams", status: "error" });
    const inputs = buildTaskInputs({
      monitors: [row],
      // koyeb_fra is the row of a region the monitor no longer runs in
      statusesByMonitor: new Map([
        [
          42,
          [
            { region: "koyeb_fra", status: "error" },
            { region: "ams", status: "active" },
          ],
        ],
      ]),
      periodicity: "1m",
      timestamp,
    });

    expect(inputs).toEqual([
      { row, timestamp, status: "error", region: "fra" },
      { row, timestamp, status: "active", region: "ams" },
    ]);
  });

  test("a 30s monitor gets a second task half a minute later", () => {
    const inputs = buildTaskInputs({
      monitors: [monitorRow({ periodicity: "30s" })],
      statusesByMonitor: new Map(),
      periodicity: "30s",
      timestamp,
    });

    expect(inputs.map((i) => i.timestamp)).toEqual([
      timestamp,
      timestamp + 30_000,
    ]);
  });

  test("unknown and deprecated regions get no task", () => {
    const deprecated = Object.entries(regionDict).find(
      ([, info]) => info.deprecated,
    )?.[0];
    expect(deprecated).toBeDefined();

    const inputs = buildTaskInputs({
      monitors: [monitorRow({ regions: `ams,${deprecated}` })],
      statusesByMonitor: new Map(),
      periodicity: "1m",
      timestamp,
    });

    expect(inputs.map((i) => i.region)).toEqual(["ams"]);
  });

  test("a monitor without cloud regions gets no task", () => {
    expect(
      buildTaskInputs({
        monitors: [monitorRow({ regions: "" })],
        statusesByMonitor: new Map(),
        periodicity: "1m",
        timestamp,
      }),
    ).toEqual([]);
  });
});

describe("checkerTopic", () => {
  test("30s monitors get their own topic", () => {
    expect(checkerTopic("ams", "30s")).toBe("checker-ams-30s");
    expect(checkerTopic("koyeb_fra", "1m")).toBe("checker-koyeb_fra");
  });
});

describe("publishCheckerTasks", () => {
  test("publishes to the region topic with routing attributes", async () => {
    const { published, publisher } = recordingPublisher();
    const row = monitorRow({ jobType: "tcp" });

    const result = await publishCheckerTasks(
      [input({ row, region: "iad" })],
      "5m",
      publisher,
    );

    expect(result).toMatchObject({ success: 1, failed: 0 });
    expect(published).toEqual([
      {
        topic: "checker-iad",
        payload: buildCronCheckerPayload(input({ row, region: "iad" })),
        attributes: {
          jobType: "tcp",
          periodicity: "5m",
          monitorId: "42",
          region: "iad",
        },
      },
    ]);
  });

  test("publishes both 30s halves at once, 30s apart", async () => {
    const { published, publisher } = recordingPublisher();
    const row = monitorRow({ periodicity: "30s" });
    const timestamp = 1_700_000_000_000;

    await publishCheckerTasks(
      [
        input({ row, timestamp }),
        input({ row, timestamp: timestamp + 30_000 }),
      ],
      "30s",
      publisher,
    );

    expect(published.map((p) => p.topic)).toEqual([
      "checker-ams-30s",
      "checker-ams-30s",
    ]);
    expect(published.map((p) => p.payload.cronTimestamp)).toEqual([
      timestamp,
      timestamp + 30_000,
    ]);
  });

  test("counts failures per region without dropping the rest", async () => {
    const { published, publisher } = recordingPublisher(["checker-gru"]);
    const row = monitorRow({});

    const result = await publishCheckerTasks(
      [
        input({ row, region: "gru" }),
        input({ row, region: "ams" }),
        input({ row, region: "gru" }),
      ],
      "1m",
      publisher,
    );

    expect(result.success).toBe(1);
    expect(result.failed).toBe(2);
    expect(result.failedByRegion).toEqual({ gru: 2 });
    expect(result.errors[0]).toContain("checker-gru");
    expect(published).toHaveLength(1);
  });

  test("does not retry a rejected publish, which would duplicate the check", async () => {
    let calls = 0;
    const failing: CheckerPublisher = {
      publish: () => {
        calls++;
        return Promise.reject(new Error("unavailable"));
      },
    };

    const result = await publishCheckerTasks(
      [input({ row: monitorRow({}) })],
      "1m",
      failing,
    );

    expect(result).toMatchObject({ success: 0, failed: 1 });
    expect(calls).toBe(1);
  });

  test("reuses one serialized Buffer across regions sharing status and timestamp", async () => {
    const buffers: Buffer[] = [];
    const publisher: CheckerPublisher = {
      publish: async (_topic, data) => {
        buffers.push(data);
        return String(buffers.length);
      },
    };
    const row = monitorRow({ regions: "ams,iad,fra" });
    const inputs = buildTaskInputs({
      monitors: [row],
      statusesByMonitor: new Map(),
      periodicity: "1m",
      timestamp: 1_700_000_000_000,
    });

    const result = await publishCheckerTasks(inputs, "1m", publisher);
    expect(result).toMatchObject({ success: 3, failed: 0 });
    expect(buffers).toHaveLength(3);
    expect(buffers[0]).toBe(buffers[1]);
    expect(buffers[1]).toBe(buffers[2]);
  });

  test("never reuses a payload across monitors, even when interleaved", async () => {
    const { published, publisher } = recordingPublisher();
    const a = monitorRow({ id: 1 });
    const b = monitorRow({ id: 2 });

    const result = await publishCheckerTasks(
      [input({ row: a }), input({ row: b }), input({ row: a })],
      "1m",
      publisher,
    );
    expect(result.success).toBe(3);
    expect(published.map((p) => p.payload.monitorId)).toEqual(["1", "2", "1"]);
  });

  test("deduplicates repeated error messages", async () => {
    const publisher: CheckerPublisher = {
      publish: () => Promise.reject(new Error("same transport error")),
    };
    const row = monitorRow({});
    const inputs = Array.from({ length: 30 }, () => input({ row }));

    const result = await publishCheckerTasks(inputs, "1m", publisher, {
      concurrency: 4,
    });
    expect(result.failed).toBe(30);
    expect(result.errors).toEqual(["same transport error"]);
  });

  test("caps unique error messages at 20", async () => {
    let calls = 0;
    const publisher: CheckerPublisher = {
      publish: () => Promise.reject(new Error(`transport error ${calls++}`)),
    };
    const row = monitorRow({});
    const inputs = Array.from({ length: 30 }, () => input({ row }));

    const result = await publishCheckerTasks(inputs, "1m", publisher, {
      concurrency: 4,
    });
    expect(result.failed).toBe(30);
    expect(result.errors).toHaveLength(20);
  });

  test("isolates malformed assertions JSON as a failed task", async () => {
    const { published, publisher } = recordingPublisher();
    const badRow = monitorRow({ id: 1, assertions: "{not-json" });
    const goodRow = monitorRow({ id: 2, assertions: null });

    const result = await publishCheckerTasks(
      [input({ row: badRow }), input({ row: goodRow })],
      "1m",
      publisher,
    );
    expect(result.success).toBe(1);
    expect(result.failed).toBe(1);
    expect(published).toHaveLength(1);
    expect(published[0].payload.monitorId).toBe("2");
  });
});

describe("parseDispatchMonitors", () => {
  test("skips corrupt monitor rows and counts them", () => {
    const valid = {
      id: 42,
      workspaceId: 7,
      jobType: "http",
      status: "active",
      regions: "ams,iad",
      url: "https://example.com",
      method: "GET",
      body: null,
      headers: '[{"key":"x-api-key","value":"secret"}]',
      timeout: 45000,
      degradedAfter: null,
      assertions: null,
      otelEndpoint: null,
      otelHeaders: null,
      retry: 3,
      followRedirects: true,
      grpcService: null,
      grpcTls: "tls",
    };
    const corrupt = { ...valid, id: 99, headers: "{broken-json" };

    const { monitors, invalidCount } = parseDispatchMonitors([corrupt, valid]);
    expect(invalidCount).toBe(1);
    expect(monitors).toHaveLength(1);
    expect(monitors[0].id).toBe(42);
    expect(monitors[0].body).toBe("");
  });
});

describe("checker-regions.json", () => {
  test("lists every active checker region, so infra has a topic for each", () => {
    const snapshot = z
      .array(z.string())
      .parse(
        JSON.parse(
          readFileSync(
            new URL("./checker-regions.json", import.meta.url),
            "utf8",
          ),
        ),
      );
    const active = Object.values(regionDict)
      .filter((r) => !r.deprecated && r.provider !== "private")
      .map((r) => r.code);

    const missing = active.filter((code) => !snapshot.includes(code));
    expect(
      missing,
      "add these regions to checker-regions.json and to checker_regions in openstatus-org/infra/gcp/pubsub.tf",
    ).toEqual([]);
    expect(snapshot.filter((code) => !active.includes(code))).toEqual([]);
  });
});
