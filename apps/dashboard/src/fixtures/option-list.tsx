"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import { useState } from "react";

import { ProviderBadge } from "@/components/content/form/monitor";
import {
  OptionCard,
  OptionCardText,
} from "@/components/content/form/option-card";
import { OptionList } from "@/components/content/form/option-list";
import { config } from "@/data/notifications.client";

const TAGS = {
  prod: { name: "production", color: "#22c55e" },
  edge: { name: "edge", color: "#3b82f6" },
};

const STATUSES = [
  { label: "Normal", variant: "success" },
  { label: "Normal", variant: "success" },
  { label: "Failing", variant: "destructive" },
  { label: "Inactive", variant: "default" },
] as const;

const MONITORS = [
  { id: 1, label: "API", description: "https://api.openstatus.dev/ping" },
  { id: 2, label: "Website", description: "https://www.openstatus.dev" },
  { id: 3, label: "Gateway Ping", description: "8.8.8.8" },
  { id: 4, label: "grpc", description: "grpc.fly.dev:443" },
  { id: 5, label: "Cloud Scheduler" },
  { id: 6, label: "Docs", description: "https://docs.openstatus.dev" },
  { id: 7, label: "Checker", description: "https://checker.openstatus.dev" },
  { id: 8, label: "Status page", description: "https://status.openstatus.dev" },
  { id: 9, label: "Ingest", description: "https://ingest.openstatus.dev" },
].map((monitor, i) => ({
  ...monitor,
  tags: i === 0 ? [TAGS.prod, TAGS.edge] : i % 3 === 0 ? [TAGS.prod] : [],
  status: STATUSES[i % STATUSES.length],
}));

const COMPONENTS = [
  { id: 1, label: "Website" },
  {
    id: 7,
    label: "API",
    children: [
      { id: 2, label: "REST" },
      { id: 3, label: "GraphQL" },
    ],
  },
];

const CHANNELS = [
  { id: "email", label: "Email", description: "An email for each report." },
  { id: "rss", label: "RSS and Atom", description: "For any feed reader." },
  {
    id: "slack",
    label: "Slack feed",
    description: "Locked by the access type.",
    disabled: true,
  },
];

const NOTIFIERS = [
  { id: 1, label: "#bugs", provider: "slack" as const },
  { id: 2, label: "On-call", provider: "pagerduty" as const },
].map(({ provider, ...item }) => ({
  ...item,
  badge: (
    <ProviderBadge icon={config[provider].icon}>
      {config[provider].label}
    </ProviderBadge>
  ),
}));

export function OptionListFixture() {
  const [monitors, setMonitors] = useState([1, 4]);
  const [components, setComponents] = useState([2]);
  const [channels, setChannels] = useState(["email", "slack"]);
  const [notifiers, setNotifiers] = useState([1]);
  return (
    <Stack gap="8">
      <OptionList
        noun="monitors"
        mono
        items={MONITORS}
        value={monitors}
        onValueChange={setMonitors}
      />
      <OptionList
        noun="components"
        items={COMPONENTS}
        value={components}
        onValueChange={setComponents}
      />
      <OptionList
        noun="channels"
        selectAll={false}
        items={CHANNELS}
        value={channels}
        onValueChange={setChannels}
      />
      <OptionList
        noun="notifications"
        items={NOTIFIERS}
        value={notifiers}
        onValueChange={setNotifiers}
      />
      <OptionCard htmlFor="fixture-option-card">
        <Checkbox id="fixture-option-card" defaultChecked />
        <OptionCardText>
          <Text weight="medium">A single option card</Text>
          <Text size="xs" tone="muted">
            The part an option list is built from.
          </Text>
        </OptionCardText>
      </OptionCard>
    </Stack>
  );
}
