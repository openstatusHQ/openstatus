import { and, eq, gte, isNull, lte, ne } from "@openstatus/db";
import { notExcused, page } from "@openstatus/db/src/schema";

import { type DB, dbOnlyContext, getReadDb } from "../context";

/**
 * What the public status badge computes from: the open incidents of the page's
 * active monitors, its unresolved reports and its ongoing maintenances.
 * `null` for a missing or non-public page.
 */
export async function getPublicPageStatusInputs(args: {
  slug: string;
  now?: Date;
  db?: DB;
}) {
  const db = getReadDb(dbOnlyContext(args.db));
  const now = args.now ?? new Date();
  const row = await db.query.page.findFirst({
    where: eq(page.slug, args.slug),
    with: {
      pageComponents: {
        with: {
          monitor: {
            with: {
              monitorIncidents: {
                where: (incident) =>
                  and(notExcused(incident), isNull(incident.resolvedAt)),
              },
            },
          },
        },
      },
      statusReports: { where: (report) => ne(report.status, "resolved") },
      maintenances: {
        where: (maintenance) =>
          and(lte(maintenance.from, now), gte(maintenance.to, now)),
      },
    },
  });
  if (!row || row.accessType !== "public") return null;

  const incidents = row.pageComponents
    .filter(
      (c) =>
        c.type === "monitor" &&
        c.monitor &&
        c.monitor.active &&
        !c.monitor.deletedAt,
    )
    .flatMap((c) => c.monitor?.monitorIncidents ?? []);
  return {
    incidents,
    statusReports: row.statusReports,
    // SQL compares whole seconds, so it keeps one that ended earlier this second.
    maintenances: row.maintenances.filter((m) => m.from <= now && m.to >= now),
  };
}
