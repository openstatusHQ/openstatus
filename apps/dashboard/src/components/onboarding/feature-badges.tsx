"use client";

import {
  Notification,
  BookOpen,
  Api,
  Server,
  FileText,
  Globe,
  Theme,
  AuditLog,
  Changelog,
  PrivateLocation,
  Shield,
  Terminal,
  Invite,
  Team,
  Speed,
} from "@openstatus/icons";
import { ModelContextProtocolIcon, SlackIcon } from "@openstatus/icons/brand";
import { Stack } from "@openstatus/ui/components/custom/stack";

import { OnboardingResultHeading } from "@/components/content/onboarding/layout";
import {
  OnboardingFeatureLabel,
  OnboardingFeatureLink,
  OnboardingFeatureList,
  OnboardingResultGroup,
  OnboardingResultPanel,
} from "@/components/content/onboarding/panels";
import { QuestionForm } from "@/components/forms/onboarding/question";

type FeatureLinkItem = {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  external?: boolean;
};

const DOCS = "https://www.openstatus.dev/docs";
const WEB = "https://www.openstatus.dev";

const FEATURE_CATEGORIES: { label: string; items: FeatureLinkItem[] }[] = [
  {
    label: "Resources",
    items: [
      { name: "Docs", href: DOCS, icon: BookOpen, external: true },
      {
        name: "Changelog",
        href: `${WEB}/changelog`,
        icon: Changelog,
        external: true,
      },
      {
        name: "Blog",
        href: `${WEB}/blog`,
        icon: FileText,
        external: true,
      },
    ],
  },
  {
    label: "Monitoring",
    items: [
      {
        name: "OpenTelemetry",
        href: `${DOCS}/guides/how-to-export-metrics-to-otlp-endpoint`,
        icon: Speed,
        external: true,
      },
      {
        name: "Private locations",
        href: `${DOCS}/guides/how-to-create-private-location`,
        icon: PrivateLocation,
        external: true,
      },
      {
        name: "Notifications",
        href: `${DOCS}/reference/notification`,
        icon: Notification,
        external: true,
      },
    ],
  },
  {
    label: "Status page",
    items: [
      {
        name: "Custom domain",
        href: `${DOCS}/reference/status-page#custom-domain`,
        icon: Globe,
        external: true,
      },
      {
        name: "Themes store",
        href: "https://themes.openstatus.dev",
        icon: Theme,
        external: true,
      },
      {
        name: "Protection",
        href: `${DOCS}/reference/status-page#password-basic-auth`,
        icon: Shield,
        external: true,
      },
      {
        name: "Slack agent",
        href: `${DOCS}/tutorial/how-to-setup-slack-agent`,
        icon: SlackIcon,
        external: true,
      },
      {
        name: "Subscribers",
        href: `${DOCS}/reference/subscriber`,
        icon: Team,
        external: true,
      },
    ],
  },
  {
    label: "Developer",
    items: [
      {
        name: "REST API",
        href: "https://api.openstatus.dev/openapi",
        icon: Api,
        external: true,
      },
      {
        name: "CLI",
        href: `${DOCS}/reference/cli-reference`,
        icon: Terminal,
        external: true,
      },
      {
        name: "MCP server",
        href: `${DOCS}/reference/mcp-server`,
        icon: ModelContextProtocolIcon,
        external: true,
      },
      {
        name: "Terraform",
        href: "https://registry.terraform.io/providers/openstatusHQ/openstatus/latest",
        icon: Server,
        external: true,
      },
    ],
  },
  {
    label: "Workspace",
    items: [
      { name: "Audit logs", href: "/settings/audit-logs", icon: AuditLog },
      {
        name: "Team & invites",
        href: "/settings/general#team-members",
        icon: Invite,
      },
    ],
  },
];

export function FeatureBadgeWall() {
  return (
    <OnboardingResultGroup fill>
      <OnboardingResultHeading>
        What else openstatus can do
      </OnboardingResultHeading>
      <OnboardingResultPanel scroll>
        <Stack gap="4">
          {FEATURE_CATEGORIES.map((category) => (
            <Stack as="section" key={category.label} gap="2">
              <OnboardingFeatureLabel>{category.label}</OnboardingFeatureLabel>
              <OnboardingFeatureList>
                {category.items.map((item) => (
                  <OnboardingFeatureLink
                    key={item.name}
                    href={item.href}
                    icon={item.icon}
                    external={item.external}
                  >
                    {item.name}
                  </OnboardingFeatureLink>
                ))}
              </OnboardingFeatureList>
            </Stack>
          ))}
        </Stack>
      </OnboardingResultPanel>
    </OnboardingResultGroup>
  );
}

export function QuestionPanel({
  onSubmit,
}: {
  onSubmit: (values: { source: string; other?: string }) => Promise<void>;
}) {
  return (
    <OnboardingResultGroup>
      <OnboardingResultHeading>
        How did you hear about openstatus?
      </OnboardingResultHeading>
      <OnboardingResultPanel>
        <QuestionForm onSubmit={onSubmit} />
      </OnboardingResultPanel>
    </OnboardingResultGroup>
  );
}
