import type { IconType } from "@openstatus/icons";
import { ApiKey, Terminal, Webhook } from "@openstatus/icons";

export const WEBHOOKS_DOCS =
  "https://www.openstatus.dev/docs/reference/webhooks";

export const DEVELOPER_TABS: {
  value: string;
  label: string;
  icon: IconType;
  docs: string;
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
