"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { Separator } from "@openstatus/ui/components/ui/separator";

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
  SaveAsDraftButton,
  type SubmitIntent,
} from "@/components/drafts/submit-intent";
import {
  FormStatusReport,
  type FormValues,
} from "@/components/forms/status-report/form";
import { useControllableOpen } from "@/hooks/use-controllable-open";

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
  /** `intent.draft`: store the report for review instead of publishing it. */
  onSubmit: (values: FormValues, intent: SubmitIntent) => Promise<void>;
  items: OptionListItem[];
  warning?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useControllableOpen({
    open: controlledOpen,
    onOpenChange,
  });

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      {children ? (
        <FormSheetTrigger asChild>{children}</FormSheetTrigger>
      ) : null}
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Status report</FormSheetTitle>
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
            onSubmit={async (values, intent) => {
              await onSubmit(values, intent);
              setOpen(false);
            }}
            defaultValues={defaultValues}
            items={items}
          />
        </FormSheetBody>
        <FormSheetFooter>
          {defaultValues ? null : (
            <SaveAsDraftButton form="status-report-form" />
          )}
          <Button type="submit" form="status-report-form">
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
