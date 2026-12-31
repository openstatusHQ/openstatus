"use client";

import {
  type ScopeGroup,
  type ScopeLevel,
  type ScopePreset,
  type SettableScope,
  scopeGroups,
  scopeLevels,
  scopePresets,
} from "@openstatus/db/src/schema/api-keys/constants";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { RadioGroup } from "@openstatus/ui/components/ui/radio-group";
import { useId, useState } from "react";

import {
  PermissionGrid,
  PermissionGridCheckbox,
  PermissionGridHint,
  PermissionGridLabel,
  PermissionPreset,
  PermissionPresetRadio,
} from "@/components/content/form/permission-picker";

import {
  coveredBy,
  expandScopes,
  groupHints,
  groupLabels,
  matchPreset,
} from "./label";

export interface ScopePresetOption {
  id: ScopePreset;
  label: string;
  description: string;
}

interface ScopePickerProps {
  value: SettableScope[];
  onChange: (value: SettableScope[]) => void;
  presets: ScopePresetOption[];
  /** Scopes the requester holds; Custom only offers what they cover. Omitted = all. */
  allowed?: readonly SettableScope[];
  "aria-labelledby"?: string;
}

export function ScopePicker({
  value,
  onChange,
  presets,
  allowed,
  "aria-labelledby": labelledBy,
}: ScopePickerProps) {
  const [custom, setCustom] = useState(false);
  const matched = matchPreset(value);
  const selected =
    !custom && matched && presets.some((p) => p.id === matched)
      ? matched
      : "custom";
  const isAllowed = (scope: SettableScope) =>
    !allowed || coveredBy(allowed, scope);

  function select(next: string) {
    if (next === "custom") {
      setCustom(true);
      onChange(expandScopes(value));
      return;
    }
    setCustom(false);
    onChange([...scopePresets[next as ScopePreset]]);
  }

  // One level per group: checking a level sets it, unchecking steps down one.
  function toggle(group: ScopeGroup, level: ScopeLevel, checked: boolean) {
    const rest = value.filter((s) => !s.startsWith(`${group}:`));
    const next = checked ? level : scopeLevels[scopeLevels.indexOf(level) - 1];
    onChange(next ? [...rest, `${group}:${next}`] : rest);
  }

  return (
    <Grid gap="3">
      <RadioGroup
        aria-labelledby={labelledBy}
        value={selected}
        onValueChange={select}
      >
        {presets.map((preset) => (
          <PermissionPreset key={preset.id}>
            <PermissionPresetRadio value={preset.id} />
            <Stack gap="0.5">
              <Text as="div" size="sm" weight="medium">
                {preset.label}
              </Text>
              <Text as="div" size="xs" tone="muted">
                {preset.description}
              </Text>
            </Stack>
          </PermissionPreset>
        ))}
        <PermissionPreset>
          <PermissionPresetRadio value="custom" />
          <Stack gap="0.5">
            <Text as="div" size="sm" weight="medium">
              Custom
            </Text>
            <Text as="div" size="xs" tone="muted">
              Pick access per resource, e.g. draft only incidents.
            </Text>
          </Stack>
        </PermissionPreset>
      </RadioGroup>
      {selected === "custom" ? (
        <PermissionGrid>
          <Text size="xs" tone="muted">
            Scopes
          </Text>
          <Text size="xs" tone="muted">
            Read
          </Text>
          <Text size="xs" tone="muted">
            Draft
          </Text>
          <Text size="xs" tone="muted">
            Write
          </Text>
          {scopeGroups.map((group) => (
            <ScopeRow
              key={group}
              group={group}
              value={value}
              isAllowed={isAllowed}
              onToggle={toggle}
            />
          ))}
        </PermissionGrid>
      ) : null}
    </Grid>
  );
}

function ScopeRow({
  group,
  value,
  isAllowed,
  onToggle,
}: {
  group: ScopeGroup;
  value: SettableScope[];
  isAllowed: (scope: SettableScope) => boolean;
  onToggle: (group: ScopeGroup, level: ScopeLevel, checked: boolean) => void;
}) {
  const id = useId();
  const write = value.includes(`${group}:write`);
  const draft = write || value.includes(`${group}:draft`);
  const read = draft || value.includes(`${group}:read`);
  return (
    <>
      <PermissionGridLabel htmlFor={`${id}-read`}>
        {groupLabels[group]}
        {groupHints[group] ? (
          <PermissionGridHint>{groupHints[group]}</PermissionGridHint>
        ) : null}
      </PermissionGridLabel>
      <PermissionGridCheckbox
        id={`${id}-read`}
        aria-label={`${groupLabels[group]} read`}
        checked={read}
        disabled={draft || !isAllowed(`${group}:read`)}
        onCheckedChange={(checked) => onToggle(group, "read", checked === true)}
      />
      <PermissionGridCheckbox
        id={`${id}-draft`}
        aria-label={`${groupLabels[group]} draft`}
        checked={draft}
        disabled={write || !isAllowed(`${group}:draft`)}
        onCheckedChange={(checked) =>
          onToggle(group, "draft", checked === true)
        }
      />
      <PermissionGridCheckbox
        id={`${id}-write`}
        aria-label={`${groupLabels[group]} write`}
        checked={write}
        disabled={!isAllowed(`${group}:write`)}
        onCheckedChange={(checked) =>
          onToggle(group, "write", checked === true)
        }
      />
    </>
  );
}
