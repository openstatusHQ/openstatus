import type { PageComponentImpact } from "@openstatus/db/src/schema/page_components/constants";
import { Add } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { CommandItem } from "@openstatus/ui/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { PopoverContent } from "@openstatus/ui/components/ui/popover";
import { SelectTrigger } from "@openstatus/ui/components/ui/select";
import { cn } from "@openstatus/ui/lib/utils";
import { Fragment } from "react";

import { SearchField } from "@/components/common/inline/search-field";
import { StatusDot } from "@/components/common/status/dot";
import {
  type OrderedComponent,
  toComponentSections,
} from "@/data/page-components.client";
import { impactDisplay } from "@/data/status-report-updates.client";

export function ComponentList({
  children,
  className,
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="component-list"
      // min-w-0: as a grid item (FormItem) the list would otherwise grow to
      // its longest name and scroll sideways instead of truncating it
      className={cn("flex min-w-0 flex-col gap-1.5 text-sm", className)}
      {...props}
    >
      {children}
    </ul>
  );
}

/**
 * `fold` on the item, its name, actions and select trigger: on phones the
 * name takes one line and the picker the next.
 */
export function ComponentListItem({
  children,
  className,
  fold,
  ...props
}: React.ComponentProps<"li"> & { fold?: boolean }) {
  return (
    <li
      data-slot="component-list-item"
      className={cn(
        "group flex min-h-7 items-center gap-2",
        fold && "flex-wrap sm:flex-nowrap",
        className,
      )}
      {...props}
    >
      {children}
    </li>
  );
}

/** `group` renders muted after the name for components in a group. */
export function ComponentListName({
  children,
  group,
  fold,
  className,
  ...props
}: React.ComponentProps<"span"> & { group?: string | null; fold?: boolean }) {
  return (
    <span
      data-slot="component-list-name"
      className={cn(
        "truncate font-mono",
        fold && "min-w-0 flex-1 sm:flex-initial",
        className,
      )}
      {...props}
    >
      {children}
      {group ? (
        <span className="text-muted-foreground ml-1.5">{group}</span>
      ) : null}
    </span>
  );
}

/** Dot + label for an impact; nullish reads as untriaged. */
export function ComponentImpact({
  impact,
  tone,
  truncate,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  impact: PageComponentImpact | null | undefined;
  /** Inherits when unset. */
  tone?: "foreground" | "muted";
  /** Shrinks with its container and ellipsizes the label, for a fixed-width select trigger. */
  truncate?: boolean;
}) {
  const display = impactDisplay(impact);
  return (
    <span
      data-slot="component-impact"
      className={cn(
        "inline-flex items-center gap-1.5 font-mono",
        truncate ? "min-w-0" : "shrink-0",
        tone === "foreground" && "text-foreground",
        tone === "muted" && "text-muted-foreground",
        className,
      )}
      {...props}
    >
      <StatusDot variant={display.variant} />
      <span className="truncate">{display.label}</span>
    </span>
  );
}

/** Right-aligned controls on a row, like `DetailActions`. */
export function ComponentListActions({
  children,
  className,
  fold,
  ...props
}: React.ComponentProps<"div"> & { fold?: boolean }) {
  return (
    <div
      data-slot="component-list-actions"
      className={cn(
        "ml-auto flex shrink-0 items-center gap-1.5",
        fold && "basis-full sm:basis-auto",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function ComponentListEmpty({
  children = "No components affected.",
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="component-list-empty"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    >
      {children}
    </p>
  );
}

// Borderless until hovered, like PropertySelectTrigger.
export function ComponentListSelectTrigger({
  className,
  fold,
  mono,
  ...props
}: React.ComponentProps<typeof SelectTrigger> & {
  /** Phones: fills the folded line, -ml-3 puts its text on the name's edge. */
  fold?: boolean;
  mono?: boolean;
}) {
  return (
    <SelectTrigger
      size="sm"
      className={cn(
        "hover:bg-accent dark:hover:bg-accent/50 data-[state=open]:bg-accent border-transparent bg-transparent shadow-none dark:bg-transparent",
        fold && "-ml-3 w-auto min-w-0 flex-1 sm:ml-0 sm:flex-none",
        mono && "font-mono",
        className,
      )}
      {...props}
    />
  );
}

export function ComponentListRemove({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("text-muted-foreground size-7", className)}
      {...props}
    />
  );
}

/** Popover body of a searchable component picker. */
export function ComponentPickerContent({
  className,
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return <PopoverContent className={cn("w-64 p-0", className)} {...props} />;
}

export function ComponentPickerInput(
  props: Omit<React.ComponentProps<typeof SearchField>, "variant">,
) {
  return <SearchField variant="list" {...props} />;
}

export function ComponentPickerItem({
  className,
  ...props
}: React.ComponentProps<typeof CommandItem>) {
  return <CommandItem className={cn("font-mono", className)} {...props} />;
}

/**
 * Adds one of `components` not yet on the list, in page order: a group's
 * members sit under its label, runs of ungrouped components in between,
 * separated. Renders nothing once everything is added, unless a
 * `placeholder` explains the empty state.
 */
export function ComponentListAdd({
  components,
  groups = [],
  onAdd,
  disabled = false,
  placeholder,
  className,
}: {
  components: OrderedComponent[];
  groups?: { id: number; name: string }[];
  onAdd: (id: number) => void;
  disabled?: boolean;
  /** Shown as a disabled button when there is nothing to add. */
  placeholder?: string;
  className?: string;
}) {
  const sections = toComponentSections(components, groups);
  // -ml-2.5 puts the label on the names' edge
  const buttonClassName = cn(
    "text-muted-foreground -ml-2.5 h-7 self-start font-normal",
    className,
  );

  if (components.length === 0) {
    if (!placeholder) return null;
    return (
      <Button variant="ghost" size="sm" className={buttonClassName} disabled>
        <Add />
        {placeholder}
      </Button>
    );
  }

  const item = (c: OrderedComponent) => (
    <DropdownMenuItem
      key={c.id}
      className="font-mono"
      onSelect={() => onAdd(c.id)}
    >
      {c.name}
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={buttonClassName}
          disabled={disabled}
        >
          <Add />
          {placeholder ?? "Add component"}
        </Button>
      </DropdownMenuTrigger>
      {/* long pages: cap at 20rem, still bounded by the viewport on short screens */}
      <DropdownMenuContent
        align="start"
        className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))]"
      >
        {sections.map((section, i) => {
          const key = section.group?.id ?? `ungrouped-${i}`;
          return (
            <Fragment key={key}>
              {i > 0 ? <DropdownMenuSeparator /> : null}
              {section.group ? (
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                    {section.group.name}
                  </DropdownMenuLabel>
                  {section.items.map(item)}
                </DropdownMenuGroup>
              ) : (
                section.items.map(item)
              )}
            </Fragment>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
