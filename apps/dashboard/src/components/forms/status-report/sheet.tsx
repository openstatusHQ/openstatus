"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { useState } from "react";

import type { OptionListItem } from "@/components/content/form/option-list";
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
import { FormSheetNotice } from "@/components/content/form/sheet-parts";
import {
  FormStatusReport,
  type FormValues,
} from "@/components/forms/status-report/form";

export function FormSheetStatusReport({
  children,
  defaultValues,
  onSubmit,
  items,
  warning,
  open: controlledOpen,
  onOpenChange,
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
  items: OptionListItem[];
  warning?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      {children ? (
        <FormSheetTrigger asChild>{children}</FormSheetTrigger>
      ) : null}
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Status Report</FormSheetTitle>
          <FormSheetDescription>
            Configure and update the status of your report.
          </FormSheetDescription>
        </FormSheetHeader>
        {warning ? (
          <>
            <FormSheetNotice>{warning}</FormSheetNotice>
            <Separator />
          </>
        ) : null}
        <FormSheetBody scroll="always">
          <FormStatusReport
            id="status-report-form"
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
            defaultValues={defaultValues}
            items={items}
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="status-report-form">
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
