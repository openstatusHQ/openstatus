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

beforeAll(async () => {
  ownWorkspaceId = (await createWorkspace()).id;
  otherWorkspaceId = (await createWorkspace()).id;
});

afterAll(async () => {
  processEnv.OPENSTATUS_FEATURES = savedFeatures;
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
      callerFor(ownWorkspaceId).webhook.list(),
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

    const created = await caller.webhook.create({
      url: "https://example.com/webhooks",
      description: "Router test",
      eventTypes: [eventType],
    });
    expect(created?.secret).toMatch(/^whsec_/);
    const id = created?.id ?? 0;

    const list = await caller.webhook.list();
    expect(list).toHaveLength(1);
    expect(list?.[0]).not.toHaveProperty("secret");

    await caller.webhook.update({ id, status: "disabled" });
    await expect(caller.webhook.sendTest({ id })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    const enabled = await caller.webhook.update({ id, status: "active" });
    expect(enabled?.disabledReason).toBeNull();

    const sent = await caller.webhook.sendTest({ id });
    expect(sent?.delivery).toMatchObject({
      trigger: "test",
      status: "pending",
    });

    const page = await caller.webhook.listDeliveries({ endpointId: id });
    expect(page?.data).toHaveLength(1);
    expect(page?.data[0]?.eventType).toBe("webhook.test");
    expect(page?.nextCursor).toBeNull();

    const detail = await caller.webhook.getDelivery({
      id: sent?.delivery.id ?? 0,
    });
    expect(JSON.parse(detail?.payload ?? "{}")).toMatchObject({
      type: "webhook.test",
      data: {},
    });

    await expect(
      caller.webhook.replay({ id: sent?.delivery.id ?? 0 }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    const rotated = await caller.webhook.rotateSecret({ id });
    expect(rotated?.previousSecret).toBe(created?.secret);
    expect(rotated?.secret).not.toBe(created?.secret);

    await caller.webhook.delete({ id });
    await expect(caller.webhook.get({ id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  test("another workspace's endpoint is NOT_FOUND", async () => {
    const other = await callerFor(otherWorkspaceId).webhook.create({
      url: "https://example.com/other",
      eventTypes: [eventType],
    });
    await expect(
      callerFor(ownWorkspaceId).webhook.get({ id: other?.id ?? 0 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      callerFor(ownWorkspaceId).webhook.delete({ id: other?.id ?? 0 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
