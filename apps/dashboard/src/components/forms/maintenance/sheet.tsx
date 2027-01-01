"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";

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
  SaveAsDraftButton,
  type SubmitIntent,
} from "@/components/drafts/submit-intent";
import {
  FormMaintenance,
  type FormValues,
} from "@/components/forms/maintenance/form";
import { useControllableOpen } from "@/hooks/use-controllable-open";
import { formatDateTimeWithYear } from "@/lib/formatter";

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
  /** `intent.draft`: store the maintenance for review instead of publishing it. */
  onSubmit: (values: FormValues, intent: SubmitIntent) => Promise<void>;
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
          <FormSheetTitle>Maintenance</FormSheetTitle>
          <FormSheetDescription>
            Configure and update the maintenance.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormMaintenance
            items={items}
            onSubmit={async (values, intent) => {
              await onSubmit(values, intent);
              setOpen(false);
            }}
            defaultValues={defaultValues}
            id="maintenance-form"
          />
        </FormSheetBody>
        <FormSheetFooter>
          {defaultValues ? (
            <FormSheetFooterInfo>
              Last updated {/* TODO: use updatedAt */}
              <Text as="time">
                {formatDateTimeWithYear(defaultValues.startDate)}
              </Text>
            </FormSheetFooterInfo>
          ) : (
            <SaveAsDraftButton form="maintenance-form" />
          )}
          <Button type="submit" form="maintenance-form">
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
