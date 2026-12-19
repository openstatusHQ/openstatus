"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  FormControl,
  FormDescription,
  FormField,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Form } from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { isTRPCClientError } from "@trpc/client";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import { FormRoot } from "@/components/content/form/layout";
import { FormItemPlaced } from "@/components/content/form/monitor";

const DEGRADED = 30_000;
const TIMEOUT = 45_000;

// A check that takes longer than the timeout fails, so a degraded threshold
// above it would never be reached. The service rejects it too.
export const responseTimeSchema = z
  .object({
    degradedAfter: z.coerce.number<number>().optional(),
    timeout: z.coerce.number<number>(),
  })
  .refine(
    (values) =>
      values.degradedAfter === undefined ||
      values.degradedAfter <= values.timeout,
    {
      path: ["degradedAfter"],
      message: "Degraded cannot be higher than the timeout.",
    },
  );
const schema = responseTimeSchema;

type FormValues = z.input<typeof schema>;

export function FormResponseTime({
  defaultValues,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? {
      degradedAfter: DEGRADED,
      timeout: TIMEOUT,
    },
  });
  const [isPending, startTransition] = useTransition();

  function submitAction(values: FormValues) {
    if (isPending) return;

    startTransition(async () => {
      try {
        const promise = onSubmit(values);
        toast.promise(promise, {
          loading: "Saving...",
          success: () => "Saved",
          // the service says why, e.g. a threshold above the timeout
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
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction)}
        {...props}
      >
        <FormCard id="response-time">
          <FormCardHeader>
            <FormCardTitle>Response time thresholds</FormCardTitle>
            <FormCardDescription>
              Configure your degraded and timeout thresholds.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="degradedAfter"
              render={({ field }) => (
                <FormItemPlaced placement="top">
                  <FormLabel>Degraded (in ms.)</FormLabel>
                  <FormControl>
                    <Input placeholder="30000" type="number" {...field} />
                  </FormControl>
                  <FormDescription>
                    Time after which the endpoint is considered degraded.
                  </FormDescription>
                  <FormMessage />
                </FormItemPlaced>
              )}
            />
            <FormField
              control={form.control}
              name="timeout"
              render={({ field }) => (
                <FormItemPlaced placement="top">
                  <FormLabel>Timeout (in ms.)</FormLabel>
                  <FormControl>
                    <Input placeholder="45000" type="number" {...field} />
                  </FormControl>
                  <FormDescription>
                    Max. time allowed for request to complete.
                  </FormDescription>
                  <FormMessage />
                </FormItemPlaced>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            <Button size="sm" type="submit" disabled={isPending}>
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
