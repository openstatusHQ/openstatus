"use client";

import { ChevronDown, Sidebar as SidebarIcon } from "@openstatus/icons";
import {
  ButtonGroup,
  ButtonGroupText,
} from "@openstatus/ui/components/ui/button-group";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@openstatus/ui/components/ui/collapsible";
import {
  InputGroup,
  InputGroupInput,
} from "@openstatus/ui/components/ui/input-group";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@openstatus/ui/components/ui/sidebar";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { Tabs, TabsList } from "@openstatus/ui/components/ui/tabs";
import { Tooltip, TooltipTrigger } from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

import { IconButton } from "@/components/common/button/icon-button";
import { TooltipContentShortcut } from "@/components/common/tooltip-shortcut";

export function SidebarPanelHeader({
  className,
  ...props
}: React.ComponentProps<typeof SidebarHeader>) {
  return (
    <SidebarHeader
      className={cn("border-border border-b px-3 font-medium", className)}
      {...props}
    />
  );
}

export function SidebarPanelContent({
  className,
  ...props
}: React.ComponentProps<typeof SidebarContent>) {
  return <SidebarContent className={cn("pb-2", className)} {...props} />;
}

export function SidebarPanelFooter({
  className,
  ...props
}: React.ComponentProps<typeof SidebarFooter>) {
  return (
    <SidebarFooter
      className={cn("border-border border-t", className)}
      {...props}
    />
  );
}

const sectionVariants = cva("", {
  variants: { padding: { none: "py-0", top: "pt-2 pb-0" } },
  defaultVariants: { padding: "none" },
});

const sectionContentVariants = cva("", {
  variants: {
    /** Pads and stacks free-form content that is not a menu. */
    inset: { true: "flex flex-col gap-2 px-2" },
  },
});

/** A labelled sidebar group; `collapsible` turns the label into the toggle. */
export function SidebarPanelSection({
  label,
  collapsible = false,
  defaultOpen = true,
  padding,
  inset,
  children,
}: VariantProps<typeof sectionVariants> &
  VariantProps<typeof sectionContentVariants> & {
    label: React.ReactNode;
    collapsible?: boolean;
    defaultOpen?: boolean;
    children: React.ReactNode;
  }) {
  const content = (
    <SidebarGroupContent className={sectionContentVariants({ inset })}>
      {children}
    </SidebarGroupContent>
  );

  if (!collapsible) {
    return (
      <SidebarGroup className={sectionVariants({ padding })}>
        <SidebarGroupLabel>{label}</SidebarGroupLabel>
        {content}
      </SidebarGroup>
    );
  }

  return (
    <Collapsible defaultOpen={defaultOpen} className="group/collapsible">
      <SidebarGroup className={sectionVariants({ padding })}>
        <SidebarGroupLabel asChild>
          <CollapsibleTrigger>
            {label}
            <ChevronDown className="ml-auto transition-transform group-data-[state=open]/collapsible:rotate-180" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>{content}</CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

/** A menu row that holds controls instead of acting as a button. */
export function SidebarPanelRow({
  children,
  ...props
}: React.ComponentProps<typeof SidebarMenuItem>) {
  return (
    <SidebarMenuItem {...props}>
      <SidebarMenuButton asChild>
        <div>{children}</div>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function SidebarPanelInput({
  label,
  id,
  ...props
}: React.ComponentProps<typeof InputGroupInput> & { label: React.ReactNode }) {
  return (
    <ButtonGroup className="w-full">
      <ButtonGroupText className="w-24">
        <Label htmlFor={id}>{label}</Label>
      </ButtonGroupText>
      <InputGroup className="h-7">
        <InputGroupInput id={id} {...props} />
      </InputGroup>
    </ButtonGroup>
  );
}

export function SidebarPanelTabs({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return <Tabs className={cn("w-full", className)} {...props} />;
}

export function SidebarPanelTabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsList>) {
  return <TabsList className={cn("h-8 w-full", className)} {...props} />;
}

export function SidebarPanelTabsSkeleton({
  className,
  ...props
}: React.ComponentProps<typeof Skeleton>) {
  return <Skeleton className={cn("h-8 w-full", className)} {...props} />;
}

export function SidebarPanelValueSkeleton({
  className,
  ...props
}: React.ComponentProps<typeof Skeleton>) {
  return (
    <Skeleton
      className={cn("border-foreground/70 ml-auto size-4 border", className)}
      {...props}
    />
  );
}

/** A round swatch that opens the native colour picker. */
export function SidebarPanelColorInput({
  id,
  value,
  onValueChange,
  className,
}: {
  id: string;
  value: string | undefined;
  onValueChange: (value: string) => void;
  className?: string;
}) {
  return (
    <label
      data-slot="sidebar-panel-color-input"
      className={cn(
        "border-foreground/70 ml-auto size-4 rounded-full border",
        className,
      )}
      style={{ backgroundColor: value }}
      htmlFor={id}
    >
      <input
        type="color"
        id={id}
        name={id}
        value={value}
        className="sr-only"
        onChange={(e) => onValueChange(e.target.value)}
      />
    </label>
  );
}

/** A checkbox at the row's end, with the value it stands for before it. */
export function SidebarPanelCheckbox({
  id,
  children,
  className,
  ...props
}: React.ComponentProps<typeof Checkbox> & { id: string }) {
  return (
    <label
      data-slot="sidebar-panel-checkbox"
      htmlFor={id}
      className="ml-auto flex items-center gap-2"
    >
      <span className="text-muted-foreground font-mono text-xs">
        {children}
      </span>
      <Checkbox
        id={id}
        name={id}
        className={cn("bg-background size-4", className)}
        {...props}
      />
    </label>
  );
}

const TRIGGER_PLACEMENT = {
  inline: "",
  corner: "absolute top-2 right-2",
} as const;

export function SidebarPanelTrigger({
  className,
  onClick,
  placement = "inline",
  ...props
}: Omit<React.ComponentProps<typeof IconButton>, "label" | "children"> & {
  placement?: keyof typeof TRIGGER_PLACEMENT;
}) {
  const { toggleSidebar } = useSidebar();

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <IconButton
          data-sidebar="trigger"
          data-slot="sidebar-trigger"
          label="Toggle Sidebar"
          className={cn(TRIGGER_PLACEMENT[placement], className)}
          onClick={(event) => {
            onClick?.(event);
            toggleSidebar();
          }}
          {...props}
        >
          <SidebarIcon />
        </IconButton>
      </TooltipTrigger>
      <TooltipContentShortcut side="left" keys={["⌘", "B"]}>
        Toggle Sidebar
      </TooltipContentShortcut>
    </Tooltip>
  );
}
