"use client";

import { Webhook } from "@openstatus/icons";
import { useQuery } from "@tanstack/react-query";

import { FormCardGroup } from "@/components/content/form/card";
import {
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { FormWebhookEndpoints } from "@/components/forms/settings/form-webhook-endpoints";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());

  if (!workspace) return null;

  return (
    <SectionGroup>
      <Section id="webhooks">
        <SectionHeader>
          <SectionTitle>Webhooks</SectionTitle>
          <SectionDescription>
            Get a signed POST request when a status report, incident, monitor or
            another resource is created, updated or deleted.
          </SectionDescription>
        </SectionHeader>
        {workspace.features.includes("webhook-events") ? (
          <FormCardGroup>
            <FormWebhookEndpoints />
          </FormCardGroup>
        ) : (
          <WebhooksUnavailable />
        )}
      </Section>
    </SectionGroup>
  );
}

export function WebhooksUnavailable() {
  return (
    <EmptyStateContainer>
      <EmptyStateMedia>
        <Webhook />
      </EmptyStateMedia>
      <EmptyStateTitle>Webhooks are not available yet</EmptyStateTitle>
      <EmptyStateDescription>
        Webhook events are rolling out to workspaces gradually. This workspace
        does not have them yet.
      </EmptyStateDescription>
    </EmptyStateContainer>
  );
}
