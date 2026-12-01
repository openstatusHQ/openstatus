import { dbOnlyContext, type DB, getReadDb } from "../context";
import { monthRange } from "../frozen-uptime/compute";
import { canonicalTimeZone, monthOf } from "../frozen-uptime/months";
import { type PageVisitor, checkPageAccess } from "../page-access";
import { resolveSlaPolicy } from "../sla-policy/internal";
import { pageSlaForRange } from "../sla-policy/page-range";
import {
  componentMonitorIds,
  countActivePrivateLocations,
  findPageTree,
  type PublicPageTree,
  withoutGatedContent,
} from "./internal";
import { PublicPageInput } from "./schemas";

/** The page's commitment and where the month in progress stands against it. */
export type PublicPageSla = {
  /** thousandths of a percent */
  target: number;
  /** combined availability this month, floored to three decimals */
  percentage: number;
  met: boolean;
};

export type PublicStatusPage = {
  page: PublicPageTree;
  /** Active private locations per monitor on the page. */
  privateLocationCounts: Map<number, number>;
  /** null without a policy, and for a visitor the page is gated from */
  sla: PublicPageSla | null;
};

async function currentMonthSla(
  db: DB,
  tree: PublicPageTree,
  now: Date,
): Promise<PublicPageSla | null> {
  const policy = await resolveSlaPolicy({
    db,
    workspaceId: tree.workspaceId,
    type: "page",
    policyId: tree.slaPolicyId,
  });
  if (!policy) return null;
  const timeZone = canonicalTimeZone(tree.defaultTimezone) ?? "UTC";
  const month = pageSlaForRange(tree, policy, {
    ...monthRange(monthOf(now, timeZone), timeZone),
    now: now.getTime(),
  });
  return month
    ? { target: policy.target, percentage: month.percentage, met: month.met }
    : null;
}

export async function getPublicStatusPage(args: {
  input: PublicPageInput;
  visitor: PageVisitor;
  db?: DB;
  now?: Date;
}): Promise<PublicStatusPage | null> {
  const input = PublicPageInput.parse(args.input);
  const db = getReadDb(dbOnlyContext(args.db));

  const tree = await findPageTree(db, input.slug);
  if (!tree) return null;

  const allowed = (await checkPageAccess(tree, args.visitor)).ok;
  const page = allowed ? tree : withoutGatedContent(tree);
  const privateLocationCounts = await countActivePrivateLocations(
    db,
    componentMonitorIds(page.pageComponents),
  );
  const sla = allowed
    ? await currentMonthSla(db, tree, args.now ?? new Date())
    : null;
  return { page, privateLocationCounts, sla };
}
