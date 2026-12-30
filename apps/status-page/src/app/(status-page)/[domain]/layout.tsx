import { parsePageConfiguration } from "@openstatus/services/page";
import { generatePageStyles } from "@openstatus/theme-store";
import { Toaster } from "@openstatus/ui/components/ui/sonner";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { defaultMetadata, ogMetadata, twitterMetadata } from "@/app/metadata";
import { ThemeStyles } from "@/components/content/theme/styles";
import { PasswordWrapper } from "@/components/password-wrapper";
import {
  FloatingButton,
  StatusPageProvider,
} from "@/components/status-page/floating-button";
import { FloatingTheme } from "@/components/status-page/floating-theme";
import { ThemeProvider } from "@/components/themes/theme-provider";
import { statusPageAlternates } from "@/lib/alternates";
import { getQueryClient, HydrateClient, trpc } from "@/lib/trpc/server";

// Canonical schema — guarantees concrete enum output (never null/undefined).

export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ domain: string }>;
}) {
  const queryClient = getQueryClient();
  const { domain } = await params;
  const page = await queryClient.fetchQuery(
    trpc.statusPage.get.queryOptions({ slug: domain }),
  );

  if (!page) return notFound();

  // Falls back to defaults so a stale stored config can't crash the layout.
  const cfg = parsePageConfiguration(page?.configuration);

  return (
    <HydrateClient>
      <ThemeStyles
        // custom theme vars (already plan-gated + validated server-side) are
        // merged over the selected theme: custom-theme > theme
        css={generatePageStyles({
          themeKey: cfg.theme,
          customTheme: page.customTheme,
        })}
      />
      <ThemeProvider
        attribute="class"
        defaultTheme={page?.forceTheme ?? "system"}
        enableSystem
        disableTransitionOnChange
      >
        <StatusPageProvider
          defaultBarType={cfg.type}
          defaultCardType={cfg.value}
          defaultShowUptime={cfg.uptime}
          defaultNumberOfDays={cfg.days}
          defaultCommunityTheme={cfg.theme}
          customTheme={page.customTheme}
          timezone={page.defaultTimezone}
        >
          {children}
          <FloatingButton
            pageId={page?.id}
            // NOTE: token to avoid showing the floating button to random users
            // timestamp is our token - it is hard to guess
            token={page?.createdAt?.getTime().toString()}
          />
          <FloatingTheme />
          <Toaster
            toastOptions={{
              classNames: {},
              style: { borderRadius: "var(--radius-lg)" },
            }}
            richColors
            expand
          />
          <PasswordWrapper />
        </StatusPageProvider>
      </ThemeProvider>
    </HydrateClient>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ domain: string }>;
}): Promise<Metadata> {
  const queryClient = getQueryClient();
  const { domain } = await params;
  const page = await queryClient.fetchQuery(
    trpc.statusPage.get.queryOptions({ slug: domain }),
  );

  if (!page) return notFound();

  // Hosted OpenStatus serves this image and cannot see self-hosted data.
  const images =
    process.env.SELF_HOST === "true"
      ? undefined
      : [`/api/og/page?slug=${page.slug}`];

  return {
    ...defaultMetadata,
    title: {
      template: `%s | ${page.title}`,
      default: page?.title,
    },
    description: page?.description,
    robots: page?.allowIndex
      ? { index: true, follow: true }
      : { index: false, follow: false },
    icons: page?.icon?.toLowerCase().endsWith(".svg")
      ? { icon: { url: page.icon, type: "image/svg+xml" } }
      : page?.icon,
    alternates: statusPageAlternates({
      slug: page.slug,
      customDomain: page.customDomain,
    }),
    twitter: {
      ...twitterMetadata,
      card: images ? "summary_large_image" : "summary",
      images,
      title: page?.title,
      description: page?.description,
    },
    openGraph: {
      ...ogMetadata,
      images,
      title: page?.title,
      description: page?.description,
    },
  };
}
