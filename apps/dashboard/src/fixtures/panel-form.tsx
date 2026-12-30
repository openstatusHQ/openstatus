"use client";

import { Add, More } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Select,
  SelectContent,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useState } from "react";

import {
  PanelActions,
  PanelAmount,
  PanelChecklist,
  PanelForm,
  PanelHint,
  PanelIconButton,
  PanelIssues,
  PanelRow,
  PanelRows,
  PanelSection,
  PanelUnitTrigger,
} from "@/components/content/detail/panel-form";
import {
  PropertyInput,
  PropertySelectItem,
  PropertySelectTrigger,
} from "@/components/content/detail/property-list";

export function PanelFormFixture() {
  const [channels, setChannels] = useState([1]);
  return (
    <PanelForm>
      <PanelSection
        lead
        label="Wait"
        actions={<PanelIconButton label="Step actions" icon={More} />}
      >
        <PanelHint>Give people time to acknowledge.</PanelHint>
        <PanelRows>
          <PanelRow label="Wait for" htmlFor="panel-form-wait">
            <PanelAmount
              id="panel-form-wait"
              defaultValue="5"
              unit={
                <Select defaultValue="minutes">
                  <PanelUnitTrigger aria-label="Unit">
                    <SelectValue />
                  </PanelUnitTrigger>
                  <SelectContent>
                    <PropertySelectItem value="minutes">
                      minutes
                    </PropertySelectItem>
                    <PropertySelectItem value="hours">hours</PropertySelectItem>
                  </SelectContent>
                </Select>
              }
            />
          </PanelRow>
          <PanelRow label="Urgency" htmlFor="panel-form-urgency">
            <Select defaultValue="high">
              <PropertySelectTrigger id="panel-form-urgency">
                <SelectValue />
              </PropertySelectTrigger>
              <SelectContent>
                <PropertySelectItem value="high">High</PropertySelectItem>
                <PropertySelectItem value="low">Low</PropertySelectItem>
              </SelectContent>
            </Select>
          </PanelRow>
          <PanelRow label="Reason" htmlFor="panel-form-reason">
            <PropertyInput id="panel-form-reason" placeholder="Optional" />
          </PanelRow>
        </PanelRows>
        <PanelHint>The path stops as soon as someone acknowledges.</PanelHint>
      </PanelSection>
      <PanelSection label="Channels" count={channels.length}>
        <PanelChecklist
          noun="channels"
          items={[
            { id: 1, label: "On-call email", meta: "Email" },
            { id: 2, label: "Incidents", meta: "Slack" },
          ]}
          value={channels}
          onValueChange={setChannels}
        />
        <PanelIssues
          issues={[
            {
              key: "duration",
              severity: "error",
              text: "Enter a duration, such as 5 minutes.",
            },
            {
              key: "unreachable",
              severity: "warning",
              text: "Never runs: the path ends before it.",
            },
          ]}
        />
        <PanelActions>
          <Button variant="outline" size="sm">
            <Icon icon={Add} />
            Add condition
          </Button>
        </PanelActions>
      </PanelSection>
    </PanelForm>
  );
}
