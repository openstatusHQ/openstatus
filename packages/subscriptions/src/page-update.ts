import {
  type PageComponentImpact,
  currentImpactsFromUpdates,
} from "@openstatus/db/src/schema/page_components/constants";

import type { PageUpdate } from "./types";

// The inline dispatcher and the outbox loader each run their own query, so
// both load the `with` shapes below.

/** Relations to load with a `statusReportUpdate` row. */
export const statusReportUpdateWith = {
  statusReport: {
    with: {
      // Membership: the full set of components on the report (id + name).
      statusReportsToPageComponents: {
        with: { pageComponent: true },
      },
      // All updates' impact rows — current state is reconstructed from the
      // delta history, not from any single update's rows.
      statusReportUpdates: {
        with: { statusReportUpdateToPageComponents: true },
      },
    },
  },
} as const;

/** Relations to load with a `maintenanceUpdate` row. */
export const maintenanceUpdateWith = {
  maintenance: {
    with: {
      maintenancesToPageComponents: {
        with: { pageComponent: true },
      },
    },
  },
} as const;

type ComponentRef = { pageComponent: { id: number; name: string } };

export type StatusReportUpdateWithRelations = {
  id: number;
  status: string;
  message: string;
  date: Date;
  statusReport: {
    id: number;
    pageId: number | null;
    title: string;
    statusReportsToPageComponents: ComponentRef[];
    statusReportUpdates: {
      id: number;
      date: Date;
      statusReportUpdateToPageComponents: {
        pageComponentId: number;
        impact: PageComponentImpact;
      }[];
    }[];
  } | null;
};

export type MaintenanceUpdateWithRelations = {
  id: number;
  message: string;
  date: Date;
  maintenance: {
    id: number;
    pageId: number | null;
    title: string;
    from: Date;
    to: Date;
    maintenancesToPageComponents: ComponentRef[];
  } | null;
};

/** Null when the report is gone or has no page. */
export function buildStatusReportPageUpdate(
  update: StatusReportUpdateWithRelations,
): PageUpdate | null {
  const report = update.statusReport;
  if (!report?.pageId) return null;

  const pageComponents = report.statusReportsToPageComponents.map(
    (i) => i.pageComponent,
  );

  // impacts as of this update: a late dispatch must not show later updates
  const currentImpacts = currentImpactsFromUpdates(
    report.statusReportUpdates
      // same (date, id) order as currentImpactsFromUpdates
      .filter(
        (u) =>
          u.date.getTime() < update.date.getTime() ||
          (u.date.getTime() === update.date.getTime() && u.id <= update.id),
      )
      .map((u) => ({
        id: u.id,
        date: u.date,
        componentImpacts: u.statusReportUpdateToPageComponents,
      })),
  );
  // legacy report (no impact rows): channels fall back to bare names
  const componentsWithImpact =
    currentImpacts.size > 0
      ? pageComponents.map((c) => ({
          id: c.id,
          name: c.name,
          impact: currentImpacts.get(c.id) ?? ("operational" as const),
        }))
      : undefined;

  return {
    id: report.id,
    pageId: report.pageId,
    title: report.title,
    status: update.status as PageUpdate["status"],
    message: update.message,
    pageComponentIds: pageComponents.map((c) => c.id),
    pageComponents: pageComponents.map((c) => c.name),
    date: update.date.toISOString(),
    updateId: update.id,
    pageComponentsWithId: pageComponents.map((c) => ({
      id: c.id,
      name: c.name,
    })),
    componentsWithImpact,
  };
}

/** Null when the maintenance is gone or has no page. */
export function buildMaintenancePageUpdate(
  update: MaintenanceUpdateWithRelations,
): PageUpdate | null {
  const maintenance = update.maintenance;
  if (!maintenance?.pageId) return null;

  const pageComponents = maintenance.maintenancesToPageComponents.map(
    (i) => i.pageComponent,
  );

  return {
    id: maintenance.id,
    pageId: maintenance.pageId,
    title: maintenance.title,
    status: "maintenance",
    message: update.message,
    pageComponentIds: pageComponents.map((c) => c.id),
    pageComponents: pageComponents.map((c) => c.name),
    date: update.date.toISOString(),
    updateId: update.id,
    startsAt: maintenance.from.toISOString(),
    endsAt: maintenance.to.toISOString(),
    pageComponentsWithId: pageComponents.map((c) => ({
      id: c.id,
      name: c.name,
    })),
  };
}
