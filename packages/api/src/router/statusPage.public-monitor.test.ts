import { db, eq } from "@openstatus/db";
import { monitor, page, pageComponent } from "@openstatus/db/src/schema";
import { afterAll, beforeAll, expect, test } from "vitest";

import { edgeRouter } from "../edge";
import { createInnerTRPCContext } from "../trpc";

const slug = "public-monitor-fields-test";
const urlSecret = "secret-url-token";
const assertionSecret = "secret-expected-value";

let pageId: number;
let monitorId: number;
let componentId: number;

beforeAll(async () => {
  await db.delete(page).where(eq(page.slug, slug));

  const testPage = await db
    .insert(page)
    .values({
      workspaceId: 1,
      title: "Public monitor fields",
      description: "",
      slug,
      customDomain: "",
    })
    .returning()
    .get();
  pageId = testPage.id;

  const testMonitor = await db
    .insert(monitor)
    .values({
      workspaceId: 1,
      name: "public monitor fields",
      url: `https://internal.example.com/health?token=${urlSecret}`,
      assertions: JSON.stringify([
        {
          type: "textBody",
          compare: "contains",
          target: assertionSecret,
        },
      ]),
      periodicity: "10m",
      regions: "ams",
      active: true,
    })
    .returning()
    .get();
  monitorId = testMonitor.id;

  const component = await db
    .insert(pageComponent)
    .values({
      workspaceId: 1,
      pageId,
      monitorId,
      name: "public monitor fields",
      type: "monitor",
      public: true,
    })
    .returning()
    .get();
  componentId = component.id;
});

afterAll(async () => {
  await db.delete(pageComponent).where(eq(pageComponent.pageId, pageId));
  await db.delete(page).where(eq(page.id, pageId));
  await db.delete(monitor).where(eq(monitor.id, monitorId));
});

test("public status page responses carry no monitor url or assertions", async () => {
  const caller = edgeRouter.createCaller(
    createInnerTRPCContext({
      req: undefined,
      // @ts-expect-error - auth not required for public procedure
      auth: undefined,
    }),
  );

  const responses = {
    get: await caller.statusPage.get({ slug }),
    getLight: await caller.statusPage.getLight({ slug }),
    getMonitors: await caller.statusPage.getMonitors({ slug }),
    getMonitor: await caller.statusPage.getMonitor({ slug, id: monitorId }),
    getUptime: await caller.statusPage.getUptime({
      slug,
      pageComponentIds: [String(componentId)],
    }),
  };

  for (const [procedure, response] of Object.entries(responses)) {
    // the monitor must be in the response for its absence of fields to count
    expect(JSON.stringify(response), procedure).toContain(
      "public monitor fields",
    );
    expect(JSON.stringify(response), procedure).not.toContain(urlSecret);
    expect(JSON.stringify(response), procedure).not.toContain(assertionSecret);
  }
});
