import { config as alertmanagerConfig } from "./alertmanager/config";
import alertmanagerFixture from "./alertmanager/fixture.json" with { type: "json" };
import { setup as alertmanagerSetup } from "./alertmanager/setup";
import { config as grafanaConfig } from "./grafana/config";
import grafanaFixture from "./grafana/fixture.json" with { type: "json" };
import { setup as grafanaSetup } from "./grafana/setup";
import { config as sentryConfig } from "./sentry/config";
import sentryFixture from "./sentry/fixture.json" with { type: "json" };
import { setup as sentrySetup } from "./sentry/setup";
import type { AlertSourcePreset, AlertSourcePresetConfig } from "./types";
import { config as webhookConfig } from "./webhook/config";
import webhookFixture from "./webhook/fixture.json" with { type: "json" };
import { setup as webhookSetup } from "./webhook/setup";

export type { AlertSourcePreset } from "./types";

type Fixture = { headers: Record<string, string>; body: unknown };

function preset(
  config: AlertSourcePresetConfig,
  fixture: Fixture,
  setup: string,
): AlertSourcePreset {
  return {
    ...config,
    fixture: { headers: fixture.headers, body: JSON.stringify(fixture.body) },
    setup,
  };
}

const presets: AlertSourcePreset[] = [
  preset(alertmanagerConfig, alertmanagerFixture, alertmanagerSetup),
  preset(grafanaConfig, grafanaFixture, grafanaSetup),
  preset(sentryConfig, sentryFixture, sentrySetup),
  preset(webhookConfig, webhookFixture, webhookSetup),
];

export function getPreset(kind: string): AlertSourcePreset | undefined {
  return presets.find((p) => p.kind === kind);
}

export function listPresets(): AlertSourcePreset[] {
  return [...presets];
}
