import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

import { resolveEmailProviderConfig } from "./provider-config";

/**
 * `NODE_ENV` is read through this alias rather than as a literal
 * `process.env.NODE_ENV` member access, which some bundlers fold into a
 * build-time string; the alias keeps it a runtime value.
 */
const processEnv: Record<string, string | undefined> = process.env;

const optionalString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);

const optionalProvider = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.enum(["resend", "mailkite"]).optional(),
);

export const env = createEnv({
  server: {
    RESEND_API_KEY: optionalString,
    MAILKITE_API_KEY: optionalString,
    EMAIL_PROVIDER: optionalProvider,
    EMAIL_FROM: optionalString,
    NODE_ENV: z.string().prefault("development"),
  },
  runtimeEnv: {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    MAILKITE_API_KEY: process.env.MAILKITE_API_KEY,
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
    EMAIL_FROM: process.env.EMAIL_FROM,
    NODE_ENV: processEnv.NODE_ENV,
  },
});

// Fail at module load with the provider error instead of an opaque SDK error.
resolveEmailProviderConfig(env);
