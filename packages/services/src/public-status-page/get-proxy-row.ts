import { page, selectPageSchema } from "@openstatus/db/src/schema";

import { dbOnlyContext, type DB, getReadDb } from "../context";
import { bySlugOrDomain } from "./internal";
import { PublicPageInput } from "./schemas";

// Reuses selectPageSchema's transforms so the domain, IP and locale lists come back as arrays.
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

/** Routing and access-gate fields, page password included: never send to a client. */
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
