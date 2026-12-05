"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { useState } from "react";

import {
  FormSheetBody,
  FormSheetContent,
  FormSheetDescription,
  FormSheetFooter,
  FormSheetHeader,
  FormSheetTitle,
  FormSheetTrigger,
  FormSheetWithDirtyProtection,
} from "@/components/content/form/sheet";

import {
  type DeclareIncidentValues,
  FormDeclareIncident,
  type FormValues,
} from "./form";

export function FormSheetDeclareIncident({
  children,
  open: controlledOpen,
  onOpenChange,
  defaultValues,
  onSubmit,
  footer,
  slack,
}: {
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultValues?: Partial<FormValues>;
  onSubmit: (values: DeclareIncidentValues) => Promise<void>;
  footer?: React.ReactNode;
  slack: "ready" | "reconnect" | "disconnected";
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      {children ? (
        <FormSheetTrigger asChild>{children}</FormSheetTrigger>
      ) : null}
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Declare incident</FormSheetTitle>
          <FormSheetDescription>
            An internal record for the team: severity, commander and a timeline.
            Nothing is published until you create a status report.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody scroll="always">
          <FormDeclareIncident
            id="declare-incident-form"
            defaultValues={defaultValues}
            slack={slack}
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
          />
        </FormSheetBody>
        {footer}
        <FormSheetFooter>
          <Button type="submit" form="declare-incident-form">
            Declare
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
