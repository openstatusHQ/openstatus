"use client";

import type { RouterOutputs } from "@openstatus/api";
import { useState } from "react";

import { TableCellButton } from "@/components/common/table-cell/button";
import {
  DialogConfirmIncident,
  type IncidentConfirmType,
} from "@/components/data-table/incidents/dialog-confirm";

type Incident = RouterOutputs["monitorIncident"]["list"][number];

export function IncidentActionCell({ incident }: { incident: Incident }) {
  // capture the action at click time so a background refetch can't flip it mid-dialog
  const [type, setType] = useState<IncidentConfirmType | null>(null);

  if (incident.resolvedAt) return null;
  const nextAction = incident.acknowledgedAt ? "resolve" : "acknowledge";

  return (
    <>
      <TableCellButton
        onClick={(e) => {
          e.stopPropagation();
          setType(nextAction);
        }}
      >
        {nextAction === "acknowledge" ? "Acknowledge" : "Resolve"}
      </TableCellButton>
      <DialogConfirmIncident
        incident={incident}
        type={type}
        open={type !== null}
        onOpenChange={(open) => {
          if (!open) setType(null);
        }}
      />
    </>
  );
}
