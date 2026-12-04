"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  DEFAULT_IMPACT_WEIGHTS,
  slaPolicyTypes,
} from "@openstatus/db/src/schema/sla_policies/constants";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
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
import { Switch } from "@openstatus/ui/components/ui/switch";
import { isTRPCClientError } from "@trpc/client";
import React, { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  FormCardContent,
  FormCardSeparator,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import {
  OptionCard,
  OptionCardRadioGroup,
  OptionCardText,
} from "@/components/content/form/option-card";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import {
  slaPolicyTypeDescriptions,
  slaPolicyTypeLabels,
} from "@/data/sla-policies.client";

const weight = z.coerce.number<number>().int().min(0).max(100);

const schema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  type: z.enum(slaPolicyTypes),
  /** percent, up to three decimals */
  target: z.coerce
    .number<number>()
    .gt(0, "Target must be above 0")
    .max(100, "Target cannot exceed 100"),
  isDefault: z.boolean(),
  degraded: weight,
  partialOutage: weight,
  majorOutage: weight,
});

export type FormValues = z.infer<typeof schema>;

const WEIGHTS = [
  { name: "degraded", label: "Degraded performance" },
  { name: "partialOutage", label: "Partial outage" },
  { name: "majorOutage", label: "Major outage" },
] as const;

export function FormSlaPolicy({
  defaultValues,
  typeLocked,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit" | "defaultValue"> & {
  defaultValues?: Partial<FormValues>;
  /** the type is fixed once a policy exists */
  typeLocked?: boolean;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      type: "page",
      target: 99.9,
      isDefault: false,
      ...DEFAULT_IMPACT_WEIGHTS,
      ...defaultValues,
    },
  });
  const type = form.watch("type");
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

  return (
    <Form {...form}>
      <FormRoot onSubmit={form.handleSubmit(submitAction)} {...props}>
        <FormCardContent>
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <Input placeholder="Enterprise 99.5%" {...field} />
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
            name="type"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Applies to</FormLabel>
                <FormControl>
                  <OptionCardRadioGroup
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={typeLocked}
                  >
                    {slaPolicyTypes.map((value) => (
                      <OptionCard key={value} htmlFor={`sla-type-${value}`}>
                        <RadioGroupItem
                          value={value}
                          id={`sla-type-${value}`}
                        />
                        <OptionCardText>
                          <Text weight="medium">
                            {slaPolicyTypeLabels[value]}
                          </Text>
                          <Text size="xs" tone="muted">
                            {slaPolicyTypeDescriptions[value]}
                          </Text>
                        </OptionCardText>
                      </OptionCard>
                    ))}
                  </OptionCardRadioGroup>
                </FormControl>
                {typeLocked ? (
                  <FormDescription>
                    The type cannot be changed after creation.
                  </FormDescription>
                ) : null}
                <FormMessage />
              </FormItem>
            )}
          />
        </FormCardContent>
        <FormCardSeparator />
        <FormCardContent>
          <FormField
            control={form.control}
            name="target"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Target (%)</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.001"
                    min={0}
                    max={100}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  Availability to stay at or above, per calendar month.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </FormCardContent>
        {type === "page" ? (
          <>
            <FormCardSeparator />
            <FormCardContent grid="3">
              {WEIGHTS.map(({ name, label }) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{label} (%)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={100}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </FormCardContent>
            <FormCardContent>
              <Text size="sm" tone="muted">
                Impact weights: how much of a status report&apos;s time counts
                as downtime. A monitor outage always counts in full.
              </Text>
            </FormCardContent>
          </>
        ) : null}
        <FormCardSeparator />
        <FormCardContent>
          <FormField
            control={form.control}
            name="isDefault"
            render={({ field }) => (
              <FormCardItem layout="row">
                <Stack gap="1">
                  <FormLabel>Workspace default</FormLabel>
                  <FormDescription>
                    Applies to every{" "}
                    {type === "page" ? "status page" : "monitor"} without a
                    policy of its own. One default per type.
                  </FormDescription>
                </Stack>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </FormCardItem>
            )}
          />
        </FormCardContent>
      </FormRoot>
    </Form>
  );
}
