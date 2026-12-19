"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { CreateButton } from "@/components/common/button/create";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { useTRPC } from "@/lib/trpc/client";

/** Primary action of the list; opens the paywall once the plan's monitors are used up. */
export function CreateMonitorButton() {
  const trpc = useTRPC();
  const [openDialog, setOpenDialog] = useState(false);
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: monitors } = useQuery(trpc.monitor.list.queryOptions());

  if (!workspace || !monitors) return null;

  const limitReached = monitors.length >= workspace.limits.monitors;

  return (
    <>
      {limitReached ? (
        <CreateButton limit="monitors" onClick={() => setOpenDialog(true)}>
          Create monitor
        </CreateButton>
      ) : (
        <CreateButton href="/monitors/create">Create monitor</CreateButton>
      )}
      <UpgradeDialog
        open={openDialog}
        onOpenChange={setOpenDialog}
        limit="monitors"
      />
    </>
  );
}
