import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

import {
  MOBILE_OAUTH_CALLBACK_HEADERS,
  MOBILE_OAUTH_CALLBACK_PATH,
} from "./src/lib/mobile-oauth-callback";

// ICON_SET=nucleo swaps the icon set at resolution time (see packages/icons)
const useNucleoIcons = process.env.ICON_SET === "nucleo";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: MOBILE_OAUTH_CALLBACK_PATH,
        headers: MOBILE_OAUTH_CALLBACK_HEADERS,
      },
    ];
  },
  output: process.env.SELF_HOST === "true" ? "standalone" : undefined,
  // the share image routes read their two fonts from disk at run time; name
  // them so the deployed functions carry exactly those files
  outputFileTracingIncludes: {
    "/api/share/**": [
      "./public/fonts/Geist-Regular.ttf",
      "./public/fonts/CommitMono-400-Regular.otf",
    ],
  },
  experimental: {
    // barrel-optimize only when unaliased — the rewrite would bypass the nucleo alias
    optimizePackageImports: useNucleoIcons ? [] : ["@openstatus/icons"],
    // dashboard routes are dynamic (auth/cookies); default dynamic staleTime of 0
    // discards prefetched entries on navigation, so keep them 30s to make prefetch pay off
    staleTimes: {
      dynamic: 30,
    },
  },
  turbopack: useNucleoIcons
    ? { resolveAlias: { "@openstatus/icons": "@openstatus/icons/nucleo" } }
    : undefined,
  webpack: (config) => {
    if (useNucleoIcons) {
      config.resolve.alias["@openstatus/icons$"] = "@openstatus/icons/nucleo";
    }
    return config;
  },
  images: {
    remotePatterns: [
      new URL("https://openstatus.dev/**"),
      new URL("https://**.public.blob.vercel-storage.com/**"),
      new URL("https://www.openstatus.dev/**"),
    ],
  },
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
  // moved routes — keep old links working
  async redirects() {
    return [
      {
        source: "/",
        destination: "/overview",
        permanent: false,
      },
      {
        source: "/settings/private-locations",
        destination: "/private-locations",
        permanent: true,
      },
      {
        source: "/agents/cli",
        destination: "/developers/cli",
        permanent: true,
      },
      {
        source: "/cli",
        destination: "/developers/cli",
        permanent: true,
      },
      {
        source: "/audit-logs",
        destination: "/settings/audit-logs",
        permanent: false,
      },
      {
        source: "/monitors/:id/incidents",
        destination: "/monitors/:id/outages",
        permanent: false,
      },
      {
        source: "/monitors/:id/downtime",
        destination: "/monitors/:id/outages",
        permanent: false,
      },
      {
        source: "/monitors/:id/uptime",
        destination: "/monitors/:id/history",
        permanent: false,
      },
      // browsers cached the earlier permanent redirects to /report, so it
      // stays a target; /status-pages/:id/report redirects on the client for the same reason
      {
        source: "/monitors/:id/report",
        destination: "/monitors/:id/history",
        permanent: false,
      },
    ];
  },
};

// For detailed options, refer to the official documentation:
// - Webpack plugin options: https://github.com/getsentry/sentry-webpack-plugin#options
// - Next.js Sentry setup guide: https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/
const sentryConfig = {
  // Prevent log output unless running in a CI environment (helps reduce noise in logs)
  silent: !process.env.CI,
  org: "openstatus",
  project: "openstatus",
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Upload a larger set of source maps for improved stack trace accuracy (increases build time)
  widenClientFileUpload: true,

  // Tree-shake Sentry logger statements to reduce bundle size
  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
};

export default withSentryConfig(nextConfig, sentryConfig);
