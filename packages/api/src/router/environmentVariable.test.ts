import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { expect, test } from "vitest";

import { edgeRouter } from "../edge";
import { createInnerTRPCContext } from "../trpc";

function caller(userId: number, workspaceId: number) {
  return edgeRouter.createCaller(
    createInnerTRPCContext({
      req: undefined,
      session: { user: { id: String(userId) } },
      // @ts-expect-error - minimal user for test
      user: { id: userId },
      // @ts-expect-error - minimal workspace for test
      workspace: { id: workspaceId },
    }),
  );
}

test("a variable is created, listed with its value, updated and deleted", async () => {
  const f = await createTestWorkspace();
  const own = caller(f.user.id, f.workspace.id);

  const created = await own.environmentVariable.create({
    key: "BASE_URL",
    value: "https://api.example.com",
  });
  expect(created?.key).toBe("BASE_URL");

  await expect(
    own.environmentVariable.create({ key: "BASE_URL", value: "x" }),
  ).rejects.toMatchObject({ code: "CONFLICT" });

  await own.environmentVariable.update({
    key: "BASE_URL",
    value: "https://staging.example.com",
  });
  const [listed, ...rest] = await own.environmentVariable.list();
  expect(rest).toHaveLength(0);
  expect(listed?.value).toBe("https://staging.example.com");
  expect(listed?.createdByUser?.id).toBe(f.user.id);

  await own.environmentVariable.delete({ key: "BASE_URL" });
  expect(await own.environmentVariable.list()).toEqual([]);
  await expect(
    own.environmentVariable.delete({ key: "BASE_URL" }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("another workspace sees none of the variables", async () => {
  const a = await createTestWorkspace();
  const b = await createTestWorkspace();
  await caller(a.user.id, a.workspace.id).environmentVariable.create({
    key: "TOKEN",
    value: "only-a",
  });
  const other = caller(b.user.id, b.workspace.id);
  expect(await other.environmentVariable.list()).toEqual([]);
  await expect(
    other.environmentVariable.update({ key: "TOKEN", value: "x" }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });

  await caller(a.user.id, a.workspace.id).environmentVariable.delete({
    key: "TOKEN",
  });
});
