import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();

// Round-trips through JSON like the real Upstash client.
vi.mock("@openstatus/upstash", async () => {
  const { cacheThrough } =
    await import("@openstatus/upstash/src/redis/cache-through");
  return {
    cacheThrough,
    redis: {
      get: async (key: string) => {
        const raw = store.get(key);
        return raw === undefined ? null : JSON.parse(raw);
      },
      set: async (key: string, value: unknown) => {
        store.set(key, JSON.stringify(value));
        return "OK";
      },
    },
  };
});

const service = { id: 1, slug: "github" };
const component = { id: 7, slug: "api" };

vi.mock("@openstatus/services/external-service", () => ({
  listExternalServices: vi.fn(async () => [service]),
  getExternalServiceBySlug: vi.fn(async ({ slug }: { slug: string }) =>
    slug === service.slug ? service : null,
  ),
}));

vi.mock("@openstatus/services/external-service-component", () => ({
  listRecentlyFetchedServiceIds: vi.fn(async () => [service.id]),
  listExternalComponentsBySlug: vi.fn(async ({ slug }: { slug: string }) =>
    slug === service.slug
      ? { service, supported: true, components: [component] }
      : { service: null, supported: false, components: [] },
  ),
  getExternalComponentBySlug: vi.fn(
    async (ref: { serviceSlug: string; componentSlug: string }) => {
      if (ref.serviceSlug !== service.slug) {
        return { service: null, component: null };
      }
      return {
        service,
        component: ref.componentSlug === component.slug ? component : null,
      };
    },
  ),
}));

const incident = { id: 3, resolvedAt: new Date("2026-11-01T00:00:00.000Z") };

vi.mock("@openstatus/services/external-service-incident", () => ({
  listExternalIncidentsBySlug: vi.fn(async ({ slug }: { slug: string }) =>
    slug === service.slug
      ? { service, supported: true, incidents: [incident] }
      : { service: null, supported: false, incidents: [] },
  ),
  listExternalIncidentsByComponent: vi.fn(async () => [incident]),
  listExternalIncidentsByServiceId: vi.fn(async () => [incident]),
}));

const { getExternalServiceBySlug } =
  await import("@openstatus/services/external-service");
const { getExternalComponentBySlug, listExternalComponentsBySlug } =
  await import("@openstatus/services/external-service-component");
const {
  listExternalIncidentsByComponent,
  listExternalIncidentsBySlug,
  listExternalIncidentsByServiceId,
} = await import("@openstatus/services/external-service-incident");
const {
  cachedExternalComponentBySlug,
  cachedExternalComponentsBySlug,
  cachedExternalIncidentsByComponent,
  cachedExternalIncidentsBySlug,
  cachedExternalOverlayIncidents,
  cachedExternalServiceBySlug,
} = await import("./external-service-cache");

describe("external service lookups", () => {
  const url = process.env.UPSTASH_REDIS_REST_URL;

  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = "http://redis.test";
    store.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    // assigning `undefined` would store the truthy string "undefined"
    if (url === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = url;
  });

  it("caches a service that exists", async () => {
    await cachedExternalServiceBySlug("github");
    const hit = await cachedExternalServiceBySlug("github");

    expect(hit).toEqual(service);
    expect(getExternalServiceBySlug).toHaveBeenCalledTimes(1);
  });

  it("writes no key for a service slug that does not exist", async () => {
    expect(await cachedExternalServiceBySlug("made-up")).toBeNull();
    expect(await cachedExternalServiceBySlug("made-up")).toBeNull();

    expect(store.size).toBe(0);
    expect(getExternalServiceBySlug).toHaveBeenCalledTimes(2);
  });

  it("caches a component that exists", async () => {
    const ref = { serviceSlug: "github", componentSlug: "api" };
    await cachedExternalComponentBySlug(ref);
    const hit = await cachedExternalComponentBySlug(ref);

    expect(hit).toEqual({ service, component });
    expect(getExternalComponentBySlug).toHaveBeenCalledTimes(1);
  });

  it("writes no key for an unknown component, or one under an unknown service", async () => {
    await cachedExternalComponentBySlug({
      serviceSlug: "github",
      componentSlug: "made-up",
    });
    await cachedExternalComponentBySlug({
      serviceSlug: "made-up",
      componentSlug: "api",
    });

    expect(store.size).toBe(0);
  });

  it("caches a component list, but not for a service slug that does not exist", async () => {
    await cachedExternalComponentsBySlug("github");
    await cachedExternalComponentsBySlug("github");
    await cachedExternalComponentsBySlug("made-up");

    expect(store.size).toBe(1);
    expect(listExternalComponentsBySlug).toHaveBeenCalledTimes(2);
  });

  it("caches recent incidents, but not for a service slug that does not exist", async () => {
    await cachedExternalIncidentsBySlug({ slug: "github", limit: 5 });
    const hit = await cachedExternalIncidentsBySlug({
      slug: "github",
      limit: 5,
    });
    await cachedExternalIncidentsBySlug({ slug: "made-up", limit: 5 });

    // A hit must keep the `Date`s the router calls `toISOString()` on.
    expect(hit.incidents).toEqual([incident]);
    expect(store.size).toBe(1);
    expect(listExternalIncidentsBySlug).toHaveBeenCalledTimes(2);
  });

  it("keeps component incidents apart per component", async () => {
    const api = { externalServiceId: 1, upstreamComponentId: "a", limit: 5 };
    await cachedExternalIncidentsByComponent(api);
    await cachedExternalIncidentsByComponent(api);
    await cachedExternalIncidentsByComponent({
      ...api,
      upstreamComponentId: "b",
    });

    expect(listExternalIncidentsByComponent).toHaveBeenCalledTimes(2);
  });

  it("reads overlay incidents from one day before the visible window", async () => {
    vi.setSystemTime(new Date("2026-11-10T00:00:00.000Z"));
    await cachedExternalOverlayIncidents({ externalServiceId: 2, days: 45 });

    expect(listExternalIncidentsByServiceId).toHaveBeenCalledWith({
      externalServiceId: 2,
      since: new Date("2026-09-25T00:00:00.000Z"),
    });
  });

  it("shares overlay incidents across calls made at different times", async () => {
    const args = { externalServiceId: 1, days: 45 };
    await cachedExternalOverlayIncidents(args);
    vi.setSystemTime(Date.now() + 5_000);
    const hit = await cachedExternalOverlayIncidents(args);

    expect(hit).toEqual([incident]);
    expect(listExternalIncidentsByServiceId).toHaveBeenCalledTimes(1);
  });
});
