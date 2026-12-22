"use client";

import {
  type DehydratedState,
  HydrationBoundary as QueryHydrationBoundary,
  hydrate,
  useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";

/**
 * React Query applies data for a known query after the first render. An outer
 * layout can hand a query over while it is pending, so fill those before the
 * children render: otherwise server and client disagree.
 */
export function HydrationBoundary({
  state,
  children,
}: {
  state: DehydratedState;
  children?: ReactNode;
}) {
  const client = useQueryClient();

  useMemo(() => {
    const cache = client.getQueryCache();
    const queries = state.queries.filter(
      (query) =>
        query.state.data !== undefined &&
        cache.get(query.queryHash)?.state.status === "pending",
    );
    if (queries.length > 0) hydrate(client, { queries });
  }, [client, state]);

  return (
    <QueryHydrationBoundary state={state}>{children}</QueryHydrationBoundary>
  );
}
