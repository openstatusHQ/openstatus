import { Tabs, TabsContent } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";

/** `Tabs` whose panels are a stack of blocks, one step wider than the stock gap. */
export function TabsStack({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return <Tabs className={cn("flex flex-col gap-3", className)} {...props} />;
}

const CONTENT_GAP = {
  "3": "gap-3",
  "6": "gap-6",
} as const;

export function TabsStackContent({
  className,
  gap = "3",
  ...props
}: React.ComponentProps<typeof TabsContent> & {
  gap?: keyof typeof CONTENT_GAP;
}) {
  return (
    <TabsContent
      className={cn("flex flex-col", CONTENT_GAP[gap], className)}
      {...props}
    />
  );
}
