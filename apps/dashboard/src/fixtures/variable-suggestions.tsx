import { Stack } from "@openstatus/ui/components/custom/stack";
import {
  VariableInput,
  VariableTextarea,
} from "@openstatus/ui/components/custom/variable-suggestions";

import { Link } from "@/components/common/link/link";

const suggestions = [
  { key: "API_TOKEN", detail: "••••••••7pL9" },
  { key: "BASE_URL", detail: "••••••••.com" },
  { key: "TENANT_ID", detail: "••••••••" },
  { key: "A_VERY_LONG_VARIABLE_KEY_THAT_DOES_NOT_FIT_THE_LIST_WIDTH" },
];

const footer = (
  <Link href="/environment-variables">Create an environment variable</Link>
);

/** Type `{{` in a field to open the list. */
export function VariableSuggestionsFixture() {
  return (
    <Stack gap="3">
      <VariableInput
        aria-label="URL"
        inputMode="url"
        placeholder="https://openstatus.dev"
        defaultValue="https://"
        suggestions={suggestions}
        emptyFooter={footer}
      />
      <VariableTextarea
        aria-label="Body"
        rows={4}
        defaultValue={'{\n  "tenant": ""\n}'}
        suggestions={suggestions}
        emptyFooter={footer}
      />
      <VariableInput
        aria-label="No variables"
        placeholder="Type {{ to see the empty state"
        suggestions={[]}
        emptyFooter={footer}
      />
      <VariableInput
        aria-label="Loading"
        placeholder="Type {{ while the keys load"
        suggestions={[]}
        loading
      />
    </Stack>
  );
}
