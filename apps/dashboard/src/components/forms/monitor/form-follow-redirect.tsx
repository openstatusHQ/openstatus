"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormLabel,
} from "@openstatus/ui/components/ui/form";
import { Switch } from "@openstatus/ui/components/ui/switch";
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

export const FOLLOW_REDIRECTS_DEFAULT = true;

const schema = z.object({
  followRedirects: z.boolean().prefault(true),
});

type FormValues = z.input<typeof schema>;

export function FormFollowRedirect({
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
      followRedirects: FOLLOW_REDIRECTS_DEFAULT,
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
        <FormCard id="follow-redirects">
          <FormCardHeader>
            <FormCardTitle>Follow redirects</FormCardTitle>
            <FormCardDescription>
              Configure whether to follow redirects.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="1">
            <FormField
              control={form.control}
              name="followRedirects"
              render={({ field }) => (
                <FormCardItem layout="row">
                  <Stack gap="0.5">
                    <FormLabel>Follow redirects</FormLabel>
                    <FormDescription>
                      When enabled, the monitor will automatically follow HTTP
                      redirects (3xx status codes) to their final destination.
                      This is useful when monitoring URLs that may redirect to
                      other locations.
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
          <FormCardFooter>
            <FormCardFooterInfo>
              Learn more about{" "}
              <Link
                href="https://www.openstatus.dev/docs/reference/http-monitor/#follow-redirects"
                rel="noreferrer"
                target="_blank"
              >
                follow redirects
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
