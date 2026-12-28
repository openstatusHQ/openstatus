import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeApiKeyCtx,
  makeUserCtx,
  readAuditLog,
  withTestTransaction,
} from "../../../test/helpers";
import { REDACTED } from "../../audit/redact";
import type { ServiceContext } from "../../context";
import { ForbiddenError, NotFoundError, ValidationError } from "../../errors";
import { createAlertSource } from "../create";
import { deleteAlertSource } from "../delete";
import { getAlertSource, listAlertSources } from "../list";
import { rotateAlertSourceToken } from "../rotate";
import { updateAlertSource } from "../update";

const processEnv: Record<string, string | undefined> = process.env;

const TOKEN = /^[\w-]{16,64}$/;

let ctx: ServiceContext;
let freeCtx: ServiceContext;
let userId: number;

beforeAll(async () => {
  const team = await createWorkspaceFixture("team");
  userId = team.userId;
  ctx = makeUserCtx(team.workspace, { userId });
  const free = await createWorkspaceFixture("free");
  freeCtx = makeUserCtx(free.workspace, { userId: free.userId });
});

describe("createAlertSource", () => {
  test("copies the preset and generates the token", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      // a webhook source may start without a mapping
      const webhook = await createAlertSource({
        ctx: c,
        input: { name: "Zapier", kind: "webhook" },
      });
      expect(webhook.token).toMatch(TOKEN);
      expect(webhook.verify).toEqual({ mode: "token" });
      expect(webhook.signingSecret).toBeNull();
      expect(webhook.mapping).toBeNull();
      expect(webhook.createdBy).toBe(userId);
      expect(webhook.updatedBy).toBe(userId);

      const [row] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert_source",
        entityId: webhook.id,
        db: tx,
      });
      expect(row?.action).toBe("alert_source.create");
      expect(row?.after).toMatchObject({ token: REDACTED, name: "Zapier" });

      const grafana = await createAlertSource({
        ctx: c,
        input: { name: "Grafana", kind: "grafana" },
      });
      expect(grafana.verify.mode).toBe("hmac");
      expect(grafana.signingSecret).toMatch(TOKEN);

      const sentry = await createAlertSource({
        ctx: c,
        input: { name: "Sentry", kind: "sentry" },
      });
      expect(sentry.signingSecret).toMatch(TOKEN);
      expect(sentry.expireAfterMinutes).toBe(60);
    });
  });

  test("refuses an unknown kind", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      await expect(
        createAlertSource({ ctx: c, input: { name: "X", kind: "pagerduty" } }),
      ).rejects.toThrow(ValidationError);
    });
  });

  test("needs the feature and the write scope", async () => {
    const readOnly = makeApiKeyCtx(ctx.workspace, {
      keyId: "k-ro",
      scopes: ["incidents:read"],
    });
    await expect(
      createAlertSource({
        ctx: readOnly,
        input: { name: "A", kind: "webhook" },
      }),
    ).rejects.toThrow(ForbiddenError);
    const otherGroup = makeApiKeyCtx(ctx.workspace, {
      keyId: "k-monitors",
      scopes: ["monitors:write"],
    });
    await expect(
      createAlertSource({
        ctx: otherGroup,
        input: { name: "A", kind: "webhook" },
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(listAlertSources({ ctx: otherGroup })).rejects.toThrow(
      ForbiddenError,
    );

    delete processEnv.OPENSTATUS_FEATURES;
    try {
      await expect(listAlertSources({ ctx })).rejects.toThrow(ForbiddenError);
    } finally {
      processEnv.OPENSTATUS_FEATURES = "alerts";
    }
  });
});

describe("updateAlertSource", () => {
  test("changes fields, resets the mapping and keeps a no-op silent", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const created = await createAlertSource({
        ctx: c,
        input: { name: "Hook", kind: "webhook" },
      });
      const mapped = await updateAlertSource({
        ctx: c,
        input: {
          id: created.id,
          mapping: {
            fields: {
              dedupKey: { path: "body.id" },
              action: { value: "trigger" },
              title: { path: "body.title" },
            },
          },
        },
      });
      expect(mapped.mapping).not.toBeNull();

      const updated = await updateAlertSource({
        ctx: c,
        input: {
          id: created.id,
          name: "Renamed",
          status: "disabled",
          mapping: null,
          decode: "form",
        },
      });
      expect(updated).toMatchObject({
        kind: "webhook",
        name: "Renamed",
        status: "disabled",
        mapping: null,
        decode: "form",
      });

      const before = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert_source",
        entityId: created.id,
        db: tx,
      });
      expect(before[0]?.action).toBe("alert_source.update");
      expect(before[0]?.after).toMatchObject({ decode: "form" });
      await updateAlertSource({
        ctx: c,
        input: { id: created.id, name: "Renamed" },
      });
      const after = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert_source",
        entityId: created.id,
        db: tx,
      });
      expect(after).toHaveLength(before.length);
    });
  });

  test("only a webhook source sets its decoding and verification", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const grafana = await createAlertSource({
        ctx: c,
        input: { name: "Grafana", kind: "grafana" },
      });
      await expect(
        updateAlertSource({
          ctx: c,
          input: { id: grafana.id, decode: "form" },
        }),
      ).rejects.toThrow(ValidationError);
      await expect(
        updateAlertSource({
          ctx: c,
          input: { id: grafana.id, verify: { mode: "header", header: "x-k" } },
        }),
      ).rejects.toThrow(ValidationError);
    });
  });

  test("a signing mode always has a secret", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const created = await createAlertSource({
        ctx: c,
        input: { name: "Hook", kind: "webhook" },
      });
      const signed = await updateAlertSource({
        ctx: c,
        input: {
          id: created.id,
          verify: { mode: "header", header: "x-openstatus-secret" },
        },
      });
      expect(signed.signingSecret).toMatch(TOKEN);

      const given = await updateAlertSource({
        ctx: c,
        input: { id: created.id, signingSecret: "their-secret" },
      });
      expect(given.signingSecret).toBe("their-secret");

      await expect(
        updateAlertSource({
          ctx: c,
          input: { id: created.id, verify: { mode: "hmac" } },
        }),
      ).rejects.toThrow(ValidationError);
    });
  });

  test("another workspace's source is not found", async () => {
    await withTestTransaction(async (tx) => {
      const created = await createAlertSource({
        ctx: { ...freeCtx, db: tx },
        input: { name: "Theirs", kind: "webhook" },
      });
      await expect(
        updateAlertSource({
          ctx: { ...ctx, db: tx },
          input: { id: created.id, name: "Mine" },
        }),
      ).rejects.toThrow(NotFoundError);
    });
  });
});

describe("reads, rotation and delete", () => {
  test("lists without secrets; get reveals them with the write scope", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const created = await createAlertSource({
        ctx: c,
        input: { name: "Grafana", kind: "grafana" },
      });
      const [listed] = await listAlertSources({ ctx: c });
      expect(listed?.id).toBe(created.id);
      expect(listed).not.toHaveProperty("token");
      expect(listed).not.toHaveProperty("previousToken");
      expect(listed).not.toHaveProperty("signingSecret");

      const got = await getAlertSource({ ctx: c, input: { id: created.id } });
      expect(got.token).toBe(created.token);
      expect(got.signingSecret).toBe(created.signingSecret);

      const readOnly = {
        ...makeApiKeyCtx(ctx.workspace, {
          keyId: "k-ro",
          scopes: ["incidents:read"],
        }),
        db: tx,
      };
      await expect(
        getAlertSource({ ctx: readOnly, input: { id: created.id } }),
      ).rejects.toThrow(ForbiddenError);
    });
  });

  test("rotation keeps the old token for a day", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const created = await createAlertSource({
        ctx: c,
        input: { name: "Zapier", kind: "webhook" },
      });
      const rotated = await rotateAlertSourceToken({
        ctx: c,
        input: { id: created.id },
      });
      expect(rotated.token).toMatch(TOKEN);
      expect(rotated.token).not.toBe(created.token);
      expect(rotated.previousToken).toBe(created.token);
      const hours =
        ((rotated.previousTokenExpiresAt?.getTime() ?? 0) - Date.now()) /
        3_600_000;
      expect(hours).toBeGreaterThan(23);
      expect(hours).toBeLessThanOrEqual(24);

      const [row] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert_source",
        entityId: created.id,
        db: tx,
      });
      expect(row?.action).toBe("alert_source.update");
      expect(row?.changedFields).toEqual(
        expect.arrayContaining(["token", "previousToken"]),
      );
      expect(row?.after).toMatchObject({
        token: REDACTED,
        previousToken: REDACTED,
      });
    });
  });

  test("delete removes the source and audits it", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const created = await createAlertSource({
        ctx: c,
        input: { name: "Zapier", kind: "webhook" },
      });
      await deleteAlertSource({ ctx: c, input: { id: created.id } });
      expect(await listAlertSources({ ctx: c })).toHaveLength(0);
      const [row] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert_source",
        entityId: created.id,
        db: tx,
      });
      expect(row?.action).toBe("alert_source.delete");
      await expect(
        deleteAlertSource({ ctx: c, input: { id: created.id } }),
      ).rejects.toThrow(NotFoundError);
    });
  });
});
