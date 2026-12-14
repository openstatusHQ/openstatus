"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { MAX_ENDPOINTS_PER_WORKSPACE } from "@openstatus/webhook";
import { useQuery } from "@tanstack/react-query";

import { WEBHOOKS_DOCS } from "@/app/(dashboard)/developers/constants";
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
import { CreateWebhookEndpointDialog } from "@/components/forms/webhook-endpoint/dialog";
import { useTRPC } from "@/lib/trpc/client";

export function FormWebhookEndpoints() {
  const trpc = useTRPC();
  const { data: endpoints = [] } = useQuery(
    trpc.webhookEndpoint.list.queryOptions(),
  );
  const limitReached = endpoints.length >= MAX_ENDPOINTS_PER_WORKSPACE;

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
          {limitReached
            ? `You have reached the limit of ${MAX_ENDPOINTS_PER_WORKSPACE} endpoints. `
            : `${endpoints.length} of ${MAX_ENDPOINTS_PER_WORKSPACE} endpoints. `}
          Read how to{" "}
          <Link href={WEBHOOKS_DOCS} rel="noreferrer" target="_blank">
            verify signatures
          </Link>
          .
        </FormCardFooterInfo>
        <CreateWebhookEndpointDialog disabled={limitReached}>
          <Button size="sm" disabled={limitReached}>
            Add endpoint
          </Button>
        </CreateWebhookEndpointDialog>
      </FormCardFooter>
    </FormCard>
  );
}
