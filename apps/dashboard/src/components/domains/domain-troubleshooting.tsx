"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";

import {
  DiagnosticLink,
  InlineSnippet,
  TroubleshootingCard,
  TroubleshootingList,
} from "@/components/content/status-page/domain-setup";

const tools = [
  {
    label: "Let's Debug",
    href: (domain: string) =>
      `https://letsdebug.net/${encodeURIComponent(domain)}`,
    description: "Diagnose Let's Encrypt issuance failures.",
  },
  {
    label: "DNSViz",
    href: (domain: string) =>
      `https://dnsviz.net/d/${encodeURIComponent(domain)}/dnssec/`,
    description: "Visualize DNS and DNSSEC behavior.",
  },
  {
    label: "DNS Checker",
    href: (domain: string) =>
      `https://dnschecker.org/#A/${encodeURIComponent(domain)}`,
    description: "Check global DNS propagation.",
  },
  {
    label: "Google Public DNS",
    href: (domain: string) =>
      `https://dns.google/query?name=${encodeURIComponent(domain)}&rr_type=A`,
    description: "Resolve records from a public resolver.",
  },
] as const;

export function DomainTroubleshooting({ domain }: { domain: string }) {
  return (
    <TroubleshootingCard
      title="Troubleshooting"
      description="If the configuration stays pending or invalid for more than a few minutes, one of these is usually the cause."
    >
      <TroubleshootingList>
        <Text as="li">
          <Text weight="medium">CAA records block Let's Encrypt.</Text> If your
          domain has any <InlineSnippet>CAA</InlineSnippet> records, one of them
          must allow <InlineSnippet>letsencrypt.org</InlineSnippet>. Check with{" "}
          <InlineSnippet>{`dig CAA ${domain}`}</InlineSnippet>.
        </Text>
        <Text as="li">
          <Text weight="medium">
            Stale <InlineSnippet>_acme-challenge</InlineSnippet> record.
          </Text>{" "}
          A leftover TXT record from a previous provider can block issuance.
          Check with{" "}
          <InlineSnippet>{`dig TXT _acme-challenge.${domain}`}</InlineSnippet>.
        </Text>
        <Text as="li">
          <Text weight="medium">
            <InlineSnippet>AAAA</InlineSnippet> record pointing elsewhere.
          </Text>{" "}
          IPv6 is not supported for custom domains; remove any{" "}
          <InlineSnippet>AAAA</InlineSnippet> records on the domain.
        </Text>
        <Text as="li">
          <Text weight="medium">
            DNS scripting or proxying interferes with the challenge.
          </Text>{" "}
          Features like Bunny DNS scripts or Cloudflare's orange-cloud proxy can
          return different answers to the certificate authority than to your
          browser. Disable them for the record and retry.
        </Text>
        <Text as="li">
          <Text weight="medium">CNAME copied incorrectly.</Text> Don't include
          the domain in the <InlineSnippet>Name</InlineSnippet> field, and keep
          the trailing dot in the value if your provider requires it.
        </Text>
        <Text as="li">
          <Text weight="medium">DNS hasn't propagated yet.</Text> Changes can
          take up to an hour (longer if the previous TTL was high).
        </Text>
      </TroubleshootingList>
      <Stack gap="2">
        <Text as="p" size="sm" weight="medium">
          Run external diagnostics
        </Text>
        <Stack direction="row" wrap gap="2">
          {tools.map((tool) => (
            <DiagnosticLink
              key={tool.label}
              href={tool.href(domain)}
              title={tool.description}
            >
              {tool.label}
            </DiagnosticLink>
          ))}
        </Stack>
      </Stack>
    </TroubleshootingCard>
  );
}
