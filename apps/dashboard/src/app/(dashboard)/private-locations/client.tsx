"use client";
import type { RouterOutputs } from "@openstatus/api";
import { ExternalLink, Globe, Lock } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import NextLink from "next/link";
import { useState } from "react";

import { Link } from "@/components/common/link/link";
import {
  BillingOverlay,
  BillingOverlayButton,
  BillingOverlayContainer,
  BillingOverlayContent,
  BillingOverlayDescription,
} from "@/components/content/billing/overlay";
import {
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionHeaderRow,
  SectionTitle,
  SectionHeaderActions,
} from "@/components/content/layout/section";
import { columns } from "@/components/data-table/private-locations/columns";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { FormSheetPrivateLocationCreate } from "@/components/forms/private-location/sheet-create";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { useTRPC } from "@/lib/trpc/client";

type PrivateLocation = RouterOutputs["privateLocation"]["list"][number];

// safe because: the table reads no other field of a monitor
const exampleMonitor = (id: number, name: string) =>
  ({ id, name, active: true }) as PrivateLocation["monitors"][number];

/** One row per state behind the paywall; "Online" needs a recent `lastSeenAt`. */
function getExamples(): PrivateLocation[] {
  const now = Date.now();
  const base = {
    token: "my-secret-token",
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    workspaceId: 1,
    privateLocationToMonitors: [],
  };
  return [
    {
      ...base,
      id: 1,
      name: "Frankfurt datacenter",
      status: "active",
      metadata: { env: "production", host: "fra-01" },
      lastSeenAt: new Date(now - 20 * 1000),
      monitors: [
        exampleMonitor(1, "Internal API"),
        exampleMonitor(2, "Postgres"),
      ],
    },
    {
      ...base,
      id: 2,
      name: "Staging cluster",
      status: "error",
      metadata: { env: "staging" },
      lastSeenAt: new Date(now - 3 * 60 * 60 * 1000),
      monitors: [exampleMonitor(3, "Staging API")],
    },
    {
      ...base,
      id: 3,
      name: "Berlin office",
      status: "active",
      metadata: { env: "office" },
      lastSeenAt: new Date(now - 60 * 1000),
      monitors: [],
    },
    {
      ...base,
      id: 4,
      name: "Home lab",
      status: "error",
      metadata: null,
      lastSeenAt: null,
      monitors: [],
    },
  ];
}

export function Client() {
  const trpc = useTRPC();
  const [openDialog, setOpenDialog] = useState(false);
  const [examples] = useState(getExamples);
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: privateLocations } = useQuery(
    trpc.privateLocation.list.queryOptions(),
  );

  if (!privateLocations || !workspace) return null;

  const locked = workspace.limits["private-locations"] === false;

  return (
    <SectionGroup>
      <SectionHeaderRow>
        <SectionHeader>
          <SectionTitle>Private locations</SectionTitle>
          <SectionDescription>
            Create and manage your private locations.
          </SectionDescription>
        </SectionHeader>
        <SectionHeaderActions>
          {locked ? (
            <Button
              data-section="action"
              data-track="paywall_viewed"
              data-limit="private-locations"
              size="sm"
              onClick={() => setOpenDialog(true)}
            >
              <Lock />
              Create private location
            </Button>
          ) : privateLocations.length ? (
            // while the list is empty its empty state carries the action
            <FormSheetPrivateLocationCreate>
              <Button data-section="action" size="sm">
                Create private location
              </Button>
            </FormSheetPrivateLocationCreate>
          ) : null}
        </SectionHeaderActions>
      </SectionHeaderRow>
      <Section id="private-locations-table">
        {locked ? (
          <BillingOverlayContainer>
            <BillingOverlayContent>
              <DataTable
                paginationComponent={DataTablePaginationSimple}
                columns={columns}
                // twice, so the overlay's fade leaves the first few readable
                data={[...examples, ...examples]}
              />
            </BillingOverlayContent>
            <BillingOverlay>
              <BillingOverlayButton
                data-track="paywall_viewed"
                data-limit="private-locations"
                onClick={() => setOpenDialog(true)}
              >
                <Lock />
                Upgrade
              </BillingOverlayButton>
              <BillingOverlayDescription>
                Create private locations to monitor your internal services.{" "}
                <Link
                  href="https://www.openstatus.dev/docs/guides/how-to-create-private-location/"
                  rel="noreferrer"
                  target="_blank"
                >
                  Learn more
                </Link>
                .
              </BillingOverlayDescription>
            </BillingOverlay>
            <UpgradeDialog
              open={openDialog}
              onOpenChange={setOpenDialog}
              limit="private-locations"
            />
          </BillingOverlayContainer>
        ) : (
          <DataTable
            paginationComponent={DataTablePaginationSimple}
            columns={columns}
            data={privateLocations}
            emptyState={
              <DataTableEmpty>
                <EmptyStateMedia>
                  <Globe />
                </EmptyStateMedia>
                <EmptyStateTitle>No private locations</EmptyStateTitle>
                <EmptyStateDescription>
                  Run the checker inside your own network to monitor services
                  the public internet cannot reach. Create one, then start the
                  checker with its token.
                </EmptyStateDescription>
                <EmptyStateActions>
                  <FormSheetPrivateLocationCreate>
                    <Button size="sm">Create private location</Button>
                  </FormSheetPrivateLocationCreate>
                  <Button size="sm" variant="outline" asChild>
                    <NextLink
                      href="https://www.openstatus.dev/docs/guides/how-to-create-private-location/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink />
                      Read the setup guide
                    </NextLink>
                  </Button>
                </EmptyStateActions>
              </DataTableEmpty>
            }
          />
        )}
      </Section>
    </SectionGroup>
  );
}
