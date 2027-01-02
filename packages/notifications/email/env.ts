import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

const optionalString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);

export const env = createEnv({
  server: {
    RESEND_API_KEY: optionalString,
    MAILKITE_API_KEY: optionalString,
    EMAIL_PROVIDER: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.enum(["resend", "mailkite"]).optional(),
    ),
  },
  runtimeEnv: {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    MAILKITE_API_KEY: process.env.MAILKITE_API_KEY,
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
  },
  skipValidation: process.env.NODE_ENV === "test",
});
