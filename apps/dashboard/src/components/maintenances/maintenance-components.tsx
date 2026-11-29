"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Close } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";

import { StatusDot } from "@/components/common/status/status-dot";
import {
  ComponentList,
  ComponentListActions,
  ComponentListAdd,
  ComponentListEmpty,
  ComponentListItem,
  ComponentListName,
  ComponentListRemove,
} from "@/components/content/detail/component-list";
import { toGroupNameLookup } from "@/data/page-components.client";

import { useUpdateMaintenance } from "./use-update-maintenance";

type Maintenance = NonNullable<RouterOutputs["maintenance"]["get"]>;

/** Affected components as an inline list: remove per row, add via the picker below. */
export function MaintenanceComponents({
  maintenance,
  components,
  groups,
}: {
  maintenance: Maintenance;
  components: { id: number; name: string; groupId?: number | null }[];
  groups: { id: number; name: string }[];
}) {
  const { update, isPending } = useUpdateMaintenance(maintenance.id);
  const selected = maintenance.pageComponents;
  const addable = components.filter(
    (c) => !maintenance.pageComponentIds.includes(c.id),
  );
  const groupOf = toGroupNameLookup(components, groups);

  return (
    <Stack gap="1">
      {selected.length ? (
        <ComponentList>
          {selected.map((component) => (
            <ComponentListItem key={component.id}>
              <StatusDot variant="info" />
              <ComponentListName group={groupOf.get(component.id)}>
                {component.name}
              </ComponentListName>
              <ComponentListActions>
                <ComponentListRemove
                  aria-label={`Remove ${component.name}`}
                  disabled={isPending}
                  onClick={() =>
                    update({
                      pageComponents: maintenance.pageComponentIds.filter(
                        (id) => id !== component.id,
                      ),
                    })
                  }
                >
                  <Close />
                </ComponentListRemove>
              </ComponentListActions>
            </ComponentListItem>
          ))}
        </ComponentList>
      ) : (
        <ComponentListEmpty />
      )}
      <ComponentListAdd
        components={addable}
        groups={groups}
        disabled={isPending}
        placeholder={
          components.length === 0 ? "No page components yet" : undefined
        }
        onAdd={(id) =>
          update({ pageComponents: [...maintenance.pageComponentIds, id] })
        }
      />
    </Stack>
  );
}
