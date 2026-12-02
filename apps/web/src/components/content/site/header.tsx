import {
  ContextMenuContent,
  ContextMenuItem,
} from "@openstatus/ui/components/ui/context-menu";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import { type VariantProps, cva } from "class-variance-authority";
import Image from "next/image";
import NextLink from "next/link";

import { Caret } from "@/components/common/caret";
import { cn } from "@/lib/utils";

const headerVariants = cva(
  "border-border bg-border [&>*]:bg-background [&>*]:hover:bg-muted grid grid-cols-3 gap-px border bg-clip-padding [&>*]:px-3 [&>*]:py-2",
  {
    variants: {
      columns: { "5": "lg:grid-cols-5", "7": "lg:grid-cols-7" },
      /** Set the mono face, where the surrounding layout is sans. */
      mono: { true: "font-mono" },
    },
    defaultVariants: { columns: "7" },
  },
);

export function SiteHeader({
  className,
  columns,
  mono,
  ...props
}: React.ComponentProps<"header"> & VariantProps<typeof headerVariants>) {
  return (
    <header
      data-slot="site-header"
      className={cn(headerVariants({ columns, mono }), className)}
      {...props}
    />
  );
}

export function SiteHeaderLink({
  className,
  tone,
  ...props
}: React.ComponentProps<typeof NextLink> & { tone?: "accent" }) {
  return (
    <NextLink
      data-slot="site-header-link"
      className={cn(
        "truncate",
        tone === "accent" && "text-blue-700 dark:text-blue-400",
        className,
      )}
      {...props}
    />
  );
}

export function SiteHeaderLogo({
  className,
  ...props
}: Omit<React.ComponentProps<typeof NextLink>, "href" | "children">) {
  return (
    <NextLink
      data-slot="site-header-logo"
      href="/"
      className={cn("flex items-center gap-1", className)}
      {...props}
    >
      <Image
        src="/assets/landing/openstatus-logo.svg"
        alt="openstatus logo"
        width={20}
        height={20}
        className="border-background dark:border-foreground rounded-[50%] border"
      />
      <span className="hidden font-semibold sm:block">openstatus</span>
    </NextLink>
  );
}

export function SiteHeaderMenuTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuTrigger>) {
  return (
    <DropdownMenuTrigger
      className={cn(
        "group data-[state=open]:bg-muted flex items-center gap-1",
        className,
      )}
      {...props}
    >
      <span className="w-full truncate text-left">{children}</span>
      <Caret />
    </DropdownMenuTrigger>
  );
}

export function SiteHeaderMenuContent({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      align="start"
      alignOffset={0}
      sideOffset={0}
      className={cn(
        "min-w-[var(--radix-dropdown-menu-trigger-width)] rounded-none",
        className,
      )}
      {...props}
    />
  );
}

export function SiteHeaderMenuItem({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuItem>) {
  return (
    <DropdownMenuItem
      className={cn("rounded-none px-3 py-2 font-mono", className)}
      {...props}
    />
  );
}

export function SiteHeaderLogoMenu({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuContent>) {
  return (
    <ContextMenuContent
      className={cn(
        "min-w-[var(--radix-dropdown-menu-trigger-width)] rounded-none",
        className,
      )}
      {...props}
    />
  );
}

export function SiteHeaderLogoMenuItem({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuItem>) {
  return (
    <ContextMenuItem
      className={cn("rounded-none px-3 py-2 font-mono", className)}
      {...props}
    />
  );
}
