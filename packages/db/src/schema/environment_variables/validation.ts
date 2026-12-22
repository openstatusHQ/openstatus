import { createSelectSchema } from "drizzle-zod";
import { z } from "zod";

import {
  ENVIRONMENT_VARIABLE_KEY,
  ENVIRONMENT_VARIABLE_KEY_MAX_CHARS,
  ENVIRONMENT_VARIABLE_VALUE_MAX_CHARS,
} from "./constants";
import { environmentVariable } from "./environment_variable";

export const environmentVariableKeySchema = z
  .string()
  .max(ENVIRONMENT_VARIABLE_KEY_MAX_CHARS)
  .regex(
    ENVIRONMENT_VARIABLE_KEY,
    "A key starts with a letter or an underscore and uses letters, digits and underscores.",
  );

// Not trimmed: the value is inserted into the request exactly as stored.
export const environmentVariableValueSchema = z
  .string()
  .min(1, "A value cannot be empty.")
  .max(ENVIRONMENT_VARIABLE_VALUE_MAX_CHARS);

export const selectEnvironmentVariableSchema =
  createSelectSchema(environmentVariable);

export type EnvironmentVariable = z.infer<
  typeof selectEnvironmentVariableSchema
>;
