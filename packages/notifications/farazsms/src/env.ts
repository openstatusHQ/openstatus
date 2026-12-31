import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  server: {
    FARAZSMS_API_KEY: z.string(),
    FARAZSMS_LINE_NUMBER: z.string(),
    FARAZSMS_API_URL: z.string().url().optional(),
  },
  runtimeEnv: process.env,
  skipValidation: true,
});
