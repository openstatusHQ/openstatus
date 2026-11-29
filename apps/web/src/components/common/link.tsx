import NextLink from "next/link";

import { cn } from "../../lib/utils";

const VARIANT = {
  default: "text-foreground font-medium",
  plain: "",
} as const;

export function Link({
  children,
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof NextLink> & {
  variant?: keyof typeof VARIANT;
}) {
  return (
    <NextLink
      data-slot="link"
      className={cn(VARIANT[variant], className)}
      {...props}
    >
      {children}
    </NextLink>
  );
}

/** A plain `<a>`, for downloads, hash links and other hosts. */
export function Anchor({
  external,
  ...props
}: React.ComponentProps<"a"> & {
  /** Open in a new tab without leaking the opener. */
  external?: boolean;
}) {
  return (
    <a
      data-slot="anchor"
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : null)}
      {...props}
    />
  );
}
