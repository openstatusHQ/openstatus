"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@openstatus/ui/components/ui/collapsible";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { cn } from "@openstatus/ui/lib/utils";
import * as React from "react";

/** Placeholder at the collapsed height of a `BlockWrapper`. */
export function BlockWrapperSkeleton() {
  return (
    <div
      data-slot="block-wrapper-skeleton"
      className="flex h-full max-h-48 min-h-48 flex-col"
    >
      <Skeleton className="h-full w-full flex-1" />
    </div>
  );
}

export function BlockWrapper({
  className,
  children,
  autoOpen,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  autoOpen?: boolean;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [isOpened, setIsOpened] = React.useState(false);

  React.useEffect(() => {
    if (ref.current && autoOpen) {
      const height = ref.current.scrollHeight;
      // NOTE: max-h-48 in tw equals 192px (48 * 4px)
      if (height <= 192) {
        setIsOpened(true);
      }
    }
  }, [autoOpen]);

  return (
    <Collapsible open={isOpened} onOpenChange={setIsOpened}>
      <div className={cn("relative overflow-hidden", className)} {...props}>
        <CollapsibleContent
          forceMount
          ref={ref}
          className={cn("overflow-hidden", !isOpened && "max-h-48")}
        >
          {children}
        </CollapsibleContent>
        {!isOpened ? (
          <div
            className={cn(
              "to-background absolute flex items-center justify-center bg-gradient-to-b from-transparent to-90% p-2",
              isOpened ? "inset-x-0 bottom-0 h-12" : "inset-0",
            )}
          >
            {/* the outline fill is translucent in dark: an opaque backing keeps the rows from showing through */}
            <span className="bg-background rounded-md">
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm">
                  Expand
                </Button>
              </CollapsibleTrigger>
            </span>
          </div>
        ) : null}
      </div>
    </Collapsible>
  );
}
