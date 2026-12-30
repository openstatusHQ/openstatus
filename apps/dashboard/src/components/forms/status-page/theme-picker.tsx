"use client";

import { THEMES, THEME_KEYS, type ThemeKey } from "@openstatus/theme-store";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@openstatus/ui/components/ui/command";
import { FormControl } from "@openstatus/ui/components/ui/form";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { SearchField } from "@/components/common/inline/search-field";
import { Link } from "@/components/common/link/link";
import {
  ColorSwatch,
  ColorSwatches,
} from "@/components/common/picker/color-swatches";
import {
  FormComboboxCheck,
  FormComboboxContent,
  FormComboboxTrigger,
} from "@/components/content/form/parts";

// Color swatches shown next to each theme option. Mirrors the playground
// convention at `apps/status-page/.../public/client.tsx`.
const SWATCH_VARS = [
  "--primary",
  "--success",
  "--warning",
  "--destructive",
  "--info",
] as const;

export function ThemeSwatches({ themeKey }: { themeKey: ThemeKey }) {
  const { resolvedTheme } = useTheme();
  // next-themes resolves `system` only on the client, so SSR has no
  // resolvedTheme. Render the light palette until mount to keep the
  // server HTML and the first client render in agreement, then settle to
  // the resolved mode.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const theme = THEMES[themeKey] ?? THEMES.default;
  const palette =
    mounted && resolvedTheme === "dark" ? theme.dark : theme.light;
  return (
    <ColorSwatches>
      {SWATCH_VARS.map((cssVar) => (
        <ColorSwatch key={cssVar} color={palette[cssVar]} />
      ))}
    </ColorSwatches>
  );
}

export function ThemePickerPopover({
  value,
  onChange,
}: {
  value: ThemeKey;
  onChange: (value: ThemeKey) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FormControl>
          <FormComboboxTrigger width="shrink" empty={!value}>
            <Stack direction="row" align="center" gap="2" grow>
              <ThemeSwatches themeKey={value} />
              <Text truncate>{THEMES[value]?.name ?? "Select a theme"}</Text>
            </Stack>
          </FormComboboxTrigger>
        </FormControl>
      </PopoverTrigger>
      <FormComboboxContent width="default" align="start">
        <Command>
          <SearchField variant="list" placeholder="Search themes..." />
          <CommandList>
            <CommandEmpty>
              No themes found. Browse{" "}
              <Link href="https://themes.openstatus.dev">
                themes.openstatus.dev
              </Link>
            </CommandEmpty>
            <CommandGroup>
              {THEME_KEYS.map((key) => {
                const { name } = THEMES[key];
                return (
                  <CommandItem
                    key={key}
                    value={key}
                    keywords={[key, name]}
                    onSelect={(v) => {
                      onChange(v as ThemeKey);
                      setOpen(false);
                    }}
                  >
                    <ThemeSwatches themeKey={key} />
                    <Text truncate>{name}</Text>
                    <FormComboboxCheck selected={key === value} />
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </FormComboboxContent>
    </Popover>
  );
}
