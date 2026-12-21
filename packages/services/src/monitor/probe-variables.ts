import { hasVariable, resolveVariables } from "@openstatus/utils";

import type { DrizzleClient } from "../context";
import { loadVariablesForDispatch } from "../environment-variable/dispatch";

type ProbeTarget = {
  url: string;
  headers: Record<string, string> | undefined;
  body: string | undefined;
};

/**
 * Resolves `{{KEY}}` in the url, header values and body of a one-off probe
 * against the workspace's variables. Queries only when one of them has a
 * placeholder; returns the target itself otherwise.
 */
export async function resolveProbeTarget(args: {
  db: Pick<DrizzleClient, "select">;
  workspaceId: number;
  target: ProbeTarget;
}): Promise<ProbeTarget> {
  const { target } = args;
  const headerValues = Object.values(target.headers ?? {});
  if (
    !hasVariable(target.url) &&
    !hasVariable(target.body) &&
    !headerValues.some((value) => hasVariable(value))
  ) {
    return target;
  }

  const byWorkspace = await loadVariablesForDispatch({
    db: args.db,
    workspaceIds: [args.workspaceId],
  });
  const variables = byWorkspace.get(args.workspaceId);
  if (!variables) return target;

  return {
    url: resolveVariables(target.url, variables),
    headers: target.headers
      ? Object.fromEntries(
          Object.entries(target.headers).map(([key, value]) => [
            key,
            resolveVariables(value, variables, "header"),
          ]),
        )
      : undefined,
    body:
      target.body === undefined
        ? undefined
        : resolveVariables(target.body, variables),
  };
}
