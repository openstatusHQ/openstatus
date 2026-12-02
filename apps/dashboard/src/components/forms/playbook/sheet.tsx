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
  FormPlaybook,
  type FormValues,
} from "@/components/forms/playbook/form";

export function FormSheetPlaybook({
  children,
  takenSlugs,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  takenSlugs: string[];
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
          <FormSheetTitle>Playbook</FormSheetTitle>
          <FormSheetDescription>
            Create a playbook for something your team does its own way. You
            write its text on the next page.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormPlaybook
            takenSlugs={takenSlugs}
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
            id="playbook-form"
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="playbook-form">
            Create
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
