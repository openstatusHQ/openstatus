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

import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { StatusDot } from "@/components/common/status/dot";
import {
  DetailActions,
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
  PropertiesInline,
  PropertiesPanel,
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { PropertyList } from "@/components/content/detail/property-list";
import { AppPanel } from "@/components/content/layout/app-panel";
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
  useSetWebhookEndpointStatus,
  WebhookEndpointActions,
} from "@/components/dropdowns/webhook-endpoint-actions";
import {
  RotateSigningSecretDialog,
  SigningSecret,
  useSigningSecret,
} from "@/components/forms/webhook-endpoint/signing-secret";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import {
  DELIVERIES_PAGE_SIZE,
  nextDeliveriesOffset,
  endpointStatus,
  summarizeEventTypes,
} from "@/data/webhooks.client";
import { useHydrated } from "@/hooks/use-hydrated";
import { formatDay } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";

type Delivery =
  RouterOutputs["webhookEndpoint"]["listDeliveries"]["data"][number];

const PENDING_POLL_MS = 5_000;

/** "All events" or `status_report.*` when one label covers them, else a count. */
function eventsSummary(types: readonly string[]) {
  const summary = summarizeEventTypes(types);
  if (summary.length === 1) return summary[0].label;
  return `${types.length} ${types.length === 1 ? "event" : "events"}`;
}

/**
 * An event row's key. The catalog's resource names ("Status report updates")
 * do not fit the label column, and the value already names the resource.
 */
function eventKind(label: string) {
  return label === "All events" || label.endsWith(".*") ? "Events" : "Event";
}

export function Client({ id }: { id: number }) {
  const hydrated = useHydrated();
  const trpc = useTRPC();
  const router = useRouter();
  const { data: endpoint } = useQuery(
    trpc.webhookEndpoint.get.queryOptions({ id }),
  );
  const deliveries = useInfiniteQuery({
    ...trpc.webhookEndpoint.listDeliveries.infiniteQueryOptions(
      { endpointId: id, limit: DELIVERIES_PAGE_SIZE },
      { getNextPageParam: nextDeliveriesOffset },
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
  const secret = useSigningSecret(id);
  const setStatus = useSetWebhookEndpointStatus(id);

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
  // A delivery that lands between two requests shifts every offset by one, so
  // the next page starts with a row the previous one ended on.
  const seen = new Set<number>();
  const rows = (
    deliveries.data?.pages.flatMap((page) => page?.data ?? []) ?? []
  ).filter((row) => !seen.has(row.id) && seen.add(row.id));

  const properties = (
    <>
      <PropertySection label="Properties" note={status.hint}>
        {/* the same switch as Enable/Disable in the "…" menu; the current
            value keeps its reason ("Disabled: failing") */}
        <PropertyItem
          label="Status"
          saving={setStatus.isPending}
          options={[
            { value: "active", label: "Active" },
            { value: "disabled", label: "Disabled" },
          ]}
          value={endpoint.status}
          onValueChange={(value) => {
            if (value === endpoint.status) return;
            if (value === "active" || value === "disabled") {
              setStatus.set(value);
            }
          }}
          renderOption={(option) =>
            option.value === endpoint.status ? (
              <>
                <StatusDot variant={status.variant} />
                {status.label}
              </>
            ) : (
              <>
                <StatusDot
                  variant={option.value === "active" ? "success" : "default"}
                />
                {option.label}
              </>
            )
          }
        />
        {/* the day depends on the browser's timezone */}
        <PropertyItem label="Created" inline="hide" pending={!hydrated}>
          {endpoint.createdAt ? (
            <HoverCardTimestamp date={endpoint.createdAt} side="left">
              <Text>{formatDay(endpoint.createdAt)}</Text>
            </HoverCardTimestamp>
          ) : null}
        </PropertyItem>
      </PropertySection>
      <PropertySection
        label="Listening for"
        count={endpoint.eventTypes.length}
        summary={eventsSummary(endpoint.eventTypes)}
      >
        <PropertyList>
          {summarizeEventTypes(endpoint.eventTypes).map((item) => (
            <PropertyItem key={item.label} label={eventKind(item.label)}>
              {item.label}
            </PropertyItem>
          ))}
        </PropertyList>
      </PropertySection>
      <SigningSecret state={secret} endpoint={endpoint} />
    </>
  );

  return (
    <>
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
          <PropertiesInline>{properties}</PropertiesInline>
        </DetailHeader>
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
      </SectionGroup>
      <AppPanel view="webhook" title="Properties">
        <PropertiesPanel>{properties}</PropertiesPanel>
      </AppPanel>
      <RotateSigningSecretDialog state={secret} />
    </>
  );
}
