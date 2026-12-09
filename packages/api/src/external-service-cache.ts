import {
  getExternalServiceBySlug,
  listExternalServices,
} from "@openstatus/services/external-service";
import {
  getExternalComponentBySlug,
  listRecentlyFetchedServiceIds,
} from "@openstatus/services/external-service-component";

import { cachedRead } from "./read-cache";

// The catalog changes only through admin edits and the polling cron.
// User-report counts are deliberately not cached: a reporter expects to see
// their own report on the refetch that follows it.
const TTL = 60;

// A slug comes from the URL: caching a miss would let anyone write one Redis
// key per made-up slug.

export const cachedExternalServices = cachedRead(
  "ext:v1:services",
  (_: void) => listExternalServices({}),
  TTL,
);

export const cachedExternalServiceBySlug = cachedRead(
  "ext:v1:service",
  (slug: string) => getExternalServiceBySlug({ slug }),
  TTL,
  { shouldCache: (service) => service !== null },
);

export const cachedExternalComponentBySlug = cachedRead(
  "ext:v1:component",
  (ref: { serviceSlug: string; componentSlug: string }) =>
    getExternalComponentBySlug(ref),
  TTL,
  { shouldCache: ({ service, component }) => !!service && !!component },
);

export const cachedRecentlyFetchedServiceIds = cachedRead(
  "ext:v1:recently-fetched-service-ids",
  (_: void) => listRecentlyFetchedServiceIds({}),
  TTL,
);
