import { and, db, eq, isNull, sql } from "@openstatus/db";
import {
  auditLog,
  maintenance,
  maintenancesToPageComponents,
  monitor,
  page,
  pageComponent,
  pageComponentGroup,
  pageSubscriber,
  statusReport,
  statusReportsToPageComponents,
  workspace,
} from "@openstatus/db/src/schema";
import {
  createPage,
  createTestWorkspace,
  createWorkspace,
} from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test, type Mock } from "vitest";

import { app } from "../../../../../index";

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
    `/rpc/openstatus.status_page.v1.StatusPageService/${method}`,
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

const TEST_PREFIX = "rpc-status-page-test";
let testPageId: number;
let testPageSlug: string;
let testPageToDeleteId: number;
let testPageToUpdateId: number;
let testComponentId: number;
let testComponentToDeleteId: number;
let testComponentToUpdateId: number;
let testGroupId: number;
let testGroupToDeleteId: number;
let testGroupToUpdateId: number;
let testMonitorId: number;
let testSubscriberId: number;
let testPasswordPageId: number;
let testPasswordPageSlug: string;

// A second, free-plan workspace: used both for cross-workspace isolation
// assertions and for the plan-limit rejections. Private to this suite because
// sibling suites assert the seeded free workspace owns nothing.
let OTHER_WORKSPACE_ID: number;

beforeAll(async () => {
  OTHER_WORKSPACE_ID = (await createTestWorkspace({ plan: "free" })).workspace
    .id;
  // Enable plan features needed for tests
  await db.run(
    sql`UPDATE workspace SET limits = json_set(COALESCE(limits, '{}'), '$."email-domain-protection"', json('true')) WHERE id = 1`,
  );
  await db.run(
    sql`UPDATE workspace SET limits = json_set(COALESCE(limits, '{}'), '$."ip-restriction"', json('true')) WHERE id = 1`,
  );
  await db.run(
    sql`UPDATE workspace SET limits = json_set(COALESCE(limits, '{}'), '$."no-index"', json('true')) WHERE id = 1`,
  );
  await db.run(
    sql`UPDATE workspace SET limits = json_set(COALESCE(limits, '{}'), '$."status-subscribers"', json('true')) WHERE id = 1`,
  );
  await db.run(
    sql`UPDATE workspace SET limits = json_set(COALESCE(limits, '{}'), '$."custom-theme"', json('true')) WHERE id = 1`,
  );

  // Clean up any existing test data
  await db
    .delete(pageSubscriber)
    .where(eq(pageSubscriber.email, `${TEST_PREFIX}@example.com`));
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component`));
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component-to-delete`));
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component-to-update`));
  await db
    .delete(pageComponentGroup)
    .where(eq(pageComponentGroup.name, `${TEST_PREFIX}-group`));
  await db
    .delete(pageComponentGroup)
    .where(eq(pageComponentGroup.name, `${TEST_PREFIX}-group-to-delete`));
  await db
    .delete(pageComponentGroup)
    .where(eq(pageComponentGroup.name, `${TEST_PREFIX}-group-to-update`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-slug-to-delete`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-slug-to-update`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-password-slug`));
  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-monitor`));

  // Create a test monitor for component tests
  const testMonitor = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: `${TEST_PREFIX}-monitor`,
      url: "https://example.com",
      periodicity: "1m",
      active: true,
      jobType: "http",
    })
    .returning()
    .get();
  testMonitorId = testMonitor.id;

  // Create a test page (published and public for testing public access)
  const testPage = await db
    .insert(page)
    .values({
      workspaceId: 1,
      title: `${TEST_PREFIX}-page`,
      slug: `${TEST_PREFIX}-slug`,
      description: "Test page for status page tests",
      customDomain: "",
      published: true,
      accessType: "public",
    })
    .returning()
    .get();
  testPageId = testPage.id;
  testPageSlug = testPage.slug;

  // Create page to delete
  const pageToDelete = await db
    .insert(page)
    .values({
      workspaceId: 1,
      title: `${TEST_PREFIX}-page-to-delete`,
      slug: `${TEST_PREFIX}-slug-to-delete`,
      description: "Test page to delete",
      customDomain: "",
    })
    .returning()
    .get();
  testPageToDeleteId = pageToDelete.id;

  // Create page to update
  const pageToUpdate = await db
    .insert(page)
    .values({
      workspaceId: 1,
      title: `${TEST_PREFIX}-page-to-update`,
      slug: `${TEST_PREFIX}-slug-to-update`,
      description: "Test page to update",
      customDomain: "",
    })
    .returning()
    .get();
  testPageToUpdateId = pageToUpdate.id;

  // Create a test component group
  const testGroup = await db
    .insert(pageComponentGroup)
    .values({
      workspaceId: 1,
      pageId: testPageId,
      name: `${TEST_PREFIX}-group`,
    })
    .returning()
    .get();
  testGroupId = testGroup.id;

  // Create group to delete
  const groupToDelete = await db
    .insert(pageComponentGroup)
    .values({
      workspaceId: 1,
      pageId: testPageId,
      name: `${TEST_PREFIX}-group-to-delete`,
    })
    .returning()
    .get();
  testGroupToDeleteId = groupToDelete.id;

  // Create group to update
  const groupToUpdate = await db
    .insert(pageComponentGroup)
    .values({
      workspaceId: 1,
      pageId: testPageId,
      name: `${TEST_PREFIX}-group-to-update`,
    })
    .returning()
    .get();
  testGroupToUpdateId = groupToUpdate.id;

  // Create a test component
  const testComponent = await db
    .insert(pageComponent)
    .values({
      workspaceId: 1,
      pageId: testPageId,
      type: "static",
      name: `${TEST_PREFIX}-component`,
      description: "Test component",
      order: 100,
    })
    .returning()
    .get();
  testComponentId = testComponent.id;

  // Create component to delete
  const componentToDelete = await db
    .insert(pageComponent)
    .values({
      workspaceId: 1,
      pageId: testPageId,
      type: "static",
      name: `${TEST_PREFIX}-component-to-delete`,
      description: "Test component to delete",
      order: 101,
    })
    .returning()
    .get();
  testComponentToDeleteId = componentToDelete.id;

  // Create component to update
  const componentToUpdate = await db
    .insert(pageComponent)
    .values({
      workspaceId: 1,
      pageId: testPageId,
      type: "static",
      name: `${TEST_PREFIX}-component-to-update`,
      description: "Test component to update",
      order: 102,
    })
    .returning()
    .get();
  testComponentToUpdateId = componentToUpdate.id;

  // Create a test subscriber
  const testSubscriber = await db
    .insert(pageSubscriber)
    .values({
      pageId: testPageId,
      email: `${TEST_PREFIX}@example.com`,
      token: `${TEST_PREFIX}-token`,
      acceptedAt: new Date(),
    })
    .returning()
    .get();
  testSubscriberId = testSubscriber.id;

  // Create a test page with password protection for read tests
  const passwordPage = await db
    .insert(page)
    .values({
      workspaceId: 1,
      title: `${TEST_PREFIX}-password-page`,
      slug: `${TEST_PREFIX}-password-slug`,
      description: "Password protected test page",
      customDomain: "",
      published: true,
      accessType: "password",
      password: "test-secret-123",
      authEmailDomains: null,
      icon: "https://example.com/icon.png",
    })
    .returning()
    .get();
  testPasswordPageId = passwordPage.id;
  testPasswordPageSlug = passwordPage.slug;
});

afterAll(async () => {
  // Clean up test data in proper order
  await db
    .delete(pageSubscriber)
    .where(eq(pageSubscriber.email, `${TEST_PREFIX}@example.com`));
  await db
    .delete(pageSubscriber)
    .where(eq(pageSubscriber.email, `${TEST_PREFIX}-subscribe@example.com`));

  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component`));
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component-to-delete`));
  await db
    .delete(pageComponent)
    .where(eq(pageComponent.name, `${TEST_PREFIX}-component-to-update`));

  await db
    .delete(pageComponentGroup)
    .where(eq(pageComponentGroup.name, `${TEST_PREFIX}-group`));
  await db
    .delete(pageComponentGroup)
    .where(eq(pageComponentGroup.name, `${TEST_PREFIX}-group-to-delete`));
  await db
    .delete(pageComponentGroup)
    .where(eq(pageComponentGroup.name, `${TEST_PREFIX}-group-to-update`));

  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-slug-to-delete`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-slug-to-update`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-created-slug`));
  await db
    .delete(page)
    .where(eq(page.slug, `${TEST_PREFIX}-locale-create-slug`));
  await db
    .delete(page)
    .where(eq(page.slug, `${TEST_PREFIX}-locale-default-slug`));
  await db
    .delete(page)
    .where(eq(page.slug, `${TEST_PREFIX}-locale-invalid-slug`));
  await db
    .delete(page)
    .where(eq(page.slug, `${TEST_PREFIX}-locale-dedup-slug`));
  await db
    .delete(page)
    .where(eq(page.slug, `${TEST_PREFIX}-i18n-limit-create-slug`));
  await db
    .delete(page)
    .where(eq(page.slug, `${TEST_PREFIX}-i18n-limit-update-slug`));

  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-password-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-icon-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-domain-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-theme-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-pw-create-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-auth-create-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-public-pw-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-limit-ws2-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-trim-domain-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-ip-create-slug`));
  await db.delete(page).where(eq(page.slug, `${TEST_PREFIX}-ip-bare-slug`));
  await db
    .delete(page)
    .where(eq(page.slug, `${TEST_PREFIX}-ip-limit-ws2-slug`));

  await db.delete(monitor).where(eq(monitor.name, `${TEST_PREFIX}-monitor`));
});

// ==========================================================================
// Page CRUD
// ==========================================================================

describe("StatusPageService.CreateStatusPage", () => {
  test("creates a new status page", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-created`,
        description: "A new test page",
        slug: `${TEST_PREFIX}-created-slug`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusPage");
    expect(data.statusPage.title).toBe(`${TEST_PREFIX}-created`);
    expect(data.statusPage.description).toBe("A new test page");
    expect(data.statusPage.slug).toBe(`${TEST_PREFIX}-created-slug`);

    // Clean up
    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("a created page counts requests", async () => {
    const { workspace } = await createTestWorkspace();
    const headers = { "x-openstatus-key": String(workspace.id) };
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-requests`,
        slug: `${TEST_PREFIX}-requests-slug`,
      },
      headers,
    );
    expect(res.status).toBe(200);
    const { statusPage } = await res.json();
    try {
      const overview = await connectRequest(
        "GetStatusPageOverview",
        { id: statusPage.id },
        headers,
      );
      const data = await overview.json();
      expect(data.configuration.metricType).toBe("PAGE_METRIC_TYPE_REQUESTS");
    } finally {
      await db.delete(page).where(eq(page.id, Number(statusPage.id)));
    }
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("CreateStatusPage", {
      title: "Unauthorized test",
      slug: "unauthorized-slug",
    });

    expect(res.status).toBe(401);
  });

  test("returns error when slug already exists", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: "Duplicate slug test",
        slug: testPageSlug, // Already exists
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(409); // AlreadyExists
  });

  test("returns 403 when status page limit is exceeded", async () => {
    // First, create a page for workspace 2 to hit the limit
    const firstPage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-limit-test`,
        slug: `${TEST_PREFIX}-limit-test-slug`,
        description: "First page for limit test",
        customDomain: "",
      })
      .returning()
      .get();

    try {
      // Try to create a second page - should fail with PermissionDenied
      const res = await connectRequest(
        "CreateStatusPage",
        {
          title: `${TEST_PREFIX}-limit-exceeded`,
          description: "Should fail due to limit",
          slug: `${TEST_PREFIX}-limit-exceeded-slug`,
        },
        { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
      );

      expect(res.status).toBe(403); // PermissionDenied

      const data = await res.json();
      expect(data.message).toContain("Upgrade for more status pages");
    } finally {
      // Clean up
      await db.delete(page).where(eq(page.id, firstPage.id));
    }
  });

  test("creates a status page with a custom theme", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-custom-theme`,
        slug: `${TEST_PREFIX}-custom-theme-slug`,
        customTheme: { light: { "--primary": "hsl(24 94% 50%)" } },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.customTheme?.light).toEqual({
      "--primary": "hsl(24 94% 50%)",
    });

    // Clean up
    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("returns 403 when creating with custom theme on free plan", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-custom-theme-denied`,
        slug: `${TEST_PREFIX}-custom-theme-denied-slug`,
        customTheme: { light: { "--primary": "red" } },
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);

    const data = await res.json();
    expect(data.message).toContain("Upgrade for custom theme");
  });
});

describe("StatusPageService.GetStatusPage", () => {
  test("returns status page by ID", async () => {
    const res = await connectRequest(
      "GetStatusPage",
      { id: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusPage");
    expect(data.statusPage.id).toBe(String(testPageId));
    expect(data.statusPage.slug).toBe(testPageSlug);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetStatusPage", {
      id: String(testPageId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent status page", async () => {
    const res = await connectRequest(
      "GetStatusPage",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when ID is empty", async () => {
    const res = await connectRequest(
      "GetStatusPage",
      { id: "" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for status page in different workspace", async () => {
    // Create page in workspace 2
    const otherPage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace`,
        slug: `${TEST_PREFIX}-other-workspace-slug`,
        description: "Other workspace page",
        customDomain: "",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPage",
        { id: String(otherPage.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(page).where(eq(page.id, otherPage.id));
    }
  });
});

describe("StatusPageService.GetPageComponent", () => {
  test("returns component by ID", async () => {
    const res = await connectRequest(
      "GetPageComponent",
      { id: String(testComponentId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("component");
    expect(data.component.id).toBe(String(testComponentId));
    expect(data.component.name).toBe(`${TEST_PREFIX}-component`);
    expect(data.component.pageId).toBe(String(testPageId));
    expect(data.component.type).toBe("PAGE_COMPONENT_TYPE_STATIC");
    // proto3 omits default-valued scalars from JSON, so an unset monitor
    // arrives as either "" or undefined.
    expect(data.component.monitorId ?? "").toBe("");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetPageComponent", {
      id: String(testComponentId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent component", async () => {
    const res = await connectRequest(
      "GetPageComponent",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when ID is empty", async () => {
    const res = await connectRequest(
      "GetPageComponent",
      { id: "" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 404 for component in different workspace", async () => {
    const otherPage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-other-workspace-component`,
        slug: `${TEST_PREFIX}-other-workspace-component-slug`,
        description: "Other workspace page",
        customDomain: "",
      })
      .returning()
      .get();

    const otherComponent = await db
      .insert(pageComponent)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        pageId: otherPage.id,
        type: "static",
        name: `${TEST_PREFIX}-other-workspace-component`,
        description: "Other workspace component",
        order: 100,
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetPageComponent",
        { id: String(otherComponent.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db
        .delete(pageComponent)
        .where(eq(pageComponent.id, otherComponent.id));
      await db.delete(page).where(eq(page.id, otherPage.id));
    }
  });
});

describe("StatusPageService.ListStatusPages", () => {
  test("returns status pages for authenticated workspace", async () => {
    const res = await connectRequest(
      "ListStatusPages",
      {},
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusPages");
    expect(Array.isArray(data.statusPages)).toBe(true);
    expect(data).toHaveProperty("totalSize");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("ListStatusPages", {});

    expect(res.status).toBe(401);
  });

  test("respects limit parameter", async () => {
    const res = await connectRequest(
      "ListStatusPages",
      { limit: 1 },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPages?.length || 0).toBeLessThanOrEqual(1);
  });

  test("respects offset parameter", async () => {
    // Isolate in a dedicated workspace so concurrent page inserts/deletes on
    // the seeded workspace can't shift the pagination window mid-test. In
    // dev/test the `x-openstatus-key` header is the workspace id.
    const ws = await createWorkspace();
    const key = String(ws.id);
    await createPage(ws.id);
    await createPage(ws.id);

    try {
      const res1 = await connectRequest(
        "ListStatusPages",
        { limit: 1, offset: 0 },
        { "x-openstatus-key": key },
      );
      const res2 = await connectRequest(
        "ListStatusPages",
        { limit: 1, offset: 1 },
        { "x-openstatus-key": key },
      );
      const data1 = await res1.json();
      const data2 = await res2.json();

      expect(data1.totalSize).toBe(2);
      expect(data1.statusPages).toHaveLength(1);
      expect(data2.statusPages).toHaveLength(1);
      expect(data1.statusPages[0].id).not.toBe(data2.statusPages[0].id);
    } finally {
      await db.delete(page).where(eq(page.workspaceId, ws.id));
      await db.delete(workspace).where(eq(workspace.id, ws.id));
    }
  });
});

describe("StatusPageService.UpdateStatusPage", () => {
  test("updates status page title", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        title: `${TEST_PREFIX}-updated-title`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusPage");
    expect(data.statusPage.title).toBe(`${TEST_PREFIX}-updated-title`);

    // Restore original title
    await db
      .update(page)
      .set({ title: `${TEST_PREFIX}-page-to-update` })
      .where(eq(page.id, testPageToUpdateId));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateStatusPage", {
      id: String(testPageToUpdateId),
      title: "Unauthorized update",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent status page", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      { id: "99999", title: "Non-existent update" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when slug conflicts with another page", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        slug: testPageSlug, // Already exists on another page
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(409);
  });

  test("updates locale settings", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        defaultLocale: "LOCALE_FR",
        locales: ["LOCALE_EN", "LOCALE_FR", "LOCALE_DE"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_FR");
    expect(data.statusPage.locales).toEqual([
      "LOCALE_EN",
      "LOCALE_FR",
      "LOCALE_DE",
    ]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageToUpdateId));
  });

  // `locales` is `repeated`, so an omitted field is indistinguishable from an
  // empty one — both have to mean "keep", or every partial update would drop
  // the page's languages.
  test("keeps locales when field is omitted", async () => {
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: ["en", "fr"] })
      .where(eq(page.id, testPageToUpdateId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        title: `${TEST_PREFIX}-no-locale-change`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_FR"]);
    expect(data.statusPage.defaultLocale).toBe("LOCALE_EN");

    // Restore defaults
    await db
      .update(page)
      .set({
        title: `${TEST_PREFIX}-page-to-update`,
        defaultLocale: "en",
        locales: null,
      })
      .where(eq(page.id, testPageToUpdateId));
  });

  test("keeps locales when an empty list is sent", async () => {
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: ["en", "fr"] })
      .where(eq(page.id, testPageToUpdateId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        locales: [],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_FR"]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageToUpdateId));
  });

  test("keeps the default locale when LOCALE_UNSPECIFIED is sent", async () => {
    await db
      .update(page)
      .set({ defaultLocale: "fr", locales: ["en", "fr"] })
      .where(eq(page.id, testPageToUpdateId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        defaultLocale: "LOCALE_UNSPECIFIED",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    // Must not silently fall back to "en"
    expect(data.statusPage.defaultLocale).toBe("LOCALE_FR");
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_FR"]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageToUpdateId));
  });

  test("still replaces locales when a non-empty list is sent", async () => {
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: ["en", "fr"] })
      .where(eq(page.id, testPageToUpdateId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        defaultLocale: "LOCALE_DE",
        locales: ["LOCALE_DE", "LOCALE_EN"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_DE");
    expect(data.statusPage.locales).toEqual(["LOCALE_DE", "LOCALE_EN"]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageToUpdateId));
  });

  test("updates and clears the custom theme", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        customTheme: {
          light: { "--primary": "hsl(24 94% 50%)" },
          dark: { "--background": "oklch(0.2 0 0)" },
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.customTheme?.light).toEqual({
      "--primary": "hsl(24 94% 50%)",
    });
    expect(data.statusPage.customTheme?.dark).toEqual({
      "--background": "oklch(0.2 0 0)",
    });

    // Empty message clears the stored overrides
    const clearRes = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        customTheme: {},
      },
      { "x-openstatus-key": "1" },
    );

    expect(clearRes.status).toBe(200);

    const clearData = await clearRes.json();
    expect(clearData.statusPage.customTheme).toBeUndefined();
  });

  test("keeps the custom theme when the field is omitted or null", async () => {
    await db
      .update(page)
      .set({ customTheme: { light: { "--primary": "red" } } })
      .where(eq(page.id, testPageToUpdateId));

    try {
      // Omitted field — unrelated update must not touch the stored theme
      const omitRes = await connectRequest(
        "UpdateStatusPage",
        {
          id: String(testPageToUpdateId),
          title: `${TEST_PREFIX}-page-to-update`,
        },
        { "x-openstatus-key": "1" },
      );

      expect(omitRes.status).toBe(200);

      const omitData = await omitRes.json();
      expect(omitData.statusPage.customTheme?.light).toEqual({
        "--primary": "red",
      });

      // Explicit null — proto3 JSON treats null as absent, so it keeps too
      const nullRes = await connectRequest(
        "UpdateStatusPage",
        {
          id: String(testPageToUpdateId),
          customTheme: null,
        },
        { "x-openstatus-key": "1" },
      );

      expect(nullRes.status).toBe(200);

      const nullData = await nullRes.json();
      expect(nullData.statusPage.customTheme?.light).toEqual({
        "--primary": "red",
      });
    } finally {
      await db
        .update(page)
        .set({ customTheme: null })
        .where(eq(page.id, testPageToUpdateId));
    }
  });

  test("rejects unsafe custom theme values", async () => {
    for (const value of [
      "</style><script>alert(1)</script>",
      "red;} body { background: red",
      "",
    ]) {
      const res = await connectRequest(
        "UpdateStatusPage",
        {
          id: String(testPageToUpdateId),
          customTheme: { light: { "--primary": value } },
        },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(400);
    }
  });

  test("rejects unknown custom theme variables", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        customTheme: { light: { "--not-a-var": "red" } },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 403 when updating custom theme on free plan", async () => {
    const freePage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-free-theme`,
        slug: `${TEST_PREFIX}-free-theme-slug`,
        description: "",
        customDomain: "",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "UpdateStatusPage",
        {
          id: String(freePage.id),
          customTheme: { light: { "--primary": "red" } },
        },
        { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
      );

      expect(res.status).toBe(403);

      const data = await res.json();
      expect(data.message).toContain("Upgrade for custom theme");
    } finally {
      await db.delete(page).where(eq(page.id, freePage.id));
    }
  });
});

// ==========================================================================
// Locale Support
// ==========================================================================

describe("StatusPageService locale fields", () => {
  test("creates a page with locale settings", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-locale-create`,
        slug: `${TEST_PREFIX}-locale-create-slug`,
        defaultLocale: "LOCALE_DE",
        locales: ["LOCALE_EN", "LOCALE_DE"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_DE");
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_DE"]);

    // Clean up
    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("creates a page with default locale when none specified", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-locale-default`,
        slug: `${TEST_PREFIX}-locale-default-slug`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_EN");
    // ConnectRPC omits empty repeated fields in JSON
    expect(data.statusPage.locales ?? []).toEqual([]);

    // Clean up
    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("returns locale fields in GetStatusPage", async () => {
    // Set locale on test page
    await db
      .update(page)
      .set({ defaultLocale: "fr", locales: ["en", "fr"] })
      .where(eq(page.id, testPageId));

    const res = await connectRequest(
      "GetStatusPage",
      { id: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_FR");
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_FR"]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageId));
  });

  test("returns locale fields in GetStatusPageContent", async () => {
    await db
      .update(page)
      .set({ defaultLocale: "de", locales: ["en", "de"] })
      .where(eq(page.id, testPageId));

    const res = await connectRequest(
      "GetStatusPageContent",
      { slug: testPageSlug },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_DE");
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_DE"]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageId));
  });

  test("create returns 400 when defaultLocale is not in locales", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-locale-invalid`,
        slug: `${TEST_PREFIX}-locale-invalid-slug`,
        defaultLocale: "LOCALE_FR",
        locales: ["LOCALE_EN", "LOCALE_DE"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);

    const data = await res.json();
    expect(data.message).toContain(
      "Default locale must be included in the locales list",
    );
  });

  test("update returns 400 when defaultLocale is not in locales", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        defaultLocale: "LOCALE_FR",
        locales: ["LOCALE_EN", "LOCALE_DE"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);

    const data = await res.json();
    expect(data.message).toContain(
      "Default locale must be included in the locales list",
    );
  });

  test("create deduplicates locales", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-locale-dedup`,
        slug: `${TEST_PREFIX}-locale-dedup-slug`,
        defaultLocale: "LOCALE_EN",
        locales: ["LOCALE_EN", "LOCALE_EN", "LOCALE_DE"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_DE"]);

    // Clean up
    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("update deduplicates locales", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        defaultLocale: "LOCALE_EN",
        locales: ["LOCALE_EN", "LOCALE_EN", "LOCALE_DE", "LOCALE_DE"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_DE"]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageToUpdateId));
  });

  test("returns distinct enum values for tr, hi, ko and ja", async () => {
    await db
      .update(page)
      .set({ defaultLocale: "ja", locales: ["en", "tr", "hi", "ko", "ja"] })
      .where(eq(page.id, testPageId));

    const res = await connectRequest(
      "GetStatusPage",
      { id: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_JA");
    expect(data.statusPage.locales).toEqual([
      "LOCALE_EN",
      "LOCALE_TR",
      "LOCALE_HI",
      "LOCALE_KO",
      "LOCALE_JA",
    ]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageId));
  });

  test("round-trips tr, hi, ko and ja through update", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        defaultLocale: "LOCALE_TR",
        locales: ["LOCALE_TR", "LOCALE_HI", "LOCALE_KO", "LOCALE_JA"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_TR");
    expect(data.statusPage.locales).toEqual([
      "LOCALE_TR",
      "LOCALE_HI",
      "LOCALE_KO",
      "LOCALE_JA",
    ]);

    const stored = await db
      .select()
      .from(page)
      .where(eq(page.id, testPageToUpdateId))
      .get();
    expect(stored?.defaultLocale).toBe("tr");
    expect(stored?.locales).toEqual(["tr", "hi", "ko", "ja"]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageToUpdateId));
  });
});

// ==========================================================================
// i18n Plan Limits
// ==========================================================================

describe("StatusPageService i18n plan limits", () => {
  test("create rejects defaultLocale on free plan", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-i18n-limit-create`,
        slug: `${TEST_PREFIX}-i18n-limit-create-slug`,
        defaultLocale: "LOCALE_DE",
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);

    const data = await res.json();
    expect(data.message).toContain("Upgrade to configure locales");
  });

  test("create rejects locales on free plan", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-i18n-limit-create`,
        slug: `${TEST_PREFIX}-i18n-limit-create-slug`,
        locales: ["LOCALE_EN", "LOCALE_FR"],
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);

    const data = await res.json();
    expect(data.message).toContain("Upgrade to configure locales");
  });

  test("update rejects defaultLocale on free plan", async () => {
    // Create a page for workspace 2
    const testPage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-i18n-limit-update`,
        slug: `${TEST_PREFIX}-i18n-limit-update-slug`,
        description: "",
        customDomain: "",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "UpdateStatusPage",
        {
          id: String(testPage.id),
          defaultLocale: "LOCALE_FR",
        },
        { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
      );

      expect(res.status).toBe(403);

      const data = await res.json();
      expect(data.message).toContain("Upgrade to configure locales");
    } finally {
      await db.delete(page).where(eq(page.id, testPage.id));
    }
  });

  test("update rejects locales on free plan", async () => {
    // Create a page for workspace 2
    const testPage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-i18n-limit-update`,
        slug: `${TEST_PREFIX}-i18n-limit-update-slug`,
        description: "",
        customDomain: "",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "UpdateStatusPage",
        {
          id: String(testPage.id),
          locales: ["LOCALE_EN", "LOCALE_FR"],
        },
        { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
      );

      expect(res.status).toBe(403);

      const data = await res.json();
      expect(data.message).toContain("Upgrade to configure locales");
    } finally {
      await db.delete(page).where(eq(page.id, testPage.id));
    }
  });

  test("create allows locale settings on paid plan", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-i18n-limit-create`,
        slug: `${TEST_PREFIX}-i18n-limit-create-slug`,
        defaultLocale: "LOCALE_DE",
        locales: ["LOCALE_EN", "LOCALE_DE"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_DE");
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_DE"]);

    // Clean up
    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("update allows locale settings on paid plan", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPageToUpdateId),
        defaultLocale: "LOCALE_FR",
        locales: ["LOCALE_EN", "LOCALE_FR"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.defaultLocale).toBe("LOCALE_FR");
    expect(data.statusPage.locales).toEqual(["LOCALE_EN", "LOCALE_FR"]);

    // Restore defaults
    await db
      .update(page)
      .set({ defaultLocale: "en", locales: null })
      .where(eq(page.id, testPageToUpdateId));
  });
});

describe("StatusPageService.DeleteStatusPage", () => {
  test("successfully deletes existing status page", async () => {
    const res = await connectRequest(
      "DeleteStatusPage",
      { id: String(testPageToDeleteId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Verify it's deleted
    const deleted = await db
      .select()
      .from(page)
      .where(eq(page.id, testPageToDeleteId))
      .get();
    expect(deleted).toBeUndefined();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("DeleteStatusPage", { id: "1" });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent status page", async () => {
    const res = await connectRequest(
      "DeleteStatusPage",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });
});

// ==========================================================================
// Component Management
// ==========================================================================

describe("StatusPageService.AddMonitorComponent", () => {
  test("adds a public monitor component and toggles it back to private", async () => {
    const res = await connectRequest(
      "AddMonitorComponent",
      {
        pageId: String(testPageId),
        monitorId: String(testMonitorId),
        name: `${TEST_PREFIX}-public-monitor-component`,
        public: true,
      },
      { "x-openstatus-key": "1" },
    );
    expect(res.status).toBe(200);
    const { component } = await res.json();
    try {
      expect(component.public).toBe(true);

      const updated = await connectRequest(
        "UpdateComponent",
        { id: component.id, public: false },
        { "x-openstatus-key": "1" },
      );
      expect(updated.status).toBe(200);
      // proto3 JSON omits a false bool
      expect((await updated.json()).component.public ?? false).toBe(false);
    } finally {
      await db
        .delete(pageComponent)
        .where(eq(pageComponent.id, Number(component.id)));
    }
  });

  test("adds monitor component to page", async () => {
    const res = await connectRequest(
      "AddMonitorComponent",
      {
        pageId: String(testPageId),
        monitorId: String(testMonitorId),
        name: `${TEST_PREFIX}-monitor-component`,
        order: 200,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("component");
    expect(data.component.name).toBe(`${TEST_PREFIX}-monitor-component`);
    expect(data.component.type).toBe("PAGE_COMPONENT_TYPE_MONITOR");
    expect(data.component.monitorId).toBe(String(testMonitorId));

    // Clean up
    await db
      .delete(pageComponent)
      .where(eq(pageComponent.id, Number(data.component.id)));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("AddMonitorComponent", {
      pageId: String(testPageId),
      monitorId: String(testMonitorId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "AddMonitorComponent",
      {
        pageId: "99999",
        monitorId: String(testMonitorId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 404 for non-existent monitor", async () => {
    const res = await connectRequest(
      "AddMonitorComponent",
      {
        pageId: String(testPageId),
        monitorId: "99999",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("adds component with group", async () => {
    const res = await connectRequest(
      "AddMonitorComponent",
      {
        pageId: String(testPageId),
        monitorId: String(testMonitorId),
        name: `${TEST_PREFIX}-monitor-component-grouped`,
        groupId: String(testGroupId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.component.groupId).toBe(String(testGroupId));

    // Clean up
    await db
      .delete(pageComponent)
      .where(eq(pageComponent.id, Number(data.component.id)));
  });

  test("returns 403 when page component limit is exceeded", async () => {
    // Workspace 2 is on free plan with page-components limit of 3
    // Create a page for workspace 2
    const limitTestPage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-component-limit-test`,
        slug: `${TEST_PREFIX}-component-limit-test-slug`,
        description: "Page for component limit test",
        customDomain: "",
      })
      .returning()
      .get();

    // Create a monitor for workspace 2
    const limitTestMonitor = await db
      .insert(monitor)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        name: `${TEST_PREFIX}-limit-monitor`,
        url: "https://example.com",
        periodicity: "1m",
        active: true,
        jobType: "http",
      })
      .returning()
      .get();

    // Create 3 components to hit the limit
    const createdComponentIds: number[] = [];
    for (let i = 0; i < 3; i++) {
      const component = await db
        .insert(pageComponent)
        .values({
          workspaceId: OTHER_WORKSPACE_ID,
          pageId: limitTestPage.id,
          type: "static",
          name: `${TEST_PREFIX}-limit-component-${i}`,
          order: i,
        })
        .returning()
        .get();
      createdComponentIds.push(component.id);
    }

    try {
      // Try to add a 4th component - should fail with PermissionDenied
      const res = await connectRequest(
        "AddMonitorComponent",
        {
          pageId: String(limitTestPage.id),
          monitorId: String(limitTestMonitor.id),
          name: `${TEST_PREFIX}-limit-exceeded-component`,
        },
        { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
      );

      expect(res.status).toBe(403); // PermissionDenied

      const data = await res.json();
      expect(data.message).toContain("Upgrade for more page components");
    } finally {
      // Clean up
      for (const id of createdComponentIds) {
        await db.delete(pageComponent).where(eq(pageComponent.id, id));
      }
      await db.delete(monitor).where(eq(monitor.id, limitTestMonitor.id));
      await db.delete(page).where(eq(page.id, limitTestPage.id));
    }
  });
});

describe("StatusPageService.AddStaticComponent", () => {
  test("adds static component to page", async () => {
    const res = await connectRequest(
      "AddStaticComponent",
      {
        pageId: String(testPageId),
        name: `${TEST_PREFIX}-static-component`,
        description: "Static service",
        order: 300,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("component");
    expect(data.component.name).toBe(`${TEST_PREFIX}-static-component`);
    expect(data.component.type).toBe("PAGE_COMPONENT_TYPE_STATIC");
    expect(data.component.description).toBe("Static service");

    // Clean up
    await db
      .delete(pageComponent)
      .where(eq(pageComponent.id, Number(data.component.id)));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("AddStaticComponent", {
      pageId: String(testPageId),
      name: "Unauthorized component",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "AddStaticComponent",
      {
        pageId: "99999",
        name: "Component for non-existent page",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 403 when page component limit is exceeded", async () => {
    // Workspace 2 is on free plan with page-components limit of 3
    // Create a page for workspace 2
    const limitTestPage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-static-limit-test`,
        slug: `${TEST_PREFIX}-static-limit-test-slug`,
        description: "Page for static component limit test",
        customDomain: "",
      })
      .returning()
      .get();

    // Create 3 components to hit the limit
    const createdComponentIds: number[] = [];
    for (let i = 0; i < 3; i++) {
      const component = await db
        .insert(pageComponent)
        .values({
          workspaceId: OTHER_WORKSPACE_ID,
          pageId: limitTestPage.id,
          type: "static",
          name: `${TEST_PREFIX}-static-limit-component-${i}`,
          order: i,
        })
        .returning()
        .get();
      createdComponentIds.push(component.id);
    }

    try {
      // Try to add a 4th component - should fail with PermissionDenied
      const res = await connectRequest(
        "AddStaticComponent",
        {
          pageId: String(limitTestPage.id),
          name: `${TEST_PREFIX}-static-limit-exceeded`,
          description: "Should fail due to limit",
        },
        { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
      );

      expect(res.status).toBe(403); // PermissionDenied

      const data = await res.json();
      expect(data.message).toContain("Upgrade for more page components");
    } finally {
      // Clean up
      for (const id of createdComponentIds) {
        await db.delete(pageComponent).where(eq(pageComponent.id, id));
      }
      await db.delete(page).where(eq(page.id, limitTestPage.id));
    }
  });
});

describe("StatusPageService.RemoveComponent", () => {
  test("successfully removes component", async () => {
    const res = await connectRequest(
      "RemoveComponent",
      { id: String(testComponentToDeleteId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Verify it's deleted
    const deleted = await db
      .select()
      .from(pageComponent)
      .where(eq(pageComponent.id, testComponentToDeleteId))
      .get();
    expect(deleted).toBeUndefined();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("RemoveComponent", { id: "1" });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent component", async () => {
    const res = await connectRequest(
      "RemoveComponent",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("emits a page_component.delete audit row", async () => {
    // Routing through `deletePageComponent` is what wires the audit row
    // — the previous inline `db.delete(pageComponent)` skipped it.
    const component = await db
      .insert(pageComponent)
      .values({
        workspaceId: 1,
        pageId: testPageId,
        type: "static",
        monitorId: null,
        name: `${TEST_PREFIX}-component-audit`,
        order: 0,
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "RemoveComponent",
        { id: String(component.id) },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);

      const row = await db
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.workspaceId, 1),
            eq(auditLog.entityType, "page_component"),
            eq(auditLog.entityId, String(component.id)),
            eq(auditLog.action, "page_component.delete"),
          ),
        )
        .get();
      expect(row).toBeDefined();
    } finally {
      // Neither delete goes by the component id alone: once RemoveComponent
      // has removed the row, SQLite can hand its id to another suite's insert.
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.workspaceId, 1),
            eq(auditLog.entityType, "page_component"),
            eq(auditLog.entityId, String(component.id)),
            eq(auditLog.action, "page_component.delete"),
          ),
        );
      await db
        .delete(pageComponent)
        .where(
          and(
            eq(pageComponent.id, component.id),
            eq(pageComponent.name, component.name),
          ),
        );
    }
  });
});

describe("StatusPageService.UpdateComponent", () => {
  test("updates component name", async () => {
    const res = await connectRequest(
      "UpdateComponent",
      {
        id: String(testComponentToUpdateId),
        name: `${TEST_PREFIX}-component-updated`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("component");
    expect(data.component.name).toBe(`${TEST_PREFIX}-component-updated`);

    // Restore original name
    await db
      .update(pageComponent)
      .set({ name: `${TEST_PREFIX}-component-to-update` })
      .where(eq(pageComponent.id, testComponentToUpdateId));
  });

  test("updates component group", async () => {
    const res = await connectRequest(
      "UpdateComponent",
      {
        id: String(testComponentToUpdateId),
        groupId: String(testGroupId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.component.groupId).toBe(String(testGroupId));

    // Remove from group
    await db
      .update(pageComponent)
      .set({ groupId: null })
      .where(eq(pageComponent.id, testComponentToUpdateId));
  });

  test("rejects public on a static component", async () => {
    const res = await connectRequest(
      "UpdateComponent",
      { id: String(testComponentToUpdateId), public: true },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateComponent", {
      id: String(testComponentToUpdateId),
      name: "Unauthorized update",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent component", async () => {
    const res = await connectRequest(
      "UpdateComponent",
      { id: "99999", name: "Non-existent update" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 404 for non-existent group", async () => {
    const res = await connectRequest(
      "UpdateComponent",
      {
        id: String(testComponentToUpdateId),
        groupId: "99999",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });
});

// A group belongs to exactly one page. Workspace scope alone would let a
// component be filed under a group from a sibling page.
describe("StatusPageService — component group must be on the same page", () => {
  let otherPageId: number;
  let otherGroupId: number;

  beforeAll(async () => {
    await db
      .delete(pageComponentGroup)
      .where(eq(pageComponentGroup.name, `${TEST_PREFIX}-other-group`));
    await db
      .delete(page)
      .where(eq(page.slug, `${TEST_PREFIX}-other-page-slug`));

    const otherPage = await db
      .insert(page)
      .values({
        workspaceId: 1,
        title: `${TEST_PREFIX}-other-page`,
        slug: `${TEST_PREFIX}-other-page-slug`,
        description: "Second page, owns a group of its own",
        customDomain: "",
      })
      .returning()
      .get();
    otherPageId = otherPage.id;

    const otherGroup = await db
      .insert(pageComponentGroup)
      .values({
        workspaceId: 1,
        pageId: otherPageId,
        name: `${TEST_PREFIX}-other-group`,
      })
      .returning()
      .get();
    otherGroupId = otherGroup.id;
  });

  afterAll(async () => {
    await db
      .delete(pageComponentGroup)
      .where(eq(pageComponentGroup.id, otherGroupId));
    await db.delete(page).where(eq(page.id, otherPageId));
  });

  test("AddMonitorComponent rejects a group from another page", async () => {
    const res = await connectRequest(
      "AddMonitorComponent",
      {
        pageId: String(testPageId),
        monitorId: String(testMonitorId),
        name: `${TEST_PREFIX}-cross-page-monitor`,
        groupId: String(otherGroupId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("AddStaticComponent rejects a group from another page", async () => {
    const res = await connectRequest(
      "AddStaticComponent",
      {
        pageId: String(testPageId),
        name: `${TEST_PREFIX}-cross-page-static`,
        groupId: String(otherGroupId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("UpdateComponent rejects a group from another page", async () => {
    const res = await connectRequest(
      "UpdateComponent",
      {
        id: String(testComponentToUpdateId),
        groupId: String(otherGroupId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);

    const stored = await db
      .select()
      .from(pageComponent)
      .where(eq(pageComponent.id, testComponentToUpdateId))
      .get();
    expect(stored?.groupId ?? null).toBe(null);
  });

  test("a group on the same page is still accepted", async () => {
    const res = await connectRequest(
      "AddStaticComponent",
      {
        pageId: String(testPageId),
        name: `${TEST_PREFIX}-same-page-static`,
        groupId: String(testGroupId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.component.groupId).toBe(String(testGroupId));

    await db
      .delete(pageComponent)
      .where(eq(pageComponent.id, Number(data.component.id)));
  });
});

// ==========================================================================
// Component Groups
// ==========================================================================

describe("StatusPageService.CreateComponentGroup", () => {
  test("creates a new component group", async () => {
    const res = await connectRequest(
      "CreateComponentGroup",
      {
        pageId: String(testPageId),
        name: `${TEST_PREFIX}-new-group`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("group");
    expect(data.group.name).toBe(`${TEST_PREFIX}-new-group`);
    expect(data.group.pageId).toBe(String(testPageId));

    // Clean up
    await db
      .delete(pageComponentGroup)
      .where(eq(pageComponentGroup.id, Number(data.group.id)));
  });

  test("creates a component group with defaultOpen true", async () => {
    const res = await connectRequest(
      "CreateComponentGroup",
      {
        pageId: String(testPageId),
        name: `${TEST_PREFIX}-open-group`,
        defaultOpen: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("group");
    expect(data.group.name).toBe(`${TEST_PREFIX}-open-group`);
    expect(data.group.defaultOpen).toBe(true);

    // Verify persisted in DB
    const dbGroup = await db
      .select()
      .from(pageComponentGroup)
      .where(eq(pageComponentGroup.id, Number(data.group.id)))
      .get();
    expect(dbGroup?.defaultOpen).toBe(true);

    // Clean up
    await db
      .delete(pageComponentGroup)
      .where(eq(pageComponentGroup.id, Number(data.group.id)));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("CreateComponentGroup", {
      pageId: String(testPageId),
      name: "Unauthorized group",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "CreateComponentGroup",
      {
        pageId: "99999",
        name: "Group for non-existent page",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });
});

describe("StatusPageService.DeleteComponentGroup", () => {
  test("successfully deletes component group", async () => {
    const res = await connectRequest(
      "DeleteComponentGroup",
      { id: String(testGroupToDeleteId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Verify it's deleted
    const deleted = await db
      .select()
      .from(pageComponentGroup)
      .where(eq(pageComponentGroup.id, testGroupToDeleteId))
      .get();
    expect(deleted).toBeUndefined();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("DeleteComponentGroup", { id: "1" });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent group", async () => {
    const res = await connectRequest(
      "DeleteComponentGroup",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });
});

describe("StatusPageService.UpdateComponentGroup", () => {
  test("updates component group name", async () => {
    const res = await connectRequest(
      "UpdateComponentGroup",
      {
        id: String(testGroupToUpdateId),
        name: `${TEST_PREFIX}-group-updated`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("group");
    expect(data.group.name).toBe(`${TEST_PREFIX}-group-updated`);

    // Restore original name
    await db
      .update(pageComponentGroup)
      .set({ name: `${TEST_PREFIX}-group-to-update` })
      .where(eq(pageComponentGroup.id, testGroupToUpdateId));
  });

  test("updates component group defaultOpen to true", async () => {
    const res = await connectRequest(
      "UpdateComponentGroup",
      {
        id: String(testGroupToUpdateId),
        defaultOpen: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("group");
    expect(data.group.defaultOpen).toBe(true);

    // Verify persisted in DB
    const dbGroup = await db
      .select()
      .from(pageComponentGroup)
      .where(eq(pageComponentGroup.id, testGroupToUpdateId))
      .get();
    expect(dbGroup?.defaultOpen).toBe(true);

    // Restore original value
    await db
      .update(pageComponentGroup)
      .set({ defaultOpen: false })
      .where(eq(pageComponentGroup.id, testGroupToUpdateId));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UpdateComponentGroup", {
      id: String(testGroupToUpdateId),
      name: "Unauthorized update",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent group", async () => {
    const res = await connectRequest(
      "UpdateComponentGroup",
      { id: "99999", name: "Non-existent update" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });
});

// ==========================================================================
// Subscribers
// ==========================================================================

const subscriptionSpies = (globalThis as Record<string, unknown>)
  .__subscriptionSpies as {
  sendVerification: Mock;
};

describe("StatusPageService.SubscribeToPage", () => {
  test("subscribes new user to page", async () => {
    subscriptionSpies.sendVerification.mockClear();

    const res = await connectRequest(
      "SubscribeToPage",
      {
        pageId: String(testPageId),
        email: `${TEST_PREFIX}-subscribe@example.com`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("subscriber");
    expect(data.subscriber.email).toBe(`${TEST_PREFIX}-subscribe@example.com`);
    expect(data.subscriber.pageId).toBe(String(testPageId));
    expect(subscriptionSpies.sendVerification).toHaveBeenCalledTimes(1);

    // Clean up
    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)));
  });

  test("returns existing subscriber when already subscribed", async () => {
    subscriptionSpies.sendVerification.mockClear();

    const res = await connectRequest(
      "SubscribeToPage",
      {
        pageId: String(testPageId),
        email: `${TEST_PREFIX}@example.com`, // Already exists and verified
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("subscriber");
    expect(data.subscriber.id).toBe(String(testSubscriberId));
    expect(subscriptionSpies.sendVerification).not.toHaveBeenCalled();
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("SubscribeToPage", {
      pageId: String(testPageId),
      email: "unauthorized@example.com",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "SubscribeToPage",
      {
        pageId: "99999",
        email: "test@example.com",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 403 when status-subscribers limit is disabled", async () => {
    const res = await connectRequest(
      "SubscribeToPage",
      {
        pageId: "1",
        email: "test@example.com",
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);
  });

  test("returns subscriber even if email sending fails", async () => {
    subscriptionSpies.sendVerification.mockImplementationOnce(() => {
      throw new Error("Resend API failure");
    });

    const res = await connectRequest(
      "SubscribeToPage",
      {
        pageId: String(testPageId),
        email: `${TEST_PREFIX}-emailfail@example.com`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("subscriber");
    expect(data.subscriber.email).toBe(`${TEST_PREFIX}-emailfail@example.com`);

    // Clean up
    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)));
  });

  test("re-subscribing a pending subscriber re-sends verification email", async () => {
    // First subscribe
    const res1 = await connectRequest(
      "SubscribeToPage",
      {
        pageId: String(testPageId),
        email: `${TEST_PREFIX}-resend@example.com`,
      },
      { "x-openstatus-key": "1" },
    );
    expect(res1.status).toBe(200);

    subscriptionSpies.sendVerification.mockClear();

    // Subscribe again with the same email
    const res2 = await connectRequest(
      "SubscribeToPage",
      {
        pageId: String(testPageId),
        email: `${TEST_PREFIX}-resend@example.com`,
      },
      { "x-openstatus-key": "1" },
    );
    expect(res2.status).toBe(200);
    expect(subscriptionSpies.sendVerification).toHaveBeenCalledTimes(1);

    // Clean up
    const data = await res2.json();
    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)));
  });
});

describe("StatusPageService.UnsubscribeFromPage", () => {
  test("unsubscribes by email", async () => {
    // First subscribe a new user
    const subscribeRes = await connectRequest(
      "SubscribeToPage",
      {
        pageId: String(testPageId),
        email: `${TEST_PREFIX}-unsub-email@example.com`,
      },
      { "x-openstatus-key": "1" },
    );
    const subscribeData = await subscribeRes.json();

    // Then unsubscribe
    const res = await connectRequest(
      "UnsubscribeFromPage",
      {
        pageId: String(testPageId),
        email: `${TEST_PREFIX}-unsub-email@example.com`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Verify unsubscribedAt is set
    const subscriber = await db
      .select()
      .from(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(subscribeData.subscriber.id)))
      .get();
    expect(subscriber?.unsubscribedAt).not.toBeNull();

    // Clean up
    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(subscribeData.subscriber.id)));
  });

  test("unsubscribes by id", async () => {
    // First subscribe a new user
    const subscribeRes = await connectRequest(
      "SubscribeToPage",
      {
        pageId: String(testPageId),
        email: `${TEST_PREFIX}-unsub-id@example.com`,
      },
      { "x-openstatus-key": "1" },
    );
    const subscribeData = await subscribeRes.json();

    // Then unsubscribe by id
    const res = await connectRequest(
      "UnsubscribeFromPage",
      {
        pageId: String(testPageId),
        id: subscribeData.subscriber.id,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);

    // Clean up
    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(subscribeData.subscriber.id)));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("UnsubscribeFromPage", {
      pageId: String(testPageId),
      email: "test@example.com",
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent subscriber", async () => {
    const res = await connectRequest(
      "UnsubscribeFromPage",
      {
        pageId: String(testPageId),
        email: "nonexistent@example.com",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when no identifier provided", async () => {
    const res = await connectRequest(
      "UnsubscribeFromPage",
      {
        pageId: String(testPageId),
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("unsubscribes the ACTIVE subscriber when a prior unsubscribed row exists", async () => {
    const email = `${TEST_PREFIX}-unsub-active@example.com`;

    // Seed an old unsubscribed row (simulates a user who subscribed, verified,
    // and unsubscribed in the past).
    const oldRow = await db
      .insert(pageSubscriber)
      .values({
        pageId: testPageId,
        email,
        channelType: "email",
        token: crypto.randomUUID(),
        acceptedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30),
        unsubscribedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7),
      })
      .returning()
      .get();

    // Create a new ACTIVE subscription for the same email.
    const activeRow = await db
      .insert(pageSubscriber)
      .values({
        pageId: testPageId,
        email,
        channelType: "email",
        token: crypto.randomUUID(),
        acceptedAt: new Date(),
      })
      .returning()
      .get();

    // Unsubscribe by email — must target the ACTIVE row.
    const res = await connectRequest(
      "UnsubscribeFromPage",
      {
        pageId: String(testPageId),
        email,
      },
      { "x-openstatus-key": "1" },
    );
    expect(res.status).toBe(200);

    const refreshedActive = await db
      .select()
      .from(pageSubscriber)
      .where(eq(pageSubscriber.id, activeRow.id))
      .get();
    expect(refreshedActive?.unsubscribedAt).not.toBeNull();

    // No remaining active rows for this email on this page.
    const stillActive = await db
      .select()
      .from(pageSubscriber)
      .where(
        and(
          eq(pageSubscriber.pageId, testPageId),
          eq(pageSubscriber.email, email),
          isNull(pageSubscriber.unsubscribedAt),
        ),
      )
      .all();
    expect(stillActive.length).toBe(0);

    // Cleanup
    await db.delete(pageSubscriber).where(eq(pageSubscriber.id, oldRow.id));
    await db.delete(pageSubscriber).where(eq(pageSubscriber.id, activeRow.id));
  });
});

describe("StatusPageService.CreatePageSubscription", () => {
  test("creates a vendor-added email subscriber", async () => {
    const email = `${TEST_PREFIX}-create-email@example.com`;
    const res = await connectRequest(
      "CreatePageSubscription",
      {
        pageId: String(testPageId),
        name: "Partner contact",
        componentIds: [String(testComponentId)],
        emailChannel: { email },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("subscriber");
    expect(data.subscriber.email).toBe(email);
    expect(data.subscriber.pageId).toBe(String(testPageId));
    expect(data.subscriber.channelType).toBe("email");
    expect(data.subscriber.name).toBe("Partner contact");
    expect(data.subscriber.source).toBe("SUBSCRIBER_SOURCE_VENDOR");
    // Vendor-added rows skip verification — acceptedAt should be stamped.
    expect(data.subscriber.acceptedAt).not.toBe("");
    expect(data.subscriber.componentIds).toEqual([String(testComponentId)]);

    // Row exists in DB with expected columns.
    const row = await db
      .select()
      .from(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)))
      .get();
    expect(row?.source).toBe("vendor");
    expect(row?.channelType).toBe("email");
    expect(row?.email).toBe(email);
    expect(row?.token).toBeTruthy();

    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)));
  });

  test("creates a vendor-added webhook subscriber with headers", async () => {
    const webhookUrl = `https://hooks.slack.com/services/T00000000/B00000000/${TEST_PREFIX}-create`;
    const res = await connectRequest(
      "CreatePageSubscription",
      {
        pageId: String(testPageId),
        name: "Partner Slack",
        webhookChannel: {
          webhookUrl,
          headers: [{ key: "X-Partner", value: "acme" }],
        },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.subscriber.channelType).toBe("webhook");
    expect(data.subscriber.webhookUrl).toBe(webhookUrl);
    expect(data.subscriber.source).toBe("SUBSCRIBER_SOURCE_VENDOR");

    const row = await db
      .select()
      .from(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)))
      .get();
    expect(row?.channelType).toBe("webhook");
    expect(row?.webhookUrl).toBe(webhookUrl);
    expect(row?.email).toBeNull();
    const config = row?.channelConfig ? JSON.parse(row.channelConfig) : null;
    expect(config?.headers?.[0]).toEqual({ key: "X-Partner", value: "acme" });

    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)));
  });

  test("omits channelConfig when no headers supplied", async () => {
    const webhookUrl = `https://hooks.slack.com/services/T00000000/B00000000/${TEST_PREFIX}-no-headers`;
    const res = await connectRequest(
      "CreatePageSubscription",
      {
        pageId: String(testPageId),
        webhookChannel: { webhookUrl },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    const row = await db
      .select()
      .from(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)))
      .get();
    expect(row?.channelConfig).toBeNull();

    await db
      .delete(pageSubscriber)
      .where(eq(pageSubscriber.id, Number(data.subscriber.id)));
  });

  test("rejects when email already has an active subscription", async () => {
    const email = `${TEST_PREFIX}-dup@example.com`;

    // Seed an existing active email subscriber.
    const [existing] = await db
      .insert(pageSubscriber)
      .values({
        pageId: testPageId,
        email,
        channelType: "email",
        source: "self_signup",
        token: "dup-token",
        acceptedAt: new Date(),
      })
      .returning({ id: pageSubscriber.id });

    const res = await connectRequest(
      "CreatePageSubscription",
      {
        pageId: String(testPageId),
        emailChannel: { email },
      },
      { "x-openstatus-key": "1" },
    );

    // Generic internal error — service's friendly message isn't echoed to the wire.
    expect(res.status).toBeGreaterThanOrEqual(400);

    await db.delete(pageSubscriber).where(eq(pageSubscriber.id, existing.id));
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("CreatePageSubscription", {
      pageId: String(testPageId),
      emailChannel: { email: "noauth@example.com" },
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "CreatePageSubscription",
      {
        pageId: "99999",
        emailChannel: { email: `${TEST_PREFIX}-404@example.com` },
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns error when channel oneof is unset", async () => {
    const res = await connectRequest(
      "CreatePageSubscription",
      { pageId: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  test("rejects when workspace has status-subscribers disabled", async () => {
    const freePage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-plan-gate`,
        slug: `${TEST_PREFIX}-plan-gate`,
        description: "Test page for plan gate",
        customDomain: "",
      })
      .returning()
      .get();
    try {
      const res = await connectRequest(
        "CreatePageSubscription",
        {
          pageId: String(freePage.id),
          emailChannel: {
            email: `${TEST_PREFIX}-plan-gate@example.com`,
          },
        },
        { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
      );
      expect(res.status).toBe(403);
    } finally {
      await db.delete(page).where(eq(page.id, freePage.id));
    }
  });
});

describe("StatusPageService.ListSubscribers", () => {
  test("returns subscribers for page", async () => {
    const res = await connectRequest(
      "ListSubscribers",
      { pageId: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("subscribers");
    expect(Array.isArray(data.subscribers)).toBe(true);
    expect(data).toHaveProperty("totalSize");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("ListSubscribers", {
      pageId: String(testPageId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "ListSubscribers",
      { pageId: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("filters out unsubscribed by default", async () => {
    // Create an unsubscribed subscriber
    const unsubscriber = await db
      .insert(pageSubscriber)
      .values({
        pageId: testPageId,
        email: `${TEST_PREFIX}-unsubbed@example.com`,
        token: `${TEST_PREFIX}-unsubbed-token`,
        unsubscribedAt: new Date(),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "ListSubscribers",
        { pageId: String(testPageId) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      const subscriberEmails = (data.subscribers || []).map(
        (s: { email: string }) => s.email,
      );
      expect(subscriberEmails).not.toContain(
        `${TEST_PREFIX}-unsubbed@example.com`,
      );
    } finally {
      await db
        .delete(pageSubscriber)
        .where(eq(pageSubscriber.id, unsubscriber.id));
    }
  });

  test("includes unsubscribed when flag is true", async () => {
    // Create an unsubscribed subscriber
    const unsubscriber = await db
      .insert(pageSubscriber)
      .values({
        pageId: testPageId,
        email: `${TEST_PREFIX}-unsubbed2@example.com`,
        token: `${TEST_PREFIX}-unsubbed2-token`,
        unsubscribedAt: new Date(),
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "ListSubscribers",
        { pageId: String(testPageId), includeUnsubscribed: true },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      const subscriberEmails = (data.subscribers || []).map(
        (s: { email: string }) => s.email,
      );
      expect(subscriberEmails).toContain(
        `${TEST_PREFIX}-unsubbed2@example.com`,
      );
    } finally {
      await db
        .delete(pageSubscriber)
        .where(eq(pageSubscriber.id, unsubscriber.id));
    }
  });
});

// ==========================================================================
// Full Content & Status
// ==========================================================================

describe("StatusPageService.GetStatusPageContent", () => {
  test("returns full content by ID", async () => {
    const res = await connectRequest(
      "GetStatusPageContent",
      { id: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusPage");
    expect(data).toHaveProperty("components");
    expect(data).toHaveProperty("groups");
    // statusReports may be undefined/empty if there are no active reports
    expect(data.statusPage.id).toBe(String(testPageId));
  });

  test("returns full content by slug", async () => {
    const res = await connectRequest(
      "GetStatusPageContent",
      { slug: testPageSlug },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("statusPage");
    expect(data.statusPage.slug).toBe(testPageSlug);
  });

  test("returns defaultOpen for component groups", async () => {
    // Create a group with defaultOpen true
    const group = await db
      .insert(pageComponentGroup)
      .values({
        workspaceId: 1,
        pageId: testPageId,
        name: `${TEST_PREFIX}-default-open-group`,
        defaultOpen: true,
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPageContent",
        { id: String(testPageId) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      const openGroup = data.groups.find(
        (g: { id: string }) => g.id === String(group.id),
      );
      expect(openGroup).toBeDefined();
      expect(openGroup.defaultOpen).toBe(true);
    } finally {
      await db
        .delete(pageComponentGroup)
        .where(eq(pageComponentGroup.id, group.id));
    }
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetStatusPageContent", {
      id: String(testPageId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "GetStatusPageContent",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 404 for unpublished page accessed by slug", async () => {
    // Create an unpublished page
    const unpublishedPage = await db
      .insert(page)
      .values({
        workspaceId: 1,
        title: `${TEST_PREFIX}-unpublished`,
        slug: `${TEST_PREFIX}-unpublished-slug`,
        description: "Unpublished page",
        customDomain: "",
        published: false,
        accessType: "public",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPageContent",
        { slug: unpublishedPage.slug },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(page).where(eq(page.id, unpublishedPage.id));
    }
  });

  test("returns 403 for password-protected page accessed by slug", async () => {
    // Create a password-protected page
    const protectedPage = await db
      .insert(page)
      .values({
        workspaceId: 1,
        title: `${TEST_PREFIX}-protected`,
        slug: `${TEST_PREFIX}-protected-slug`,
        description: "Password protected page",
        customDomain: "",
        published: true,
        accessType: "password",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPageContent",
        { slug: protectedPage.slug },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(403);
    } finally {
      await db.delete(page).where(eq(page.id, protectedPage.id));
    }
  });

  test("allows workspace owner to access unpublished page by ID", async () => {
    // Create an unpublished page
    const unpublishedPage = await db
      .insert(page)
      .values({
        workspaceId: 1,
        title: `${TEST_PREFIX}-unpublished-by-id`,
        slug: `${TEST_PREFIX}-unpublished-by-id-slug`,
        description: "Unpublished page accessible by ID",
        customDomain: "",
        published: false,
        accessType: "public",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPageContent",
        { id: String(unpublishedPage.id) },
        { "x-openstatus-key": "1" },
      );

      // Workspace owner can access their own unpublished pages by ID
      expect(res.status).toBe(200);
    } finally {
      await db.delete(page).where(eq(page.id, unpublishedPage.id));
    }
  });

  test("includes active status reports", async () => {
    // Create an active status report for the test page
    const report = await db
      .insert(statusReport)
      .values({
        workspaceId: 1,
        pageId: testPageId,
        title: `${TEST_PREFIX}-active-report`,
        status: "investigating",
      })
      .returning()
      .get();

    await db.insert(statusReportsToPageComponents).values({
      statusReportId: report.id,
      pageComponentId: testComponentId,
    });

    try {
      const res = await connectRequest(
        "GetStatusPageContent",
        { id: String(testPageId) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.statusReports.length).toBeGreaterThan(0);

      const testReport = data.statusReports.find(
        (r: { title: string }) => r.title === `${TEST_PREFIX}-active-report`,
      );
      expect(testReport).toBeDefined();
    } finally {
      await db
        .delete(statusReportsToPageComponents)
        .where(eq(statusReportsToPageComponents.statusReportId, report.id));
      await db.delete(statusReport).where(eq(statusReport.id, report.id));
    }
  });
});

describe("StatusPageService.GetOverallStatus", () => {
  test("returns overall status by ID", async () => {
    const res = await connectRequest(
      "GetOverallStatus",
      { id: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("overallStatus");
    expect(data).toHaveProperty("componentStatuses");
  });

  test("returns overall status by slug", async () => {
    const res = await connectRequest(
      "GetOverallStatus",
      { slug: testPageSlug },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data).toHaveProperty("overallStatus");
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetOverallStatus", {
      id: String(testPageId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "GetOverallStatus",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns degraded status when there are active incidents", async () => {
    // Create an active status report for the test page
    const report = await db
      .insert(statusReport)
      .values({
        workspaceId: 1,
        pageId: testPageId,
        title: `${TEST_PREFIX}-incident-report`,
        status: "investigating",
      })
      .returning()
      .get();

    await db.insert(statusReportsToPageComponents).values({
      statusReportId: report.id,
      pageComponentId: testComponentId,
    });

    try {
      const res = await connectRequest(
        "GetOverallStatus",
        { id: String(testPageId) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.overallStatus).toBe("OVERALL_STATUS_DEGRADED");
    } finally {
      await db
        .delete(statusReportsToPageComponents)
        .where(eq(statusReportsToPageComponents.statusReportId, report.id));
      await db.delete(statusReport).where(eq(statusReport.id, report.id));
    }
  });

  test("returns maintenance status for an ongoing maintenance", async () => {
    const row = await db
      .insert(maintenance)
      .values({
        workspaceId: 1,
        pageId: testPageId,
        title: `${TEST_PREFIX}-maintenance`,
        message: "",
        from: new Date(Date.now() - 60 * 60 * 1000),
        to: new Date(Date.now() + 60 * 60 * 1000),
      })
      .returning()
      .get();
    await db.insert(maintenancesToPageComponents).values({
      maintenanceId: row.id,
      pageComponentId: testComponentId,
    });

    try {
      const res = await connectRequest(
        "GetOverallStatus",
        { id: String(testPageId) },
        { "x-openstatus-key": "1" },
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.overallStatus).toBe("OVERALL_STATUS_MAINTENANCE");
      expect(data.componentStatuses).toContainEqual({
        componentId: String(testComponentId),
        status: "OVERALL_STATUS_MAINTENANCE",
      });
    } finally {
      await db
        .delete(maintenancesToPageComponents)
        .where(eq(maintenancesToPageComponents.maintenanceId, row.id));
      await db.delete(maintenance).where(eq(maintenance.id, row.id));
    }
  });
});

describe("StatusPageService.GetStatusPageOverview", () => {
  test("returns full overview by id", async () => {
    const res = await connectRequest(
      "GetStatusPageOverview",
      { id: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.statusPage.id).toBe(String(testPageId));
    expect(data).toHaveProperty("configuration");
    expect(data).toHaveProperty("components");
    expect(data).toHaveProperty("overallStatus");
    expect(data).toHaveProperty("componentStatuses");
  });

  test("returns configuration defaults when unset", async () => {
    const createdPage = await db
      .insert(page)
      .values({
        workspaceId: 1,
        title: `${TEST_PREFIX}-overview-default-config`,
        slug: `${TEST_PREFIX}-overview-default-config-slug`,
        description: "",
        customDomain: "",
        published: true,
        accessType: "public",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPageOverview",
        { id: String(createdPage.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.configuration.metricType).toBe("PAGE_METRIC_TYPE_REQUESTS");
      expect(data.configuration.barType).toBe("PAGE_BAR_TYPE_ABSOLUTE");
      expect(data.configuration.showUptime).toBe(true);
      expect(data.configuration.themeKey).toBe("default");
    } finally {
      await db.delete(page).where(eq(page.id, createdPage.id));
    }
  });

  test("maps stored configuration values", async () => {
    const createdPage = await db
      .insert(page)
      .values({
        workspaceId: 1,
        title: `${TEST_PREFIX}-overview-custom-config`,
        slug: `${TEST_PREFIX}-overview-custom-config-slug`,
        description: "",
        customDomain: "",
        published: true,
        accessType: "public",
        configuration: {
          value: "duration",
          type: "manual",
          uptime: false,
          theme: "dracula",
        },
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPageOverview",
        { id: String(createdPage.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.configuration.metricType).toBe("PAGE_METRIC_TYPE_DURATION");
      expect(data.configuration.barType).toBe("PAGE_BAR_TYPE_MANUAL");
      // proto3 JSON omits a false bool (the default), so it reads back as undefined
      expect(data.configuration.showUptime ?? false).toBe(false);
      expect(data.configuration.themeKey).toBe("dracula");
    } finally {
      await db.delete(page).where(eq(page.id, createdPage.id));
    }
  });

  test("maps a stored runs value", async () => {
    const { workspace } = await createTestWorkspace();
    const createdPage = await createPage(workspace.id, {
      slug: `${TEST_PREFIX}-overview-runs-config-slug`,
      accessType: "public",
      configuration: { value: "runs", type: "absolute" },
    });

    try {
      const res = await connectRequest(
        "GetStatusPageOverview",
        { id: String(createdPage.id) },
        { "x-openstatus-key": String(workspace.id) },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.configuration.metricType).toBe("PAGE_METRIC_TYPE_RUNS");
    } finally {
      await db.delete(page).where(eq(page.id, createdPage.id));
    }
  });

  test("falls back to default configuration for invalid stored values", async () => {
    const createdPage = await db
      .insert(page)
      .values({
        workspaceId: 1,
        title: `${TEST_PREFIX}-overview-bad-config`,
        slug: `${TEST_PREFIX}-overview-bad-config-slug`,
        description: "",
        customDomain: "",
        published: true,
        accessType: "public",
        configuration: { value: "latency", theme: "removed-theme-xyz" },
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPageOverview",
        { id: String(createdPage.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.configuration.metricType).toBe("PAGE_METRIC_TYPE_REQUESTS");
      expect(data.configuration.themeKey).toBe("default");
    } finally {
      await db.delete(page).where(eq(page.id, createdPage.id));
    }
  });

  test("returns 401 when no auth key provided", async () => {
    const res = await connectRequest("GetStatusPageOverview", {
      id: String(testPageId),
    });

    expect(res.status).toBe(401);
  });

  test("returns 404 for non-existent page", async () => {
    const res = await connectRequest(
      "GetStatusPageOverview",
      { id: "99999" },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(404);
  });

  test("returns 404 for a page in another workspace", async () => {
    const otherPage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-overview-other-ws`,
        slug: `${TEST_PREFIX}-overview-other-ws-slug`,
        description: "",
        customDomain: "",
        published: true,
        accessType: "public",
      })
      .returning()
      .get();

    try {
      const res = await connectRequest(
        "GetStatusPageOverview",
        { id: String(otherPage.id) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(404);
    } finally {
      await db.delete(page).where(eq(page.id, otherPage.id));
    }
  });

  test("rejects slug identifier (id required)", async () => {
    const res = await connectRequest(
      "GetStatusPageOverview",
      { slug: testPageSlug },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("reflects degraded status from an active report", async () => {
    const report = await db
      .insert(statusReport)
      .values({
        workspaceId: 1,
        pageId: testPageId,
        title: `${TEST_PREFIX}-overview-report`,
        status: "investigating",
      })
      .returning()
      .get();

    await db.insert(statusReportsToPageComponents).values({
      statusReportId: report.id,
      pageComponentId: testComponentId,
    });

    try {
      const res = await connectRequest(
        "GetStatusPageOverview",
        { id: String(testPageId) },
        { "x-openstatus-key": "1" },
      );

      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.overallStatus).toBe("OVERALL_STATUS_DEGRADED");
      const reported = data.statusReports.find(
        (r: { title: string }) => r.title === `${TEST_PREFIX}-overview-report`,
      );
      expect(reported).toBeDefined();
    } finally {
      await db
        .delete(statusReportsToPageComponents)
        .where(eq(statusReportsToPageComponents.statusReportId, report.id));
      await db.delete(statusReport).where(eq(statusReport.id, report.id));
    }
  });

  test("excludes uptime time-series buckets", async () => {
    const res = await connectRequest(
      "GetStatusPageOverview",
      { id: String(testPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(Array.isArray(data.components)).toBe(true);
    expect(data.components.length).toBeGreaterThan(0);
    for (const component of data.components) {
      expect(component).not.toHaveProperty("buckets");
    }
  });
});

// ==========================================================================
// New Fields: icon, custom_domain, theme, access_type, password, auth_email_domains
// ==========================================================================

describe("StatusPageService.CreateStatusPage — new fields", () => {
  test("creates a page with icon", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-icon`,
        slug: `${TEST_PREFIX}-icon-slug`,
        icon: "https://example.com/my-icon.png",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.icon).toBe("https://example.com/my-icon.png");

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("creates a page with custom_domain", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-domain`,
        slug: `${TEST_PREFIX}-domain-slug`,
        customDomain: "status.example.com",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.customDomain).toBe("status.example.com");

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("creates a page with theme", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-theme`,
        slug: `${TEST_PREFIX}-theme-slug`,
        theme: "PAGE_THEME_DARK",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.theme).toBe("PAGE_THEME_DARK");

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("creates a page with access_type PASSWORD_PROTECTED + password", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-pw-create`,
        slug: `${TEST_PREFIX}-pw-create-slug`,
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
        password: "my-secret",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe(
      "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
    );
    expect(data.statusPage.password).toBe("my-secret");

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("creates a page with access_type AUTHENTICATED + auth_email_domains", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-auth-create`,
        slug: `${TEST_PREFIX}-auth-create-slug`,
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
        authEmailDomains: ["example.com", "test.com"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe("PAGE_ACCESS_TYPE_AUTHENTICATED");
    expect(data.statusPage.authEmailDomains).toEqual([
      "example.com",
      "test.com",
    ]);

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("returns 400 when PASSWORD_PROTECTED without password", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-no-pw`,
        slug: `${TEST_PREFIX}-no-pw-slug`,
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Password is required");
  });

  test("returns 400 when AUTHENTICATED without auth_email_domains", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-no-domains`,
        slug: `${TEST_PREFIX}-no-domains-slug`,
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("At least one email domain is required");
  });

  test("returns 400 when custom_domain contains openstatus", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-bad-domain`,
        slug: `${TEST_PREFIX}-bad-domain-slug`,
        customDomain: "my-openstatus-page.com",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 400 when custom_domain starts with http://", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-http-domain`,
        slug: `${TEST_PREFIX}-http-domain-slug`,
        customDomain: "http://status.example.com",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 400 when icon is not a valid URL", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-bad-icon`,
        slug: `${TEST_PREFIX}-bad-icon-slug`,
        icon: "not-a-url",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("silently ignores password when access_type is PUBLIC", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-public-pw`,
        slug: `${TEST_PREFIX}-public-pw-slug`,
        accessType: "PAGE_ACCESS_TYPE_PUBLIC",
        password: "should-be-ignored",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.password ?? "").toBe("");

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });
});

describe("StatusPageService.UpdateStatusPage — new fields", () => {
  test("updates icon", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        icon: "https://example.com/new-icon.png",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.icon).toBe("https://example.com/new-icon.png");

    await db
      .update(page)
      .set({ icon: "https://example.com/icon.png" })
      .where(eq(page.id, testPasswordPageId));
  });

  test("updates custom_domain", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        customDomain: "status.mysite.com",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.customDomain).toBe("status.mysite.com");

    await db
      .update(page)
      .set({ customDomain: "" })
      .where(eq(page.id, testPasswordPageId));
  });

  test("updates theme", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        theme: "PAGE_THEME_LIGHT",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.theme).toBe("PAGE_THEME_LIGHT");

    await db
      .update(page)
      .set({ forceTheme: "system" })
      .where(eq(page.id, testPasswordPageId));
  });

  test("updates access_type to PASSWORD_PROTECTED with password", async () => {
    await db
      .update(page)
      .set({ accessType: "public", password: null })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
        password: "new-secret",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe(
      "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
    );
    expect(data.statusPage.password).toBe("new-secret");

    await db
      .update(page)
      .set({ accessType: "password", password: "test-secret-123" })
      .where(eq(page.id, testPasswordPageId));
  });

  test("updates access_type to AUTHENTICATED with auth_email_domains", async () => {
    await db
      .update(page)
      .set({ accessType: "public", password: null, authEmailDomains: null })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
        authEmailDomains: ["mycompany.com"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe("PAGE_ACCESS_TYPE_AUTHENTICATED");
    expect(data.statusPage.authEmailDomains).toEqual(["mycompany.com"]);

    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        authEmailDomains: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });

  test("returns 400 when PASSWORD_PROTECTED without password", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 400 when AUTHENTICATED without auth_email_domains", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("changing only title on password page succeeds without re-validation", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        title: `${TEST_PREFIX}-title-only-change`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.title).toBe(`${TEST_PREFIX}-title-only-change`);
    expect(data.statusPage.password).toBe("test-secret-123");

    await db
      .update(page)
      .set({ title: `${TEST_PREFIX}-password-page` })
      .where(eq(page.id, testPasswordPageId));
  });

  test("returns 400 when custom_domain contains openstatus", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        customDomain: "openstatus-status.com",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("switching from PASSWORD_PROTECTED to PUBLIC clears password", async () => {
    await db
      .update(page)
      .set({ accessType: "password", password: "will-be-cleared" })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_PUBLIC",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe("PAGE_ACCESS_TYPE_PUBLIC");
    expect(data.statusPage.password ?? "").toBe("");

    await db
      .update(page)
      .set({ accessType: "password", password: "test-secret-123" })
      .where(eq(page.id, testPasswordPageId));
  });

  test("switching from AUTHENTICATED to PUBLIC clears auth_email_domains", async () => {
    await db
      .update(page)
      .set({
        accessType: "email-domain",
        authEmailDomains: "example.com,test.com",
        password: null,
      })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_PUBLIC",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe("PAGE_ACCESS_TYPE_PUBLIC");
    expect(data.statusPage.authEmailDomains ?? []).toEqual([]);

    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        authEmailDomains: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });

  test("clearing custom_domain with empty string succeeds", async () => {
    await db
      .update(page)
      .set({ customDomain: "status.example.com" })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        customDomain: "",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.customDomain ?? "").toBe("");
  });

  test("returns 400 when icon is not a valid URL", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        icon: "not-a-url",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });
});

describe("StatusPageService — new fields limit enforcement (workspace 2 / free plan)", () => {
  test("returns 403 when creating with custom_domain on free plan", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-limit-ws2`,
        slug: `${TEST_PREFIX}-limit-ws2-slug`,
        customDomain: "status.freeplan.com",
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);
  });

  test("returns 403 when creating with PASSWORD_PROTECTED on free plan", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-limit-ws2-pw`,
        slug: `${TEST_PREFIX}-limit-ws2-pw-slug`,
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
        password: "secret",
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);
  });

  test("returns 403 when creating with AUTHENTICATED on free plan", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-limit-ws2-auth`,
        slug: `${TEST_PREFIX}-limit-ws2-auth-slug`,
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
        authEmailDomains: ["example.com"],
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);
  });

  // Each update test creates and deletes its OWN page rather than sharing a
  // `ws2PageId` across the block: the services suites clear workspace-2 pages
  // (`cleanQuotaGatedTables(SEEDED_WORKSPACE_FREE_ID)`) on committed rows in
  // parallel, so a page persisted across several tests can vanish mid-block
  // and turn the expected 403 into a 404. Mirrors the IP-restriction block.
  test("returns 403 when updating with custom_domain on free plan", async () => {
    const ws2Page = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-limit-update-ws2-cd`,
        slug: `${TEST_PREFIX}-limit-update-ws2-cd-slug`,
        description: "Free plan page",
        customDomain: "",
      })
      .returning()
      .get();

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(ws2Page.id),
        customDomain: "status.freeplan.com",
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);

    await db.delete(page).where(eq(page.id, ws2Page.id));
  });

  test("returns 403 when updating with PASSWORD_PROTECTED on free plan", async () => {
    const ws2Page = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-limit-update-ws2-pw`,
        slug: `${TEST_PREFIX}-limit-update-ws2-pw-slug`,
        description: "Free plan page",
        customDomain: "",
      })
      .returning()
      .get();

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(ws2Page.id),
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
        password: "secret",
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);

    await db.delete(page).where(eq(page.id, ws2Page.id));
  });

  test("a protected page on free can only turn public", async () => {
    const kept = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-kept-pw`,
        slug: `${TEST_PREFIX}-kept-pw-slug`,
        description: "Kept private by a downgrade",
        customDomain: "",
        accessType: "password",
        password: "old",
        allowIndex: false,
      })
      .returning()
      .get();
    const stored = () =>
      db.select().from(page).where(eq(page.id, kept.id)).get();
    const headers = { "x-openstatus-key": String(OTHER_WORKSPACE_ID) };

    const edit = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(kept.id),
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
        password: "new",
      },
      headers,
    );
    expect(edit.status).toBe(403);
    expect(await stored()).toMatchObject({ password: "old" });

    const open = await connectRequest(
      "UpdateStatusPage",
      { id: String(kept.id), accessType: "PAGE_ACCESS_TYPE_PUBLIC" },
      headers,
    );
    expect(open.status).toBe(200);
    expect(await stored()).toMatchObject({
      accessType: "public",
      password: null,
      allowIndex: true,
    });

    await db.delete(page).where(eq(page.id, kept.id));
  });

  test("returns 403 when updating with AUTHENTICATED on free plan", async () => {
    const ws2Page = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-limit-update-ws2-auth`,
        slug: `${TEST_PREFIX}-limit-update-ws2-auth-slug`,
        description: "Free plan page",
        customDomain: "",
      })
      .returning()
      .get();

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(ws2Page.id),
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
        authEmailDomains: ["example.com"],
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);

    await db.delete(page).where(eq(page.id, ws2Page.id));
  });
});

describe("StatusPageService — new fields in read responses", () => {
  test("GetStatusPage returns password and auth_email_domains", async () => {
    const res = await connectRequest(
      "GetStatusPage",
      { id: String(testPasswordPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.password).toBe("test-secret-123");
    expect(data.statusPage.icon).toBe("https://example.com/icon.png");
  });

  test("GetStatusPageContent by slug does NOT return password", async () => {
    // Temporarily set to public so slug access works (validatePublicAccess requires public)
    await db
      .update(page)
      .set({ accessType: "public" })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "GetStatusPageContent",
      { slug: testPasswordPageSlug },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.password ?? "").toBe("");
    expect(data.statusPage.icon).toBe("https://example.com/icon.png");

    // Restore
    await db
      .update(page)
      .set({ accessType: "password" })
      .where(eq(page.id, testPasswordPageId));
  });

  test("GetStatusPageContent by ID returns password", async () => {
    const res = await connectRequest(
      "GetStatusPageContent",
      { id: String(testPasswordPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.password).toBe("test-secret-123");
  });

  test("GetStatusPageContent by slug redacts authEmailDomains", async () => {
    // Set page to public with stale authEmailDomains
    await db
      .update(page)
      .set({
        accessType: "public",
        authEmailDomains: "stale.com,leftover.com",
        password: null,
      })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "GetStatusPageContent",
      { slug: testPasswordPageSlug },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.authEmailDomains ?? []).toEqual([]);

    // Restore
    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        authEmailDomains: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });
});

// ==========================================================================
// Code review fixes: validation edge cases
// ==========================================================================

describe("StatusPageService — password trimming", () => {
  test("create with whitespace-only password returns 400", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-ws-pw`,
        slug: `${TEST_PREFIX}-ws-pw-slug`,
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
        password: "   ",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Password is required");
  });

  test("update with whitespace-only password returns 400", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_PASSWORD_PROTECTED",
        password: "   ",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Password is required");
  });
});

describe("StatusPageService — email domain validation", () => {
  test("create with whitespace-only domain returns 400", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-ws-domain`,
        slug: `${TEST_PREFIX}-ws-domain-slug`,
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
        authEmailDomains: ["   "],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("email domain");
  });

  test("create with domain missing dot returns 400", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-nodot-domain`,
        slug: `${TEST_PREFIX}-nodot-domain-slug`,
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
        authEmailDomains: ["nodot"],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Invalid email domain");
  });

  test("create trims domain whitespace", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-trim-domain`,
        slug: `${TEST_PREFIX}-trim-domain-slug`,
        accessType: "PAGE_ACCESS_TYPE_AUTHENTICATED",
        authEmailDomains: [" example.com "],
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.authEmailDomains).toEqual(["example.com"]);

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });
});

describe("StatusPageService — password-only update without accessType", () => {
  test("sending password without accessType does not update password", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        password: "new-password-attempt",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.password).toBe("test-secret-123");
  });
});

describe("StatusPageService — allow_index", () => {
  let allowIndexPageId: number;

  test("creates a page with allow_index=true", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-allow-index`,
        slug: `${TEST_PREFIX}-allow-index`,
        allowIndex: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowIndex).toBe(true);
    allowIndexPageId = Number(data.statusPage.id);
  });

  test("creates a page with allow_index defaulting to true", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-no-index`,
        slug: `${TEST_PREFIX}-no-index`,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowIndex).toBe(true);

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("updates allow_index from true to false", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(allowIndexPageId),
        allowIndex: false,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowIndex ?? false).toBe(false);
  });

  test("updates allow_index from false to true", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(allowIndexPageId),
        allowIndex: true,
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowIndex).toBe(true);
  });

  test("get returns allow_index in response", async () => {
    const res = await connectRequest(
      "GetStatusPage",
      { id: String(allowIndexPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowIndex).toBe(true);
  });

  test("rejects allow_index=false when plan does not support it", async () => {
    const freePage = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-no-index`,
        slug: `${TEST_PREFIX}-no-index`,
        description: "Test page for no-index gate",
        customDomain: "",
      })
      .returning()
      .get();
    try {
      const res = await connectRequest(
        "UpdateStatusPage",
        {
          id: String(freePage.id),
          allowIndex: false,
        },
        { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
      );

      expect(res.status).not.toBe(200);
      const data = await res.json();
      expect(data.message).toContain("Upgrade for search engine indexing");
    } finally {
      await db.delete(page).where(eq(page.id, freePage.id));
    }
  });

  // Cleanup
  afterAll(async () => {
    if (allowIndexPageId) {
      await db.delete(page).where(eq(page.id, allowIndexPageId));
    }
  });
});

// ==========================================================================
// IP Restriction
// ==========================================================================

describe("StatusPageService — IP restriction create", () => {
  test("creates a page with access_type IP_RESTRICTED + allowed_ip_ranges", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-ip-create`,
        slug: `${TEST_PREFIX}-ip-create-slug`,
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "192.168.1.0/24,10.0.0.0/8",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe("PAGE_ACCESS_TYPE_IP_RESTRICTED");
    expect(data.statusPage.allowedIpRanges).toBe("192.168.1.0/24,10.0.0.0/8");

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });

  test("returns 400 when IP_RESTRICTED without allowed_ip_ranges", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-ip-no-ranges`,
        slug: `${TEST_PREFIX}-ip-no-ranges-slug`,
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("IP range");
  });

  test("returns 400 when IP_RESTRICTED with empty allowed_ip_ranges", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-ip-empty`,
        slug: `${TEST_PREFIX}-ip-empty-slug`,
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 400 when IP_RESTRICTED with invalid CIDR", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-ip-bad-cidr`,
        slug: `${TEST_PREFIX}-ip-bad-cidr-slug`,
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "not-a-cidr",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Invalid IPv4 CIDR");
  });

  test("auto-appends /32 to bare IPs", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-ip-bare`,
        slug: `${TEST_PREFIX}-ip-bare-slug`,
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "10.0.0.1",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowedIpRanges).toBe("10.0.0.1/32");

    await db.delete(page).where(eq(page.id, Number(data.statusPage.id)));
  });
});

describe("StatusPageService — IP restriction update", () => {
  test("updates access_type to IP_RESTRICTED with allowed_ip_ranges", async () => {
    await db
      .update(page)
      .set({ accessType: "public", password: null, allowedIpRanges: null })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "10.0.0.0/8",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe("PAGE_ACCESS_TYPE_IP_RESTRICTED");
    expect(data.statusPage.allowedIpRanges).toBe("10.0.0.0/8");

    // Restore
    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        allowedIpRanges: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });

  test("returns 400 when updating to IP_RESTRICTED without allowed_ip_ranges", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("returns 400 when updating to IP_RESTRICTED with invalid CIDR", async () => {
    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "192.168.1.0/24,garbage",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.message).toContain("Invalid IPv4 CIDR");
  });

  test("switching from IP_RESTRICTED to PUBLIC clears allowed_ip_ranges", async () => {
    await db
      .update(page)
      .set({
        accessType: "ip-restriction",
        allowedIpRanges: "192.168.0.0/16",
        password: null,
        authEmailDomains: null,
      })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_PUBLIC",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe("PAGE_ACCESS_TYPE_PUBLIC");
    expect(data.statusPage.allowedIpRanges ?? "").toBe("");

    // Restore
    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        allowedIpRanges: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });

  test("switching to IP_RESTRICTED clears password and auth_email_domains", async () => {
    await db
      .update(page)
      .set({
        accessType: "password",
        password: "old-password",
        authEmailDomains: "old.com",
        allowedIpRanges: null,
      })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(testPasswordPageId),
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "172.16.0.0/12",
      },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.accessType).toBe("PAGE_ACCESS_TYPE_IP_RESTRICTED");
    expect(data.statusPage.password ?? "").toBe("");
    expect(data.statusPage.authEmailDomains ?? []).toEqual([]);
    expect(data.statusPage.allowedIpRanges).toBe("172.16.0.0/12");

    // Restore
    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        authEmailDomains: null,
        allowedIpRanges: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });
});

describe("StatusPageService — IP restriction limit enforcement (workspace 2 / free plan)", () => {
  test("returns 403 when creating with IP_RESTRICTED on free plan", async () => {
    const res = await connectRequest(
      "CreateStatusPage",
      {
        title: `${TEST_PREFIX}-ip-limit-ws2`,
        slug: `${TEST_PREFIX}-ip-limit-ws2-slug`,
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "10.0.0.0/8",
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);
  });

  test("returns 403 when updating to IP_RESTRICTED on free plan", async () => {
    const ws2Page = await db
      .insert(page)
      .values({
        workspaceId: OTHER_WORKSPACE_ID,
        title: `${TEST_PREFIX}-ip-limit-update-ws2`,
        slug: `${TEST_PREFIX}-ip-limit-ws2-slug`,
        description: "Free plan page",
        customDomain: "",
      })
      .returning()
      .get();

    const res = await connectRequest(
      "UpdateStatusPage",
      {
        id: String(ws2Page.id),
        accessType: "PAGE_ACCESS_TYPE_IP_RESTRICTED",
        allowedIpRanges: "10.0.0.0/8",
      },
      { "x-openstatus-key": String(OTHER_WORKSPACE_ID) },
    );

    expect(res.status).toBe(403);

    await db.delete(page).where(eq(page.id, ws2Page.id));
  });
});

describe("StatusPageService — IP restriction in read responses", () => {
  test("GetStatusPage returns allowed_ip_ranges", async () => {
    await db
      .update(page)
      .set({
        accessType: "ip-restriction",
        allowedIpRanges: "10.0.0.0/8,172.16.0.0/12",
        password: null,
      })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "GetStatusPage",
      { id: String(testPasswordPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowedIpRanges).toBe("10.0.0.0/8,172.16.0.0/12");

    // Restore
    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        allowedIpRanges: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });

  test("GetStatusPageContent by slug does NOT return allowed_ip_ranges", async () => {
    await db
      .update(page)
      .set({
        accessType: "public",
        allowedIpRanges: "10.0.0.0/8",
        password: null,
      })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "GetStatusPageContent",
      { slug: testPasswordPageSlug },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowedIpRanges ?? "").toBe("");

    // Restore
    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        allowedIpRanges: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });

  test("GetStatusPageContent by ID returns allowed_ip_ranges", async () => {
    await db
      .update(page)
      .set({
        accessType: "ip-restriction",
        allowedIpRanges: "192.168.0.0/16",
        password: null,
      })
      .where(eq(page.id, testPasswordPageId));

    const res = await connectRequest(
      "GetStatusPageContent",
      { id: String(testPasswordPageId) },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.statusPage.allowedIpRanges).toBe("192.168.0.0/16");

    // Restore
    await db
      .update(page)
      .set({
        accessType: "password",
        password: "test-secret-123",
        allowedIpRanges: null,
      })
      .where(eq(page.id, testPasswordPageId));
  });
});

// `Number("0x10")` is 16 and `Number("1e3")` is 1000: a loosely parsed id
// silently targets another row instead of failing.
describe("StatusPageService - strict id parsing", () => {
  test("DeleteStatusPage rejects non-decimal ids without deleting", async () => {
    const target = await db
      .insert(page)
      .values({
        workspaceId: 1,
        title: `${TEST_PREFIX}-strict-id`,
        slug: `${TEST_PREFIX}-strict-id-${Date.now()}`,
        description: "Strict id parsing",
        customDomain: "",
      })
      .returning()
      .get();

    try {
      for (const id of [
        `0x${target.id.toString(16)}`,
        `${target.id}.0`,
        `${target.id}abc`,
        `+${target.id}`,
      ]) {
        const res = await connectRequest(
          "DeleteStatusPage",
          { id },
          { "x-openstatus-key": "1" },
        );
        expect(res.status).toBe(400);
      }

      const row = await db
        .select()
        .from(page)
        .where(eq(page.id, target.id))
        .get();
      expect(row).toBeDefined();
    } finally {
      await db.delete(page).where(eq(page.id, target.id));
    }
  });

  test("GetStatusPage rejects a non-decimal id", async () => {
    const res = await connectRequest(
      "GetStatusPage",
      { id: `${testPageId}abc` },
      { "x-openstatus-key": "1" },
    );

    expect(res.status).toBe(400);
  });

  test("AddMonitorComponent rejects non-decimal page and monitor ids", async () => {
    for (const body of [
      {
        pageId: `0x${testPageId.toString(16)}`,
        monitorId: String(testMonitorId),
      },
      { pageId: String(testPageId), monitorId: `${testMonitorId}e0` },
    ]) {
      const res = await connectRequest("AddMonitorComponent", body, {
        "x-openstatus-key": "1",
      });
      expect(res.status).toBe(400);
    }
  });
});

describe("StatusPageService.GetPageComponentDailySummary", () => {
  test("returns the zone the days are grouped in as timezone", async () => {
    const { workspace: ws } = await createTestWorkspace();
    const tokyoPage = await createPage(ws.id, {
      defaultTimezone: "Asia/Tokyo",
    });

    const res = await connectRequest(
      "GetPageComponentDailySummary",
      { id: String(tokyoPage.id) },
      { "x-openstatus-key": String(ws.id) },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.timezone).toBe("Asia/Tokyo");
    expect(data).not.toHaveProperty("timeZone");
  });
});
