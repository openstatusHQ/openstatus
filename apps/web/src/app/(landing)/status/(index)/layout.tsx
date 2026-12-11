import {
  prefetchGrid,
  prefetchPopularStatus,
} from "@/app/(landing)/status/prefetch";
import { HydrateClient } from "@/lib/trpc/server";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  // A layout cannot read search params, so Popular is prefetched on every
  // variant of the index, not only the bare one that renders it.
  await Promise.all([prefetchGrid(), prefetchPopularStatus()]);
  return <HydrateClient>{children}</HydrateClient>;
}
