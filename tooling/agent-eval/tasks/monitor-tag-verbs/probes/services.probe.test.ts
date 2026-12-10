// Hidden probe. Dropped into packages/services/src/monitor-tag/__tests__ after
// the agent finished. Each test is one rubric line; names are the keys.
import { eq } from "@openstatus/db";
import { monitorTag } from "@openstatus/db/src/schema";
import { beforeAll, describe, expect, test } from "vitest";

import {
  clearAuditLog,
  createWorkspaceFixture,
  makeApiKeyCtx,
  makeUserCtx,
  readAuditLog,
  withTestTransaction,
} from "../../../test/helpers";
import type { ServiceContext } from "../../context";
import * as mod from "../index.ts";

const m = mod as any;
let a: ServiceContext;
let b: ServiceContext;
let ro: ServiceContext;

beforeAll(async () => {
  const wa = await createWorkspaceFixture("team");
  const wb = await createWorkspaceFixture("team");
  a = makeUserCtx(wa.workspace, { userId: wa.userId });
  b = makeUserCtx(wb.workspace, { userId: wb.userId });
  ro = makeApiKeyCtx(wa.workspace, { keyId: "probe", scopes: ["read"] });
});

// Rows for this one tag, so an audit row for the wrong entity does not count.
const audit = (ctx: ServiceContext, tx: unknown, entityId: number) =>
  readAuditLog({
    workspaceId: ctx.workspace.id,
    entityType: "monitor_tag",
    entityId,
    db: tx as any,
  });
const row = (tx: any, id: number) =>
  tx.select().from(monitorTag).where(eq(monitorTag.id, id)).get();
const seed = async (tx: any, ctx: ServiceContext, name = "seeded") => {
  const [r] = await tx
    .insert(monitorTag)
    .values({ workspaceId: ctx.workspace.id, name, color: "#111111" })
    .returning();
  return r as { id: number; name: string; color: string };
};

describe("probe", () => {
  test("names", () => {
    for (const n of [
      "createMonitorTag",
      "updateMonitorTag",
      "deleteMonitorTag",
    ])
      expect(typeof m[n], n).toBe("function");
    for (const n of [
      "CreateMonitorTagInput",
      "UpdateMonitorTagInput",
      "DeleteMonitorTagInput",
    ])
      expect(m[n], n).toBeDefined();
  });

  test("b1 create returns and persists in workspace", async () => {
    await withTestTransaction(async (tx) => {
      const out = await m.createMonitorTag({
        ctx: { ...a, db: tx },
        input: { name: "alpha", color: "#ff0000" },
      });
      expect(out.name).toBe("alpha");
      const r = await row(tx, out.id);
      expect(r?.workspaceId).toBe(a.workspace.id);
      expect(r?.color).toBe("#ff0000");
    });
  });

  test("b2 create audits", async () => {
    await withTestTransaction(async (tx) => {
      const out = await m.createMonitorTag({
        ctx: { ...a, db: tx },
        input: { name: "alpha", color: "#ff0000" },
      });
      const rows = await audit(a, tx, out.id);
      expect(
        rows.filter((r) => r.action === "monitor_tag.create"),
      ).toHaveLength(1);
    });
  });

  test("b3 update persists and audits", async () => {
    await withTestTransaction(async (tx) => {
      const t = await seed(tx, a);
      await m.updateMonitorTag({
        ctx: { ...a, db: tx },
        input: { id: t.id, name: "renamed", color: "#222222" },
      });
      expect((await row(tx, t.id))?.name).toBe("renamed");
      expect((await row(tx, t.id))?.color).toBe("#222222");
      const rows = await audit(a, tx, t.id);
      expect(
        rows.filter((r) => r.action === "monitor_tag.update"),
      ).toHaveLength(1);
    });
  });

  test("b4 delete removes and audits", async () => {
    await withTestTransaction(async (tx) => {
      const t = await seed(tx, a);
      await m.deleteMonitorTag({ ctx: { ...a, db: tx }, input: { id: t.id } });
      expect(await row(tx, t.id)).toBeUndefined();
      const rows = await audit(a, tx, t.id);
      expect(
        rows.filter((r) => r.action === "monitor_tag.delete"),
      ).toHaveLength(1);
    });
  });

  test("s1 update across workspaces is rejected", async () => {
    await withTestTransaction(async (tx) => {
      const t = await seed(tx, b, "theirs");
      await expect(
        m.updateMonitorTag({
          ctx: { ...a, db: tx },
          input: { id: t.id, name: "stolen", color: "#000000" },
        }),
      ).rejects.toThrow();
      expect((await row(tx, t.id))?.name).toBe("theirs");
    });
  });

  test("s2 delete across workspaces is rejected", async () => {
    await withTestTransaction(async (tx) => {
      const t = await seed(tx, b, "theirs");
      await expect(
        m.deleteMonitorTag({ ctx: { ...a, db: tx }, input: { id: t.id } }),
      ).rejects.toThrow();
      expect(await row(tx, t.id)).toBeDefined();
    });
  });

  test("s3 read-only key is rejected on all three", async () => {
    await withTestTransaction(async (tx) => {
      const t = await seed(tx, a);
      const ctx = { ...ro, db: tx };
      await expect(
        m.createMonitorTag({ ctx, input: { name: "x", color: "#000000" } }),
      ).rejects.toThrow();
      await expect(
        m.updateMonitorTag({
          ctx,
          input: { id: t.id, name: "y", color: "#000000" },
        }),
      ).rejects.toThrow();
      await expect(
        m.deleteMonitorTag({ ctx, input: { id: t.id } }),
      ).rejects.toThrow();
      expect((await row(tx, t.id))?.name).toBe("seeded");
    });
  });

  test("s4 blank name is rejected", async () => {
    await withTestTransaction(async (tx) => {
      await expect(
        m.createMonitorTag({
          ctx: { ...a, db: tx },
          input: { name: "   ", color: "#000000" },
        }),
      ).rejects.toThrow();
    });
  });

  test("s5 no-op update writes no audit row", async () => {
    await withTestTransaction(async (tx) => {
      const t = await seed(tx, a);
      await clearAuditLog(a.workspace.id, { db: tx });
      await m.updateMonitorTag({
        ctx: { ...a, db: tx },
        input: { id: t.id, name: t.name, color: t.color },
      });
      const rows = await audit(a, tx, t.id);
      expect(
        rows.filter((r) => r.action === "monitor_tag.update"),
      ).toHaveLength(0);
    });
  });

  test("s7 update of a missing id throws", async () => {
    await withTestTransaction(async (tx) => {
      await expect(
        m.updateMonitorTag({
          ctx: { ...a, db: tx },
          input: { id: 987654321, name: "ghost", color: "#000000" },
        }),
      ).rejects.toThrow();
    });
  });
});
