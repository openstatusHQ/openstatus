import { beforeEach, describe, expect, test } from "vitest";

import {
  consume,
  draftKey,
  findByThread,
  get,
  listCreated,
  recordCreated,
  replace,
  store,
} from "./confirmation-store";
import type { PendingAction } from "./confirmation-store";

const redisStore = (globalThis as Record<string, unknown>)
  .__testRedisStore as Map<string, string>;

function makePendingInput(): Omit<PendingAction, "id" | "createdAt"> {
  return {
    workspaceId: 1,
    teamId: "T_KNOWN",
    channelId: "C123",
    threadTs: "1234567890.123456",
    messageTs: "1234567890.654321",
    userId: "U123",
    payload: {
      toolName: "create_status_report",
      input: {
        title: "Test Incident",
        status: "investigating",
        message: "We are investigating",
        pageId: 1,
      },
    },
  };
}

describe("confirmation-store", () => {
  beforeEach(() => {
    redisStore.clear();
  });

  describe("store", () => {
    test("returns an action id", async () => {
      const id = await store(makePendingInput());
      expect(typeof id).toBe("string");
      expect(id.length).toBeGreaterThan(0);
    });

    test("saves action and thread index to redis", async () => {
      const input = makePendingInput();
      const id = await store(input);

      const actionKey = `slack:action:${id}`;
      const threadKey = `slack:thread:${input.threadTs}:create_status_report`;

      expect(redisStore.has(actionKey)).toBe(true);
      expect(redisStore.has(threadKey)).toBe(true);

      const stored = JSON.parse(redisStore.get(actionKey) as string);
      expect(stored.id).toBe(id);
      expect(stored.workspaceId).toBe(1);
      // The click resolves its bot token from this, so it has to round-trip.
      expect(stored.teamId).toBe("T_KNOWN");
      expect(stored.payload.toolName).toBe("create_status_report");

      expect(redisStore.get(threadKey)).toBe(id);
    });
  });

  describe("get", () => {
    test("returns stored action without deleting it", async () => {
      const input = makePendingInput();
      const id = await store(input);

      const result = await get(id);
      expect(result).toBeDefined();
      expect(result?.id).toBe(id);
      expect(result?.payload.toolName).toBe("create_status_report");

      expect(redisStore.has(`slack:action:${id}`)).toBe(true);
      expect(
        redisStore.has(`slack:thread:${input.threadTs}:create_status_report`),
      ).toBe(true);
    });

    test("returns undefined for unknown id", async () => {
      const result = await get("nonexistent");
      expect(result).toBeUndefined();
    });

    test("returns undefined for invalid data in redis", async () => {
      redisStore.set("slack:action:bad", JSON.stringify({ invalid: true }));

      const result = await get("bad");
      expect(result).toBeUndefined();
    });
  });

  describe("consume", () => {
    test("returns stored action and deletes it", async () => {
      const input = makePendingInput();
      const id = await store(input);

      const result = await consume(id);
      expect(result).toBeDefined();
      expect(result?.id).toBe(id);
      expect(result?.payload.toolName).toBe("create_status_report");

      expect(redisStore.has(`slack:action:${id}`)).toBe(false);
      expect(
        redisStore.has(`slack:thread:${input.threadTs}:create_status_report`),
      ).toBe(false);
    });

    test("returns undefined for unknown id", async () => {
      const result = await consume("nonexistent");
      expect(result).toBeUndefined();
    });

    test("returns undefined for invalid data in redis", async () => {
      redisStore.set("slack:action:bad", JSON.stringify({ invalid: true }));

      const result = await consume("bad");
      expect(result).toBeUndefined();
    });
  });

  describe("findByThread", () => {
    test("finds action by thread timestamp", async () => {
      const input = makePendingInput();
      const id = await store(input);

      const result = await findByThread(input.threadTs, input.payload);
      expect(result).toBeDefined();
      expect(result?.id).toBe(id);
    });

    test("returns undefined for unknown thread", async () => {
      const result = await findByThread(
        "unknown.thread",
        makePendingInput().payload,
      );
      expect(result).toBeUndefined();
    });

    test("cleans up orphaned thread index", async () => {
      redisStore.set(
        "slack:thread:orphan.ts:create_status_report",
        "missing-id",
      );

      const result = await findByThread(
        "orphan.ts",
        makePendingInput().payload,
      );
      expect(result).toBeUndefined();
      expect(
        redisStore.has("slack:thread:orphan.ts:create_status_report"),
      ).toBe(false);
    });

    test("keeps separate drafts in one thread apart", async () => {
      const input = makePendingInput();
      const rename = {
        toolName: "update_status_report",
        input: { statusReportId: 7, title: "Elevated API error rate" },
      };
      const update = {
        toolName: "add_status_report_update",
        input: { statusReportId: 7, status: "investigating", message: "500s" },
      };
      const renameId = await store({ ...input, payload: rename });
      const updateId = await store({ ...input, payload: update });

      expect((await findByThread(input.threadTs, rename))?.id).toBe(renameId);
      expect((await findByThread(input.threadTs, update))?.id).toBe(updateId);

      // Approving one card leaves the other clickable.
      await consume(renameId);
      expect(await findByThread(input.threadTs, rename)).toBeUndefined();
      expect((await findByThread(input.threadTs, update))?.id).toBe(updateId);
    });

    test("narrows the draft to the report it acts on", () => {
      expect(
        draftKey({
          toolName: "add_status_report_update",
          input: { statusReportId: 1 },
        }),
      ).not.toBe(
        draftKey({
          toolName: "add_status_report_update",
          input: { statusReportId: 2 },
        }),
      );
      // two maintenances in one thread are two cards, as two reports are
      expect(
        draftKey({
          toolName: "add_maintenance_update",
          input: { maintenanceId: 7 },
        }),
      ).not.toBe(
        draftKey({
          toolName: "add_maintenance_update",
          input: { maintenanceId: 8 },
        }),
      );
      expect(draftKey({ toolName: "create_maintenance", input: {} })).toBe(
        "create_maintenance",
      );
    });
  });

  describe("replace", () => {
    test("replaces the payload on an existing pending", async () => {
      const input = makePendingInput();
      const id = await store(input);

      await replace(id, {
        toolName: "add_status_report_update",
        input: {
          statusReportId: 42,
          status: "identified",
          message: "Root cause found",
        },
      });

      const result = await consume(id);
      expect(result).toBeDefined();
      expect(result?.payload.toolName).toBe("add_status_report_update");
    });

    test("does nothing for unknown id", async () => {
      await replace("nonexistent", {
        toolName: "resolve_status_report",
        input: { statusReportId: 1, message: "fixed" },
      });
      expect(redisStore.size).toBe(0);
    });
  });

  describe("zod validation", () => {
    test("rejects payloads missing required fields", async () => {
      // No `payload` field on the persisted shape — must reject.
      const raw = JSON.stringify({
        id: "test",
        workspaceId: 1,
        teamId: "T_KNOWN",
        channelId: "C1",
        threadTs: "1.1",
        messageTs: "1.2",
        userId: "U1",
        createdAt: Date.now(),
        action: { type: "old-shape" },
      });
      redisStore.set("slack:action:legacy", raw);
      const result = await consume("legacy");
      expect(result).toBeUndefined();
    });

    test("accepts arbitrary input objects (validated downstream)", async () => {
      const input = {
        ...makePendingInput(),
        payload: { toolName: "create_maintenance", input: { foo: "bar" } },
      };
      const id = await store(input);
      const result = await consume(id);
      expect(result?.payload.toolName).toBe("create_maintenance");
    });
  });
});

describe("created records", () => {
  beforeEach(() => {
    redisStore.clear();
  });

  test("records per thread, newest last, without duplicates", async () => {
    await recordCreated("9.1", { kind: "status_report", id: 12, label: "API" });
    await recordCreated("9.1", { kind: "incident", id: 7, label: "API down" });
    await recordCreated("9.1", { kind: "status_report", id: 12, label: "API" });

    expect(await listCreated("9.1")).toEqual([
      { kind: "incident", id: 7, label: "API down" },
      { kind: "status_report", id: 12, label: "API" },
    ]);
    expect(await listCreated("9.2")).toEqual([]);
  });

  test("ignores a corrupted entry", async () => {
    redisStore.set(
      "slack:created-list:9.3",
      JSON.stringify([
        JSON.stringify({ kind: "nope" }),
        JSON.stringify({ kind: "incident", id: 7 }),
      ]),
    );
    expect(await listCreated("9.3")).toEqual([{ kind: "incident", id: 7 }]);
  });
});
