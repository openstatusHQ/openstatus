"use client";

import { zodResolver } from "@hookform/resolvers/zod";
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
import { subscribableEventTypeSchema } from "@openstatus/webhook";
import { isTRPCClientError } from "@trpc/client";
import { useEffect, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import {
  FormCardContent,
  FormCardSeparator,
} from "@/components/content/form/card";
import { FormRoot } from "@/components/content/form/layout";
import { OptionList } from "@/components/content/form/option-list";
import { useFormSheetDirty } from "@/components/content/form/sheet";
import {
  eventTypeOptions,
  isSubscribableEventType,
} from "@/data/webhooks.client";

export const schema = z.object({
  url: z.url("Enter a valid URL").refine((url) => {
    try {
      return new URL(url).protocol === "https:";
    } catch {
      return false;
    }
  }, "The URL must use https"),
  description: z.string().max(256).optional(),
  eventTypes: z
    .array(subscribableEventTypeSchema)
    .min(1, "Pick at least one event type"),
});

export type FormValues = z.infer<typeof schema>;

export function WebhookEndpointForm({
  defaultValues,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: Partial<FormValues>;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const [isPending, startTransition] = useTransition();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      url: defaultValues?.url ?? "",
      description: defaultValues?.description ?? "",
      eventTypes: defaultValues?.eventTypes ?? [],
    },
  });

  const { setIsDirty } = useFormSheetDirty();
  const formIsDirty = form.formState.isDirty;
  useEffect(() => {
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
            return "Failed to save webhook endpoint";
          },
        });
        await promise;
        form.reset(values);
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
            name="url"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Endpoint URL</FormLabel>
                <FormControl>
                  <Input
                    type="url"
                    placeholder="https://example.com/webhooks/openstatus"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Description</FormLabel>
                <FormControl>
                  <Input placeholder="Production incident bot" {...field} />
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
            name="eventTypes"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Events to send</FormLabel>
                <FormControl>
                  <OptionList
                    noun="event types"
                    items={eventTypeOptions}
                    value={field.value}
                    onValueChange={(value) =>
                      field.onChange(value.filter(isSubscribableEventType))
                    }
                  />
                </FormControl>
                <FormDescription>
                  Each request carries the event type and resource ids; fetch
                  the rest from the API. Missing an event?{" "}
                  <Link href="mailto:ping@openstatus.dev">Contact us</Link>
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </FormCardContent>
      </FormRoot>
    </Form>
  );
}
