import {
  type DescMessage,
  fromJson,
  type JsonObject,
  type JsonValue,
  type MessageShape,
} from "@bufbuild/protobuf";
import { db, eq, inArray } from "@openstatus/db";
import {
  event,
  oauthClient,
  oauthGrant,
  outbox,
  type Scope,
  webhookDelivery,
  webhookEndpoint,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import {
  GetEventResponseSchema,
  ListEventsResponseSchema,
} from "@openstatus/proto/event/v1";
import {
  CreateWebhookEndpointResponseSchema,
  DeleteWebhookEndpointResponseSchema,
  GetWebhookDeliveryResponseSchema,
  GetWebhookEndpointResponseSchema,
  ListWebhookDeliveriesResponseSchema,
  ListWebhookEndpointsResponseSchema,
  ReplayWebhookDeliveryResponseSchema,
  RotateWebhookEndpointSecretResponseSchema,
  SendWebhookTestEventResponseSchema,
  UpdateWebhookEndpointResponseSchema,
  WebhookDeliveryStatus,
  WebhookDeliveryTrigger,
  WebhookEndpointDisabledReason,
  WebhookEndpointStatus,
} from "@openstatus/proto/webhook/v1";
import { clearAuditLogFor } from "@openstatus/services/test/helpers";
import { webhookEndpointSubjectKey } from "@openstatus/services/webhook/kinds";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { app } from "../../../../../index";

const WEBHOOK = "openstatus.webhook.v1.WebhookService";
const EVENT = "openstatus.event.v1.EventService";

// The flag is read from the env at call time; it is on for this whole file
// except where a test turns it off.
const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;
processEnv.OPENSTATUS_FEATURES = "webhook-events";

type Auth = Record<string, string>;

function post(service: string, method: string, body: JsonObject, auth: Auth) {
  return app.request(`/rpc/${service}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify(body),
  });
}

async function call<T extends DescMessage>(
  schema: T,
  service: string,
  method: string,
  body: JsonObject,
  auth: Auth,
): Promise<MessageShape<T>> {
  const res = await post(service, method, body, auth);
  const json: JsonValue = await res.json();
  if (res.status !== 200) {
    throw new Error(`${method} → ${res.status} ${JSON.stringify(json)}`);
  }
  return fromJson(schema, json);
}

const rpc = <T extends DescMessage>(
  schema: T,
  method: string,
  body: JsonObject,
  auth: Auth,
) => call(schema, WEBHOOK, method, body, auth);

async function rpcError(
  service: string,
  method: string,
  body: JsonObject,
  auth: Auth,
): Promise<{ status: number; code: string; message: string }> {
  const res = await post(service, method, body, auth);
  const json: { code?: string; message?: string } = await res.json();
  return {
    status: res.status,
    code: json.code ?? "",
    message: json.message ?? "",
  };
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const URL_ = "https://hooks.example.com/openstatus";

let workspaceId: number;
let otherWorkspaceId: number;
let userId: number;
let key: Auth;
let otherKey: Auth;
let clientId: string;

async function tokenWith(scope: Scope[]): Promise<Auth> {
  const token = `os_oat_${crypto.randomUUID().replaceAll("-", "")}`;
  const later = new Date(Date.now() + 60 * 60 * 1000);
  await db.insert(oauthGrant).values({
    clientId,
    userId,
    workspaceId,
    scope,
    accessTokenHash: await sha256Hex(token),
    accessTokenExpiresAt: later,
    refreshTokenHash: await sha256Hex(`${token}-refresh`),
    refreshTokenExpiresAt: later,
  });
  return { Authorization: `Bearer ${token}` };
}

function createEndpoint(auth: Auth = key) {
  return rpc(
    CreateWebhookEndpointResponseSchema,
    "CreateWebhookEndpoint",
    {
      url: URL_,
      description: "Ops bridge",
      eventTypes: ["status_report.created", "incident.updated"],
    },
    auth,
  );
}

beforeAll(async () => {
  const fixture = await createTestWorkspace({ plan: "team" });
  workspaceId = fixture.workspace.id;
  userId = fixture.user.id;
  otherWorkspaceId = (await createTestWorkspace({ plan: "team" })).workspace.id;
  key = { "x-openstatus-key": String(workspaceId) };
  otherKey = { "x-openstatus-key": String(otherWorkspaceId) };

  clientId = `rpc-webhook-scopes-${workspaceId}`;
  await db.insert(oauthClient).values({
    clientId,
    redirectUris: ["http://localhost/callback"],
  });
});

afterAll(async () => {
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;

  const workspaces = [workspaceId, otherWorkspaceId];
  const endpoints = await db
    .select({ id: webhookEndpoint.id })
    .from(webhookEndpoint)
    .where(inArray(webhookEndpoint.workspaceId, workspaces))
    .all();
  const deliveries = await db
    .select({ id: webhookDelivery.id })
    .from(webhookDelivery)
    .where(inArray(webhookDelivery.workspaceId, workspaces))
    .all();
  await db.delete(outbox).where(inArray(outbox.workspaceId, workspaces));
  await db.delete(event).where(inArray(event.workspaceId, workspaces));
  await db
    .delete(webhookEndpoint)
    .where(inArray(webhookEndpoint.workspaceId, workspaces));
  await db.delete(oauthClient).where(eq(oauthClient.clientId, clientId));
  // audit rows outlive their entity and would be inherited by a recycled id
  await clearAuditLogFor({
    entityType: "webhook_endpoint",
    entityIds: endpoints.map((e) => e.id),
  });
  await clearAuditLogFor({
    entityType: "webhook_delivery",
    entityIds: deliveries.map((d) => d.id),
  });
});

describe("WebhookService", () => {
  test("creates, lists, reads, rotates and deletes an endpoint", async () => {
    const created = await createEndpoint();
    const endpoint = created.endpoint;
    if (!endpoint) throw new Error("no endpoint");
    expect(endpoint.url).toBe(URL_);
    expect(endpoint.description).toBe("Ops bridge");
    expect(endpoint.eventTypes).toEqual([
      "status_report.created",
      "incident.updated",
    ]);
    expect(endpoint.status).toBe(WebhookEndpointStatus.ACTIVE);
    expect(endpoint.secret).toMatch(/^whsec_/);
    expect(endpoint.previousSecret).toBeUndefined();

    const listed = await rpc(
      ListWebhookEndpointsResponseSchema,
      "ListWebhookEndpoints",
      {},
      key,
    );
    const inList = listed.endpoints.find((e) => e.id === endpoint.id);
    expect(inList?.url).toBe(URL_);
    // lists never carry secrets
    expect(inList?.secret).toBeUndefined();

    const got = await rpc(
      GetWebhookEndpointResponseSchema,
      "GetWebhookEndpoint",
      { id: endpoint.id },
      key,
    );
    expect(got.endpoint?.secret).toBe(endpoint.secret);

    const rotated = await rpc(
      RotateWebhookEndpointSecretResponseSchema,
      "RotateWebhookEndpointSecret",
      { id: endpoint.id },
      key,
    );
    expect(rotated.endpoint?.secret).toMatch(/^whsec_/);
    expect(rotated.endpoint?.secret).not.toBe(endpoint.secret);
    expect(rotated.endpoint?.previousSecret).toBe(endpoint.secret);
    expect(
      Date.parse(rotated.endpoint?.previousSecretExpiresAt ?? ""),
    ).toBeGreaterThan(Date.now());

    const deleted = await rpc(
      DeleteWebhookEndpointResponseSchema,
      "DeleteWebhookEndpoint",
      { id: endpoint.id },
      key,
    );
    expect(deleted.success).toBe(true);

    const gone = await rpcError(
      WEBHOOK,
      "GetWebhookEndpoint",
      { id: endpoint.id },
      key,
    );
    expect(gone.code).toBe("not_found");
  });

  test("updates fields and disables and re-enables an endpoint", async () => {
    const { endpoint } = await createEndpoint();
    if (!endpoint) throw new Error("no endpoint");

    const updated = await rpc(
      UpdateWebhookEndpointResponseSchema,
      "UpdateWebhookEndpoint",
      {
        id: endpoint.id,
        url: "https://hooks.example.com/v2",
        clearDescription: true,
        eventTypes: ["maintenance.created"],
        status: "WEBHOOK_ENDPOINT_STATUS_DISABLED",
      },
      key,
    );
    expect(updated.endpoint?.url).toBe("https://hooks.example.com/v2");
    expect(updated.endpoint?.description).toBeUndefined();
    expect(updated.endpoint?.eventTypes).toEqual(["maintenance.created"]);
    expect(updated.endpoint?.status).toBe(WebhookEndpointStatus.DISABLED);
    expect(updated.endpoint?.disabledReason).toBe(
      WebhookEndpointDisabledReason.MANUAL,
    );
    expect(updated.endpoint?.secret).toBeUndefined();

    // a disabled endpoint takes no test event
    const refused = await rpcError(
      WEBHOOK,
      "SendWebhookTestEvent",
      { id: endpoint.id },
      key,
    );
    expect(refused.code).toBe("failed_precondition");

    const enabled = await rpc(
      UpdateWebhookEndpointResponseSchema,
      "UpdateWebhookEndpoint",
      { id: endpoint.id, status: "WEBHOOK_ENDPOINT_STATUS_ACTIVE" },
      key,
    );
    expect(enabled.endpoint?.status).toBe(WebhookEndpointStatus.ACTIVE);
    expect(enabled.endpoint?.disabledReason).toBeUndefined();
    // empty event_types keeps the current ones
    expect(enabled.endpoint?.eventTypes).toEqual(["maintenance.created"]);
  });

  test("sends a test event, pages deliveries and replays a settled one", async () => {
    const { endpoint } = await createEndpoint();
    if (!endpoint) throw new Error("no endpoint");

    const first = await rpc(
      SendWebhookTestEventResponseSchema,
      "SendWebhookTestEvent",
      { id: endpoint.id },
      key,
    );
    expect(first.event?.type).toBe("webhook.test");
    expect(first.event?.data).toEqual({});
    expect(first.delivery).toMatchObject({
      endpointId: endpoint.id,
      eventId: first.event?.id,
      eventType: "webhook.test",
      trigger: WebhookDeliveryTrigger.TEST,
      status: WebhookDeliveryStatus.PENDING,
      attempts: 0,
    });
    const second = await rpc(
      SendWebhookTestEventResponseSchema,
      "SendWebhookTestEvent",
      { id: endpoint.id },
      key,
    );
    const firstId = first.delivery?.id ?? "";
    const secondId = second.delivery?.id ?? "";

    const detail = await rpc(
      GetWebhookDeliveryResponseSchema,
      "GetWebhookDelivery",
      { id: firstId },
      key,
    );
    expect(detail.event?.id).toBe(first.event?.id);
    expect(JSON.parse(detail.payload)).toEqual({
      id: first.event?.id,
      type: "webhook.test",
      timestamp: first.event?.timestamp,
      data: {},
    });

    const page1 = await rpc(
      ListWebhookDeliveriesResponseSchema,
      "ListWebhookDeliveries",
      { endpointId: endpoint.id, limit: 1 },
      key,
    );
    expect(page1.deliveries.map((d) => d.id)).toEqual([secondId]);
    expect(page1.nextCursor).toBe(secondId);
    const page2 = await rpc(
      ListWebhookDeliveriesResponseSchema,
      "ListWebhookDeliveries",
      { endpointId: endpoint.id, limit: 1, cursor: page1.nextCursor ?? "" },
      key,
    );
    expect(page2.deliveries.map((d) => d.id)).toEqual([firstId]);
    expect(page2.nextCursor).toBeUndefined();

    // only a settled delivery replays
    const pending = await rpcError(
      WEBHOOK,
      "ReplayWebhookDelivery",
      { id: firstId },
      key,
    );
    expect(pending.code).toBe("failed_precondition");

    await db
      .update(webhookDelivery)
      .set({ status: "failed", completedAt: new Date() })
      .where(eq(webhookDelivery.id, Number(firstId)));

    const replayed = await rpc(
      ReplayWebhookDeliveryResponseSchema,
      "ReplayWebhookDelivery",
      { id: firstId },
      key,
    );
    expect(replayed.delivery).toMatchObject({
      endpointId: endpoint.id,
      eventId: first.event?.id,
      eventType: "webhook.test",
      trigger: WebhookDeliveryTrigger.REPLAY,
      status: WebhookDeliveryStatus.PENDING,
    });
    expect(Number(replayed.delivery?.id)).toBeGreaterThan(Number(secondId));

    // the replay is queued on the endpoint's outbox subject
    const queued = await db
      .select({ payload: outbox.payload })
      .from(outbox)
      .where(
        eq(outbox.subjectKey, webhookEndpointSubjectKey(Number(endpoint.id))),
      )
      .all();
    expect(queued.map((row) => row.payload)).toContainEqual({
      deliveryId: Number(replayed.delivery?.id),
    });
  });

  test("another workspace's endpoint and delivery are not found", async () => {
    const { endpoint } = await createEndpoint();
    if (!endpoint) throw new Error("no endpoint");
    const sent = await rpc(
      SendWebhookTestEventResponseSchema,
      "SendWebhookTestEvent",
      { id: endpoint.id },
      key,
    );

    const ep = await rpcError(
      WEBHOOK,
      "GetWebhookEndpoint",
      { id: endpoint.id },
      otherKey,
    );
    expect(ep.code).toBe("not_found");
    const delivery = await rpcError(
      WEBHOOK,
      "GetWebhookDelivery",
      { id: sent.delivery?.id ?? "" },
      otherKey,
    );
    expect(delivery.code).toBe("not_found");
  });

  test("rejects an unknown event type, a non-https URL and a malformed id", async () => {
    const unknownType = await rpcError(
      WEBHOOK,
      "CreateWebhookEndpoint",
      { url: URL_, eventTypes: ["status_report.resolved"] },
      key,
    );
    expect(unknownType.code).toBe("invalid_argument");

    const notTest = await rpcError(
      WEBHOOK,
      "CreateWebhookEndpoint",
      { url: URL_, eventTypes: ["webhook.test"] },
      key,
    );
    expect(notTest.code).toBe("invalid_argument");

    const http = await rpcError(
      WEBHOOK,
      "CreateWebhookEndpoint",
      { url: "http://hooks.example.com", eventTypes: ["incident.created"] },
      key,
    );
    expect(http.code).toBe("invalid_argument");

    const badId = await rpcError(
      WEBHOOK,
      "GetWebhookEndpoint",
      { id: "1e3" },
      key,
    );
    expect(badId.code).toBe("invalid_argument");
  });

  test("is permission_denied while the feature is off for the workspace", async () => {
    processEnv.OPENSTATUS_FEATURES = "";
    try {
      const res = await rpcError(
        WEBHOOK,
        "CreateWebhookEndpoint",
        { url: URL_, eventTypes: ["incident.created"] },
        key,
      );
      expect(res.status).toBe(403);
      expect(res.code).toBe("permission_denied");
      expect(res.message).toContain("Feature not enabled: webhook-events");

      const list = await rpcError(WEBHOOK, "ListWebhookEndpoints", {}, key);
      expect(list.code).toBe("permission_denied");
    } finally {
      processEnv.OPENSTATUS_FEATURES = "webhook-events";
    }
  });
});

describe("WebhookService scopes", () => {
  test("notifications:read lists endpoints but cannot create or reveal one", async () => {
    const { endpoint } = await createEndpoint();
    if (!endpoint) throw new Error("no endpoint");
    const readKey = await tokenWith(["notifications:read"]);

    const listed = await rpc(
      ListWebhookEndpointsResponseSchema,
      "ListWebhookEndpoints",
      {},
      readKey,
    );
    expect(listed.endpoints.some((e) => e.id === endpoint.id)).toBe(true);

    const create = await rpcError(
      WEBHOOK,
      "CreateWebhookEndpoint",
      { url: URL_, eventTypes: ["incident.created"] },
      readKey,
    );
    expect(create.code).toBe("permission_denied");
    expect(create.message).toContain("notifications:write");

    // the transport and the verb both require notifications:write
    const reveal = await rpcError(
      WEBHOOK,
      "GetWebhookEndpoint",
      { id: endpoint.id },
      readKey,
    );
    expect(reveal.code).toBe("permission_denied");
    expect(reveal.message).toContain("notifications:write");
  });

  test("the secret is not served over a Connect GET", async () => {
    const { endpoint } = await createEndpoint();
    if (!endpoint) throw new Error("no endpoint");
    const get = (method: string, message: JsonObject) =>
      app.request(
        `/rpc/${WEBHOOK}/${method}?${new URLSearchParams({
          connect: "v1",
          encoding: "json",
          message: JSON.stringify(message),
        })}`,
        { method: "GET", headers: key },
      );

    const listed = await get("ListWebhookEndpoints", {});
    expect(listed.status).toBe(200);

    const reveal = await get("GetWebhookEndpoint", { id: endpoint.id });
    expect(reveal.status).not.toBe(200);
    expect(await reveal.text()).not.toContain(endpoint.secret);
  });

  test("a key of another group cannot list endpoints", async () => {
    const incidentsKey = await tokenWith(["incidents:write"]);
    const res = await rpcError(
      WEBHOOK,
      "ListWebhookEndpoints",
      {},
      incidentsKey,
    );
    expect(res.code).toBe("permission_denied");
    expect(res.message).toContain("notifications:read");
  });
});

describe("EventService", () => {
  test("lists events newest first by type, pages them and gets one", async () => {
    const { endpoint } = await createEndpoint();
    if (!endpoint) throw new Error("no endpoint");
    const sent = [];
    for (let i = 0; i < 2; i++) {
      sent.push(
        await rpc(
          SendWebhookTestEventResponseSchema,
          "SendWebhookTestEvent",
          { id: endpoint.id },
          key,
        ),
      );
    }
    const [older, newer] = sent.map((s) => s.event?.id ?? "");

    const page1 = await call(
      ListEventsResponseSchema,
      EVENT,
      "ListEvents",
      { type: "webhook.test", limit: 1 },
      key,
    );
    expect(page1.events.map((e) => e.id)).toEqual([newer]);
    expect(page1.events[0]?.type).toBe("webhook.test");
    expect(page1.nextCursor).toBe(newer);

    const page2 = await call(
      ListEventsResponseSchema,
      EVENT,
      "ListEvents",
      { type: "webhook.test", limit: 1, cursor: page1.nextCursor ?? "" },
      key,
    );
    expect(page2.events.map((e) => e.id)).toEqual([older]);

    const none = await call(
      ListEventsResponseSchema,
      EVENT,
      "ListEvents",
      { type: "maintenance.deleted" },
      key,
    );
    expect(none.events).toEqual([]);
    expect(none.nextCursor).toBeUndefined();

    const got = await call(
      GetEventResponseSchema,
      EVENT,
      "GetEvent",
      { id: newer },
      key,
    );
    expect(got.event).toMatchObject({
      id: newer,
      type: "webhook.test",
      data: {},
    });
    expect(Number.isNaN(Date.parse(got.event?.timestamp ?? ""))).toBe(false);
  });

  test("rejects an unknown type and hides other workspaces' events", async () => {
    const unknown = await rpcError(
      EVENT,
      "ListEvents",
      { type: "status_report.resolved" },
      key,
    );
    expect(unknown.code).toBe("invalid_argument");

    const [row] = await db
      .insert(event)
      .values({
        workspaceId,
        type: "incident.created",
        data: { incident: "1" },
      })
      .returning();
    const hidden = await rpcError(
      EVENT,
      "GetEvent",
      { id: String(row?.id) },
      otherKey,
    );
    expect(hidden.code).toBe("not_found");
  });

  test("incidents:read reads events; notifications:read cannot", async () => {
    const incidentsRead = await tokenWith(["incidents:read"]);
    const ok = await post(EVENT, "ListEvents", {}, incidentsRead);
    expect(ok.status).toBe(200);

    const notificationsRead = await tokenWith(["notifications:read"]);
    const denied = await rpcError(EVENT, "ListEvents", {}, notificationsRead);
    expect(denied.code).toBe("permission_denied");
    expect(denied.message).toContain("incidents:read");
  });
});
