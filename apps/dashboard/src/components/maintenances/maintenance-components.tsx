"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Add, Close } from "@openstatus/icons";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { Fragment } from "react";

import { PropertyItem } from "@/components/content/detail/properties";
import {
  PropertyList,
  PropertyMenuNote,
} from "@/components/content/detail/property-list";
import {
  type OrderedComponent,
  toComponentSections,
  toGroupNameLookup,
} from "@/data/page-components.client";

import type { useUpdateMaintenance } from "./use-update-maintenance";

type Maintenance = NonNullable<RouterOutputs["maintenance"]["get"]>;

type UpdateMaintenance = ReturnType<typeof useUpdateMaintenance>;

const KIND = { monitor: "Monitor", static: "Static" } as const;

/** Mounted twice at once: the mutation is passed in. */
export function MaintenanceComponents({
  maintenance,
  components,
  groups,
  update,
  isPending,
}: {
  maintenance: Maintenance;
  components: OrderedComponent[];
  groups: { id: number; name: string }[];
  update: UpdateMaintenance["update"];
  isPending: boolean;
}) {
  const selected = maintenance.pageComponents;
  const addable = components.filter(
    (c) => !maintenance.pageComponentIds.includes(c.id),
  );
  const groupOf = toGroupNameLookup(components, groups);
  const sections = toComponentSections(addable, groups);

  return (
    <PropertyList>
      {selected.length === 0 ? (
        <PropertyItem label="Components" muted>
          No components
        </PropertyItem>
      ) : null}
      {selected.map((component) => {
        const group = groupOf.get(component.id);
        return (
          <PropertyItem
            key={component.id}
            label={KIND[component.type]}
            menu={
              <DropdownMenuItem
                disabled={isPending}
                onSelect={() =>
                  update({
                    pageComponents: maintenance.pageComponentIds.filter(
                      (id) => id !== component.id,
                    ),
                  })
                }
              >
                <Close />
                Remove
              </DropdownMenuItem>
            }
          >
            {group ? `${component.name} · ${group}` : component.name}
          </PropertyItem>
        );
      })}
      {components.length === 0 ? (
        <PropertyItem label="Add" muted>
          No page components yet
        </PropertyItem>
      ) : addable.length > 0 ? (
        <PropertyItem
          label="Add"
          muted
          menu={sections.map((section, i) => (
            <Fragment key={section.group?.id ?? `ungrouped-${i}`}>
              {i > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuGroup>
                {section.group ? (
                  <PropertyMenuNote>{section.group.name}</PropertyMenuNote>
                ) : null}
                {section.items.map((c) => (
                  <DropdownMenuItem
                    key={c.id}
                    disabled={isPending}
                    onSelect={() =>
                      update({
                        pageComponents: [...maintenance.pageComponentIds, c.id],
                      })
                    }
                  >
                    <Add />
                    {c.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </Fragment>
          ))}
        >
          {/* reads "Add component" across the row */}
          Component
        </PropertyItem>
      ) : null}
    </PropertyList>
  );
}
