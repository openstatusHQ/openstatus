"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  SENDER_DOMAIN_MESSAGE,
  SENDER_DOMAIN_REGEX,
} from "@openstatus/db/src/schema/pages/constants";
import { Lock } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Badge } from "@openstatus/ui/components/ui/badge";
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
import { useMutation, useQuery } from "@tanstack/react-query";
import { isTRPCClientError } from "@trpc/client";
import NextLink from "next/link";
import type React from "react";
import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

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
import { FormCardItem, FormRoot } from "@/components/content/form/layout";
import {
  DnsRecord,
  DnsRecordField,
} from "@/components/content/status-page/domain-setup";
import { useTRPC } from "@/lib/trpc/client";

const schema = z.object({
  senderDomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(SENDER_DOMAIN_REGEX, SENDER_DOMAIN_MESSAGE)
    .or(z.literal("")),
});

type FormValues = z.infer<typeof schema>;

const STATUS_LABELS: Record<string, string> = {
  verified: "Verified",
  pending: "Pending",
  not_started: "Not verified",
  failed: "Failed",
  temporary_failure: "Temporary failure",
  partially_verified: "Partially verified",
  partially_failed: "Partially failed",
};

export function FormSenderDomain({
  pageId,
  locked,
  defaultValues,
  onSubmit,
  ...props
}: Omit<React.ComponentProps<"form">, "onSubmit"> & {
  pageId: number;
  locked?: boolean;
  defaultValues?: FormValues;
  onSubmit: (values: FormValues) => Promise<void>;
}) {
  const trpc = useTRPC();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? { senderDomain: "" },
  });
  const [isPending, startTransition] = useTransition();

  const { data, refetch, isFetching } = useQuery({
    ...trpc.page.getSenderDomain.queryOptions({ id: pageId }),
    enabled: !locked && !!defaultValues?.senderDomain,
    // Resend checks DNS in the background, so keep polling until it's done
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && status !== "verified" && status !== "failed"
        ? 30_000
        : false;
    },
  });

  const verifyMutation = useMutation(
    trpc.page.verifySenderDomain.mutationOptions({
      onSuccess: () => refetch(),
    }),
  );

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

  function verify() {
    const promise = verifyMutation.mutateAsync({ id: pageId });
    toast.promise(promise, {
      loading: "Checking DNS records...",
      success: () => "Verification started, this can take a few minutes",
      error: (error) =>
        isTRPCClientError(error) ? error.message : "Failed to verify",
    });
  }

  const domain = data?.senderDomain ?? defaultValues?.senderDomain;
  const status = data?.status ?? null;
  // Resend no longer has the domain, e.g. it was removed on their side.
  const missing = !!data?.senderDomain && !data.status;

  return (
    <Form {...form}>
      <FormRoot
        layout="none"
        onSubmit={form.handleSubmit(submitAction)}
        {...props}
      >
        <FormCard id="sender-domain">
          {locked ? <FormCardUpgrade /> : null}
          <FormCardHeader>
            <FormCardTitle>Sender Domain</FormCardTitle>
            <FormCardDescription>
              Send subscriber emails from your own domain instead of
              openstatus.dev.
            </FormCardDescription>
          </FormCardHeader>
          <FormCardContent grid="3">
            <FormField
              control={form.control}
              name="senderDomain"
              render={({ field }) => (
                <FormCardItem span="sm:2">
                  <Label>Domain</Label>
                  <InputGroup>
                    <InputGroupAddon align="inline-start">
                      notifications@
                    </InputGroupAddon>
                    <InputGroupInput
                      aria-label="Domain"
                      placeholder="acme.com"
                      disabled={locked}
                      {...field}
                    />
                  </InputGroup>
                  <FormMessage />
                </FormCardItem>
              )}
            />
          </FormCardContent>
          {domain && !locked ? (
            <>
              <FormCardSeparator />
              <FormCardContent>
                <Stack gap="3">
                  <Stack direction="row" align="center" gap="2">
                    <Text as="p" size="sm">
                      Status
                    </Text>
                    <Badge
                      variant={status === "verified" ? "default" : "outline"}
                    >
                      {status
                        ? STATUS_LABELS[status]
                        : missing
                          ? "Not found"
                          : "Unknown"}
                    </Badge>
                  </Stack>
                  {status === "verified" ? (
                    <Text as="p" size="sm" tone="muted">
                      Subscriber emails are sent from notifications@{domain}.
                    </Text>
                  ) : missing ? (
                    <Text as="p" size="sm" tone="muted">
                      This domain is no longer set up for sending. Submit it
                      again to get new DNS records. Until then, emails keep
                      coming from openstatus.dev.
                    </Text>
                  ) : (
                    <Text as="p" size="sm" tone="muted">
                      Add these records on your DNS provider, then verify. Until
                      then, emails keep coming from openstatus.dev.
                    </Text>
                  )}
                  {data?.records.map((record) => (
                    <DnsRecord
                      key={`${record.record}-${record.type}-${record.name}`}
                      align="start"
                    >
                      <DnsRecordField label="Type">
                        {record.type}
                      </DnsRecordField>
                      <DnsRecordField label="Name">
                        {record.name}
                      </DnsRecordField>
                      <DnsRecordField label="Value" breakAll>
                        {record.value}
                      </DnsRecordField>
                      {record.priority !== undefined ? (
                        <DnsRecordField label="Priority">
                          {record.priority}
                        </DnsRecordField>
                      ) : null}
                      <DnsRecordField label="TTL">{record.ttl}</DnsRecordField>
                    </DnsRecord>
                  ))}
                </Stack>
              </FormCardContent>
            </>
          ) : null}
          <FormCardFooter>
            <FormCardFooterInfo>
              Leave empty to send from openstatus.dev.
            </FormCardFooterInfo>
            {locked ? (
              <Button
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
                {domain && status !== "verified" && !missing ? (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={verifyMutation.isPending || isFetching}
                    onClick={verify}
                  >
                    {verifyMutation.isPending ? "Verifying..." : "Verify"}
                  </Button>
                ) : null}
                <Button type="submit" disabled={isPending}>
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
