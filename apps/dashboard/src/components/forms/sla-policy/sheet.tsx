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

import { FormSlaPolicy, type FormValues } from "./form";

export function FormSheetSlaPolicy({
  children,
  defaultValues,
  typeLocked,
  onSubmit,
  open: controlledOpen,
  onOpenChange,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  defaultValues?: Partial<FormValues>;
  typeLocked?: boolean;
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
      <FormSheetContent>
        <FormSheetHeader>
          <FormSheetTitle>SLA policy</FormSheetTitle>
          <FormSheetDescription>
            An availability target and how it is measured. Attach it to status
            pages or monitors.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormSlaPolicy
            // remount per open so defaults follow the row being edited
            key={open ? "open" : "closed"}
            defaultValues={defaultValues}
            typeLocked={typeLocked}
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
            id="sla-policy-form"
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="sla-policy-form">
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}

/** Form values → the create input; update takes the same fields plus the id. */
export function toSlaPolicyInput(values: FormValues) {
  const base = {
    name: values.name,
    target: Math.round(values.target * 1000),
    isDefault: values.isDefault,
  };
  return values.type === "page"
    ? {
        ...base,
        type: "page" as const,
        configuration: {
          impactWeights: {
            degraded: values.degraded,
            partialOutage: values.partialOutage,
            majorOutage: values.majorOutage,
          },
        },
      }
    : { ...base, type: "monitor" as const };
}
