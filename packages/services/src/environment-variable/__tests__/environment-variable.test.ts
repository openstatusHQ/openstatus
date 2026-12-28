import { environmentVariable } from "@openstatus/db/src/schema";
import { ENVIRONMENT_VARIABLE_VALUE_MAX_CHARS } from "@openstatus/db/src/schema/environment_variables/constants";
import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  expectAuditRow,
  makeApiKeyCtx,
  makeUserCtx,
  readAuditLog,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import {
  ConflictError,
  ForbiddenError,
  LimitExceededError,
  NotFoundError,
} from "../../errors";
import { createEnvironmentVariable } from "../create";
import { deleteEnvironmentVariable } from "../delete";
import { loadVariablesForDispatch } from "../dispatch";
import { getEnvironmentVariable, listEnvironmentVariables } from "../list";
import { updateEnvironmentVariable } from "../update";

let ctx: ServiceContext;
let otherCtx: ServiceContext;
let userId: number;

beforeAll(async () => {
  const team = await createWorkspaceFixture("team");
  userId = team.userId;
  ctx = makeUserCtx(team.workspace, { userId });
  const other = await createWorkspaceFixture("team");
  otherCtx = makeUserCtx(other.workspace, { userId: other.userId });
});

async function auditRows(tx: DB, entityId: number) {
  return readAuditLog({
    workspaceId: ctx.workspace.id,
    entityType: "environment_variable",
    entityId,
    db: tx,
  });
}

describe("createEnvironmentVariable", () => {
  test("creates, updates and deletes one row, with the value redacted in every audit row", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const first = `tok-${crypto.randomUUID()}`;
      const second = `tok-${crypto.randomUUID()}`;

      const created = await createEnvironmentVariable({
        ctx: c,
        input: { key: "API_TOKEN", value: first },
      });
      expect(created.value).toBe(first);
      expect(created.createdBy).toBe(userId);
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "environment_variable.create",
        entityType: "environment_variable",
        entityId: created.id,
        db: tx,
      });

      const updated = await updateEnvironmentVariable({
        ctx: c,
        input: { key: "API_TOKEN", value: second },
      });
      expect(updated.id).toBe(created.id);
      expect(updated.key).toBe("API_TOKEN");
      expect(updated.value).toBe(second);

      await deleteEnvironmentVariable({ ctx: c, input: { key: "API_TOKEN" } });
      expect(
        await getEnvironmentVariable({ ctx: c, input: { key: "API_TOKEN" } }),
      ).toBeNull();

      const rows = await auditRows(tx, created.id);
      const byAction = new Map(rows.map((r) => [r.action, r]));
      expect(byAction.get("environment_variable.create")?.after).toMatchObject({
        key: "API_TOKEN",
        value: "[redacted]",
      });
      const update = byAction.get("environment_variable.update");
      // a rotation still diffs; only the value is hidden
      expect(update?.changedFields).toContain("value");
      expect(update?.before).toMatchObject({ value: "[redacted]" });
      expect(update?.after).toMatchObject({ value: "[redacted]" });
      expect(byAction.get("environment_variable.delete")?.before).toMatchObject(
        { key: "API_TOKEN", value: "[redacted]" },
      );
      const text = JSON.stringify(rows);
      expect(text).not.toContain(first);
      expect(text).not.toContain(second);
    });
  });

  test("keeps the value as written", async () => {
    await withTestTransaction(async (tx) => {
      const created = await createEnvironmentVariable({
        ctx: { ...ctx, db: tx },
        input: { key: "PADDED", value: "  spaced  " },
      });
      expect(created.value).toBe("  spaced  ");
    });
  });

  test("refuses a taken key, case-sensitively", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      await createEnvironmentVariable({
        ctx: c,
        input: { key: "BASE_URL", value: "a" },
      });
      await expect(
        createEnvironmentVariable({
          ctx: c,
          input: { key: "BASE_URL", value: "b" },
        }),
      ).rejects.toThrow(ConflictError);
      // keys are case-sensitive
      await createEnvironmentVariable({
        ctx: c,
        input: { key: "base_url", value: "b" },
      });
    });
  });

  test("rejects an invalid key or value", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      for (const key of ["1ABC", "A-B", "A B", "", "A".repeat(65)]) {
        await expect(
          createEnvironmentVariable({ ctx: c, input: { key, value: "x" } }),
        ).rejects.toThrow();
      }
      for (const value of [
        "",
        "x".repeat(ENVIRONMENT_VARIABLE_VALUE_MAX_CHARS + 1),
      ]) {
        await expect(
          createEnvironmentVariable({ ctx: c, input: { key: "OK", value } }),
        ).rejects.toThrow();
      }
      await createEnvironmentVariable({
        ctx: c,
        input: { key: `_${"a".repeat(63)}`, value: "x" },
      });
    });
  });

  test("refuses the variable past the limit", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      await tx.insert(environmentVariable).values(
        Array.from(
          { length: ctx.workspace.limits["environment-variables"] },
          (_, i) => ({
            workspaceId: ctx.workspace.id,
            key: `VAR_${i}`,
            value: "x",
          }),
        ),
      );
      await expect(
        createEnvironmentVariable({
          ctx: c,
          input: { key: "ONE_TOO_MANY", value: "x" },
        }),
      ).rejects.toThrow(LimitExceededError);
      // the limit is per workspace
      await createEnvironmentVariable({
        ctx: { ...otherCtx, db: tx },
        input: { key: "ONE_TOO_MANY", value: "x" },
      });
    });
  });
});

describe("updateEnvironmentVariable", () => {
  test("an unknown key is a not-found, and update never creates", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      await expect(
        updateEnvironmentVariable({
          ctx: c,
          input: { key: "MISSING", value: "x" },
        }),
      ).rejects.toThrow(NotFoundError);
      expect(await listEnvironmentVariables({ ctx: c })).toHaveLength(0);
    });
  });

  test("the same value writes nothing", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const row = await createEnvironmentVariable({
        ctx: c,
        input: { key: "SAME", value: "v" },
      });
      await updateEnvironmentVariable({
        ctx: c,
        input: { key: "SAME", value: "v" },
      });
      expect(await auditRows(tx, row.id)).toHaveLength(1);
    });
  });
});

describe("deleteEnvironmentVariable", () => {
  test("an unknown key is a not-found", async () => {
    await withTestTransaction(async (tx) => {
      await expect(
        deleteEnvironmentVariable({
          ctx: { ...ctx, db: tx },
          input: { key: "MISSING" },
        }),
      ).rejects.toThrow(NotFoundError);
    });
  });
});

describe("reads", () => {
  test("variables are per workspace and listed by key", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const o = { ...otherCtx, db: tx };
      for (const key of ["ZETA", "ALPHA", "MID"]) {
        await createEnvironmentVariable({ ctx: c, input: { key, value: key } });
      }
      expect(
        (await listEnvironmentVariables({ ctx: c })).map((r) => r.key),
      ).toEqual(["ALPHA", "MID", "ZETA"]);
      expect(await listEnvironmentVariables({ ctx: o })).toHaveLength(0);
      expect(
        await getEnvironmentVariable({ ctx: o, input: { key: "ALPHA" } }),
      ).toBeNull();
      await expect(
        deleteEnvironmentVariable({ ctx: o, input: { key: "ALPHA" } }),
      ).rejects.toThrow(NotFoundError);

      const mine = await getEnvironmentVariable({
        ctx: c,
        input: { key: "ALPHA" },
      });
      expect(mine?.value).toBe("ALPHA");
      expect(mine?.updatedByUser?.id).toBe(userId);
    });
  });

  test("a key that cannot exist reads as missing", async () => {
    await withTestTransaction(async (tx) => {
      expect(
        await getEnvironmentVariable({
          ctx: { ...ctx, db: tx },
          input: { key: "not a key" },
        }),
      ).toBeNull();
    });
  });
});

describe("scopes", () => {
  test("rejects read-only actor", async () => {
    const readOnly = makeApiKeyCtx(ctx.workspace, {
      keyId: "k-ro",
      scopes: ["read"],
    });
    await expect(
      createEnvironmentVariable({
        ctx: readOnly,
        input: { key: "X", value: "x" },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      updateEnvironmentVariable({
        ctx: readOnly,
        input: { key: "X", value: "x" },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      deleteEnvironmentVariable({ ctx: readOnly, input: { key: "X" } }),
    ).rejects.toThrow(ForbiddenError);
  });

  test("rejects other-group key", async () => {
    const incidentsOnly = makeApiKeyCtx(ctx.workspace, {
      keyId: "k-inc",
      scopes: ["incidents:write"],
    });
    await expect(
      createEnvironmentVariable({
        ctx: incidentsOnly,
        input: { key: "X", value: "x" },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      listEnvironmentVariables({ ctx: incidentsOnly }),
    ).rejects.toThrow(ForbiddenError);
  });

  test("monitors:read lists, monitors:write is needed to create", async () => {
    const monitorsRead = makeApiKeyCtx(ctx.workspace, {
      keyId: "k-mon-r",
      scopes: ["monitors:read"],
    });
    await withTestTransaction(async (tx) => {
      const c = { ...monitorsRead, db: tx };
      expect(await listEnvironmentVariables({ ctx: c })).toEqual([]);
      await expect(
        createEnvironmentVariable({ ctx: c, input: { key: "X", value: "x" } }),
      ).rejects.toThrow(ForbiddenError);
    });
  });
});

describe("loadVariablesForDispatch", () => {
  test("returns a map per workspace", async () => {
    await withTestTransaction(async (tx) => {
      await createEnvironmentVariable({
        ctx: { ...ctx, db: tx },
        input: { key: "HOST", value: "ours.example.com" },
      });
      await createEnvironmentVariable({
        ctx: { ...ctx, db: tx },
        input: { key: "__proto__", value: "kept" },
      });
      await createEnvironmentVariable({
        ctx: { ...otherCtx, db: tx },
        input: { key: "HOST", value: "theirs.example.com" },
      });

      const map = await loadVariablesForDispatch({
        db: tx,
        workspaceIds: [ctx.workspace.id, otherCtx.workspace.id, -1],
        chunkSize: 1,
      });
      expect(map.size).toBe(2);
      const ours = map.get(ctx.workspace.id);
      expect(ours?.HOST).toBe("ours.example.com");
      // a key named like a prototype member is an own entry
      expect(Object.hasOwn(ours ?? {}, "__proto__")).toBe(true);
      expect(Object.keys(ours ?? {}).sort()).toEqual(["HOST", "__proto__"]);
      expect(map.get(otherCtx.workspace.id)?.HOST).toBe("theirs.example.com");
      expect(map.has(-1)).toBe(false);
    });
  });

  test("an empty list issues no query", async () => {
    const db = {
      select: () => {
        throw new Error("no query expected");
      },
    };
    const map = await loadVariablesForDispatch({
      // safe because the stub only has to fail if `select` is reached
      db: db as unknown as DB,
      workspaceIds: [],
    });
    expect(map.size).toBe(0);
  });

  test("retries a busy read and rejects any other failure", async () => {
    const failures = [
      Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" }),
    ];
    let calls = 0;
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            all: async () => {
              calls++;
              const failure = failures.shift();
              if (failure) throw failure;
              return [{ workspaceId: 1, key: "HOST", value: "a.example.com" }];
            },
          }),
        }),
      }),
    };
    // safe because the stub answers the one select chain the loader issues
    const stub = db as unknown as DB;

    const map = await loadVariablesForDispatch({ db: stub, workspaceIds: [1] });
    expect(calls).toBe(2);
    expect(map.get(1)?.HOST).toBe("a.example.com");

    failures.push(new Error("no such table: environment_variable"));
    await expect(
      loadVariablesForDispatch({ db: stub, workspaceIds: [1] }),
    ).rejects.toThrow("no such table");
    expect(calls).toBe(3);
  });
});
