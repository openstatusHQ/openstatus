"use client";

import { Delete, DragHandle, Linked, Unlinked } from "@openstatus/icons";
import { AlertDialogAction } from "@openstatus/ui/components/ui/alert-dialog";
import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import {
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { FormItem, FormLabel } from "@openstatus/ui/components/ui/form";
import { Input } from "@openstatus/ui/components/ui/input";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

import { SearchField } from "@/components/common/inline/search-field";
import { Link } from "@/components/common/link/link";
import {
  SortableContent,
  SortableItem,
  SortableItemHandle,
} from "@/components/ui/sortable";

const ROW_GRID =
  "grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:grid-cols-[auto_repeat(4,minmax(0,1fr))]";

export function ComponentEditorList({
  className,
  ...props
}: React.ComponentProps<typeof SortableContent>) {
  return <SortableContent className={cn("grid gap-2", className)} {...props} />;
}

/** A sortable component row; `inset` aligns a top-level row with the rows inside a group. */
export function ComponentEditorItem({
  className,
  inset = false,
  children,
  ...props
}: Omit<React.ComponentProps<typeof SortableItem>, "asChild"> & {
  inset?: boolean;
}) {
  return (
    <SortableItem
      asChild
      className={cn(
        "rounded-md",
        inset && "border-x border-transparent px-2",
        className,
      )}
      {...props}
    >
      <div
        data-slot="component-editor-item"
        className={cn(ROW_GRID, "min-h-9")}
      >
        {children}
      </div>
    </SortableItem>
  );
}

export function ComponentEditorGroup({
  className,
  ...props
}: React.ComponentProps<typeof SortableItem>) {
  return (
    <SortableItem
      className={cn("bg-muted rounded-md border", className)}
      {...props}
    />
  );
}

export function ComponentEditorGroupHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="component-editor-group-header"
      className={cn(ROW_GRID, "px-2 pt-2", className)}
      {...props}
    />
  );
}

export function ComponentEditorGroupBody({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="component-editor-group-body"
      className={cn("mt-2 border-t px-2 pt-2 pb-2", className)}
      {...props}
    />
  );
}

export function ComponentEditorHandle({
  className,
  ...props
}: Omit<React.ComponentProps<typeof SortableItemHandle>, "children">) {
  return (
    <SortableItemHandle
      aria-label="Drag to reorder"
      className={cn("row-span-2 self-center sm:row-span-1", className)}
      {...props}
    >
      <DragHandle
        size={16}
        aria-hidden="true"
        className="text-muted-foreground"
      />
    </SortableItemHandle>
  );
}

const cellVariants = cva("", {
  variants: {
    kind: {
      field: "flex items-center self-center",
      source:
        "text-muted-foreground flex items-center gap-2 self-center text-sm",
      actions: "flex justify-between",
      "actions-end": "flex justify-end",
    },
  },
  defaultVariants: { kind: "field" },
});

export function ComponentEditorCell({
  className,
  kind,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof cellVariants>) {
  return (
    <div
      data-slot="component-editor-cell"
      className={cn(cellVariants({ kind }), className)}
      {...props}
    />
  );
}

/** The toggles at the start of an `actions` cell. */
export function ComponentEditorCellStart({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="component-editor-cell-start"
      className={cn("flex flex-1 items-center gap-2.5", className)}
      {...props}
    />
  );
}

const fieldVariants = cva("", {
  variants: {
    layout: {
      fill: "w-full",
      column: "flex min-w-0 flex-col",
      inline: "flex min-w-0 items-center gap-2 self-center",
    },
  },
  defaultVariants: { layout: "fill" },
});

export function ComponentEditorField({
  className,
  layout,
  ...props
}: React.ComponentProps<typeof FormItem> & VariantProps<typeof fieldVariants>) {
  return (
    <FormItem className={cn(fieldVariants({ layout }), className)} {...props} />
  );
}

export function ComponentEditorInput({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  return <Input className={cn("bg-background w-full", className)} {...props} />;
}

/** Read-only text with the box of a `ComponentEditorInput`, for the drag overlay. */
export function ComponentEditorValue({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="component-editor-value"
      className={cn(
        "truncate rounded-md border border-transparent px-3 py-1 text-sm",
        className,
      )}
      {...props}
    />
  );
}

/** What a component reads its status from: a link to its monitor, or a static label. */
export function ComponentEditorSource({
  href,
  children,
}: {
  href?: string;
  children: React.ReactNode;
}) {
  if (href) {
    return (
      <Link
        href={href}
        onClick={(e) => e.stopPropagation()}
        className="flex w-full min-w-0 items-center gap-2 py-1.5 text-sm"
      >
        <Linked className="size-4 shrink-0" />{" "}
        <span className="truncate">{children}</span>
      </Link>
    );
  }
  return (
    <span className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm">
      <Unlinked className="size-4 shrink-0" />{" "}
      <span className="truncate">{children}</span>
    </span>
  );
}

export function ComponentEditorCheckbox({
  className,
  ...props
}: React.ComponentProps<typeof Checkbox>) {
  return <Checkbox className={cn("bg-background", className)} {...props} />;
}

export function ComponentEditorCheckboxLabel({
  className,
  children,
  ...props
}: React.ComponentProps<typeof FormLabel>) {
  return (
    <FormLabel
      className={cn(
        "text-muted-foreground !mt-0 min-w-0 text-sm font-normal",
        className,
      )}
      {...props}
    >
      <span className="truncate">{children}</span>
    </FormLabel>
  );
}

/** The outline button that opens an "add component" menu. */
export function ComponentEditorAddButton({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="outline"
      className={cn("w-full min-w-0", className)}
      {...props}
    >
      <span className="truncate">{children}</span>
    </Button>
  );
}

export function ComponentEditorSubTrigger({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuSubTrigger>) {
  return (
    <DropdownMenuSubTrigger
      className={cn(
        "[&_svg:not([class*='text-'])]:text-muted-foreground gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

/** A submenu that holds a searchable command list. */
export function ComponentEditorSubContent({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuSubContent>) {
  return <DropdownMenuSubContent className={cn("p-0", className)} {...props} />;
}

export function ComponentEditorSearch(
  props: Omit<React.ComponentProps<typeof SearchField>, "variant">,
) {
  return <SearchField variant="list" {...props} />;
}

export function ComponentEditorDeleteButton({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children">) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Delete"
      className={cn(
        // red only once it is aimed at: a column of red icons outweighs the names
        "text-muted-foreground hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20 [&_svg]:size-4",
        className,
      )}
      {...props}
    >
      <Delete />
    </Button>
  );
}

export function ComponentEditorRemoveAction({
  className,
  children = "Remove",
  ...props
}: React.ComponentProps<typeof AlertDialogAction>) {
  return (
    <AlertDialogAction
      className={cn(
        "bg-destructive hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60 dark:focus-visible:ring-destructive/40 text-white shadow-xs",
        className,
      )}
      {...props}
    >
      {children}
    </AlertDialogAction>
  );
}

/** The reports and maintenances a component is attached to, in a delete dialog. */
export function ComponentEditorAttachments({
  className,
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="component-editor-attachments"
      className={cn(
        "text-foreground list-inside list-disc space-y-1 text-sm",
        className,
      )}
      {...props}
    />
  );
}
