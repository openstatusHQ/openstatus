"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { useState } from "react";

import { FormCardContent } from "@/components/content/form/card";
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
  FormMonitorTag,
  type FormValues,
} from "@/components/forms/monitor-tag/form-monitor-tag";

export function FormSheetMonitorTag({
  children,
  defaultValues,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      <FormSheetTrigger {...props} asChild>
        {children}
      </FormSheetTrigger>
      <FormSheetContent>
        <FormSheetHeader>
          <FormSheetTitle>Monitor Tag</FormSheetTitle>
          <FormSheetDescription>
            Configure and update the monitor tag.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody grow>
          <FormCardContent>
            <FormMonitorTag
              onSubmit={async (values) => {
                await onSubmit(values);
                setOpen(false);
              }}
              defaultValues={defaultValues}
              id="tags-form"
            />
          </FormCardContent>
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="tags-form">
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
