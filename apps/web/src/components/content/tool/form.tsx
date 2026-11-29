"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { Checkbox } from "@openstatus/ui/components/ui/checkbox";
import { Input } from "@openstatus/ui/components/ui/input";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { Slider } from "@openstatus/ui/components/ui/slider";
import { Textarea } from "@openstatus/ui/components/ui/textarea";
import { type VariantProps, cva } from "class-variance-authority";
import NextLink from "next/link";
import { Fragment } from "react";

import { cn } from "@/lib/utils";

const CONTROL = "rounded-none px-3 py-2 text-base";
const FIELD = "h-auto! rounded-none px-3 py-2 text-base md:text-base";

export function ToolForm(props: React.ComponentProps<"form">) {
  return <form data-slot="tool-form" {...props} />;
}

export function ToolInput({
  unit,
  grow,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "className"> & {
  /** A unit shown inside the field's right edge. */
  unit?: string;
  grow?: boolean;
}) {
  if (!unit) {
    return <Input className={cn(FIELD, grow && "flex-1")} {...props} />;
  }
  return (
    <div data-slot="tool-input-unit" className="relative">
      <Input className={cn(FIELD, "pr-8")} {...props} />
      <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">
        {unit}
      </span>
    </div>
  );
}

export function ToolTextarea(
  props: Omit<React.ComponentProps<typeof Textarea>, "className">,
) {
  return (
    <Textarea
      className="resize-none rounded-none px-3 py-2 text-base md:text-base"
      {...props}
    />
  );
}

type ToolButtonLayout = {
  /** Fills the height of its cell instead of sizing to the label. */
  stretch?: boolean;
  fill?: boolean;
  grow?: boolean;
};

function buttonLayout({ stretch, fill, grow }: ToolButtonLayout) {
  return cn(
    stretch ? "h-full" : "h-auto!",
    fill && "w-full",
    grow && "flex-1",
    CONTROL,
  );
}

export function ToolButton({
  stretch,
  fill,
  grow,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "className" | "size"> &
  ToolButtonLayout) {
  return (
    <Button className={buttonLayout({ stretch, fill, grow })} {...props} />
  );
}

const LINK = "text-background! no-underline!";

/** A primary button that navigates. Another host opens in a new tab. */
export function ToolButtonLink({
  href,
  fill,
  grow,
  children,
}: Pick<ToolButtonLayout, "fill" | "grow"> & {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Button className={buttonLayout({ fill, grow })} asChild>
      {href.startsWith("/") ? (
        <NextLink href={href} className={cn(LINK, grow && "w-full")}>
          {children}
        </NextLink>
      ) : (
        <a href={href} target="_blank" rel="noreferrer" className={LINK}>
          {children}
        </a>
      )}
    </Button>
  );
}

/** A small preset button; `active` marks the preset that matches the form. */
export function ToolChip({
  active,
  ...props
}: Omit<
  React.ComponentProps<typeof Button>,
  "className" | "size" | "variant"
> & {
  active?: boolean;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={active ? "default" : "outline"}
      className="rounded-none"
      {...props}
    />
  );
}

const textButtonVariants = cva("", {
  variants: {
    variant: {
      underline: "underline underline-offset-2",
      muted:
        "text-muted-foreground hover:text-foreground text-sm underline-offset-2 hover:underline",
    },
  },
  defaultVariants: { variant: "underline" },
});

/** A button that reads as a link inside a sentence or a table cell. */
export function ToolTextButton({
  variant,
  ...props
}: Omit<React.ComponentProps<"button">, "className"> &
  VariantProps<typeof textButtonVariants>) {
  return (
    <button
      type="button"
      data-slot="tool-text-button"
      className={textButtonVariants({ variant })}
      {...props}
    />
  );
}

export function ToolSelect({
  id,
  options,
  ...props
}: React.ComponentProps<typeof Select> & {
  id?: string;
  options: readonly string[];
}) {
  return (
    <Select {...props}>
      <SelectTrigger id={id} className={cn("h-auto! w-full", CONTROL)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="rounded-none">
        {options.map((option) => (
          <SelectItem
            key={option}
            value={option}
            className="rounded-none px-3 py-2"
          >
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const labelVariants = cva("", {
  variants: {
    variant: { default: "text-base", muted: "text-muted-foreground text-sm" },
  },
  defaultVariants: { variant: "default" },
});

export function ToolLabel({
  variant,
  ...props
}: Omit<React.ComponentProps<typeof Label>, "className"> &
  VariantProps<typeof labelVariants>) {
  return <Label className={labelVariants({ variant })} {...props} />;
}

/** A label above its control. `space-y` on purpose: a select in a form appends a hidden input. */
export function ToolField({
  label,
  htmlFor,
  variant,
  children,
}: {
  label: string;
  htmlFor?: string;
  variant?: VariantProps<typeof labelVariants>["variant"];
  children: React.ReactNode;
}) {
  return (
    <div data-slot="tool-field" className="space-y-1">
      <ToolLabel htmlFor={htmlFor} variant={variant}>
        {label}
      </ToolLabel>
      {children}
    </div>
  );
}

const CHECKBOX_FIELD = {
  compact: { row: "space-x-2", box: "" },
  roomy: { row: "space-x-3", box: "[&_svg]:size-4" },
} as const;

/** A square checkbox with a title and a muted description. */
export function ToolCheckboxField({
  id,
  label,
  description,
  variant = "compact",
  ...props
}: Omit<React.ComponentProps<typeof Checkbox>, "className"> & {
  id: string;
  label: string;
  description: string;
  variant?: keyof typeof CHECKBOX_FIELD;
}) {
  return (
    <div
      data-slot="tool-checkbox-field"
      className={cn("flex items-start", CHECKBOX_FIELD[variant].row)}
    >
      <Checkbox
        id={id}
        className={cn("size-5 rounded-none", CHECKBOX_FIELD[variant].box)}
        {...props}
      />
      <Label htmlFor={id} className="flex flex-col items-start gap-0 text-base">
        <span>{label}</span>
        <span className="text-muted-foreground">{description}</span>
      </Label>
    </div>
  );
}

export function ToolSlider(
  props: Omit<React.ComponentProps<typeof Slider>, "className">,
) {
  return (
    <Slider
      className="[&_[data-slot=slider-thumb]]:size-5 [&_[data-slot=slider-thumb]]:rounded-none [&_[data-slot=slider-track]]:rounded-none"
      {...props}
    />
  );
}

export type ToolHeader = { key: string; value: string };

/** Key/value rows for request headers, with an add button and a remove per row. */
export function ToolHeadersEditor({
  value,
  onValueChange,
  addLabel = "Add header",
  keyPlaceholder = "Key",
  disabled,
}: {
  value: ToolHeader[];
  onValueChange: (next: ToolHeader[]) => void;
  addLabel?: string;
  keyPlaceholder?: string;
  disabled?: boolean;
}) {
  function patch(index: number, change: Partial<ToolHeader>) {
    onValueChange(
      value.map((row, i) => (i === index ? { ...row, ...change } : row)),
    );
  }

  return (
    <div data-slot="tool-headers-editor" className="grid grid-cols-5 gap-2">
      <Button
        type="button"
        variant="outline"
        className={cn("col-span-2 h-auto!", CONTROL)}
        onClick={() => onValueChange([...value, { key: "", value: "" }])}
        disabled={disabled}
      >
        {addLabel}
      </Button>
      <div className="col-span-3" />
      {value.map((header, index) => (
        <Fragment key={index}>
          <Input
            placeholder={keyPlaceholder}
            className={cn("col-span-2", FIELD)}
            value={header.key}
            onChange={(e) => patch(index, { key: e.target.value })}
            disabled={disabled}
          />
          <Input
            placeholder="Value"
            className={cn("col-span-2", FIELD)}
            value={header.value}
            onChange={(e) => patch(index, { value: e.target.value })}
            disabled={disabled}
          />
          <Button
            type="button"
            variant="ghost"
            className={cn("h-full w-full", CONTROL)}
            onClick={() => onValueChange(value.filter((_, i) => i !== index))}
            disabled={disabled}
          >
            Remove
          </Button>
        </Fragment>
      ))}
    </div>
  );
}
