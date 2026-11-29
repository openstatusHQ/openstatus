import {
  SiteFooter,
  SiteFooterBar,
  SiteFooterBarCell,
  SiteFooterBarLink,
} from "../components/content/site/footer";
import { FooterStatus } from "./footer-status";
import { ThemeToggle } from "./theme-toggle";

export function DocsFooter() {
  return (
    <SiteFooter mono>
      <SiteFooterBar>
        <SiteFooterBarLink href="/cal">Talk to the founders</SiteFooterBarLink>
        <SiteFooterBarCell>
          <FooterStatus />
        </SiteFooterBarCell>
        <SiteFooterBarCell wide>
          <ThemeToggle />
        </SiteFooterBarCell>
      </SiteFooterBar>
    </SiteFooter>
  );
}
