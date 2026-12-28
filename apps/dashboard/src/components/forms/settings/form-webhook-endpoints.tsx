"use client";

import { useQuery } from "@tanstack/react-query";

import { WEBHOOKS_DOCS } from "@/app/(dashboard)/developers/constants";
import { CreateButton } from "@/components/common/button/create";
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
import { DataTable } from "@/components/data-table/settings/webhook-endpoint/data-table";
import { CreateWebhookEndpointSheet } from "@/components/forms/webhook-endpoint/sheet";
import { useTRPC } from "@/lib/trpc/client";

export function FormWebhookEndpoints() {
  const trpc = useTRPC();
  const { data: endpoints = [] } = useQuery(
    trpc.webhookEndpoint.list.queryOptions(),
  );
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const max = workspace?.limits["webhook-endpoints"];
  const limitReached = max !== undefined && endpoints.length >= max;

  return (
    <FormCard id="webhook-endpoints">
      <FormCardHeader>
        <FormCardTitle>Endpoints</FormCardTitle>
        <FormCardDescription>
          URLs that receive a signed request for the events they listen for.
        </FormCardDescription>
      </FormCardHeader>
      <FormCardContent>
        <DataTable endpoints={endpoints} />
      </FormCardContent>
      <FormCardFooter>
        <FormCardFooterInfo>
          {max === undefined
            ? null
            : limitReached
              ? `You have reached the limit of ${max} endpoints. `
              : `${endpoints.length} of ${max} endpoints. `}
          Read how to{" "}
          <Link href={WEBHOOKS_DOCS} rel="noreferrer" target="_blank">
            verify signatures
          </Link>
          .
        </FormCardFooterInfo>
        <CreateWebhookEndpointSheet>
          <CreateButton disabled={limitReached}>Create endpoint</CreateButton>
        </CreateWebhookEndpointSheet>
      </FormCardFooter>
    </FormCard>
  );
}
