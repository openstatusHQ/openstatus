"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { isTRPCClientError } from "@trpc/client";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Link } from "@/components/common/link/link";
import {
  FormCard,
  FormCardContent,
  FormCardDescription,
  FormCardFooter,
  FormCardFooterInfo,
  FormCardHeader,
  FormCardTitle,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";

const RETRY_MIN = 1;
const RETRY_MAX = 10;
export const RETRY_DEFAULT = 3;

const schema = z.object({
  retry: z.coerce
    .number<number>()
    .min(RETRY_MIN)
    .max(RETRY_MAX)
    .prefault(RETRY_DEFAULT),
});

type FormValues = z.input<typeof schema>;

export function FormRetry({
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
      retry: RETRY_DEFAULT,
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
          success: "Saved",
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
        <FormCard id="retry-policy">
          <FormCardHeader>
            <FormCardTitle>Retry policy</FormCardTitle>
            <FormCardDescription>
              Configure the retry policy for your monitor.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="retry"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <FormLabel>Retry</FormLabel>
                  <FormControl>
                    <Input
                      min={RETRY_MIN}
                      max={RETRY_MAX}
                      step={1}
                      type="number"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                  <FormDescription>
                    The retry policy is exponential backoff.
                  </FormDescription>
                </FormCardItem>
              )}
            />
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Learn more about{" "}
              <Link
                href="https://www.openstatus.dev/docs/reference/http-monitor/#retry"
                rel="noreferrer"
                target="_blank"
              >
                retries
              </Link>
              .
            </FormCardFooterInfo>
            <Button size="sm" type="submit" disabled={isPending}>
              {isPending ? "Submitting..." : "Submit"}
            </Button>
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
