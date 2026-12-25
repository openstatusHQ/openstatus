import { and, gte, inArray, isNull, or } from "@openstatus/db";
import {
  maintenance,
  monitorIncidentTable,
  notExcused,
  pageComponent,
} from "@openstatus/db/src/schema";

import { dbOnlyContext, type DB, getReadDb } from "../context";
import { requirePageAccess, type PageVisitor } from "../page-access";
import {
  bySlugOrDomain,
  componentMonitorIds,
  countActivePrivateLocations,
} from "./internal";
import { PublicPageUptimeInput } from "./schemas";

const UPTIME_HISTORY_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;

/** The DB side of the uptime bars; the caller adds the Tinybird series. */
export async function getPublicStatusPageUptime(args: {
  input: PublicPageUptimeInput;
  visitor: PageVisitor;
  db?: DB;
}) {
  const input = PublicPageUptimeInput.parse(args.input);
  const db = getReadDb(dbOnlyContext(args.db));
  const cutoff = new Date(Date.now() - UPTIME_HISTORY_WINDOW_MS);

  const page = await db.query.page.findFirst({
    where: bySlugOrDomain(input.slug),
    with: {
      maintenances: {
        where: gte(maintenance.to, cutoff),
        with: {
          maintenancesToPageComponents: { with: { pageComponent: true } },
        },
      },
      statusReports: {
        with: {
          statusReportsToPageComponents: { with: { pageComponent: true } },
          statusReportUpdates: {
            with: { statusReportUpdateToPageComponents: true },
          },
        },
      },
      pageComponents: {
        where: inArray(pageComponent.id, input.pageComponentIds),
        with: {
          monitor: {
            with: {
              monitorIncidents: {
                where: and(
                  notExcused(monitorIncidentTable),
                  or(
                    isNull(monitorIncidentTable.resolvedAt),
                    gte(monitorIncidentTable.resolvedAt, cutoff),
                  ),
                ),
              },
            },
          },
        },
      },
    },
  });
  if (!page) return null;
  await requirePageAccess(page, args.visitor);

  const privateLocationCounts = await countActivePrivateLocations(
    db,
    componentMonitorIds(page.pageComponents),
  );
  return { page, privateLocationCounts };
}
