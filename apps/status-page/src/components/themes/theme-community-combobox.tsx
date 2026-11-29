"use client";

import { THEMES, THEME_KEYS } from "@openstatus/theme-store";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@openstatus/ui/components/ui/command";
import { Popover } from "@openstatus/ui/components/ui/popover";

import {
  ComboboxContent,
  ComboboxInput,
  ComboboxItemCheck,
  ComboboxTrigger,
} from "@/components/content/theme/combobox";

type CommunityTheme = (typeof THEME_KEYS)[number];

export function ThemeCommunityCombobox({
  id,
  value,
  onValueChange,
}: {
  id?: string;
  value: CommunityTheme;
  onValueChange: (value: CommunityTheme) => void;
}) {
  return (
    <Popover>
      <ComboboxTrigger id={id}>{THEMES[value].name}</ComboboxTrigger>
      <ComboboxContent>
        <Command>
          <ComboboxInput placeholder="Search themes..." />
          <CommandList>
            <CommandEmpty>No themes found.</CommandEmpty>
            <CommandGroup>
              {THEME_KEYS.map((theme) => (
                <CommandItem
                  value={theme}
                  key={theme}
                  onSelect={(v) => onValueChange(v as CommunityTheme)}
                >
                  <Text truncate>{THEMES[theme].name}</Text>
                  <Text font="commit-mono" tone="muted" size="xs" truncate>
                    by {THEMES[theme].author.name}
                  </Text>
                  <ComboboxItemCheck selected={theme === value} />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </ComboboxContent>
    </Popover>
  );
}
