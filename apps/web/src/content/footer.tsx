import {
  SiteFooter,
  SiteFooterBar,
  SiteFooterBarCell,
  SiteFooterBarLink,
  SiteFooterColumn,
  SiteFooterColumnLink,
  SiteFooterColumns,
} from "../components/content/site/footer";
import { footerLinks } from "../data/content";
import { FooterStatus } from "./footer-status";
import { ThemeToggle } from "./theme-toggle";

export function Footer() {
  return (
    <SiteFooter>
      <SiteFooterColumns>
        {footerLinks.map((section) => (
          <SiteFooterColumn key={section.label} label={section.label}>
            {section.items.map((item) => (
              <SiteFooterColumnLink key={item.href} href={item.href}>
                {item.label}
              </SiteFooterColumnLink>
            ))}
          </SiteFooterColumn>
        ))}
      </SiteFooterColumns>
      <SiteFooterBar attached>
        <SiteFooterBarLink prefetch={false} href="/cal">
          Talk to the founders
        </SiteFooterBarLink>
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
