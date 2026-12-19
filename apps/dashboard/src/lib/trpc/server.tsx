import "server-only";
import { createServerHelpers } from "@openstatus/api/src/rsc";

import { auth } from "@/lib/auth";

import { HydrationBoundary } from "./hydration-boundary";
import { makeQueryClient } from "./query-client";

export const {
  trpc,
  getQueryClient,
  HydrateClient,
  prefetch,
  batchPrefetch,
  fetchQueryOrNotFound,
} = createServerHelpers({
  makeQueryClient,
  auth,
  Boundary: HydrationBoundary,
});
