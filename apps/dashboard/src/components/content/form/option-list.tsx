"use client";

import { Search } from "@openstatus/icons";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@openstatus/ui/components/ui/input-group";
import { Label } from "@openstatus/ui/components/ui/label";
import { cn } from "@openstatus/ui/lib/utils";
import { useId, useState } from "react";

import { StatusDot, type StatusVariant } from "@/components/common/status/dot";
import { TagDot } from "@/components/content/form/monitor";
import {
  OptionCard,
  OptionCardText,
} from "@/components/content/form/option-card";

type OptionId = string | number;

export type OptionListTag = { name: string; color: string };

export type OptionListLeaf<T extends OptionId = number> = {
  id: T;
  label: string;
  description?: string;
  tags?: OptionListTag[];
  /** A dot before the label; the label is its tooltip and is searchable. */
  status?: { label: string; variant: StatusVariant };
  /** Trailing content, e.g. a provider badge. */
  badge?: React.ReactNode;
  disabled?: boolean;
};

/** A defined `children` array marks a group; its own id is never selected. */
export type OptionListItem<T extends OptionId = number> = OptionListLeaf<T> & {
  children?: OptionListLeaf<T>[];
};

const SEARCH_THRESHOLD = 8;

// The stock checkbox draws a check for "indeterminate"; a dash reads as partial.
const PARTIAL =
  "relative data-[state=indeterminate]:[&_svg]:hidden data-[state=indeterminate]:after:bg-foreground data-[state=indeterminate]:after:absolute data-[state=indeterminate]:after:inset-x-1 data-[state=indeterminate]:after:top-1/2 data-[state=indeterminate]:after:h-0.5 data-[state=indeterminate]:after:-translate-y-1/2 data-[state=indeterminate]:after:rounded-full";

function matches(leaf: OptionListLeaf<OptionId>, query: string) {
  return [
    leaf.label,
    leaf.description,
    leaf.status?.label,
    ...(leaf.tags ?? []).map((t) => t.name),
  ]
    .filter((text) => text !== undefined)
    .some((text) => text.toLowerCase().includes(query));
}

type CheckedState = boolean | "indeterminate";

function stateOf<T extends OptionId>(ids: T[], value: T[]): CheckedState {
  const selected = ids.filter((id) => value.includes(id)).length;
  if (selected === 0) return false;
  return selected === ids.length ? true : "indeterminate";
}

/**
 * A multi-select of bordered option cards with select all, a search once the
 * list is long, tags and one level of groups.
 */
export function OptionList<T extends OptionId = number>({
  items,
  value,
  onValueChange,
  noun = "options",
  mono = false,
  selectAll,
  searchable,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "onChange"> & {
  items: OptionListItem<T>[];
  value: T[];
  onValueChange: (value: T[]) => void;
  /** Plural, for the search placeholder and the empty result. */
  noun?: string;
  /** Descriptions are machine values (URLs, hosts). */
  mono?: boolean;
  /** Defaults to on when more than one option can be toggled. */
  selectAll?: boolean;
  /** Defaults to on above eight options. */
  searchable?: boolean;
}) {
  const uid = useId();
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();

  const leaves = items.flatMap((item) => item.children ?? [item]);
  const showSearch = searchable ?? leaves.length > SEARCH_THRESHOLD;
  const showSelectAll =
    selectAll ?? leaves.filter((leaf) => !leaf.disabled).length > 1;

  const visible = items.flatMap((item): OptionListItem<T>[] => {
    if (item.children === undefined) {
      return !query || matches(item, query) ? [item] : [];
    }
    const children =
      !query || item.label.toLowerCase().includes(query)
        ? item.children
        : item.children.filter((child) => matches(child, query));
    return children.length ? [{ ...item, children }] : [];
  });
  const visibleIds = visible
    .flatMap((item) => item.children ?? [item])
    .filter((leaf) => !leaf.disabled)
    .map((leaf) => leaf.id);

  function toggle(ids: T[], checked: boolean) {
    onValueChange(
      checked
        ? [...new Set([...value, ...ids])]
        : value.filter((id) => !ids.includes(id)),
    );
  }

  function renderLeaf(leaf: OptionListLeaf<T>, nested = false) {
    const id = `${uid}-leaf-${leaf.id}`;
    return (
      <OptionCard
        key={`leaf-${leaf.id}`}
        htmlFor={id}
        className={cn(
          "has-disabled:cursor-not-allowed has-disabled:opacity-60 has-disabled:hover:bg-transparent",
          nested && "rounded-none border-0 border-t pl-10",
        )}
      >
        <Checkbox
          id={id}
          className="mt-0.5"
          checked={value.includes(leaf.id)}
          disabled={leaf.disabled}
          onCheckedChange={(checked) => toggle([leaf.id], checked === true)}
        />
        <OptionCardText>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-5 font-medium">
            {leaf.status ? (
              <StatusDot
                variant={leaf.status.variant}
                title={leaf.status.label}
                aria-hidden={false}
                role="img"
                aria-label={leaf.status.label}
              />
            ) : null}
            {leaf.label}
            {leaf.tags?.map((tag) => (
              <Badge
                key={tag.name}
                variant="outline"
                className="gap-1.5 rounded-full font-normal"
              >
                <TagDot color={tag.color} size="sm" />
                {tag.name}
              </Badge>
            ))}
          </span>
          {leaf.description ? (
            <span
              className={cn(
                "text-muted-foreground text-xs leading-4",
                mono && "truncate font-mono",
              )}
            >
              {leaf.description}
            </span>
          ) : null}
        </OptionCardText>
        {leaf.badge ? (
          <span className="ml-auto shrink-0">{leaf.badge}</span>
        ) : null}
      </OptionCard>
    );
  }

  return (
    <div
      data-slot="option-list"
      role="group"
      aria-label={noun}
      className={cn("@container flex flex-col gap-2", className)}
      {...props}
    >
      {showSearch ? (
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={search}
            placeholder={`Search ${noun}...`}
            aria-label={`Search ${noun}`}
            onChange={(event) => setSearch(event.target.value)}
            // Enter would submit the surrounding form.
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
        </InputGroup>
      ) : null}
      {showSelectAll && visibleIds.length > 0 ? (
        // The transparent border keeps the checkbox on the cards' column.
        <div
          data-slot="option-list-summary"
          className="flex items-center gap-3 border border-transparent px-3 py-1"
        >
          <Checkbox
            id={`${uid}-all`}
            className={PARTIAL}
            checked={stateOf(visibleIds, value)}
            onCheckedChange={(checked) => toggle(visibleIds, checked === true)}
          />
          <Label htmlFor={`${uid}-all`} className="font-normal">
            {query ? "Select all results" : "Select all"}
          </Label>
          <span className="text-muted-foreground ml-auto font-mono text-xs tabular-nums">
            {leaves.filter((leaf) => value.includes(leaf.id)).length}/
            {leaves.length} selected
          </span>
        </div>
      ) : null}
      <div
        data-slot="option-list-items"
        className="grid gap-2 @2xl:grid-cols-2 @5xl:grid-cols-3"
      >
        {visible.map((item) => {
          if (item.children === undefined) return renderLeaf(item);
          const ids = item.children
            .filter((child) => !child.disabled)
            .map((child) => child.id);
          const id = `${uid}-group-${item.id}`;
          return (
            <div
              key={`group-${item.id}`}
              data-slot="option-list-group"
              className="col-span-full overflow-hidden rounded-lg border"
            >
              <Label
                htmlFor={id}
                className="bg-muted/30 hover:bg-muted/50 flex items-center gap-3 p-3 font-medium"
              >
                <Checkbox
                  id={id}
                  className={PARTIAL}
                  checked={stateOf(ids, value)}
                  disabled={ids.length === 0}
                  onCheckedChange={(checked) => toggle(ids, checked === true)}
                />
                {item.label}
                <span className="text-muted-foreground ml-auto font-mono text-xs font-normal tabular-nums">
                  {
                    item.children.filter((child) => value.includes(child.id))
                      .length
                  }
                  /{item.children.length}
                </span>
              </Label>
              {item.children.map((child) => renderLeaf(child, true))}
            </div>
          );
        })}
      </div>
      {visible.length === 0 ? (
        <p className="text-muted-foreground px-3 py-2 text-sm">
          {query ? `No ${noun} match “${search.trim()}”.` : `No ${noun} yet.`}
        </p>
      ) : null}
    </div>
  );
}
