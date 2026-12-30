"use client";

import { Error as ErrorIcon, Warning } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";
import * as React from "react";

import { SearchField } from "@/components/common/inline/search-field";
import {
  DetailSectionCount,
  DetailSectionTitle,
} from "@/components/content/detail/detail";
import {
  Property,
  PropertyInput,
  PropertyLabel,
  PropertyList,
  PropertySelectTrigger,
  PropertyValue,
} from "@/components/content/detail/property-list";

type Glyph = React.ComponentType<{ className?: string }>;

/**
 * A form in the right panel, in place of the page's properties: what is
 * selected on the page, edited where its properties would be.
 */
export function PanelForm(props: { children: React.ReactNode }) {
  return <Stack data-slot="panel-form" direction="column" gap="4" {...props} />;
}

/** An icon-only control in a panel form: its label is also its tooltip. */
export function PanelIconButton({
  label,
  icon,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children" | "aria-label"> & {
  label: string;
  icon: Glyph;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} {...props}>
          <Icon icon={icon} tone="muted" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A section of the form, headed like a `PropertySection`: a small uppercase
 * label with a count or actions at its right edge. `lead` is the form's
 * first section, named after what is selected: below xl the panel is a sheet
 * whose own header carries that name and the actions (`AppPanel`'s `heading`
 * and `actions`), so the lead's heading row is left out there.
 */
export function PanelSection({
  label,
  count,
  actions,
  lead,
  children,
}: {
  label: string;
  /** Mono and muted at the right edge; none for 0. */
  count?: number;
  /** Actions on what the section edits, at the right edge. */
  actions?: React.ReactNode;
  lead?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <section
      data-slot="panel-section"
      className={cn(
        "flex flex-col gap-1",
        // in the sheet the label is the header, so the content starts under
        // its rule: the same 16px as the sides
        lead && "max-xl:pt-3",
      )}
    >
      <div
        className={cn(
          "flex h-8 items-center gap-1.5",
          // the count ends where the rows' chevrons do; a button has its own inset
          !actions && "pr-2",
          lead && "max-xl:hidden",
        )}
      >
        <DetailSectionTitle className="min-w-0 flex-1 truncate uppercase">
          {label}
        </DetailSectionTitle>
        {count ? <DetailSectionCount>{count}</DetailSectionCount> : null}
        {actions}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

/** The rows of a section: label on the left, control in the value column. */
export function PanelRows(props: { children: React.ReactNode }) {
  return <PropertyList {...props} />;
}

/**
 * One value and its label, laid out as a property. The control is one of the
 * borderless property controls (`PropertySelectTrigger`, `PropertyInput`,
 * `PanelDuration`), so it reads as a value until it is hovered or focused.
 */
export function PanelRow({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <Property data-slot="panel-row">
      <PropertyLabel>
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
      </PropertyLabel>
      <PropertyValue>{children}</PropertyValue>
    </Property>
  );
}

/** A number and its unit in one value column: "5 minutes". Fill the unit with a `Select`'s parts. */
export function PanelAmount({
  unit,
  ...props
}: React.ComponentProps<typeof PropertyInput> & {
  /** The unit's control: a `PanelUnitTrigger` inside a `Select`. */
  unit: React.ReactNode;
}) {
  return (
    <>
      <PropertyInput
        inputMode="numeric"
        className="w-10 flex-none tabular-nums"
        {...props}
      />
      {unit}
    </>
  );
}

/** The unit beside a `PanelAmount`: takes the rest of the value column. */
export function PanelUnitTrigger(
  props: React.ComponentProps<typeof PropertySelectTrigger>,
) {
  return <PropertySelectTrigger className="ml-0 w-auto flex-1" {...props} />;
}

export type PanelChecklistItem<T extends string | number> = {
  id: T;
  label: string;
  /** Before the name: a `StatusDot` for what the option stands for. */
  mark?: React.ReactNode;
  /** What the row carries beside its name: a provider, a kind. */
  meta?: string;
  /** The glyph of `meta`, after it: at the row's edge the glyphs line up, whatever the word's length. */
  metaIcon?: Glyph;
};

const SEARCH_THRESHOLD = 8;

/**
 * A list to tick from, as plain rows on the properties' grid: the name, and
 * its `meta` at the right edge. A search appears once the list is long.
 */
export function PanelChecklist<T extends string | number>({
  noun,
  items,
  value,
  onValueChange,
}: {
  /** Plural: names the group, the search and the empty result. */
  noun: string;
  items: PanelChecklistItem<T>[];
  value: T[];
  onValueChange: (value: T[]) => void;
}) {
  const uid = React.useId();
  const [search, setSearch] = React.useState("");
  const query = search.trim().toLowerCase();
  const visible = query
    ? items.filter((item) =>
        `${item.label} ${item.meta ?? ""}`.toLowerCase().includes(query),
      )
    : items;
  return (
    <div
      data-slot="panel-checklist"
      role="group"
      aria-label={noun}
      className="flex flex-col gap-1"
    >
      {items.length > SEARCH_THRESHOLD ? (
        <SearchField
          type="search"
          className="h-8 w-full lg:w-full"
          value={search}
          placeholder={`Search ${noun}...`}
          aria-label={`Search ${noun}`}
          onValueChange={setSearch}
        />
      ) : null}
      {visible.map((item) => {
        const id = `${uid}-${item.id}`;
        return (
          <label
            key={item.id}
            htmlFor={id}
            // bleeds 8px like the property controls, so the checkbox sits on the labels' edge
            className="hover:bg-accent -mx-2 flex min-h-8 items-center gap-2 rounded-md px-2 text-sm pointer-coarse:min-h-11"
          >
            <Checkbox
              id={id}
              checked={value.includes(item.id)}
              onCheckedChange={(checked) =>
                onValueChange(
                  checked === true
                    ? [...value, item.id]
                    : value.filter((v) => v !== item.id),
                )
              }
            />
            {item.mark}
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.meta ? (
              <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 font-mono text-xs">
                {item.meta}
                {item.metaIcon ? <item.metaIcon className="size-3.5" /> : null}
              </span>
            ) : null}
          </label>
        );
      })}
      {visible.length === 0 ? (
        <p className="text-muted-foreground flex min-h-8 items-center text-sm">
          {query ? `No ${noun} match “${search.trim()}”.` : `No ${noun} yet.`}
        </p>
      ) : null}
    </div>
  );
}

/** A line under a row or a list: what it does, or what is wrong with it. */
export function PanelHint({
  tone = "muted",
  children,
}: {
  tone?: "muted" | "destructive" | "warning";
  children: React.ReactNode;
}) {
  return (
    <Text data-slot="panel-hint" tone={tone} size="xs">
      {children}
    </Text>
  );
}

/** What is wrong with what the form edits, errors and warnings alike. */
export function PanelIssues({
  issues,
}: {
  issues: { key: string; severity: "error" | "warning"; text: string }[];
}) {
  if (issues.length === 0) return null;
  return (
    <Stack data-slot="panel-issues" as="ul" direction="column" gap="1">
      {issues.map((issue) => {
        // the mark the canvas and the issues list put on the same finding
        const Mark = issue.severity === "error" ? ErrorIcon : Warning;
        return (
          <li
            key={issue.key}
            className={cn(
              "flex items-start gap-1.5 text-xs",
              issue.severity === "error" ? "text-destructive" : "text-warning",
            )}
          >
            <Mark aria-hidden className="mt-px size-3.5 shrink-0" />
            {issue.text}
          </li>
        );
      })}
    </Stack>
  );
}

/** A row of the form's own small actions: "Add condition", "Remove hours". */
export function PanelActions(props: { children: React.ReactNode }) {
  return <Stack data-slot="panel-actions" direction="row" gap="2" {...props} />;
}
