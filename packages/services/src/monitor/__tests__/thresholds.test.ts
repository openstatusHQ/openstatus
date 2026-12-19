import { db, eq } from "@openstatus/db";
import {
  monitor,
  selectWorkspaceSchema,
  workspace,
} from "@openstatus/db/src/schema";
import { createWorkspace } from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { makeUserCtx, withTestTransaction } from "../../../test/helpers";
import type { ServiceContext } from "../../context";
import { ValidationError } from "../../errors";
import { cloneMonitor } from "../clone";
import { createMonitor } from "../create";
import { updateMonitorConfig, updateMonitorResponseTime } from "../update";

const TEST_PREFIX = "svc-monitor-thresholds";

let ctx: ServiceContext;
let workspaceId: number;

beforeAll(async () => {
  const ws = selectWorkspaceSchema.parse(await createWorkspace());
  workspaceId = ws.id;
  ctx = makeUserCtx(ws, { userId: 1 });
});

afterAll(async () => {
  await db
    .delete(workspace)
    .where(eq(workspace.id, workspaceId))
    .catch(() => undefined);
});

function httpInput(extra: { timeout?: number; degradedAfter?: number } = {}) {
  return {
    name: `${TEST_PREFIX}-monitor`,
    jobType: "http" as const,
    url: "https://example.com",
    method: "GET" as const,
    headers: [],
    assertions: [],
    active: false,
    ...extra,
  };
}

describe("degraded threshold stays within the timeout", () => {
  test("createMonitor rejects a degraded threshold above the timeout", async () => {
    await withTestTransaction(async (tx) => {
      await expect(
        createMonitor({
          ctx: { ...ctx, db: tx },
          input: httpInput({ timeout: 100, degradedAfter: 1_000 }),
        }),
      ).rejects.toThrow(ValidationError);
    });
  });

  test("createMonitor measures against the default timeout when none is given", async () => {
    await withTestTransaction(async (tx) => {
      await expect(
        createMonitor({
          ctx: { ...ctx, db: tx },
          input: httpInput({ degradedAfter: 60_000 }),
        }),
      ).rejects.toThrow(ValidationError);

      const row = await createMonitor({
        ctx: { ...ctx, db: tx },
        input: httpInput({ degradedAfter: 30_000 }),
      });
      expect(row.degradedAfter).toBe(30_000);
    });
  });

  test("updateMonitorResponseTime rejects above, accepts equal and cleared", async () => {
    await withTestTransaction(async (tx) => {
      const created = await createMonitor({
        ctx: { ...ctx, db: tx },
        input: httpInput(),
      });
      const call = (timeout: number, degradedAfter: number | null) =>
        updateMonitorResponseTime({
          ctx: { ...ctx, db: tx },
          input: { id: created.id, timeout, degradedAfter },
        });

      await expect(call(100, 1_000)).rejects.toThrow(ValidationError);
      await expect(call(1_000, 1_000)).resolves.toBeUndefined();
      await expect(call(100, null)).resolves.toBeUndefined();
    });
  });

  test("updateMonitorResponseTime checks a lone timeout against the stored threshold", async () => {
    await withTestTransaction(async (tx) => {
      const created = await createMonitor({
        ctx: { ...ctx, db: tx },
        input: httpInput({ timeout: 10_000, degradedAfter: 5_000 }),
      });
      await expect(
        updateMonitorResponseTime({
          ctx: { ...ctx, db: tx },
          input: { id: created.id, timeout: 1_000 },
        }),
      ).rejects.toThrow(ValidationError);
    });
  });

  test("cloneMonitor refuses a source saved with a threshold above its timeout", async () => {
    await withTestTransaction(async (tx) => {
      const created = await createMonitor({
        ctx: { ...ctx, db: tx },
        input: httpInput({ timeout: 10_000, degradedAfter: 5_000 }),
      });
      // what a monitor saved before the rule looks like
      await tx
        .update(monitor)
        .set({ timeout: 100 })
        .where(eq(monitor.id, created.id));
      await expect(
        cloneMonitor({ ctx: { ...ctx, db: tx }, input: { id: created.id } }),
      ).rejects.toThrow(ValidationError);
    });
  });

  test("updateMonitorConfig checks a lone field against the stored one", async () => {
    await withTestTransaction(async (tx) => {
      const created = await createMonitor({
        ctx: { ...ctx, db: tx },
        input: httpInput({ timeout: 10_000, degradedAfter: 5_000 }),
      });

      // lowering the timeout under the stored threshold
      await expect(
        updateMonitorConfig({
          ctx: { ...ctx, db: tx },
          input: { id: created.id, timeout: 1_000 },
        }),
      ).rejects.toThrow(ValidationError);

      // raising the threshold over the stored timeout
      await expect(
        updateMonitorConfig({
          ctx: { ...ctx, db: tx },
          input: { id: created.id, degradedAfter: 20_000 },
        }),
      ).rejects.toThrow(ValidationError);

      // a patch that touches neither field is not checked
      const row = await updateMonitorConfig({
        ctx: { ...ctx, db: tx },
        input: { id: created.id, description: "untouched thresholds" },
      });
      expect(row.timeout).toBe(10_000);
      expect(row.degradedAfter).toBe(5_000);
    });
  });
});
