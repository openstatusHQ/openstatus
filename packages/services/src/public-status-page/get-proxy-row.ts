import { page, selectPageSchema } from "@openstatus/db/src/schema";

import { dbOnlyContext, type DB, getReadDb } from "../context";
import { bySlugOrDomain } from "./internal";
import { PublicPageInput } from "./schemas";

// Reuses selectPageSchema's transforms so password/access/locale fields come
// back in the exact normalized shape proxy.ts expects.
const proxyPageSchema = selectPageSchema.pick({
  slug: true,
  customDomain: true,
  accessType: true,
  password: true,
  authEmailDomains: true,
  allowedIpRanges: true,
  defaultLocale: true,
  locales: true,
});

export type PublicStatusPageProxyRow = ReturnType<typeof proxyPageSchema.parse>;

/**
 * Narrow page projection for status-page routing & access gates in proxy.ts:
 * skips title/description/customTheme/configuration and heavy page relations.
 */
export async function getPublicStatusPageProxyRow(args: {
  input: PublicPageInput;
  db?: DB;
}): Promise<PublicStatusPageProxyRow | null> {
  const input = PublicPageInput.parse(args.input);
  const db = getReadDb(dbOnlyContext(args.db));
  const row = await db
    .select({
      slug: page.slug,
      customDomain: page.customDomain,
      accessType: page.accessType,
      password: page.password,
      authEmailDomains: page.authEmailDomains,
      allowedIpRanges: page.allowedIpRanges,
      defaultLocale: page.defaultLocale,
      locales: page.locales,
    })
    .from(page)
    .where(bySlugOrDomain(input.slug))
    .get();
  if (!row) return null;
  const parsed = proxyPageSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}
