"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Add, Close } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Form } from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { useMutation } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import React, { useTransition } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import {
  FormCardContent,
  FormCardSeparator,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import { CheckboxTree } from "@/components/ui/checkbox-tree";
import { useTRPC } from "@/lib/trpc/client";

const schema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  provider: z.literal("webhook"),
  data: z.object({
    endpoint: z.string().url(),
    headers: z.array(
      z.object({
        key: z.string().min(1, "Key is required"),
        value: z.string(),
      }),
    ),
  }),
  monitors: z.array(z.number()),
});

type FormValues = z.input<typeof schema>;

export function FormWebhook({
  defaultValues,
  onSubmit,
  monitors,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
  monitors: { id: number; name: string }[];
}) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      name: "",
      provider: "webhook",
      data: {
        endpoint: "",
        headers: [],
      },
      monitors: [],
    },
  });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "data.headers",
  });
  const [isPending, startTransition] = useTransition();
  const { setIsDirty } = useFormSheetDirty();
  const trpc = useTRPC();

  const sendTestMutation = useMutation(
    trpc.notification.sendTest.mutationOptions(),
  );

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
          success: "Saved",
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

  function testAction() {
    if (isPending) return;

    // Validate webhook endpoint before sending test
    const endpoint = form.getValues("data.endpoint");
    if (!endpoint || endpoint.trim() === "") {
      toast.error("Please enter a webhook URL before sending test");
      return;
    }

    startTransition(async () => {
      try {
        const provider = form.getValues("provider");
        const headers = form.getValues("data.headers");
        const promise = sendTestMutation.mutateAsync({
          provider,
          data: {
            webhook: { endpoint, headers },
          },
        });
        toast.promise(promise, {
          loading: "Sending test...",
          success: "Test sent",
          error: (error) => {
            if (error instanceof Error) {
              return error.message;
            }
            return "Failed to send test";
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
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <Input placeholder="My Notifier" {...field} />
                </FormControl>
                <FormMessage />
                <FormDescription>
                  Enter a descriptive name for your notifier.
                </FormDescription>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="data.endpoint"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Webhook URL</FormLabel>
                <FormControl>
                  <Input placeholder="https://example.com/webhook" {...field} />
                </FormControl>
                <FormMessage />
                <FormDescription>
                  Send notifications to a custom webhook URL.{" "}
                  <Link
                    href="https://www.openstatus.dev/docs/reference/notification/#webhook"
                    rel="noreferrer"
                    target="_blank"
                  >
                    Read more
                  </Link>
                  .
                </FormDescription>
              </FormItem>
            )}
          />
          <FormItem>
            <FormLabel>Request Headers</FormLabel>
            <FormDescription>
              Custom headers to include in every webhook request.
            </FormDescription>
            {fields.map((field, index) => (
              <Grid key={field.id} cols={{ sm: "5" }} gap="2">
                <FormField
                  control={form.control}
                  name={`data.headers.${index}.key`}
                  render={({ field }) => (
                    <FormCardItem span="2">
                      <FormControl>
                        <Input placeholder="Key" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormCardItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name={`data.headers.${index}.value`}
                  render={({ field }) => (
                    <FormCardItem span="2">
                      <FormControl>
                        <Input placeholder="Value" {...field} />
                      </FormControl>
                    </FormCardItem>
                  )}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  type="button"
                  aria-label="Remove header"
                  onClick={() => remove(index)}
                >
                  <Close />
                </Button>
              </Grid>
            ))}
            <Stack direction="row">
              <Button
                size="sm"
                variant="outline"
                type="button"
                onClick={() => append({ key: "", value: "" })}
              >
                <Add />
                Add Header
              </Button>
            </Stack>
            <FormMessage />
          </FormItem>
          <Stack direction="row">
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={testAction}
            >
              Send Test
            </Button>
          </Stack>
        </FormCardContent>
        <FormCardSeparator />
        <FormCardContent>
          <FormField
            control={form.control}
            name="monitors"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Monitors</FormLabel>
                <FormDescription>
                  Select the monitors you want to notify.
                </FormDescription>
                <FormControl>
                  <CheckboxTree
                    items={[
                      {
                        id: -1,
                        label: "Select all",
                        children: monitors.map((m) => ({
                          id: m.id,
                          label: m.name,
                        })),
                      },
                    ]}
                    value={field.value ?? []}
                    onValueChange={field.onChange}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </FormCardContent>
      </FormRoot>
    </Form>
  );
}
