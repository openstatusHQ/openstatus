"use client";

import { ArrowUpRight, ChevronRight } from "@openstatus/icons";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@openstatus/ui/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@openstatus/ui/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { cn } from "@openstatus/ui/lib/utils";
import NextLink from "next/link";
import * as React from "react";

import { BareSelectTrigger } from "@/components/common/inline/control";
import {
  pairActionClassName,
  pairClassName,
} from "@/components/common/inline/pair";
import { Link } from "@/components/common/link/link";
import {
  DetailSectionCount,
  DetailSectionTitle,
} from "@/components/content/detail/detail";
import {
  Property,
  PropertyLabel,
  PropertyLink,
  PropertyList,
  PropertyMenuContent,
  PropertyMenuTrigger,
  PropertySelectItem,
  PropertySelectTrigger,
  PropertySkeleton,
  PropertyText,
  PropertyValue,
} from "@/components/content/detail/property-list";
import {
  AppPanelClosedOnly,
  useAppPanel,
} from "@/components/content/layout/app-panel";

// Definitions render twice at once (line + panel): keep state, ids and
// controlled `open` out of them. Usage: fixtures/properties.tsx.

type Mode = "panel" | "inline";
const ModeContext = React.createContext<Mode>("panel");
/** Inline only: the enclosing section stays out of the line. */
const HiddenContext = React.createContext(false);

// "+N more" is a CSS counter over hidden markers, so it is right in the
// server HTML.

export function PropertiesPanel({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <ModeContext.Provider value="panel">
      <HiddenContext.Provider value={false}>
        <div
          data-slot="properties-panel"
          className={cn("flex flex-col gap-4", className)}
          {...props}
        >
          {children}
        </div>
      </HiddenContext.Provider>
    </ModeContext.Provider>
  );
}

/** The line under the title. Needs `AppPanelProvider` above it. */
export function PropertiesInline({
  children,
  className,
  ...props
}: React.ComponentProps<"ul">) {
  const { toggle } = useAppPanel();
  return (
    <ModeContext.Provider value="inline">
      <HiddenContext.Provider value={false}>
        <AppPanelClosedOnly>
          <ul
            data-slot="properties-inline"
            aria-label="Properties"
            className={cn(
              "relative flex items-center gap-x-4 gap-y-0.5 text-sm [counter-reset:properties-hidden] md:flex-wrap",
              // The ramp is as wide as the bled gutter: at either end of the
              // scroll it covers only padding, so only the side with more
              // content fades. No scroll listener, right on first paint.
              "max-md:-mx-4 max-md:[scrollbar-width:none] max-md:overflow-x-auto max-md:overscroll-x-contain max-md:[mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-1rem),transparent)] max-md:px-4 max-md:[&::-webkit-scrollbar]:hidden",
              // room for focus rings inside the scroller, which clips both axes
              "-my-1 py-1 pointer-coarse:-my-2",
              "[&:has([data-slot=properties-inline-hidden])>[data-slot=properties-inline-more]]:flex",
              className,
            )}
            {...props}
          >
            {children}
            <li
              data-slot="properties-inline-more"
              className="-mx-1.5 hidden shrink-0"
            >
              {/* Chrome does not expose a CSS counter to assistive tech */}
              <button
                type="button"
                aria-label="More properties"
                onClick={toggle}
                className={cn(
                  pairClassName,
                  pairActionClassName,
                  "text-muted-foreground",
                )}
              >
                <span
                  data-slot="properties-inline-count"
                  className={cn(
                    valueClassName,
                    "text-muted-foreground font-sans",
                  )}
                />
              </button>
            </li>
          </ul>
        </AppPanelClosedOnly>
      </HiddenContext.Provider>
    </ModeContext.Provider>
  );
}

type PropertySectionProps = {
  label: string;
  /** Mono and muted after the label in the panel: `Monitors 4`; none for 0. */
  count?: number;
  /** Free markup as children; the line shows `label summary`, which opens them. */
  summary?: React.ReactNode;
  /** The summary is a placeholder, like `None` for an empty list. */
  muted?: boolean;
  /** "hide": panel only; counts towards "+N more". */
  inline?: "show" | "hide";
  /** A muted sentence under the rows, panel only. */
  note?: React.ReactNode;
  children: React.ReactNode;
};

export function PropertySection({
  label,
  count,
  summary,
  muted,
  inline = "show",
  note,
  children,
}: PropertySectionProps) {
  const mode = React.useContext(ModeContext);
  const hidden = React.useContext(HiddenContext);
  const list = summary !== undefined;

  if (mode === "panel") {
    return (
      <Collapsible
        defaultOpen
        data-slot="property-section"
        className="group/property-section flex flex-col gap-1"
      >
        <DetailSectionTitle className="-mx-1">
          <CollapsibleTrigger
            data-slot="property-section-trigger"
            className="hover:text-foreground focus-visible:ring-ring/50 flex h-8 w-full items-center gap-1.5 rounded-md px-1 text-left uppercase transition-colors duration-150 ease-out outline-none focus-visible:ring-3"
          >
            <span className="truncate">{label}</span>
            {count ? (
              <DetailSectionCount className="ml-0">{count}</DetailSectionCount>
            ) : null}
            <ChevronRight
              aria-hidden
              className="size-3.5 shrink-0 transition-transform duration-150 ease-out group-data-[state=open]/property-section:rotate-90 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
        </DetailSectionTitle>
        <CollapsibleContent className="flex flex-col gap-2">
          {list ? children : <PropertyList>{children}</PropertyList>}
          {note ? (
            <p className="text-muted-foreground text-sm text-pretty">{note}</p>
          ) : null}
        </CollapsibleContent>
      </Collapsible>
    );
  }

  // an empty list says nothing on the line; the panel is where it is filled
  if (hidden || inline === "hide" || (list && muted)) {
    if (list) return <HiddenMarker />;
    return (
      <HiddenContext.Provider value={true}>{children}</HiddenContext.Provider>
    );
  }
  if (!list) return <>{children}</>;

  return (
    <li data-slot="property-item" className={itemClassName}>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(pairClassName, pairActionClassName)}
          >
            <PairLabel>{label}</PairLabel>
            <span
              className={cn(valueClassName, muted && "text-muted-foreground")}
            >
              <Truncate>{summary}</Truncate>
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={8}
          className={popoverClassName}
        >
          <PropertiesPanel className="max-w-90">
            <section
              data-slot="property-section"
              className="flex flex-col gap-1"
            >
              {/* no heading: the pair that opened this already names it */}
              {children}
              {note ? (
                <p className="text-muted-foreground text-sm text-pretty">
                  {note}
                </p>
              ) : null}
            </section>
          </PropertiesPanel>
        </PopoverContent>
      </Popover>
    </li>
  );
}

export type PropertyOption = {
  value: string;
  label: string;
  /** Offered but not pickable, like a transition the status does not allow. */
  disabled?: boolean;
};

type PropertyItemBase = {
  /** A plain string: it names the value for assistive tech, `Severity: Major`. */
  label: string;
  /** A `StatusDot` before the value. The only colour on the line. */
  icon?: React.ReactNode;
  /** "hide": panel only, counted in "+N more". A node replaces the value on the line. */
  inline?: "show" | "hide" | React.ReactNode;
  /** false: line only, like that window. */
  panel?: boolean;
  /** The label is itself a value, like a variable name: mono. */
  mono?: boolean;
  /** A number that updates in place: tabular figures in the panel row. */
  tabular?: boolean;
  /** The value is a placeholder (`Not published`): muted in both renders. */
  muted?: boolean;
  /** Loading: a skeleton in place of the value, nothing to act on. */
  pending?: boolean;
  /** Read-only in this state: closed incident, no allowed transition. */
  disabled?: boolean;
  /** A change is being saved: the value stays, the control is inert. */
  saving?: boolean;
};

type ReadOnly = {
  /** The value. `null`/`undefined` render a muted em dash. */
  children?: React.ReactNode;
  options?: never;
  menu?: never;
  editor?: never;
  href?: never;
};

type Options = {
  /** Pick one: a select in the panel, a radio menu from the line. */
  options: PropertyOption[];
  value: string;
  /** Called with the picked value; keep `value` to veto (confirm first). */
  onValueChange: (value: string) => void;
  /** An option's look in the trigger and the list: a dot, an avatar. */
  renderOption?: (option: PropertyOption) => React.ReactNode;
  children?: never;
  menu?: never;
  editor?: never;
  href?: never;
};

type Menu = {
  children: React.ReactNode;
  /**
   * Actions on the value (`DropdownMenuItem`s, separators, a
   * `PropertyMenuNote`): the same menu in the panel row and from the line.
   */
  menu: React.ReactNode;
  options?: never;
  editor?: never;
  href?: never;
};

type Editor = {
  children?: React.ReactNode;
  /**
   * In place in the panel row, in a popover from the line; with
   * `panel={false}` it is the popover's whole body.
   */
  editor: React.ReactNode;
  options?: never;
  menu?: never;
  href?: never;
};

type Href = {
  children: React.ReactNode;
  href: string;
  /** Opens in a new tab, with an arrow. */
  external?: boolean;
  options?: never;
  menu?: never;
  editor?: never;
};

export type PropertyItemProps = PropertyItemBase &
  (ReadOnly | Options | Menu | Editor | Href);

export function PropertyItem(props: PropertyItemProps) {
  const mode = React.useContext(ModeContext);
  const hidden = React.useContext(HiddenContext);
  const { label, icon, inline = "show", panel = true } = props;

  if (mode === "panel") {
    if (!panel) return null;
    return (
      <Property data-slot="property-item">
        <PropertyLabel mono={props.mono} title={label}>
          {label}
        </PropertyLabel>
        <PropertyValue tabular={props.tabular} wrap={"editor" in props}>
          <PanelValue {...props} />
        </PropertyValue>
      </Property>
    );
  }

  if (hidden || inline === "hide") return panel ? <HiddenMarker /> : null;
  // A placeholder (`No subscribers`) says nothing on the line. It stays only
  // where the line is how you fill it: a row with a control of its own.
  if (props.muted && (props.disabled || isReadOnly(props))) {
    return panel ? <HiddenMarker /> : null;
  }

  const display =
    inline !== "show" ? (
      inline
    ) : (
      <>
        <IconBox>{icon}</IconBox>
        <Truncate>{valueOf(props)}</Truncate>
      </>
    );
  const value = (
    <span
      className={cn(valueClassName, props.muted && "text-muted-foreground")}
    >
      {display}
    </span>
  );

  if (props.pending || props.disabled || isReadOnly(props)) {
    return (
      <li data-slot="property-item" className={cn(pairClassName, "min-w-0")}>
        <PairLabel mono={props.mono}>{label}</PairLabel>
        {props.pending ? <PropertySkeleton /> : value}
      </li>
    );
  }

  const trigger = (
    <button
      type="button"
      disabled={props.saving}
      aria-busy={props.saving}
      className={cn(pairClassName, pairActionClassName)}
    >
      <PairLabel mono={props.mono}>{label}</PairLabel>
      {value}
    </button>
  );

  let control: React.ReactNode;
  if (props.options) {
    // the panel's select, from the line: same list, same check, same items
    control = (
      <Select
        value={props.value}
        onValueChange={props.onValueChange}
        disabled={props.saving}
      >
        <BareSelectTrigger>{trigger}</BareSelectTrigger>
        <SelectContent
          position="popper"
          align="start"
          collisionPadding={8}
          className={menuClassName}
        >
          {props.options.map((option) => (
            <PropertySelectItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              {props.renderOption?.(option) ?? option.label}
            </PropertySelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (props.menu) {
    control = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          collisionPadding={8}
          className={menuClassName}
        >
          {props.menu}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  } else if (props.editor) {
    control = (
      <Popover>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={8}
          className={popoverClassName}
        >
          <PropertiesPanel className="max-w-90">
            <PropertyList>
              {panel ? (
                <Property>
                  <PropertyLabel mono={props.mono}>{label}</PropertyLabel>
                  <PropertyValue wrap>{props.editor}</PropertyValue>
                </Property>
              ) : (
                props.editor
              )}
            </PropertyList>
          </PropertiesPanel>
        </PopoverContent>
      </Popover>
    );
  } else if (props.href) {
    const external = props.external || props.href.startsWith("http");
    control = (
      <NextLink
        href={props.href}
        className={cn(pairClassName, pairActionClassName)}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        <PairLabel mono={props.mono}>{label}</PairLabel>
        {value}
        {props.external ? (
          <ArrowUpRight
            aria-hidden
            className="text-muted-foreground size-3.5 shrink-0"
          />
        ) : null}
      </NextLink>
    );
  }

  return (
    <li data-slot="property-item" className={itemClassName}>
      {control}
    </li>
  );
}

function PanelValue(props: PropertyItemProps) {
  const { label, icon } = props;
  if (props.pending) return <PropertySkeleton />;

  if (props.options && !props.disabled) {
    const { renderOption } = props;
    return (
      <Select
        value={props.value}
        onValueChange={props.onValueChange}
        disabled={props.saving}
      >
        <PropertySelectTrigger
          aria-busy={props.saving}
          aria-label={label}
          title={props.options.find((o) => o.value === props.value)?.label}
        >
          <SelectValue placeholder={<Dash />} />
        </PropertySelectTrigger>
        {/* under the trigger and as wide, inside the panel's edge */}
        <SelectContent
          position="popper"
          align="start"
          collisionPadding={8}
          className={selectContentClassName}
        >
          {props.options.map((option) => (
            <PropertySelectItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              {renderOption?.(option) ?? option.label}
            </PropertySelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (props.menu && !props.disabled) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <PropertyMenuTrigger
            placeholder={props.muted}
            disabled={props.saving}
            aria-busy={props.saving}
          >
            <span className="sr-only">{label}: </span>
            <IconBox>{icon}</IconBox>
            <Truncate>{props.children}</Truncate>
          </PropertyMenuTrigger>
        </DropdownMenuTrigger>
        <PropertyMenuContent>{props.menu}</PropertyMenuContent>
      </DropdownMenu>
    );
  }
  if (props.editor && !props.disabled) return props.editor;
  if (props.href) {
    if (props.external) {
      return (
        <PropertyLink href={props.href} title={titleOf(props.children)}>
          <IconBox>{icon}</IconBox>
          {props.children}
        </PropertyLink>
      );
    }
    return (
      <>
        <IconBox>{icon}</IconBox>
        <Link
          href={props.href}
          weight="normal"
          truncate
          title={titleOf(props.children)}
        >
          {props.children}
        </Link>
      </>
    );
  }
  const value = valueOf(props);
  return (
    <>
      <IconBox>{icon}</IconBox>
      {props.muted ? (
        <PropertyText className="text-muted-foreground">{value}</PropertyText>
      ) : (
        <Truncate>{value}</Truncate>
      )}
    </>
  );
}

function isReadOnly(props: PropertyItemProps) {
  return !props.options && !props.menu && !props.editor && !props.href;
}

/** What the value reads as, outside a control. */
function valueOf(props: PropertyItemProps): React.ReactNode {
  if (props.options) {
    const current = props.options.find((o) => o.value === props.value);
    if (!current) return null;
    return props.renderOption?.(current) ?? current.label;
  }
  return props.children;
}

function isEmpty(node: React.ReactNode) {
  return node === null || node === undefined || node === false || node === "";
}

/**
 * A dot and an avatar both end where a dot does, so values after an icon
 * start on one x whichever control holds them.
 */
function IconBox({ children }: { children: React.ReactNode }) {
  if (isEmpty(children)) return null;
  return (
    <span
      data-slot="property-icon"
      className="inline-flex min-w-2 shrink-0 items-center justify-center"
    >
      {children}
    </span>
  );
}

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

/** The full value on hover, for a string the row may clip. */
function titleOf(node: React.ReactNode) {
  return typeof node === "string" ? node : undefined;
}

/** Strings truncate; nodes bring their own layout (`Text truncate`). */
function Truncate({ children }: { children: React.ReactNode }) {
  if (isEmpty(children)) return <Dash />;
  if (typeof children === "string" || typeof children === "number") {
    return <PropertyText>{children}</PropertyText>;
  }
  return <>{children}</>;
}

function PairLabel({
  children,
  mono,
}: {
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <span
      className={cn(
        "text-muted-foreground shrink-0 font-sans",
        mono && "font-mono",
      )}
    >
      {children}
      {/* "Severity: Major" for assistive tech, without a visible colon.
          Not sr-only: an absolute box would read as "Severity : Major". */}
      <span data-slot="property-label-colon">:</span>
    </span>
  );
}

function HiddenMarker() {
  return (
    <li
      aria-hidden
      data-slot="properties-inline-hidden"
      className="pointer-events-none absolute size-0 overflow-hidden [counter-increment:properties-hidden]"
    />
  );
}

const valueClassName =
  "text-foreground inline-flex max-w-60 min-w-0 items-center gap-1.5 font-mono tabular-nums";

// max-w-full: below md the line is one row; a pair never outgrows its strip
// the negative margin lives on the `li`: on the pair it would eat into `max-w-full`
const itemClassName = "-mx-1.5 flex max-w-full min-w-0 shrink-0";

const menuClassName = "max-w-72 min-w-48";

// as wide as the trigger; the viewport's own min-width would add the border
const selectContentClassName =
  "w-(--radix-select-trigger-width) *:data-radix-select-viewport:min-w-0";

// as wide as its rows need: the panel inside caps it, the screen bounds it
const popoverClassName =
  "max-h-80 w-fit max-w-(--radix-popover-content-available-width) min-w-56 overflow-y-auto p-3";
