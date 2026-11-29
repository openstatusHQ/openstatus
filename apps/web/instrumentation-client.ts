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

// Replay is a third of the main bundle; fetch it from the Sentry CDN once the
// page is idle so it stays off the critical path.
function loadReplay() {
  Sentry.lazyLoadIntegration("replayIntegration")
    .then((replayIntegration) => {
      Sentry.addIntegration(
        replayIntegration({ maskAllText: true, blockAllMedia: true }),
      );
    })
    .catch(() => {});
}

if (typeof window !== "undefined") {
  const schedule = () =>
    "requestIdleCallback" in window
      ? window.requestIdleCallback(loadReplay, { timeout: 5000 })
      : setTimeout(loadReplay, 3000);
  if (document.readyState === "complete") schedule();
  else window.addEventListener("load", schedule, { once: true });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

export const onRequestError = Sentry.captureRequestError;
