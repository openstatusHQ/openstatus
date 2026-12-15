import { DropdownMenu } from "@openstatus/ui/components/ui/dropdown-menu";
import Link from "next/link";

import {
  SiteHeader,
  SiteHeaderLink,
  SiteHeaderMenuContent,
  SiteHeaderMenuItem,
  SiteHeaderMenuTrigger,
} from "@/components/content/site/header";
import { headerLinks } from "@/data/content";
import { APP_URL } from "@/lib/metadata/shared-metadata";

import { CmdK } from "./cmdk";
import { LogoWithContextMenu } from "./logo-with-context-menu";
import { withRef } from "./mdx-components/actions";

export function Header() {
  return (
    <SiteHeader>
      <LogoWithContextMenu />
      {headerLinks.map((section, _) => (
        <DropdownMenu key={section.label}>
          <SiteHeaderMenuTrigger>{section.label}</SiteHeaderMenuTrigger>
          <SiteHeaderMenuContent>
            {section.items.map((item) => (
              <SiteHeaderMenuItem key={item.href} asChild>
                <Link href={item.href}>{item.label}</Link>
              </SiteHeaderMenuItem>
            ))}
          </SiteHeaderMenuContent>
        </DropdownMenu>
      ))}
      <SiteHeaderLink href="/docs">Docs</SiteHeaderLink>
      <SiteHeaderLink href="/pricing">Pricing</SiteHeaderLink>
      <CmdK placement="desktop" />
      <SiteHeaderLink
        href={withRef(`${APP_URL}/login`, "header")}
        tone="accent"
      >
        Dashboard
      </SiteHeaderLink>
    </SiteHeader>
  );
}
