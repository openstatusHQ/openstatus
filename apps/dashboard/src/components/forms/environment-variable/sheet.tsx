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
  FormEnvironmentVariable,
  type FormValues,
} from "@/components/forms/environment-variable/form";

export function FormSheetEnvironmentVariable({
  children,
  defaultValues,
  takenKeys,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  defaultValues?: FormValues;
  takenKeys: string[];
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const editing = Boolean(defaultValues);

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      <FormSheetTrigger {...props} asChild>
        {children}
      </FormSheetTrigger>
      <FormSheetContent>
        <FormSheetHeader>
          <FormSheetTitle>Environment variable</FormSheetTitle>
          <FormSheetDescription>
            {editing
              ? "Monitors that reference this key use the new value from their next run."
              : "Reference it as {{KEY}} in a monitor's URL, headers or body."}
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormEnvironmentVariable
            defaultValues={defaultValues}
            takenKeys={takenKeys}
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
            id="environment-variable-form"
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="environment-variable-form">
            {editing ? "Save" : "Create"}
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
