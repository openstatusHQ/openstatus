import { Warning } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";

import { Link } from "@/components/common/link/link";
import { Note } from "@/components/common/note/note";
import {
  FormCardContent,
  FormCardSeparator,
} from "@/components/content/form/card";
import type { MonitorVariableWarnings } from "@/lib/environment-variable-warnings";

// a new tab, so a half-filled monitor form is not left behind
export function VariablesLink() {
  return (
    <Link href="/environment-variables" target="_blank" rel="noreferrer">
      environment variable
    </Link>
  );
}

function KeyList({ keys }: { keys: string[] }) {
  return keys.map((key, index) => (
    <Text key={key} tone="foreground" font="mono">
      {index > 0 ? ", " : null}
      {`{{${key}}}`}
    </Text>
  ));
}

export function VariableWarning({
  warnings,
  idPrefix,
}: {
  warnings: MonitorVariableWarnings;
  /** Both monitor forms render on one page, so each needs its own ids. */
  idPrefix: "monitor" | "otel";
}) {
  if (!warnings.unknown.length && !warnings.unsafeHeader.length) return null;
  return (
    <>
      <FormCardSeparator />
      <FormCardContent grid="1">
        {warnings.unknown.length ? (
          <Note color="warning" size="sm" id={`${idPrefix}-variable-unknown`}>
            <Warning />
            <Text>
              <KeyList keys={warnings.unknown} />{" "}
              {warnings.unknown.length === 1 ? "is not" : "are not"} an{" "}
              <VariablesLink /> in this workspace and will be sent as written.
            </Text>
          </Note>
        ) : null}
        {warnings.unsafeHeader.length ? (
          <Note
            color="warning"
            size="sm"
            id={`${idPrefix}-variable-unsafe-header`}
          >
            <Warning />
            <Text>
              <KeyList keys={warnings.unsafeHeader} />{" "}
              {warnings.unsafeHeader.length === 1 ? "contains" : "contain"} a
              line break or another control character, so a header keeps it as
              written.
            </Text>
          </Note>
        ) : null}
      </FormCardContent>
    </>
  );
}
