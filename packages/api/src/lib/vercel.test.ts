import { db, eq } from "@openstatus/db";
import { page, workspaceDowngradeGrace } from "@openstatus/db/src/schema";
import {
  createPage,
  createTestWorkspace,
} from "@openstatus/db/src/test/factories";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { removeDomainFromVercelIfUnused } from "./vercel";

describe("removeDomainFromVercelIfUnused", () => {
  let vercel: ReturnType<typeof vi.spyOn>;
  let domain: string;

  beforeEach(() => {
    domain = `guard-${crypto.randomUUID()}.example.test`;
    vercel = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(Response.json({})));
  });

  afterEach(() => {
    vercel.mockRestore();
  });

  const deletes = () =>
    vercel.mock.calls.filter(([, init]) => init?.method === "DELETE");

  test("removes a domain nothing holds", async () => {
    await removeDomainFromVercelIfUnused(domain);
    expect(deletes()).toHaveLength(1);
  });

  test("keeps a domain another page holds", async () => {
    const { workspace } = await createTestWorkspace();
    await createPage(workspace.id, { customDomain: domain });

    expect(await removeDomainFromVercelIfUnused(domain)).toBeNull();
    expect(deletes()).toEqual([]);

    await db.delete(page).where(eq(page.workspaceId, workspace.id));
  });

  test("keeps a domain a workspace in its grace period is owed back", async () => {
    const { workspace } = await createTestWorkspace();
    await db.insert(workspaceDowngradeGrace).values({
      workspaceId: workspace.id,
      trimAt: new Date(Date.now() + 86_400_000),
      config: {
        previousPlan: "starter",
        customDomains: [{ pageId: 1, domain: domain.toUpperCase() }],
      },
    });

    expect(await removeDomainFromVercelIfUnused(domain)).toBeNull();
    expect(deletes()).toEqual([]);

    // the grace period is over: nothing is owed any more
    await db
      .delete(workspaceDowngradeGrace)
      .where(eq(workspaceDowngradeGrace.workspaceId, workspace.id));
    await removeDomainFromVercelIfUnused(domain);
    expect(deletes()).toHaveLength(1);
  });
});
