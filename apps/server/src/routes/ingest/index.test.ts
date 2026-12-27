import { db, eq } from "@openstatus/db";
import {
  type AlertSource,
  alertEvent,
  alertSource,
  outbox,
  selectWorkspaceSchema,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import type { ServiceContext } from "@openstatus/services";
import { createAlertSource } from "@openstatus/services/alert";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { app } from "../../index";
import { MAX_INGEST_BODY_BYTES } from "./index";

const { mockReceiveAlertEvent } = vi.hoisted(() => ({
  mockReceiveAlertEvent: vi.fn(),
}));

vi.mock("@openstatus/services/alert", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@openstatus/services/alert")>();
  mockReceiveAlertEvent.mockImplementation(actual.receiveAlertEvent);
  return { ...actual, receiveAlertEvent: mockReceiveAlertEvent };
});

let workspaceId: number;
let webhook: AlertSource;
let grafana: AlertSource;

beforeAll(async () => {
  const fixture = await createTestWorkspace();
  const workspace = selectWorkspaceSchema.parse(fixture.workspace);
  workspaceId = workspace.id;
  const ctx: ServiceContext = {
    workspace,
    actor: { type: "user", userId: fixture.user.id },
  };
  webhook = await createAlertSource({
    ctx,
    input: { name: "Ingest route webhook", kind: "webhook" },
  });
  grafana = await createAlertSource({
    ctx,
    input: { name: "Ingest route grafana", kind: "grafana" },
  });
});

afterAll(async () => {
  await db.delete(outbox).where(eq(outbox.workspaceId, workspaceId));
  await db.delete(alertEvent).where(eq(alertEvent.workspaceId, workspaceId));
  await db.delete(alertSource).where(eq(alertSource.workspaceId, workspaceId));
});

function post(path: string, body: string, headers: HeadersInit = {}) {
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

const trigger = JSON.stringify({
  action: "trigger",
  dedupKey: "db-down",
  title: "Database down",
  severity: "critical",
});

describe("ingest route", () => {
  test("a malformed token or kind returns 404", async () => {
    expect((await post("/ingest/webhook/short", trigger)).status).toBe(404);
    expect(
      (await post(`/ingest/Not_A_Kind/${webhook.token}`, trigger)).status,
    ).toBe(404);
  });

  test("an unknown token or a wrong kind returns 404", async () => {
    const unknown = `ingest-route-${crypto.randomUUID()}`;
    expect((await post(`/ingest/webhook/${unknown}`, trigger)).status).toBe(
      404,
    );
    expect(
      (await post(`/ingest/grafana/${webhook.token}`, trigger)).status,
    ).toBe(404);
  });

  test("only POST is routed", async () => {
    const res = await app.request(`/ingest/webhook/${webhook.token}`);
    expect(res.status).toBe(404);
  });

  test("a body over the cap returns 413", async () => {
    const declared = await post(`/ingest/webhook/${webhook.token}`, trigger, {
      "content-length": String(MAX_INGEST_BODY_BYTES + 1),
    });
    expect(declared.status).toBe(413);

    const streamed = await post(
      `/ingest/webhook/${webhook.token}`,
      "x".repeat(MAX_INGEST_BODY_BYTES + 1),
    );
    expect(streamed.status).toBe(413);
  });

  test("an unsigned request to a signed source returns 401", async () => {
    const res = await post(`/ingest/grafana/${grafana.token}`, "{}");
    expect(res.status).toBe(401);
  });

  test("an accepted request returns 202 and stores the raw body", async () => {
    const res = await post(`/ingest/webhook/${webhook.token}`, trigger);
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: number };

    const row = await db
      .select()
      .from(alertEvent)
      .where(eq(alertEvent.id, id))
      .get();
    expect(row).toMatchObject({
      workspaceId,
      sourceId: webhook.id,
      status: "accepted",
      body: trigger,
    });
  });

  test("a database failure returns 503 without the token or body", async () => {
    const body = JSON.stringify({ secret: "body-marker" });
    mockReceiveAlertEvent.mockRejectedValueOnce(
      new Error(`Failed query: select ... params: ${webhook.token},${body}`),
    );
    const res = await post(`/ingest/webhook/${webhook.token}`, body);
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).toBe("Service Unavailable");
    expect(text).not.toContain(webhook.token);
  });
});
