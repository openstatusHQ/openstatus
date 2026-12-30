import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.string().prefault("development"),
  PORT: z.coerce.number().prefault(3000),
  GCP_PROJECT_ID: z.string().prefault(""),
  GCP_CLIENT_EMAIL: z.string().prefault(""),
  GCP_PRIVATE_KEY: z.string().prefault(""),
  GCP_LOCATION: z.string().prefault("europe-west1"),
  CRON_SECRET: z.string().prefault(""),
  SITE_URL: z.string().prefault("http://localhost:3000"),
  // a malformed value falls back like an empty one instead of failing boot
  DASHBOARD_URL: z
    .union([z.url(), z.literal("")])
    .catch("")
    .prefault(""),
  DATABASE_URL: z.string().prefault("http://localhost:8080"),
  DATABASE_AUTH_TOKEN: z.string().prefault(""),
  RESEND_API_KEY: z.string().prefault(""),
  TINY_BIRD_API_KEY: z.string().prefault(""),
  TINYBIRD_URL: z.string().prefault("https://api.tinybird.co"),
  TINYBIRD_NOOP: z.stringbool().catch(false),
  TWILLIO_AUTH_TOKEN: z.string().prefault(""),
  TWILLIO_ACCOUNT_ID: z.string().prefault(""),
  SENTRY_DSN: z.string().prefault(""),
  AXIOM_TOKEN: z.string().prefault(""),
  AXIOM_DATASET: z.string().prefault(""),
  STALE_CHECK_MS: z.coerce.number().prefault(600_000),
  OUTBOX_DEADLINE_MS: z.coerce.number().prefault(300_000),
  NOTIFICATION_TIMEOUT_MS: z.coerce.number().prefault(10_000),
  // The status-page project's domains, for the custom-domain reconnect. Empty
  // values make each reconnect fail and retry, then dead-letter.
  VERCEL_AUTH_BEARER_TOKEN: z.string().prefault(""),
  PROJECT_ID_VERCEL: z.string().prefault(""),
  TEAM_ID_VERCEL: z.string().prefault(""),
});

export type WorkflowsEnv = z.infer<typeof envSchema>;

let cachedEnv: WorkflowsEnv | null = null;

export const env = (): WorkflowsEnv => {
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
};
