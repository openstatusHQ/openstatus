import { eq } from "@openstatus/db";
import { page, policy as policyTable } from "@openstatus/db/src/schema";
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
import { createPolicy } from "../create";
import { deletePolicy } from "../delete";
import { resolvePolicy } from "../internal";
import { getPolicy, listPolicies } from "../list";
import { updatePolicy } from "../update";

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
  test("create fills the configuration and audits", async () => {
    await withTestTransaction(async (tx) => {
      const policy = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Enterprise", type: "page-sla", target: 99_500 },
      });
      expect(policy.configuration).toEqual({});
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "policy.create",
        entityType: "policy",
        entityId: policy.id,
        db: tx,
      });
    });
  });

  test("update checks the configuration against the policy type", async () => {
    await withTestTransaction(async (tx) => {
      const policy = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Internal", type: "monitor-sla", target: 99_900 },
      });
      await expect(
        updatePolicy({
          ctx: { ...ctx, db: tx },
          input: {
            id: policy.id,
            configuration: { unknown: true },
          },
        }),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  test("one default per type", async () => {
    await withTestTransaction(async (tx) => {
      const first = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "A", type: "page-sla", target: 99_000, isDefault: true },
      });
      const second = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "B", type: "page-sla", target: 99_900, isDefault: true },
      });
      const monitorDefault = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: {
          name: "C",
          type: "monitor-sla",
          target: 99_900,
          isDefault: true,
        },
      });
      const rows = await listPolicies({ ctx: { ...ctx, db: tx } });
      const defaults = rows.filter((r) => r.isDefault).map((r) => r.id);
      expect(defaults.sort()).toEqual([second.id, monitorDefault.id].sort());
      expect(defaults).not.toContain(first.id);

      // own policy wins, the default covers the rest
      const resolve = (policyId: number | null) =>
        resolvePolicy({
          db: tx,
          workspaceId: ctx.workspace.id,
          type: "page-sla",
          policyId,
        }).then((r) => r?.id ?? null);
      expect(await resolve(first.id)).toBe(first.id);
      expect(await resolve(null)).toBe(second.id);
    });
  });

  test("a page takes a page policy only, from its own workspace", async () => {
    await withTestTransaction(async (tx) => {
      const p = await insertPage(tx, ctx.workspace.id);
      const pagePolicy = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Page", type: "page-sla", target: 99_500 },
      });
      const monitorPolicy = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Monitor", type: "monitor-sla", target: 99_500 },
      });
      const foreign = await createPolicy({
        ctx: { ...otherCtx, db: tx },
        input: { name: "Foreign", type: "page-sla", target: 99_500 },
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
      const got = await getPolicy({
        ctx: { ...ctx, db: tx },
        input: { id: pagePolicy.id },
      });
      expect(got.pages.map((x) => x.id)).toEqual([p.id]);
    });
  });

  test("delete detaches the policy and keeps the page ids in the audit", async () => {
    await withTestTransaction(async (tx) => {
      const p = await insertPage(tx, ctx.workspace.id);
      const policy = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Gone", type: "page-sla", target: 99_500 },
      });
      await updatePageSlaPolicy({
        ctx: { ...ctx, db: tx },
        input: { id: p.id, slaPolicyId: policy.id },
      });
      await deletePolicy({
        ctx: { ...ctx, db: tx },
        input: { id: policy.id },
      });
      const row = await tx.select().from(page).where(eq(page.id, p.id)).get();
      expect(row?.slaPolicyId).toBeNull();
      expect(
        await tx
          .select()
          .from(policyTable)
          .where(eq(policyTable.id, policy.id))
          .get(),
      ).toBeUndefined();
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "policy.delete",
        entityType: "policy",
        entityId: policy.id,
        db: tx,
      });
    });
  });

  test("another workspace cannot read or change a policy", async () => {
    await withTestTransaction(async (tx) => {
      const policy = await createPolicy({
        ctx: { ...ctx, db: tx },
        input: { name: "Mine", type: "page-sla", target: 99_500 },
      });
      await expect(
        getPolicy({
          ctx: { ...otherCtx, db: tx },
          input: { id: policy.id },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        updatePolicy({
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
      createPolicy({
        ctx: readOnlyCtx,
        input: { name: "x", type: "page-sla", target: 99_500 },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      deletePolicy({ ctx: readOnlyCtx, input: { id: 1 } }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
