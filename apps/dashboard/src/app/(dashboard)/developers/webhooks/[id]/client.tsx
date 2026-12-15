"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Inbox, Send } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { EVENT_RETENTION_DAYS } from "@openstatus/webhook";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { Row } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

import { EventTypeBadges } from "@/components/common/badge/event-type-badges";
import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { StatusDot } from "@/components/common/status/dot";
import {
  DetailActions,
  DetailAside,
  DetailContent,
  DetailDescription,
  DetailHeader,
  DetailMain,
  DetailSection,
  DetailSectionCount,
  DetailSectionHeader,
  DetailSectionTitle,
  DetailTitle,
  DetailTitleRow,
} from "@/components/content/detail/detail";
import {
  Property,
  PropertyLabel,
  PropertyList,
  PropertyValue,
} from "@/components/content/detail/property-list";
import {
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { SectionGroup } from "@/components/content/layout/section";
import { columns } from "@/components/data-table/webhook-deliveries/columns";
import { DataTableRowDetails } from "@/components/data-table/webhook-deliveries/data-table-row-details";
import {
  useSendWebhookTestEvent,
  WebhookEndpointActions,
} from "@/components/dropdowns/webhook-endpoint-actions";
import { SigningSecret } from "@/components/forms/webhook-endpoint/signing-secret";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DELIVERIES_PAGE_SIZE, endpointStatus } from "@/data/webhooks.client";
import { formatDate } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";

type Delivery =
  RouterOutputs["webhookEndpoint"]["listDeliveries"]["data"][number];

const PENDING_POLL_MS = 5_000;

export function Client({ id }: { id: number }) {
  const trpc = useTRPC();
  const router = useRouter();
  const { data: endpoint } = useQuery(
    trpc.webhookEndpoint.get.queryOptions({ id }),
  );
  const deliveries = useInfiniteQuery({
    ...trpc.webhookEndpoint.listDeliveries.infiniteQueryOptions(
      { endpointId: id, limit: DELIVERIES_PAGE_SIZE },
      { getNextPageParam: (page) => page?.nextCursor ?? undefined },
    ),
    // the workflow settles deliveries while the page is open
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) =>
        page?.data.some((delivery) => delivery.status === "pending"),
      )
        ? PENDING_POLL_MS
        : false,
  });

  const test = useSendWebhookTestEvent(id);

  const active = endpoint?.status === "active";
  const rowComponent = useCallback(
    ({ row }: { row: Row<Delivery> }) => (
      <DataTableRowDetails row={row.original} endpointActive={active} />
    ),
    [active],
  );

  const canSendTest = active && !test.isPending;

  if (!endpoint) return null;

  const status = endpointStatus(endpoint);
  const rows = deliveries.data?.pages.flatMap((page) => page?.data ?? []) ?? [];

  return (
    <SectionGroup>
      <DetailHeader>
        <DetailTitleRow>
          <DetailTitle>
            {endpoint.description ? (
              endpoint.description
            ) : (
              <Text as="span" font="mono" wrap="break">
                {endpoint.url}
              </Text>
            )}
          </DetailTitle>
          <DetailActions>
            <WebhookEndpointActions
              endpoint={endpoint}
              onDeleted={() => router.push("/developers/webhooks")}
            />
          </DetailActions>
        </DetailTitleRow>
        {endpoint.description ? (
          <DetailDescription>
            <Text as="span" font="mono" wrap="break">
              {endpoint.url}
            </Text>
          </DetailDescription>
        ) : null}
      </DetailHeader>
      <DetailContent>
        <DetailMain>
          <DetailSection id="deliveries">
            <DetailSectionHeader>
              <DetailSectionTitle variant="heading">
                Deliveries
                {deliveries.isSuccess ? (
                  <DetailSectionCount>
                    {deliveries.hasNextPage ? `${rows.length}+` : rows.length}
                  </DetailSectionCount>
                ) : null}
              </DetailSectionTitle>
              <Text tone="muted" size="xs">
                Kept for {EVENT_RETENTION_DAYS} days
              </Text>
            </DetailSectionHeader>
            <DataTable
              columns={columns}
              data={rows}
              // "Load more" pages; the table shows every row it has
              pagination={{ pageIndex: 0, pageSize: Math.max(rows.length, 1) }}
              onRowClick={(row) =>
                row.getCanExpand() ? row.toggleExpanded() : undefined
              }
              rowComponent={rowComponent}
              emptyState={
                <DataTableEmpty>
                  <EmptyStateMedia>
                    <Inbox />
                  </EmptyStateMedia>
                  {deliveries.isError ? (
                    <>
                      <EmptyStateTitle>
                        Deliveries could not be loaded
                      </EmptyStateTitle>
                      <EmptyStateDescription>
                        Try again in a moment.
                      </EmptyStateDescription>
                    </>
                  ) : (
                    <>
                      <EmptyStateTitle>No deliveries yet</EmptyStateTitle>
                      <EmptyStateDescription>
                        Every request sent to this endpoint shows up here. Send
                        a test event to try it.
                      </EmptyStateDescription>
                      {active && deliveries.isSuccess ? (
                        <EmptyStateActions>
                          <Button
                            size="sm"
                            disabled={!canSendTest}
                            onClick={test.send}
                          >
                            <Send />
                            Send test event
                          </Button>
                        </EmptyStateActions>
                      ) : null}
                    </>
                  )}
                </DataTableEmpty>
              }
            />
            {deliveries.hasNextPage ? (
              <Stack direction="row" justify="center">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={deliveries.isFetchingNextPage}
                  onClick={() => deliveries.fetchNextPage()}
                >
                  {deliveries.isFetchingNextPage ? "Loading..." : "Load more"}
                </Button>
              </Stack>
            ) : null}
          </DetailSection>
        </DetailMain>
        <DetailAside>
          <DetailSection id="properties">
            <DetailSectionTitle>Properties</DetailSectionTitle>
            <PropertyList>
              <Property>
                <PropertyLabel>Status</PropertyLabel>
                <PropertyValue>
                  <StatusDot variant={status.variant} />
                  <Text truncate>{status.label}</Text>
                </PropertyValue>
              </Property>
              <Property>
                <PropertyLabel>Created</PropertyLabel>
                <PropertyValue>
                  {endpoint.createdAt ? (
                    <HoverCardTimestamp date={endpoint.createdAt} side="left">
                      <Text>{formatDate(endpoint.createdAt)}</Text>
                    </HoverCardTimestamp>
                  ) : (
                    <Text tone="muted">—</Text>
                  )}
                </PropertyValue>
              </Property>
            </PropertyList>
            {status.hint ? (
              <Text as="p" tone="muted" size="sm">
                {status.hint}
              </Text>
            ) : null}
          </DetailSection>
          <DetailSection id="listening-for">
            <DetailSectionTitle>Listening for</DetailSectionTitle>
            <EventTypeBadges
              types={endpoint.eventTypes}
              max={Number.POSITIVE_INFINITY}
            />
          </DetailSection>
          <DetailSection id="signing-secret">
            <DetailSectionTitle>Signing secret</DetailSectionTitle>
            <SigningSecret endpoint={endpoint} />
          </DetailSection>
        </DetailAside>
      </DetailContent>
    </SectionGroup>
  );
}
