"use client";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@openstatus/ui/components/ui/command";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import { timeZoneShortName } from "@openstatus/utils";
import { useMemo, useState } from "react";

import { SearchField } from "@/components/common/inline/search-field";
import {
  PropertyMenuTrigger,
  PropertyText,
} from "@/components/content/detail/property-list";
import {
  FormComboboxCheck,
  FormComboboxContent,
  FormComboboxTrigger,
} from "@/components/content/form/parts";
import {
  timeZoneSearchKeywords,
  timeZoneSearchScore,
} from "@/components/forms/status-page/timezone-search";

// "Asia/Tokyo (GMT+9)": the zone and the short name readers know it by.
function zoneLabel(timeZone: string) {
  const name = timeZoneShortName(timeZone);
  return name === timeZone ? timeZone : `${timeZone} (${name})`;
}

/** Every IANA time zone, searchable by city, country and offset. */
export function TimezoneCombobox({
  value,
  onValueChange,
  layout = "form",
  ...props
}: Omit<
  React.ComponentProps<typeof FormComboboxTrigger>,
  "value" | "children"
> & {
  value: string;
  onValueChange: (zone: string) => void;
  /** "row": borderless, for the value column of a panel row. */
  layout?: "form" | "row";
}) {
  const [open, setOpen] = useState(false);
  // Built on first open, not on mount: the search keywords take ~100 ms.
  const [opened, setOpened] = useState(false);
  if (open && !opened) setOpened(true);
  const zones = useMemo(
    () =>
      opened
        ? // some engines list UTC themselves, others do not
          [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])].map(
            (zone) => ({
              zone,
              label: zoneLabel(zone),
              keywords: timeZoneSearchKeywords(zone),
            }),
          )
        : [],
    [opened],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {layout === "row" ? (
          <PropertyMenuTrigger
            id={props.id}
            role="combobox"
            aria-expanded={open}
            disabled={props.disabled}
          >
            {/* the column is narrow: the zone alone, as the properties show it */}
            <PropertyText>{value}</PropertyText>
          </PropertyMenuTrigger>
        ) : (
          <FormComboboxTrigger aria-expanded={open} weight="normal" {...props}>
            {zoneLabel(value)}
          </FormComboboxTrigger>
        )}
      </PopoverTrigger>
      <FormComboboxContent>
        <Command filter={timeZoneSearchScore}>
          <SearchField variant="list" placeholder="Search time zone..." />
          <CommandList>
            <CommandEmpty>No time zone found.</CommandEmpty>
            <CommandGroup>
              {zones.map(({ zone, label, keywords }) => (
                <CommandItem
                  key={zone}
                  value={zone}
                  keywords={keywords}
                  onSelect={() => {
                    onValueChange(zone);
                    setOpen(false);
                  }}
                >
                  <FormComboboxCheck side="start" selected={zone === value} />
                  {label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </FormComboboxContent>
    </Popover>
  );
}
