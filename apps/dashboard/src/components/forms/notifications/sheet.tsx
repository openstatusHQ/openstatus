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
import type { MonitorOption } from "@/data/monitors.client";
import { config } from "@/data/notifications.client";

import type { FormValues } from "./form";

export function FormSheetNotifier({
  children,
  defaultValues,
  provider,
  onSubmit,
  monitors,
  defaultOpen,
  ...props
}: Omit<React.ComponentProps<typeof FormSheetTrigger>, "onSubmit"> & {
  defaultValues?: FormValues;
  provider: FormValues["provider"];
  onSubmit?: (values: FormValues) => Promise<void>;
  monitors: MonitorOption[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  const Form = provider ? config[provider].form : undefined;

  return (
    <FormSheetWithDirtyProtection open={open} onOpenChange={setOpen}>
      <FormSheetTrigger {...props} asChild>
        {children}
      </FormSheetTrigger>
      <FormSheetContent width="lg">
        <FormSheetHeader>
          <FormSheetTitle>Notifier</FormSheetTitle>
          <FormSheetDescription>
            Configure and update the notifier.
          </FormSheetDescription>
        </FormSheetHeader>
        <FormSheetBody>
          {Form && (
            <Form
              id={`notifier-form-${provider}`}
              onSubmit={async (values) => {
                await onSubmit?.(values);
                setOpen(false);
              }}
              // @ts-expect-error - defaultValues is not defined in the form component
              defaultValues={
                defaultValues
                  ? {
                      ...defaultValues,
                      data:
                        typeof defaultValues?.data === "string"
                          ? defaultValues?.data
                          : defaultValues?.data &&
                              typeof defaultValues.data === "object" &&
                              provider in defaultValues.data
                            ? defaultValues.data[provider]
                            : defaultValues?.data,
                    }
                  : undefined
              }
              monitors={monitors}
            />
          )}
        </FormSheetBody>
        <FormSheetFooter>
          <Button type="submit" form={`notifier-form-${provider}`}>
            Submit
          </Button>
        </FormSheetFooter>
      </FormSheetContent>
    </FormSheetWithDirtyProtection>
  );
}
