"use client";

import {
  ContextMenu,
  ContextMenuTrigger,
} from "@openstatus/ui/components/ui/context-menu";

import { Anchor } from "../components/common/link";
import {
  SiteHeaderLogo,
  SiteHeaderLogoMenu,
  SiteHeaderLogoMenuItem,
} from "../components/content/site/header";

export function LogoWithContextMenu() {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <SiteHeaderLogo />
      </ContextMenuTrigger>
      <SiteHeaderLogoMenu>
        <SiteHeaderLogoMenuItem asChild>
          <Anchor href="/assets/logos/OpenStatus.svg" download="openstatus.svg">
            Download Name SVG
          </Anchor>
        </SiteHeaderLogoMenuItem>
        <SiteHeaderLogoMenuItem asChild>
          <Anchor
            href="/assets/logos/OpenStatus-Logo.svg"
            download="openstatus-logo.svg"
          >
            Download Logo SVG
          </Anchor>
        </SiteHeaderLogoMenuItem>
      </SiteHeaderLogoMenu>
    </ContextMenu>
  );
}
