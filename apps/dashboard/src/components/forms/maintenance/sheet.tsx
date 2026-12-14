"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useState } from "react";

import type { OptionListItem } from "@/components/content/form/option-list";
import {
  FormSheetBody,
  FormSheetContent,
  FormSheetDescription,
  FormSheetFooter,
  FormSheetFooterInfo,
  FormSheetHeader,
  FormSheetTitle,
  FormSheetTrigger,
  FormSheetWithDirtyProtection,
} from "@/components/content/form/sheet";
import {
  FormMaintenance,
  type FormValues,
} from "@/components/forms/maintenance/form";

export function FormSheetMaintenance({
  children,
  defaultValues,
  onSubmit,
  items,
  open: controlledOpen,
  onOpenChange,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  defaultValues?: FormValues;
  items: OptionListItem[];
  onSubmit: (values: FormValues) => Promise<void>;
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
        <FormSheetTrigger {...props} asChild>
          {children}
        </FormSheetTrigger>
      ) : null}
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Maintenance</FormSheetTitle>
          <FormSheetDescription>
            Configure and update the maintenance.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormMaintenance
            items={items}
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
            defaultValues={defaultValues}
            id="maintenance-form"
          />
        </FormSheetBody>
        <FormSheetFooter>
          {defaultValues ? (
            <FormSheetFooterInfo>
              Last Updated {/* TODO: use updatedAt */}
              <Text as="time">{defaultValues.startDate.toLocaleString()}</Text>
            </FormSheetFooterInfo>
          ) : null}
          <Button type="submit" form="maintenance-form">
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
