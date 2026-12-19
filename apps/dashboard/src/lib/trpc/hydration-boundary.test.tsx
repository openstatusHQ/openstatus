import {
  QueryClient,
  QueryClientProvider,
  dehydrate,
  useQuery,
} from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";

import { HydrationBoundary } from "./hydration-boundary";

const queryKey = ["monitor"];

function Name() {
  const { data } = useQuery<string>({
    queryKey,
    queryFn: () => new Promise<string>(() => {}),
  });
  return <p>{data ?? "no data"}</p>;
}

function render(client: QueryClient, data: string) {
  const server = new QueryClient();
  server.setQueryData(queryKey, data);
  return renderToString(
    <QueryClientProvider client={client}>
      <HydrationBoundary state={dehydrate(server)}>
        <Name />
      </HydrationBoundary>
    </QueryClientProvider>,
  );
}

test("the first render has data for a query an outer boundary left pending", () => {
  const client = new QueryClient();
  void client.prefetchQuery({
    queryKey,
    queryFn: () => new Promise<string>(() => {}),
  });
  expect(client.getQueryState(queryKey)?.status).toBe("pending");
  expect(render(client, "API")).toContain("API");
});

test("data the client already has is not replaced during render", () => {
  const client = new QueryClient();
  client.setQueryData(queryKey, "edited", { updatedAt: 1 });
  expect(render(client, "API")).toContain("edited");
});
