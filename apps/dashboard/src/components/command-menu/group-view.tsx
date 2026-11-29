"use client";

import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  CommandGroup,
  CommandItem,
} from "@openstatus/ui/components/ui/command";

import { CommandPaletteItemText } from "@/components/content/nav/command-palette";

import type { CommandAction, CommandMenuGroup } from "./types";

export function GroupView({
  group,
  search,
  onAction,
}: {
  group: CommandMenuGroup;
  search: string;
  onAction: (action: CommandAction) => void;
}) {
  if (group.items.length === 0) return null;
  const items =
    !search && group.idleLimit
      ? group.items.slice(0, group.idleLimit)
      : group.items;
  return (
    <CommandGroup heading={group.heading}>
      {items.map((item) => (
        <CommandItem
          key={item.value}
          value={item.value}
          keywords={item.keywords}
          onSelect={() => onAction(item.action)}
        >
          {item.icon ? <Icon icon={item.icon} /> : null}
          {item.description ? (
            <CommandPaletteItemText
              label={item.label}
              description={item.description}
            />
          ) : (
            <Text>{item.label}</Text>
          )}
        </CommandItem>
      ))}
    </CommandGroup>
  );
}
