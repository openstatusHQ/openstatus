import { Suspense } from "react";

import { EmbedShell } from "../../../../../components/content/layout/embed-shell";
import {
  PageMain,
  PageShell,
} from "../../../../../components/content/layout/page-shell";
import { Footer } from "../../../../../components/nav/footer";
import { Header } from "../../../../../components/nav/header";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense>
      <EmbedShell>
        <PageShell>
          <Header />
          <PageMain>{children}</PageMain>
          <Footer />
        </PageShell>
      </EmbedShell>
    </Suspense>
  );
}
