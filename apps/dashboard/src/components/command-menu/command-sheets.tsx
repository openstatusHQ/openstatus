"use client";

import { useQuery } from "@tanstack/react-query";
import type * as React from "react";

import type {
  CommandSheet,
  CommandSheetName,
} from "@/components/command-menu/types";
import { CreateAlertSourceSheet } from "@/components/forms/alert-source/sheet";
import { CreateApiKeyDialog } from "@/components/forms/api-key/dialog";
import { FormSheetMaintenanceWindowCreate } from "@/components/forms/maintenance-window/sheet-create";
import { FormSheetMaintenanceCreate } from "@/components/forms/maintenance/sheet-create";
import { FormSheetPlaybookCreate } from "@/components/forms/playbook/sheet-create";
import { FormSheetPrivateLocationCreate } from "@/components/forms/private-location/sheet-create";
import { FormSheetStatusReportUpdateCreate } from "@/components/forms/status-report-update/sheet-create";
import { FormSheetStatusReportCreate } from "@/components/forms/status-report/sheet-create";
import { FormSheetSubscriberCreate } from "@/components/forms/subscriber/sheet-create";
import { FormDialogSupportContact } from "@/components/forms/support-contact/dialog";
import { CreateWebhookEndpointSheet } from "@/components/forms/webhook-endpoint/sheet";
import { DeclareIncidentButton } from "@/components/incidents/declare-incident-button";
import { useTRPC } from "@/lib/trpc/client";

type SheetOf<K extends CommandSheetName> = Extract<CommandSheet, { sheet: K }>;

type OnOpenChange = (open: boolean) => void;

type Entry<K extends CommandSheetName> =
  /** Mounted while open: it fetches as it renders. */
  | {
      mount: "open";
      render: (
        sheet: SheetOf<K>,
        onOpenChange: OnOpenChange,
      ) => React.ReactNode;
    }
  /** Always mounted; `sheet` is null while closed. */
  | {
      mount: "always";
      render: (
        sheet: SheetOf<K> | null,
        onOpenChange: OnOpenChange,
      ) => React.ReactNode;
    };

// One entry per sheet in `CommandSheetContext`: a missing one fails typecheck.
const commandSheets: { [K in CommandSheetName]: Entry<K> } = {
  "status-report": {
    mount: "always",
    render: (sheet, onOpenChange) => (
      <FormSheetStatusReportCreate
        open={sheet !== null}
        onOpenChange={onOpenChange}
        defaultPageId={sheet?.pageId}
      />
    ),
  },
  maintenance: {
    mount: "always",
    render: (sheet, onOpenChange) => (
      <FormSheetMaintenanceCreate
        open={sheet !== null}
        onOpenChange={onOpenChange}
        defaultPageId={sheet?.pageId}
      />
    ),
  },
  support: {
    mount: "always",
    render: (sheet, onOpenChange) => (
      <FormDialogSupportContact
        open={sheet !== null}
        onOpenChange={onOpenChange}
      />
    ),
  },
  // "always": it shows the new key in a second dialog, once its form has closed
  "api-key": {
    mount: "always",
    render: (sheet, onOpenChange) => (
      <CreateApiKeyDialog open={sheet !== null} onOpenChange={onOpenChange} />
    ),
  },
  // "always": as above, for the signing secret
  webhook: {
    mount: "always",
    render: (sheet, onOpenChange) => (
      <CreateWebhookEndpointSheet
        open={sheet !== null}
        onOpenChange={onOpenChange}
      />
    ),
  },
  "maintenance-window": {
    mount: "open",
    render: (sheet, onOpenChange) => (
      <FormSheetMaintenanceWindowCreate
        open
        onOpenChange={onOpenChange}
        defaultMonitorId={sheet.monitorId}
      />
    ),
  },
  subscriber: {
    mount: "open",
    render: (sheet, onOpenChange) => (
      <FormSheetSubscriberCreate
        open
        onOpenChange={onOpenChange}
        pageId={sheet.pageId}
      />
    ),
  },
  "private-location": {
    mount: "open",
    render: (_, onOpenChange) => (
      <FormSheetPrivateLocationCreate open onOpenChange={onOpenChange} />
    ),
  },
  playbook: {
    mount: "open",
    render: (_, onOpenChange) => (
      <FormSheetPlaybookCreate open onOpenChange={onOpenChange} />
    ),
  },
  "declare-incident": {
    mount: "open",
    render: (_, onOpenChange) => (
      <DeclareIncidentButton open onOpenChange={onOpenChange} />
    ),
  },
  "alert-source": {
    mount: "open",
    render: (_, onOpenChange) => (
      <CreateAlertSourceSheet open onOpenChange={onOpenChange} />
    ),
  },
  "status-report-update": {
    mount: "open",
    render: (sheet, onOpenChange) => (
      <StatusReportUpdateSheet
        reportId={sheet.reportId}
        onOpenChange={onOpenChange}
      />
    ),
  },
};

function StatusReportUpdateSheet({
  reportId,
  onOpenChange,
}: {
  reportId: number;
  onOpenChange: OnOpenChange;
}) {
  const trpc = useTRPC();
  // the palette's own query: already cached when this opens
  const { data: reports } = useQuery(trpc.statusReport.list.queryOptions({}));
  const report = reports?.find((r) => r.id === reportId);
  if (!report) return null;
  return (
    <FormSheetStatusReportUpdateCreate
      report={report}
      open
      onOpenChange={onOpenChange}
    />
  );
}

function isSheet<K extends CommandSheetName>(
  sheet: CommandSheet | null,
  name: K,
): sheet is SheetOf<K> {
  return sheet?.sheet === name;
}

function CommandSheetSlot<K extends CommandSheetName>({
  name,
  active,
  onOpenChange,
}: {
  name: K;
  active: CommandSheet | null;
  onOpenChange: OnOpenChange;
}) {
  const entry: Entry<K> = commandSheets[name];
  const sheet = isSheet(active, name) ? active : null;
  if (entry.mount === "always") return entry.render(sheet, onOpenChange);
  return sheet ? entry.render(sheet, onOpenChange) : null;
}

const sheetNames = Object.keys(commandSheets) as CommandSheetName[];

/** The sheets and dialogs a palette command opens. */
export function CommandSheets({
  active,
  onClose,
}: {
  active: CommandSheet | null;
  onClose: () => void;
}) {
  return sheetNames.map((name) => (
    <CommandSheetSlot
      key={name}
      name={name}
      active={active}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    />
  ));
}
