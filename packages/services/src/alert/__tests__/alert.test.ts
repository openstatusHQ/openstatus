import { createHmac } from "node:crypto";

import { getPreset } from "@openstatus/alert-adapter";
import { and, eq } from "@openstatus/db";
import {
  type AlertSource,
  alert,
  alertEvent,
  alertSource,
  outbox,
} from "@openstatus/db/src/schema";
import { beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  readAuditLog,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import { PreconditionFailedError } from "../../errors";
import { listAlerts } from "../alerts";
import { createAlertSource } from "../create";
import { getAlertEvent, listAlertEvents } from "../events";
import { storedHeaders } from "../internal";
import { alertEventDedupKey } from "../kinds";
import { applyNativeAlert, resolveFiringAlert } from "../lifecycle";
import { previewAlertSourceMapping } from "../preview";
import { processAlertEvent } from "../process";
import { receiveAlertEvent } from "../receive";
import { replayAlertEvent } from "../replay";
import { sweepAlerts } from "../sweep";
import { updateAlertSource } from "../update";

let ctx: ServiceContext;
let userId: number;

beforeAll(async () => {
  const team = await createWorkspaceFixture("team");
  userId = team.userId;
  ctx = makeUserCtx(team.workspace, { userId });
});

const JSON_HEADERS = { "Content-Type": "application/json" };

function nativeBody(fields: Record<string, unknown>): string {
  return JSON.stringify({
    action: "trigger",
    dedupKey: "db-down",
    title: "Database down",
    severity: "critical",
    ...fields,
  });
}

function newSource(tx: DB, kind: string): Promise<AlertSource> {
  return createAlertSource({
    ctx: { ...ctx, db: tx },
    input: { name: kind, kind },
  });
}

/** A webhook source whose mapping reads a body in the native alert shape. */
async function passthroughSource(tx: DB): Promise<AlertSource> {
  const source = await newSource(tx, "webhook");
  return updateAlertSource({
    ctx: { ...ctx, db: tx },
    input: {
      id: source.id,
      mapping: {
        fields: {
          action: { path: "body.action" },
          dedupKey: { path: "body.dedupKey" },
          title: { path: "body.title" },
          severity: { path: "body.severity" },
          description: { path: "body.description" },
          sourceUrl: { path: "body.sourceUrl" },
          labels: { path: "body.labels" },
        },
      },
    },
  });
}

/** Receives and processes one request; returns the event id. */
async function send(tx: DB, source: AlertSource, body: string) {
  const received = await receiveAlertEvent({
    kind: source.kind,
    token: source.token,
    headers: JSON_HEADERS,
    rawBody: body,
    db: tx,
  });
  if (received.kind !== "accepted") throw new Error(received.kind);
  const processed = await processAlertEvent({
    eventId: received.eventId,
    db: tx,
  });
  return { eventId: received.eventId, processed };
}

function sourceAlerts(tx: DB, sourceId: number) {
  return tx
    .select()
    .from(alert)
    .where(eq(alert.sourceId, sourceId))
    .orderBy(alert.id)
    .all();
}

function sourceEvents(tx: DB, sourceId: number) {
  return tx
    .select()
    .from(alertEvent)
    .where(eq(alertEvent.sourceId, sourceId))
    .orderBy(alertEvent.id)
    .all();
}

describe("receiveAlertEvent", () => {
  test("answers not-found for an unknown token, a wrong kind and a disabled source", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);
      const request = {
        headers: JSON_HEADERS,
        rawBody: nativeBody({}),
        db: tx,
      };
      expect(
        await receiveAlertEvent({ kind: "webhook", token: "nope", ...request }),
      ).toEqual({ kind: "not-found" });
      expect(
        await receiveAlertEvent({
          kind: "grafana",
          token: source.token,
          ...request,
        }),
      ).toEqual({ kind: "not-found" });

      await updateAlertSource({
        ctx: { ...ctx, db: tx },
        input: { id: source.id, status: "disabled" },
      });
      expect(
        await receiveAlertEvent({
          kind: "webhook",
          token: source.token,
          ...request,
        }),
      ).toEqual({ kind: "not-found" });
      expect(await sourceEvents(tx, source.id)).toHaveLength(0);
    });
  });

  test("accepts: one event, its outbox row, allow-listed headers", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);
      const body = nativeBody({});
      const received = await receiveAlertEvent({
        kind: "webhook",
        token: source.token,
        headers: { ...JSON_HEADERS, "User-Agent": "curl/8", Cookie: "s=1" },
        rawBody: body,
        db: tx,
      });
      if (received.kind !== "accepted") throw new Error(received.kind);

      const [event] = await sourceEvents(tx, source.id);
      expect(event).toMatchObject({
        id: received.eventId,
        workspaceId: ctx.workspace.id,
        status: "accepted",
        body,
        deliveryId: null,
        headers: { "content-type": "application/json", "user-agent": "curl/8" },
      });
      const queued = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.dedupKey, alertEventDedupKey(received.eventId)))
        .get();
      expect(queued?.kind).toBe("alert_event.process");
      const after = await tx
        .select()
        .from(alertSource)
        .where(eq(alertSource.id, source.id))
        .get();
      expect(after?.lastReceivedAt).not.toBeNull();
    });
  });

  test("rejects a bad credential, keeps no body or secret, and caps the rows", async () => {
    await withTestTransaction(async (tx) => {
      const source = await newSource(tx, "alertmanager");
      const fixture = getPreset("alertmanager")?.fixture;
      if (!fixture) throw new Error("no alertmanager fixture");
      const request = {
        kind: "alertmanager",
        token: source.token,
        rawBody: fixture.body,
        db: tx,
      };

      const rejected = await receiveAlertEvent({
        ...request,
        headers: { ...JSON_HEADERS, Authorization: "Bearer wrong" },
      });
      expect(rejected.kind).toBe("rejected");
      const [row] = await sourceEvents(tx, source.id);
      expect(row).toMatchObject({ status: "rejected", body: null });
      expect(row?.headers).not.toHaveProperty("authorization");

      const accepted = await receiveAlertEvent({
        ...request,
        headers: {
          ...JSON_HEADERS,
          Authorization: `Bearer ${source.signingSecret}`,
        },
      });
      expect(accepted.kind).toBe("accepted");
      const events = await sourceEvents(tx, source.id);
      expect(events[1]?.headers).not.toHaveProperty("authorization");

      await tx.insert(alertEvent).values(
        Array.from({ length: 99 }, () => ({
          workspaceId: source.workspaceId,
          sourceId: source.id,
          status: "rejected" as const,
        })),
      );
      const capped = await receiveAlertEvent({
        ...request,
        headers: JSON_HEADERS,
      });
      expect(capped.kind).toBe("rejected");
      const rejectedRows = await tx
        .select({ id: alertEvent.id })
        .from(alertEvent)
        .where(
          and(
            eq(alertEvent.sourceId, source.id),
            eq(alertEvent.status, "rejected"),
          ),
        )
        .all();
      expect(rejectedRows).toHaveLength(100);
    });
  });

  test("never stores the header-mode secret, even when the mapping names it", () => {
    const preset = getPreset("alertmanager");
    if (!preset?.mapping) throw new Error("no alertmanager preset");
    const source = {
      verify: preset.verify,
      mapping: {
        ...preset.mapping,
        fields: {
          ...preset.mapping.fields,
          description: { path: "headers.authorization" },
        },
      },
    };
    expect(
      storedHeaders(source, preset, {
        authorization: "Bearer secret",
        "content-type": "application/json",
      }),
    ).toEqual({ "content-type": "application/json" });
  });

  test("a repeated delivery id is accepted once", async () => {
    await withTestTransaction(async (tx) => {
      const source = await newSource(tx, "sentry");
      const fixture = getPreset("sentry")?.fixture;
      if (!fixture) throw new Error("no sentry fixture");
      const signature = createHmac("sha256", source.signingSecret ?? "")
        .update(fixture.body)
        .digest("hex");
      const request = {
        kind: "sentry",
        token: source.token,
        headers: {
          ...fixture.headers,
          "sentry-hook-signature": signature,
          "request-id": "delivery-1",
        },
        rawBody: fixture.body,
        db: tx,
      };
      const first = await receiveAlertEvent(request);
      const second = await receiveAlertEvent(request);
      expect(first.kind).toBe("accepted");
      expect(second).toEqual(first);
      const events = await sourceEvents(tx, source.id);
      expect(events).toHaveLength(1);
      expect(events[0]?.deliveryId).toBe("delivery-1");
      // the mapping reads this header
      expect(events[0]?.headers).toHaveProperty("sentry-hook-resource");
    });
  });

  test("the previous token works until it expires", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);
      const old = "old-token-0123456789";
      const request = {
        kind: "webhook",
        token: old,
        headers: JSON_HEADERS,
        rawBody: nativeBody({}),
        db: tx,
      };
      await tx
        .update(alertSource)
        .set({
          previousToken: old,
          previousTokenExpiresAt: new Date(Date.now() + 60_000),
        })
        .where(eq(alertSource.id, source.id));
      expect((await receiveAlertEvent(request)).kind).toBe("accepted");

      await tx
        .update(alertSource)
        .set({ previousTokenExpiresAt: new Date(Date.now() - 60_000) })
        .where(eq(alertSource.id, source.id));
      expect(await receiveAlertEvent(request)).toEqual({ kind: "not-found" });
    });
  });
});

describe("processAlertEvent", () => {
  test("opens, repeats, resolves, and opens again after a resolve", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);

      const first = await send(tx, source, nativeBody({}));
      expect(first.processed).toEqual({
        status: "processed",
        result: { opened: 1, updated: 0, resolved: 0, ignored: 0 },
      });
      const [opened] = await sourceAlerts(tx, source.id);
      expect(opened).toMatchObject({
        status: "firing",
        dedupKey: "db-down",
        title: "Database down",
        severity: "critical",
        eventCount: 1,
        firstEventId: first.eventId,
        lastEventId: first.eventId,
      });
      const [created] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert",
        entityId: opened?.id,
        db: tx,
      });
      expect(created).toMatchObject({
        action: "alert.create",
        actorType: "alertSource",
        actorId: String(source.id),
        actorUserId: userId,
      });

      const repeat = await send(
        tx,
        source,
        nativeBody({ title: "Database still down", severity: "major" }),
      );
      expect(repeat.processed?.result?.updated).toBe(1);
      const [repeated] = await sourceAlerts(tx, source.id);
      expect(repeated).toMatchObject({
        eventCount: 2,
        title: "Database still down",
        severity: "major",
        firstEventId: first.eventId,
        lastEventId: repeat.eventId,
      });

      const resolve = await send(tx, source, nativeBody({ action: "resolve" }));
      expect(resolve.processed?.result?.resolved).toBe(1);
      const [resolved] = await sourceAlerts(tx, source.id);
      expect(resolved?.status).toBe("resolved");
      expect(resolved?.resolvedAt).not.toBeNull();
      expect(resolved?.expired).toBe(false);
      const [update] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert",
        entityId: resolved?.id,
        db: tx,
      });
      expect(update).toMatchObject({
        action: "alert.update",
        actorType: "alertSource",
      });

      const ignored = await send(tx, source, nativeBody({ action: "resolve" }));
      expect(ignored.processed?.result).toEqual({
        opened: 0,
        updated: 0,
        resolved: 0,
        ignored: 1,
      });

      await send(tx, source, nativeBody({}));
      const alerts = await sourceAlerts(tx, source.id);
      expect(alerts.map((a) => a.status)).toEqual(["resolved", "firing"]);

      // a processed event is left as it is
      expect(
        await processAlertEvent({ eventId: first.eventId, db: tx }),
      ).toEqual({ status: "processed", result: first.processed?.result });
    });
  });

  test("a trigger without severity opens as minor; a repeat without one keeps it", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);
      const bare = JSON.stringify({
        action: "trigger",
        dedupKey: "bare",
        title: "No severity",
      });
      await send(tx, source, bare);
      expect((await sourceAlerts(tx, source.id))[0]?.severity).toBe("minor");

      await send(tx, source, nativeBody({}));
      await send(
        tx,
        source,
        JSON.stringify({ action: "trigger", dedupKey: "db-down", title: "t" }),
      );
      const kept = (await sourceAlerts(tx, source.id)).find(
        (a) => a.dedupKey === "db-down",
      );
      expect(kept).toMatchObject({ severity: "critical", eventCount: 2 });
    });
  });

  test("a resolve received before the alert's latest trigger leaves it firing", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);
      await send(tx, source, nativeBody({}));
      const resolve = await receiveAlertEvent({
        kind: "webhook",
        token: source.token,
        headers: JSON_HEADERS,
        rawBody: nativeBody({ action: "resolve" }),
        db: tx,
      });
      if (resolve.kind !== "accepted") throw new Error(resolve.kind);
      await tx
        .update(alertEvent)
        .set({ receivedAt: new Date(Date.now() - 60 * 60 * 1000) })
        .where(eq(alertEvent.id, resolve.eventId));
      const processed = await processAlertEvent({
        eventId: resolve.eventId,
        db: tx,
      });
      expect(processed?.result?.ignored).toBe(1);
      expect((await sourceAlerts(tx, source.id))[0]?.status).toBe("firing");
    });
  });

  test("an occurredAt in the future or over 30 days back is the received time", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);
      const { eventId } = await send(tx, source, nativeBody({}));
      const day = 24 * 60 * 60 * 1000;
      const at = (offset: number) => new Date(Date.now() + offset);
      const cases = [
        { dedupKey: "past", occurredAt: at(-2 * day) },
        { dedupKey: "ancient", occurredAt: at(-60 * day) },
        { dedupKey: "future", occurredAt: at(2 * day) },
      ];
      for (const fields of cases) {
        await applyNativeAlert({
          tx,
          ctx: { ...ctx, db: tx },
          source,
          signal: {
            eventId,
            receivedAt: new Date(),
            alert: { action: "trigger", title: "Database down", ...fields },
          },
        });
      }
      const alerts = await sourceAlerts(tx, source.id);
      const age = (key: string) => {
        const row = alerts.find((a) => a.dedupKey === key);
        return Date.now() - (row?.firstSeenAt.getTime() ?? 0);
      };
      expect(age("past")).toBeGreaterThan(day);
      expect(Math.abs(age("ancient"))).toBeLessThan(60_000);
      expect(Math.abs(age("future"))).toBeLessThan(60_000);
    });
  });

  test("applies each alert of an Alertmanager request", async () => {
    await withTestTransaction(async (tx) => {
      const source = await newSource(tx, "alertmanager");
      const fixture = getPreset("alertmanager")?.fixture;
      if (!fixture) throw new Error("no alertmanager fixture");
      const received = await receiveAlertEvent({
        kind: "alertmanager",
        token: source.token,
        headers: {
          ...fixture.headers,
          authorization: `Bearer ${source.signingSecret}`,
        },
        rawBody: fixture.body,
        db: tx,
      });
      if (received.kind !== "accepted") throw new Error(received.kind);
      const processed = await processAlertEvent({
        eventId: received.eventId,
        db: tx,
      });
      // one firing alert opens; the resolved one matches nothing
      expect(processed?.result).toEqual({
        opened: 1,
        updated: 0,
        resolved: 0,
        ignored: 1,
      });
      const [opened] = await sourceAlerts(tx, source.id);
      expect(opened).toMatchObject({
        dedupKey: "c3a5b6f0e1d24a7b",
        title: "HighErrorRate",
        severity: "critical",
      });
      expect(opened?.labels).toMatchObject({ job: "checkout-api" });
    });
  });

  test("a request that does not map fails the event", async () => {
    await withTestTransaction(async (tx) => {
      const source = await newSource(tx, "webhook");
      const { eventId, processed } = await send(tx, source, '{"id":"1"}');
      expect(processed).toEqual({ status: "failed", result: null });
      const [event] = await sourceEvents(tx, source.id);
      expect(event).toMatchObject({ id: eventId, status: "failed" });
      expect(event?.error).toMatch(/mapping/);

      await updateAlertSource({
        ctx: { ...ctx, db: tx },
        input: {
          id: source.id,
          mapping: {
            fields: {
              dedupKey: { path: "body.id" },
              action: { value: "trigger" },
              title: { path: "body.title" },
            },
          },
        },
      });
      const missingTitle = await send(tx, source, '{"id":"2"}');
      expect(missingTitle.processed?.status).toBe("failed");
      expect(await sourceAlerts(tx, source.id)).toHaveLength(0);
    });
  });
});

describe("replayAlertEvent", () => {
  test("queues a failed event again once its source maps", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const source = await newSource(tx, "webhook");
      const failed = await send(tx, source, '{"id":"7","title":"Disk full"}');
      expect(failed.processed?.status).toBe("failed");

      await updateAlertSource({
        ctx: c,
        input: {
          id: source.id,
          mapping: {
            fields: {
              dedupKey: { path: "body.id" },
              action: { value: "trigger" },
              title: { path: "body.title" },
            },
          },
        },
      });
      await tx
        .update(alertSource)
        .set({ lastReceivedAt: null })
        .where(eq(alertSource.id, source.id));
      const original = await tx
        .update(alertEvent)
        .set({ receivedAt: new Date(Date.now() - 60 * 60 * 1000) })
        .where(eq(alertEvent.id, failed.eventId))
        .returning()
        .get();
      const replayed = await replayAlertEvent({
        ctx: c,
        input: { id: failed.eventId },
      });
      expect(replayed).toMatchObject({
        status: "accepted",
        sourceId: source.id,
        body: '{"id":"7","title":"Disk full"}',
        receivedAt: original?.receivedAt,
      });
      const bumped = await tx
        .select({ lastReceivedAt: alertSource.lastReceivedAt })
        .from(alertSource)
        .where(eq(alertSource.id, source.id))
        .get();
      expect(bumped?.lastReceivedAt?.getTime()).toBeGreaterThan(
        Date.now() - 60_000,
      );
      const queued = await tx
        .select()
        .from(outbox)
        .where(eq(outbox.dedupKey, alertEventDedupKey(replayed.id)))
        .get();
      expect(queued?.kind).toBe("alert_event.process");
      const [audit] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert_event",
        entityId: replayed.id,
        db: tx,
      });
      expect(audit).toMatchObject({
        action: "alert_event.create",
        actorType: "user",
        actorUserId: userId,
        metadata: { replayOf: failed.eventId },
      });
      expect(JSON.stringify(audit)).not.toContain("Disk full");
      const processed = await processAlertEvent({
        eventId: replayed.id,
        db: tx,
      });
      expect(processed?.result?.opened).toBe(1);
      const [opened] = await sourceAlerts(tx, source.id);
      expect(opened?.lastSeenAt).toEqual(original?.receivedAt);

      await expect(
        replayAlertEvent({ ctx: c, input: { id: replayed.id } }),
      ).rejects.toThrow(PreconditionFailedError);
    });
  });
});

describe("reads and preview", () => {
  test("lists a source's events; only the single event read carries the body", async () => {
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const source = await passthroughSource(tx);
      await send(tx, source, nativeBody({ dedupKey: "a" }));
      const last = await send(tx, source, nativeBody({ dedupKey: "b" }));
      await send(tx, source, nativeBody({ dedupKey: "a", action: "resolve" }));

      const events = await listAlertEvents({
        ctx: c,
        input: { sourceId: source.id },
      });
      expect(events).toHaveLength(3);
      expect(events[0]).not.toHaveProperty("body");
      expect(events[1]?.id).toBe(last.eventId);
      const one = await getAlertEvent({ ctx: c, input: { id: last.eventId } });
      expect(one.body).toBe(nativeBody({ dedupKey: "b" }));
    });
  });

  test("lists the workspace's alerts, the one seen last first", async () => {
    // before the transaction: a fixture writes on its own connection, and
    // would wait for this one to end
    const elsewhere = await createWorkspaceFixture("team");
    const outsider = makeUserCtx(elsewhere.workspace, {
      userId: elsewhere.userId,
    });
    await withTestTransaction(async (tx) => {
      const c = { ...ctx, db: tx };
      const source = await passthroughSource(tx);
      const other = await passthroughSource(tx);
      await send(tx, source, nativeBody({ dedupKey: "a", title: "A" }));
      await send(tx, other, nativeBody({ dedupKey: "b", title: "B" }));
      await send(tx, source, nativeBody({ dedupKey: "a", action: "resolve" }));

      const all = await listAlerts({ ctx: c });
      expect(all.map((a) => a.title).toSorted()).toEqual(["A", "B"]);
      const mine = await listAlerts({ ctx: c, input: { sourceId: source.id } });
      expect(mine).toMatchObject([{ title: "A", status: "resolved" }]);
      expect(await listAlerts({ ctx: c, input: { limit: 1 } })).toHaveLength(1);

      expect(await listAlerts({ ctx: { ...outsider, db: tx } })).toEqual([]);
    });
  });

  test("previews a mapping on a sample", async () => {
    const alertmanager = getPreset("alertmanager");
    if (!alertmanager?.mapping) throw new Error("no alertmanager preset");
    const preview = await previewAlertSourceMapping({
      ctx,
      input: {
        mapping: alertmanager.mapping,
        decode: alertmanager.decode,
        sample: alertmanager.fixture,
      },
    });
    expect("alerts" in preview && preview.alerts).toHaveLength(2);

    expect(
      await previewAlertSourceMapping({
        ctx,
        input: {
          mapping: alertmanager.mapping,
          decode: "json",
          sample: { body: "not json" },
        },
      }),
    ).toHaveProperty("error");

    const form = await previewAlertSourceMapping({
      ctx,
      input: {
        decode: "form",
        mapping: {
          fields: {
            dedupKey: { path: "body.id" },
            action: { value: "trigger" },
            title: { path: "body.title" },
          },
        },
        sample: { body: "id=7&title=Disk+full" },
      },
    });
    expect("alerts" in form && form.alerts[0]?.title).toBe("Disk full");
  });
});

describe("sweepAlerts", () => {
  test("expires stale alerts and applies retention", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);
      await tx
        .update(alertSource)
        .set({ expireAfterMinutes: 60 })
        .where(eq(alertSource.id, source.id));
      await send(tx, source, nativeBody({ dedupKey: "stale" }));
      await send(tx, source, nativeBody({ dedupKey: "fresh" }));
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      await tx
        .update(alert)
        .set({ lastSeenAt: twoHoursAgo })
        .where(and(eq(alert.sourceId, source.id), eq(alert.dedupKey, "stale")));

      const old = await tx
        .insert(alertEvent)
        .values({
          workspaceId: source.workspaceId,
          sourceId: source.id,
          status: "processed",
          body: "{}",
          receivedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
        })
        .returning()
        .get();
      await tx.insert(alertEvent).values(
        Array.from({ length: 50 }, () => ({
          workspaceId: source.workspaceId,
          sourceId: source.id,
          status: "processed" as const,
          body: "{}",
        })),
      );

      const swept = await sweepAlerts({ db: tx });
      expect(swept.expired).toBeGreaterThanOrEqual(1);
      expect(swept.deleted).toBeGreaterThanOrEqual(1);
      expect(swept.trimmed).toBeGreaterThanOrEqual(2);

      const alerts = await sourceAlerts(tx, source.id);
      const stale = alerts.find((a) => a.dedupKey === "stale");
      expect(stale).toMatchObject({ status: "resolved", expired: true });
      expect(alerts.find((a) => a.dedupKey === "fresh")?.status).toBe("firing");
      const [audit] = await readAuditLog({
        workspaceId: ctx.workspace.id,
        entityType: "alert",
        entityId: stale?.id,
        db: tx,
      });
      expect(audit).toMatchObject({
        action: "alert.update",
        actorType: "system",
      });

      const events = await sourceEvents(tx, source.id);
      expect(events.find((e) => e.id === old.id)).toBeUndefined();
      // the two processed events beyond the latest 50 lose their body
      expect(events).toHaveLength(52);
      expect(events.filter((e) => e.body !== null)).toHaveLength(50);
    });
  });

  test("keeps the latest 50 failed bodies of a source received from today", async () => {
    await withTestTransaction(async (tx) => {
      const insertFailed = async (sourceId: number, n: number) =>
        tx.insert(alertEvent).values(
          Array.from({ length: n }, () => ({
            workspaceId: ctx.workspace.id,
            sourceId,
            status: "failed" as const,
            body: "{}",
          })),
        );
      const active = await newSource(tx, "webhook");
      const quiet = await newSource(tx, "webhook");
      await tx
        .update(alertSource)
        .set({ lastReceivedAt: new Date() })
        .where(eq(alertSource.id, active.id));
      await tx
        .update(alertSource)
        .set({ lastReceivedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
        .where(eq(alertSource.id, quiet.id));
      await insertFailed(active.id, 53);
      await insertFailed(quiet.id, 53);

      await sweepAlerts({ db: tx });
      const kept = async (sourceId: number) =>
        (await sourceEvents(tx, sourceId)).filter((e) => e.body !== null);
      const activeKept = await kept(active.id);
      expect(activeKept).toHaveLength(50);
      const activeEvents = await sourceEvents(tx, active.id);
      // the oldest three lose theirs
      expect(activeKept[0]?.id).toBe(activeEvents[3]?.id);
      expect(await kept(quiet.id)).toHaveLength(53);
    });
  });

  test("does not expire an alert seen again after the sweep read it", async () => {
    await withTestTransaction(async (tx) => {
      const source = await passthroughSource(tx);
      await send(tx, source, nativeBody({ dedupKey: "seen" }));
      const [firing] = await sourceAlerts(tx, source.id);
      if (!firing) throw new Error("no alert");
      const resolved = await resolveFiringAlert({
        tx,
        ctx: { ...ctx, db: tx },
        existing: firing,
        at: new Date(),
        eventId: null,
        expired: true,
        staleBefore: new Date(Date.now() - 60 * 60 * 1000),
      });
      expect(resolved).toBeNull();
      expect((await sourceAlerts(tx, source.id))[0]?.status).toBe("firing");
    });
  });
});
