"use client";

import { useQuery } from "@tanstack/react-query";

import {
  IssuesNow,
  PopularStatus,
  ServiceDirectory,
  StatusHeader,
  useIsStatusLanding,
} from "@/app/(landing)/status/sections";
import {
  StatusPageError,
  StatusSkeleton,
} from "@/components/content/status/directory";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const landing = useIsStatusLanding();
  const { data, isError, refetch } = useQuery(
    trpc.externalService.grid.queryOptions(),
  );
  if (!data && isError) {
    return (
      <StatusPageError onRetry={() => refetch()}>
        The service list could not be loaded.
      </StatusPageError>
    );
  }
  if (!data) return <StatusSkeleton />;
  return (
    <>
      <StatusHeader />
      {landing ? (
        <>
          <IssuesNow />
          <PopularStatus />
        </>
      ) : null}
      <ServiceDirectory />
    </>
  );
}
