import { SiteHeader, SiteHeaderLink } from "@/components/content/site/header";
import { APP_URL } from "@/lib/metadata/shared-metadata";

import { CmdK } from "./cmdk";
import { LogoWithContextMenu } from "./logo-with-context-menu";
import { withRef } from "./mdx-components/actions";

export function DocsHeader() {
  return (
    <SiteHeader columns="5" mono>
      <LogoWithContextMenu />
      <CmdK placement="wide" defaultPage="docs" />
      <SiteHeaderLink
        href={withRef(`${APP_URL}/login`, "docs-header")}
        tone="accent"
      >
        Dashboard
      </SiteHeaderLink>
    </SiteHeader>
  );
}
