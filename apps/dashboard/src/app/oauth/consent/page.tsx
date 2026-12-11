import { TRPCError } from "@trpc/server";
import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";

import {
  AuthPanel,
  AuthPanelDescription,
  AuthPanelTitle,
} from "@/components/content/layout/auth-panel";
import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Client } from "./client";
import { searchParamsCache } from "./search-params";

export const metadata: Metadata = {
  title: "Authorize",
  robots: { index: false, follow: false },
};

function Unavailable() {
  return (
    <AuthPanel align="center">
      <AuthPanelTitle>Start again</AuthPanelTitle>
      <AuthPanelDescription>
        This authorization request has expired or was already answered. Go back
        to your client and connect again.
      </AuthPanelDescription>
    </AuthPanel>
  );
}

export default async function Page(props: {
  searchParams: Promise<SearchParams>;
}) {
  const { session } = searchParamsCache.parse(await props.searchParams);
  if (!session) return <Unavailable />;

  // Blocking fetch: an expired or decided session renders server-side.
  // Anything else (auth, internal) is a real failure and must surface.
  const queryClient = getQueryClient();
  try {
    await queryClient.fetchQuery(
      trpc.oauth.getSession.queryOptions({ id: session }),
    );
  } catch (error) {
    if (
      error instanceof TRPCError &&
      (error.code === "NOT_FOUND" || error.code === "PRECONDITION_FAILED")
    ) {
      return <Unavailable />;
    }
    throw error;
  }

  return (
    <HydrateClient>
      <Client />
    </HydrateClient>
  );
}
