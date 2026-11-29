"use client";

import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { useState } from "react";

import {
  ToolCheckboxField,
  ToolChip,
  ToolField,
  ToolInput,
  ToolLabel,
  ToolSlider,
} from "@/components/content/tool/form";
import {
  ToolFact,
  ToolFacts,
  ToolIsland,
  ToolSeverityPanel,
  ToolSeverityTitle,
} from "@/components/content/tool/page";

import { Details } from "../../../../content/mdx-components/details";

type SeverityLevel = "SEV0" | "SEV1" | "SEV2" | "SEV3";

const SEV_ORDER = ["SEV0", "SEV1", "SEV2", "SEV3"] as const;

const SEVERITY_META = {
  SEV0: {
    label: "Critical",
    emoji: "🔴",
    responseTime: "15 minutes",
    statusPageLabel: "Major Outage",
    communication: "Immediate public update + all-hands",
    updateCadence: "Every 15 min",
    escalation: "VP Engineering + on-call",
    postmortem: "Required",
  },
  SEV1: {
    label: "High",
    emoji: "🟠",
    responseTime: "30 minutes",
    statusPageLabel: "Partial Outage",
    communication: "Public update within 15 min",
    updateCadence: "Every 30 min",
    escalation: "Engineering lead",
    postmortem: "Required",
  },
  SEV2: {
    label: "Medium",
    emoji: "🟡",
    responseTime: "2 hours",
    statusPageLabel: "Degraded Performance",
    communication: "Status page update + ticket",
    updateCadence: "Every 2 hours",
    escalation: "Team lead",
    postmortem: "Required (team)",
  },
  SEV3: {
    label: "Low",
    emoji: "🟢",
    responseTime: "1 business day",
    statusPageLabel: "Minor Issue",
    communication: "Internal ticket only",
    updateCadence: "Daily",
    escalation: "Assigned engineer",
    postmortem: "Optional",
  },
} satisfies Record<
  SeverityLevel,
  {
    label: string;
    emoji: string;
    responseTime: string;
    statusPageLabel: string;
    communication: string;
    updateCadence: string;
    escalation: string;
    postmortem: string;
  }
>;

const TEST_SCENARIOS = [
  {
    label: "DB Failover",
    usersAffected: 60,
    securityImpact: false,
    slaBreach: false,
  },
  {
    label: "API Auth Breach",
    usersAffected: 5,
    securityImpact: true,
    slaBreach: false,
  },
  {
    label: "CDN Degradation",
    usersAffected: 15,
    securityImpact: false,
    slaBreach: false,
  },
  {
    label: "Payment Timeout",
    usersAffected: 90,
    securityImpact: false,
    slaBreach: true,
  },
  {
    label: "CSS Regression",
    usersAffected: 5,
    securityImpact: false,
    slaBreach: false,
  },
] as const;

function classifySeverity(params: {
  usersAffected: number;
  securityImpact: boolean;
  slaBreach: boolean;
  thresholdCritical: number;
  thresholdHigh: number;
  thresholdMedium: number;
}): SeverityLevel {
  const {
    usersAffected,
    securityImpact,
    slaBreach,
    thresholdCritical,
    thresholdHigh,
    thresholdMedium,
  } = params;

  if (securityImpact) return "SEV0";

  let sev: SeverityLevel;
  if (usersAffected >= thresholdCritical) sev = "SEV0";
  else if (usersAffected >= thresholdHigh) sev = "SEV1";
  else if (usersAffected >= thresholdMedium) sev = "SEV2";
  else sev = "SEV3";

  // SLA modifier: upgrade one level if severity is below SEV1
  if (slaBreach && (sev === "SEV2" || sev === "SEV3")) {
    sev = SEV_ORDER[SEV_ORDER.indexOf(sev) - 1];
  }

  return sev;
}

function classifyReason(params: {
  usersAffected: number;
  securityImpact: boolean;
  slaBreach: boolean;
  thresholdCritical: number;
  thresholdHigh: number;
  thresholdMedium: number;
}): string {
  const {
    usersAffected,
    securityImpact,
    slaBreach,
    thresholdCritical,
    thresholdHigh,
    thresholdMedium,
  } = params;

  if (securityImpact) return "Security impact override";

  if (usersAffected >= thresholdCritical)
    return `≥${thresholdCritical}% users affected`;
  if (usersAffected >= thresholdHigh) {
    // SLA breach doesn't affect SEV1+ — only upgrades SEV2/SEV3
    return `≥${thresholdHigh}% users affected`;
  }
  if (usersAffected >= thresholdMedium) {
    if (slaBreach)
      return `≥${thresholdMedium}% users affected + SLA breach (upgraded)`;
    return `≥${thresholdMedium}% users affected`;
  }
  if (slaBreach)
    return `<${thresholdMedium}% users affected + SLA breach (upgraded)`;
  return `<${thresholdMedium}% users affected`;
}

type Values = {
  usersAffected: number;
  securityImpact: boolean;
  slaBreach: boolean;
  thresholdCritical: number;
  thresholdHigh: number;
  thresholdMedium: number;
};

const defaultValues: Values = {
  usersAffected: 15,
  securityImpact: false,
  slaBreach: false,
  thresholdCritical: 80,
  thresholdHigh: 50,
  thresholdMedium: 10,
};

export function SeverityMatrixBuilder() {
  const [value, setValue] = useState<Values>(defaultValues);

  const severity = classifySeverity(value);
  const reason = classifyReason(value);
  const meta = SEVERITY_META[severity];
  const thresholdsOrdered =
    value.thresholdMedium < value.thresholdHigh &&
    value.thresholdHigh < value.thresholdCritical;

  return (
    <ToolIsland>
      <Stack gap="4">
        <ToolSeverityPanel level={severity}>
          <Stack gap="1">
            <ToolSeverityTitle>
              {meta.emoji} {severity} – {meta.label}
            </ToolSeverityTitle>
            <Text as="p" tone="muted" size="sm">
              {reason}
            </Text>
          </Stack>
          <ToolFacts>
            <ToolFact label="Response time">{meta.responseTime}</ToolFact>
            <ToolFact label="Update cadence">{meta.updateCadence}</ToolFact>
            <ToolFact label="Postmortem">{meta.postmortem}</ToolFact>
            <ToolFact label="Status page">{meta.statusPageLabel}</ToolFact>
            <ToolFact label="Escalation">{meta.escalation}</ToolFact>
            <ToolFact label="Communication">{meta.communication}</ToolFact>
          </ToolFacts>
        </ToolSeverityPanel>

        <Stack gap="3">
          <Stack direction="row" align="center" justify="between">
            <ToolLabel htmlFor="users-affected">Users affected</ToolLabel>
            <Text tone="foreground" font="mono" size="base" weight="medium">
              {value.usersAffected}%
            </Text>
          </Stack>
          <ToolSlider
            id="users-affected"
            value={[value.usersAffected]}
            onValueChange={(values) =>
              setValue((v) => ({ ...v, usersAffected: values[0] }))
            }
            min={0}
            max={100}
            step={5}
          />
        </Stack>
        <Grid cols={{ sm: "2" }} gap="4">
          <ToolCheckboxField
            id="security-impact"
            variant="roomy"
            label="Security impact"
            description="Confirmed security or data breach"
            checked={value.securityImpact}
            onCheckedChange={(checked) =>
              setValue((v) => ({ ...v, securityImpact: checked === true }))
            }
          />
          <ToolCheckboxField
            id="sla-breach"
            variant="roomy"
            label="SLA breach"
            description="Active contractual SLA at risk"
            checked={value.slaBreach}
            onCheckedChange={(checked) =>
              setValue((v) => ({ ...v, slaBreach: checked === true }))
            }
          />
        </Grid>
      </Stack>

      <Stack gap="2">
        <ToolLabel>Test scenarios</ToolLabel>
        <Stack direction="row" gap="2" wrap>
          {TEST_SCENARIOS.map((scenario) => {
            const isActive =
              scenario.usersAffected === value.usersAffected &&
              scenario.securityImpact === value.securityImpact &&
              scenario.slaBreach === value.slaBreach;
            return (
              <ToolChip
                key={scenario.label}
                active={isActive}
                onClick={() =>
                  setValue((v) => ({
                    ...v,
                    usersAffected: scenario.usersAffected,
                    securityImpact: scenario.securityImpact,
                    slaBreach: scenario.slaBreach,
                  }))
                }
              >
                {scenario.label}
              </ToolChip>
            );
          })}
        </Stack>
      </Stack>

      <Details summary="Customize thresholds">
        <Grid cols="3" gap="4">
          <ToolField
            label="SEV0 ≥"
            htmlFor="threshold-critical"
            variant="muted"
          >
            <ToolInput
              id="threshold-critical"
              type="number"
              min={0}
              step={5}
              max={100}
              value={value.thresholdCritical}
              onChange={(e) =>
                setValue((v) => ({
                  ...v,
                  thresholdCritical: Number(e.target.value),
                }))
              }
              unit="%"
            />
          </ToolField>
          <ToolField label="SEV1 ≥" htmlFor="threshold-high" variant="muted">
            <ToolInput
              id="threshold-high"
              type="number"
              min={0}
              step={5}
              max={100}
              value={value.thresholdHigh}
              onChange={(e) =>
                setValue((v) => ({
                  ...v,
                  thresholdHigh: Number(e.target.value),
                }))
              }
              unit="%"
            />
          </ToolField>
          <ToolField label="SEV2 ≥" htmlFor="threshold-medium" variant="muted">
            <ToolInput
              id="threshold-medium"
              type="number"
              min={0}
              step={5}
              max={100}
              value={value.thresholdMedium}
              onChange={(e) =>
                setValue((v) => ({
                  ...v,
                  thresholdMedium: Number(e.target.value),
                }))
              }
              unit="%"
            />
          </ToolField>
        </Grid>
        {!thresholdsOrdered && (
          <Text as="p" tone="destructive" size="sm">
            Thresholds must be in ascending order: SEV2 &lt; SEV1 &lt; SEV0.
          </Text>
        )}
      </Details>
    </ToolIsland>
  );
}
