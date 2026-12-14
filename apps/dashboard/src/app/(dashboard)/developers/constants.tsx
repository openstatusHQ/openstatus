import type { RouterOutputs } from "@openstatus/api";
import type { IconType } from "@openstatus/icons";
import { ApiKey, Terminal, Webhook } from "@openstatus/icons";

export const WEBHOOKS_DOCS =
  "https://www.openstatus.dev/docs/reference/webhooks";

export const DEVELOPER_TABS: {
  value: string;
  label: string;
  icon: IconType;
  docs: string;
  /** Shown only to workspaces with this feature flag on. */
  feature?: RouterOutputs["workspace"]["get"]["features"][number];
}[] = [
  {
    value: "api-keys",
    label: "API Keys",
    icon: ApiKey,
    docs: "https://api.openstatus.dev/openapi",
  },
  {
    value: "webhooks",
    label: "Webhooks",
    icon: Webhook,
    docs: WEBHOOKS_DOCS,
    feature: "webhook-events",
  },
  {
    value: "cli",
    label: "CLI",
    icon: Terminal,
    docs: "https://www.openstatus.dev/docs/reference/cli-reference",
  },
];

export const TERRAFORM_DOCS =
  "https://www.openstatus.dev/docs/reference/terraform";
