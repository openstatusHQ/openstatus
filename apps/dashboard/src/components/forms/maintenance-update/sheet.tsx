"use client";

import { Button } from "@openstatus/ui/components/ui/button";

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
  FormMaintenanceUpdate,
  type FormValues,
} from "@/components/forms/maintenance-update/form";
import { useControllableOpen } from "@/hooks/use-controllable-open";

export function FormSheetMaintenanceUpdate({
  children,
  defaultValues,
  onSubmit,
  open: controlledOpen,
  onOpenChange,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  defaultValues?: Partial<FormValues>;
  onSubmit: (values: FormValues) => Promise<void>;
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
        <FormSheetTrigger {...props} asChild>
          {children}
        </FormSheetTrigger>
      ) : null}
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Maintenance update</FormSheetTitle>
          <FormSheetDescription>
            Edit the message or date of this update.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormMaintenanceUpdate
            id="maintenance-update-form"
            defaultValues={defaultValues}
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="maintenance-update-form">
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
