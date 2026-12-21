import {
  hasVariable,
  isRefusedCheckUrl,
  resolveVariables,
} from "@openstatus/utils";

import type { DrizzleClient } from "../context";
import { loadVariablesForDispatch } from "../environment-variable/dispatch";
import { ValidationError } from "../errors";

type ProbeTarget = {
  url: string;
  headers: Record<string, string> | undefined;
  body: string | undefined;
};

/**
 * Resolves `{{KEY}}` in the url, header values and body of a one-off probe
 * against the workspace's variables. Queries only when one of them has a
 * placeholder; returns the target itself otherwise. Throws when the values
 * turn an HTTP monitor's url into one a cloud check refuses.
 */
export async function resolveProbeTarget(args: {
  db: Pick<DrizzleClient, "select">;
  workspaceId: number;
  jobType: string;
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

  const url = resolveVariables(target.url, variables);
  if (args.jobType === "http" && url !== target.url && isRefusedCheckUrl(url)) {
    throw new ValidationError(
      "Environment variables turn the URL into one that is not valid or that points at a private or internal address or at openstatus.dev.",
    );
  }

  return {
    url,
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
