"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { CreateButton } from "@/components/common/button/create";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { useTRPC } from "@/lib/trpc/client";

/** Primary action of the list; opens the paywall once the plan's pages are used up. */
export function CreateStatusPageButton() {
  const [openDialog, setOpenDialog] = useState(false);
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: statusPages } = useQuery(trpc.page.list.queryOptions());

  if (!workspace || !statusPages) return null;

  const limitReached = statusPages.length >= workspace.limits["status-pages"];

  return (
    <>
      {limitReached ? (
        <CreateButton limit="status-pages" onClick={() => setOpenDialog(true)}>
          Create status page
        </CreateButton>
      ) : (
        <CreateButton href="/status-pages/create">
          Create status page
        </CreateButton>
      )}
      <UpgradeDialog
        open={openDialog}
        onOpenChange={setOpenDialog}
        limit="status-pages"
      />
    </>
  );
}
