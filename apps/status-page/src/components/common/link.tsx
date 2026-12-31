"use client";

import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import NextLink from "next/link";

import { useEmbed } from "@/hooks/use-embed";

export const linkVariants = cva(
  "focus-visible:ring-ring/50 rounded-sm outline-none focus-visible:ring-[3px]",
  {
    variants: {
      variant: {
        default: "text-foreground font-medium",
        container: "focus-visible:border-ring",
        unstyled: "",
        card: "rounded-lg",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export function Link({
  children,
  className,
  variant,
  rounded,
  tone,
  target,
  rel,
  prefetch = false,
  ...props
}: React.ComponentProps<typeof NextLink> &
  VariantProps<typeof linkVariants> & {
    /** Match the radius of the card the link wraps, for the focus ring. */
    rounded?: "lg";
    tone?: "muted";
  }) {
  const { mode } = useEmbed();
  // NOTE: treat any non-internal href as external so we don't hijack protocol
  // links (mailto/tel/sms), absolute URLs, or protocol-relative URLs with
  // embed-mode target="_blank" overrides.
  const href = typeof props.href === "string" ? props.href : null;
  const isExternal =
    href !== null &&
    (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//"));
  const isAnchor = href?.startsWith("#");
  const shouldOpenNewTab = mode && !isExternal && !isAnchor;
  const embedTarget = shouldOpenNewTab ? "_blank" : target;
  const embedRel = shouldOpenNewTab ? (rel ?? "noopener noreferrer") : rel;

  return (
    <NextLink
      className={cn(
        linkVariants({ variant }),
        rounded === "lg" && "rounded-lg",
        tone === "muted" && "text-muted-foreground",
        className,
      )}
      target={embedTarget}
      rel={embedRel}
      prefetch={prefetch}
      {...props}
    >
      {children}
    </NextLink>
  );
}
