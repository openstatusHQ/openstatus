"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Badge } from "@openstatus/ui/components/ui/badge";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { useEffect, useRef } from "react";

import {
  StepCard,
  StepCardBadge,
  StepCardContent,
  StepCardHeader,
  StepCardIndicator,
  StepCardTitle,
} from "@/components/content/form/step-card";
import {
  DnsRecord,
  DnsRecordField,
  DomainStatusRow,
  InlineSnippet,
} from "@/components/content/status-page/domain-setup";
import { getSubdomain } from "@/lib/domains";

import { DomainStatusIcon } from "./domain-status-icon";
import { DomainTroubleshooting } from "./domain-troubleshooting";
import { useDomainStatus } from "./use-domain-status";

const CNAME_VALUE =
  process.env.NEXT_PUBLIC_VERCEL_PROJECT_DNS_CNAME || "cname.vercel-dns.com";
const A_RECORD_VALUE =
  process.env.NEXT_PUBLIC_VERCEL_PROJECT_DNS_A || "76.76.21.21";

export default function DomainConfiguration({ domain }: { domain: string }) {
  const { status, domainJson, steps, isLoading, issueCertificateMutation } =
    useDomainStatus(domain);
  const certificateRequested = useRef(false);

  // Vercel's own retry can leave the order idle for a long time; nudge it once per visit.
  useEffect(() => {
    if (status !== "Generating SSL Certificate") return;
    if (certificateRequested.current) return;
    certificateRequested.current = true;
    issueCertificateMutation.mutate({ domain });
  }, [status, domain, issueCertificateMutation]);

  if (isLoading && !domainJson)
    return (
      <DomainStatusRow>
        <DomainStatusIcon loading={true} />
        <Text as="p" size="sm" tone="muted">
          Checking domain status...
        </Text>
      </DomainStatusRow>
    );

  if (!status || !domainJson) return null;

  const subdomain =
    domainJson?.name && domainJson?.apexName
      ? getSubdomain(domainJson.name, domainJson.apexName)
      : null;

  const txtVerification =
    (status === "Pending Verification" &&
      domainJson?.verification?.find((x) => x.type === "TXT")) ||
    null;

  return (
    <Stack gap="3">
      <DomainStatusRow>
        <DomainStatusIcon status={status} loading={isLoading} />
        <Text as="p" size="sm" weight="semibold">
          {status}
        </Text>
        <Badge variant="secondary">{domain}</Badge>
      </DomainStatusRow>

      {/* Step 1: DNS Configuration */}
      <StepCard variant={steps.dns}>
        <StepCardHeader>
          <StepCardIndicator step={1} />
          <StepCardTitle>Configure DNS records</StepCardTitle>
          <StepCardBadge>Done</StepCardBadge>
        </StepCardHeader>
        <StepCardContent>
          {status === "Unknown Error" ? (
            <Text as="p" size="sm">
              {domainJson?.error?.message}
            </Text>
          ) : (
            <Stack gap="3">
              <Tabs defaultValue={subdomain ? "CNAME" : "A"}>
                <TabsList>
                  <TabsTrigger value="A">
                    A Record{!subdomain && " (recommended)"}
                  </TabsTrigger>
                  <TabsTrigger value="CNAME">
                    CNAME Record{subdomain && " (recommended)"}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="A">
                  <Stack gap="2">
                    <Text as="p" size="sm">
                      To configure your apex domain (
                      <InlineSnippet>{domainJson.apexName}</InlineSnippet>
                      ), set the following A record on your DNS provider:
                    </Text>
                    <DnsRecord>
                      <DnsRecordField label="Type">A</DnsRecordField>
                      <DnsRecordField label="Name">@</DnsRecordField>
                      <DnsRecordField label="Value">
                        {A_RECORD_VALUE}
                      </DnsRecordField>
                      <DnsRecordField label="TTL">86400</DnsRecordField>
                    </DnsRecord>
                  </Stack>
                </TabsContent>
                <TabsContent value="CNAME">
                  <DnsRecord>
                    <DnsRecordField label="Type">CNAME</DnsRecordField>
                    <DnsRecordField label="Name">
                      {subdomain ?? "www"}
                    </DnsRecordField>
                    <DnsRecordField label="Value">{CNAME_VALUE}</DnsRecordField>
                    <DnsRecordField label="TTL">86400</DnsRecordField>
                  </DnsRecord>
                </TabsContent>
              </Tabs>
              <Text as="p" size="sm" tone="muted">
                Note: for TTL, if <InlineSnippet>86400</InlineSnippet> is not
                available, set the highest value possible. Domain propagation
                can take up to an hour.
              </Text>
            </Stack>
          )}
        </StepCardContent>
      </StepCard>

      {/* Step 2: Domain Verification */}
      <StepCard variant={steps.verification}>
        <StepCardHeader>
          <StepCardIndicator step={2} />
          <StepCardTitle>Verify domain ownership</StepCardTitle>
          <StepCardBadge>Done</StepCardBadge>
        </StepCardHeader>
        <StepCardContent>
          {txtVerification ? (
            <Stack gap="3">
              <Text as="p" size="sm">
                Set the following TXT record on{" "}
                <InlineSnippet>{domainJson.apexName}</InlineSnippet> to prove
                ownership of <InlineSnippet>{domainJson.name}</InlineSnippet>:
              </Text>
              <DnsRecord align="start">
                <DnsRecordField label="Type">
                  {txtVerification.type}
                </DnsRecordField>
                <DnsRecordField label="Name">
                  {txtVerification.domain.slice(
                    0,
                    txtVerification.domain.length -
                      (domainJson?.apexName?.length || 0) -
                      1,
                  )}
                </DnsRecordField>
                <DnsRecordField label="Value" breakAll>
                  {txtVerification.value}
                </DnsRecordField>
              </DnsRecord>
              <Text as="p" size="sm" tone="muted">
                Warning: if you are using this domain for another site, setting
                this TXT record will transfer domain ownership away from that
                site and break it. Please exercise caution when setting this
                record.
              </Text>
            </Stack>
          ) : (
            <Text as="p" size="sm" tone="muted">
              A TXT record may be required to verify domain ownership. The exact
              record values will appear here once DNS is configured.
            </Text>
          )}
        </StepCardContent>
      </StepCard>

      {/* Step 3: SSL Certificate */}
      <StepCard variant={steps.certificate}>
        <StepCardHeader>
          <StepCardIndicator step={3} />
          <StepCardTitle>Generate SSL certificate</StepCardTitle>
          <StepCardBadge>Done</StepCardBadge>
        </StepCardHeader>
        <StepCardContent>
          <Text as="p" size="sm" tone="muted">
            Once DNS is configured, we request an SSL certificate for{" "}
            <InlineSnippet>{domain}</InlineSnippet>. This usually takes a few
            minutes; the status updates automatically.
          </Text>
        </StepCardContent>
      </StepCard>

      {status !== "Valid Configuration" ? (
        <DomainTroubleshooting domain={domain} />
      ) : null}
    </Stack>
  );
}
