import { db, eq } from "@openstatus/db";
import { escalationPath, escalationRun } from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { afterAll, expect, test } from "vitest";

import { edgeRouter } from "../edge";
import { createInnerTRPCContext } from "../trpc";

const workspaceIds: number[] = [];

afterAll(async () => {
  for (const id of workspaceIds) {
    await db.delete(escalationRun).where(eq(escalationRun.workspaceId, id));
    await db.delete(escalationPath).where(eq(escalationPath.workspaceId, id));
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

const definition = {
  schemaVersion: 1 as const,
  steps: [
    { id: "wait-1", type: "wait" as const, duration: "5m" },
    { id: "end-1", type: "end" as const },
  ],
};

test("a path is created, listed, updated with a new version and deleted", async () => {
  const { api } = await setup();
  const created = await api.escalationPath.create({
    name: "Checkout",
    definition,
  });
  expect(created?.version).toBe(1);
  if (!created) throw new Error("no path");

  const listed = await api.escalationPath.list();
  expect(listed?.map((p) => p.id)).toContain(created.id);

  const updated = await api.escalationPath.update({
    id: created.id,
    name: "Checkout API",
    definition: {
      ...definition,
      steps: [
        { id: "wait-1", type: "wait", duration: "10m" },
        definition.steps[1],
      ],
    },
  });
  expect(updated?.name).toBe("Checkout API");
  expect(updated?.version).toBe(2);

  const read = await api.escalationPath.get({ id: created.id });
  expect(read?.definition.steps[0]).toMatchObject({ duration: "10m" });

  await api.escalationPath.delete({ id: created.id });
  await expect(api.escalationPath.get({ id: created.id })).rejects.toThrow();
});

test("a definition the engine rejects is not saved", async () => {
  const { api } = await setup();
  await expect(
    api.escalationPath.create({
      name: "Unknown hours",
      definition: {
        schemaVersion: 1,
        steps: [{ id: "until-1", type: "wait_until", workingHours: "missing" }],
      },
    }),
  ).rejects.toThrow();
});

test("runs are listed without the engine's state, for their own workspace only", async () => {
  const a = await setup();
  const b = await setup();
  const path = await a.api.escalationPath.create({
    name: "Primary",
    definition,
  });
  if (!path) throw new Error("no path");
  await db.insert(escalationRun).values({
    workspaceId: a.workspace.id,
    pathId: path.id,
    pathVersion: path.version,
    definitionSnapshot: path.definition,
    title: "Database down",
    severity: "major",
    triggerPayload: { secret: "payload" },
    liveAttributes: {},
    status: "acknowledged",
    state: { frames: [{ kind: "root", nextIndex: 0 }], totalStepsExecuted: 0 },
  });
  const [run] = (await a.api.escalationPath.listRuns()) ?? [];
  expect(run).toMatchObject({
    title: "Database down",
    status: "acknowledged",
    pathId: path.id,
  });
  expect(run).not.toHaveProperty("definitionSnapshot");
  expect(run).not.toHaveProperty("triggerPayload");
  expect(run).not.toHaveProperty("state");
  expect(await a.api.escalationPath.listRuns({ pathId: path.id })).toHaveLength(
    1,
  );
  expect(await b.api.escalationPath.listRuns()).toEqual([]);
});
