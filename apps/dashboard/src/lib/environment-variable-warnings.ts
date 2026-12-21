import { unknownVariables, unsafeHeaderVariables } from "@openstatus/utils";

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type MonitorVariableFields = {
  type?: string;
  method?: string;
  url?: string;
  headers?: { key: string; value: string }[];
  body?: string;
};

export type MonitorVariableWarnings = {
  /** Referenced keys the workspace does not have: sent as written. */
  unknown: string[];
  /** Referenced in a header value whose value holds a control character (a line break): left as written there. */
  unsafeHeader: string[];
};

/**
 * What the monitor form warns about, from the fields its type renders. Empty
 * while the workspace's variables are still loading, so nothing flashes.
 */
export function monitorVariableWarnings(
  fields: MonitorVariableFields,
  variables: ReadonlyArray<{ key: string; value: string }> | undefined,
): MonitorVariableWarnings {
  if (!variables || !fields.type || fields.type === "heartbeat") {
    return { unknown: [], unsafeHeader: [] };
  }
  const withHeaders = fields.type === "http" || fields.type === "grpc";
  const headerValues = withHeaders
    ? (fields.headers ?? []).map((header) => header.value)
    : [];
  const body =
    fields.type === "http" && BODY_METHODS.has(fields.method ?? "")
      ? fields.body
      : undefined;

  return {
    unknown: unknownVariables(
      [fields.url, ...headerValues, body],
      variables.map((v) => v.key),
    ),
    unsafeHeader: unsafeHeaderVariables(
      headerValues,
      Object.fromEntries(variables.map((v) => [v.key, v.value])),
    ),
  };
}

/** What a form of header values alone (the OTel exporter) warns about. */
export function headerVariableWarnings(
  headerValues: ReadonlyArray<string | null | undefined>,
  variables: ReadonlyArray<{ key: string; value: string }> | undefined,
): MonitorVariableWarnings {
  if (!variables) return { unknown: [], unsafeHeader: [] };
  return {
    unknown: unknownVariables(
      headerValues,
      variables.map((v) => v.key),
    ),
    unsafeHeader: unsafeHeaderVariables(
      headerValues,
      Object.fromEntries(variables.map((v) => [v.key, v.value])),
    ),
  };
}
