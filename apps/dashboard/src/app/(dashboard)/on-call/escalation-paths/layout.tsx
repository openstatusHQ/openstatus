import { notFound } from "next/navigation";

import { getQueryClient, trpc } from "@/lib/trpc/server";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  // every escalation path procedure answers FORBIDDEN while the feature is off
  const workspace = await getQueryClient().fetchQuery(
    trpc.workspace.get.queryOptions(),
  );
  if (!workspace.features.includes("alerts")) return notFound();

  return children;
}
