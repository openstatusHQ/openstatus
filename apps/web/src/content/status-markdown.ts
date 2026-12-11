import type { RouterOutputs } from "@openstatus/api";
import {
  REPORT_THRESHOLD,
  REPORT_WINDOW_MINUTES,
  isFresh,
} from "@openstatus/services/external-service-status/effective";

import { getComponentFullName } from "@/app/(landing)/status/utils";
import { POPULAR_STATUS_SLUGS } from "@/data/popular-status";
import { isNotFound } from "@/lib/trpc/error";
import { getQueryClient, trpc } from "@/lib/trpc/server";

import { canonicalUrl, frontmatter } from "./frontmatter";
import { sections } from "./sections";
import {
  type MdIncident,
  renderComponentMarkdown,
  renderIndexMarkdown,
  renderServiceMarkdown,
} from "./status-markdown-render";

// Every read goes through the procedures the pages use, so the markdown and
// the HTML of a URL agree on status, staleness and user reports.

type Incident =
  RouterOutputs["externalService"]["incidents"]["incidents"][number];
type Reports = RouterOutputs["externalService"]["reports"];

const HISTORY_DAYS = 45;

function countryCount(n: number): string {
  if (n <= 0) return "";
  return ` from ${n} ${n === 1 ? "country" : "countries"}`;
}

function renderReportsMarkdown(serviceName: string, reports: Reports): string {
  const { reporters, countries } = reports.window;
  const dailyWithReports = reports.daily.filter((r) => r.total > 0);
  if (reporters === 0 && dailyWithReports.length === 0) return "";

  let md = `## ${serviceName} user reports\n\n`;
  // A failed window read has no count to state.
  if (reports.windowOk) {
    md +=
      reporters >= REPORT_THRESHOLD
        ? `Users are reporting problems with ${serviceName}: ${reporters} in the last ${REPORT_WINDOW_MINUTES} minutes${countryCount(countries)}.\n\n`
        : `${reporters} user ${reporters === 1 ? "report" : "reports"} in the last ${REPORT_WINDOW_MINUTES} minutes${countryCount(countries)}.\n\n`;
  }

  if (reports.topCountries.length > 0) {
    md += `Top countries: ${reports.topCountries.map((c) => `${c.country} (${c.total})`).join(", ")}\n\n`;
  }

  if (dailyWithReports.length > 0) {
    md += "| Day | Reports | Reporters |\n";
    md += "| --- | --- | --- |\n";
    for (const r of dailyWithReports) {
      md += `| ${r.day} | ${r.total} | ${r.reporters} |\n`;
    }
    md += "\n";
  }

  return md;
}

const GENERIC_MESSAGES = new Set(["", "all systems operational"]);

function settled<T>(result: PromiseSettledResult<T>, fallback: T): T {
  if (result.status === "fulfilled") return result.value;
  console.warn("[status markdown] query failed:", result.reason);
  return fallback;
}

function toMdIncident(i: Incident, statusPageUrl: string): MdIncident {
  return {
    name: i.name,
    status: i.status,
    impact: i.impact ?? null,
    url: i.shortlink ?? `${statusPageUrl}/incidents/${i.id}`,
    startedAt: i.startedAt ? new Date(i.startedAt) : null,
    createdAt: new Date(i.createdAt),
    resolvedAt: i.resolvedAt ? new Date(i.resolvedAt) : null,
  };
}

export async function generateStatusIndexMarkdown(): Promise<string> {
  const services = await getQueryClient().fetchQuery(
    trpc.externalService.grid.queryOptions(),
  );

  const md = frontmatter({
    title: sections.status.title,
    url: canonicalUrl(sections.status.path),
    description: sections.status.description,
  });
  return (
    md +
    renderIndexMarkdown({
      description: sections.status.description,
      popularSlugs: POPULAR_STATUS_SLUGS,
      services: services.map((s) => {
        // The grid blanks a reading older than 2 hours, so an empty status
        // means there is nothing current to show.
        const hasData = s.indicator !== "" || s.status !== "";
        return {
          slug: s.slug,
          name: s.name,
          indicator: s.indicator,
          status: s.status,
          statusMessage: hasData ? s.statusMessage : null,
          hasData,
        };
      }),
    })
  );
}

type ServiceArgs = Parameters<typeof renderServiceMarkdown>[0];
type ComponentArgs = Parameters<typeof renderComponentMarkdown>[0];

// `moved`: the slug asked for is an alias of the canonical one.
export type StatusDetail =
  | { moved: { slug: string; name: string } }
  | { args: ServiceArgs; reports: Reports | null };

export type StatusComponentDetail =
  | { moved: { serviceSlug: string; componentSlug: string; name: string } }
  | { args: ComponentArgs };

export async function loadStatusDetail(
  slug: string,
): Promise<StatusDetail | null> {
  const queryClient = getQueryClient();
  const detail = await queryClient
    .fetchQuery(
      trpc.externalService.detail.queryOptions({ slug, days: HISTORY_DAYS }),
    )
    .catch((err: unknown) => {
      if (isNotFound(err)) return null;
      throw err;
    });
  if (!detail) return null;
  const { service, latest, effective } = detail;
  if (service.slug !== slug) {
    return { moved: { slug: service.slug, name: service.name } };
  }

  const [recentRes, compRes, reportsRes] = await Promise.allSettled([
    queryClient.fetchQuery(
      trpc.externalService.incidents.queryOptions({ slug }),
    ),
    // One day of history: only the current status of each component is shown.
    queryClient.fetchQuery(
      trpc.externalService.components.queryOptions({ slug, days: 1 }),
    ),
    queryClient.fetchQuery(
      trpc.externalService.reports.queryOptions({ slug, days: HISTORY_DAYS }),
    ),
  ]);
  const recent = settled(recentRes, { supported: false, incidents: [] });
  const comps = settled(compRes, { supported: false, components: [] });

  const checkedAt = latest?.lastFetchedAt ?? 0;
  const message = latest?.statusMessage.trim() ?? "";

  return {
    reports: settled(reportsRes, null),
    args: {
      name: service.name,
      slug: service.slug,
      url: service.url,
      statusPageUrl: service.statusPageUrl,
      description: service.description,
      effective,
      checkedAt,
      stale: checkedAt > 0 && !isFresh(checkedAt),
      providerMessage: GENERIC_MESSAGES.has(message.toLowerCase())
        ? null
        : message,
      reporters: detail.reports.reporters,
      windowMinutes: REPORT_WINDOW_MINUTES,
      activeIncidents: detail.overlayIncidents
        .filter((i) => i.resolvedAt == null)
        .map((i) => toMdIncident(i, service.statusPageUrl)),
      recentIncidents: recent.supported
        ? recent.incidents.map((i) => toMdIncident(i, service.statusPageUrl))
        : null,
      components: comps.supported ? comps.components : null,
      history: detail.history,
      historyDays: HISTORY_DAYS,
    },
  };
}

/** The page without frontmatter or the site-relative links footer. */
export function renderStatusDetailBody(
  detail: Extract<StatusDetail, { args: unknown }>,
): string {
  let md = renderServiceMarkdown(detail.args);
  if (detail.reports) {
    md += renderReportsMarkdown(detail.args.name, detail.reports);
  }
  return md;
}

export async function generateStatusDetailMarkdown(
  slug: string,
): Promise<string | null> {
  const detail = await loadStatusDetail(slug);
  if (!detail) return null;
  if ("moved" in detail) {
    const canonical = `/status/${detail.moved.slug}`;
    return `${frontmatter({
      title: `${detail.moved.name} Status`,
      url: canonicalUrl(canonical),
      description: `This service moved to ${canonical}.`,
    })}# Redirect\n\nThis service moved. Canonical: [${canonical}.md](${canonical}.md)\n`;
  }
  const { name, statusPageUrl } = detail.args;

  let md = frontmatter({
    title: `Is ${name} down? ${name} status`,
    url: canonicalUrl(`/status/${slug}`),
    description: `Live ${name} status, what is affected right now, uptime over the last ${HISTORY_DAYS} days and recent incidents, tracked by openstatus.`,
  });
  md += renderStatusDetailBody(detail);

  md += "## Links\n\n";
  md += `- HTML page: /status/${slug}\n`;
  md += `- Upstream: ${statusPageUrl}\n`;
  md += "- All services: /status.md\n";

  return md;
}

export async function loadStatusComponent(
  serviceSlug: string,
  componentSlug: string,
): Promise<StatusComponentDetail | null> {
  const { service, component, history, incidents } =
    await getQueryClient().fetchQuery(
      trpc.externalService.component.queryOptions({
        serviceSlug,
        componentSlug,
        days: HISTORY_DAYS,
      }),
    );
  if (!service || !component) return null;
  if (service.slug !== serviceSlug || component.slug !== componentSlug) {
    return {
      moved: {
        serviceSlug: service.slug,
        componentSlug: component.slug,
        name: component.name,
      },
    };
  }

  const checkedAt = component.lastFetchedAt;
  // A reading older than 2 hours is not "now": show unknown, not a past status.
  const fresh = isFresh(checkedAt);

  return {
    args: {
      serviceName: service.name,
      serviceSlug: service.slug,
      statusPageUrl: service.statusPageUrl,
      fullName: getComponentFullName(service.name, component.name),
      component: {
        ...component,
        indicator: fresh ? component.indicator : "",
        status: fresh ? component.status : "",
      },
      escalated: fresh && component.escalated,
      checkedAt,
      stale: checkedAt > 0 && !fresh,
      reporters: component.reporters,
      windowMinutes: REPORT_WINDOW_MINUTES,
      incidents: incidents.map((i) => toMdIncident(i, service.statusPageUrl)),
      history,
      historyDays: HISTORY_DAYS,
    },
  };
}

export async function generateStatusComponentMarkdown(
  serviceSlug: string,
  componentSlug: string,
): Promise<string | null> {
  const detail = await loadStatusComponent(serviceSlug, componentSlug);
  if (!detail) return null;
  if ("moved" in detail) {
    const canonical = `/status/${detail.moved.serviceSlug}/${detail.moved.componentSlug}`;
    return `${frontmatter({
      title: `${detail.moved.name} Status`,
      url: canonicalUrl(canonical),
      description: `This component moved to ${canonical}.`,
    })}# Redirect\n\nThis component moved. Canonical: [${canonical}.md](${canonical}.md)\n`;
  }
  const { fullName } = detail.args;
  const canonical = `/status/${serviceSlug}/${componentSlug}`;

  let md = frontmatter({
    title: `Is ${fullName} down? ${fullName} status`,
    url: canonicalUrl(canonical),
    description: `Live ${fullName} status, uptime over the last ${HISTORY_DAYS} days and recent incidents, tracked by openstatus.`,
  });
  md += renderComponentMarkdown(detail.args);
  md += "## Links\n\n";
  md += `- HTML page: ${canonical}\n`;
  md += `- Service: /status/${serviceSlug}.md\n`;
  return md;
}
