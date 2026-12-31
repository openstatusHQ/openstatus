"use client";

import { ExternalLink, Plug } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import NextLink from "next/link";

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
import {
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { columns } from "@/components/data-table/settings/connected-apps/columns";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { useTRPC } from "@/lib/trpc/client";

/** OAuth grants for MCP clients and OpenStatus On-Call devices. */
export function ConnectedAppsCard() {
  const trpc = useTRPC();
  const query = useQuery(trpc.oauth.listGrants.queryOptions());
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const onCallLive = workspace?.features.includes("alerts") ?? false;
  const grants = query.data ?? [];

  return (
    <FormCard id="connected-apps">
      <FormCardHeader>
        <FormCardTitle>Connected apps</FormCardTitle>
        <FormCardDescription>
          {onCallLive
            ? "Apps and OpenStatus On-Call devices authorized by members with OAuth. Revoking a connection signs it out immediately."
            : "Apps authorized by members with OAuth. Revoking a connection signs it out immediately."}
        </FormCardDescription>
      </FormCardHeader>
      <FormCardContent>
        {query.isPending ? (
          <Text as="p" tone="muted" size="sm">
            Loading connected apps…
          </Text>
        ) : query.isError ? (
          <Text as="p" tone="destructive" size="sm">
            Could not load connected apps. Reload the page to try again.
          </Text>
        ) : (
          <DataTable
            columns={columns}
            data={grants}
            paginationComponent={DataTablePaginationSimple}
            emptyState={
              <DataTableEmpty>
                <EmptyStateMedia>
                  <Plug />
                </EmptyStateMedia>
                <EmptyStateTitle>No connected apps yet</EmptyStateTitle>
                <EmptyStateDescription>
                  {onCallLive
                    ? "MCP clients and OpenStatus On-Call devices appear here after OAuth authorization."
                    : "MCP clients appear here after OAuth authorization."}
                </EmptyStateDescription>
                <EmptyStateActions>
                  <Button size="sm" variant="outline" asChild>
                    <NextLink
                      href="https://docs.openstatus.dev/reference/mcp-server"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink />
                      MCP server docs
                    </NextLink>
                  </Button>
                </EmptyStateActions>
              </DataTableEmpty>
            }
          />
        )}
      </FormCardContent>
      <FormCardFooter justify="start">
        <FormCardFooterInfo>
          Members can revoke their own connections; owners and admins can revoke
          any.{" "}
          <Link
            href="https://docs.openstatus.dev/reference/mcp-server"
            rel="noreferrer"
            target="_blank"
          >
            MCP server docs
          </Link>
          .
        </FormCardFooterInfo>
      </FormCardFooter>
    </FormCard>
  );
}
