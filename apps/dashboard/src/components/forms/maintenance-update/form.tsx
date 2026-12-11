"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import React, { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { InlineCode } from "@/components/common/inline/code";
import { DateTimePicker } from "@/components/common/picker/date-time-picker";
import { ProcessMessage } from "@/components/content/detail/process-message";
import {
  FormCardContent,
  FormCardSeparator,
} from "@/components/content/form/card";
import { FormMarkdownPreview } from "@/components/content/form/fields";
import { FormRoot } from "@/components/content/form/layout";
import { FormCardItem } from "@/components/content/form/layout";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import { useTRPC } from "@/lib/trpc/client";

export type FormValues = {
  message: string;
  date: Date;
  notifySubscribers?: boolean;
};

export function FormMaintenanceUpdate({
  defaultValues,
  onSubmit,
  showNotifySubscribers = false,
  id,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: Partial<FormValues>;
  onSubmit: (values: FormValues) => Promise<void>;
  showNotifySubscribers?: boolean;
}) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const form = useForm<FormValues>({
    defaultValues: {
      message: defaultValues?.message ?? "",
      date: defaultValues?.date ?? new Date(),
      notifySubscribers:
        defaultValues?.notifySubscribers ??
        !!workspace?.limits["status-subscribers"],
    },
  });
  const message = form.watch("message");
  const [isPending, startTransition] = useTransition();
  const { setIsDirty } = useFormSheetDirty();

  React.useEffect(() => {
    setIsDirty(form.formState.isDirty);
  }, [form.formState.isDirty, setIsDirty]);

  function submitAction(values: FormValues) {
    if (isPending) return;
    startTransition(async () => {
      const promise = onSubmit(values);
      toast.promise(promise, {
        loading: "Saving...",
        success: "Saved",
        error: (error) =>
          isTRPCClientError(error) ? error.message : "Failed to save",
      });
      try {
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <Form {...form}>
      <FormRoot id={id} onSubmit={form.handleSubmit(submitAction)} {...props}>
        <FormCardContent>
          <FormField
            control={form.control}
            name="date"
            render={({ field }) => (
              <FormCardItem layout="column">
                <FormLabel>Date</FormLabel>
                <FormControl>
                  <DateTimePicker
                    value={field.value}
                    onChange={field.onChange}
                    min={new Date("1900-01-01")}
                    max={new Date()}
                    width="field-responsive"
                  />
                </FormControl>
                <FormDescription>
                  Shown in your timezone (
                  <InlineCode variant="muted">{timezone}</InlineCode>) and saved
                  as UTC.
                </FormDescription>
                <FormMessage />
              </FormCardItem>
            )}
          />
        </FormCardContent>
        <FormCardSeparator />
        <FormCardContent>
          <Tabs defaultValue="write">
            <TabsList>
              <TabsTrigger value="write">Writing</TabsTrigger>
              <TabsTrigger value="preview">Preview</TabsTrigger>
            </TabsList>
            <TabsContent value="write">
              <FormField
                control={form.control}
                name="message"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Message</FormLabel>
                    <FormControl>
                      <Textarea rows={6} required dir="auto" {...field} />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>Markdown support</FormDescription>
                  </FormItem>
                )}
              />
            </TabsContent>
            <TabsContent value="preview">
              <FormMarkdownPreview>
                <ProcessMessage value={message} />
              </FormMarkdownPreview>
            </TabsContent>
          </Tabs>
        </FormCardContent>
        {showNotifySubscribers && workspace?.limits["status-subscribers"] ? (
          <>
            <FormCardSeparator />
            <FormCardContent>
              <FormField
                control={form.control}
                name="notifySubscribers"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notify Subscribers</FormLabel>
                    <FormControl>
                      <Stack direction="row" align="center" gap="2">
                        <Checkbox
                          id={`${id}-notify-subscribers`}
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                        <Label htmlFor={`${id}-notify-subscribers`}>
                          Send notification to subscribers
                        </Label>
                      </Stack>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </FormCardContent>
          </>
        ) : null}
      </FormRoot>
    </Form>
  );
}
