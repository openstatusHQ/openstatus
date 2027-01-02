import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";
import "@openstatus/analytics/env";
import "@openstatus/db/env.mjs";

export const env = createEnv({
  server: {
    TINY_BIRD_API_KEY: z.string().min(1),
    TINYBIRD_URL: z.string().default("https://api.tinybird.co"),
    TINYBIRD_NOOP: z.stringbool().catch(false),
    RESEND_API_KEY: z.string().min(1).optional(),
    MAILKITE_API_KEY: z.string().min(1).optional(),
    EMAIL_PROVIDER: z.enum(["resend", "mailkite"]).optional(),
    EMAIL_FROM: z.string().optional(),
    STRIPE_WEBHOOK_SECRET_KEY: z.string(),
    UNKEY_TOKEN: z.string(),
    UNKEY_API_ID: z.string(),
    CRON_SECRET: z.string(),
    GCP_CHECKER_URL: z.url().optional(),
    PAGERDUTY_APP_ID: z.string().optional(),
    SLACK_FEEDBACK_WEBHOOK_URL: z.string().optional(),
  },
  client: {
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string(),
    NEXT_PUBLIC_URL: z.string(),
    NEXT_PUBLIC_SENTRY_DSN: z.string(),
    NEXT_PUBLIC_OPENPANEL_CLIENT_ID: z.string(),
  },
  runtimeEnv: {
    NEXT_PUBLIC_OPENPANEL_CLIENT_ID:
      process.env.NEXT_PUBLIC_OPENPANEL_CLIENT_ID,
    TINY_BIRD_API_KEY: process.env.TINY_BIRD_API_KEY,
    TINYBIRD_URL: process.env.TINYBIRD_URL,
    TINYBIRD_NOOP: process.env.TINYBIRD_NOOP,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    MAILKITE_API_KEY: process.env.MAILKITE_API_KEY,
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
    EMAIL_FROM: process.env.EMAIL_FROM,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    STRIPE_WEBHOOK_SECRET_KEY: process.env.STRIPE_WEBHOOK_SECRET_KEY,
    NEXT_PUBLIC_URL: process.env.NEXT_PUBLIC_URL,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    UNKEY_TOKEN: process.env.UNKEY_TOKEN,
    UNKEY_API_ID: process.env.UNKEY_API_ID,
    CRON_SECRET: process.env.CRON_SECRET,
    GCP_CHECKER_URL: process.env.GCP_CHECKER_URL,
    PAGERDUTY_APP_ID: process.env.PAGERDUTY_APP_ID,
    SLACK_FEEDBACK_WEBHOOK_URL: process.env.SLACK_FEEDBACK_WEBHOOK_URL,
  },
  skipValidation: true,
});
