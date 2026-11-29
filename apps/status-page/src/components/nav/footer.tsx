"use client";

import { StatusPagePoweredBy } from "@openstatus/ui/components/blocks/status-page-footer";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";

import { Link } from "@/components/common/link";
import {
  PageFooter,
  PageFooterActions,
  PageFooterContent,
  PageFooterTimezone,
} from "@/components/content/layout/page-nav";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { useStatusPage } from "@/components/status-page/floating-button";
import { ThemeSwitcher } from "@/components/themes/theme-switcher";

import { useEmbed } from "../../hooks/use-embed";
import { useTRPC } from "../../lib/trpc/client";

export function Footer(
  props: Omit<React.ComponentProps<"footer">, "className" | "style">,
) {
  const { domain } = useParams<{ domain: string }>();
  const trpc = useTRPC();
  const { data: page, dataUpdatedAt } = useQuery({
    ...trpc.statusPage.get.queryOptions({ slug: domain }),
  });
  const embed = useEmbed();
  // the zone the page's days and timestamps render in, not the viewer's
  const { timezone } = useStatusPage();

  if (!page) return null;

  // Whitelabel pages: hide the footer entirely in embed mode.
  // Non-whitelabel pages: keep the "powered by" attribution visible; right-side controls hidden via CSS.
  if (embed.mode && page.whiteLabel) return null;

  return (
    <PageFooter {...props}>
      <PageFooterContent>
        <Stack>
          {!page.whiteLabel ? (
            <StatusPagePoweredBy>
              <Link
                href={`https://openstatus.dev?utm_medium=status-page&utm_source=${page.slug}`}
                target="_blank"
                rel="noreferrer"
              >
                openstatus.dev
              </Link>
            </StatusPagePoweredBy>
          ) : null}
        </Stack>
        <PageFooterActions>
          <PageFooterTimezone
            date={new Date(dataUpdatedAt)}
            timezone={timezone}
          />
          <LocaleSwitcher
            pageLocales={page.locales}
            pageDefaultLocale={page.defaultLocale}
          />
          <ThemeSwitcher />
        </PageFooterActions>
      </PageFooterContent>
    </PageFooter>
  );
}
