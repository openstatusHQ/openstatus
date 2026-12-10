import {
  getExternalServiceBySlug,
  listExternalServices,
} from "@openstatus/services/external-service";
import {
  getExternalComponentBySlug,
  listExternalComponentsBySlug,
  listRecentlyFetchedServiceIds,
} from "@openstatus/services/external-service-component";
import {
  listExternalIncidentsByComponent,
  listExternalIncidentsByServiceId,
  listExternalIncidentsBySlug,
} from "@openstatus/services/external-service-incident";

import { cachedRead } from "./read-cache";

// User-report counts are not cached: a reporter expects their own report on the refetch.
const TTL = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

// A slug comes from the URL: caching a miss would let anyone write one Redis
// key per made-up slug, so every slug reader below stores hits only.
const found = (result: { service: unknown }) => result.service !== null;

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

export const cachedExternalComponentsBySlug = cachedRead(
  "ext:v1:components",
  (slug: string) => listExternalComponentsBySlug({ slug }),
  TTL,
  { shouldCache: found },
);

export const cachedExternalIncidentsBySlug = cachedRead(
  "ext:v1:incidents",
  (args: { slug: string; limit: number }) => listExternalIncidentsBySlug(args),
  TTL,
  { shouldCache: found },
);

export const cachedExternalIncidentsByComponent = cachedRead(
  "ext:v1:component-incidents",
  (args: {
    externalServiceId: number;
    upstreamComponentId: string;
    limit: number;
  }) => listExternalIncidentsByComponent(args),
  TTL,
);

// Keyed by `days`, not the cutoff: a timestamp in the key would never hit.
// One extra day so an incident starting just before the first bar still buckets.
export const cachedExternalOverlayIncidents = cachedRead(
  "ext:v1:overlay-incidents",
  (args: { externalServiceId: number; days: number }) =>
    listExternalIncidentsByServiceId({
      externalServiceId: args.externalServiceId,
      since: new Date(Date.now() - (args.days + 1) * DAY_MS),
    }),
  TTL,
);

export const cachedRecentlyFetchedServiceIds = cachedRead(
  "ext:v1:recently-fetched-service-ids",
  (_: void) => listRecentlyFetchedServiceIds({}),
  TTL,
);
