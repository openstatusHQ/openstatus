import { DocsBody, DocsMain } from "../../components/content/docs/page";
import { SiteShell } from "../../components/content/site/shell";
import { DocsFooter } from "../../content/docs-footer";
import { DocsHeader } from "../../content/docs-header";
import { DocsMobileNav, DocsSidebar } from "../../content/docs-sidebar";

export default function DocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SiteShell variant="docs">
      <DocsHeader />
      <DocsBody>
        <DocsSidebar />
        <DocsMain>
          <DocsMobileNav />
          {children}
        </DocsMain>
      </DocsBody>
      <DocsFooter />
    </SiteShell>
  );
}
