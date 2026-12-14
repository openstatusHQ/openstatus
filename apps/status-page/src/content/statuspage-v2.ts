import type { RouterOutputs } from "@openstatus/api";

import { componentStatus, isoOrNull, pageIndicator } from "./status-vocab";

/**
 * Atlassian Statuspage's public API v2 (`/api/v2/summary.json` and siblings),
 * field for field, so a client that polls a Statuspage keeps working when the
 * page moves here. `status-json.ts` is the slimmer openstatus-native payload;
 * this one carries every key the Statuspage responses have; the ones openstatus
 * has no value for (tweet fields, `start_date`, `reminder_intervals`) are
 * null.
 */

type Page = NonNullable<RouterOutputs["statusPage"]["get"]>;
type Tracker = Page["trackers"][number];
type TrackerComponent = Extract<Tracker, { type: "component" }>["component"];
type Report = Page["statusReports"][number];
type Maintenance = Page["maintenances"][number];
type DateLike = Date | string | number | null | undefined;

export type V2Endpoint =
  | "summary"
  | "status"
  | "components"
  | "incidents"
  | "incidents-unresolved"
  | "maintenances"
  | "maintenances-upcoming"
  | "maintenances-active";

const ENDPOINTS: Record<string, V2Endpoint> = {
  "summary.json": "summary",
  "status.json": "status",
  "components.json": "components",
  "incidents.json": "incidents",
  "incidents/unresolved.json": "incidents-unresolved",
  "scheduled-maintenances.json": "maintenances",
  "scheduled-maintenances/upcoming.json": "maintenances-upcoming",
  "scheduled-maintenances/active.json": "maintenances-active",
};

const MAX_ENDPOINT_SEGMENTS = 2;

// Statuspage returns the 50 most recent entries from its list endpoints.
const LIST_LIMIT = 50;

/**
 * The endpoint is the tail of the path (one or two segments); an optional
 * leading segment is a path-based slug (`/api/v2/{slug}/summary.json`), as on
 * the `/api/status` route. Returns null for unknown shapes so the handler 404s.
 */
export function matchV2Endpoint(
  path: string[],
): { endpoint: V2Endpoint; slug: string | null } | null {
  for (let take = MAX_ENDPOINT_SEGMENTS; take >= 1; take--) {
    const slugSegments = path.length - take;
    if (slugSegments < 0 || slugSegments > 1) continue;
    const key = path.slice(slugSegments).join("/");
    // Own keys only: `constructor` or `toString` must not count as endpoints.
    const endpoint = Object.hasOwn(ENDPOINTS, key) ? ENDPOINTS[key] : undefined;
    if (endpoint) {
      return { endpoint, slug: slugSegments === 1 ? path[0] : null };
    }
  }
  return null;
}

function time(date: DateLike): number {
  if (date === null || date === undefined) return 0;
  const t = new Date(date).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function pageBlock(page: Page, baseUrl: string) {
  return {
    id: String(page.id),
    name: page.title,
    url: baseUrl,
    time_zone: page.defaultTimezone,
    updated_at: isoOrNull(page.updatedAt),
  };
}

// Groups share the component list with their children, so their ids need a
// namespace of their own.
function groupId(id: number) {
  return `group-${id}`;
}

function componentBlock(
  component: Pick<
    TrackerComponent,
    "id" | "name" | "description" | "createdAt" | "updatedAt"
  > & { groupId?: number | null },
  args: { pageId: string; status: string; position: number },
) {
  return {
    id: String(component.id),
    name: component.name,
    status: args.status,
    created_at: isoOrNull(component.createdAt),
    updated_at: isoOrNull(component.updatedAt),
    position: args.position,
    description: component.description || null,
    showcase: true,
    start_date: null,
    group_id: component.groupId ? groupId(component.groupId) : null,
    page_id: args.pageId,
    group: false,
    only_show_if_degraded: false,
  };
}

/**
 * The tracker tree as Statuspage's flat list: a group is itself an entry
 * (`group: true`, child ids in `components`) and its children point back
 * through `group_id`.
 */
function componentList(page: Page) {
  const pageId = String(page.id);
  const groups = new Map(page.pageComponentGroups.map((g) => [g.id, g]));
  const out: Record<string, unknown>[] = [];
  page.trackers.forEach((tracker, index) => {
    const position = index + 1;
    if (tracker.type === "component") {
      out.push(
        componentBlock(
          { ...tracker.component, groupId: null },
          {
            pageId,
            status: componentStatus(tracker.component.status),
            position,
          },
        ),
      );
      return;
    }
    const group = groups.get(tracker.groupId);
    out.push({
      id: groupId(tracker.groupId),
      name: tracker.groupName,
      status: componentStatus(tracker.status),
      created_at: isoOrNull(group?.createdAt),
      updated_at: isoOrNull(group?.updatedAt),
      position,
      description: null,
      showcase: false,
      start_date: null,
      group_id: null,
      page_id: pageId,
      group: true,
      only_show_if_degraded: false,
      components: tracker.components.map((c) => String(c.id)),
    });
    tracker.components.forEach((component, childIndex) => {
      out.push(
        componentBlock(
          { ...component, groupId: tracker.groupId },
          {
            pageId,
            status: componentStatus(component.status),
            position: childIndex + 1,
          },
        ),
      );
    });
  });
  return out;
}

/** Live status and tracker position of every component shown on the page. */
function liveComponents(page: Page) {
  const live = new Map<number, { status: string; position: number }>();
  page.trackers.forEach((tracker, index) => {
    if (tracker.type === "component") {
      live.set(tracker.component.id, {
        status: componentStatus(tracker.component.status),
        position: index + 1,
      });
      return;
    }
    tracker.components.forEach((component, childIndex) => {
      live.set(component.id, {
        status: componentStatus(component.status),
        position: childIndex + 1,
      });
    });
  });
  return live;
}

type Live = ReturnType<typeof liveComponents>;

type LinkedComponent =
  Report["statusReportsToPageComponents"][number]["pageComponent"];

function linkedComponents(
  links: { pageComponent: LinkedComponent }[],
  pageId: string,
  live: Live,
) {
  return links.map(({ pageComponent }) => {
    const current = live.get(pageComponent.id);
    return componentBlock(pageComponent, {
      pageId,
      status: current?.status ?? "operational",
      position: current?.position ?? 0,
    });
  });
}

// openstatus component impacts onto Statuspage's incident `impact` enum.
// Ordered mildest first, so the worst impact is the highest index.
const IMPACT_LEVELS = ["none", "minor", "major", "critical"] as const;
const IMPACT_RANK: Record<string, number> = {
  operational: 0,
  degraded_performance: 1,
  partial_outage: 2,
  major_outage: 3,
};

// A report written before per-component impacts existed renders as degraded on
// the page (see LEGACY_IMPACT_WEIGHT), which is Statuspage's `minor`.
const LEGACY_IMPACT = "minor";

function incidentBlock(
  report: Report,
  args: { pageId: string; baseUrl: string; live: Live },
) {
  const id = String(report.id);
  const names = new Map(
    report.statusReportsToPageComponents.map((link) => [
      link.pageComponent.id,
      link.pageComponent.name,
    ]),
  );
  const oldestFirst = [...report.statusReportUpdates].sort(
    (a, b) => time(a.date) - time(b.date) || a.id - b.id,
  );

  // Walk forward so each update can name the status a component left.
  const current = new Map<number, string>();
  let worst = -1;
  const updates = oldestFirst.map((update) => {
    const affected = update.statusReportUpdateToPageComponents.map((row) => {
      worst = Math.max(worst, IMPACT_RANK[row.impact] ?? -1);
      const old = current.get(row.pageComponentId) ?? "operational";
      current.set(row.pageComponentId, row.impact);
      return {
        code: String(row.pageComponentId),
        name: names.get(row.pageComponentId) ?? `#${row.pageComponentId}`,
        old_status: old,
        new_status: row.impact,
      };
    });
    const at = isoOrNull(update.date);
    return {
      id: String(update.id),
      status: update.status,
      body: update.message,
      incident_id: id,
      created_at: at,
      updated_at: isoOrNull(update.updatedAt) ?? at,
      display_at: at,
      affected_components: affected.length > 0 ? affected : null,
      deliver_notifications: true,
      custom_tweet: null,
      tweet_id: null,
    };
  });

  const first = oldestFirst[0];
  const last = oldestFirst[oldestFirst.length - 1];
  const monitoring = oldestFirst.find((u) => u.status === "monitoring");
  const resolved =
    report.status === "resolved"
      ? [...oldestFirst].reverse().find((u) => u.status === "resolved")
      : undefined;
  return {
    id,
    name: report.title,
    status: report.status,
    created_at: isoOrNull(report.createdAt),
    updated_at: isoOrNull(last?.date ?? report.updatedAt ?? report.createdAt),
    monitoring_at: isoOrNull(monitoring?.date),
    resolved_at: isoOrNull(resolved?.date),
    impact: IMPACT_LEVELS[worst] ?? LEGACY_IMPACT,
    shortlink: `${args.baseUrl}/events/report/${id}`,
    started_at: isoOrNull(first?.date ?? report.createdAt),
    page_id: args.pageId,
    // Statuspage lists the newest update first.
    incident_updates: updates.reverse(),
    components: linkedComponents(
      report.statusReportsToPageComponents,
      args.pageId,
      args.live,
    ),
    reminder_intervals: null,
  };
}

type MaintenanceStatus = "scheduled" | "in_progress" | "completed";

function maintenanceStatus(
  window: { from: DateLike; to: DateLike },
  at: number,
): MaintenanceStatus {
  if (at < time(window.from)) return "scheduled";
  return at <= time(window.to) ? "in_progress" : "completed";
}

function maintenanceBlock(
  maintenance: Maintenance,
  args: { pageId: string; baseUrl: string; live: Live; now: number },
) {
  const id = String(maintenance.id);
  const status = maintenanceStatus(maintenance, args.now);
  const newestFirst = [...maintenance.maintenanceUpdates].sort(
    (a, b) => time(b.date) - time(a.date) || b.id - a.id,
  );
  const updateBlock = (update: {
    id: string;
    body: string;
    date: DateLike;
    updatedAt?: DateLike;
  }) => {
    const at = isoOrNull(update.date);
    return {
      id: update.id,
      // An update is stamped with the phase the window was in when it was
      // written; openstatus stores no per-update maintenance status.
      status: maintenanceStatus(maintenance, time(update.date)),
      body: update.body,
      incident_id: id,
      created_at: at,
      updated_at: isoOrNull(update.updatedAt) ?? at,
      display_at: at,
      affected_components: null,
      deliver_notifications: true,
      custom_tweet: null,
      tweet_id: null,
    };
  };
  // A window announced without follow-up updates still has its message.
  const updates =
    newestFirst.length > 0
      ? newestFirst.map((u) =>
          updateBlock({
            id: String(u.id),
            body: u.message,
            date: u.date,
            updatedAt: u.updatedAt,
          }),
        )
      : maintenance.message
        ? [
            updateBlock({
              id: `${id}-announcement`,
              body: maintenance.message,
              date: maintenance.createdAt ?? maintenance.from,
            }),
          ]
        : [];

  return {
    id,
    name: maintenance.title,
    status,
    created_at: isoOrNull(maintenance.createdAt),
    updated_at: isoOrNull(
      newestFirst[0]?.date ?? maintenance.updatedAt ?? maintenance.createdAt,
    ),
    monitoring_at: null,
    resolved_at: status === "completed" ? isoOrNull(maintenance.to) : null,
    impact: "maintenance",
    shortlink: `${args.baseUrl}/events/maintenance/${id}`,
    started_at: isoOrNull(maintenance.createdAt ?? maintenance.from),
    page_id: args.pageId,
    incident_updates: updates,
    components: linkedComponents(
      maintenance.maintenancesToPageComponents,
      args.pageId,
      args.live,
    ),
    scheduled_for: isoOrNull(maintenance.from),
    scheduled_until: isoOrNull(maintenance.to),
  };
}

function incidents(page: Page, baseUrl: string, unresolvedOnly: boolean) {
  const live = liveComponents(page);
  const pageId = String(page.id);
  return page.statusReports
    .filter((report) => !unresolvedOnly || report.status !== "resolved")
    .map((report) => incidentBlock(report, { pageId, baseUrl, live }))
    .sort((a, b) => time(b.started_at) - time(a.started_at))
    .slice(0, LIST_LIMIT);
}

function maintenances(
  page: Page,
  baseUrl: string,
  now: number,
  only?: MaintenanceStatus[],
) {
  const live = liveComponents(page);
  const pageId = String(page.id);
  return page.maintenances
    .map((m) => maintenanceBlock(m, { pageId, baseUrl, live, now }))
    .filter((m) => !only || only.includes(m.status))
    .sort((a, b) => time(b.scheduled_for) - time(a.scheduled_for))
    .slice(0, LIST_LIMIT);
}

/** The Statuspage v2 response for `endpoint`. */
export function toStatuspageV2(
  endpoint: V2Endpoint,
  page: Page,
  baseUrl: string,
  now = Date.now(),
) {
  const block = pageBlock(page, baseUrl);
  switch (endpoint) {
    case "status":
      return { page: block, status: pageIndicator(page.status) };
    case "components":
      return { page: block, components: componentList(page) };
    case "incidents":
      return { page: block, incidents: incidents(page, baseUrl, false) };
    case "incidents-unresolved":
      return { page: block, incidents: incidents(page, baseUrl, true) };
    case "maintenances":
      return {
        page: block,
        scheduled_maintenances: maintenances(page, baseUrl, now),
      };
    case "maintenances-upcoming":
      return {
        page: block,
        scheduled_maintenances: maintenances(page, baseUrl, now, ["scheduled"]),
      };
    case "maintenances-active":
      return {
        page: block,
        scheduled_maintenances: maintenances(page, baseUrl, now, [
          "in_progress",
        ]),
      };
    case "summary":
      return {
        page: block,
        components: componentList(page),
        incidents: incidents(page, baseUrl, true),
        scheduled_maintenances: maintenances(page, baseUrl, now, [
          "scheduled",
          "in_progress",
        ]),
        status: pageIndicator(page.status),
      };
  }
}
