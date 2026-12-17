import type { Metadata } from "next";

import { statusPageAlternates } from "@/lib/alternates";
import { getCachedPageIndexing } from "@/lib/proxy/cached-page-row";

export async function statusPageAlternatesMetadata({
  domain,
  markdownPath,
}: {
  domain: string;
  markdownPath?: string;
}): Promise<Metadata> {
  const page = await getCachedPageIndexing(domain);
  if (!page) return {};
  return {
    alternates: statusPageAlternates({
      slug: page.slug,
      customDomain: page.customDomain,
      markdownPath,
    }),
  };
}
