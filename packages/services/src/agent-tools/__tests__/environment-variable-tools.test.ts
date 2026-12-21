import { beforeAll, describe, expect, test } from "vitest";
import { z } from "zod";

import {
  createWorkspaceFixture,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import type { DB, ServiceContext } from "../../context";
import { ConflictError, NotFoundError } from "../../errors";
import { agentTools } from "../index";

let ctx: ServiceContext;

beforeAll(async () => {
  const { workspace, userId } = await createWorkspaceFixture("team");
  ctx = makeUserCtx(workspace, { userId });
});

const withDb = (tx: DB): ServiceContext => ({ ...ctx, db: tx });

describe("environment variable agent tools", () => {
  test("list, create and update never return the value", async () => {
    await withTestTransaction(async (tx) => {
      const first = `sk_live_${crypto.randomUUID()}`;
      const second = `sk_live_${crypto.randomUUID()}`;

      const created = await agentTools.create_environment_variable.run({
        ctx: withDb(tx),
        input: { key: "API_TOKEN", value: first },
      });
      expect(Object.keys(created).sort()).toEqual([
        "createdAt",
        "key",
        "updatedAt",
      ]);
      expect(created.key).toBe("API_TOKEN");
      expect(JSON.stringify(created)).not.toContain(first);

      const updated = await agentTools.update_environment_variable.run({
        ctx: withDb(tx),
        input: { key: "API_TOKEN", value: second },
      });
      expect(updated.key).toBe("API_TOKEN");
      expect(JSON.stringify(updated)).not.toContain(second);

      await agentTools.create_environment_variable.run({
        ctx: withDb(tx),
        input: { key: "API_HOST", value: "api.example.com" },
      });

      const listed = await agentTools.list_environment_variables.run({
        ctx: withDb(tx),
        input: {},
      });
      expect(listed.items.map((i) => i.key)).toEqual(["API_HOST", "API_TOKEN"]);
      const serialized = JSON.stringify(listed);
      expect(serialized).not.toContain(first);
      expect(serialized).not.toContain(second);
      expect(serialized).not.toContain("api.example.com");
      expect(
        agentTools.list_environment_variables.outputSchema.safeParse(listed)
          .success,
      ).toBe(true);
    });
  });

  test("a taken key and a missing key are refused", async () => {
    await withTestTransaction(async (tx) => {
      await agentTools.create_environment_variable.run({
        ctx: withDb(tx),
        input: { key: "API_TOKEN", value: "one" },
      });
      await expect(
        agentTools.create_environment_variable.run({
          ctx: withDb(tx),
          input: { key: "API_TOKEN", value: "two" },
        }),
      ).rejects.toBeInstanceOf(ConflictError);
      await expect(
        agentTools.update_environment_variable.run({
          ctx: withDb(tx),
          input: { key: "MISSING", value: "two" },
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  test("approval cards name the key and hide the value", () => {
    const input = { key: "API_TOKEN", value: "sk_live_card" };
    for (const tool of [
      agentTools.create_environment_variable,
      agentTools.update_environment_variable,
    ]) {
      const summary = tool.approval?.summarize(input);
      expect(summary?.title, tool.name).toContain("API_TOKEN");
      expect(JSON.stringify(summary), tool.name).not.toContain("sk_live_card");
    }
  });

  test("output schemas have no value field", () => {
    for (const tool of [
      agentTools.list_environment_variables,
      agentTools.create_environment_variable,
      agentTools.update_environment_variable,
    ]) {
      expect(JSON.stringify(z.toJSONSchema(tool.outputSchema))).not.toMatch(
        /"value"/,
      );
    }
  });
});
