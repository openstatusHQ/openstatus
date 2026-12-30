import { db } from "@openstatus/db";
import {
  maintenance,
  monitorIncidentTable,
  statusReport,
} from "@openstatus/db/src/schema";
import {
  createMonitor,
  createPage,
  createPageComponent,
  createTestWorkspace,
} from "@openstatus/db/src/test/factories";
import { describe, expect, test } from "vitest";

import { getPublicPageStatusInputs } from "../index.ts";

describe("getPublicPageStatusInputs", () => {
  test("null for a missing or non-public page", async () => {
    const { workspace } = await createTestWorkspace();
    const gated = await createPage(workspace.id, { accessType: "password" });

    expect(
      await getPublicPageStatusInputs({ slug: "no-such-page-slug" }),
    ).toBeNull();
    expect(await getPublicPageStatusInputs({ slug: gated.slug })).toBeNull();
  });

  test("keeps only unresolved reports and ongoing maintenances", async () => {
    const { workspace } = await createTestWorkspace();
    const page = await createPage(workspace.id, { accessType: "public" });
    const now = new Date("2026-06-01T12:00:00Z");

    await db
      .insert(statusReport)
      .values([
        {
          workspaceId: workspace.id,
          pageId: page.id,
          title: "open",
          status: "investigating",
        },
        {
          workspaceId: workspace.id,
          pageId: page.id,
          title: "done",
          status: "resolved",
        },
      ])
      .run();
    await db
      .insert(maintenance)
      .values([
        {
          workspaceId: workspace.id,
          pageId: page.id,
          title: "now",
          message: "",
          from: new Date("2026-06-01T11:00:00Z"),
          to: new Date("2026-06-01T13:00:00Z"),
        },
        {
          workspaceId: workspace.id,
          pageId: page.id,
          title: "earlier",
          message: "",
          from: new Date("2026-05-31T11:00:00Z"),
          to: new Date("2026-05-31T13:00:00Z"),
        },
        {
          workspaceId: workspace.id,
          pageId: page.id,
          title: "later",
          message: "",
          from: new Date("2026-06-02T11:00:00Z"),
          to: new Date("2026-06-02T13:00:00Z"),
        },
      ])
      .run();

    const inputs = await getPublicPageStatusInputs({ slug: page.slug, now });
    expect(inputs?.statusReports.map((r) => r.title)).toEqual(["open"]);
    expect(inputs?.maintenances.map((m) => m.title)).toEqual(["now"]);
    expect(inputs?.incidents).toEqual([]);
  });

  test("keeps only the open, unexcused incidents of active monitors", async () => {
    const { workspace } = await createTestWorkspace();
    const page = await createPage(workspace.id, { accessType: "public" });
    const [active, excused, paused] = await Promise.all([
      createMonitor(workspace.id, { active: true }),
      createMonitor(workspace.id, { active: true }),
      createMonitor(workspace.id, { active: false }),
    ]);
    for (const monitor of [active, excused, paused]) {
      await createPageComponent(workspace.id, page.id, {
        type: "monitor",
        monitorId: monitor.id,
      });
    }
    const incident = { workspaceId: workspace.id };
    await db
      .insert(monitorIncidentTable)
      .values([
        {
          ...incident,
          monitorId: active.id,
          title: "open",
          startedAt: new Date("2025-01-01T00:00:00Z"),
        },
        {
          ...incident,
          monitorId: active.id,
          title: "closed",
          startedAt: new Date("2026-05-31T00:00:00Z"),
          resolvedAt: new Date("2026-05-31T01:00:00Z"),
        },
        {
          ...incident,
          monitorId: excused.id,
          title: "excused",
          startedAt: new Date("2026-05-31T00:00:00Z"),
          excusedAt: new Date("2026-05-31T01:00:00Z"),
        },
        {
          ...incident,
          monitorId: paused.id,
          title: "paused monitor",
          startedAt: new Date("2026-05-31T00:00:00Z"),
        },
      ])
      .run();

    const inputs = await getPublicPageStatusInputs({ slug: page.slug });
    expect(inputs?.incidents.map((i) => i.title)).toEqual(["open"]);
  });

  test("drops a maintenance that ended earlier in the same second", async () => {
    const { workspace } = await createTestWorkspace();
    const page = await createPage(workspace.id, { accessType: "public" });
    const to = new Date("2026-06-01T12:00:00Z");
    await db
      .insert(maintenance)
      .values({
        workspaceId: workspace.id,
        pageId: page.id,
        title: "just ended",
        message: "",
        from: new Date("2026-06-01T11:00:00Z"),
        to,
      })
      .run();

    const at = async (now: Date) =>
      (await getPublicPageStatusInputs({ slug: page.slug, now }))?.maintenances
        .length;
    expect(await at(to)).toBe(1);
    expect(await at(new Date(to.getTime() + 500))).toBe(0);
  });
});
