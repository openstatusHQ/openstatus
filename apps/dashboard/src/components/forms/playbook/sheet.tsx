"use client";

import { PLAYBOOK_MAX_CUSTOM } from "@openstatus/db/src/schema/playbooks/constants";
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
  limitReached,
  onSubmit,
  open: controlledOpen,
  onOpenChange,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  takenSlugs: string[];
  limitReached?: boolean;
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
          <FormSheetTitle>Playbook</FormSheetTitle>
          <FormSheetDescription>
            {limitReached
              ? `You have reached the limit of ${PLAYBOOK_MAX_CUSTOM} custom playbooks.`
              : "Create a playbook for something your team does its own way. You write its text on the next page."}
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
          <Button type="submit" form="playbook-form" disabled={limitReached}>
            Create
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
