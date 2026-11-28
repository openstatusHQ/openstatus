// This file configures the initialization of Sentry on the client.
// The config you add here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import { sentryPrivacyDefaults } from "@openstatus/utils/src/sentry";
import * as Sentry from "@sentry/nextjs";

Sentry.init({
  ...sentryPrivacyDefaults,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN_FRONTEND,

  // Adjust this value in production, or use tracesSampler for greater control
  tracesSampleRate: 0.5,

  // Setting this option to true will print useful information to the console while you're setting up Sentry.
  debug: false,

  replaysOnErrorSampleRate: 1.0,

  // This sets the sample rate to be 10%. You may want this to be 100% while
  // in development and sample at a lower rate in production
  replaysSessionSampleRate: 0.1,

  integrations: [Sentry.captureConsoleIntegration({ levels: ["error"] })],
});

// Replay is ~170 KB gzipped; fetch it from Sentry's CDN once the page is idle
// instead of shipping it in every page's critical bundle.
if (typeof window !== "undefined") {
  const loadReplay = () =>
    Sentry.lazyLoadIntegration("replayIntegration")
      .then((replay) =>
        Sentry.addIntegration(
          replay({ maskAllText: true, blockAllMedia: true }),
        ),
      )
      .catch(() => {});
  if ("requestIdleCallback" in window) requestIdleCallback(loadReplay);
  else setTimeout(loadReplay, 2000);
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

export const onRequestError = Sentry.captureRequestError;
