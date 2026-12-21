import {
  environmentVariableKeySchema,
  environmentVariableValueSchema,
} from "@openstatus/db/src/schema/environment_variables/validation";
import { z } from "zod";

// Any string: a key that cannot exist reads as missing, not as a validation error.
export const GetEnvironmentVariableInput = z.object({ key: z.string().min(1) });
export type GetEnvironmentVariableInput = z.infer<
  typeof GetEnvironmentVariableInput
>;

export const DeleteEnvironmentVariableInput = GetEnvironmentVariableInput;
export type DeleteEnvironmentVariableInput = z.infer<
  typeof DeleteEnvironmentVariableInput
>;

export const CreateEnvironmentVariableInput = z.object({
  key: environmentVariableKeySchema,
  value: environmentVariableValueSchema,
});
export type CreateEnvironmentVariableInput = z.infer<
  typeof CreateEnvironmentVariableInput
>;

/** The key is immutable: an update replaces the value only. */
export const UpdateEnvironmentVariableInput = z.object({
  key: z.string().min(1),
  value: environmentVariableValueSchema,
});
export type UpdateEnvironmentVariableInput = z.infer<
  typeof UpdateEnvironmentVariableInput
>;
