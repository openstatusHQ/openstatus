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

  integrations: [Sentry.captureConsoleIntegration({ levels: ["error"] })],
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

export const onRequestError = Sentry.captureRequestError;
