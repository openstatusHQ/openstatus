import type { RouterOutputs } from "@openstatus/api";
import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

type Ext = RouterOutputs["externalService"];
type Input = Record<string, unknown>;

// One answer per procedure, set by each test. `fetchQuery` just runs the read.
const answers = vi.hoisted(() => ({
  current: {} as Record<string, (input: Input) => unknown>,
}));

vi.mock("@/lib/trpc/server", () => {
  const procedure = (name: string) => ({
    queryOptions: (input: Input = {}) => ({
      queryFn: async () => {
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
        grid: procedure("grid"),
        detail: procedure("detail"),
        incidents: procedure("incidents"),
        components: procedure("components"),
        reports: procedure("reports"),
        component: procedure("component"),
      },
    },
  };
});

const {
  generateStatusComponentMarkdown,
  generateStatusDetailMarkdown,
  generateStatusIndexMarkdown,
} = await import("./status-markdown");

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

const noReports: Ext["reports"] = {
  window: { reporters: 0, countries: 0, total: 0 },
  windowOk: true,
  threshold: 7,
  daily: [],
  topCountries: [],
};

beforeEach(() => {
  answers.current = {
    incidents: () => ({ supported: true, incidents: [] }),
    components: () => ({ supported: false, components: [] }),
    reports: () => noReports,
  };
});

describe("generateStatusIndexMarkdown", () => {
  test("lists a service the grid blanked as unknown, without its message", async () => {
    answers.current.grid = (): Ext["grid"] => [
      {
        slug: "acme",
        name: "Acme",
        url: "https://acme.com",
        aliases: [],
        indicator: "major",
        status: "partial_outage",
        statusMessage: "Partial outage",
        escalated: false,
        reporters: 0,
      },
      {
        slug: "quiet",
        name: "Quiet",
        url: "https://quiet.dev",
        aliases: [],
        indicator: "",
        status: "",
        statusMessage: "Status unavailable",
        escalated: false,
        reporters: 0,
      },
    ];

    const md = await generateStatusIndexMarkdown();

    expect(md).toContain("## Having issues now (1)");
    expect(md).toContain("| [Acme](/status/acme.md) |");
    expect(md).toContain("- [Quiet](/status/quiet.md): unknown");
    expect(md).not.toContain("Status unavailable");
  });
});

describe("generateStatusDetailMarkdown", () => {
  test("returns null for an unknown service", async () => {
    answers.current.detail = () => {
      throw new TRPCError({ code: "NOT_FOUND" });
    };

    expect(await generateStatusDetailMarkdown("nope")).toBeNull();
  });

  test("rethrows any other failure", async () => {
    answers.current.detail = () => {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "boom" });
    };

    await expect(generateStatusDetailMarkdown("acme")).rejects.toThrow("boom");
  });

  test("points an alias at the canonical page instead of rendering it", async () => {
    answers.current.detail = () => detail();

    const md = await generateStatusDetailMarkdown("acme-old");

    expect(md).toContain("# Redirect");
    expect(md).toContain("[/status/acme.md](/status/acme.md)");
  });

  test("renders the service with its open incidents and user reports", async () => {
    answers.current.detail = () =>
      detail({
        reports: { reporters: 9, threshold: 7 },
        overlayIncidents: [
          incident({ id: "open", name: "API errors" }),
          incident({
            id: "done",
            name: "Old outage",
            resolvedAt: "2026-11-01T00:00:00.000Z",
          }),
        ],
      });
    answers.current.reports = (): Ext["reports"] => ({
      window: { reporters: 9, countries: 2, total: 12 },
      windowOk: true,
      threshold: 7,
      daily: [{ day: "2026-11-06", reporters: 9, total: 12 }],
      topCountries: [{ country: "DE", total: 8 }],
    });

    const md = await generateStatusDetailMarkdown("acme");

    expect(md).toContain("# Is Acme down?");
    expect(md).toContain("- About: Widgets as a service");
    expect(md).toContain("https://status.acme.com/incidents/open");
    expect(md).not.toContain("https://status.acme.com/incidents/done");
    expect(md).toContain(
      "Users are reporting problems with Acme: 9 in the last 15 minutes from 2 countries.",
    );
    expect(md).toContain("Top countries: DE (8)");
  });

  test("states no report count when the window read failed", async () => {
    answers.current.detail = () => detail();
    answers.current.reports = (): Ext["reports"] => ({
      ...noReports,
      windowOk: false,
      daily: [{ day: "2026-11-06", reporters: 3, total: 4 }],
    });

    const md = await generateStatusDetailMarkdown("acme");

    expect(md).toContain("| 2026-11-06 | 4 | 3 |");
    expect(md).not.toContain("0 user reports");
  });

  test("still renders when a secondary read fails", async () => {
    answers.current.detail = () => detail();
    answers.current.reports = () => {
      throw new Error("reports down");
    };

    const md = await generateStatusDetailMarkdown("acme");

    expect(md).toContain("# Is Acme down?");
    expect(md).not.toContain("user reports\n");
  });
});

describe("generateStatusComponentMarkdown", () => {
  test("returns null when the component is not found", async () => {
    answers.current.component = (): Ext["component"] => ({
      found: false,
      service: null,
      component: null,
      history: [],
      incidents: [],
      overlayIncidents: [],
    });

    expect(await generateStatusComponentMarkdown("acme", "nope")).toBeNull();
  });

  test("points an aliased slug at the canonical page", async () => {
    answers.current.component = () => component();

    const md = await generateStatusComponentMarkdown("acme", "old-api");

    expect(md).toContain("# Redirect");
    expect(md).toContain("[/status/acme/api.md](/status/acme/api.md)");
  });

  test("shows a fresh reading as the current status", async () => {
    answers.current.component = () => component();

    const md = await generateStatusComponentMarkdown("acme", "api");

    expect(md).toContain("- Status: partial outage");
  });

  test("shows a reading older than two hours as unknown, not as a past outage", async () => {
    answers.current.component = () =>
      component({
        lastFetchedAt: Date.now() - 3 * 60 * 60 * 1000,
        escalated: true,
      });

    const md = await generateStatusComponentMarkdown("acme", "api");

    expect(md).toContain("- Status: unknown\n");
    expect(md).toContain("(stale)");
    expect(md).not.toContain("raised by user reports");
  });
});
