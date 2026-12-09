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

const { getExternalServiceBySlug } =
  await import("@openstatus/services/external-service");
const { getExternalComponentBySlug } =
  await import("@openstatus/services/external-service-component");
const { cachedExternalComponentBySlug, cachedExternalServiceBySlug } =
  await import("./external-service-cache");

describe("external service lookups", () => {
  const url = process.env.UPSTASH_REDIS_REST_URL;

  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = "http://redis.test";
    store.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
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
});
