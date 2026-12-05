import { SiteMain, SiteShell } from "@/components/content/site/shell";

import { Footer } from "./footer";
import { Header } from "./header";
import { SubNav } from "./sub-nav";

export function ContentLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteShell>
      <Header />
      <SubNav />
      <SiteMain>{children}</SiteMain>
      <Footer />
    </SiteShell>
  );
}
