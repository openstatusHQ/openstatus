import { generateThemeStyles } from "@openstatus/theme-store";
import { Text } from "@openstatus/ui/components/custom/text";
import { SidebarInset } from "@openstatus/ui/components/ui/sidebar";
import { Toaster } from "@openstatus/ui/components/ui/sonner";
import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import PlausibleProvider from "next-plausible";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Link } from "../../components/common/link";
import {
  ThemeExplorerFooter,
  ThemeExplorerMain,
  ThemeExplorerProvider,
} from "../../components/content/theme/explorer";
import { SidebarPanelTrigger } from "../../components/content/theme/sidebar-panel";
import { ThemeStyles } from "../../components/content/theme/styles";
import { ThemeBuilderProvider } from "../../components/themes/theme-builder-provider";
import { ThemeProvider } from "../../components/themes/theme-provider";
import { ThemeSidebar } from "../../components/themes/theme-sidebar";
import {
  isCanonicalThemeExplorerHost,
  isThemeExplorerHost,
} from "../../lib/theme-explorer-host";
import { themeExplorerMetadata } from "../metadata";

async function requestHost() {
  const headerStore = await headers();
  return headerStore.get("x-forwarded-host") ?? headerStore.get("host");
}

export async function generateMetadata(): Promise<Metadata> {
  const host = await requestHost();
  // Same gate as the layout: metadata is resolved alongside the render, so the
  // explorer's OG image would otherwise ship with the 404.
  if (!isThemeExplorerHost(host)) notFound();
  return themeExplorerMetadata({
    indexable: isCanonicalThemeExplorerHost(host),
  });
}

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  // `/` is the fallthrough for every host that resolves to no page, so keep the
  // explorer off unknown slugs and unconfigured custom domains.
  if (!isThemeExplorerHost(await requestHost())) notFound();

  const locale = "en";
  const messages = (await import(`../../../messages/${locale}.json`)).default;

  return (
    <PlausibleProvider domain="themes.openstatus.dev">
      <ThemeStyles css={generateThemeStyles()} />
      <NextIntlClientProvider locale={locale} messages={messages}>
        <ThemeProvider attribute="class" enableSystem disableTransitionOnChange>
          <ThemeExplorerProvider>
            <Suspense>
              <ThemeBuilderProvider>
                <SidebarInset>
                  <SidebarPanelTrigger placement="corner" />
                  <ThemeExplorerMain>{children}</ThemeExplorerMain>
                  <ThemeExplorerFooter>
                    <Text as="p">
                      powered by{" "}
                      <Link href="https://openstatus.dev">openstatus</Link>
                    </Text>
                  </ThemeExplorerFooter>
                </SidebarInset>
                <ThemeSidebar />
              </ThemeBuilderProvider>
            </Suspense>
          </ThemeExplorerProvider>
          <Toaster richColors expand />
        </ThemeProvider>
      </NextIntlClientProvider>
    </PlausibleProvider>
  );
}
