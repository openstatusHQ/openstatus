import { type VariantProps, cva } from "class-variance-authority";
import NextLink from "next/link";

import { cn } from "@/lib/utils";

const linkVariants = cva("", {
  variants: {
    variant: { default: "text-foreground font-medium", plain: "" },
  },
  defaultVariants: { variant: "default" },
});

export function Link({
  children,
  className,
  variant,
  ...props
}: React.ComponentProps<typeof NextLink> & VariantProps<typeof linkVariants>) {
  return (
    <NextLink
      data-slot="link"
      data-variant={variant ?? "default"}
      className={cn(linkVariants({ variant }), className)}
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
