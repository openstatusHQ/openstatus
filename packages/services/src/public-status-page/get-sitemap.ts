import { dbOnlyContext, type DB, getReadDb } from "../context";
import { bySlugOrDomain } from "./internal";
import { PublicPageInput } from "./schemas";

export type PublicStatusPageSitemap = {
  slug: string;
  customDomain: string | null;
  updatedAt: Date | null;
  monitorIds: number[];
  reportIds: number[];
  maintenanceIds: number[];
};

/**
 * Minimal ID projection for `/sitemap.xml`: only public, indexable pages
 * return entries, avoiding loading full component/report/incident trees.
 */
export async function getPublicStatusPageSitemap(args: {
  input: PublicPageInput;
  db?: DB;
}): Promise<PublicStatusPageSitemap | null> {
  const input = PublicPageInput.parse(args.input);
  const db = getReadDb(dbOnlyContext(args.db));

  const row = await db.query.page.findFirst({
    where: bySlugOrDomain(input.slug),
    columns: {
      slug: true,
      customDomain: true,
      allowIndex: true,
      accessType: true,
      updatedAt: true,
    },
    with: {
      pageComponents: {
        columns: { type: true, order: true, groupId: true, groupOrder: true },
        orderBy: (pc, { asc }) => asc(pc.order),
        with: {
          monitor: {
            columns: { id: true, active: true, deletedAt: true },
          },
        },
      },
      statusReports: {
        columns: { id: true },
      },
      maintenances: {
        columns: { id: true },
      },
    },
  });

  // Only public, indexable pages belong in a sitemap — gated content must not
  // be advertised to crawlers.
  if (!row || !row.allowIndex || row.accessType !== "public") return null;

  const activeMonitorComponents = row.pageComponents.filter(
    (c) =>
      c.type === "monitor" &&
      c.monitor !== null &&
      c.monitor.active === true &&
      c.monitor.deletedAt === null,
  );

  const monitorIds = [
    ...new Set(
      activeMonitorComponents.flatMap((c) => (c.monitor ? [c.monitor.id] : [])),
    ),
  ];

  return {
    slug: row.slug,
    customDomain: row.customDomain || null,
    updatedAt: row.updatedAt ?? null,
    monitorIds,
    reportIds: row.statusReports.map((r) => r.id),
    maintenanceIds: row.maintenances.map((m) => m.id),
  };
}
