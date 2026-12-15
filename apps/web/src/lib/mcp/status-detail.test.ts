import type { RouterOutputs } from "@openstatus/api";
import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

type Ext = RouterOutputs["externalService"];
type Input = Record<string, unknown>;

// One answer per procedure, set by each test. `fetchQuery` just runs the read.
const answers = vi.hoisted(() => ({
  current: {} as Record<string, (input: Input) => unknown>,
  calls: [] as { name: string; input: Input }[],
}));

vi.mock("@/lib/trpc/server", () => {
  const procedure = (name: string) => ({
    queryOptions: (input: Input = {}) => ({
      queryFn: async () => {
        answers.calls.push({ name, input });
        const answer = answers.current[name];
        if (!answer) throw new Error(`no answer set for ${name}`);
        return answer(input);
      },
    }),
  });
  return {
    getQueryClient: () => ({
      fetchQuery: (options: { queryFn: () => Promise<unknown> }) =>
        options.queryFn(),
    }),
    trpc: {
      externalService: {
        detail: procedure("detail"),
        incidents: procedure("incidents"),
        components: procedure("components"),
        component: procedure("component"),
      },
    },
  };
});

const { loadStatusComponent, loadStatusDetail } =
  await import("./status-detail");

async function loadService(slug: string) {
  const found = await loadStatusDetail(slug);
  if (!found || !("args" in found)) throw new Error(`${slug} not loaded`);
  return found.args;
}

async function loadComponent(serviceSlug: string, componentSlug: string) {
  const found = await loadStatusComponent(serviceSlug, componentSlug);
  if (!found || !("args" in found)) throw new Error("component not loaded");
  return found.args;
}

function incident(
  over: Partial<Ext["incidents"]["incidents"][number]> = {},
): Ext["incidents"]["incidents"][number] {
  return {
    id: "inc-1",
    name: "Elevated errors",
    status: "investigating",
    impact: "minor",
    createdAt: "2026-11-06T09:00:00.000Z",
    resolvedAt: null,
    ...over,
  };
}

function detail(over: Partial<Ext["detail"]> = {}): Ext["detail"] {
  return {
    service: {
      slug: "acme",
      name: "Acme",
      url: "https://acme.com",
      statusPageUrl: "https://status.acme.com",
      description: "Widgets as a service",
      aliases: [],
      indexable: true,
    },
    latest: {
      indicator: "none",
      status: "operational",
      statusMessage: "All Systems Operational",
      timeZone: "UTC",
      lastFetchedAt: Date.now(),
    },
    history: [],
    effective: { indicator: "none", status: "operational", escalated: false },
    reports: { reporters: 0, threshold: 7 },
    overlayIncidents: [],
    ...over,
  };
}

function component(
  over: Partial<NonNullable<Ext["component"]["component"]>> = {},
): Ext["component"] {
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
      id: 1,
      slug: "api",
      name: "API",
      description: null,
      groupName: null,
      indicator: "major",
      status: "partial_outage",
      lastFetchedAt: Date.now(),
      stale: false,
      escalated: false,
      reporters: 0,
      ...over,
    },
    history: [],
    incidents: [],
    overlayIncidents: [],
  };
}

beforeEach(() => {
  answers.calls = [];
  answers.current = {
    incidents: () => ({ supported: true, incidents: [] }),
    components: () => ({ supported: false, components: [] }),
  };
});

describe("loadStatusDetail", () => {
  test("returns null for an unknown service", async () => {
    answers.current.detail = () => {
      throw new TRPCError({ code: "NOT_FOUND" });
    };

    expect(await loadStatusDetail("nope")).toBeNull();
  });

  test("rethrows any other failure", async () => {
    answers.current.detail = () => {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "boom" });
    };

    await expect(loadStatusDetail("acme")).rejects.toThrow("boom");
  });

  test("answers an alias with the canonical slug instead of the service", async () => {
    answers.current.detail = () => detail();

    expect(await loadStatusDetail("acme-old")).toEqual({
      moved: { slug: "acme", name: "Acme" },
    });
  });

  test("keeps open incidents only and drops a generic provider message", async () => {
    answers.current.detail = () =>
      detail({
        overlayIncidents: [
          incident({ id: "open", name: "API errors" }),
          incident({
            id: "done",
            name: "Old outage",
            resolvedAt: "2026-11-01T00:00:00.000Z",
          }),
        ],
      });

    const args = await loadService("acme");

    expect(args.providerMessage).toBeNull();
    expect(args.activeIncidents.map((i) => i.url)).toEqual([
      "https://status.acme.com/incidents/open",
    ]);
  });

  test("reports the provider's reading, not one raised by user reports", async () => {
    answers.current.detail = () =>
      detail({
        effective: {
          indicator: "major",
          status: "partial_outage",
          escalated: true,
        },
        reports: { reporters: 9, threshold: 7 },
      });

    const args = await loadService("acme");

    expect(args.effective).toEqual({
      indicator: "none",
      status: "operational",
    });
  });

  test("reads the slug asked for, with 45 days of history", async () => {
    answers.current.detail = () => detail();

    await loadService("acme");

    expect(answers.calls).toEqual([
      { name: "detail", input: { slug: "acme", days: 45 } },
      { name: "incidents", input: { slug: "acme" } },
      { name: "components", input: { slug: "acme", days: 1 } },
    ]);
  });

  test("undoes a component status raised by user reports", async () => {
    answers.current.detail = () => detail();
    answers.current.components = (): Ext["components"] => ({
      supported: true,
      components: [
        {
          id: 1,
          slug: "api",
          name: "API",
          description: null,
          groupName: null,
          position: 0,
          indicator: "minor",
          status: "operational",
          lastFetchedAt: Date.now(),
          escalated: true,
          history: [],
          incidents: [],
        },
      ],
    });

    const args = await loadService("acme");

    expect(args.components?.[0].indicator).toBe("none");
  });

  test("still loads when a secondary read fails", async () => {
    answers.current.detail = () => detail();
    answers.current.incidents = () => {
      throw new Error("incidents down");
    };

    const args = await loadService("acme");

    expect(args.recentIncidents).toBeNull();
  });
});

describe("loadStatusComponent", () => {
  test("returns null when the component is not found", async () => {
    answers.current.component = (): Ext["component"] => ({
      found: false,
      service: null,
      component: null,
      history: [],
      incidents: [],
      overlayIncidents: [],
    });

    expect(await loadStatusComponent("acme", "nope")).toBeNull();
  });

  test("answers an aliased slug with the canonical one", async () => {
    answers.current.component = () => component();

    expect(await loadStatusComponent("acme", "old-api")).toEqual({
      moved: { serviceSlug: "acme", componentSlug: "api", name: "API" },
    });
  });

  test("reads the component asked for and undoes a status raised by user reports", async () => {
    answers.current.component = () =>
      component({
        indicator: "minor",
        status: "operational",
        escalated: true,
        reporters: 9,
      });

    const args = await loadComponent("acme", "api");

    expect(answers.calls).toEqual([
      {
        name: "component",
        input: { serviceSlug: "acme", componentSlug: "api", days: 45 },
      },
    ]);
    expect(args.component.indicator).toBe("none");
  });

  test("keeps a fresh reading as the current status", async () => {
    answers.current.component = () => component();

    const args = await loadComponent("acme", "api");

    expect(args.component.indicator).toBe("major");
    expect(args.stale).toBe(false);
  });

  test("blanks a reading older than two hours, so it is not shown as a current outage", async () => {
    answers.current.component = () =>
      component({ lastFetchedAt: Date.now() - 3 * 60 * 60 * 1000 });

    const args = await loadComponent("acme", "api");

    expect(args.component.indicator).toBe("");
    expect(args.component.status).toBe("");
    expect(args.stale).toBe(true);
  });
});
