import { db, eq } from "@openstatus/db";
import {
  maintenance,
  maintenanceUpdate,
  maintenancesToPageComponents,
  outbox,
  page,
  pageComponent,
  pageSubscriber,
  workspace,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { pageUpdateSubjectKey } from "@openstatus/services/page-update/kinds";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, test, type Mock } from "vitest";

import { app } from "../../../../../index";

const subscriptionSpies = (globalThis as Record<string, unknown>)
  .__subscriptionSpies as {
  dispatchStatusReportUpdate: Mock;
  dispatchMaintenanceUpdate: Mock;
};

/**
 * Helper to make ConnectRPC requests using the Connect protocol (JSON).
 * Connect uses POST with JSON body at /rpc/<service>/<method>
 */
async function connectRequest(
  method: string,
  body: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  return app.request(
    `/rpc/openstatus.maintenance.v1.MaintenanceService/${method}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    },
  );
}

const TEST_PREFIX = "rpc-maintenance-test";
// Scoped to a dedicated workspace+page so parallel suites mutating the
// shared seed workspace 1 / page 1 can't delete our fixtures mid-run.
// dev/test `validateKey` maps `x-openstatus-key` to the workspace id.
const WORKSPACE_LIMITS =
  '{"monitors":50,"synthetic-checks":150000,"periodicity":["30s","1m","5m","10m","30m","1h"],"multi-region":true,"max-regions":35,"data-retention":"24 months","status-pages":20,"maintenance":true,"status-subscribers":true,"custom-domain":true,"password-protection":true,"email-domain-protection":true,"white-label":true,"notifications":true,"sms":true,"pagerduty":true,"notification-channels":50,"members":"Unlimited","audit-log":true}';
let testWorkspaceId: number;
let authKey: string;
let testPageId: number;
let testPageComponentId: number;
let testMaintenanceId: number;
let testMaintenanceToDeleteId: number;
let testMaintenanceToUpdateId: number;
let testMaintenanceForNotifyId: number;
let testSubscriberId: number;
// For mixed-page validation tests
let testPage2Id: number;
let testPage2ComponentId: number;

// A second, free-plan workspace: used both for cross-workspace isolation
// assertions and for the plan-limit rejections. Private to this suite because
// sibling suites assert the seeded free workspace owns nothing.
let OTHER_WORKSPACE_ID: number;

beforeAll(async () => {
  OTHER_WORKSPACE_ID = (await createTestWorkspace({ plan: "free" })).workspace
    .id;
  const ws = await db
    .insert(workspace)
    .values({
      slug: `${TEST_PREFIX}-ws-${nanoid(8)}`,
      name: `${TEST_PREFIX}-workspace`,
      plan: "team",
      limits: WORKSPACE_LIMITS,
    })
    .returning()
    .get();
  testWorkspaceId = ws.id;
  authKey = String(testWorkspaceId);

  // Primary page for the suite (replaces shared seed page 1).
  const mainPage = await db
    .insert(page)
    .values({
      workspaceId: testWorkspaceId,
      title: `${TEST_PREFIX}-page`,
      slug: `${TEST_PREFIX}-page-slug-${nanoid(8)}`,
      description: "Primary test page for maintenance tests",
      customDomain: "",
    })
    .returning()
    .get();
  testPageId = mainPage.id;

  // Create a test page component on the suite's page
  const component = await db
    .insert(pageComponent)
    .values({
      workspaceId: testWorkspaceId,
      pageId: testPageId,
      type: "static",
      name: `${TEST_PREFIX}-component`,
      description: "Test component for maintenance tests",
      order: 100,
    })
    .returning()
    .get();
  testPageComponentId = component.id;

  // Create a second page and component for mixed-page validation tests
  const page2 = await db
    .insert(page)
    .values({
      workspaceId: testWorkspaceId,
      title: `${TEST_PREFIX}-page-2`,
      slug: `${TEST_PREFIX}-page-2-slug-${nanoid(8)}`,
      description: "Second test page for mixed-page tests",
      customDomain: "",
    })
    .returning()
    .get();
  testPage2Id = page2.id;

  const component2 = await db
    .insert(pageComponent)
    .values({
      workspaceId: testWorkspaceId,
      pageId: testPage2Id,
      type: "static",
      name: `${TEST_PREFIX}-component-2`,
      description: "Test component on page 2",
      order: 100,
    })
    .returning()
    .get();
  testPage2ComponentId = component2.id;

  // Create test maintenance
  const maintenanceRecord = await db
    .insert(maintenance)
    .values({
      workspaceId: testWorkspaceId,
      pageId: testPageId,
      title: `${TEST_PREFIX}-main`,
      message: "Test maintenance message",
      from: new Date(Date.now() + 24 * 60 * 60 * 1000), // 1 day from now
      to: new Date(Date.now() + 25 * 60 * 60 * 1000), // 25 hours from now
    })
    .returning()
    .get();
  testMaintenanceId = maintenanceRecord.id;
  await db
    .insert(maintenanceUpdate)
    .values({
      maintenanceId: maintenanceRecord.id,
      message: "Test maintenance message",
      date: new Date(),
    })
    .run();

  // Create page component association
  await db.insert(maintenancesToPageComponents).values({
    maintenanceId: maintenanceRecord.id,
    pageComponentId: testPageComponentId,
  });

  // Create maintenance to delete
  const deleteRecord = await db
    .insert(maintenance)
    .values({
      workspaceId: testWorkspaceId,
      pageId: testPageId,
      title: `${TEST_PREFIX}-to-delete`,
      message: "Maintenance to delete",
      from: new Date(Date.now() + 48 * 60 * 60 * 1000),
      to: new Date(Date.now() + 49 * 60 * 60 * 1000),
    })
    .returning()
    .get();
  testMaintenanceToDeleteId = deleteRecord.id;
  await db
    .insert(maintenanceUpdate)
    .values({
      maintenanceId: deleteRecord.id,
      message: "Maintenance to delete",
      date: new Date(),
    })
    .run();

  // Create maintenance to update
  const updateRecord = await db
    .insert(maintenance)
    .values({
      workspaceId: testWorkspaceId,
      pageId: testPageId,
      title: `${TEST_PREFIX}-to-update`,
      message: "Maintenance to update",
      from: new Date(Date.now() + 72 * 60 * 60 * 1000),
      to: new Date(Date.now() + 73 * 60 * 60 * 1000),
    })
    .returning()
    .get();
  testMaintenanceToUpdateId = updateRecord.id;
  await db
    .insert(maintenanceUpdate)
    .values({
      maintenanceId: updateRecord.id,
      message: "Maintenance to update",
      date: new Date(),
    })
    .run();

  await db.insert(maintenancesToPageComponents).values({
    maintenanceId: updateRecord.id,
    pageComponentId: testPageComponentId,
  });

  // Create maintenance for notify tests
  const notifyRecord = await db
    .insert(maintenance)
    .values({
      workspaceId: testWorkspaceId,
      pageId: testPageId,
      title: `${TEST_PREFIX}-for-notify`,
      message: "Maintenance for notify tests",
      from: new Date(Date.now() + 96 * 60 * 60 * 1000),
      to: new Date(Date.now() + 97 * 60 * 60 * 1000),
    })
    .returning()
    .get();
  testMaintenanceForNotifyId = notifyRecord.id;

  await db.insert(maintenancesToPageComponents).values({
    maintenanceId: notifyRecord.id,
    pageComponentId: testPageComponentId,
  });

  // Create a verified subscriber for notification tests
  const subscriber = await db
    .insert(pageSubscriber)
    .values({
      pageId: testPageId,
      email: `${TEST_PREFIX}@example.com`,
      token: `${TEST_PREFIX}-token`,
      acceptedAt: new Date(),
    })
    .returning()
    .get();
  testSubscriberId = subscriber.id;
});

afterAll(async () => {
  // Clean up subscriber first (only if it was created)
  if (testSubscriberId) {
    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, testSubscriberId));
  }

  // Clean up associations
  await db
    .delete(maintenancesToPageComponents)
    .where(eq(maintenancesToPageComponents.maintenanceId, testMaintenanceId));
  await db
    .delete(maintenancesToPageComponents)
    .where(
      eq(maintenancesToPageComponents.maintenanceId, testMaintenanceToUpdateId),
    );
  await db
    .delete(maintenancesToPageComponents)
    .where(
      eq(
        maintenancesToPageComponents.maintenanceId,
        testMaintenanceForNotifyId,
      ),
    );

  // Clean up maintenances
  await db
    .delete(maintenance)
    .where(eq(maintenance.title, `${TEST_PREFIX}-main`));
  await db
    .delete(maintenance)
    .where(eq(maintenance.title, `${TEST_PREFIX}-to-delete`));
  await db
    .delete(maintenance)
    .where(eq(maintenance.title, `${TEST_PREFIX}-to-update`));
  await db
    .delete(maintenance)
    .where(eq(maintenance.title, `${TEST_PREFIX}-for-notify`));

  // Clean up page component
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component`));

  // Clean up second page component and page (for mixed-page tests)
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component-2`));
  await db.delete(page).where(eq(page.title, `${TEST_PREFIX}-page-2`));

  // Tear down the dedicated page + workspace last (FK order).
  if (testPageId) {
    await db.delete(page).where(eq(page.id, testPageId));
  }
  if (testWorkspaceId) {
    // webhook fan-out rows reference the workspace without a cascade
    await db.delete(outbox).where(eq(outbox.workspaceId, testWorkspaceId));
    await db.delete(workspace).where(eq(workspace.id, testWorkspaceId));
  }
});

describe("MaintenanceService.CreateMaintenance", () => {
  test("creates a new maintenance", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-created`,
        message: "Scheduled maintenance for system upgrade.",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPageId),
        pageComponentIds: [String(testPageComponentId)],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("maintenance");
    expect(data.maintenance.title).toBe(`${TEST_PREFIX}-created`);
    expect(data.maintenance.message).toBe(
      "Scheduled maintenance for system upgrade.",
    );
    expect(data.maintenance.pageComponentIds).toContain(
      String(testPageComponentId),
    );

    // Clean up
    await db
      .delete(maintenancesToPageComponents)
      .where(
        eq(
          maintenancesToPageComponents.maintenanceId,
          Number(data.maintenance.id),
        ),
      );
    await db
      .delete(maintenance)
      .where(eq(maintenance.id, Number(data.maintenance.id)));
  });

  test("returns 401 when no auth key provided", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest("CreateMaintenance", {
      title: "Unauthorized test",
      message: "Test message",
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      pageId: String(testPageId),
      pageComponentIds: [String(testPageComponentId)],
    });

    expect(res.status).toBe(401);
  });

  test("returns error for invalid page component ID", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: "Invalid component test",
        message: "Test message",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPageId),
        pageComponentIds: ["99999"],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(404);
  });

  test("rejects page component ids that are not plain decimal digits", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    for (const id of ["1e3", "0x10", "1.5", ""]) {
      const res = await connectRequest(
        "CreateMaintenance",
        {
          title: "Malformed component id",
          message: "Test message",
          from: fromDate.toISOString(),
          to: toDate.toISOString(),
          pageId: String(testPageId),
          pageComponentIds: [id],
        },
        { "x-openstatus-key": authKey },
      );
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("invalid_argument");
    }
  });

  test("returns error when page components are from different pages", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-mixed-pages`,
        message: "Test message",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPageId),
        pageComponentIds: [
          String(testPageComponentId),
          String(testPage2ComponentId),
        ],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain(
      "All page components must belong to the same page",
    );
  });

  test("returns error when pageId does not match components page", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-pageid-mismatch`,
        message: "Test pageId mismatch with components.",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPageId), // This doesn't match testPage2ComponentId's page
        pageComponentIds: [String(testPage2ComponentId)],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    // Service throws `ConflictError("Selected components belong to page
    // X, which does not match the maintenance's page Y.")` — wording
    // shifted during the services migration; loosened to the stable
    // fragment.
    expect(data.message).toContain("does not match");
  });

  test("creates maintenance when pageId matches component page", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-matching-pageid`,
        message: "Test with matching pageId and components.",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPage2Id), // Matching the component's page
        pageComponentIds: [String(testPage2ComponentId)],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("maintenance");
    expect(data.maintenance.pageComponentIds).toContain(
      String(testPage2ComponentId),
    );

    // Verify the pageId was set correctly
    const createdRecord = await db
      .select()
      .from(maintenance)
      .where(eq(maintenance.id, Number(data.maintenance.id)))
      .get();
    expect(createdRecord?.pageId).toBe(testPage2Id);

    // Clean up
    await db
      .delete(maintenancesToPageComponents)
      .where(
        eq(
          maintenancesToPageComponents.maintenanceId,
          Number(data.maintenance.id),
        ),
      );
    await db
      .delete(maintenance)
      .where(eq(maintenance.id, Number(data.maintenance.id)));
  });

  test("creates maintenance with empty pageComponentIds", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-no-components`,
        message: "Maintenance without components.",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPageId),
        pageComponentIds: [],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("maintenance");
    expect(data.maintenance.title).toBe(`${TEST_PREFIX}-no-components`);
    const pageComponentIds = data.maintenance.pageComponentIds ?? [];
    expect(pageComponentIds).toHaveLength(0);

    // Clean up
    await db
      .delete(maintenance)
      .where(eq(maintenance.id, Number(data.maintenance.id)));
  });

  test("creates maintenance with notify=true", async () => {
    subscriptionSpies.dispatchMaintenanceUpdate.mockClear();

    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-with-notify`,
        message: "Notifying subscribers about this maintenance.",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPageId),
        pageComponentIds: [String(testPageComponentId)],
        notify: true,
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("maintenance");
    expect(data.maintenance.title).toBe(`${TEST_PREFIX}-with-notify`);

    // queued on the outbox for the announcement (the first update), not
    // dispatched inline
    const updateId = Number(data.maintenance.updates[0].id);
    const update = await db
      .select({ createdAt: maintenanceUpdate.createdAt })
      .from(maintenanceUpdate)
      .where(eq(maintenanceUpdate.id, updateId))
      .get();
    if (!update) throw new Error("update not found");
    const subject = eq(
      outbox.subjectKey,
      pageUpdateSubjectKey("maintenance_update", updateId, update.createdAt),
    );
    const rows = await db.select().from(outbox).where(subject).all();
    await db.delete(outbox).where(subject);
    expect(rows.map((r) => r.kind)).toEqual(["page_update.fanout"]);
    expect(subscriptionSpies.dispatchMaintenanceUpdate).not.toHaveBeenCalled();

    // Clean up
    await db
      .delete(maintenancesToPageComponents)
      .where(
        eq(
          maintenancesToPageComponents.maintenanceId,
          Number(data.maintenance.id),
        ),
      );
    await db
      .delete(maintenance)
      .where(eq(maintenance.id, Number(data.maintenance.id)));
  });

  test("creates maintenance with notify=false (default)", async () => {
    subscriptionSpies.dispatchMaintenanceUpdate.mockClear();

    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-no-notify`,
        message: "No notification for this one.",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPageId),
        pageComponentIds: [],
        notify: false,
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("maintenance");
    expect(data.maintenance.title).toBe(`${TEST_PREFIX}-no-notify`);

    // Verify dispatcher was NOT called
    expect(subscriptionSpies.dispatchMaintenanceUpdate).not.toHaveBeenCalled();

    // Clean up
    await db
      .delete(maintenance)
      .where(eq(maintenance.id, Number(data.maintenance.id)));
  });

  test("returns error for invalid date format", async () => {
    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-invalid-date`,
        message: "Test with invalid date.",
        from: "not-a-valid-date",
        to: new Date(
          Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000,
        ).toISOString(),
        pageId: String(testPageId),
        pageComponentIds: [],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("from: value does not match regex pattern");
  });

  test("returns error when from date is after to date", async () => {
    const fromDate = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000); // 8 days from now
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days from now (before from)

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-invalid-range`,
        message: "Test with invalid date range.",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: String(testPageId),
        pageComponentIds: [],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("End date must be after start date");
  });

  test("returns error for non-existent page", async () => {
    const fromDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const toDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600000);

    const res = await connectRequest(
      "CreateMaintenance",
      {
        title: `${TEST_PREFIX}-invalid-page`,
        message: "Test with non-existent page.",
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        pageId: "99999",
        pageComponentIds: [],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(404);
    const data = await res.json();
    // Service throws `NotFoundError("page", id)` → `"page <id> not found"`
    // (lowercase `page`). Pre-migration handler emitted
    // `"Page not found"`; assertion loosened to `"not found"` to cover
    // both.
    expect(data.message).toContain("not found");
  });
});

describe("MaintenanceService.GetMaintenance", () => {
  test("returns maintenance with page components", async () => {
    const res = await connectRequest(
      "GetMaintenance",
      { id: String(testMaintenanceId) },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("maintenance");
    expect(data.maintenance.id).toBe(String(testMaintenanceId));
    expect(data.maintenance.title).toBe(`${TEST_PREFIX}-main`);
    expect(data.maintenance.pageComponentIds).toContain(
      String(testPageComponentId),
    );
    expect(data.maintenance).toHaveProperty("createdAt");
    expect(data.maintenance).toHaveProperty("updatedAt");
    expect(data.maintenance).toHaveProperty("from");
    expect(data.maintenance).toHaveProperty("to");
    expect(Array.isArray(data.maintenance.updates)).toBe(true);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetMaintenance", {
      id: String(testMaintenanceId),
    });

    expect(res.status).toBe(401);
  });

  test("rejects ids that are not plain decimal digits", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [
      ["GetMaintenance", { id: "1e3" }],
      [
        "CreateMaintenance",
        {
          title: "x",
          message: "x",
          from: "2026-10-09T00:00:00Z",
          to: "2026-10-10T00:00:00Z",
          pageId: "1e3",
          pageComponentIds: [],
        },
      ],
      ["ListMaintenances", { pageId: "0x10" }],
      ["DeleteMaintenance", { id: "0x10" }],
      ["AddMaintenanceUpdate", { maintenanceId: "1.5", message: "x" }],
      ["UpdateMaintenanceUpdate", { id: "1e3", message: "x" }],
      ["DeleteMaintenanceUpdate", { id: "0x10" }],
    ];
    for (const [method, body] of calls) {
      const res = await connectRequest(method, body, {
        "x-openstatus-key": authKey,
      });
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("invalid_argument");
    }
  });

  test("returns 404 for non-existent maintenance", async () => {
    const res = await connectRequest(
      "GetMaintenance",
      { id: "99999" },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(404);
  });

  test("returns 404 for maintenance in different workspace", async () => {
    // Create maintenance in workspace 2
    const otherRecord = await db
      .insert(maintenance)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace`,
        message: "Other workspace maintenance",
        from: new Date(Date.now() + 24 * 60 * 60 * 1000),
        to: new Date(Date.now() + 25 * 60 * 60 * 1000),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetMaintenance",
        { id: String(otherRecord.id) },
        { "x-openstatus-key": authKey },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(maintenance).where(eq(maintenance.id, otherRecord.id));
    }
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "GetMaintenance",
      { id: "" },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when ID is whitespace only", async () => {
    const res = await connectRequest(
      "GetMaintenance",
      { id: "   " },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
  });
});

describe("MaintenanceService maintenance update CRUD", () => {
  test("adds, updates, and deletes timeline entries", async () => {
    const first = await connectRequest(
      "AddMaintenanceUpdate",
      {
        maintenanceId: String(testMaintenanceId),
        message: "First timeline entry",
        notify: false,
      },
      { "x-openstatus-key": authKey },
    );
    expect(first.status).toBe(200);

    const second = await connectRequest(
      "AddMaintenanceUpdate",
      {
        maintenanceId: String(testMaintenanceId),
        message: "Second timeline entry",
        notify: false,
      },
      { "x-openstatus-key": authKey },
    );
    expect(second.status).toBe(200);
    const created = await second.json();

    const updated = await connectRequest(
      "UpdateMaintenanceUpdate",
      {
        id: created.maintenanceUpdate.id,
        message: "Corrected timeline entry",
      },
      { "x-openstatus-key": authKey },
    );
    expect(updated.status).toBe(200);
    expect((await updated.json()).maintenanceUpdate.message).toBe(
      "Corrected timeline entry",
    );

    const deleted = await connectRequest(
      "DeleteMaintenanceUpdate",
      { id: created.maintenanceUpdate.id },
      { "x-openstatus-key": authKey },
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ success: true });

    const firstDeleted = await connectRequest(
      "DeleteMaintenanceUpdate",
      { id: (await first.json()).maintenanceUpdate.id },
      { "x-openstatus-key": authKey },
    );
    expect(firstDeleted.status).toBe(200);
  });

  test("refuses to delete the last update", async () => {
    const full = await connectRequest(
      "GetMaintenance",
      { id: String(testMaintenanceId) },
      { "x-openstatus-key": authKey },
    );
    const { updates } = (await full.json()).maintenance;
    expect(updates).toHaveLength(1);

    const res = await connectRequest(
      "DeleteMaintenanceUpdate",
      { id: updates[0].id },
      { "x-openstatus-key": authKey },
    );
    expect(res.status).toBe(400);
    expect((await res.json()).message).toContain("at least one update");
  });

  test("scopes update mutations to the authenticated workspace", async () => {
    const otherMaintenance = await db
      .insert(maintenance)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-update`,
        message: "Other",
        from: new Date(Date.now() + 1000),
        to: new Date(Date.now() + 2000),
      })
      .returning()
      .get();
    try {
      const res = await connectRequest(
        "AddMaintenanceUpdate",
        {
          maintenanceId: String(otherMaintenance.id),
          message: "Not allowed",
        },
        { "x-openstatus-key": authKey },
      );
      expect(res.status).toBe(404);
    } finally {
      await db
        .delete(maintenance)
        .where(eq(maintenance.id, otherMaintenance.id));
    }
  });
});

describe("MaintenanceService.ListMaintenances", () => {
  test("returns maintenances for authenticated workspace", async () => {
    const res = await connectRequest(
      "ListMaintenances",
      {},
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("maintenances");
    expect(Array.isArray(data.maintenances)).toBe(true);
    expect(data).toHaveProperty("totalSize");
  });

  test("returns maintenances with correct structure (summary)", async () => {
    const res = await connectRequest(
      "ListMaintenances",
      { limit: 100 },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const record = data.maintenances?.find(
      (m: { id: string }) => m.id === String(testMaintenanceId),
    );

    expect(record).toBeDefined();
    expect(record.title).toBe(`${TEST_PREFIX}-main`);
    expect(record.pageComponentIds).toBeDefined();
    expect(record.createdAt).toBeDefined();
    expect(record.updatedAt).toBeDefined();
    expect(record.from).toBeDefined();
    expect(record.to).toBeDefined();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("ListMaintenances", {});

    expect(res.status).toBe(401);
  });

  test("respects limit parameter", async () => {
    const res = await connectRequest(
      "ListMaintenances",
      { limit: 1 },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.maintenances?.length || 0).toBeLessThanOrEqual(1);
  });

  test("respects offset parameter", async () => {
    // Get total count first
    const res1 = await connectRequest(
      "ListMaintenances",
      {},
      { "x-openstatus-key": authKey },
    );
    const data1 = await res1.json();
    const totalSize = data1.totalSize;

    if (totalSize > 1) {
      // Get first page
      const res2 = await connectRequest(
        "ListMaintenances",
        { limit: 1, offset: 0 },
        { "x-openstatus-key": authKey },
      );
      const data2 = await res2.json();

      // Get second page
      const res3 = await connectRequest(
        "ListMaintenances",
        { limit: 1, offset: 1 },
        { "x-openstatus-key": authKey },
      );
      const data3 = await res3.json();

      // Should have different maintenances
      if (data2.maintenances?.length > 0 && data3.maintenances?.length > 0) {
        expect(data2.maintenances[0].id).not.toBe(data3.maintenances[0].id);
      }
    }
  });

  test("filters by page_id", async () => {
    const res = await connectRequest(
      "ListMaintenances",
      { pageId: String(testPageId) },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // All returned maintenances should belong to the filtered page
    for (const record of data.maintenances || []) {
      expect(record.pageId).toBe(String(testPageId));
    }
  });

  test("only returns maintenances for authenticated workspace", async () => {
    // Create maintenance in workspace 2
    const otherRecord = await db
      .insert(maintenance)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-list`,
        message: "Other workspace maintenance",
        from: new Date(Date.now() + 24 * 60 * 60 * 1000),
        to: new Date(Date.now() + 25 * 60 * 60 * 1000),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "ListMaintenances",
        { limit: 100 },
        { "x-openstatus-key": authKey },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      const recordIds = (data.maintenances || []).map(
        (m: { id: string }) => m.id,
      );

      expect(recordIds).not.toContain(String(otherRecord.id));
    } finally {
      await db.delete(maintenance).where(eq(maintenance.id, otherRecord.id));
    }
  });
});

describe("MaintenanceService.UpdateMaintenance", () => {
  test("updates maintenance title", async () => {
    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        title: `${TEST_PREFIX}-updated-title`,
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("maintenance");
    expect(data.maintenance.title).toBe(`${TEST_PREFIX}-updated-title`);

    // Restore original title
    await db
      .update(maintenance)
      .set({ title: `${TEST_PREFIX}-to-update` })
      .where(eq(maintenance.id, testMaintenanceToUpdateId));
  });

  test("updates maintenance message", async () => {
    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        message: "Updated maintenance message",
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.maintenance.message).toBe("Updated maintenance message");
    // rewrites the newest update instead of appending one
    expect(
      data.maintenance.updates.map((u: { message: string }) => u.message),
    ).toEqual(["Updated maintenance message"]);

    // Restore original message
    await db
      .update(maintenanceUpdate)
      .set({ message: "Maintenance to update" })
      .where(eq(maintenanceUpdate.maintenanceId, testMaintenanceToUpdateId));
  });

  test("updates page component associations", async () => {
    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        pageComponentIds: [String(testPageComponentId)],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.maintenance.pageComponentIds).toContain(
      String(testPageComponentId),
    );
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateMaintenance", {
      id: String(testMaintenanceToUpdateId),
      title: "Unauthorized update",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent maintenance", async () => {
    const res = await connectRequest(
      "UpdateMaintenance",
      { id: "99999", title: "Non-existent update" },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "UpdateMaintenance",
      { id: "", title: "Empty ID update" },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when ID is whitespace only", async () => {
    const res = await connectRequest(
      "UpdateMaintenance",
      { id: "   ", title: "Whitespace ID update" },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for maintenance in different workspace", async () => {
    // Create maintenance in workspace 2
    const otherRecord = await db
      .insert(maintenance)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-update`,
        message: "Other workspace maintenance",
        from: new Date(Date.now() + 24 * 60 * 60 * 1000),
        to: new Date(Date.now() + 25 * 60 * 60 * 1000),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "UpdateMaintenance",
        { id: String(otherRecord.id), title: "Should not update" },
        { "x-openstatus-key": authKey },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(maintenance).where(eq(maintenance.id, otherRecord.id));
    }
  });

  test("returns error for invalid page component ID on update", async () => {
    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        pageComponentIds: ["99999"],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when updating with components from different pages", async () => {
    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        pageComponentIds: [
          String(testPageComponentId),
          String(testPage2ComponentId),
        ],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain(
      "All page components must belong to the same page",
    );
  });

  test("validates date range on update", async () => {
    // Try to update with from > to
    const record = await db
      .select()
      .from(maintenance)
      .where(eq(maintenance.id, testMaintenanceToUpdateId))
      .get();

    const newFrom = new Date(record?.to?.getTime() ?? Date.now() + 86400000);

    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        from: newFrom.toISOString(),
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("End date must be after start date");
  });

  test("title-only update preserves component associations and pageId", async () => {
    const beforeAssociations = await db
      .select()
      .from(maintenancesToPageComponents)
      .where(
        eq(
          maintenancesToPageComponents.maintenanceId,
          testMaintenanceToUpdateId,
        ),
      )
      .all();
    const beforeRecord = await db
      .select()
      .from(maintenance)
      .where(eq(maintenance.id, testMaintenanceToUpdateId))
      .get();

    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        title: `${TEST_PREFIX}-title-only`,
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const afterAssociations = await db
      .select()
      .from(maintenancesToPageComponents)
      .where(
        eq(
          maintenancesToPageComponents.maintenanceId,
          testMaintenanceToUpdateId,
        ),
      )
      .all();
    const afterRecord = await db
      .select()
      .from(maintenance)
      .where(eq(maintenance.id, testMaintenanceToUpdateId))
      .get();

    expect(afterAssociations).toEqual(beforeAssociations);
    expect(afterRecord?.pageId).toBe(beforeRecord?.pageId);

    // Restore title
    await db
      .update(maintenance)
      .set({ title: `${TEST_PREFIX}-to-update` })
      .where(eq(maintenance.id, testMaintenanceToUpdateId));
  });

  test("pageComponentIds ignored when updatePageComponentIds is not set", async () => {
    const beforeAssociations = await db
      .select()
      .from(maintenancesToPageComponents)
      .where(
        eq(
          maintenancesToPageComponents.maintenanceId,
          testMaintenanceToUpdateId,
        ),
      )
      .all();

    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        pageComponentIds: ["99999"],
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const afterAssociations = await db
      .select()
      .from(maintenancesToPageComponents)
      .where(
        eq(
          maintenancesToPageComponents.maintenanceId,
          testMaintenanceToUpdateId,
        ),
      )
      .all();

    expect(afterAssociations).toEqual(beforeAssociations);
  });

  test("deprecated pageId field is ignored on update", async () => {
    const beforeRecord = await db
      .select()
      .from(maintenance)
      .where(eq(maintenance.id, testMaintenanceToUpdateId))
      .get();

    const res = await connectRequest(
      "UpdateMaintenance",
      {
        id: String(testMaintenanceToUpdateId),
        pageId: "999",
      },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const afterRecord = await db
      .select()
      .from(maintenance)
      .where(eq(maintenance.id, testMaintenanceToUpdateId))
      .get();

    expect(afterRecord?.pageId).toBe(beforeRecord?.pageId);
  });

  test("keeps pageId when removing all components", async () => {
    const tempRecord = await db
      .insert(maintenance)
      .values({
        workspaceId: testWorkspaceId,
        pageId: testPageId,
        title: `${TEST_PREFIX}-clear-pageid`,
        message: "Temp maintenance for clear test",
        from: new Date(Date.now() + 24 * 60 * 60 * 1000),
        to: new Date(Date.now() + 25 * 60 * 60 * 1000),
      })
      .returning()
      .get();

    await db.insert(maintenancesToPageComponents).values({
      maintenanceId: tempRecord.id,
      pageComponentId: testPageComponentId,
    });

    try {
      const res = await connectRequest(
        "UpdateMaintenance",
        {
          id: String(tempRecord.id),
          pageComponentIds: [],
          updatePageComponentIds: true,
        },
        { "x-openstatus-key": authKey },
      );

      expect(res.status).toBe(200);

      const afterRecord = await db
        .select()
        .from(maintenance)
        .where(eq(maintenance.id, tempRecord.id))
        .get();
      expect(afterRecord?.pageId).toBe(testPageId);

      const afterAssociations = await db
        .select()
        .from(maintenancesToPageComponents)
        .where(eq(maintenancesToPageComponents.maintenanceId, tempRecord.id))
        .all();
      expect(afterAssociations).toHaveLength(0);
    } finally {
      await db
        .delete(maintenancesToPageComponents)
        .where(eq(maintenancesToPageComponents.maintenanceId, tempRecord.id));
      await db.delete(maintenance).where(eq(maintenance.id, tempRecord.id));
    }
  });
});

describe("MaintenanceService.DeleteMaintenance", () => {
  test("successfully deletes existing maintenance", async () => {
    const res = await connectRequest(
      "DeleteMaintenance",
      { id: String(testMaintenanceToDeleteId) },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Verify it's deleted
    const deleted = await db
      .select()
      .from(maintenance)
      .where(eq(maintenance.id, testMaintenanceToDeleteId))
      .get();
    expect(deleted).toBeUndefined();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("DeleteMaintenance", { id: "1" });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent maintenance", async () => {
    const res = await connectRequest(
      "DeleteMaintenance",
      { id: "99999" },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "DeleteMaintenance",
      { id: "" },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when ID is whitespace only", async () => {
    const res = await connectRequest(
      "DeleteMaintenance",
      { id: "   " },
      { "x-openstatus-key": authKey },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for maintenance in different workspace", async () => {
    // Create maintenance in workspace 2
    const otherRecord = await db
      .insert(maintenance)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-delete`,
        message: "Other workspace maintenance",
        from: new Date(Date.now() + 24 * 60 * 60 * 1000),
        to: new Date(Date.now() + 25 * 60 * 60 * 1000),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "DeleteMaintenance",
        { id: String(otherRecord.id) },
        { "x-openstatus-key": authKey },
      );

      expect(res.status).toBe(404);

      // Verify it wasn't deleted
      const stillExists = await db
        .select()
        .from(maintenance)
        .where(eq(maintenance.id, otherRecord.id))
        .get();
      expect(stillExists).toBeDefined();
    } finally {
      await db.delete(maintenance).where(eq(maintenance.id, otherRecord.id));
    }
  });
});
