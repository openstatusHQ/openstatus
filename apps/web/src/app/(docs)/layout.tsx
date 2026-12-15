import type { Metadata } from "next";

import { Context7AskNote } from "@/components/content/context7-ask-note";
import { DocsBody, DocsMain } from "@/components/content/docs/page";
import { SiteShell } from "@/components/content/site/shell";
import { agentSearchMeta } from "@/content/agent-search";
import { DocsFooter } from "@/content/docs-footer";
import { DocsHeader } from "@/content/docs-header";
import { DocsMobileNav, DocsSidebar } from "@/content/docs-sidebar";
import { CONTEXT7_ASK_VERIFICATION } from "@/lib/context7-ask";

export const metadata: Metadata = {
  other: {
    ...agentSearchMeta,
    [CONTEXT7_ASK_VERIFICATION.name]: CONTEXT7_ASK_VERIFICATION.content,
  },
};

export default function DocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <Context7AskNote />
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
    </>
  );
}
