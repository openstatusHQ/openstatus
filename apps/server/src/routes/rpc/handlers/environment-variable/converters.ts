import type { EnvironmentVariable } from "@openstatus/proto/environment_variable/v1";

type DBEnvironmentVariable = {
  key: string;
  value: string;
  createdAt: Date;
  updatedAt: Date;
};

export function environmentVariableToProto(
  row: DBEnvironmentVariable,
): EnvironmentVariable {
  return {
    $typeName:
      "openstatus.environment_variable.v1.EnvironmentVariable" as const,
    key: row.key,
    value: row.value,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
