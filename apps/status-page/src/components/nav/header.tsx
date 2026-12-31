"use client";

import { Menu, Chat } from "@openstatus/icons";
import { StatusPageGetInTouchIcon } from "@openstatus/ui/components/blocks/status-page-get-in-touch";
import {
  StatusPageHeaderActions,
  StatusPageHeaderBrand,
  StatusPageHeaderBrandButton,
  StatusPageHeaderBrandFallback,
  StatusPageHeaderContent,
  StatusPageHeaderNavItem,
} from "@openstatus/ui/components/blocks/status-page-header";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@openstatus/ui/components/ui/sheet";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useExtracted } from "next-intl";
import NextLink from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useState } from "react";

import { ExternalLink } from "@/components/common/external-link";
import { Link } from "@/components/common/link";
import {
  PageHeader,
  PageHeaderBrandImage,
  PageHeaderNav,
  PageNavMobileHeader,
  PageNavMobileItem,
  PageNavMobileList,
  PageNavMobileTrigger,
} from "@/components/content/layout/page-nav";
import { StatusUpdates } from "@/components/status-page/status-updates";
import { usePathnamePrefix } from "@/hooks/use-pathname-prefix";
import { useTRPC } from "@/lib/trpc/client";

function useNav() {
  const t = useExtracted();
  const pathname = usePathname();
  const prefix = usePathnamePrefix();

  return [
    {
      key: "status",
      label: t("Status"),
      href: `/${prefix}`,
      isActive: pathname === `/${prefix}`,
    },
    {
      key: "events",
      label: t("Events"),
      href: `${prefix ? `/${prefix}` : ""}/events`,
      isActive: pathname.startsWith(`${prefix ? `/${prefix}` : ""}/events`),
    },
    {
      key: "monitors",
      label: t("Monitors"),
      href: `${prefix ? `/${prefix}` : ""}/monitors`,
      isActive: pathname.startsWith(`${prefix ? `/${prefix}` : ""}/monitors`),
    },
  ];
}

export function Header(
  props: Omit<React.ComponentProps<"header">, "className" | "style">,
) {
  const t = useExtracted();
  const trpc = useTRPC();
  const { domain } = useParams<{ domain: string }>();
  const { data: page } = useQuery({
    ...trpc.statusPage.get.queryOptions({ slug: domain }),
  });
  const prefix = usePathnamePrefix();

  const subscribeMutation = useMutation(
    trpc.statusPage.subscribe.mutationOptions({}),
  );

  return (
    <PageHeader {...props}>
      <StatusPageHeaderContent>
        {/* NOTE: same width as the `StatusUpdates` button */}
        <StatusPageHeaderBrand>
          <Stack direction="row" align="center" justify="center">
            <StatusPageHeaderBrandButton>
              <Link
                href={page?.homepageUrl || `/${prefix}`}
                target={page?.homepageUrl ? "_blank" : undefined}
                rel={page?.homepageUrl ? "noreferrer" : undefined}
              >
                {page?.icon ? (
                  <PageHeaderBrandImage
                    src={page.icon}
                    alt={`${page.title} status page`}
                  />
                ) : (
                  // NOTE: show the first two letters of the title and if its multiple words, show the first letter of the first two words
                  <StatusPageHeaderBrandFallback title={page?.title} />
                )}
              </Link>
            </StatusPageHeaderBrandButton>
          </Stack>
        </StatusPageHeaderBrand>
        <NavDesktop />
        <StatusPageHeaderActions>
          {page?.contactUrl ? (
            <StatusPageGetInTouchIcon>
              <ExternalLink href={page.contactUrl}>
                <Chat />
                <Text srOnly>{t("Get in touch")}</Text>
              </ExternalLink>
            </StatusPageGetInTouchIcon>
          ) : null}
          <StatusUpdates
            onSubscribe={async (values) => {
              await subscribeMutation.mutateAsync({ slug: domain, ...values });
            }}
            page={page}
          />
          <NavMobile />
        </StatusPageHeaderActions>
      </StatusPageHeaderContent>
    </PageHeader>
  );
}

function NavDesktop() {
  const nav = useNav();
  return (
    <PageHeaderNav>
      {nav.map((item) => (
        <StatusPageHeaderNavItem key={item.key} isActive={item.isActive}>
          <NextLink href={item.href} prefetch={false}>
            {item.label}
          </NextLink>
        </StatusPageHeaderNavItem>
      ))}
    </PageHeaderNav>
  );
}

function NavMobile() {
  const t = useExtracted();
  const [open, setOpen] = useState(false);
  const nav = useNav();
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <PageNavMobileTrigger>
        <Menu />
      </PageNavMobileTrigger>
      <SheetContent side="top">
        <PageNavMobileHeader>
          <SheetTitle>{t("Menu")}</SheetTitle>
        </PageNavMobileHeader>
        <PageNavMobileList>
          {nav.map((item) => (
            <PageNavMobileItem
              key={item.key}
              active={item.isActive}
              onClick={() => setOpen(false)}
            >
              <NextLink href={item.href} prefetch={false}>
                {item.label}
              </NextLink>
            </PageNavMobileItem>
          ))}
        </PageNavMobileList>
      </SheetContent>
    </Sheet>
  );
}
