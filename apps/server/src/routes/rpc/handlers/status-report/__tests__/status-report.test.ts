import { db, eq } from "@openstatus/db";
import {
  outbox,
  page,
  pageComponent,
  pageSubscriber,
  statusReport,
  statusReportUpdate,
  statusReportUpdateToPageComponents,
  statusReportsToPageComponents,
  workspace,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { createWorkspace } from "@openstatus/db/src/test/factories";
import {
  PageComponentImpact,
  StatusReportStatus,
} from "@openstatus/proto/status_report/v1";
import { pageUpdateSubjectKey } from "@openstatus/services/page-update/kinds";
import { afterAll, beforeAll, describe, expect, test, type Mock } from "vitest";

import { app } from "../../../../../index";
import {
  dbImpactToProto,
  protoImpactToDb,
  protoStatusToDb,
} from "../converters";

/** Reads and removes the fan-out rows of an update. Workspace 1 is on the `subscriber-outbox` list. */
async function takeFanoutRows(updateId: number) {
  const update = await db
    .select({ createdAt: statusReportUpdate.createdAt })
    .from(statusReportUpdate)
    .where(eq(statusReportUpdate.id, updateId))
    .get();
  if (!update) throw new Error("update not found");
  // the key of this update only: ids are reused
  const subject = eq(
    outbox.subjectKey,
    pageUpdateSubjectKey("status_report_update", updateId, update.createdAt),
  );
  const rows = await db.select().from(outbox).where(subject).all();
  await db.delete(outbox).where(subject);
  return rows;
}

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
    `/rpc/openstatus.status_report.v1.StatusReportService/${method}`,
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

const TEST_PREFIX = "rpc-status-report-test";
let testPageComponentId: number;
let testStatusReportId: number;
let testStatusReportToDeleteId: number;
let testStatusReportToUpdateId: number;
let testStatusReportForNotifyId: number;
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
  // Clean up any existing test data
  await db
    .delete(statusReport)
    .where(eq(statusReport.title, `${TEST_PREFIX}-main`));
  await db
    .delete(statusReport)
    .where(eq(statusReport.title, `${TEST_PREFIX}-to-delete`));
  await db
    .delete(statusReport)
    .where(eq(statusReport.title, `${TEST_PREFIX}-to-update`));
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component`));

  // Create a test page component (using existing page 1 from seed)
  const component = await db
    .insert(pageComponent)
    .values({
      workspaceId: 1,
      pageId: 1,
      type: "static",
      name: `${TEST_PREFIX}-component`,
      description: "Test component for status report tests",
      order: 100,
    })
    .returning()
    .get();
  testPageComponentId = component.id;

  // Create a second page and component for mixed-page validation tests
  const page2 = await db
    .insert(page)
    .values({
      workspaceId: 1,
      title: `${TEST_PREFIX}-page-2`,
      slug: `${TEST_PREFIX}-page-2-slug`,
      description: "Second test page for mixed-page tests",
      customDomain: "",
    })
    .returning()
    .get();
  testPage2Id = page2.id;

  const component2 = await db
    .insert(pageComponent)
    .values({
      workspaceId: 1,
      pageId: testPage2Id,
      type: "static",
      name: `${TEST_PREFIX}-component-2`,
      description: "Test component on page 2",
      order: 100,
    })
    .returning()
    .get();
  testPage2ComponentId = component2.id;

  // Create test status report
  const report = await db
    .insert(statusReport)
    .values({
      workspaceId: 1,
      pageId: 1,
      title: `${TEST_PREFIX}-main`,
      status: "investigating",
    })
    .returning()
    .get();
  testStatusReportId = report.id;

  // Create page component association
  await db.insert(statusReportsToPageComponents).values({
    statusReportId: report.id,
    pageComponentId: testPageComponentId,
  });

  // Create status report updates
  await db.insert(statusReportUpdate).values([
    {
      statusReportId: report.id,
      status: "investigating",
      date: new Date(Date.now() - 60 * 60 * 1000), // 1 hour ago
      message: "We are investigating the issue.",
    },
    {
      statusReportId: report.id,
      status: "identified",
      date: new Date(Date.now() - 30 * 60 * 1000), // 30 min ago
      message: "We have identified the root cause.",
    },
  ]);

  // Create status report to delete
  const deleteReport = await db
    .insert(statusReport)
    .values({
      workspaceId: 1,
      pageId: 1,
      title: `${TEST_PREFIX}-to-delete`,
      status: "investigating",
    })
    .returning()
    .get();
  testStatusReportToDeleteId = deleteReport.id;

  // Create status report to update
  const updateReport = await db
    .insert(statusReport)
    .values({
      workspaceId: 1,
      pageId: 1,
      title: `${TEST_PREFIX}-to-update`,
      status: "investigating",
    })
    .returning()
    .get();
  testStatusReportToUpdateId = updateReport.id;

  await db.insert(statusReportsToPageComponents).values({
    statusReportId: updateReport.id,
    pageComponentId: testPageComponentId,
  });

  // Create status report for notify tests
  const notifyReport = await db
    .insert(statusReport)
    .values({
      workspaceId: 1,
      pageId: 1,
      title: `${TEST_PREFIX}-for-notify`,
      status: "investigating",
    })
    .returning()
    .get();
  testStatusReportForNotifyId = notifyReport.id;

  await db.insert(statusReportsToPageComponents).values({
    statusReportId: notifyReport.id,
    pageComponentId: testPageComponentId,
  });

  // Create a verified subscriber for notification tests
  const subscriber = await db
    .insert(pageSubscriber)
    .values({
      pageId: 1,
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

  // Clean up status report updates first (due to foreign key)
  await db
    .delete(statusReportUpdate)
    .where(eq(statusReportUpdate.statusReportId, testStatusReportId));
  await db
    .delete(statusReportUpdate)
    .where(eq(statusReportUpdate.statusReportId, testStatusReportToUpdateId));
  await db
    .delete(statusReportUpdate)
    .where(eq(statusReportUpdate.statusReportId, testStatusReportForNotifyId));

  // Clean up associations
  await db
    .delete(statusReportsToPageComponents)
    .where(
      eq(statusReportsToPageComponents.statusReportId, testStatusReportId),
    );
  await db
    .delete(statusReportsToPageComponents)
    .where(
      eq(
        statusReportsToPageComponents.statusReportId,
        testStatusReportToUpdateId,
      ),
    );
  await db
    .delete(statusReportsToPageComponents)
    .where(
      eq(
        statusReportsToPageComponents.statusReportId,
        testStatusReportForNotifyId,
      ),
    );

  // Clean up status reports
  await db
    .delete(statusReport)
    .where(eq(statusReport.title, `${TEST_PREFIX}-main`));
  await db
    .delete(statusReport)
    .where(eq(statusReport.title, `${TEST_PREFIX}-to-delete`));
  await db
    .delete(statusReport)
    .where(eq(statusReport.title, `${TEST_PREFIX}-to-update`));
  await db
    .delete(statusReport)
    .where(eq(statusReport.title, `${TEST_PREFIX}-for-notify`));

  // Clean up page component
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component`));

  // Clean up second page component and page (for mixed-page tests)
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component-2`));
  await db.delete(page).where(eq(page.title, `${TEST_PREFIX}-page-2`));
});

describe("StatusReportService.CreateStatusReport", () => {
  test("creates a new status report with initial update", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-created`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "We are looking into this issue.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [String(testPageComponentId)],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.title).toBe(`${TEST_PREFIX}-created`);
    expect(data.statusReport.status).toBe("STATUS_REPORT_STATUS_INVESTIGATING");
    expect(data.statusReport.pageComponentIds).toContain(
      String(testPageComponentId),
    );
    expect(data.statusReport.updates).toHaveLength(1);
    expect(data.statusReport.updates[0].message).toBe(
      "We are looking into this issue.",
    );

    // Clean up
    await db
      .delete(statusReportUpdate)
      .where(
        eq(statusReportUpdate.statusReportId, Number(data.statusReport.id)),
      );
    await db
      .delete(statusReportsToPageComponents)
      .where(
        eq(
          statusReportsToPageComponents.statusReportId,
          Number(data.statusReport.id),
        ),
      );
    await db
      .delete(statusReport)
      .where(eq(statusReport.id, Number(data.statusReport.id)));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("CreateStatusReport", {
      title: "Unauthorized test",
      status: "STATUS_REPORT_STATUS_INVESTIGATING",
      message: "Test message",
      date: new Date().toISOString(),
      pageId: "1",
      pageComponentIds: ["1"],
    });

    expect(res.status).toBe(401);
  });

  test("returns error for invalid page component ID", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: "Invalid component test",
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Test message",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: ["99999"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  // `Number("")` is 0 and `Number.parseInt("1.5")` is 1, so a malformed id used
  // to be coerced into a real component id rather than rejected — an empty
  // string silently targeted component 0.
  test("rejects malformed page component ids", async () => {
    for (const bad of ["", " ", "1.5", "1e3", "-1", "abc", "1abc"]) {
      const res = await connectRequest(
        "CreateStatusReport",
        {
          title: `${TEST_PREFIX}-bad-component-id`,
          status: "STATUS_REPORT_STATUS_INVESTIGATING",
          message: "Test message",
          date: new Date().toISOString(),
          pageId: "1",
          pageComponentIds: [bad],
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.message).toContain("Invalid page component id");
    }
  });

  test("rejects a malformed component impact id", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-bad-impact-id`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Test message",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [String(testPageComponentId)],
        componentImpacts: [
          {
            pageComponentId: "",
            impact: "PAGE_COMPONENT_IMPACT_MAJOR_OUTAGE",
          },
        ],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Invalid page component id");
  });

  test("returns error when page components are from different pages", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-mixed-pages`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Test message",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [
          String(testPageComponentId),
          String(testPage2ComponentId),
        ],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain(
      "All page components must belong to the same page",
    );
  });

  test("returns error when pageId does not match components page", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-pageid-mismatch`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Test pageId mismatch with components.",
        date: new Date().toISOString(),
        pageId: "1", // This doesn't match testPage2ComponentId's page
        pageComponentIds: [String(testPage2ComponentId)],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    // Service throws `ConflictError("pageId X does not match the page
    // (Y) of the selected components.")` — assertion matches the new
    // service-layer wording.
    expect(data.message).toContain("does not match the page");
  });

  test("creates status report when pageId matches component page", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-matching-pageid`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Test with matching pageId and components.",
        date: new Date().toISOString(),
        pageId: String(testPage2Id), // Matching the component's page
        pageComponentIds: [String(testPage2ComponentId)],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.pageComponentIds).toContain(
      String(testPage2ComponentId),
    );

    // Verify the pageId was set correctly
    const createdReport = await db
      .select()
      .from(statusReport)
      .where(eq(statusReport.id, Number(data.statusReport.id)))
      .get();
    expect(createdReport?.pageId).toBe(testPage2Id);

    // Clean up
    await db
      .delete(statusReportUpdate)
      .where(
        eq(statusReportUpdate.statusReportId, Number(data.statusReport.id)),
      );
    await db
      .delete(statusReportsToPageComponents)
      .where(
        eq(
          statusReportsToPageComponents.statusReportId,
          Number(data.statusReport.id),
        ),
      );
    await db
      .delete(statusReport)
      .where(eq(statusReport.id, Number(data.statusReport.id)));
  });

  test("preserves pageId when no components provided", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-null-pageid`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Test pageId preserved when no components.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");

    // Verify the pageId is preserved from the request
    const createdReport = await db
      .select()
      .from(statusReport)
      .where(eq(statusReport.id, Number(data.statusReport.id)))
      .get();
    expect(createdReport?.pageId).toBe(1);

    // Clean up
    await db
      .delete(statusReportUpdate)
      .where(
        eq(statusReportUpdate.statusReportId, Number(data.statusReport.id)),
      );
    await db
      .delete(statusReport)
      .where(eq(statusReport.id, Number(data.statusReport.id)));
  });

  test("creates status report with empty pageComponentIds", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-no-components`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Report without components.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.title).toBe(`${TEST_PREFIX}-no-components`);
    // Empty array may be serialized as undefined or empty array in proto
    const pageComponentIds = data.statusReport.pageComponentIds ?? [];
    expect(pageComponentIds).toHaveLength(0);

    // Clean up
    await db
      .delete(statusReportUpdate)
      .where(
        eq(statusReportUpdate.statusReportId, Number(data.statusReport.id)),
      );
    await db
      .delete(statusReport)
      .where(eq(statusReport.id, Number(data.statusReport.id)));
  });

  test("creates status report with notify=true", async () => {
    subscriptionSpies.dispatchStatusReportUpdate.mockClear();

    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-with-notify`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Notifying subscribers about this issue.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [String(testPageComponentId)],
        notify: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.title).toBe(`${TEST_PREFIX}-with-notify`);
    expect(data.statusReport.updates).toHaveLength(1);

    // queued on the outbox, not dispatched inline
    const rows = await takeFanoutRows(Number(data.statusReport.updates[0].id));
    expect(rows.map((r) => r.kind)).toEqual(["page_update.fanout"]);
    expect(subscriptionSpies.dispatchStatusReportUpdate).not.toHaveBeenCalled();

    // Clean up
    await db
      .delete(statusReportUpdate)
      .where(
        eq(statusReportUpdate.statusReportId, Number(data.statusReport.id)),
      );
    await db
      .delete(statusReportsToPageComponents)
      .where(
        eq(
          statusReportsToPageComponents.statusReportId,
          Number(data.statusReport.id),
        ),
      );
    await db
      .delete(statusReport)
      .where(eq(statusReport.id, Number(data.statusReport.id)));
  });

  test("creates status report with notify=false (default)", async () => {
    subscriptionSpies.dispatchStatusReportUpdate.mockClear();

    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-no-notify`,
        status: "STATUS_REPORT_STATUS_IDENTIFIED",
        message: "No notification for this one.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [],
        notify: false,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.title).toBe(`${TEST_PREFIX}-no-notify`);

    // Verify dispatcher was NOT called
    expect(subscriptionSpies.dispatchStatusReportUpdate).not.toHaveBeenCalled();

    // Clean up
    await db
      .delete(statusReportUpdate)
      .where(
        eq(statusReportUpdate.statusReportId, Number(data.statusReport.id)),
      );
    await db
      .delete(statusReport)
      .where(eq(statusReport.id, Number(data.statusReport.id)));
  });

  test("returns error for invalid date format", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-invalid-date`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Test with invalid date.",
        date: "not-a-valid-date",
        pageId: "1",
        pageComponentIds: [],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("date: value does not match regex pattern");
  });
});

describe("StatusReportService.GetStatusReport", () => {
  test("returns status report with updates", async () => {
    const res = await connectRequest(
      "GetStatusReport",
      { id: String(testStatusReportId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.id).toBe(String(testStatusReportId));
    expect(data.statusReport.title).toBe(`${TEST_PREFIX}-main`);
    expect(data.statusReport.pageComponentIds).toContain(
      String(testPageComponentId),
    );
    expect(data.statusReport.updates).toHaveLength(2);
    expect(data.statusReport).toHaveProperty("createdAt");
    expect(data.statusReport).toHaveProperty("updatedAt");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetStatusReport", {
      id: String(testStatusReportId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent status report", async () => {
    const res = await connectRequest(
      "GetStatusReport",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 404 for status report in different workspace", async () => {
    // Create status report in workspace 2
    const otherReport = await db
      .insert(statusReport)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace`,
        status: "investigating",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusReport",
        { id: String(otherReport.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(statusReport).where(eq(statusReport.id, otherReport.id));
    }
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "GetStatusReport",
      { id: "" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when ID is whitespace only", async () => {
    const res = await connectRequest(
      "GetStatusReport",
      { id: "   " },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("rejects a report id beyond the safe integer range", async () => {
    const res = await connectRequest(
      "GetStatusReport",
      { id: "9007199254740993" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Invalid status report id");
  });
});

describe("StatusReportService.ListStatusReports", () => {
  test("returns status reports for authenticated workspace", async () => {
    const res = await connectRequest(
      "ListStatusReports",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReports");
    expect(Array.isArray(data.statusReports)).toBe(true);
    expect(data).toHaveProperty("totalSize");
  });

  test("returns status reports with correct structure (summary only)", async () => {
    const res = await connectRequest(
      "ListStatusReports",
      { limit: 100 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const report = data.statusReports?.find(
      (r: { id: string }) => r.id === String(testStatusReportId),
    );

    expect(report).toBeDefined();
    expect(report.title).toBe(`${TEST_PREFIX}-main`);
    expect(report.pageComponentIds).toBeDefined();
    expect(report.createdAt).toBeDefined();
    expect(report.updatedAt).toBeDefined();
    // Summary should NOT include updates
    expect(report.updates).toBeUndefined();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("ListStatusReports", {});

    expect(res.status).toBe(401);
  });

  test("respects limit parameter", async () => {
    const res = await connectRequest(
      "ListStatusReports",
      { limit: 1 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusReports?.length || 0).toBeLessThanOrEqual(1);
  });

  test("respects offset parameter", async () => {
    // Isolate in a dedicated workspace so concurrent inserts from other suites
    // can't shift the pagination window mid-test. In dev/test the
    // `x-openstatus-key` header is the workspace id. Distinct createdAt values
    // give the `desc(createdAt)` order a deterministic sequence.
    const ws = await createWorkspace();
    const key = String(ws.id);
    const now = Date.now();
    const inserted = await db
      .insert(statusReport)
      .values([
        {
          workspaceId: ws.id,
          title: `${TEST_PREFIX}-offset-1`,
          status: "investigating",
          createdAt: new Date(now - 2000),
        },
        {
          workspaceId: ws.id,
          title: `${TEST_PREFIX}-offset-2`,
          status: "investigating",
          createdAt: new Date(now - 1000),
        },
        {
          workspaceId: ws.id,
          title: `${TEST_PREFIX}-offset-3`,
          status: "investigating",
          createdAt: new Date(now),
        },
      ])
      .returning();

    try {
      const total = await connectRequest(
        "ListStatusReports",
        {},
        { "x-openstatus-key": key },
      );
      expect((await total.json()).totalSize).toBe(inserted.length);

      const page1 = await connectRequest(
        "ListStatusReports",
        { limit: 1, offset: 0 },
        { "x-openstatus-key": key },
      );
      const page2 = await connectRequest(
        "ListStatusReports",
        { limit: 1, offset: 1 },
        { "x-openstatus-key": key },
      );
      const data1 = await page1.json();
      const data2 = await page2.json();

      expect(data1.statusReports).toHaveLength(1);
      expect(data2.statusReports).toHaveLength(1);
      expect(data1.statusReports[0].id).not.toBe(data2.statusReports[0].id);
    } finally {
      await db.delete(statusReport).where(eq(statusReport.workspaceId, ws.id));
      await db.delete(workspace).where(eq(workspace.id, ws.id));
    }
  });

  test("filters by status", async () => {
    const res = await connectRequest(
      "ListStatusReports",
      { statuses: ["STATUS_REPORT_STATUS_INVESTIGATING"] },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // All returned reports should have investigating status
    for (const report of data.statusReports || []) {
      expect(report.status).toBe("STATUS_REPORT_STATUS_INVESTIGATING");
    }
  });

  test("only returns reports for authenticated workspace", async () => {
    // Create status report in workspace 2
    const otherReport = await db
      .insert(statusReport)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-list`,
        status: "investigating",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "ListStatusReports",
        { limit: 100 },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      const reportIds = (data.statusReports || []).map(
        (r: { id: string }) => r.id,
      );

      expect(reportIds).not.toContain(String(otherReport.id));
    } finally {
      await db.delete(statusReport).where(eq(statusReport.id, otherReport.id));
    }
  });

  test("filters by multiple statuses", async () => {
    // Create reports with different statuses
    const monitoringReport = await db
      .insert(statusReport)
      .values({
        workspaceId: 1,
        pageId: 1,
        title: `${TEST_PREFIX}-monitoring-filter`,
        status: "monitoring",
      })
      .returning()
      .get();

    const resolvedReport = await db
      .insert(statusReport)
      .values({
        workspaceId: 1,
        pageId: 1,
        title: `${TEST_PREFIX}-resolved-filter`,
        status: "resolved",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "ListStatusReports",
        {
          statuses: [
            "STATUS_REPORT_STATUS_MONITORING",
            "STATUS_REPORT_STATUS_RESOLVED",
          ],
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      // All returned reports should have monitoring or resolved status
      for (const report of data.statusReports || []) {
        expect([
          "STATUS_REPORT_STATUS_MONITORING",
          "STATUS_REPORT_STATUS_RESOLVED",
        ]).toContain(report.status);
      }
    } finally {
      await db
        .delete(statusReport)
        .where(eq(statusReport.id, monitoringReport.id));
      await db
        .delete(statusReport)
        .where(eq(statusReport.id, resolvedReport.id));
    }
  });

  test("returns all statuses when statuses filter is empty", async () => {
    const res = await connectRequest(
      "ListStatusReports",
      { statuses: [] },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReports");
    expect(data).toHaveProperty("totalSize");
  });

  test("ignores UNSPECIFIED status in filter", async () => {
    const res = await connectRequest(
      "ListStatusReports",
      {
        statuses: [
          "STATUS_REPORT_STATUS_UNSPECIFIED",
          "STATUS_REPORT_STATUS_INVESTIGATING",
        ],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Should only return investigating status (UNSPECIFIED is ignored)
    for (const report of data.statusReports || []) {
      expect(report.status).toBe("STATUS_REPORT_STATUS_INVESTIGATING");
    }
  });
});

describe("StatusReportService.UpdateStatusReport", () => {
  test("updates status report title", async () => {
    const res = await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        title: `${TEST_PREFIX}-updated-title`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.title).toBe(`${TEST_PREFIX}-updated-title`);

    // Restore original title
    await db
      .update(statusReport)
      .set({ title: `${TEST_PREFIX}-to-update` })
      .where(eq(statusReport.id, testStatusReportToUpdateId));
  });

  test("updates page component associations", async () => {
    // Use existing seeded page component 1
    const res = await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        pageComponentIds: ["1"],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusReport.pageComponentIds).toContain("1");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateStatusReport", {
      id: String(testStatusReportToUpdateId),
      title: "Unauthorized update",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent status report", async () => {
    const res = await connectRequest(
      "UpdateStatusReport",
      { id: "99999", title: "Non-existent update" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "UpdateStatusReport",
      { id: "", title: "Empty ID update" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when ID is whitespace only", async () => {
    const res = await connectRequest(
      "UpdateStatusReport",
      { id: "   ", title: "Whitespace ID update" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for status report in different workspace", async () => {
    // Create status report in workspace 2
    const otherReport = await db
      .insert(statusReport)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-update`,
        status: "investigating",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "UpdateStatusReport",
        { id: String(otherReport.id), title: "Should not update" },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(statusReport).where(eq(statusReport.id, otherReport.id));
    }
  });

  test("returns error for invalid page component ID on update", async () => {
    const res = await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        pageComponentIds: ["99999"],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("rejects an update id beyond the safe integer range", async () => {
    const res = await connectRequest(
      "UpdateStatusReportUpdate",
      { id: "9007199254740993", message: "rounded" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Invalid status report update id");
  });

  test("rejects a malformed page component id on update", async () => {
    const res = await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        pageComponentIds: [""],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Invalid page component id");
  });

  test("returns error when updating with components from different pages", async () => {
    const res = await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        pageComponentIds: [
          String(testPageComponentId),
          String(testPage2ComponentId),
        ],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain(
      "All page components must belong to the same page",
    );
  });

  test("updates pageId when changing components to different page", async () => {
    // First verify the current pageId
    const beforeReport = await db
      .select()
      .from(statusReport)
      .where(eq(statusReport.id, testStatusReportToUpdateId))
      .get();
    expect(beforeReport?.pageId).toBe(1);

    // Update to use component from page 2
    const res = await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        pageComponentIds: [String(testPage2ComponentId)],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    // Verify the pageId was updated to page 2
    const afterReport = await db
      .select()
      .from(statusReport)
      .where(eq(statusReport.id, testStatusReportToUpdateId))
      .get();
    expect(afterReport?.pageId).toBe(testPage2Id);

    // Restore original component association
    await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        pageComponentIds: [String(testPageComponentId)],
        updatePageComponentIds: true,
      },
      { "x-openstatus-key": "1" },
    );
  });

  test("clears component associations but preserves pageId when removing all components", async () => {
    // Create a temporary status report for this test
    const tempReport = await db
      .insert(statusReport)
      .values({
        workspaceId: 1,
        pageId: 1,
        title: `${TEST_PREFIX}-clear-pageid`,
        status: "investigating",
      })
      .returning()
      .get();

    await db.insert(statusReportsToPageComponents).values({
      statusReportId: tempReport.id,
      pageComponentId: testPageComponentId,
    });

    try {
      // Clear all components
      const res = await connectRequest(
        "UpdateStatusReport",
        {
          id: String(tempReport.id),
          pageComponentIds: [],
          updatePageComponentIds: true,
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const afterReport = await db
        .select()
        .from(statusReport)
        .where(eq(statusReport.id, tempReport.id))
        .get();
      expect(afterReport?.pageId).toBe(1);

      const afterAssoc = await db
        .select()
        .from(statusReportsToPageComponents)
        .where(eq(statusReportsToPageComponents.statusReportId, tempReport.id))
        .all();
      expect(afterAssoc).toHaveLength(0);
    } finally {
      // Clean up
      await db
        .delete(statusReportsToPageComponents)
        .where(eq(statusReportsToPageComponents.statusReportId, tempReport.id));
      await db.delete(statusReport).where(eq(statusReport.id, tempReport.id));
    }
  });

  test("title-only update preserves component associations and pageId", async () => {
    const beforeAssociations = await db
      .select()
      .from(statusReportsToPageComponents)
      .where(
        eq(
          statusReportsToPageComponents.statusReportId,
          testStatusReportToUpdateId,
        ),
      )
      .all();
    const beforeReport = await db
      .select()
      .from(statusReport)
      .where(eq(statusReport.id, testStatusReportToUpdateId))
      .get();

    const res = await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        title: `${TEST_PREFIX}-title-only`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const afterAssociations = await db
      .select()
      .from(statusReportsToPageComponents)
      .where(
        eq(
          statusReportsToPageComponents.statusReportId,
          testStatusReportToUpdateId,
        ),
      )
      .all();
    const afterReport = await db
      .select()
      .from(statusReport)
      .where(eq(statusReport.id, testStatusReportToUpdateId))
      .get();

    expect(afterAssociations).toEqual(beforeAssociations);
    expect(afterReport?.pageId).toBe(beforeReport?.pageId);

    // Restore title
    await db
      .update(statusReport)
      .set({ title: `${TEST_PREFIX}-to-update` })
      .where(eq(statusReport.id, testStatusReportToUpdateId));
  });

  test("pageComponentIds ignored when updatePageComponentIds is not set", async () => {
    const beforeAssociations = await db
      .select()
      .from(statusReportsToPageComponents)
      .where(
        eq(
          statusReportsToPageComponents.statusReportId,
          testStatusReportToUpdateId,
        ),
      )
      .all();

    const res = await connectRequest(
      "UpdateStatusReport",
      {
        id: String(testStatusReportToUpdateId),
        pageComponentIds: ["99999"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const afterAssociations = await db
      .select()
      .from(statusReportsToPageComponents)
      .where(
        eq(
          statusReportsToPageComponents.statusReportId,
          testStatusReportToUpdateId,
        ),
      )
      .all();

    expect(afterAssociations).toEqual(beforeAssociations);
  });
});

describe("StatusReportService.DeleteStatusReport", () => {
  test("successfully deletes existing status report", async () => {
    const res = await connectRequest(
      "DeleteStatusReport",
      { id: String(testStatusReportToDeleteId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Verify it's deleted
    const deleted = await db
      .select()
      .from(statusReport)
      .where(eq(statusReport.id, testStatusReportToDeleteId))
      .get();
    expect(deleted).toBeUndefined();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("DeleteStatusReport", { id: "1" });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent status report", async () => {
    const res = await connectRequest(
      "DeleteStatusReport",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when ID is empty string", async () => {
    const res = await connectRequest(
      "DeleteStatusReport",
      { id: "" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when ID is whitespace only", async () => {
    const res = await connectRequest(
      "DeleteStatusReport",
      { id: "   " },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for status report in different workspace", async () => {
    // Create status report in workspace 2
    const otherReport = await db
      .insert(statusReport)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-delete`,
        status: "investigating",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "DeleteStatusReport",
        { id: String(otherReport.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);

      // Verify it wasn't deleted
      const stillExists = await db
        .select()
        .from(statusReport)
        .where(eq(statusReport.id, otherReport.id))
        .get();
      expect(stillExists).toBeDefined();
    } finally {
      await db.delete(statusReport).where(eq(statusReport.id, otherReport.id));
    }
  });
});

describe("StatusReportService.AddStatusReportUpdate", () => {
  test("adds update to existing status report", async () => {
    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: String(testStatusReportId),
        status: "STATUS_REPORT_STATUS_MONITORING",
        message: "We are monitoring the fix.",
        date: new Date().toISOString(),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.status).toBe("STATUS_REPORT_STATUS_MONITORING");
    // Should now have 3 updates (2 initial + 1 new)
    expect(data.statusReport.updates.length).toBeGreaterThanOrEqual(3);

    const newUpdate = data.statusReport.updates.find(
      (u: { message: string }) => u.message === "We are monitoring the fix.",
    );
    expect(newUpdate).toBeDefined();
    expect(newUpdate.status).toBe("STATUS_REPORT_STATUS_MONITORING");
  });

  test("uses current time when date is not provided", async () => {
    // Allow 2 second tolerance for timing differences
    const beforeTime = new Date(Date.now() - 2000);

    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: String(testStatusReportId),
        status: "STATUS_REPORT_STATUS_RESOLVED",
        message: "Issue has been resolved.",
      },
      { "x-openstatus-key": "1" },
    );

    const afterTime = new Date(Date.now() + 2000);

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusReport.status).toBe("STATUS_REPORT_STATUS_RESOLVED");

    const newUpdate = data.statusReport.updates.find(
      (u: { message: string }) => u.message === "Issue has been resolved.",
    );
    expect(newUpdate).toBeDefined();

    const updateDate = new Date(newUpdate.date);
    expect(updateDate.getTime()).toBeGreaterThanOrEqual(beforeTime.getTime());
    expect(updateDate.getTime()).toBeLessThanOrEqual(afterTime.getTime());
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("AddStatusReportUpdate", {
      statusReportId: String(testStatusReportId),
      status: "STATUS_REPORT_STATUS_RESOLVED",
      message: "Unauthorized update",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent status report", async () => {
    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: "99999",
        status: "STATUS_REPORT_STATUS_RESOLVED",
        message: "Non-existent report",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when statusReportId is empty string", async () => {
    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: "",
        status: "STATUS_REPORT_STATUS_RESOLVED",
        message: "Empty ID update",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns error when statusReportId is whitespace only", async () => {
    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: "   ",
        status: "STATUS_REPORT_STATUS_RESOLVED",
        message: "Whitespace ID update",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for status report in different workspace", async () => {
    // Create status report in workspace 2
    const otherReport = await db
      .insert(statusReport)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-add-update`,
        status: "investigating",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "AddStatusReportUpdate",
        {
          statusReportId: String(otherReport.id),
          status: "STATUS_REPORT_STATUS_RESOLVED",
          message: "Should not add to other workspace",
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(statusReport).where(eq(statusReport.id, otherReport.id));
    }
  });

  test("adds update with notify=true", async () => {
    subscriptionSpies.dispatchStatusReportUpdate.mockClear();

    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: String(testStatusReportForNotifyId),
        status: "STATUS_REPORT_STATUS_IDENTIFIED",
        message: "We identified the issue and are notifying subscribers.",
        date: new Date().toISOString(),
        notify: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.status).toBe("STATUS_REPORT_STATUS_IDENTIFIED");

    const newUpdate = data.statusReport.updates.find(
      (u: { message: string }) =>
        u.message === "We identified the issue and are notifying subscribers.",
    );
    expect(newUpdate).toBeDefined();

    // queued on the outbox, not dispatched inline
    const rows = await takeFanoutRows(Number(newUpdate.id));
    expect(rows.map((r) => r.kind)).toEqual(["page_update.fanout"]);
    expect(subscriptionSpies.dispatchStatusReportUpdate).not.toHaveBeenCalled();
  });

  test("adds update with notify=false", async () => {
    subscriptionSpies.dispatchStatusReportUpdate.mockClear();

    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: String(testStatusReportForNotifyId),
        status: "STATUS_REPORT_STATUS_MONITORING",
        message: "Monitoring without notification.",
        date: new Date().toISOString(),
        notify: false,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusReport");
    expect(data.statusReport.status).toBe("STATUS_REPORT_STATUS_MONITORING");

    // Verify dispatcher was NOT called
    expect(subscriptionSpies.dispatchStatusReportUpdate).not.toHaveBeenCalled();
  });

  test("updates status report status when adding update", async () => {
    // First verify the current status
    const getRes = await connectRequest(
      "GetStatusReport",
      { id: String(testStatusReportForNotifyId) },
      { "x-openstatus-key": "1" },
    );
    const getData = await getRes.json();
    const initialStatus = getData.statusReport.status;

    // Add update with different status
    const newStatus =
      initialStatus === "STATUS_REPORT_STATUS_RESOLVED"
        ? "STATUS_REPORT_STATUS_INVESTIGATING"
        : "STATUS_REPORT_STATUS_RESOLVED";

    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: String(testStatusReportForNotifyId),
        status: newStatus,
        message: "Status change test.",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusReport.status).toBe(newStatus);
  });

  test("returns error for invalid date format", async () => {
    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: String(testStatusReportId),
        status: "STATUS_REPORT_STATUS_MONITORING",
        message: "Test with invalid date.",
        date: "not-a-valid-date",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("date: value does not match regex pattern");
  });
});

describe("StatusReportService status report update CRUD", () => {
  const AUTH = { "x-openstatus-key": "1" };

  type WireUpdate = {
    id: string;
    status: string;
    message: string;
    date: string;
    componentImpacts: { pageComponentId: string; impact: string }[];
  };

  async function createReport(suffix: string) {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-${suffix}`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "first entry",
        date: new Date(Date.now() - 60_000).toISOString(),
        pageId: "1",
        pageComponentIds: [String(testPageComponentId)],
      },
      AUTH,
    );
    expect(res.status).toBe(200);
    const { statusReport: report } = await res.json();
    return report as { id: string; updates: WireUpdate[] };
  }

  async function addUpdate(reportId: string, message: string) {
    const res = await connectRequest(
      "AddStatusReportUpdate",
      {
        statusReportId: reportId,
        status: "STATUS_REPORT_STATUS_IDENTIFIED",
        message,
        date: new Date().toISOString(),
      },
      AUTH,
    );
    expect(res.status).toBe(200);
    const { statusReport: report } = await res.json();
    const created = (report.updates as WireUpdate[]).find(
      (u) => u.message === message,
    );
    if (!created) throw new Error("update not returned");
    return created;
  }

  async function getReport(reportId: string) {
    const res = await connectRequest("GetStatusReport", { id: reportId }, AUTH);
    expect(res.status).toBe(200);
    const { statusReport: report } = await res.json();
    return report as { status: string; updates: WireUpdate[] };
  }

  async function cleanupReport(reportId: string) {
    await connectRequest("DeleteStatusReport", { id: reportId }, AUTH);
  }

  test("edits and removes timeline entries, re-deriving the report status", async () => {
    const report = await createReport("update-crud");
    try {
      const second = await addUpdate(report.id, "second entry");
      expect((await getReport(report.id)).status).toBe(
        "STATUS_REPORT_STATUS_IDENTIFIED",
      );

      // dates persist at second precision
      const editedDate = new Date(
        Math.floor(Date.now() / 1000) * 1000,
      ).toISOString();
      const edited = await connectRequest(
        "UpdateStatusReportUpdate",
        {
          id: second.id,
          status: "STATUS_REPORT_STATUS_MONITORING",
          message: "corrected entry",
          date: editedDate,
        },
        AUTH,
      );
      expect(edited.status).toBe(200);
      const { statusReportUpdate: row } = await edited.json();
      expect(row.id).toBe(second.id);
      expect(row.status).toBe("STATUS_REPORT_STATUS_MONITORING");
      expect(row.message).toBe("corrected entry");
      expect(new Date(row.date).toISOString()).toBe(editedDate);

      // editing the latest update's status re-derives the report
      let full = await getReport(report.id);
      expect(full.status).toBe("STATUS_REPORT_STATUS_MONITORING");
      expect(full.updates).toHaveLength(2);

      const deleted = await connectRequest(
        "DeleteStatusReportUpdate",
        { id: second.id },
        AUTH,
      );
      expect(deleted.status).toBe(200);
      expect(await deleted.json()).toEqual({ success: true });

      full = await getReport(report.id);
      expect(full.updates).toHaveLength(1);
      expect(full.status).toBe("STATUS_REPORT_STATUS_INVESTIGATING");
    } finally {
      await cleanupReport(report.id);
    }
  });

  test("replaces component impacts only when updateComponentImpacts is set", async () => {
    const report = await createReport("update-impacts");
    const updateId = report.updates[0].id;
    try {
      const set = await connectRequest(
        "UpdateStatusReportUpdate",
        {
          id: updateId,
          componentImpacts: [
            {
              pageComponentId: String(testPageComponentId),
              impact: "PAGE_COMPONENT_IMPACT_MAJOR_OUTAGE",
            },
          ],
          updateComponentImpacts: true,
        },
        AUTH,
      );
      expect(set.status).toBe(200);
      expect((await set.json()).statusReportUpdate.componentImpacts).toEqual([
        {
          pageComponentId: String(testPageComponentId),
          impact: "PAGE_COMPONENT_IMPACT_MAJOR_OUTAGE",
        },
      ]);

      // no flag ⇒ impacts untouched even though the list is empty on the wire
      const untouched = await connectRequest(
        "UpdateStatusReportUpdate",
        { id: updateId, message: "message only" },
        AUTH,
      );
      expect(untouched.status).toBe(200);
      const kept = (await untouched.json()).statusReportUpdate;
      expect(kept.message).toBe("message only");
      expect(kept.componentImpacts).toHaveLength(1);

      const cleared = await connectRequest(
        "UpdateStatusReportUpdate",
        { id: updateId, componentImpacts: [], updateComponentImpacts: true },
        AUTH,
      );
      expect(cleared.status).toBe(200);
      // an empty repeated field is omitted on the JSON wire
      expect(
        (await cleared.json()).statusReportUpdate.componentImpacts ?? [],
      ).toEqual([]);
      const rows = await db
        .select()
        .from(statusReportUpdateToPageComponents)
        .where(
          eq(
            statusReportUpdateToPageComponents.statusReportUpdateId,
            Number(updateId),
          ),
        )
        .all();
      expect(rows).toHaveLength(0);
    } finally {
      await cleanupReport(report.id);
    }
  });

  test("refuses to delete the last update", async () => {
    const report = await createReport("last-update");
    try {
      expect(report.updates).toHaveLength(1);
      const res = await connectRequest(
        "DeleteStatusReportUpdate",
        { id: report.updates[0].id },
        AUTH,
      );
      expect(res.status).toBe(400);
      expect((await res.json()).message).toContain("at least one update");
      expect((await getReport(report.id)).updates).toHaveLength(1);
    } finally {
      await cleanupReport(report.id);
    }
  });

  test("rejects an UNSPECIFIED status and a malformed date", async () => {
    const report = await createReport("update-validation");
    const updateId = report.updates[0].id;
    try {
      const status = await connectRequest(
        "UpdateStatusReportUpdate",
        { id: updateId, status: "STATUS_REPORT_STATUS_UNSPECIFIED" },
        AUTH,
      );
      expect(status.status).toBe(400);

      const date = await connectRequest(
        "UpdateStatusReportUpdate",
        { id: updateId, date: "not-a-date" },
        AUTH,
      );
      expect(date.status).toBe(400);
    } finally {
      await cleanupReport(report.id);
    }
  });

  test("returns 401 when no auth key provided", async () => {
    const edit = await connectRequest("UpdateStatusReportUpdate", {
      id: "1",
      message: "x",
    });
    expect(edit.status).toBe(401);
    const del = await connectRequest("DeleteStatusReportUpdate", { id: "1" });
    expect(del.status).toBe(401);
  });

  test("rejects empty, blank and non-decimal ids", async () => {
    for (const method of [
      "UpdateStatusReportUpdate",
      "DeleteStatusReportUpdate",
    ]) {
      for (const id of ["", "   ", "abc", "1e3"]) {
        const res = await connectRequest(method, { id }, AUTH);
        expect(res.status).toBe(400);
      }
    }
  });

  test("returns 404 for an unknown update", async () => {
    const edit = await connectRequest(
      "UpdateStatusReportUpdate",
      { id: "999999", message: "x" },
      AUTH,
    );
    expect(edit.status).toBe(404);
    const del = await connectRequest(
      "DeleteStatusReportUpdate",
      { id: "999999" },
      AUTH,
    );
    expect(del.status).toBe(404);
  });

  test("scopes update mutations to the authenticated workspace", async () => {
    const otherReport = await db
      .insert(statusReport)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-update`,
        status: "investigating",
      })
      .returning()
      .get();
    const otherUpdate = await db
      .insert(statusReportUpdate)
      .values({
        statusReportId: otherReport.id,
        status: "investigating",
        date: new Date(),
        message: "foreign",
      })
      .returning()
      .get();
    try {
      // the update lookup answers with ForbiddenError, not NotFoundError
      const edit = await connectRequest(
        "UpdateStatusReportUpdate",
        { id: String(otherUpdate.id), message: "hijacked" },
        AUTH,
      );
      expect(edit.status).toBe(403);
      const del = await connectRequest(
        "DeleteStatusReportUpdate",
        { id: String(otherUpdate.id) },
        AUTH,
      );
      expect(del.status).toBe(403);

      const still = await db
        .select()
        .from(statusReportUpdate)
        .where(eq(statusReportUpdate.id, otherUpdate.id))
        .get();
      expect(still?.message).toBe("foreign");
    } finally {
      await db
        .delete(statusReportUpdate)
        .where(eq(statusReportUpdate.statusReportId, otherReport.id));
      await db.delete(statusReport).where(eq(statusReport.id, otherReport.id));
    }
  });
});

describe("StatusReportService component impacts", () => {
  async function cleanupReport(id: number) {
    // update deletion cascades the impact join rows
    await db
      .delete(statusReportUpdate)
      .where(eq(statusReportUpdate.statusReportId, id));
    await db
      .delete(statusReportsToPageComponents)
      .where(eq(statusReportsToPageComponents.statusReportId, id));
    await db.delete(statusReport).where(eq(statusReport.id, id));
  }

  test("create round-trips componentImpacts and extends membership", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-with-impacts`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Component is down.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [],
        componentImpacts: [
          {
            pageComponentId: String(testPageComponentId),
            impact: "PAGE_COMPONENT_IMPACT_MAJOR_OUTAGE",
          },
        ],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    try {
      // impacted components join the report's affected set even when
      // pageComponentIds is empty
      expect(data.statusReport.pageComponentIds).toContain(
        String(testPageComponentId),
      );
      expect(data.statusReport.updates).toHaveLength(1);
      expect(data.statusReport.updates[0].componentImpacts).toEqual([
        {
          pageComponentId: String(testPageComponentId),
          impact: "PAGE_COMPONENT_IMPACT_MAJOR_OUTAGE",
        },
      ]);

      const updateId = Number(data.statusReport.updates[0].id);
      const rows = await db
        .select()
        .from(statusReportUpdateToPageComponents)
        .where(
          eq(statusReportUpdateToPageComponents.statusReportUpdateId, updateId),
        )
        .all();
      expect(rows).toHaveLength(1);
      expect(rows[0].pageComponentId).toBe(testPageComponentId);
      expect(rows[0].impact).toBe("major_outage");
    } finally {
      await cleanupReport(Number(data.statusReport.id));
    }
  });

  test("create without componentImpacts yields a legacy report (no impact rows)", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-legacy`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Legacy report without impact tracking.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [String(testPageComponentId)],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    try {
      const impacts = data.statusReport.updates[0].componentImpacts ?? [];
      expect(impacts).toHaveLength(0);

      const updateId = Number(data.statusReport.updates[0].id);
      const rows = await db
        .select()
        .from(statusReportUpdateToPageComponents)
        .where(
          eq(statusReportUpdateToPageComponents.statusReportUpdateId, updateId),
        )
        .all();
      expect(rows).toHaveLength(0);
    } finally {
      await cleanupReport(Number(data.statusReport.id));
    }
  });

  test("create rejects UNSPECIFIED impact", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-unspecified-impact`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Should fail.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [],
        componentImpacts: [
          {
            pageComponentId: String(testPageComponentId),
            impact: "PAGE_COMPONENT_IMPACT_UNSPECIFIED",
          },
        ],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Invalid component impact");
  });

  test("create returns 404 for impact on unknown component", async () => {
    const res = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-unknown-impact-component`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Should fail.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [],
        componentImpacts: [
          {
            pageComponentId: "99999",
            impact: "PAGE_COMPONENT_IMPACT_MAJOR_OUTAGE",
          },
        ],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("addStatusReportUpdate writes impacts on the new update", async () => {
    const createRes = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-add-update-impacts`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Initial.",
        date: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        pageId: "1",
        pageComponentIds: [String(testPageComponentId)],
      },
      { "x-openstatus-key": "1" },
    );
    const created = await createRes.json();

    try {
      const res = await connectRequest(
        "AddStatusReportUpdate",
        {
          statusReportId: created.statusReport.id,
          status: "STATUS_REPORT_STATUS_IDENTIFIED",
          message: "Now we know which component.",
          date: new Date().toISOString(),
          componentImpacts: [
            {
              pageComponentId: String(testPageComponentId),
              impact: "PAGE_COMPONENT_IMPACT_DEGRADED_PERFORMANCE",
            },
          ],
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      const newUpdate = data.statusReport.updates.find(
        (u: { message: string }) =>
          u.message === "Now we know which component.",
      );
      expect(newUpdate).toBeDefined();
      expect(newUpdate.componentImpacts).toEqual([
        {
          pageComponentId: String(testPageComponentId),
          impact: "PAGE_COMPONENT_IMPACT_DEGRADED_PERFORMANCE",
        },
      ]);
    } finally {
      await cleanupReport(Number(created.statusReport.id));
    }
  });

  test("resolved update auto-clears unnamed impacted components", async () => {
    const createRes = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-resolve-clears`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Component is down.",
        date: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        pageId: "1",
        pageComponentIds: [],
        componentImpacts: [
          {
            pageComponentId: String(testPageComponentId),
            impact: "PAGE_COMPONENT_IMPACT_MAJOR_OUTAGE",
          },
        ],
      },
      { "x-openstatus-key": "1" },
    );
    const created = await createRes.json();

    try {
      const res = await connectRequest(
        "AddStatusReportUpdate",
        {
          statusReportId: created.statusReport.id,
          status: "STATUS_REPORT_STATUS_RESOLVED",
          message: "All clear.",
          date: new Date().toISOString(),
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      const resolveUpdate = data.statusReport.updates.find(
        (u: { message: string }) => u.message === "All clear.",
      );
      expect(resolveUpdate).toBeDefined();
      expect(resolveUpdate.componentImpacts).toEqual([
        {
          pageComponentId: String(testPageComponentId),
          impact: "PAGE_COMPONENT_IMPACT_OPERATIONAL",
        },
      ]);
    } finally {
      await cleanupReport(Number(created.statusReport.id));
    }
  });

  test("addStatusReportUpdate rejects impacts for components on a different page", async () => {
    const createRes = await connectRequest(
      "CreateStatusReport",
      {
        title: `${TEST_PREFIX}-cross-page-impact`,
        status: "STATUS_REPORT_STATUS_INVESTIGATING",
        message: "Initial.",
        date: new Date().toISOString(),
        pageId: "1",
        pageComponentIds: [String(testPageComponentId)],
      },
      { "x-openstatus-key": "1" },
    );
    const created = await createRes.json();

    try {
      const res = await connectRequest(
        "AddStatusReportUpdate",
        {
          statusReportId: created.statusReport.id,
          status: "STATUS_REPORT_STATUS_IDENTIFIED",
          message: "Impact on wrong page.",
          componentImpacts: [
            {
              pageComponentId: String(testPage2ComponentId),
              impact: "PAGE_COMPONENT_IMPACT_PARTIAL_OUTAGE",
            },
          ],
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.message).toContain("not the report's page");
    } finally {
      await cleanupReport(Number(created.statusReport.id));
    }
  });
});

describe("impact converters", () => {
  test("protoImpactToDb converts all named impacts", () => {
    expect(protoImpactToDb(PageComponentImpact.OPERATIONAL)).toBe(
      "operational",
    );
    expect(protoImpactToDb(PageComponentImpact.DEGRADED_PERFORMANCE)).toBe(
      "degraded_performance",
    );
    expect(protoImpactToDb(PageComponentImpact.PARTIAL_OUTAGE)).toBe(
      "partial_outage",
    );
    expect(protoImpactToDb(PageComponentImpact.MAJOR_OUTAGE)).toBe(
      "major_outage",
    );
  });

  test("protoImpactToDb throws for UNSPECIFIED and unknown values", () => {
    expect(() => protoImpactToDb(PageComponentImpact.UNSPECIFIED)).toThrow(
      "Invalid component impact",
    );
    expect(() => protoImpactToDb(999 as PageComponentImpact)).toThrow(
      "Invalid component impact",
    );
  });

  test("dbImpactToProto round-trips every DB impact", () => {
    for (const impact of [
      "operational",
      "degraded_performance",
      "partial_outage",
      "major_outage",
    ] as const) {
      expect(protoImpactToDb(dbImpactToProto(impact))).toBe(impact);
    }
  });
});

describe("protoStatusToDb converter", () => {
  test("converts valid statuses correctly", () => {
    expect(protoStatusToDb(StatusReportStatus.INVESTIGATING)).toBe(
      "investigating",
    );
    expect(protoStatusToDb(StatusReportStatus.IDENTIFIED)).toBe("identified");
    expect(protoStatusToDb(StatusReportStatus.MONITORING)).toBe("monitoring");
    expect(protoStatusToDb(StatusReportStatus.RESOLVED)).toBe("resolved");
  });

  test("throws error for UNSPECIFIED status", () => {
    expect(() => protoStatusToDb(StatusReportStatus.UNSPECIFIED)).toThrow(
      "Invalid status value",
    );
  });

  test("throws error for unknown status values", () => {
    // Simulate a new status value being added to the proto
    const unknownStatus = 999 as StatusReportStatus;
    expect(() => protoStatusToDb(unknownStatus)).toThrow(
      "Invalid status value",
    );
  });
});
