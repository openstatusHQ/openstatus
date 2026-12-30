import { db, eq } from "@openstatus/db";
import { page, pageComponent } from "@openstatus/db/src/schema";
import {
  createMonitor,
  createPage,
  createPageComponent,
  createWorkspace,
} from "@openstatus/db/src/test/factories";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { app } from "@/index";

import { PageSchema } from "./schema";

test("update the page with monitor ids", async () => {
  const res = await app.request("/v1/page/1", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title: "New Title",
      monitors: [1, 2],
    }),
  });

  const result = PageSchema.safeParse(await res.json());

  expect(res.status).toBe(200);
  expect(result.success).toBe(true);
  expect(result.data?.title).toBe("New Title");
  expect(result.data?.monitors).toEqual([1, 2]);
});

test("update the page with monitor objects", async () => {
  const res = await app.request("/v1/page/1", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      monitors: [
        { monitorId: 1, order: 1 },
        { monitorId: 2, order: 2 },
      ],
    }),
  });

  const result = PageSchema.safeParse(await res.json());

  expect(res.status).toBe(200);
  expect(result.success).toBe(true);
  expect(result.data?.monitors).toEqual([
    { monitorId: 1, order: 1 },
    { monitorId: 2, order: 2 },
  ]);
});

test("update the page with invalid monitors should return 400", async () => {
  const res = await app.request("/v1/page/1", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      monitors: [404],
    }),
  });
  expect(res.status).toBe(400);
});

test("invalid page id should return 404", async () => {
  const res = await app.request("/v1/page/404", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      acknowledgedAt: new Date().toISOString(),
    }),
  });

  expect(res.status).toBe(404);
});

test("no auth key should return 401", async () => {
  const res = await app.request("/v1/page/2", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({
      acknowledgedAt: new Date().toISOString(),
    }),
  });
  expect(res.status).toBe(401);
});

test("update the page with a custom domain another page uses should return 409", async () => {
  const res = await app.request("/v1/page/1", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    // Seeded on page 2.
    body: JSON.stringify({ customDomain: "status.acme.com" }),
  });

  expect(res.status).toBe(409);
});

test("update the page keeping its own custom domain", async () => {
  const res = await app.request("/v1/page/2", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ customDomain: "status.acme.com" }),
  });

  expect(res.status).toBe(200);
});

test("update a missing page with a taken custom domain should return 404", async () => {
  const res = await app.request("/v1/page/999999", {
    method: "PUT",
    headers: {
      "x-openstatus-key": "1",
      "Content-Type": "application/json",
    },
    // Seeded on page 2.
    body: JSON.stringify({ customDomain: "status.acme.com" }),
  });

  expect(res.status).toBe(404);
});

describe("partial updates", () => {
  let workspaceId: number;

  beforeAll(async () => {
    workspaceId = (await createWorkspace()).id;
  });

  afterAll(async () => {
    await db.delete(page).where(eq(page.workspaceId, workspaceId));
  });

  function put(id: number, body: Record<string, unknown>) {
    return app.request(`/v1/page/${id}`, {
      method: "PUT",
      headers: {
        "x-openstatus-key": String(workspaceId),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }

  function getPage(id: number) {
    return db.select().from(page).where(eq(page.id, id)).get();
  }

  function getComponents(pageId: number) {
    return db
      .select()
      .from(pageComponent)
      .where(eq(pageComponent.pageId, pageId))
      .all();
  }

  async function createPageWithMonitors() {
    const created = await createPage(workspaceId);
    for (const order of [0, 1]) {
      const { id: monitorId } = await createMonitor(workspaceId);
      await createPageComponent(workspaceId, created.id, {
        type: "monitor",
        monitorId,
        order,
      });
    }
    return created;
  }

  test("a title-only update keeps the components", async () => {
    const { id } = await createPageWithMonitors();
    const before = await getComponents(id);

    const res = await put(id, { title: "New Title" });

    expect(res.status).toBe(200);
    expect(before).toHaveLength(2);
    expect(await getComponents(id)).toEqual(before);
  });

  test("an empty monitors list removes the monitor components", async () => {
    const { id } = await createPageWithMonitors();

    const res = await put(id, { monitors: [] });

    expect(res.status).toBe(200);
    expect(await getComponents(id)).toEqual([]);
  });

  test.each(["password", "email-domain", "ip-restriction"] as const)(
    "a title-only update keeps the settings of a page with %s access",
    async (accessType) => {
      const before = await createPage(workspaceId, {
        customDomain: `${crypto.randomUUID()}.example.com`,
        accessType,
        password: "secret",
        passwordProtected: accessType === "password",
        authEmailDomains: "example.com",
        allowedIpRanges: "10.0.0.0/8",
        showMonitorValues: false,
      });

      const res = await put(before.id, { title: "New Title" });

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ accessType });
      const after = await getPage(before.id);
      expect(after).toEqual({
        ...before,
        title: "New Title",
        updatedAt: after?.updatedAt,
      });
    },
  );

  test.each(["", null])("customDomain %j clears the domain", async (value) => {
    const { id } = await createPage(workspaceId, {
      customDomain: `${crypto.randomUUID()}.example.com`,
    });

    const res = await put(id, { customDomain: value });

    expect(res.status).toBe(200);
    expect((await getPage(id))?.customDomain).toBe("");
  });

  test.each([
    ["public", { passwordProtected: true }, "password"],
    ["password", { passwordProtected: false }, "public"],
    ["password", { accessType: "public" }, "public"],
    ["email-domain", { passwordProtected: false }, "email-domain"],
  ] as const)("%s page updated with %j is %s", async (from, body, to) => {
    const { id } = await createPage(workspaceId, {
      accessType: from,
      passwordProtected: from === "password",
      password: "secret",
    });

    const res = await put(id, body);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      accessType: to,
      passwordProtected: to === "password",
    });
    expect((await getPage(id))?.accessType).toBe(to);
  });

  test.each(["public", "email-domain"] as const)(
    "passwordProtected false clears a stale flag on a %s page",
    async (accessType) => {
      const { id } = await createPage(workspaceId, {
        accessType,
        passwordProtected: true,
      });

      const res = await put(id, { passwordProtected: false });

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        accessType,
        passwordProtected: false,
      });
      expect(await getPage(id)).toMatchObject({
        accessType,
        passwordProtected: false,
      });
    },
  );

  test("ip-restriction cannot be set", async () => {
    const { id } = await createPage(workspaceId);

    const res = await put(id, { accessType: "ip-restriction" });

    expect(res.status).toBe(400);
  });
});
