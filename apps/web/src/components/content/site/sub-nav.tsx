import NextLink from "next/link";

import { cn } from "../../../lib/utils";

export function SubNavBar({
  className,
  mono,
  ...props
}: React.ComponentProps<"div"> & {
  /** Set the mono face, where the surrounding layout is sans. */
  mono?: boolean;
}) {
  return (
    <div
      data-slot="sub-nav-bar"
      className={cn(
        "flex items-center justify-between gap-2",
        mono && "font-mono",
        className,
      )}
      {...props}
    />
  );
}

export function SubNavTrail({
  className,
  inset,
  ...props
}: React.ComponentProps<"div"> & {
  /** Line the text up with the header tiles and cut it to one line. */
  inset?: boolean;
}) {
  return (
    <div
      data-slot="sub-nav-trail"
      className={cn(
        "text-muted-foreground",
        inset && "min-w-0 truncate px-3",
        className,
      )}
      {...props}
    />
  );
}

export function SubNavLink({
  className,
  ...props
}: React.ComponentProps<typeof NextLink>) {
  return (
    <NextLink
      data-slot="sub-nav-link"
      className={cn(
        "ease hover:text-foreground transition-colors duration-150 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}
