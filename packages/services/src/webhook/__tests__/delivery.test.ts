import { and, eq, gte, inArray } from "@openstatus/db";
import {
  event,
  outbox,
  webhookDelivery,
  webhookEndpoint,
} from "@openstatus/db/src/schema";
import { buildPayload } from "@openstatus/webhook";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  expectAuditRow,
  makeApiKeyCtx,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import { ForbiddenError, PreconditionFailedError } from "../../errors";
import {
  type CreateWebhookEndpointInput,
  createWebhookEndpoint,
  failStaleDeliveries,
  fanoutEvent,
  getEvent,
  getWebhookDelivery,
  listEvents,
  listWebhookDeliveries,
  loadDeliveryForAttempt,
  markDeliveryFailed,
  pruneEvents,
  recordDeliveryAttempt,
  replayWebhookDelivery,
  sendWebhookTestEvent,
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

beforeAll(async () => {
  processEnv.OPENSTATUS_FEATURES = "webhook-events";
  const { workspace, userId } = await createWorkspaceFixture("team");
  ctx = makeUserCtx(workspace, { userId });
});

afterAll(() => {
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
});

const withDb = (tx: DB, base = ctx): ServiceContext => ({ ...base, db: tx });

function createEndpoint(
  tx: DB,
  eventTypes: CreateWebhookEndpointInput["eventTypes"],
) {
  return createWebhookEndpoint({
    ctx: withDb(tx),
    input: { url: "https://hooks.example.com/in", eventTypes },
  });
}

async function recordEvent(
  tx: DB,
  type = "status_report.created",
  createdAt?: Date,
) {
  return tx
    .insert(event)
    .values({
      workspaceId: ctx.workspace.id,
      type,
      data: type === "webhook.test" ? {} : { status_report: "45" },
      ...(createdAt && { createdAt }),
    })
    .returning()
    .get();
}

const deliveryRow = (tx: DB, id: number) =>
  tx.select().from(webhookDelivery).where(eq(webhookDelivery.id, id)).get();

/** One event fanned out to one subscribed endpoint: its delivery. */
async function deliveredOnce(tx: DB) {
  const endpoint = await createEndpoint(tx, ["status_report.created"]);
  const ev = await recordEvent(tx);
  const result = await fanoutEvent({ eventId: ev.id, db: tx });
  if (result.status !== "done") throw new Error("fan-out found no event");
  const [first] = result.deliveries;
  if (!first) throw new Error("fan-out wrote no delivery");
  return { endpoint, event: ev, deliveryId: first.id };
}

describe("fanoutEvent", () => {
  test("writes a delivery and an outbox row per active subscribed endpoint, once", async () => {
    await withTestTransaction(async (tx) => {
      const subscribed = await createEndpoint(tx, [
        "status_report.created",
        "incident.created",
      ]);
      await createEndpoint(tx, ["incident.created"]);
      const disabled = await createEndpoint(tx, ["status_report.created"]);
      await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: disabled.id, status: "disabled" },
      });
      const ev = await recordEvent(tx);

      const result = await fanoutEvent({ eventId: ev.id, db: tx });
      expect(result.status).toBe("done");
      const deliveries = result.status === "done" ? result.deliveries : [];
      expect(deliveries.map((d) => d.endpointId)).toEqual([subscribed.id]);

      const [delivery] = deliveries;
      const row = await deliveryRow(tx, delivery?.id ?? 0);
      expect(row).toMatchObject({
        eventId: ev.id,
        endpointId: subscribed.id,
        trigger: "event",
        status: "pending",
        attempts: 0,
      });
      const queued = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.dedupKey, webhookDeliveryDedupKey(delivery?.id ?? 0)))
        .all();
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({
        kind: webhookDeliveryKind.kind,
        subjectKey: webhookEndpointSubjectKey(subscribed.id),
        orderingKey: null,
        payload: { deliveryId: delivery?.id },
      });

      expect(await fanoutEvent({ eventId: ev.id, db: tx })).toEqual({
        status: "done",
        deliveries: [],
      });
      expect(await fanoutEvent({ eventId: 987654321, db: tx })).toEqual({
        status: "gone",
        reason: "event_not_found",
      });
    });
  });
});

describe("delivery attempts", () => {
  test("loads the exact body and records a success", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, event: ev, deliveryId } = await deliveredOnce(tx);
      const attempt = await loadDeliveryForAttempt({ deliveryId, db: tx });
      expect(attempt).toMatchObject({
        status: "ready",
        endpoint: { id: endpoint.id, url: endpoint.url },
        body: buildPayload(ev),
        secrets: [endpoint.secret],
      });

      const recorded = await recordDeliveryAttempt({
        deliveryId,
        result: { status: 204 },
        responseBody: "",
        db: tx,
      });
      expect(recorded).toEqual({
        classification: "success",
        disabledEndpoint: null,
      });
      expect(await deliveryRow(tx, deliveryId)).toMatchObject({
        status: "success",
        attempts: 1,
        responseStatus: 204,
        lastError: null,
      });
    });
  });

  test("a retry stays pending with the truncated response", async () => {
    await withTestTransaction(async (tx) => {
      const { deliveryId } = await deliveredOnce(tx);
      const recorded = await recordDeliveryAttempt({
        deliveryId,
        result: { status: 503 },
        responseBody: "x".repeat(5000),
        db: tx,
      });
      expect(recorded.classification).toBe("retry");
      const row = await deliveryRow(tx, deliveryId);
      expect(row).toMatchObject({
        status: "pending",
        attempts: 1,
        responseStatus: 503,
        lastError: "HTTP 503",
      });
      expect(row?.responseBody).toHaveLength(1024);

      await recordDeliveryAttempt({
        deliveryId,
        result: { error: new Error("connect ECONNREFUSED") },
        db: tx,
      });
      expect(await deliveryRow(tx, deliveryId)).toMatchObject({
        attempts: 2,
        responseStatus: null,
        lastError: "connect ECONNREFUSED",
      });
    });
  });

  test("410 fails the delivery and disables the endpoint as gone", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, deliveryId } = await deliveredOnce(tx);
      const recorded = await recordDeliveryAttempt({
        deliveryId,
        result: { status: 410 },
        db: tx,
      });
      expect(recorded).toEqual({
        classification: "gone",
        disabledEndpoint: {
          id: endpoint.id,
          workspaceId: ctx.workspace.id,
          host: "hooks.example.com",
          description: null,
          reason: "gone",
          disabledAt: expect.any(Date),
        },
      });
      expect((await deliveryRow(tx, deliveryId))?.status).toBe("failed");
      const row = await tx
        .select()
        .from(webhookEndpoint)
        .where(eq(webhookEndpoint.id, endpoint.id))
        .get();
      expect(row).toMatchObject({ status: "disabled", disabledReason: "gone" });
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "webhook_endpoint.update",
        entityType: "webhook_endpoint",
        entityId: endpoint.id,
        actorType: "system",
        db: tx,
      });
    });
  });

  test("a failed attempt on a settled delivery changes nothing", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, deliveryId } = await deliveredOnce(tx);
      // disabling abandons the pending delivery while its send is in flight
      await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id, status: "disabled" },
      });
      const abandoned = await deliveryRow(tx, deliveryId);
      expect(abandoned).toMatchObject({
        status: "failed",
        attempts: 0,
        lastError: "Endpoint disabled (manual)",
      });

      for (const result of [
        { status: 500 },
        { status: 410 },
        { error: new Error("connect ECONNREFUSED") },
      ]) {
        expect(
          await recordDeliveryAttempt({ deliveryId, result, db: tx }),
        ).toMatchObject({ disabledEndpoint: null });
      }
      expect(await deliveryRow(tx, deliveryId)).toEqual(abandoned);
    });
  });

  test("a late 2xx settles a failed delivery as a success, once", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, deliveryId } = await deliveredOnce(tx);
      await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id, status: "disabled" },
      });

      // the receiver got it: the log says so, and a replay is not invited
      await recordDeliveryAttempt({
        deliveryId,
        result: { status: 200 },
        responseBody: "ok",
        db: tx,
      });
      const delivered = await deliveryRow(tx, deliveryId);
      expect(delivered).toMatchObject({
        status: "success",
        attempts: 1,
        responseStatus: 200,
        responseBody: "ok",
        lastError: null,
      });

      await recordDeliveryAttempt({
        deliveryId,
        result: { status: 200 },
        db: tx,
      });
      expect(await deliveryRow(tx, deliveryId)).toEqual(delivered);
    });
  });

  test("a dead letter after a failed attempt fails the delivery and disables an endpoint with no success since", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, deliveryId } = await deliveredOnce(tx);
      await recordDeliveryAttempt({
        deliveryId,
        result: { status: 503 },
        db: tx,
      });
      expect(
        await markDeliveryFailed({ deliveryId, reason: "expired", db: tx }),
      ).toEqual({
        failed: true,
        disabledEndpoint: {
          id: endpoint.id,
          workspaceId: ctx.workspace.id,
          host: "hooks.example.com",
          description: null,
          reason: "failing",
          disabledAt: expect.any(Date),
        },
      });
      expect(await deliveryRow(tx, deliveryId)).toMatchObject({
        status: "failed",
        attempts: 1,
        lastError: "HTTP 503",
      });
      const row = await tx
        .select()
        .from(webhookEndpoint)
        .where(eq(webhookEndpoint.id, endpoint.id))
        .get();
      expect(row).toMatchObject({
        status: "disabled",
        disabledReason: "failing",
      });
      // settled already: a second call changes nothing
      expect(
        await markDeliveryFailed({ deliveryId, reason: "expired", db: tx }),
      ).toEqual({ failed: false, disabledEndpoint: null });
    });
  });

  test("a dead letter never sent fails the delivery as expired and keeps the endpoint", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, deliveryId } = await deliveredOnce(tx);
      expect(
        await markDeliveryFailed({ deliveryId, reason: "expired", db: tx }),
      ).toEqual({ failed: true, disabledEndpoint: null });
      expect(await deliveryRow(tx, deliveryId)).toMatchObject({
        status: "failed",
        attempts: 0,
        lastError: "Expired before it could be sent",
        completedAt: expect.any(Date),
      });
      const row = await tx
        .select()
        .from(webhookEndpoint)
        .where(eq(webhookEndpoint.id, endpoint.id))
        .get();
      expect(row).toMatchObject({ status: "active", disabledReason: null });
    });
  });

  test("a dead letter keeps the endpoint when a later delivery succeeded", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, deliveryId } = await deliveredOnce(tx);
      await recordDeliveryAttempt({
        deliveryId,
        result: { status: 503 },
        db: tx,
      });
      const later = await recordEvent(tx);
      const result = await fanoutEvent({ eventId: later.id, db: tx });
      const laterId = result.status === "done" ? result.deliveries[0]?.id : 0;
      await recordDeliveryAttempt({
        deliveryId: laterId ?? 0,
        result: { status: 200 },
        db: tx,
      });
      expect(
        await markDeliveryFailed({ deliveryId, reason: "expired", db: tx }),
      ).toEqual({ failed: true, disabledEndpoint: null });
      const row = await tx
        .select()
        .from(webhookEndpoint)
        .where(eq(webhookEndpoint.id, endpoint.id))
        .get();
      expect(row?.status).toBe("active");
    });
  });

  test("a skipped delivery of a disabled endpoint fails as such", async () => {
    await withTestTransaction(async (tx) => {
      const { deliveryId } = await deliveredOnce(tx);
      expect(
        await markDeliveryFailed({
          deliveryId,
          reason: "endpoint_disabled",
          db: tx,
        }),
      ).toEqual({ failed: true, disabledEndpoint: null });
      expect(await deliveryRow(tx, deliveryId)).toMatchObject({
        status: "failed",
        lastError: "Endpoint disabled",
      });
    });
  });
});

describe("failStaleDeliveries", () => {
  const hour = 60 * 60 * 1000;

  test("fails pending deliveries the outbox no longer holds, past the deadline and grace", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, deliveryId: unsent } = await deliveredOnce(tx);
      const { deliveryId: attempted } = await deliveredOnce(tx);
      const { deliveryId: retrying } = await deliveredOnce(tx);
      await recordDeliveryAttempt({
        deliveryId: attempted,
        result: { status: 503 },
        db: tx,
      });
      // dead-lettered, and the hook that fails the delivery never ran
      await tx
        .delete(outbox)
        .where(
          inArray(outbox.dedupKey, [
            webhookDeliveryDedupKey(unsent),
            webhookDeliveryDedupKey(attempted),
          ]),
        );
      const created = (await deliveryRow(tx, unsent))?.createdAt ?? new Date();
      const ours = [unsent, attempted, retrying];
      const pending = () =>
        tx
          .select({ id: webhookDelivery.id, status: webhookDelivery.status })
          .from(webhookDelivery)
          .where(inArray(webhookDelivery.id, ours))
          .orderBy(webhookDelivery.id)
          .all();

      // inside the deadline and grace: nothing
      await failStaleDeliveries({
        db: tx,
        now: new Date(created.getTime() + 24 * hour + hour / 2),
      });
      expect((await pending()).map((d) => d.status)).toEqual([
        "pending",
        "pending",
        "pending",
      ]);

      await failStaleDeliveries({
        db: tx,
        now: new Date(created.getTime() + 26 * hour),
        batchSize: 1,
      });
      expect(await deliveryRow(tx, unsent)).toMatchObject({
        status: "failed",
        lastError: "Expired before it could be sent",
        completedAt: expect.any(Date),
      });
      expect(await deliveryRow(tx, attempted)).toMatchObject({
        status: "failed",
        attempts: 1,
        lastError: "HTTP 503",
      });
      // its outbox row is still pending: the outbox settles it
      expect((await deliveryRow(tx, retrying))?.status).toBe("pending");

      const row = await tx
        .select()
        .from(webhookEndpoint)
        .where(eq(webhookEndpoint.id, endpoint.id))
        .get();
      expect(row?.status).toBe("active");
    });
  });

  test("a replay is judged by its own age, not its event's", async () => {
    await withTestTransaction(async (tx) => {
      const { deliveryId } = await deliveredOnce(tx);
      await recordDeliveryAttempt({
        deliveryId,
        result: { status: 200 },
        db: tx,
      });
      const replay = await replayWebhookDelivery({
        ctx: withDb(tx),
        input: { id: deliveryId },
      });
      await tx
        .delete(outbox)
        .where(eq(outbox.dedupKey, webhookDeliveryDedupKey(replay.id)));
      // the original is long settled; the replay is an hour old
      await failStaleDeliveries({
        db: tx,
        now: new Date(replay.createdAt.getTime() + hour),
      });
      expect((await deliveryRow(tx, replay.id))?.status).toBe("pending");
    });
  });
});

describe("replay and test", () => {
  test("replay is a new pending delivery of the same event, enqueued", async () => {
    await withTestTransaction(async (tx) => {
      const { endpoint, event: ev, deliveryId } = await deliveredOnce(tx);
      await expect(
        replayWebhookDelivery({ ctx: withDb(tx), input: { id: deliveryId } }),
      ).rejects.toBeInstanceOf(PreconditionFailedError);

      await recordDeliveryAttempt({
        deliveryId,
        result: { status: 200 },
        db: tx,
      });
      const replay = await replayWebhookDelivery({
        ctx: withDb(tx),
        input: { id: deliveryId },
      });
      const original = await deliveryRow(tx, deliveryId);
      expect(replay).toMatchObject({
        eventId: original?.eventId,
        endpointId: endpoint.id,
        trigger: "replay",
        status: "pending",
        eventType: ev.type,
      });
      expect(replay.id).not.toBe(deliveryId);
      const queued = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.dedupKey, webhookDeliveryDedupKey(replay.id)))
        .all();
      expect(queued).toHaveLength(1);
      await expectAuditRow({
        workspaceId: ctx.workspace.id,
        action: "webhook_delivery.create",
        entityType: "webhook_delivery",
        entityId: replay.id,
        db: tx,
      });

      await updateWebhookEndpoint({
        ctx: withDb(tx),
        input: { id: endpoint.id, status: "disabled" },
      });
      await expect(
        replayWebhookDelivery({ ctx: withDb(tx), input: { id: deliveryId } }),
      ).rejects.toBeInstanceOf(PreconditionFailedError);
    });
  });

  test("a test event goes to that endpoint only, whatever it subscribes to", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await createEndpoint(tx, ["incident.created"]);
      await createEndpoint(tx, ["incident.created"]);
      const { event: testEvent, delivery } = await sendWebhookTestEvent({
        ctx: withDb(tx),
        input: { id: endpoint.id },
      });
      expect(testEvent).toMatchObject({ type: "webhook.test", data: {} });
      expect(delivery).toMatchObject({
        eventId: testEvent.id,
        endpointId: endpoint.id,
        trigger: "test",
        status: "pending",
      });
      const deliveries = await tx
        .select()
        .from(webhookDelivery)
        .where(eq(webhookDelivery.eventId, testEvent.id))
        .all();
      expect(deliveries).toHaveLength(1);
      const queued = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.dedupKey, webhookDeliveryDedupKey(delivery.id)))
        .all();
      expect(queued).toHaveLength(1);
      const attempt = await loadDeliveryForAttempt({
        deliveryId: delivery.id,
        db: tx,
      });
      expect(attempt.status === "ready" && JSON.parse(attempt.body)).toEqual({
        id: String(testEvent.id),
        type: "webhook.test",
        timestamp: testEvent.createdAt.toISOString(),
        data: {},
      });
    });
  });
});

describe("reads", () => {
  test("deliveries: cursor pages newest first, with the event type", async () => {
    await withTestTransaction(async (tx) => {
      const endpoint = await createEndpoint(tx, ["status_report.created"]);
      const ids: number[] = [];
      for (let i = 0; i < 5; i++) {
        const ev = await recordEvent(tx);
        const result = await fanoutEvent({ eventId: ev.id, db: tx });
        if (result.status === "done") ids.push(result.deliveries[0]?.id ?? 0);
      }
      const newestFirst = [...ids].reverse();

      const first = await listWebhookDeliveries({
        ctx: withDb(tx),
        input: { endpointId: endpoint.id, limit: 2 },
      });
      expect(first.data.map((d) => d.id)).toEqual(newestFirst.slice(0, 2));
      expect(first.data[0]?.eventType).toBe("status_report.created");
      expect(first.nextCursor).toBe(newestFirst[1]);

      const second = await listWebhookDeliveries({
        ctx: withDb(tx),
        input: {
          endpointId: endpoint.id,
          limit: 2,
          cursor: first.nextCursor ?? undefined,
        },
      });
      expect(second.data.map((d) => d.id)).toEqual(newestFirst.slice(2, 4));

      const last = await listWebhookDeliveries({
        ctx: withDb(tx),
        input: {
          endpointId: endpoint.id,
          limit: 2,
          cursor: second.nextCursor ?? undefined,
        },
      });
      expect(last.data.map((d) => d.id)).toEqual(newestFirst.slice(4));
      expect(last.nextCursor).toBeNull();
    });
  });

  test("getWebhookDelivery returns the event and the exact payload", async () => {
    await withTestTransaction(async (tx) => {
      const { event: ev, deliveryId } = await deliveredOnce(tx);
      const detail = await getWebhookDelivery({
        ctx: withDb(tx),
        input: { id: deliveryId },
      });
      expect(detail.event).toEqual(ev);
      expect(detail.delivery.id).toBe(deliveryId);
      expect(detail.payload).toBe(buildPayload(ev));
    });
  });

  test("events: cursor pages, type filter, incidents:read is enough", async () => {
    await withTestTransaction(async (tx) => {
      const a = await recordEvent(tx);
      const b = await recordEvent(tx, "webhook.test");
      const c = await recordEvent(tx);
      const reader = withDb(
        tx,
        makeApiKeyCtx(ctx.workspace, {
          keyId: "k_events",
          scopes: ["incidents:read"],
        }),
      );

      const page1 = await listEvents({ ctx: reader, input: { limit: 2 } });
      expect(page1.data.map((e) => e.id)).toEqual([c.id, b.id]);
      const page2 = await listEvents({
        ctx: reader,
        input: { limit: 2, cursor: page1.nextCursor ?? undefined },
      });
      expect(page2.data.map((e) => e.id)).toEqual([a.id]);
      expect(page2.nextCursor).toBeNull();

      const filtered = await listEvents({
        ctx: reader,
        input: { type: "status_report.created" },
      });
      expect(filtered.data.map((e) => e.id)).toEqual([c.id, a.id]);

      expect(await getEvent({ ctx: reader, input: { id: b.id } })).toEqual(b);
      await expect(
        listEvents({
          ctx: withDb(
            tx,
            makeApiKeyCtx(ctx.workspace, {
              keyId: "k_monitors",
              scopes: ["monitors:read"],
            }),
          ),
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});

describe("pruneEvents", () => {
  test("deletes events past retention with their deliveries, keeps the rest", async () => {
    await withTestTransaction(async (tx) => {
      const day = 24 * 60 * 60 * 1000;
      await createEndpoint(tx, ["status_report.created"]);
      const old = [];
      for (let i = 0; i < 5; i++) {
        old.push(
          await recordEvent(tx, undefined, new Date(Date.now() - 100 * day)),
        );
      }
      const oldest = old[0];
      if (!oldest) throw new Error("no event recorded");
      const result = await fanoutEvent({ eventId: oldest.id, db: tx });
      const oldDelivery =
        result.status === "done" ? result.deliveries[0] : undefined;
      if (!oldDelivery) throw new Error("fan-out wrote no delivery");
      const recent = await recordEvent(tx);
      // the walk starts at this test's rows, so no other row is read or deleted
      const afterId = oldest.id - 1;

      expect(await pruneEvents({ db: tx, sliceSize: 2, afterId })).toEqual({
        deleted: 5,
      });
      const left = await tx
        .select({ id: event.id })
        .from(event)
        .where(
          and(
            eq(event.workspaceId, ctx.workspace.id),
            gte(event.id, oldest.id),
          ),
        )
        .all();
      expect(left.map((e) => e.id)).toEqual([recent.id]);
      expect(
        await tx
          .select()
          .from(webhookDelivery)
          .where(eq(webhookDelivery.id, oldDelivery.id))
          .all(),
      ).toEqual([]);
      expect(await pruneEvents({ db: tx, afterId })).toEqual({ deleted: 0 });
    });
  });

  test("rejects a retention window under one day", async () => {
    for (const retentionDays of [0, -1, 0.5, Number.NaN, Infinity]) {
      await expect(pruneEvents({ retentionDays })).rejects.toThrow(
        /retentionDays/,
      );
    }
  });
});
