"use client";

import { StatusPage } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { PlaceholderPicker } from "@/components/common/picker/placeholder-picker";
import {
  EmptyStateActions,
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { getPageUrl } from "@/data/status-pages.client";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const {
    data: statusPages,
    errorUpdateCount,
    isFetching,
    refetch,
  } = useQuery(trpc.page.list.queryOptions());

  return (
    <PlaceholderPicker
      id="choose-status-page"
      title="Choose a status page"
      description="This link works for any status page. Pick the one to open."
      // A retry after a failed first load resets `isError`; the error count
      // doesn't, so the error card stays up while the retry runs.
      error={!statusPages && errorUpdateCount > 0}
      retrying={isFetching}
      onRetry={() => void refetch()}
      items={statusPages?.map((page) => ({
        id: page.id,
        name: page.title,
        description: getPageUrl(page).replace("https://", ""),
      }))}
      empty={
        <EmptyStateContainer>
          <EmptyStateMedia>
            <StatusPage />
          </EmptyStateMedia>
          <EmptyStateTitle>No status pages yet</EmptyStateTitle>
          <EmptyStateDescription>
            Create a status page first, then open the link again.
          </EmptyStateDescription>
          <EmptyStateActions>
            <Button size="sm" asChild>
              <Link href="/status-pages/create">Create status page</Link>
            </Button>
          </EmptyStateActions>
        </EmptyStateContainer>
      }
    />
  );
}
