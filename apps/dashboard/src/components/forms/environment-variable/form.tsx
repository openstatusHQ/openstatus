"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  ENVIRONMENT_VARIABLE_KEY,
  ENVIRONMENT_VARIABLE_KEY_MAX_CHARS,
  ENVIRONMENT_VARIABLE_VALUE_MAX_CHARS,
} from "@openstatus/db/src/schema/environment_variables/constants";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { isHeaderSafeValue } from "@openstatus/utils";
import { isTRPCClientError } from "@trpc/client";
import React, { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormCardContent } from "@/components/content/form/card";
import { InputMono, TextareaMono } from "@/components/content/form/fields";
import { FormRoot } from "@/components/content/form/layout";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import {
  useVariableValueCheck,
  VariableUrlWarnings,
  VariableUsage,
} from "@/components/forms/environment-variable/usage";

// Mirrors `environment_variables/validation.ts`, which imports the drizzle table
// and so stays out of the client bundle.
const schema = z.object({
  key: z
    .string()
    .min(1, "Key is required")
    .max(ENVIRONMENT_VARIABLE_KEY_MAX_CHARS)
    .regex(
      ENVIRONMENT_VARIABLE_KEY,
      "Start with a letter or an underscore, then use letters, digits and underscores",
    ),
  // not trimmed: the value is inserted into the request exactly as written
  value: z
    .string()
    .min(1, "Value is required")
    .max(ENVIRONMENT_VARIABLE_VALUE_MAX_CHARS),
});

export type FormValues = z.infer<typeof schema>;

export function FormEnvironmentVariable({
  defaultValues,
  takenKeys,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  /** Set when editing: the key is shown but cannot change. */
  defaultValues?: FormValues;
  takenKeys: string[];
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const editing = Boolean(defaultValues);
  const form = useForm<FormValues>({
    resolver: zodResolver(
      schema.refine((v) => editing || !takenKeys.includes(v.key), {
        path: ["key"],
        message: "This key is already in use",
      }),
    ),
    defaultValues: defaultValues ?? { key: "", value: "" },
  });
  const [isPending, startTransition] = useTransition();
  const { setIsDirty } = useFormSheetDirty();
  const check = useVariableValueCheck({
    key: form.watch("key"),
    value: form.watch("value"),
    editing,
  });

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
          loading: editing ? "Saving..." : "Creating...",
          success: () => (editing ? "Saved" : "Variable created"),
          error: (error) => {
            if (isTRPCClientError(error)) {
              return error.message;
            }
            return editing ? "Failed to save" : "Failed to create";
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
        <FormCardContent grid="1">
          <FormField
            control={form.control}
            name="key"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Key</FormLabel>
                <FormControl>
                  <InputMono
                    placeholder="API_TOKEN"
                    autoComplete="off"
                    spellCheck={false}
                    {...field}
                    disabled={editing}
                  />
                </FormControl>
                <FormDescription>
                  Referenced as {`{{${field.value || "KEY"}}}`}. Case-sensitive;
                  it cannot be changed later.
                </FormDescription>
                {check ? <VariableUsage check={check} /> : null}
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="value"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Value</FormLabel>
                <FormControl>
                  <TextareaMono
                    rows={3}
                    placeholder="Bearer sk_live_..."
                    autoComplete="off"
                    spellCheck={false}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {field.value && !isHeaderSafeValue(field.value) ? (
                    <>
                      Contains a line break or another control character: it
                      works in a URL or body, but a header keeps {"{{KEY}}"} as
                      written.{" "}
                    </>
                  ) : null}
                  Inserted exactly as written. Every workspace member can see
                  it, so it is no more hidden than a value typed into a monitor.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          {check ? <VariableUrlWarnings check={check} /> : null}
        </FormCardContent>
      </FormRoot>
    </Form>
  );
}
