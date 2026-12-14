import type { RouterOutputs } from "@openstatus/api";
import { isFresh } from "@openstatus/services/external-service-status/effective";

import { isNotFound } from "@/lib/trpc/error";
import { getQueryClient, trpc } from "@/lib/trpc/server";

import {
  type MdIncident,
  getComponentFullName,
  providerStatus,
  renderComponentMarkdown,
  renderServiceMarkdown,
} from "./status-render";

type Incident =
  RouterOutputs["externalService"]["incidents"]["incidents"][number];

export const HISTORY_DAYS = 45;

const GENERIC_MESSAGES = new Set(["", "all systems operational"]);

function settled<T>(result: PromiseSettledResult<T>, fallback: T): T {
  if (result.status === "fulfilled") return result.value;
  console.warn("[status mcp] query failed:", result.reason);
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

type ServiceArgs = Parameters<typeof renderServiceMarkdown>[0];
type ComponentArgs = Parameters<typeof renderComponentMarkdown>[0];

// `moved`: the slug asked for is an alias of the canonical one.
export type StatusDetail =
  | { moved: { slug: string; name: string } }
  | { args: ServiceArgs };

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
  const { service, latest } = detail;
  if (service.slug !== slug) {
    return { moved: { slug: service.slug, name: service.name } };
  }

  const [recentRes, compRes] = await Promise.allSettled([
    queryClient.fetchQuery(
      trpc.externalService.incidents.queryOptions({ slug }),
    ),
    // One day of history: only the current status of each component is shown.
    queryClient.fetchQuery(
      trpc.externalService.components.queryOptions({ slug, days: 1 }),
    ),
  ]);
  const recent = settled(recentRes, { supported: false, incidents: [] });
  const comps = settled(compRes, { supported: false, components: [] });

  const checkedAt = latest?.lastFetchedAt ?? 0;
  const message = latest?.statusMessage.trim() ?? "";

  return {
    args: {
      name: service.name,
      slug: service.slug,
      url: service.url,
      statusPageUrl: service.statusPageUrl,
      description: service.description,
      // The provider's own reading: `detail.effective` also folds in user
      // reports.
      effective: {
        indicator: latest?.indicator ?? "",
        status: latest?.status ?? "",
      },
      checkedAt,
      stale: checkedAt > 0 && !isFresh(checkedAt),
      providerMessage: GENERIC_MESSAGES.has(message.toLowerCase())
        ? null
        : message,
      activeIncidents: detail.overlayIncidents
        .filter((i) => i.resolvedAt == null)
        .map((i) => toMdIncident(i, service.statusPageUrl)),
      recentIncidents: recent.supported
        ? recent.incidents.map((i) => toMdIncident(i, service.statusPageUrl))
        : null,
      components: comps.supported ? comps.components.map(providerStatus) : null,
      history: detail.history,
      historyDays: HISTORY_DAYS,
    },
  };
}

export async function loadStatusComponent(
  serviceSlug: string,
  componentSlug: string,
): Promise<StatusComponentDetail | null> {
  const {
    service,
    component: reported,
    history,
    incidents,
  } = await getQueryClient().fetchQuery(
    trpc.externalService.component.queryOptions({
      serviceSlug,
      componentSlug,
      days: HISTORY_DAYS,
    }),
  );
  if (!service || !reported) return null;
  const component = providerStatus(reported);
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
      checkedAt,
      stale: checkedAt > 0 && !fresh,
      incidents: incidents.map((i) => toMdIncident(i, service.statusPageUrl)),
      history,
      historyDays: HISTORY_DAYS,
    },
  };
}
