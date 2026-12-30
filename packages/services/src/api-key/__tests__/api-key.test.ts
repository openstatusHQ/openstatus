import { eq } from "@openstatus/db";
import { apiKey } from "@openstatus/db/src/schema";
import { generateApiKey } from "@openstatus/db/src/utils/api-key";
import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  expectAuditRow,
  makeApiKeyCtx,
  makeUserCtx,
  readAuditLog,
  withTestTransaction,
} from "../../../test/helpers";
import type { ServiceContext } from "../../context";
import { ForbiddenError, NotFoundError } from "../../errors";
import {
  authenticateApiKey,
  createApiKey,
  listApiKeys,
  revokeApiKey,
  updateApiKeyLastUsed,
  verifyApiKey,
} from "../index.ts";

const TEST_PREFIX = "svc-apikey-test";

let teamCtx: ServiceContext;

beforeAll(async () => {
  const team = (await createWorkspaceFixture("team")).workspace;
  teamCtx = makeUserCtx(team, { userId: 1 });
});

describe("createApiKey", () => {
  test("returns plaintext token once and stores a bcrypt hash", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { token, key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-create` },
      });

      expect(token).toMatch(/^os_[a-f0-9]{32}$/);
      expect(key.workspaceId).toBe(teamCtx.workspace.id);

      const stored = await tx
        .select({ hashedToken: apiKey.hashedToken })
        .from(apiKey)
        .where(eq(apiKey.id, key.id))
        .get();
      expect(stored?.hashedToken).toMatch(/^\$2[aby]\$/);

      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "api_key.create",
        entityType: "api_key",
        entityId: key.id,
        db: tx,
      });
    });
  });

  test("defaults scopes to ['write'] when omitted", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-default-scope` },
      });
      expect(key.scopes).toEqual(["write"]);
    });
  });

  test("persists ['read'] when explicitly set", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-read-scope`, scopes: ["read"] },
      });
      expect(key.scopes).toEqual(["read"]);
    });
  });

  test("rejects '*' at the input boundary (privilege-escalation guard)", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      await expect(
        createApiKey({
          ctx,
          input: {
            name: `${TEST_PREFIX}-star`,
            scopes: ["*"] as any,
          },
        }),
      ).rejects.toThrow();
    });
  });

  test("rejects empty scopes []", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      await expect(
        createApiKey({
          ctx,
          input: { name: `${TEST_PREFIX}-empty-scope`, scopes: [] },
        }),
      ).rejects.toThrow();
    });
  });

  test("rejects read-only actor", async () => {
    await withTestTransaction(async (tx) => {
      const readOnlyCtx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "k-read",
          userId: 1,
          scopes: ["read"],
        }),
        db: tx,
      };
      await expect(
        createApiKey({
          ctx: readOnlyCtx,
          input: { name: `${TEST_PREFIX}-rejects-read` },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  test("rejects write key: admin verbs need the admin scope", async () => {
    await withTestTransaction(async (tx) => {
      const writeKeyCtx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "k-write",
          userId: 1,
          scopes: ["write"],
        }),
        db: tx,
      };
      await expect(
        createApiKey({
          ctx: writeKeyCtx,
          input: { name: `${TEST_PREFIX}-rejects-read` },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});

describe("listApiKeys", () => {
  test("enriches each key with creator info", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-list` },
      });

      const rows = await listApiKeys({ ctx });
      const found = rows.find((r) => r.id === key.id);
      expect(found).toBeDefined();
      expect(found?.createdBy?.id).toBe(1);
    });
  });
});

describe("revokeApiKey", () => {
  test("deletes the key and throws NotFoundError for unknown ids", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-revoke` },
      });

      await revokeApiKey({ ctx, input: { id: key.id } });

      const row = await tx
        .select({ id: apiKey.id })
        .from(apiKey)
        .where(eq(apiKey.id, key.id))
        .get();
      expect(row).toBeUndefined();

      await expect(
        revokeApiKey({ ctx, input: { id: 999_999_999 } }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  test("self-revoke carve-out: read-only key can revoke itself", async () => {
    await withTestTransaction(async (tx) => {
      // Create the key as a user so we get a real row id back.
      const { key } = await createApiKey({
        ctx: { ...teamCtx, db: tx },
        input: { name: `${TEST_PREFIX}-self-revoke`, scopes: ["read"] },
      });

      // Now revoke as the read-only key itself — should succeed.
      const selfCtx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: String(key.id),
          userId: 1,
          scopes: ["read"],
        }),
        db: tx,
      };
      await revokeApiKey({ ctx: selfCtx, input: { id: key.id } });

      const row = await tx
        .select({ id: apiKey.id })
        .from(apiKey)
        .where(eq(apiKey.id, key.id))
        .get();
      expect(row).toBeUndefined();
    });
  });

  test("audit row captures scopes in `before` snapshot", async () => {
    // Create with a non-default scope, revoke, and confirm the audit
    // row's `before` snapshot carries it. Asserts the create/delete
    // pair stays symmetric — both sides should expose `scopes` so
    // reviewers can answer "what scope did this key have?" without
    // querying a deleted row.
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-audit-snap`, scopes: ["read"] },
      });
      await revokeApiKey({ ctx, input: { id: key.id } });

      const rows = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "api_key",
        entityId: key.id,
        db: tx,
      });
      const deleteRow = rows.find((r) => r.action === "api_key.delete");
      const createRow = rows.find((r) => r.action === "api_key.create");

      expect(deleteRow?.before).toMatchObject({
        id: key.id,
        prefix: key.prefix,
        scopes: ["read"],
      });
      expect(createRow?.after).toMatchObject({
        id: key.id,
        prefix: key.prefix,
        scopes: ["read"],
      });
      // Symmetry: snapshots strip the same secret/header columns.
      const forbidden = ["hashedToken", "workspaceId", "createdById"];
      for (const k of forbidden) {
        expect(deleteRow?.before).not.toHaveProperty(k);
        expect(createRow?.after).not.toHaveProperty(k);
      }
    });
  });

  test("read-only actor cannot revoke a different key", async () => {
    await withTestTransaction(async (tx) => {
      const { key } = await createApiKey({
        ctx: { ...teamCtx, db: tx },
        input: { name: `${TEST_PREFIX}-other-key` },
      });

      // Read-only actor with a different keyId tries to revoke `key`.
      const otherCtx = {
        ...makeApiKeyCtx(teamCtx.workspace, {
          keyId: "different-key-id",
          userId: 1,
          scopes: ["read"],
        }),
        db: tx,
      };
      await expect(
        revokeApiKey({ ctx: otherCtx, input: { id: key.id } }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});

describe("verifyApiKey", () => {
  test("resolves the stored row for a valid token", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { token, key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-verify` },
      });

      const row = await verifyApiKey({ token }, { db: tx });
      expect(row?.id).toBe(key.id);
    });
  });

  test("returns null for malformed tokens", async () => {
    await withTestTransaction(async (tx) => {
      const row = await verifyApiKey({ token: "not-an-os-key" }, { db: tx });
      expect(row).toBeNull();
    });
  });

  test("returns null for a prefix-match with wrong body", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { token } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-verify-wrong` },
      });

      const wrong = `${token.slice(0, 11)}${"f".repeat(24)}`;
      const row = await verifyApiKey({ token: wrong }, { db: tx });
      expect(row).toBeNull();
    });
  });
});

describe("updateApiKeyLastUsed", () => {
  test("skips the write when lastUsedAt is recent", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-lastused` },
      });

      const now = new Date();
      const wrote = await updateApiKeyLastUsed(
        { id: key.id, lastUsedAt: now },
        { db: tx },
      );
      expect(wrote).toBe(false);
    });
  });

  test("writes when lastUsedAt is null or past the debounce window", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-lastused-null` },
      });

      const wrote = await updateApiKeyLastUsed(
        { id: key.id, lastUsedAt: null },
        { db: tx },
      );
      expect(wrote).toBe(true);

      const row = await tx
        .select({ lastUsedAt: apiKey.lastUsedAt })
        .from(apiKey)
        .where(eq(apiKey.id, key.id))
        .get();
      expect(row?.lastUsedAt).toBeInstanceOf(Date);
    });
  });
});

describe("authenticateApiKey", () => {
  test("an unknown prefix is reported as unknown", async () => {
    await withTestTransaction(async (tx) => {
      const result = await authenticateApiKey(`os_${"0".repeat(32)}`, {
        db: tx,
      });
      expect(result.status).toBe("unknown");
    });
  });

  test("a valid token returns the key without its hash", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { token, key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-auth-valid` },
      });
      const result = await authenticateApiKey(token, { db: tx });
      expect(result.status).toBe("valid");
      if (result.status !== "valid") return;
      expect(result.key.id).toBe(key.id);
      expect(result.key.workspaceId).toBe(teamCtx.workspace.id);
      expect(result.key).not.toHaveProperty("hashedToken");
    });
  });

  test("a matching prefix with the wrong secret is invalid", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { token } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-auth-invalid` },
      });
      const last = token.endsWith("a") ? "b" : "a";
      const result = await authenticateApiKey(`${token.slice(0, -1)}${last}`, {
        db: tx,
      });
      expect(result.status).toBe("invalid");
    });
  });

  test("an expired key is reported as expired", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...teamCtx, db: tx };
      const { token, key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-auth-expired` },
      });
      await tx
        .update(apiKey)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(apiKey.id, key.id));
      const result = await authenticateApiKey(token, { db: tx });
      expect(result.status).toBe("expired");
    });
  });

  describe("after the token was already verified", () => {
    async function verifiedKey(tx: NonNullable<ServiceContext["db"]>) {
      const ctx = { ...teamCtx, db: tx };
      const { token, key } = await createApiKey({
        ctx,
        input: { name: `${TEST_PREFIX}-auth-warm` },
      });
      const first = await authenticateApiKey(token, { db: tx });
      expect(first.status).toBe("valid");
      return { ctx, token, key };
    }

    test("the wrong secret behind the same prefix is invalid", async () => {
      await withTestTransaction(async (tx) => {
        const { token } = await verifiedKey(tx);
        const last = token.endsWith("a") ? "b" : "a";
        const result = await authenticateApiKey(
          `${token.slice(0, -1)}${last}`,
          { db: tx },
        );
        expect(result.status).toBe("invalid");
      });
    });

    test("an expired key is expired", async () => {
      await withTestTransaction(async (tx) => {
        const { token, key } = await verifiedKey(tx);
        await tx
          .update(apiKey)
          .set({ expiresAt: new Date(Date.now() - 60_000) })
          .where(eq(apiKey.id, key.id));
        const result = await authenticateApiKey(token, { db: tx });
        expect(result.status).toBe("expired");
      });
    });

    test("a revoked key is unknown", async () => {
      await withTestTransaction(async (tx) => {
        const { ctx, token, key } = await verifiedKey(tx);
        await revokeApiKey({ ctx, input: { id: key.id } });
        const result = await authenticateApiKey(token, { db: tx });
        expect(result.status).toBe("unknown");
      });
    });

    test("a rotated hash makes the old token invalid", async () => {
      await withTestTransaction(async (tx) => {
        const { token, key } = await verifiedKey(tx);
        const { hash } = await generateApiKey();
        await tx
          .update(apiKey)
          .set({ hashedToken: hash })
          .where(eq(apiKey.id, key.id));
        const result = await authenticateApiKey(token, { db: tx });
        expect(result.status).toBe("invalid");
      });
    });

    test("new scopes are returned", async () => {
      await withTestTransaction(async (tx) => {
        const { token, key } = await verifiedKey(tx);
        await tx
          .update(apiKey)
          .set({ scopes: ["read"] })
          .where(eq(apiKey.id, key.id));
        const result = await authenticateApiKey(token, { db: tx });
        expect(result).toMatchObject({
          status: "valid",
          key: { scopes: ["read"] },
        });
      });
    });
  });
});
