import { eq } from "@openstatus/db";
import {
  event,
  outbox,
  webhookDelivery,
  webhookEndpoint,
} from "@openstatus/db/src/schema";
import { enqueue } from "@openstatus/outbox";
import {
  MAX_ENDPOINTS_PER_WORKSPACE,
  SECRET_ROTATION_GRACE_SECONDS,
  isWebhookSecret,
} from "@openstatus/webhook";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ZodError } from "zod";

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
  ForbiddenError,
  LimitExceededError,
  NotFoundError,
} from "../../errors";
import {
  type CreateWebhookEndpointInput,
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  disableWebhookEndpoint,
  getWebhookEndpoint,
  listWebhookEndpoints,
  loadDeliveryForAttempt,
  rotateWebhookEndpointSecret,
  updateWebhookEndpoint,
} from "../index";
import {
  webhookDelivery as webhookDeliveryKind,
  webhookDeliveryDedupKey,
  webhookEndpointSubjectKey,
} from "../kinds";

const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;

let ctx: ServiceContext;
let otherCtx: ServiceContext;

beforeAll(async () => {
  processEnv.OPENSTATUS_FEATURES = "webhook-events";
  const { workspace, userId } = await createWorkspaceFixture("team");
  ctx = makeUserCtx(workspace, { userId });
  const other = await createWorkspaceFixture("team");
  otherCtx = makeUserCtx(other.workspace, { userId: other.userId });
});

afterAll(() => {
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

const withDb = (tx: DB, base = ctx): ServiceContext => ({ ...base, db: tx });

const URL_ = "https://hooks.example.com/openstatus?token=s3cr3t";

function create(
  tx: DB,
  input: Partial<{ url: string; eventTypes: string[] }> = {},
) {
  return createWebhookEndpoint({
    ctx: withDb(tx),
    input: {
      url: input.url ?? URL_,
      description: "Ops bridge",
      // unchecked on purpose: the verb is what validates them
      eventTypes: (input.eventTypes ?? [
        "status_report.created",
      ]) as CreateWebhookEndpointInput["eventTypes"],
    },
  });
}

/** A pending delivery of a fresh event to the endpoint, with its outbox row. */
async function pendingDelivery(tx: DB, endpointId: number) {
  const ev = await tx
    .insert(event)
    .values({
      workspaceId: ctx.workspace.id,
      type: "status_report.created",
      data: { status_report: "1" },
    })
    .returning()
    .get();
  const delivery = await tx
    .insert(webhookDelivery)
    .values({
      workspaceId: ctx.workspace.id,
      eventId: ev.id,
      endpointId,
      trigger: "event",
    })
    .returning()
    .get();
  await enqueue(tx, webhookDeliveryKind, {
    dedupKey: webhookDeliveryDedupKey(delivery.id),
    subjectKey: webhookEndpointSubjectKey(endpointId),
    workspaceId: ctx.workspace.id,
    payload: { deliveryId: delivery.id },
  });
  return delivery;
}

const outboxRows = (tx: DB, endpointId: number) =>
  tx
    .select()
    .from(outbox)
    .where(eq(outbox.subjectKey, webhookEndpointSubjectKey(endpointId)))
    .all();

describe("createWebhookEndpoint", () => {
  test("returns the row with a whsec_ secret and audits it redacted", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await create(tx, {
        eventTypes: [
          "incident.created",
          "incident.created",
          "maintenance.updated",
        ],
      });
      expect(endpoint).toMatchObject({
        workspaceId: ctx.workspace.id,
        url: URL_,
        description: "Ops bridge",
        eventTypes: ["incident.created", "maintenance.updated"],
        status: "active",
        previousSecret: null,
        disabledReason: null,
      });
      expect(isWebhookSecret(endpoint.secret)).toBe(true);

      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "webhook_endpoint.create",
        entityType: "webhook_endpoint",
        entityId: endpoint.id,
        db: tx,
      });
      const audit = JSON.stringify(
        await readAuditLog({ workspaceId: ctx.workspace.id, db: tx }),
      );
      expect(audit).not.toContain(endpoint.secret);
      expect(audit).not.toContain("s3cr3t");
    });
  });

  test("https only, and no private addresses", async () => {
    await withTestTransaction(async (tx) => {
      for (const url of [
        "http://hooks.example.com/x",
        "https://127.0.0.1/x",
        "not a url",
        "https://",
      ]) {
        await expect(create(tx, { url })).rejects.toThrow(ZodError);
      }
      for (const host of [
        "api.internal",
        "app.flycast",
        "nas.local",
        "LOCALHOST.localhost.",
        "redis",
        "kubernetes.default.svc",
      ]) {
        await expect(
          create(tx, { url: `https://${host}/x` }),
        ).rejects.toThrow(ZodError);
      }
      for (const url of [
        "https://internal.example.com/x",
        "https://[2606:4700:4700::1111]/x",
      ]) {
        const created = await create(tx, { url });
        expect(created.url).toBe(url);
      }
    });
  });

  test("event types: at least one, each subscribable", async () => {
    await withTestTransaction(async (tx) => {
      await expect(create(tx, { eventTypes: [] })).rejects.toThrow(ZodError);
      await expect(
        create(tx, { eventTypes: ["webhook.test"] }),
      ).rejects.toThrow(ZodError);
      await expect(
        create(tx, { eventTypes: ["status_report.archived"] }),
      ).rejects.toThrow(ZodError);
    });
  });

  test("a blank description is stored as null, on create and update", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await createWebhookEndpoint({
        ctx: withDb(tx),
        input: {
          url: URL_,
          description: "  ",
          eventTypes: ["status_report.created"],
        },
      });
      expect(endpoint.description).toBeNull();

      const described = await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id, description: "Ops bridge" },
      });
      expect(described.description).toBe("Ops bridge");

      const cleared = await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id, description: "" },
      });
      expect(cleared.description).toBeNull();
    });
  });

  test(`at most ${MAX_ENDPOINTS_PER_WORKSPACE} per workspace`, async () => {
    await withTestTransaction(async (tx) => {
      for (let i = 0; i < MAX_ENDPOINTS_PER_WORKSPACE; i++) await create(tx);
      await expect(create(tx)).rejects.toBeInstanceOf(LimitExceededError);
    });
  });

  test("notifications:write manages endpoints", async () => {
    await withTestTransaction(async (tx) => {
      const writer = withDb(
        tx,
        makeApiKeyCtx(ctx.workspace, {
          keyId: "k_webhook_write",
          scopes: ["notifications:write"],
        }),
      );
      const created = await createWebhookEndpoint({
        ctx: writer,
        input: { url: URL_, eventTypes: ["incident.created"] },
      });
      expect(
        (await listWebhookEndpoints({ ctx: writer })).map((e) => e.id),
      ).toEqual([created.id]);
      expect(
        (await getWebhookEndpoint({ ctx: writer, input: { id: created.id } }))
          .secret,
      ).toBe(created.secret);
    });
  });

  test("rejects read-only actor", async () => {
    await withTestTransaction(async (tx) => {
      const { id } = await create(tx);
      const reader = withDb(
        tx,
        makeApiKeyCtx(ctx.workspace, {
          keyId: "k_webhook_read",
          scopes: ["notifications:read"],
        }),
      );
      expect((await listWebhookEndpoints({ ctx: reader })).length).toBe(1);
      await expect(
        createWebhookEndpoint({
          ctx: reader,
          input: { url: URL_, eventTypes: ["incident.created"] },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        getWebhookEndpoint({ ctx: reader, input: { id } }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        updateWebhookEndpoint({
          ctx: reader,
          input: { id, status: "disabled" },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        rotateWebhookEndpointSecret({ ctx: reader, input: { id } }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        deleteWebhookEndpoint({ ctx: reader, input: { id } }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  test("rejects other-group key", async () => {
    await withTestTransaction(async (tx) => {
      const apiKey = withDb(
        tx,
        makeApiKeyCtx(ctx.workspace, {
          keyId: "k_webhook_other",
          scopes: ["monitors:write", "incidents:write"],
        }),
      );
      await expect(
        createWebhookEndpoint({
          ctx: apiKey,
          input: { url: URL_, eventTypes: ["incident.created"] },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        listWebhookEndpoints({ ctx: apiKey }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  test("disableWebhookEndpoint stays out of a key's reach", async () => {
    await withTestTransaction(async (tx) => {
      const { id } = await create(tx);
      await expect(
        disableWebhookEndpoint({
          ctx: withDb(
            tx,
            makeApiKeyCtx(ctx.workspace, {
              keyId: "k_webhook_write",
              scopes: ["write"],
            }),
          ),
          input: { id, reason: "failing" },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  test("unavailable while the flag is off", async () => {
    delete processEnv.OPENSTATUS_FEATURES;
    try {
      await withTestTransaction(async (tx) => {
        await expect(create(tx)).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          listWebhookEndpoints({ ctx: withDb(tx) }),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });
    } finally {
      processEnv.OPENSTATUS_FEATURES = "webhook-events";
    }
  });
});

describe("list and get", () => {
  test("list hides the secrets, get reveals them; other workspaces 404", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await create(tx);
      const [listed] = await listWebhookEndpoints({ ctx: withDb(tx) });
      expect(listed).toMatchObject({ id: endpoint.id, url: URL_ });
      expect(listed).not.toHaveProperty("secret");
      expect(listed).not.toHaveProperty("previousSecret");

      const got = await getWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id },
      });
      expect(got.secret).toBe(endpoint.secret);

      await expect(
        getWebhookEndpoint({
          ctx: withDb(tx, otherCtx),
          input: { id: endpoint.id },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});

describe("updateWebhookEndpoint", () => {
  test("edits fields and audits the change", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await create(tx);
      const updated = await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: {
          id: endpoint.id,
          url: "https://hooks.example.com/v2",
          description: null,
          eventTypes: ["incident.deleted"],
        },
      });
      expect(updated).toMatchObject({
        url: "https://hooks.example.com/v2",
        description: null,
        eventTypes: ["incident.deleted"],
      });
      const [row] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "webhook_endpoint",
        entityId: endpoint.id,
        db: tx,
      });
      expect(row?.action).toBe("webhook_endpoint.update");
      expect(row?.changedFields).toEqual(
        expect.arrayContaining(["url", "description", "eventTypes"]),
      );
      expect(row?.after).toMatchObject({ url: "[redacted]" });
      await expect(
        updateWebhookEndpoint({
          ctx: withDb(tx),
          input: { id: endpoint.id, url: "http://hooks.example.com/v2" },
        }),
      ).rejects.toThrow(ZodError);
    });
  });

  test("disabling cancels pending deliveries; re-enabling clears the reason", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await create(tx);
      const delivery = await pendingDelivery(tx, endpoint.id);

      const disabled = await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id, status: "disabled" },
      });
      expect(disabled).toMatchObject({
        status: "disabled",
        disabledReason: "manual",
      });
      expect(disabled.disabledAt).toBeInstanceOf(Date);
      const [row] = await outboxRows(tx, endpoint.id);
      expect(row).toMatchObject({
        deliveryStatus: "settled",
        outcome: "canceled",
      });
      const failed = await tx
        .select()
        .from(webhookDelivery)
        .where(eq(webhookDelivery.id, delivery.id))
        .get();
      expect(failed?.status).toBe("failed");
      expect(
        await loadDeliveryForAttempt({ deliveryId: delivery.id, db: tx }),
      ).toEqual({ status: "skip", reason: "delivery_settled" });

      const enabled = await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id, status: "active" },
      });
      expect(enabled).toMatchObject({
        status: "active",
        disabledReason: null,
        disabledAt: null,
      });
    });
  });

  test("disableWebhookEndpoint keeps the first reason", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await create(tx);
      const system = withDb(tx, {
        ...ctx,
        actor: { type: "system", job: "webhook-delivery" },
      });
      const gone = await disableWebhookEndpoint({
        ctx: system,
        input: { id: endpoint.id, reason: "gone", deliveryId: 1 },
      });
      expect(gone.disabledReason).toBe("gone");
      const again = await disableWebhookEndpoint({
        ctx: system,
        input: { id: endpoint.id, reason: "failing" },
      });
      expect(again.disabledReason).toBe("gone");
      const [audit] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "webhook_endpoint",
        entityId: endpoint.id,
        db: tx,
      });
      expect(audit).toMatchObject({
        actorType: "system",
        metadata: { deliveryId: 1 },
      });
    });
  });
});

describe("rotateWebhookEndpointSecret", () => {
  test("signs with both secrets during the grace window, then only the new one", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await create(tx);
      const delivery = await pendingDelivery(tx, endpoint.id);
      const rotated = await rotateWebhookEndpointSecret({
        ctx: withDb(tx),
        input: { id: endpoint.id },
      });
      expect(rotated.secret).not.toBe(endpoint.secret);
      expect(rotated.previousSecret).toBe(endpoint.secret);
      const expiresAt = rotated.previousSecretExpiresAt?.getTime() ?? 0;
      expect(expiresAt - Date.now()).toBeGreaterThan(
        (SECRET_ROTATION_GRACE_SECONDS - 60) * 1000,
      );

      const now = await loadDeliveryForAttempt({
        deliveryId: delivery.id,
        db: tx,
      });
      expect(now.status === "ready" && now.secrets).toEqual([
        rotated.secret,
        endpoint.secret,
      ]);
      const later = await loadDeliveryForAttempt({
        deliveryId: delivery.id,
        db: tx,
        now: new Date(expiresAt + 1000),
      });
      expect(later.status === "ready" && later.secrets).toEqual([
        rotated.secret,
      ]);

      const audit = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "webhook_endpoint",
        entityId: endpoint.id,
        db: tx,
      });
      expect(audit[0]?.changedFields).toEqual(
        expect.arrayContaining(["secret", "previousSecret"]),
      );
      const text = JSON.stringify(audit);
      expect(text).not.toContain(endpoint.secret);
      expect(text).not.toContain(rotated.secret);
    });
  });
});

describe("deleteWebhookEndpoint", () => {
  test("removes the endpoint, its deliveries and its outbox rows", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await create(tx);
      const delivery = await pendingDelivery(tx, endpoint.id);
      expect(await outboxRows(tx, endpoint.id)).toHaveLength(1);

      await deleteWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id },
      });
      expect(
        await tx
          .select()
          .from(webhookEndpoint)
          .where(eq(webhookEndpoint.id, endpoint.id))
          .all(),
      ).toEqual([]);
      expect(
        await tx
          .select()
          .from(webhookDelivery)
          .where(eq(webhookDelivery.id, delivery.id))
          .all(),
      ).toEqual([]);
      expect(await outboxRows(tx, endpoint.id)).toEqual([]);
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "webhook_endpoint.delete",
        entityType: "webhook_endpoint",
        entityId: endpoint.id,
        db: tx,
      });
    });
  });
});
