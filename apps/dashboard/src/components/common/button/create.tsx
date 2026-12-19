"use client";

import { Button } from "@openstatus/ui/components/ui/button";
import { Kbd } from "@openstatus/ui/components/ui/kbd";
import { cn } from "@openstatus/ui/lib/utils";
import NextLink from "next/link";

import { usePageShortcut } from "@/hooks/use-page-shortcut";

/**
 * The page's primary "Create …" action, also on `C`. One per page: an empty
 * state below it repeats the label in a plain `Button`.
 */
export function CreateButton({
  children,
  className,
  href,
  limit,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "asChild" | "size" | "variant"> & {
  /** The plan limit that is used up: dims the button and tracks it. Open the upgrade dialog in `onClick`. */
  limit?: string;
} & (
    | { href?: undefined }
    /** For a create page instead of a sheet. A link cannot be disabled. */
    | { href: string; disabled?: never }
  )) {
  const shortcut = usePageShortcut("c");
  const content = (
    <>
      {children}
      <Kbd
        aria-hidden
        className="bg-primary-foreground/20 text-primary-foreground font-mono pointer-coarse:hidden"
      >
        C
      </Kbd>
    </>
  );
  return (
    <Button
      data-section="action"
      data-limited={limit !== undefined}
      size="sm"
      className={cn(
        "data-[limited=true]:opacity-80 pointer-fine:pr-1.5",
        className,
      )}
      asChild={href !== undefined}
      {...(limit && { "data-track": "paywall_viewed", "data-limit": limit })}
      {...props}
      {...shortcut}
      data-slot="button-create"
    >
      {href !== undefined ? (
        <NextLink href={href}>{content}</NextLink>
      ) : (
        content
      )}
    </Button>
  );
}
