// No get tool, and no result carries a value: a result lands in the model's context
// and the client's transcript. An agent needs only the key to write {{KEY}}, and a
// write-only secret could not be read back anyway.
import {
  environmentVariableKeySchema,
  environmentVariableValueSchema,
} from "@openstatus/db/src/schema/environment_variables/validation";
import { z } from "zod";

import {
  createEnvironmentVariable,
  listEnvironmentVariables,
  updateEnvironmentVariable,
} from "../environment-variable";
import type { AgentTool } from "./types";

const EnvironmentVariableOutput = z.object({
  key: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

function toOutput(row: {
  key: string;
  createdAt: Date;
  updatedAt: Date;
}): z.infer<typeof EnvironmentVariableOutput> {
  return {
    key: row.key,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Approval cards show the key only; the value is a secret the user already typed.
const VALUE_PLACEHOLDER = "(hidden)";

const ListEnvironmentVariablesInput = z.object({}).strict();

const ListEnvironmentVariablesOutput = z.object({
  items: z.array(EnvironmentVariableOutput),
});

export const listEnvironmentVariablesTool: AgentTool<
  z.infer<typeof ListEnvironmentVariablesInput>,
  z.infer<typeof ListEnvironmentVariablesOutput>
> = {
  name: "list_environment_variables",
  description:
    "List the workspace's environment variables by key, with when each was created and last updated. Values are never returned. A monitor references a variable as {{KEY}} in its URL, header values and body; it is filled in when the check runs. Use create_environment_variable to add a variable or update_environment_variable to replace an existing value.",
  scope: "monitors:read",
  destructive: false,
  inputSchema: ListEnvironmentVariablesInput,
  outputSchema: ListEnvironmentVariablesOutput,
  async run({ ctx }) {
    const rows = await listEnvironmentVariables({ ctx });
    return { items: rows.map(toOutput) };
  },
};

const CreateEnvironmentVariableInput = z
  .object({
    key: environmentVariableKeySchema.describe(
      "A key the workspace has no variable under yet: starts with a letter or an underscore, then letters, digits and underscores.",
    ),
    value: environmentVariableValueSchema.describe(
      "The value, used exactly as given (not trimmed).",
    ),
  })
  .strict();

export const createEnvironmentVariableTool: AgentTool<
  z.infer<typeof CreateEnvironmentVariableInput>,
  z.infer<typeof EnvironmentVariableOutput>
> = {
  name: "create_environment_variable",
  description:
    "Create a workspace environment variable that monitors can reference as {{KEY}} in their URL, header values and body. AUDIT-LOGGED. Fails when the key is taken: call list_environment_variables first, and change an existing value with update_environment_variable. The result carries the key, never the value.",
  scope: "monitors:write",
  destructive: true,
  inputSchema: CreateEnvironmentVariableInput,
  outputSchema: EnvironmentVariableOutput,
  approval: {
    summarize: (input) => ({
      title: `Create the ${input.key} environment variable`,
      lines: [
        { label: "Key", value: input.key },
        { label: "Value", value: VALUE_PLACEHOLDER },
      ],
    }),
    verb: "created",
  },
  async run({ ctx, input }) {
    return toOutput(await createEnvironmentVariable({ ctx, input }));
  },
};

const UpdateEnvironmentVariableInput = z
  .object({
    key: z
      .string()
      .min(1)
      .describe(
        "Key of an existing variable, from list_environment_variables. The key cannot change.",
      ),
    value: environmentVariableValueSchema.describe(
      "The new value, used exactly as given (not trimmed). It replaces the stored one.",
    ),
  })
  .strict();

export const updateEnvironmentVariableTool: AgentTool<
  z.infer<typeof UpdateEnvironmentVariableInput>,
  z.infer<typeof EnvironmentVariableOutput>
> = {
  name: "update_environment_variable",
  description:
    "Replace the value of an existing workspace environment variable. AUDIT-LOGGED; every monitor that references {{KEY}} uses the new value, from cloud checks within about a minute and from private locations within ten minutes. Fails when the workspace has no variable under that key; that is create_environment_variable. The result carries the key, never the value.",
  scope: "monitors:write",
  destructive: true,
  inputSchema: UpdateEnvironmentVariableInput,
  outputSchema: EnvironmentVariableOutput,
  approval: {
    summarize: (input) => ({
      title: `Update the ${input.key} environment variable`,
      lines: [
        { label: "Key", value: input.key },
        { label: "Value", value: VALUE_PLACEHOLDER },
      ],
    }),
    verb: "updated",
  },
  async run({ ctx, input }) {
    return toOutput(await updateEnvironmentVariable({ ctx, input }));
  },
};
