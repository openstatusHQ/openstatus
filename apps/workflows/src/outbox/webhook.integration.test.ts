import { type Server, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { db, eq, inArray, sql } from "@openstatus/db";
import {
  event,
  outbox,
  outboxDeadLetter,
  selectWorkspaceSchema,
  webhookDelivery,
  webhookEndpoint,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { type Store, createOutbox, createStore } from "@openstatus/outbox";
import type { ServiceContext } from "@openstatus/services";
import {
  type CreateWebhookEndpointInput,
  createWebhookEndpoint,
  emitEvent,
  fanoutEvent,
} from "@openstatus/services/webhook";
import { verify } from "@openstatus/webhook";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import { attachWebhookHandlers } from "./handlers";
import {
  type WebhookHandlerDeps,
  defaultWebhookHandlerDeps,
  emailClient,
  postWebhookEvent,
} from "./handlers/webhook";
import { LANES, type Lane } from "./index";

// From the recorded event to the customer's endpoint on a real database: the
// event and its fan-out row are written as a mutation writes them, a real
// outbox over the real store claims them, the real fan-out and delivery
// functions write the rows, and a local server is the endpoint. Only the
// SSRF guard is swapped out, because the server listens on loopback, and
// Resend is a spy.

// Resolved once for the file: the services read the flag from the env.
const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;
processEnv.OPENSTATUS_FEATURES = "webhook-events";

/** A rescheduled row is put this far out, so it is not due again in this file. */
const AHEAD_MS = 10 * 60_000;
const TIMEOUT_MS = 300;

const workspaceIds = new Set<number>();

/**
 * The real store, limited to this suite's workspaces: other suites may have
 * committed `webhook.*` rows in the same database. Theirs are handed back,
 * and the expiry sweep never sees them.
 */
function suiteStore(): Store {
  const real = createStore(db);
  return {
    ...real,
    async claim(args) {
      const rows = await real.claim(args);
      const foreign = rows.filter(
        (r) => r.workspaceId === null || !workspaceIds.has(r.workspaceId),
      );
      if (foreign.length > 0) {
        await real.release(
          foreign.map((r) => r.id),
          args.workerId,
        );
      }
      return rows.filter(
        (r) => r.workspaceId !== null && workspaceIds.has(r.workspaceId),
      );
    },
    async listExpired(args) {
      const rows = await real.listExpired(args);
      return rows.filter(
        (r) => r.workspaceId !== null && workspaceIds.has(r.workspaceId),
      );
    },
    reschedule(entries, workerId) {
      return real.reschedule(
        entries.map((e) => ({
          ...e,
          delaySeconds: e.delaySeconds + AHEAD_MS / 1000,
        })),
        workerId,
      );
    },
  };
}

function setup() {
  const deps: WebhookHandlerDeps = {
    ...defaultWebhookHandlerDeps,
    post: (args) => postWebhookEvent({ ...args, timeoutMs: TIMEOUT_MS, fetch }),
  };
  const instance = createOutbox<Lane>({
    store: suiteStore(),
    lanes: LANES,
    now: () => Date.now() + AHEAD_MS,
    random: () => 0,
  });
  attachWebhookHandlers(instance, deps);
  return instance;
}

async function drainUntilIdle(instance: ReturnType<typeof setup>) {
  for (let pass = 0; pass < 20; pass++) {
    const summary = await instance.drain();
    if (summary.claimed === 0) return;
  }
  throw new Error("outbox did not go idle");
}

// --- the customer's endpoint ---

type Received = {
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
};

let server: Server;
let base: string;
const received: Received[] = [];
const responders = new Map<string, (res: ServerResponse) => void>();

function respondWith(status: number, body = "") {
  return (res: ServerResponse) => res.writeHead(status).end(body);
}

// --- fixtures ---

async function newWorkspace(): Promise<ServiceContext> {
  const { workspace, user } = await createTestWorkspace();
  workspaceIds.add(workspace.id);
  return {
    workspace: selectWorkspaceSchema.parse(workspace),
    actor: { type: "user", userId: user.id },
  };
}

/** Created through the service, then pointed at the local server's `/name`. */
async function endpoint(
  ctx: ServiceContext,
  name: string,
  eventTypes: CreateWebhookEndpointInput["eventTypes"],
  respond: (res: ServerResponse) => void = respondWith(200, "ok"),
) {
  const created = await createWebhookEndpoint({
    ctx,
    input: { url: `https://hooks.example.com/${name}`, eventTypes },
  });
  await db
    .update(webhookEndpoint)
    .set({ url: `${base}/${name}` })
    .where(eq(webhookEndpoint.id, created.id));
  responders.set(`/${name}`, respond);
  return created;
}

async function recordEvent(ctx: ServiceContext) {
  const id = await db.transaction((tx) =>
    emitEvent(tx, ctx, {
      type: "status_report.created",
      data: { status_report: "45" },
    }),
  );
  if (id === null) throw new Error("event not recorded");
  return id;
}

function deliveriesOf(eventId: number) {
  return db
    .select()
    .from(webhookDelivery)
    .where(eq(webhookDelivery.eventId, eventId))
    .orderBy(webhookDelivery.id)
    .all();
}

function outboxRowOf(deliveryId: number) {
  return db
    .select()
    .from(outbox)
    .where(eq(outbox.dedupKey, `webhook_delivery:${deliveryId}`))
    .get();
}

function endpointRow(id: number) {
  return db
    .select()
    .from(webhookEndpoint)
    .where(eq(webhookEndpoint.id, id))
    .get();
}

const sendEmail = vi
  .spyOn(emailClient, "sendWebhookEndpointDisabled")
  .mockResolvedValue(undefined);

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      body += chunk;
    });
    req.on("end", () => {
      const path = req.url ?? "/";
      received.push({ path, headers: req.headers, body });
      const respond = responders.get(path);
      if (typeof respond === "function") respond(res);
      else respondWith(404)(res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  received.length = 0;
  sendEmail.mockClear();
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const ids = [...workspaceIds];
  if (ids.length > 0) {
    await db.delete(outbox).where(inArray(outbox.workspaceId, ids));
    await db
      .delete(outboxDeadLetter)
      .where(inArray(outboxDeadLetter.workspaceId, ids));
    // deliveries cascade from both
    await db.delete(event).where(inArray(event.workspaceId, ids));
    await db
      .delete(webhookEndpoint)
      .where(inArray(webhookEndpoint.workspaceId, ids));
  }
  sendEmail.mockRestore();
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

describe("webhook events through the outbox", () => {
  test("an event reaches only the active endpoints subscribed to it, signed", async () => {
    const ctx = await newWorkspace();
    const subscribed = await endpoint(ctx, "subscribed", [
      "status_report.created",
      "status_report.updated",
    ]);
    const other = await endpoint(ctx, "other", ["maintenance.created"]);
    const disabled = await endpoint(ctx, "disabled", ["status_report.created"]);
    await db
      .update(webhookEndpoint)
      .set({ status: "disabled", disabledReason: "manual" })
      .where(eq(webhookEndpoint.id, disabled.id));

    const eventId = await recordEvent(ctx);
    const instance = setup();
    await drainUntilIdle(instance);

    const deliveries = await deliveriesOf(eventId);
    expect(deliveries.map((d) => d.endpointId)).toEqual([subscribed.id]);
    const [delivery] = deliveries;
    expect(delivery).toMatchObject({
      trigger: "event",
      status: "success",
      attempts: 1,
      responseStatus: 200,
      responseBody: "ok",
      lastError: null,
    });

    expect(received.map((r) => r.path)).toEqual(["/subscribed"]);
    const [request] = received;
    if (!request || !delivery) throw new Error("nothing delivered");
    expect(request.headers["webhook-id"]).toBe(String(delivery.id));
    expect(request.headers["webhook-timestamp"]).toMatch(/^\d+$/);
    expect(request.headers["webhook-signature"]).toMatch(/^v1,/);
    expect(request.headers["user-agent"]).toBe("OpenStatus-Webhooks/1.0");
    expect(JSON.parse(request.body)).toEqual({
      id: String(eventId),
      type: "status_report.created",
      timestamp: expect.any(String),
      data: { status_report: "45" },
    });
    expect(
      await verify({
        body: request.body,
        headers: request.headers,
        secret: subscribed.secret,
      }),
    ).toBe(true);
    // signed with this endpoint's secret, not any other
    expect(
      await verify({
        body: request.body,
        headers: request.headers,
        secret: other.secret,
      }),
    ).toBe(false);

    expect(await outboxRowOf(delivery.id)).toMatchObject({
      deliveryStatus: "settled",
      outcome: "delivered",
    });
  });

  test("a 500 is recorded and the delivery retries", async () => {
    const ctx = await newWorkspace();
    await endpoint(
      ctx,
      "failing",
      ["status_report.created"],
      respondWith(500, "upstream down"),
    );
    const eventId = await recordEvent(ctx);
    await drainUntilIdle(setup());

    const [delivery] = await deliveriesOf(eventId);
    if (!delivery) throw new Error("no delivery");
    expect(delivery).toMatchObject({
      status: "pending",
      attempts: 1,
      responseStatus: 500,
      responseBody: "upstream down",
      lastError: "HTTP 500",
      completedAt: null,
    });
    expect(await outboxRowOf(delivery.id)).toMatchObject({
      deliveryStatus: "pending",
      attempts: 1,
      lastError: "HTTP 500",
    });
  });

  test("a timeout is recorded and the delivery retries", async () => {
    const ctx = await newWorkspace();
    // never answers; the server closes the socket when the client aborts
    await endpoint(ctx, "slow", ["status_report.created"], () => {});
    const eventId = await recordEvent(ctx);
    await drainUntilIdle(setup());

    const [delivery] = await deliveriesOf(eventId);
    if (!delivery) throw new Error("no delivery");
    expect(delivery).toMatchObject({
      status: "pending",
      attempts: 1,
      responseStatus: null,
      lastError: `Timed out after ${TIMEOUT_MS}ms`,
    });
    expect(await outboxRowOf(delivery.id)).toMatchObject({
      deliveryStatus: "pending",
      lastError: `Timed out after ${TIMEOUT_MS}ms`,
    });
  });

  test("a 410 fails the delivery, disables the endpoint and tells the members", async () => {
    const ctx = await newWorkspace();
    const gone = await endpoint(
      ctx,
      "gone",
      ["status_report.created"],
      respondWith(410),
    );
    const eventId = await recordEvent(ctx);
    await drainUntilIdle(setup());

    const [delivery] = await deliveriesOf(eventId);
    if (!delivery) throw new Error("no delivery");
    expect(delivery).toMatchObject({
      status: "failed",
      attempts: 1,
      responseStatus: 410,
    });
    expect(await endpointRow(gone.id)).toMatchObject({
      status: "disabled",
      disabledReason: "gone",
    });
    // disabling the endpoint canceled its rows, this one included
    expect(await outboxRowOf(delivery.id)).toMatchObject({
      deliveryStatus: "settled",
      outcome: "canceled",
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0]?.[0]).toMatchObject({
      endpointHost: new URL(base).host,
      reason: "gone",
      to: [expect.stringContaining("@")],
    });
  });

  test("an endpoint disabled before the attempt skips it and fails the delivery", async () => {
    const ctx = await newWorkspace();
    const target = await endpoint(ctx, "later-off", ["status_report.created"]);
    const eventId = await recordEvent(ctx);

    const instance = setup();
    // the fan-out alone: no delivery has been attempted yet
    await fanoutEvent({ eventId });
    // disabled behind the services' back, so the pending delivery stays
    await db
      .update(webhookEndpoint)
      .set({ status: "disabled", disabledReason: "manual" })
      .where(eq(webhookEndpoint.id, target.id));
    await drainUntilIdle(instance);

    const [delivery] = await deliveriesOf(eventId);
    if (!delivery) throw new Error("no delivery");
    expect(delivery).toMatchObject({
      status: "failed",
      attempts: 0,
      lastError: "Endpoint disabled",
    });
    expect(await outboxRowOf(delivery.id)).toMatchObject({
      deliveryStatus: "settled",
      outcome: "skipped",
    });
    expect(received).toHaveLength(0);
  });

  test("past the deadline the delivery fails and the failing endpoint is disabled", async () => {
    const ctx = await newWorkspace();
    const failing = await endpoint(
      ctx,
      "dead",
      ["status_report.created"],
      respondWith(503),
    );
    const eventId = await recordEvent(ctx);
    const instance = setup();

    const fanned = await fanoutEvent({ eventId });
    if (fanned.status !== "done" || !fanned.deliveries[0]) {
      throw new Error("no delivery written");
    }
    const deliveryId = fanned.deliveries[0].id;
    // still claimable, but any backoff lands past it: this attempt is the last
    await db
      .update(outbox)
      .set({ deadlineAt: sql`unixepoch() + 120` })
      .where(eq(outbox.dedupKey, `webhook_delivery:${deliveryId}`));
    await drainUntilIdle(instance);

    const [delivery] = await deliveriesOf(eventId);
    expect(delivery).toMatchObject({
      id: deliveryId,
      status: "failed",
      attempts: 1,
      responseStatus: 503,
      lastError: "HTTP 503",
    });
    expect(await endpointRow(failing.id)).toMatchObject({
      status: "disabled",
      disabledReason: "failing",
    });
    const dead = await db
      .select()
      .from(outboxDeadLetter)
      .where(eq(outboxDeadLetter.dedupKey, `webhook_delivery:${deliveryId}`))
      .all();
    expect(dead).toHaveLength(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0]?.[0]).toMatchObject({ reason: "failing" });
  });

  test("a delivery that expires before it is sent fails as such and blames no endpoint", async () => {
    const ctx = await newWorkspace();
    const target = await endpoint(ctx, "never-sent", ["status_report.created"]);
    const eventId = await recordEvent(ctx);
    const instance = setup();

    const fanned = await fanoutEvent({ eventId });
    if (fanned.status !== "done" || !fanned.deliveries[0]) {
      throw new Error("no delivery written");
    }
    const deliveryId = fanned.deliveries[0].id;
    // the lane never got to it: past the deadline with no claim
    await db
      .update(outbox)
      .set({ deadlineAt: sql`unixepoch() - 60` })
      .where(eq(outbox.dedupKey, `webhook_delivery:${deliveryId}`));
    expect(await instance.sweepExpired()).toEqual({ deadLettered: 1 });

    const [delivery] = await deliveriesOf(eventId);
    expect(delivery).toMatchObject({
      id: deliveryId,
      status: "failed",
      attempts: 0,
      lastError: "Expired before it could be sent",
    });
    expect(await endpointRow(target.id)).toMatchObject({
      status: "active",
      disabledReason: null,
    });
    expect(received).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
