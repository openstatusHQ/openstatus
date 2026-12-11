"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { pageComponentImpact } from "@openstatus/db/src/schema/page_components/constants";
import { statusReportStatus } from "@openstatus/db/src/schema/status_reports/constants";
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
  Select,
  SelectContent,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { TabsContent } from "@openstatus/ui/components/ui/tabs";
import { TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import { Tabs } from "@openstatus/ui/components/ui/tabs";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import React, { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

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
import {
  StatusReportSelectItem,
  StatusReportSelectTrigger,
} from "@/components/content/form/status-report-select";
import { ComponentImpactList } from "@/components/forms/status-report/component-impact-field";
import { ImpactUptimeHint } from "@/components/status-pages/uptime-calculation";
import { useTRPC } from "@/lib/trpc/client";

const schema = z.object({
  status: z.enum(statusReportStatus),
  message: z.string(),
  date: z.date(),
  componentImpacts: z
    .array(
      z.object({
        pageComponentId: z.number(),
        impact: z.enum(pageComponentImpact),
      }),
    )
    .optional(),
  notifySubscribers: z.boolean().optional(),
});

export type FormValues = z.infer<typeof schema>;

export function FormStatusReportUpdate({
  defaultValues,
  onSubmit,
  components,
  allowUnsetImpacts = false,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: Partial<FormValues>;
  onSubmit: (values: FormValues) => Promise<void>;
  /** The report's affected components; renders the per-component impact picker. */
  components?: { id: number; name: string }[];
  /** Edit mode: components without an entry show "No change". */
  allowUnsetImpacts?: boolean;
}) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      status: defaultValues?.status ?? "identified",
      message: defaultValues?.message ?? "",
      date: defaultValues?.date ?? new Date(),
      componentImpacts: defaultValues?.componentImpacts,
      notifySubscribers:
        defaultValues?.notifySubscribers ??
        !!workspace?.limits["status-subscribers"],
    },
  });

  const watchMessage = form.watch("message");
  const [isPending, startTransition] = useTransition();
  const { setIsDirty } = useFormSheetDirty();

  const formIsDirty = form.formState.isDirty;
  React.useEffect(() => {
    setIsDirty(formIsDirty);
  }, [formIsDirty, setIsDirty]);

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: () => "Saved",
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            return "Failed to save";
          },
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  return (
    <Form {...form}>
      <FormRoot onSubmit={form.handleSubmit(submitAction)} {...props}>
        <FormCardContent>
          <FormField
            control={form.control}
            name="status"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Status</FormLabel>
                <FormControl>
                  <Select
                    defaultValue={field.value}
                    onValueChange={(value) => {
                      field.onChange(value);
                      // resolved implies components are back up — prefill, still editable
                      if (value === "resolved" && components?.length) {
                        form.setValue(
                          "componentImpacts",
                          components.map((c) => ({
                            pageComponentId: c.id,
                            impact: "operational" as const,
                          })),
                          { shouldDirty: true },
                        );
                      }
                    }}
                  >
                    <StatusReportSelectTrigger status={field.value}>
                      <SelectValue placeholder="Select a status" />
                    </StatusReportSelectTrigger>
                    <SelectContent>
                      {statusReportStatus.map((status) => (
                        <StatusReportSelectItem key={status} status={status} />
                      ))}
                    </SelectContent>
                  </Select>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </FormCardContent>
        <FormCardSeparator />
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
                    width="field"
                  />
                </FormControl>
                <FormDescription>
                  When the status report was created. Shown in your timezone (
                  <InlineCode variant="muted">{timezone}</InlineCode>) and saved
                  as Unix time (<InlineCode variant="muted">UTC</InlineCode>
                  ).
                </FormDescription>
                <FormMessage />
              </FormCardItem>
            )}
          />
        </FormCardContent>
        {components && components.length > 0 ? (
          <>
            <FormCardSeparator />
            <FormCardContent>
              <FormField
                control={form.control}
                name="componentImpacts"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Component Impact</FormLabel>
                    <FormDescription>
                      How badly is each affected component impacted?{" "}
                      <ImpactUptimeHint />
                    </FormDescription>
                    <FormControl>
                      <ComponentImpactList
                        components={components}
                        value={field.value ?? []}
                        onValueChange={field.onChange}
                        allowUnset={allowUnsetImpacts}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </FormCardContent>
          </>
        ) : null}
        <FormCardSeparator />
        <FormCardContent>
          <Tabs defaultValue="tab-1">
            <TabsList>
              <TabsTrigger value="tab-1">Writing</TabsTrigger>
              <TabsTrigger value="tab-2">Preview</TabsTrigger>
            </TabsList>
            <TabsContent value="tab-1">
              <FormField
                control={form.control}
                name="message"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Message</FormLabel>
                    <FormControl>
                      <Textarea rows={6} dir="auto" {...field} />
                    </FormControl>
                    <FormMessage />
                    <FormDescription>Markdown support</FormDescription>
                  </FormItem>
                )}
              />
            </TabsContent>
            <TabsContent value="tab-2">
              <FormMarkdownPreview>
                <ProcessMessage value={watchMessage} />
              </FormMarkdownPreview>
            </TabsContent>
          </Tabs>
        </FormCardContent>
        {!defaultValues?.date && workspace?.limits["status-subscribers"] ? (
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
                          id="notifySubscribers"
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                        <Label htmlFor="notifySubscribers">
                          Send notification to subscribers
                        </Label>
                      </Stack>
                    </FormControl>
                    <FormMessage />
                    <FormDescription>
                      Subscribers will be notified when creating a status
                      report.
                    </FormDescription>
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
