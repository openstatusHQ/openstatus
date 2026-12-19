"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Lock, Add, Close } from "@openstatus/icons";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormLabel,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { headerPairSchema } from "@openstatus/utils";
import { isTRPCClientError } from "@trpc/client";
import NextLink from "next/link";
import { useTransition } from "react";
import { useFieldArray, useForm } from "react-hook-form";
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
  FormCardUpgrade,
} from "@/components/content/form/card";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";

// TODO: add headers

const schema = z.object({
  endpoint: z.url("Please enter a valid URL"),
  headers: z.array(headerPairSchema).prefault([]),
});

type FormValues = z.input<typeof schema>;

export function FormOtel({
  locked,
  defaultValues,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  locked?: boolean;
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? { endpoint: "", headers: [] },
  });
  // Stable row ids so removing a row remounts the shifted controllers.
  const {
    fields: headerFields,
    append: appendHeader,
    remove: removeHeader,
  } = useFieldArray({ control: form.control, name: "headers" });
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
        <FormCard id="opentelemetry">
          {locked ? <FormCardUpgrade /> : null}
          <FormCardHeader>
            <FormCardTitle>OpenTelemetry</FormCardTitle>
            <FormCardDescription>
              Configure your OpenTelemetry exporter.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="endpoint"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <FormLabel>Endpoint</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="https://otel.openstatus.dev/api/v1/metrics"
                      disabled={locked}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormCardItem>
              )}
            />
            <FormCardItem span="full">
              <FormLabel>Request headers</FormLabel>
              {headerFields.map((row, index) => (
                <Grid key={row.id} cols={{ sm: "5" }} gap="2">
                  <FormField
                    control={form.control}
                    name={`headers.${index}.key`}
                    render={({ field }) => (
                      <FormCardItem span="2">
                        <FormControl>
                          <Input
                            placeholder="Key"
                            {...field}
                            disabled={locked}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormCardItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name={`headers.${index}.value`}
                    render={({ field }) => (
                      <FormCardItem span="2">
                        <FormControl>
                          <Input
                            placeholder="Value"
                            {...field}
                            disabled={locked}
                          />
                        </FormControl>
                      </FormCardItem>
                    )}
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    type="button"
                    aria-label="Remove header"
                    disabled={locked}
                    onClick={() => removeHeader(index)}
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
                  disabled={locked}
                  onClick={() => appendHeader({ key: "", value: "" })}
                >
                  <Add />
                  Add header
                </Button>
              </Stack>
            </FormCardItem>
          </FormCardContent>
          <FormCardFooter>
            <FormCardFooterInfo>
              Learn more about{" "}
              <Link
                href="https://www.openstatus.dev/docs/reference/http-monitor/#opentelemetry"
                rel="noreferrer"
                target="_blank"
              >
                OTel
              </Link>
              .
            </FormCardFooterInfo>
            {locked ? (
              <Button
                size="sm"
                data-track="paywall_viewed"
                data-limit="otel"
                asChild
              >
                <NextLink href="/settings/billing?highlight=otel#plans">
                  <Lock />
                  Upgrade
                </NextLink>
              </Button>
            ) : (
              <Button size="sm" type="submit" disabled={isPending}>
                {isPending ? "Submitting..." : "Submit"}
              </Button>
            )}
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
