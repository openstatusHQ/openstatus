import { type VariantProps, cva } from "class-variance-authority";
import NextLink from "next/link";

import { Link } from "@/components/common/link";
import { cn } from "@/lib/utils";

export function SiteFooter({
  className,
  mono,
  ...props
}: React.ComponentProps<"footer"> & {
  /** Set the mono face, where the surrounding layout is sans. */
  mono?: boolean;
}) {
  return (
    <footer
      data-slot="site-footer"
      className={cn(mono && "font-mono", className)}
      {...props}
    />
  );
}

export function SiteFooterColumns({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="site-footer-columns"
      className={cn(
        "border-border bg-border [&>div]:bg-background grid grid-cols-1 gap-px border bg-clip-padding sm:grid-cols-2 md:grid-cols-3 [&>div]:p-3",
        className,
      )}
      {...props}
    />
  );
}

export function SiteFooterColumn({
  label,
  children,
  ...props
}: React.ComponentProps<"div"> & { label: string }) {
  return (
    <div data-slot="site-footer-column" {...props}>
      <p className="text-muted-foreground">{label}</p>
      <ul>{children}</ul>
    </div>
  );
}

export function SiteFooterColumnLink({
  className,
  ...props
}: React.ComponentProps<typeof Link>) {
  return (
    <li data-slot="site-footer-column-link">
      <Link
        prefetch={false}
        className={cn("hover:bg-muted block w-full truncate", className)}
        {...props}
      />
    </li>
  );
}

export function SiteFooterBar({
  className,
  attached,
  ...props
}: React.ComponentProps<"div"> & {
  /** Sits under `SiteFooterColumns` and shares its bottom border. */
  attached?: boolean;
}) {
  return (
    <div
      data-slot="site-footer-bar"
      className={cn(
        "border-border bg-border [&>*]:bg-background grid gap-px border bg-clip-padding sm:grid-cols-2 md:grid-cols-3",
        attached && "border-t-0",
        className,
      )}
      {...props}
    />
  );
}

export function SiteFooterBarCell({
  className,
  wide,
  ...props
}: React.ComponentProps<"div"> & {
  /** Take the whole row on the two-column breakpoint. */
  wide?: boolean;
}) {
  return (
    <div
      data-slot="site-footer-bar-cell"
      className={cn(wide && "sm:col-span-2 md:col-span-1", className)}
      {...props}
    />
  );
}

const BAR_LINK = "hover:bg-muted flex w-full items-center gap-2 px-3 py-2";

export function SiteFooterBarLink({
  className,
  ...props
}: React.ComponentProps<typeof Link>) {
  return <Link className={cn(BAR_LINK, className)} {...props} />;
}

const statusLinkVariants = cva(BAR_LINK, {
  variants: {
    tone: {
      success: "text-green-700 dark:text-green-400",
      warning: "text-yellow-700 dark:text-yellow-400",
      destructive: "text-red-700 dark:text-red-400",
      info: "text-blue-700 dark:text-blue-400",
      neutral: "text-gray-700 dark:text-gray-400",
    },
  },
});

export type SiteFooterStatusTone = NonNullable<
  VariantProps<typeof statusLinkVariants>["tone"]
>;

export function SiteFooterStatusLink({
  className,
  tone,
  ...props
}: React.ComponentProps<typeof NextLink> & { tone: SiteFooterStatusTone }) {
  return (
    <NextLink
      data-slot="site-footer-status-link"
      className={cn(statusLinkVariants({ tone }), className)}
      {...props}
    />
  );
}
