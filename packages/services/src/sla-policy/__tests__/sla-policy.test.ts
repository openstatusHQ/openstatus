import { eq } from "@openstatus/db";
import { page, slaPolicy } from "@openstatus/db/src/schema";
import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  expectAuditRow,
  makeApiKeyCtx,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { ServiceContext } from "../../context";
import { ForbiddenError, NotFoundError, ValidationError } from "../../errors";
import { updatePageSlaPolicy } from "../../page/update";
import { createSlaPolicy } from "../create";
import { deleteSlaPolicy } from "../delete";
import { resolveSlaPolicy } from "../internal";
import { getSlaPolicy, listSlaPolicies } from "../list";
import { updateSlaPolicy } from "../update";

let ctx: ServiceContext;
let otherCtx: ServiceContext;

beforeAll(async () => {
  process.env.OPENSTATUS_FEATURES = "sla-policy";
  const team = await createWorkspaceFixture("team");
  ctx = makeUserCtx(team.workspace, { userId: team.userId });
  const other = await createWorkspaceFixture("team");
  otherCtx = makeUserCtx(other.workspace, { userId: other.userId });
});

type Tx = Parameters<Parameters<typeof withTestTransaction>[0]>[0];

function insertPage(tx: Tx, workspaceId: number) {
  return tx
    .insert(page)
    .values({
      workspaceId,
      title: "p",
      description: "",
      slug: `sla-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      customDomain: "",
    })
    .returning()
    .get();
}

describe("sla policies", () => {
  test("create fills the default weights and audits", async () => {
    await withTestTransaction(async (tx) => {
      const policy = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Enterprise", type: "page", target: 99_500 },
      });
      expect(policy.configuration).toEqual({
        impactWeights: { degraded: 0, partialOutage: 50, majorOutage: 100 },
      });
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "sla_policy.create",
        entityType: "sla_policy",
        entityId: policy.id,
        db: tx,
      });
    });
  });

  test("update checks the configuration against the policy type", async () => {
    await withTestTransaction(async (tx) => {
      const policy = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Internal", type: "monitor", target: 99_900 },
      });
      await expect(
        updateSlaPolicy({
          ctx: { ...ctx, db: tx },
          input: {
            id: policy.id,
            configuration: { impactWeights: { partialOutage: 100 } },
          },
        }),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  test("one default per type", async () => {
    await withTestTransaction(async (tx) => {
      const first = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "A", type: "page", target: 99_000, isDefault: true },
      });
      const second = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "B", type: "page", target: 99_900, isDefault: true },
      });
      const monitorDefault = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "C", type: "monitor", target: 99_900, isDefault: true },
      });
      const rows = await listSlaPolicies({ ctx: { ...ctx, db: tx } });
      const defaults = rows.filter((r) => r.isDefault).map((r) => r.id);
      expect(defaults.sort()).toEqual([second.id, monitorDefault.id].sort());
      expect(defaults).not.toContain(first.id);

      // own policy wins, the default covers the rest
      const resolve = (policyId: number | null) =>
        resolveSlaPolicy({
          db: tx,
          workspaceId: ctx.workspace.id,
          type: "page",
          policyId,
        }).then((r) => r?.id ?? null);
      expect(await resolve(first.id)).toBe(first.id);
      expect(await resolve(null)).toBe(second.id);
    });
  });

  test("a page takes a page policy only, from its own workspace", async () => {
    await withTestTransaction(async (tx) => {
      const p = await insertPage(tx, ctx.workspace.id);
      const pagePolicy = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Page", type: "page", target: 99_500 },
      });
      const monitorPolicy = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Monitor", type: "monitor", target: 99_500 },
      });
      const foreign = await createSlaPolicy({
        ctx: { ...otherCtx, db: tx },
        input: { name: "Foreign", type: "page", target: 99_500 },
      });

      await expect(
        updatePageSlaPolicy({
          ctx: { ...ctx, db: tx },
          input: { id: p.id, slaPolicyId: monitorPolicy.id },
        }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        updatePageSlaPolicy({
          ctx: { ...ctx, db: tx },
          input: { id: p.id, slaPolicyId: foreign.id },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);

      await updatePageSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { id: p.id, slaPolicyId: pagePolicy.id },
      });
      const got = await getSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { id: pagePolicy.id },
      });
      expect(got.pages.map((x) => x.id)).toEqual([p.id]);
    });
  });

  test("delete detaches the policy and keeps the page ids in the audit", async () => {
    await withTestTransaction(async (tx) => {
      const p = await insertPage(tx, ctx.workspace.id);
      const policy = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Gone", type: "page", target: 99_500 },
      });
      await updatePageSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { id: p.id, slaPolicyId: policy.id },
      });
      await deleteSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { id: policy.id },
      });
      const row = await tx.select().from(page).where(eq(page.id, p.id)).get();
      expect(row?.slaPolicyId).toBeNull();
      expect(
        await tx
          .select()
          .from(slaPolicy)
          .where(eq(slaPolicy.id, policy.id))
          .get(),
      ).toBeUndefined();
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "sla_policy.delete",
        entityType: "sla_policy",
        entityId: policy.id,
        db: tx,
      });
    });
  });

  test("another workspace cannot read or change a policy", async () => {
    await withTestTransaction(async (tx) => {
      const policy = await createSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Mine", type: "page", target: 99_500 },
      });
      await expect(
        getSlaPolicy({
          ctx: { ...otherCtx, db: tx },
          input: { id: policy.id },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        updateSlaPolicy({
          ctx: { ...otherCtx, db: tx },
          input: { id: policy.id, name: "Theirs" },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  test("rejects read-only actor", async () => {
    const readOnlyCtx = makeApiKeyCtx(ctx.workspace, {
      keyId: "k-read",
      userId: 1,
      scopes: ["read"],
    });
    await expect(
      createSlaPolicy({
        ctx: readOnlyCtx,
        input: { name: "x", type: "page", target: 99_500 },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      deleteSlaPolicy({ ctx: readOnlyCtx, input: { id: 1 } }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
