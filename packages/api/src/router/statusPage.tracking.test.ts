import { db, eq } from "@openstatus/db";
import { page, pageSubscriber } from "@openstatus/db/src/schema";
import {
  createPage,
  createTestWorkspace,
} from "@openstatus/db/src/test/factories";
import { NextRequest } from "next/server.js";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

import { appRouter } from "../root";
import { createInnerTRPCContext } from "../trpc";

// The real `setupAnalytics` is a no-op outside production; capture what the
// public procedures identify as and send.
const { identities, tracked } = vi.hoisted(() => ({
  identities: [] as Record<string, unknown>[],
  tracked: [] as Record<string, unknown>[],
}));
vi.mock("@openstatus/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@openstatus/analytics")>()),
  setupAnalytics: (props: Record<string, unknown>) => {
    identities.push(props);
    return Promise.resolve({
      track: (event: Record<string, unknown>) => {
        tracked.push(event);
        return Promise.resolve(null);
      },
    });
  },
}));

let workspaceId: number;
let pageId: number;
let slug: string;

const realFetch = globalThis.fetch;

function caller() {
  return appRouter.createCaller(
    createInnerTRPCContext({
      req: new NextRequest("http://rsc.internal"),
      session: null,
    }),
  );
}

beforeAll(async () => {
  // No external email I/O in tests.
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(JSON.stringify({ id: "email_test" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  const fixture = await createTestWorkspace();
  workspaceId = fixture.workspace.id;
  const _page = await createPage(workspaceId);
  pageId = _page.id;
  slug = _page.slug;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await db.delete(pageSubscriber).where(eq(pageSubscriber.pageId, pageId));
  await db.delete(page).where(eq(page.workspaceId, workspaceId));
});

test("a visitor subscribing and verifying is counted for the page's workspace, without a profile", async () => {
  const result = await caller().statusPage.subscribe({
    slug,
    email: "visitor@example.com",
    subscribeComponents: false,
    pageComponents: [],
  });

  await vi.waitFor(() =>
    expect(tracked.map((e) => e.name)).toEqual(["user_subscribed"]),
  );
  expect(tracked[0]).toMatchObject({ slug, pageId, components: false });
  expect(JSON.stringify(tracked[0])).not.toContain("visitor@example.com");
  expect(identities[0]).toEqual({
    source: "status-page",
    workspaceId: String(workspaceId),
  });

  const row = await db.query.pageSubscriber.findFirst({
    where: eq(pageSubscriber.id, result?.id ?? -1),
  });
  await caller().statusPage.verifyEmail({ slug, token: row?.token ?? "" });

  await vi.waitFor(() =>
    expect(tracked.map((e) => e.name)).toEqual([
      "user_subscribed",
      "user_subscribe_verified",
    ]),
  );
  expect(tracked[1]).toMatchObject({ slug, pageId });
  expect(identities[1]).toEqual({
    source: "status-page",
    workspaceId: String(workspaceId),
  });

  // Reopening the verification link is not a second verification.
  await caller().statusPage.verifyEmail({ slug, token: row?.token ?? "" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(tracked.map((e) => e.name)).toEqual([
    "user_subscribed",
    "user_subscribe_verified",
  ]);
});

test("a rejected subscription is not counted", async () => {
  tracked.length = 0;
  await expect(
    caller().statusPage.subscribe({
      slug: "no-such-page-for-tracking",
      email: "visitor@example.com",
      subscribeComponents: false,
      pageComponents: [],
    }),
  ).rejects.toThrow();
  expect(tracked).toEqual([]);
});
