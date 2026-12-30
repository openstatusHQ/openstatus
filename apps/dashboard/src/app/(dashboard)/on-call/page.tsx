import { redirect } from "next/navigation";

import { getQueryClient, trpc } from "@/lib/trpc/server";

import { OnCallComingSoon } from "./coming-soon";

export default async function Page() {
  const workspace = await getQueryClient().fetchQuery(
    trpc.workspace.get.queryOptions(),
  );
  if (workspace.features.includes("alerts")) redirect("/on-call/sources");

  return <OnCallComingSoon />;
}
