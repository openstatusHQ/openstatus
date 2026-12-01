import {
  monitor,
  monitorIncidentTable,
  page,
  pageComponent,
  slaPolicy,
} from "@openstatus/db/src/schema";
import { beforeAll, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  withTestTransaction,
} from "../../../test/helpers";
import { listPageSlaMonthReports } from "../month-report";

const HOUR = 3_600_000;
let workspaceId: number;

beforeAll(async () => {
  process.env.OPENSTATUS_FEATURES = "sla-policy";
  workspaceId = (await createWorkspaceFixture("team")).workspace.id;
});

test("reports the closed month of every page a policy applies to", async () => {
  await withTestTransaction(async (tx) => {
    const now = new Date();
    const lastMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10),
    );
    const policy = await tx
      .insert(slaPolicy)
      .values({
        workspaceId,
        name: "Enterprise",
        type: "page",
        target: 99_500,
        configuration: {},
      })
      .returning()
      .get();
    const insertPage = (slaPolicyId: number | null) =>
      tx
        .insert(page)
        .values({
          workspaceId,
          title: slaPolicyId ? "With policy" : "Without policy",
          description: "",
          slug: `sla-month-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          customDomain: "",
          slaPolicyId,
          createdAt: new Date(now.getTime() - 120 * 24 * HOUR),
        })
        .returning()
        .get();
    const covered = await insertPage(policy.id);
    await insertPage(null);
    const m = await tx
      .insert(monitor)
      .values({
        workspaceId,
        active: true,
        url: "https://example.com",
        name: "svc-sla-month",
        periodicity: "10m",
        regions: "ams",
        jobType: "http",
      })
      .returning()
      .get();
    await tx.insert(pageComponent).values({
      workspaceId,
      pageId: covered.id,
      name: "API",
      type: "monitor",
      monitorId: m.id,
    });
    await tx.insert(monitorIncidentTable).values({
      workspaceId,
      monitorId: m.id,
      startedAt: lastMonth,
      resolvedAt: new Date(lastMonth.getTime() + 2 * HOUR),
    });

    const reports = (await listPageSlaMonthReports({ db: tx, now })).filter(
      (r) => r.workspaceId === workspaceId,
    );
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      pageId: covered.id,
      month: lastMonth.toISOString().slice(0, 7),
      policyName: "Enterprise",
      target: 99_500,
      downtimeMs: 2 * HOUR,
      met: true,
    });
    expect(reports[0].to.length).toBeGreaterThan(0);
  });
});
