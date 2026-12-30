"use client";

import { Warning } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { ENVIRONMENT_VARIABLE_KEY } from "@openstatus/utils";
import { useQuery } from "@tanstack/react-query";

import { Note } from "@/components/common/note/note";
import {
  type VariableUsageMonitor,
  type VariableValueCheck,
  checkVariableValue,
  monitorNames,
  usedBySentence,
} from "@/lib/environment-variable-usage";
import { useTRPC } from "@/lib/trpc/client";

/** `null` while monitors or variables load, or when creating a key no monitor references yet. */
export function useVariableValueCheck({
  key,
  value,
  editing,
}: {
  key: string;
  value: string;
  editing: boolean;
}): VariableValueCheck<VariableUsageMonitor & { jobType: string }> | null {
  const trpc = useTRPC();
  const { data: monitors } = useQuery(trpc.monitor.list.queryOptions());
  const { data: variables } = useQuery(
    trpc.environmentVariable.list.queryOptions(),
  );
  if (!monitors || !variables || !ENVIRONMENT_VARIABLE_KEY.test(key)) {
    return null;
  }
  const check = checkVariableValue(monitors, key, value, variables);
  if (!editing && check.usedBy.length === 0) return null;
  return check;
}

export function VariableUsage({
  check,
}: {
  check: VariableValueCheck<VariableUsageMonitor & { jobType: string }>;
}) {
  return (
    <Text as="p" size="sm" tone="muted" id="variable-usage">
      {usedBySentence(check.usedBy) ?? "Not used by any monitor yet."}
    </Text>
  );
}

export function VariableUrlWarnings({
  check,
}: {
  check: VariableValueCheck<VariableUsageMonitor & { jobType: string }>;
}) {
  const one = (monitors: unknown[]) => monitors.length === 1;
  return (
    <>
      {check.invalidUrl.length ? (
        <Note color="warning" size="sm" id="variable-url-invalid">
          <Warning />
          <Text>
            With this value, the{" "}
            {one(check.invalidUrl) ? "URL of " : "URLs of "}
            <Text tone="foreground">{monitorNames(check.invalidUrl)}</Text>{" "}
            {one(check.invalidUrl)
              ? "is not a valid URL."
              : "are not valid URLs."}
          </Text>
        </Note>
      ) : null}
      {check.privateUrl.length ? (
        <Note color="warning" size="sm" id="variable-url-private">
          <Warning />
          <Text>
            With this value, the{" "}
            {one(check.privateUrl) ? "URL of " : "URLs of "}
            <Text tone="foreground">{monitorNames(check.privateUrl)}</Text>{" "}
            {one(check.privateUrl) ? "points" : "point"} at a private or
            internal address, which cloud regions refuse to check.
          </Text>
        </Note>
      ) : null}
    </>
  );
}
