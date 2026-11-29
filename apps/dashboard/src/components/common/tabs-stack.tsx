import { Tabs, TabsContent } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

/** `Tabs` whose panels are a stack of blocks, one step wider than the stock gap. */
export function TabsStack({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return <Tabs className={cn("flex flex-col gap-3", className)} {...props} />;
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
