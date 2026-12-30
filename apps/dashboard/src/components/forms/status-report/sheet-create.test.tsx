import type { AppRouter } from "@openstatus/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient, httpLink } from "@trpc/client";
import { renderToString } from "react-dom/server";
import superjson from "superjson";
import { expect, test } from "vitest";

import { TRPCProvider } from "@/lib/trpc/client";

import { FormSheetStatusReportCreate } from "./sheet-create";

function reportListEnabled(open: boolean) {
  const queryClient = new QueryClient();
  const trpcClient = createTRPCClient<AppRouter>({
    links: [httpLink({ url: "http://localhost", transformer: superjson })],
  });
  renderToString(
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <FormSheetStatusReportCreate open={open} />
      </TRPCProvider>
    </QueryClientProvider>,
  );
  const query = queryClient
    .getQueryCache()
    .find({ queryKey: [["statusReport", "list"]], exact: false });
  return (query?.options as { enabled?: boolean } | undefined)?.enabled;
}

test("loads the status reports only once the sheet is open", () => {
  expect(reportListEnabled(false)).toBe(false);
  expect(reportListEnabled(true)).toBe(true);
});
