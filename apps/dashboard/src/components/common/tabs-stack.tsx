"use client";

import { Tabs, TabsContent, TabsList } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import * as React from "react";

import { useScrollEdges } from "@/hooks/use-scroll-edges";

/**
 * `Tabs` whose panels are a stack of blocks, one step wider than the stock gap.
 * A tab list wider than the column scrolls inside itself, never the page, and
 * shows no scrollbar: a classic one would sit on the tabs.
 */
export function TabsStack({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return (
    <Tabs
      className={cn(
        "flex min-w-0 flex-col gap-3 *:data-[slot=tabs-list]:max-w-full *:data-[slot=tabs-list]:[scrollbar-width:none] *:data-[slot=tabs-list]:justify-start *:data-[slot=tabs-list]:overflow-x-auto *:data-[slot=tabs-list]:overscroll-x-contain *:data-[slot=tabs-list]:[&::-webkit-scrollbar]:hidden",
        className,
      )}
      {...props}
    />
  );
}

/** The list of a `TabsStack`; fades on the side that holds more tabs. */
export function TabsStackList(
  props: Omit<React.ComponentProps<typeof TabsList>, "ref">,
) {
  const ref = React.useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(ref);
  return <TabsList ref={ref} data-scroll-fade {...edges} {...props} />;
}

const contentVariants = cva("flex flex-col", {
  variants: { gap: { "3": "gap-3", "6": "gap-6" } },
  defaultVariants: { gap: "3" },
});

export function TabsStackContent({
  className,
  gap,
  ...props
}: React.ComponentProps<typeof TabsContent> &
  VariantProps<typeof contentVariants>) {
  return (
    <TabsContent
      className={cn(contentVariants({ gap }), className)}
      {...props}
    />
  );
}
