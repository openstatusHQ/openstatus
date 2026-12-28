import {
  QueryClient,
  defaultShouldDehydrateQuery,
} from "@tanstack/react-query";
import superjson from "superjson";

// /status data comes from snapshots polled every few minutes, so refetching
// within a minute (e.g. on tab refocus) rarely changes anything.
const EXTERNAL_SERVICE_STALE_TIME = 60 * 1000;

export function makeQueryClient() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30 * 1000,
      },
      dehydrate: {
        serializeData: superjson.serialize,
        shouldDehydrateQuery: (query) =>
          defaultShouldDehydrateQuery(query) ||
          query.state.status === "pending",
      },
      hydrate: {
        deserializeData: superjson.deserialize,
      },
    },
  });
  // tRPC keys start with the procedure path, so this prefix covers every
  // externalService query.
  queryClient.setQueryDefaults([["externalService"]], {
    staleTime: EXTERNAL_SERVICE_STALE_TIME,
  });
  return queryClient;
}
