import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@openstatus/ui/components/ui/command";
import { Popover, PopoverTrigger } from "@openstatus/ui/components/ui/popover";
import type { Column } from "@tanstack/react-table";
import type * as React from "react";

import {
  InlineCommandCheck,
  InlineCommandCount,
  InlineCommandMeta,
  InlineCommandContent,
  InlineControlButton,
} from "@/components/common/inline/control";
import { SearchField } from "@/components/common/inline/search-field";
import { TagMark } from "@/components/common/tag/tag";

interface DataTableFacetedFilterProps<TData, TValue> {
  column?: Column<TData, TValue>;
  title?: string;
  options: {
    label: string;
    value: string | number;
    icon?: React.ComponentType<{ className?: string }>;
    /** A swatch before the label, like a tag's own colour. */
    color?: string;
  }[];
}

export function DataTableFacetedFilter<TData, TValue>({
  column,
  title,
  options,
}: DataTableFacetedFilterProps<TData, TValue>) {
  const facets = column?.getFacetedUniqueValues();
  const selectedValues = new Set(
    column?.getFilterValue() as (string | number)[],
  );

  const selected = options.filter((option) => selectedValues.has(option.value));

  return (
    <Popover>
      <PopoverTrigger asChild>
        <InlineControlButton label={title ?? "Filter"}>
          {selected.length === 0 ? (
            <span className="text-muted-foreground">Any</span>
          ) : selected.length > 2 ? (
            `${selected.length} selected`
          ) : (
            selected.map((option) => option.label).join(", ")
          )}
        </InlineControlButton>
      </PopoverTrigger>
      <InlineCommandContent align="start">
        <Command>
          <SearchField
            variant="list"
            placeholder={title ? `Search ${title.toLowerCase()}…` : "Search…"}
          />
          <CommandList>
            <CommandEmpty>No results found.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const isSelected = selectedValues.has(option.value);
                return (
                  <CommandItem
                    key={option.value}
                    onSelect={() => {
                      if (isSelected) {
                        selectedValues.delete(option.value);
                      } else {
                        selectedValues.add(option.value);
                      }
                      const filterValues = Array.from(selectedValues);
                      column?.setFilterValue(
                        filterValues.length ? filterValues : undefined,
                      );
                    }}
                  >
                    <InlineCommandCheck checked={isSelected} />
                    <span className="truncate">{option.label}</span>
                    <InlineCommandMeta>
                      {option.icon && (
                        <option.icon className="text-muted-foreground h-4 w-4" />
                      )}
                      {option.color ? <TagMark color={option.color} /> : null}
                      {facets ? (
                        <InlineCommandCount>
                          {facets.get(option.value) ?? 0}
                        </InlineCommandCount>
                      ) : null}
                    </InlineCommandMeta>
                  </CommandItem>
                );
              })}
            </CommandGroup>
            {selectedValues.size > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem
                    onSelect={() => column?.setFilterValue(undefined)}
                  >
                    {/* an empty check slot, so the text starts where the rows' does */}
                    <InlineCommandCheck checked={false} />
                    Clear filters
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </InlineCommandContent>
    </Popover>
  );
}
