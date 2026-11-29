import type React from "react";

import { CustomImage } from "../../../content/mdx-components/custom-image";
import { cn } from "../../../lib/utils";

/** A customer logo at the fixed 32px height. */
export function ContentLogo({
  className,
  disableZoom = true,
  ...props
}: React.ComponentProps<typeof CustomImage>) {
  return (
    <CustomImage
      disableZoom={disableZoom}
      className={cn("h-8 w-auto", className)}
      {...props}
    />
  );
}

export function ContentBoxImage(
  props: React.ComponentProps<typeof CustomImage>,
) {
  return (
    <div className="border-border -mx-3 mb-3 border-b px-3 pb-3">
      <ContentLogo {...props} />
    </div>
  );
}
