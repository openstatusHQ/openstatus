import { beforeEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ accessType: "public" }));

vi.mock("@openstatus/services/public-status-page", () => ({
  getPublicStatusPageIndexing: async () => ({
    slug: "acme",
    customDomain: "",
    accessType: "public",
    allowIndex: true,
  }),
  getPublicStatusPageProxyRow: async () => null,
}));

vi.mock("@/lib/trpc/server", () => ({
  trpc: { statusPage: { get: { queryOptions: (input: unknown) => input } } },
  getQueryClient: () => ({
    fetchQuery: async () => ({
      title: "Acme Status",
      description: "All services",
      slug: "acme",
      customDomain: "",
      accessType: state.accessType,
      monitors: [],
      statusReports: [],
      maintenances: [],
    }),
  }),
}));

const { GET } = await import("./route");

const call = () =>
  GET(new Request("https://acme.openstatus.dev/llms.txt"), {
    params: Promise.resolve({ domain: "acme" }),
  });

beforeEach(() => {
  state.accessType = "public";
});

test("serves a public page", async () => {
  const res = await call();
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("Acme Status");
});

test("a stale public row does not expose a page that was just gated", async () => {
  state.accessType = "password";
  const res = await call();
  expect(res.status).toBe(404);
  expect(await res.text()).not.toContain("Acme Status");
});
