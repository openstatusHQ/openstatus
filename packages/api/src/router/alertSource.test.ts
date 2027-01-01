import { db, eq, inArray } from "@openstatus/db";
import {
  alert,
  alertEvent,
  alertSource,
  outbox,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { receiveAlertEvent } from "@openstatus/services/alert";
import { alertEventDedupKey } from "@openstatus/services/alert/kinds";
import { afterAll, expect, test } from "vitest";

import { edgeRouter } from "../edge";
import { createInnerTRPCContext } from "../trpc";

const workspaceIds: number[] = [];

afterAll(async () => {
  for (const id of workspaceIds) {
    await db.delete(alert).where(eq(alert.workspaceId, id));
    const events = await db
      .select({ id: alertEvent.id })
      .from(alertEvent)
      .where(eq(alertEvent.workspaceId, id))
      .all();
    if (events.length > 0) {
      await db.delete(outbox).where(
        inArray(
          outbox.dedupKey,
          events.map((e) => alertEventDedupKey(e.id)),
        ),
      );
    }
    await db.delete(alertSource).where(eq(alertSource.workspaceId, id));
  }
});

async function setup() {
  const f = await createTestWorkspace();
  workspaceIds.push(f.workspace.id);
  const api = edgeRouter.createCaller(
    createInnerTRPCContext({
      req: undefined,
      session: { user: { id: String(f.user.id) } },
      // @ts-expect-error - minimal user for test
      user: { id: f.user.id },
      workspace: f.workspace,
    }),
  );
  return { api, ...f };
}

test("a source is created, read without its secrets, updated and deleted", async () => {
  const { api } = await setup();
  const created = await api.alertSource.create({
    name: "Grafana",
    kind: "grafana",
  });
  if (!created) throw new Error("create returned nothing");
  expect(created).not.toHaveProperty("token");
  expect(created).not.toHaveProperty("signingSecret");

  const got = await api.alertSource.get({ id: created.id });
  expect(got).not.toHaveProperty("token");
  expect(got).not.toHaveProperty("signingSecret");
  const secret = await api.alertSource.getSecret({ id: created.id });
  expect(secret?.ingestUrl).toMatch(/\/ingest\/grafana\/[\w-]+$/);
  expect(Object.keys(secret ?? {}).sort()).toEqual([
    "ingestUrl",
    "previousTokenExpiresAt",
  ]);
  expect(
    (await api.alertSource.getSigningSecret({ id: created.id }))?.secret,
  ).toBeTruthy();

  const rotated = await api.alertSource.rotateToken({ id: created.id });
  expect(rotated?.ingestUrl).not.toBe(secret?.ingestUrl);
  expect(rotated?.previousTokenExpiresAt).toBeInstanceOf(Date);
  expect(Object.keys(rotated ?? {}).sort()).toEqual([
    "ingestUrl",
    "previousTokenExpiresAt",
  ]);

  const updated = await api.alertSource.update({
    id: created.id,
    status: "disabled",
  });
  expect(updated?.status).toBe("disabled");
  expect(updated).not.toHaveProperty("token");
  expect(await api.alertSource.list()).toHaveLength(1);

  await api.alertSource.delete({ id: created.id });
  expect(await api.alertSource.list()).toEqual([]);
});

test("a preview maps the preset's fixture", async () => {
  const { api } = await setup();
  const presets = await api.alertSource.listPresets();
  const alertmanager = presets?.find((p) => p.kind === "alertmanager");
  if (!alertmanager?.mapping) throw new Error("no alertmanager preset");

  const preview = await api.alertSource.previewMapping({
    mapping: alertmanager.mapping,
    decode: "json",
    sample: alertmanager.fixture,
  });
  expect(preview && "alerts" in preview && preview.alerts.length).toBeTruthy();
  expect(
    await api.alertSource.previewMapping({
      mapping: alertmanager.mapping,
      decode: "json",
      sample: { body: "not json" },
    }),
  ).toEqual({ error: expect.any(String) });
});

function tokenOf(ingestUrl: string | undefined) {
  return ingestUrl?.split("/").at(-1) ?? "";
}

test("a source's requests are listed, read with their body and not replayed unless failed", async () => {
  const { api } = await setup();
  const source = await api.alertSource.create({
    name: "Zapier",
    kind: "webhook",
  });
  if (!source) throw new Error("create returned nothing");
  const ingest = await api.alertSource.getSecret({ id: source.id });
  const body = JSON.stringify({
    action: "trigger",
    dedupKey: "checkout",
    title: "Checkout is failing",
  });
  const received = await receiveAlertEvent({
    kind: "webhook",
    token: tokenOf(ingest?.ingestUrl),
    headers: { "content-type": "application/json" },
    rawBody: body,
  });
  expect(received.kind).toBe("accepted");

  const events = await api.alertSource.listEvents({ sourceId: source.id });
  expect(events?.[0]).toMatchObject({ status: "accepted" });
  expect(events?.[0]).not.toHaveProperty("body");
  const event = await api.alertSource.getEvent({ id: events?.[0]?.id ?? 0 });
  expect(event?.body).toBe(body);
  await expect(
    api.alertSource.replayEvent({ id: event?.id ?? 0 }),
  ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
});

test("another workspace's source and requests are not found", async () => {
  const a = await setup();
  const b = await setup();
  const source = await a.api.alertSource.create({
    name: "Zapier",
    kind: "webhook",
  });
  const ingest = await a.api.alertSource.getSecret({ id: source?.id ?? 0 });
  await receiveAlertEvent({
    kind: "webhook",
    token: tokenOf(ingest?.ingestUrl),
    headers: { "content-type": "application/json" },
    rawBody: JSON.stringify({ action: "trigger", dedupKey: "a", title: "A" }),
  });
  const [event] =
    (await a.api.alertSource.listEvents({
      sourceId: source?.id ?? 0,
    })) ?? [];
  await expect(
    b.api.alertSource.get({ id: source?.id ?? 0 }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(
    b.api.alertSource.getEvent({ id: event?.id ?? 0 }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(
    await b.api.alertSource.listEvents({ sourceId: source?.id ?? 0 }),
  ).toEqual([]);
  expect(await b.api.alertSource.list()).toEqual([]);
});

test("alerts are listed for their own workspace only", async () => {
  const a = await setup();
  const b = await setup();
  const source = await a.api.alertSource.create({
    name: "Zapier",
    kind: "webhook",
  });
  const sourceId = source?.id ?? 0;
  await db.insert(alert).values({
    workspaceId: a.workspace.id,
    sourceId,
    dedupKey: "db-down",
    severity: "major",
    title: "Database down",
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
  });
  expect(await a.api.alertSource.listAlerts()).toMatchObject([
    { title: "Database down", status: "firing", sourceId },
  ]);
  expect(await a.api.alertSource.listAlerts({ sourceId })).toHaveLength(1);
  expect(await b.api.alertSource.listAlerts()).toEqual([]);
  expect(await b.api.alertSource.listAlerts({ sourceId })).toEqual([]);
});
