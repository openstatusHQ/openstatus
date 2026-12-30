import "@/styles/globals.css";
import { OpenPanelComponent } from "@openpanel/nextjs";
import { Toaster } from "@openstatus/ui/components/ui/sonner";
import type { Metadata } from "next";
import PlausibleProvider from "next-plausible";
import { Inter } from "next/font/google";
import LocalFont from "next/font/local";
import Script from "next/script";
import { NuqsAdapter } from "nuqs/adapters/next/app";

import { Attribution } from "@/components/attribution";
import { TailwindIndicator } from "@/components/common/tailwind-indicator";
import { ThemeProvider } from "@/components/theme-provider";
import { WebMcpProvider } from "@/components/webmcp-provider";
import { env } from "@/env";
import {
  defaultMetadata,
  ogMetadata,
  twitterMetadata,
} from "@/lib/metadata/shared-metadata";
import { TRPCReactProvider } from "@/lib/trpc/client";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

const commitMono = LocalFont({
  src: [
    {
      path: "../public/fonts/CommitMono-400-Regular.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../public/fonts/CommitMono-700-Regular.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-commit-mono",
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

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${
          inter.className
        } ${inter.variable} ${commitMono.variable} antialiased`}
      >
        <PlausibleProvider domain="openstatus.dev">
          <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
            <NuqsAdapter>
              <TRPCReactProvider>{children}</TRPCReactProvider>
              <TailwindIndicator />
              <WebMcpProvider />
              <Attribution />
            </NuqsAdapter>
          </ThemeProvider>
        </PlausibleProvider>
        {env.NEXT_PUBLIC_OPENPANEL_CLIENT_ID && (
          <OpenPanelComponent
            clientId={env.NEXT_PUBLIC_OPENPANEL_CLIENT_ID}
            globalProperties={{ source: "web" }}
            trackScreenViews
            trackOutgoingLinks
            trackAttributes
          />
        )}
        <Toaster
          toastOptions={{
            classNames: {
              toast:
                "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg rounded-none!",
              description: "group-[.toast]:text-muted-foreground",
              actionButton:
                "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground rounded-none!",
              cancelButton:
                "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
              closeButton: "group-[.toast]:text-muted-foreground",
            },
          }}
          icons={{
            success: null,
            error: null,
            warning: null,
            info: null,
            loading: null,
          }}
          richColors
        />
        {process.env.NODE_ENV === "development" ? (
          <Script src="https://ui.sh/ui-picker.js" />
        ) : null}
      </body>
    </html>
  );
}
