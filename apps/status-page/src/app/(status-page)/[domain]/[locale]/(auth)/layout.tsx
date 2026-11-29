import { Suspense } from "react";

import {
  AuthMain,
  AuthShell,
} from "../../../../../components/content/layout/page-shell";
import { Footer } from "../../../../../components/nav/footer";
import { getQueryClient, trpc } from "../../../../../lib/trpc/server";

export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ domain: string }>;
}) {
  const queryClient = getQueryClient();
  const { domain } = await params;
  await queryClient.prefetchQuery(
    trpc.statusPage.get.queryOptions({ slug: domain }),
  );

  return (
    <Suspense>
      <AuthShell>
        <AuthMain>{children}</AuthMain>
        <Footer />
      </AuthShell>
    </Suspense>
  );
}
