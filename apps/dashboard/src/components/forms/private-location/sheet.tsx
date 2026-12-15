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
  FormPrivateLocation,
  type FormValues,
} from "@/components/forms/private-location/form";
import type { MonitorOption } from "@/data/monitors.client";

export function FormSheetPrivateLocation({
  children,
  defaultValues,
  onSubmit,
  monitors,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  defaultValues?: FormValues;
  monitors: MonitorOption[];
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
          <FormSheetTitle>Private Location</FormSheetTitle>
          <FormSheetDescription>
            Configure and update the private location.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormPrivateLocation
            monitors={monitors}
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
            defaultValues={defaultValues}
            id="private-location-form"
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="private-location-form">
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
