"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { ButtonGroup } from "@openstatus/ui/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { useState } from "react";

import { SplitButtonTrigger } from "@/components/common/button/split-button";
import { SectionHeaderActions } from "@/components/content/layout/section";
import { FormSheetMaintenanceCreate } from "@/components/forms/maintenance/sheet-create";
import { FormSheetStatusReportCreate } from "@/components/forms/status-report/sheet-create";
import { DeclareIncidentButton } from "@/components/incidents/declare-incident-button";

export function CreateEventButtonGroup() {
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [incidentOpen, setIncidentOpen] = useState(false);

  return (
    <SectionHeaderActions>
      <ButtonGroup>
        <FormSheetStatusReportCreate>
          <Button data-section="action" variant="outline" size="sm">
            Create status report
          </Button>
        </FormSheetStatusReportCreate>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SplitButtonTrigger aria-label="More create options" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setMaintenanceOpen(true)}>
              Create Maintenance
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setIncidentOpen(true)}>
              Declare Incident
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
      <FormSheetMaintenanceCreate
        open={maintenanceOpen}
        onOpenChange={setMaintenanceOpen}
      />
      {/* Mounted on demand: the sheet fetches integrations as soon as it renders. */}
      {incidentOpen ? (
        <DeclareIncidentButton open onOpenChange={setIncidentOpen} />
      ) : null}
    </SectionHeaderActions>
  );
}
