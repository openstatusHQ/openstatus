"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { monitorMaintenanceWindowModes } from "@openstatus/db/src/schema/monitor_maintenance_windows/constants";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Text } from "@openstatus/ui/components/custom/text";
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
import { Input } from "@openstatus/ui/components/ui/input";
import { RadioGroupItem } from "@openstatus/ui/components/ui/radio-group";
import { isTRPCClientError } from "@trpc/client";
import { addHours } from "date-fns";
import React, { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { InlineCode } from "@/components/common/inline/inline-code";
import { DateTimePicker } from "@/components/common/picker/date-time-picker";
import {
  FormCardContent,
  FormCardSeparator,
} from "@/components/content/form/card";
import { FormRoot } from "@/components/content/form/layout";
import { FormCardItem } from "@/components/content/form/layout";
import {
  OptionCard,
  OptionCardRadioGroup,
  OptionCardText,
} from "@/components/content/form/option-card";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import {
  EmptyStateContainer,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  maintenanceWindowModeDescriptions,
  maintenanceWindowModeLabels,
} from "@/data/maintenance-windows.client";

const schema = z
  .object({
    title: z.string().trim().min(1, "Title is required"),
    mode: z.enum(monitorMaintenanceWindowModes),
    from: z.date(),
    to: z.date(),
    monitorIds: z.array(z.number()).min(1, "Select at least one monitor"),
  })
  .refine((data) => data.to > data.from, {
    error: "End date cannot be earlier than start date.",
    path: ["to"],
  });

export type FormValues = z.infer<typeof schema>;

export function FormMaintenanceWindow({
  defaultValues,
  monitors,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit" | "defaultValue"> & {
  defaultValues?: Partial<FormValues>;
  monitors: { id: number; name: string; url: string }[];
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: "",
      mode: "pause",
      from: new Date(),
      to: addHours(new Date(), 1),
      monitorIds: [],
      ...defaultValues,
    },
  });
  const watchTo = form.watch("to");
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
          error: (error) =>
            isTRPCClientError(error) ? error.message : "Failed to save",
        });
        await promise;
      } catch (error) {
        console.error(error);
      }
    });
  }

  const zoneNote = (
    <>
      Shown in your timezone (
      <InlineCode variant="muted">{timezone}</InlineCode>).
    </>
  );

  return (
    <Form {...form}>
      <FormRoot onSubmit={form.handleSubmit(submitAction)} {...props}>
        <FormCardContent>
          <FormField
            control={form.control}
            name="title"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Title</FormLabel>
                <FormControl>
                  <Input placeholder="Database upgrade..." {...field} />
                </FormControl>
                <FormDescription>
                  Internal only. Nothing is shown on a status page.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </FormCardContent>
        <FormCardSeparator />
        <FormCardContent>
          <FormField
            control={form.control}
            name="from"
            render={({ field }) => (
              <FormCardItem layout="column">
                <FormLabel>Start</FormLabel>
                <FormControl>
                  <DateTimePicker
                    value={field.value}
                    width="field"
                    onChange={(date) => {
                      // a start moved past the end drags the end along, keeping the duration
                      if (watchTo && date > watchTo) {
                        const duration =
                          watchTo.getTime() - field.value.getTime();
                        form.setValue(
                          "to",
                          new Date(date.getTime() + duration),
                        );
                      }
                      field.onChange(date);
                    }}
                  />
                </FormControl>
                <FormDescription>{zoneNote}</FormDescription>
                <FormMessage />
              </FormCardItem>
            )}
          />
        </FormCardContent>
        <FormCardSeparator />
        <FormCardContent>
          <FormField
            control={form.control}
            name="to"
            render={({ field }) => (
              <FormCardItem layout="column">
                <FormLabel>End</FormLabel>
                <FormControl>
                  <DateTimePicker
                    value={field.value}
                    onChange={field.onChange}
                    width="field"
                  />
                </FormControl>
                <FormDescription>{zoneNote}</FormDescription>
                <FormMessage />
              </FormCardItem>
            )}
          />
        </FormCardContent>
        <FormCardSeparator />
        <FormCardContent>
          <FormField
            control={form.control}
            name="mode"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Checks</FormLabel>
                <FormControl>
                  <OptionCardRadioGroup
                    value={field.value}
                    onValueChange={field.onChange}
                  >
                    {monitorMaintenanceWindowModes.map((mode) => (
                      <OptionCard key={mode} htmlFor={`window-mode-${mode}`}>
                        <RadioGroupItem
                          value={mode}
                          id={`window-mode-${mode}`}
                        />
                        <OptionCardText>
                          <Text weight="medium">
                            {maintenanceWindowModeLabels[mode]}
                          </Text>
                          <Text size="xs" tone="muted">
                            {maintenanceWindowModeDescriptions[mode]}
                          </Text>
                        </OptionCardText>
                      </OptionCard>
                    ))}
                  </OptionCardRadioGroup>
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
            name="monitorIds"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Monitors</FormLabel>
                <FormDescription>
                  Every selected monitor is in maintenance for the whole window.
                </FormDescription>
                {monitors.length ? (
                  <Grid gap="2">
                    {monitors.map((monitor) => {
                      const id = `window-monitor-${monitor.id}`;
                      return (
                        <OptionCard key={monitor.id} htmlFor={id}>
                          <Checkbox
                            id={id}
                            checked={field.value.includes(monitor.id)}
                            onCheckedChange={(next) =>
                              field.onChange(
                                next === true
                                  ? [...field.value, monitor.id]
                                  : field.value.filter((v) => v !== monitor.id),
                              )
                            }
                          />
                          <OptionCardText>
                            <Text weight="medium">{monitor.name}</Text>
                            <Text size="xs" tone="muted" font="mono" truncate>
                              {monitor.url}
                            </Text>
                          </OptionCardText>
                        </OptionCard>
                      );
                    })}
                  </Grid>
                ) : (
                  <EmptyStateContainer>
                    <EmptyStateTitle>No monitors found</EmptyStateTitle>
                  </EmptyStateContainer>
                )}
                <FormMessage />
              </FormItem>
            )}
          />
        </FormCardContent>
      </FormRoot>
    </Form>
  );
}
