"use client";

import { DialogContent } from "@openstatus/ui/components/ui/dialog";
import {
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { type VariantProps, cva } from "class-variance-authority";

import { cn } from "@/lib/utils";

/** The wide, scrolling, mono dialog that shows one result in detail. */
export function ToolDialogContent(
  props: Omit<React.ComponentProps<typeof DialogContent>, "className">,
) {
  return (
    <DialogContent
      className="max-h-[90vh] overflow-x-hidden overflow-y-auto rounded-none! font-mono sm:max-w-5xl"
      {...props}
    />
  );
}

export function ToolDialogBody(props: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tool-dialog-body"
      className="prose dark:prose-invert max-w-none min-w-0"
      {...props}
    />
  );
}

export function ToolTabsList(
  props: Omit<React.ComponentProps<typeof TabsList>, "className">,
) {
  return <TabsList className="h-auto w-full rounded-none" {...props} />;
}

export function ToolTabsTrigger({
  size,
  capitalize,
  ...props
}: Omit<React.ComponentProps<typeof TabsTrigger>, "className"> & {
  size?: "base";
  capitalize?: boolean;
}) {
  return (
    <TabsTrigger
      className={cn(
        "h-auto w-full truncate rounded-none px-3 py-2",
        size === "base" && "text-base",
        capitalize && "capitalize",
      )}
      {...props}
    />
  );
}

const tabsContentVariants = cva("", {
  variants: {
    variant: {
      panel: "rounded-none",
      // `space-y` on purpose: the children carry prose margins that collapse with it.
      stacked: "space-y-4 rounded-none",
      scroll: "min-w-0 overflow-x-auto",
    },
  },
  defaultVariants: { variant: "panel" },
});

export function ToolTabsContent({
  variant,
  ...props
}: Omit<React.ComponentProps<typeof TabsContent>, "className"> &
  VariantProps<typeof tabsContentVariants>) {
  return (
    <TabsContent className={tabsContentVariants({ variant })} {...props} />
  );
}
