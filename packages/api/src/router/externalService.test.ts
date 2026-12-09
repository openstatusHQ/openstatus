import { db, eq, like } from "@openstatus/db";
import {
  externalService,
  externalServiceComponent,
} from "@openstatus/db/src/schema";
import { getExternalComponentBySlug } from "@openstatus/services/external-service-component";
import { NextRequest } from "next/server.js";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import { appRouter } from "../root";
import { createInnerTRPCContext } from "../trpc";

vi.mock(
  "@openstatus/services/external-service-component",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@openstatus/services/external-service-component")
      >();
    return {
      ...actual,
      getExternalComponentBySlug: vi.fn(actual.getExternalComponentBySlug),
    };
  },
);

const TEST_PREFIX = "api-extservice-test";
const LIVE = `${TEST_PREFIX}-live`;
const ALIAS = `${TEST_PREFIX}-old-name`;
const REMOVED = `${TEST_PREFIX}-removed`;
const COMPONENT = "api";

const redisUrl = process.env.UPSTASH_REDIS_REST_URL;

function caller() {
  return appRouter.createCaller(
    createInnerTRPCContext({
      req: new NextRequest("http://rsc.internal"),
      session: null,
    }),
  );
}

async function cleanup() {
  const ids = await db
    .select({ id: externalService.id })
    .from(externalService)
    .where(like(externalService.slug, `${TEST_PREFIX}-%`))
    .all();
  for (const { id } of ids) {
    await db
      .delete(externalServiceComponent)
      .where(eq(externalServiceComponent.externalServiceId, id))
      .run();
  }
  await db
    .delete(externalService)
    .where(like(externalService.slug, `${TEST_PREFIX}-%`))
    .run();
}

async function seedService(values: {
  slug: string;
  aliases?: string[];
  description?: string;
  deletedAt?: Date;
}): Promise<number> {
  const rows = await db
    .insert(externalService)
    .values({
      aliases: [],
      name: `Test ${values.slug}`,
      url: "https://example.com",
      statusPageUrl: "https://status.example.com",
      provider: "atlassian-statuspage",
      industry: ["saas"],
      apiConfig: { type: "atlassian" },
      ...values,
    })
    .returning({ id: externalService.id })
    .all();
  const id = rows[0]?.id;
  if (!id) throw new Error("failed to seed external_service");
  return id;
}

beforeAll(async () => {
  // Without Redis the cached reads go straight to the database, so every
  // call sees the rows this file wrote.
  delete process.env.UPSTASH_REDIS_REST_URL;
  await cleanup();
  const serviceId = await seedService({
    slug: LIVE,
    aliases: [ALIAS],
    description: "A test service",
  });
  await seedService({ slug: REMOVED, deletedAt: new Date() });
  await db
    .insert(externalServiceComponent)
    .values({
      externalServiceId: serviceId,
      upstreamComponentId: "cmp-api",
      slug: COMPONENT,
      aliases: [],
      name: "API",
      position: 1,
      indicator: "none",
      status: "operational",
    })
    .run();
});

afterEach(() => {
  vi.mocked(getExternalComponentBySlug).mockClear();
});

afterAll(async () => {
  await cleanup();
  // assigning `undefined` would store the truthy string "undefined"
  if (redisUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = redisUrl;
});

describe("externalService.detail", () => {
  test("returns what the page head needs: description and indexable", async () => {
    const { service } = await caller().externalService.detail({ slug: LIVE });

    expect(service).toMatchObject({
      slug: LIVE,
      description: "A test service",
      indexable: true,
    });
  });

  test("resolves an alias to the canonical slug, so the page can redirect", async () => {
    const { service } = await caller().externalService.detail({ slug: ALIAS });

    expect(service.slug).toBe(LIVE);
  });

  test("still resolves a removed service, marked as not indexable", async () => {
    const { service } = await caller().externalService.detail({
      slug: REMOVED,
    });

    expect(service.indexable).toBe(false);
  });

  test("throws NOT_FOUND for an unknown slug", async () => {
    await expect(
      caller().externalService.detail({ slug: `${TEST_PREFIX}-nope` }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("externalService.grid", () => {
  test("lists live services and leaves removed ones out", async () => {
    const slugs = (await caller().externalService.grid()).map((s) => s.slug);

    expect(slugs).toContain(LIVE);
    expect(slugs).not.toContain(REMOVED);
  });
});

describe("externalService.component", () => {
  test("returns the service fields the page head and checker link need", async () => {
    const result = await caller().externalService.component({
      serviceSlug: LIVE,
      componentSlug: COMPONENT,
    });

    expect(result.found).toBe(true);
    expect(result.service).toEqual({
      slug: LIVE,
      name: `Test ${LIVE}`,
      url: "https://example.com",
      statusPageUrl: "https://status.example.com",
      indexable: true,
    });
    expect(result.component).toMatchObject({ slug: COMPONENT, name: "API" });
  });

  test("answers found: false for an unknown component or service", async () => {
    const unknownComponent = await caller().externalService.component({
      serviceSlug: LIVE,
      componentSlug: "nope",
    });
    const unknownService = await caller().externalService.component({
      serviceSlug: `${TEST_PREFIX}-nope`,
      componentSlug: COMPONENT,
    });

    expect(unknownComponent).toMatchObject({ found: false, component: null });
    expect(unknownService).toMatchObject({ found: false, service: null });
  });

  test("surfaces a failed lookup instead of answering found: false", async () => {
    vi.mocked(getExternalComponentBySlug).mockRejectedValueOnce(
      new Error("database unavailable"),
    );

    await expect(
      caller().externalService.component({
        serviceSlug: LIVE,
        componentSlug: COMPONENT,
      }),
    ).rejects.toThrow("database unavailable");
  });
});
