"use client";

import { Add, More } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Button } from "@openstatus/ui/components/ui/button";
import { Input } from "@openstatus/ui/components/ui/input";

import {
  PanelActions,
  PanelField,
  PanelForm,
  PanelFormHeader,
  PanelHint,
  PanelIconButton,
  PanelIssues,
} from "@/components/content/detail/panel-form";

export function PanelFormFixture() {
  return (
    <PanelForm>
      <PanelFormHeader
        title="Wait"
        closeLabel="Back to the path"
        onClose={() => {}}
      >
        <PanelIconButton label="Step actions" icon={More} />
      </PanelFormHeader>
      <PanelField
        label="Wait for"
        htmlFor="panel-form-wait"
        hint="The path stops as soon as someone acknowledges."
      >
        <Input id="panel-form-wait" defaultValue="5" />
      </PanelField>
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
      <PanelHint>Applies to every step of this path.</PanelHint>
    </PanelForm>
  );
}
