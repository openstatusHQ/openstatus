import { SiteHeader, SiteHeaderLink } from "../components/content/site/header";
import { CmdK } from "./cmdk";
import { LogoWithContextMenu } from "./logo-with-context-menu";

export function DocsHeader() {
  return (
    <SiteHeader columns="5" mono>
      <LogoWithContextMenu />
      <CmdK placement="wide" defaultPage="docs" />
      <SiteHeaderLink href="https://app.openstatus.dev/login" tone="accent">
        Dashboard
      </SiteHeaderLink>
    </SiteHeader>
  );
}
