import { db, inArray } from "@openstatus/db";
import { workspace } from "@openstatus/db/src/schema";
import { createWorkspace } from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { lambdaRouter } from "../lambda";
import { createInnerTRPCContext } from "../trpc";

// The flag is read from the env at call time; each test sets it.
const processEnv: Record<string, string | undefined> = process.env;
const savedFeatures = processEnv.OPENSTATUS_FEATURES;

let ownWorkspaceId: number;
let otherWorkspaceId: number;

function callerFor(workspaceId: number) {
  const ctx = createInnerTRPCContext({
    req: undefined,
    session: { user: { id: "1" } },
    // @ts-expect-error - minimal user for test
    user: { id: 1 },
    // @ts-expect-error - minimal workspace for test
    workspace: { id: workspaceId },
  });
  return lambdaRouter.createCaller(ctx);
}

const eventType = "status_report.created";

function expectNoSecrets(value: unknown) {
  expect(value).not.toHaveProperty("secret");
  expect(value).not.toHaveProperty("previousSecret");
}

beforeAll(async () => {
  ownWorkspaceId = (await createWorkspace()).id;
  otherWorkspaceId = (await createWorkspace()).id;
});

afterAll(async () => {
  if (savedFeatures === undefined) delete processEnv.OPENSTATUS_FEATURES;
  else processEnv.OPENSTATUS_FEATURES = savedFeatures;
  await db
    .delete(workspace)
    .where(inArray(workspace.id, [ownWorkspaceId, otherWorkspaceId]));
});

describe("webhook-events flag off", () => {
  beforeAll(() => {
    processEnv.OPENSTATUS_FEATURES = "";
  });

  test("list is FORBIDDEN", async () => {
    await expect(
      callerFor(ownWorkspaceId).webhookEndpoint.list(),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Feature not enabled: webhook-events",
    });
  });
});

describe("webhook-events flag on", () => {
  beforeAll(() => {
    processEnv.OPENSTATUS_FEATURES = "webhook-events";
  });

  test("create, test send, deliveries, rotate, delete", async () => {
    const caller = callerFor(ownWorkspaceId);

    const created = await caller.webhookEndpoint.create({
      url: "https://example.com/webhooks",
      description: "Router test",
      eventTypes: [eventType],
    });
    expect(created?.secret).toMatch(/^whsec_/);
    const id = created?.id ?? 0;

    const list = await caller.webhookEndpoint.list();
    expect(list).toHaveLength(1);
    expectNoSecrets(list?.[0]);

    const endpoint = await caller.webhookEndpoint.get({ id });
    expect(endpoint).toMatchObject({ id, url: "https://example.com/webhooks" });
    expectNoSecrets(endpoint);

    expect(await caller.webhookEndpoint.getSecret({ id })).toEqual({
      secret: created?.secret,
      previousSecret: null,
      previousSecretExpiresAt: null,
    });

    const disabled = await caller.webhookEndpoint.update({
      id,
      status: "disabled",
    });
    expect(disabled?.status).toBe("disabled");
    expectNoSecrets(disabled);
    await expect(caller.webhookEndpoint.sendTest({ id })).rejects.toMatchObject(
      {
        code: "PRECONDITION_FAILED",
      },
    );
    const enabled = await caller.webhookEndpoint.update({
      id,
      status: "active",
    });
    expect(enabled?.disabledReason).toBeNull();
    expectNoSecrets(enabled);

    const sent = await caller.webhookEndpoint.sendTest({ id });
    expect(sent?.delivery).toMatchObject({
      trigger: "test",
      status: "pending",
    });

    const page = await caller.webhookEndpoint.listDeliveries({
      endpointId: id,
    });
    expect(page?.data).toHaveLength(1);
    expect(page?.data[0]?.eventType).toBe("webhook.test");
    expect(page?.nextCursor).toBeNull();

    const detail = await caller.webhookEndpoint.getDelivery({
      id: sent?.delivery.id ?? 0,
    });
    expect(JSON.parse(detail?.payload ?? "{}")).toMatchObject({
      type: "webhook.test",
      data: {},
    });

    await expect(
      caller.webhookEndpoint.replay({ id: sent?.delivery.id ?? 0 }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    const rotated = await caller.webhookEndpoint.rotateSecret({ id });
    expect(rotated?.previousSecret).toBe(created?.secret);
    expect(rotated?.secret).not.toBe(created?.secret);
    expect(rotated?.previousSecretExpiresAt).toBeInstanceOf(Date);
    expect(await caller.webhookEndpoint.getSecret({ id })).toEqual(rotated);
    expectNoSecrets(await caller.webhookEndpoint.get({ id }));

    await caller.webhookEndpoint.delete({ id });
    await expect(caller.webhookEndpoint.get({ id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      caller.webhookEndpoint.getSecret({ id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("another workspace's endpoint is NOT_FOUND", async () => {
    const other = await callerFor(otherWorkspaceId).webhookEndpoint.create({
      url: "https://example.com/other",
      eventTypes: [eventType],
    });
    await expect(
      callerFor(ownWorkspaceId).webhookEndpoint.get({ id: other?.id ?? 0 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      callerFor(ownWorkspaceId).webhookEndpoint.getSecret({
        id: other?.id ?? 0,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      callerFor(ownWorkspaceId).webhookEndpoint.delete({ id: other?.id ?? 0 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
