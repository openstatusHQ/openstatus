import { Button } from "@openstatus/ui/components/ui/button";
import {
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@openstatus/ui/components/ui/drawer";

import { cn } from "../../../lib/utils";

/** The floating button that opens the docs drawer. */
export function DocsDrawerTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DrawerTrigger>) {
  return (
    <DrawerTrigger
      className={cn("fixed right-4 bottom-4 z-40", className)}
      asChild
      {...props}
    >
      <Button className="h-auto rounded-none px-3 py-2 font-mono">
        {children}
      </Button>
    </DrawerTrigger>
  );
}

export function DocsDrawerContent({
  className,
  title,
  children,
  ...props
}: React.ComponentProps<typeof DrawerContent> & { title: string }) {
  return (
    <DrawerContent
      className={cn("rounded-none! font-sans", className)}
      {...props}
    >
      <DrawerTitle className="border-border border-b p-3 font-medium">
        {title}
      </DrawerTitle>
      <div className="min-h-0 overflow-y-auto p-3">{children}</div>
    </DrawerContent>
  );
}
