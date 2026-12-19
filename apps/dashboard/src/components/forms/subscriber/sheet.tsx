"use client";

import { Button } from "@openstatus/ui/components/ui/button";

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
import {
  FormSubscriber,
  type SubmitPayload,
  type SubscriberFormValues,
} from "@/components/forms/subscriber/form";
import { useControllableOpen } from "@/hooks/use-controllable-open";

type FormSheetSubscriberProps = {
  children?: React.ReactNode;
  defaultValues?: Partial<SubscriberFormValues>;
  items: OptionListItem[];
  onSubmit: (values: SubmitPayload) => Promise<void>;
  editMode?: boolean;
  title?: string;
  description?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerProps?: Omit<
    React.ComponentProps<typeof FormSheetTrigger>,
    "onSubmit" | "asChild"
  >;
};

export function FormSheetSubscriber({
  children,
  defaultValues,
  onSubmit,
  items,
  editMode = false,
  title = "Create subscriber",
  description = "Create an email or webhook subscriber. Partner starts receiving notifications immediately - no verification required.",
  open: controlledOpen,
  onOpenChange,
  triggerProps,
}: FormSheetSubscriberProps) {
  const [open, setOpen] = useControllableOpen({
    open: controlledOpen,
    onOpenChange,
  });

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      {children ? (
        <FormSheetTrigger {...(triggerProps ?? {})} asChild>
          {children}
        </FormSheetTrigger>
      ) : null}
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>{title}</FormSheetTitle>
          <FormSheetDescription>{description}</FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          <FormSubscriber
            items={items}
            editMode={editMode}
            onSubmit={async (values) => {
              await onSubmit(values);
              setOpen(false);
            }}
            defaultValues={defaultValues}
            id="subscriber-form"
          />
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form="subscriber-form">
            {editMode ? "Submit" : "Create subscriber"}
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
