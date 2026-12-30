"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Lock } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Form,
  FormField,
  FormMessage,
} from "@openstatus/ui/components/ui/form";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@openstatus/ui/components/ui/input-group";
import { Label } from "@openstatus/ui/components/ui/label";
import { isTRPCClientError } from "@trpc/client";
import NextLink from "next/link";
import type React from "react";
import { useEffect, useTransition } from "react";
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
  FormCardSeparator,
  FormCardTitle,
  FormCardUpgrade,
} from "@/components/content/form/card";
import { ButtonDesktopOnly } from "@/components/content/form/controls";
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import DomainConfiguration from "@/components/domains/domain-configuration";
import { useDomainStatus } from "@/components/domains/use-domain-status";

const schema = z.object({
  domain: z.string(),
});

type FormValues = z.infer<typeof schema>;

export function FormCustomDomain({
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
    defaultValues: defaultValues ?? {
      domain: undefined,
    },
  });
  const [isPending, startTransition] = useTransition();
  const { refresh, isLoading } = useDomainStatus(defaultValues?.domain);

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

  // NOTE: poll every 30 seconds to check for the status
  useEffect(() => {
    const interval = setInterval(() => refresh(), 30_000);
    return () => clearInterval(interval);
  }, [refresh]);

  return (
    <Form {...form}>
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction)}
        {...props}
      >
        <FormCard id="custom-domain">
          {locked ? <FormCardUpgrade /> : null}
          <FormCardHeader>
            <FormCardTitle>Custom domain</FormCardTitle>
            <FormCardDescription>
              Use your own domain for your status page.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="domain"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <Label>Domain</Label>
                  <InputGroup>
                    <InputGroupAddon align="inline-start">
                      https://
                    </InputGroupAddon>
                    <InputGroupInput
                      placeholder="status.openstatus.dev"
                      disabled={locked}
                      {...field}
                    />
                  </InputGroup>
                  <FormMessage />
                </FormCardItem>
              )}
            />
          </FormCardContent>
          {defaultValues?.domain ? (
            <>
              <FormCardSeparator />
              <FormCardContent>
                <DomainConfiguration domain={defaultValues?.domain} />
              </FormCardContent>
            </>
          ) : null}
          <FormCardFooter>
            <FormCardFooterInfo>
              Learn more about{" "}
              <Link
                href="https://www.openstatus.dev/docs/reference/status-page/#custom-domain"
                rel="noreferrer"
                target="_blank"
              >
                custom domain
              </Link>
              .
            </FormCardFooterInfo>
            {locked ? (
              <Button
                size="sm"
                data-track="paywall_viewed"
                data-limit="custom-domain"
                type="button"
                asChild
              >
                <NextLink href="/settings/billing?highlight=custom-domain#plans">
                  <Lock />
                  Upgrade
                </NextLink>
              </Button>
            ) : (
              <Stack direction="row" align="center" gap="2">
                <ButtonDesktopOnly
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isPending || isLoading}
                  onClick={refresh}
                >
                  {isLoading ? "Refreshing..." : "Refresh configuration"}
                </ButtonDesktopOnly>
                <Button size="sm" type="submit" disabled={isPending}>
                  {isPending ? "Submitting..." : "Submit"}
                </Button>
              </Stack>
            )}
          </FormCardFooter>
        </FormCard>
      </FormRoot>
    </Form>
  );
}
