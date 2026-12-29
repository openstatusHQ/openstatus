import { OpenPanelComponent } from "@openpanel/nextjs";
import { Toaster } from "@openstatus/ui/components/ui/sonner";

import "./globals.css";
import { cn } from "@openstatus/ui/lib/utils";
import type { Metadata } from "next";
import { SessionProvider } from "next-auth/react";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import LocalFont from "next/font/local";
import { headers } from "next/headers";
import { NuqsAdapter } from "nuqs/adapters/next/app";

import { TailwindIndicator } from "@/components/common/tailwind-indicator";
import { ThemeProvider } from "@/components/theme-provider";
import { ScrollToHash } from "@/hooks/use-scroll-to-hash";
import { auth } from "@/lib/auth";
import { MOBILE_OAUTH_CALLBACK_REQUEST_HEADER } from "@/lib/mobile-oauth-callback";
import { SentryUser } from "@/lib/sentry/sentry-user";
import { TRPCReactProvider } from "@/lib/trpc/client";

import { ogMetadata, twitterMetadata } from "./metadata";
import { defaultMetadata } from "./metadata";

const cal = LocalFont({
  src: "../../public/fonts/CalSans-SemiBold.ttf",
  variable: "--font-cal-sans",
});

const commitMono = LocalFont({
  src: [
    {
      path: "../../public/fonts/CommitMono-400-Regular.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../public/fonts/CommitMono-400-Italic.woff2",
      weight: "400",
      style: "italic",
    },
    {
      path: "../../public/fonts/CommitMono-700-Regular.woff2",
      weight: "700",
      style: "normal",
    },
    {
      path: "../../public/fonts/CommitMono-700-Italic.woff2",
      weight: "700",
      style: "italic",
    },
  ],
  variable: "--font-commit-mono",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  ...defaultMetadata,
  twitter: {
    ...twitterMetadata,
  },
  openGraph: {
    ...ogMetadata,
  },
};

// export const dynamic = "error";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [session, requestHeaders] = await Promise.all([auth(), headers()]);
  const isMobileOAuthCallback =
    requestHeaders.get(MOBILE_OAUTH_CALLBACK_REQUEST_HEADER) === "true";

  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={cn(
          geistSans.variable,
          geistMono.variable,
          cal.variable,
          commitMono.variable,
          inter.variable,
          "font-sans antialiased",
        )}
      >
        <SessionProvider session={session}>
          <TRPCReactProvider>
            <NuqsAdapter>
              <ThemeProvider
                attribute="class"
                defaultTheme="system"
                enableSystem
                disableTransitionOnChange
              >
                <SentryUser userId={session?.user?.id} />
                {children}
                <ScrollToHash />
                <TailwindIndicator />
                <Toaster richColors expand />
                {!isMobileOAuthCallback &&
                  process.env.NEXT_PUBLIC_OPENPANEL_CLIENT_ID && (
                    <OpenPanelComponent
                      clientId={process.env.NEXT_PUBLIC_OPENPANEL_CLIENT_ID}
                      profileId={
                        session?.user?.id ? `usr_${session.user.id}` : undefined
                      }
                      globalProperties={{ source: "dashboard" }}
                      trackScreenViews
                      trackOutgoingLinks
                      trackAttributes
                    />
                  )}
              </ThemeProvider>
            </NuqsAdapter>
          </TRPCReactProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
