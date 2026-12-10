import type { RouterOutputs } from "@openstatus/api";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { defaultMetadata } from "@/lib/metadata/shared-metadata";

type ComponentDetail = RouterOutputs["externalService"]["component"];

const answer = vi.hoisted(() => ({
  current: (): unknown => {
    throw new Error("no answer set");
  },
}));

vi.mock("@/lib/trpc/server", () => ({
  HydrateClient: () => null,
  trpc: {},
  getQueryClient: () => ({
    fetchQuery: async () => answer.current(),
  }),
}));

vi.mock("@/app/(landing)/status/prefetch", () => ({
  componentDetailOptions: () => ({}),
  prefetchPopularStatus: async () => [],
}));

const { generateMetadata } = await import("./layout");

const params = Promise.resolve({ id: "acme", component: "api" });

function found(stale: boolean): ComponentDetail {
  return {
    found: true,
    service: {
      slug: "acme",
      name: "Acme",
      url: "https://acme.com",
      statusPageUrl: "https://status.acme.com",
      indexable: true,
    },
    component: {
      id: 7,
      slug: "api",
      name: "API",
      description: null,
      groupName: null,
      indicator: "none",
      status: "operational",
      lastFetchedAt: 0,
      stale,
      escalated: false,
      reporters: 0,
    },
    history: [],
    incidents: [],
    overlayIncidents: [],
  };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("component page metadata", () => {
  test("titles the page after the component and lets it be indexed", async () => {
    answer.current = () => found(false);

    const metadata = await generateMetadata({ params });

    expect(metadata.title).toContain("Acme API");
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.alternates?.canonical).toMatch(/\/status\/acme\/api$/);
  });

  test("keeps a stale component out of the index", async () => {
    answer.current = () => found(true);

    const metadata = await generateMetadata({ params });

    expect(metadata.robots).toEqual({ index: false, follow: true });
  });

  test("says Not Found for an unknown component", async () => {
    answer.current = (): ComponentDetail => ({
      found: false,
      service: null,
      component: null,
      history: [],
      incidents: [],
      overlayIncidents: [],
    });

    const metadata = await generateMetadata({ params });

    expect(metadata.title).toBe("Not Found");
  });

  test("falls back to the default metadata when the lookup fails", async () => {
    answer.current = () => {
      throw new Error("database unavailable");
    };

    const metadata = await generateMetadata({ params });

    expect(metadata).toEqual(defaultMetadata);
  });
});
