"use client";

import { Clock } from "@openstatus/icons";
import {
  StatusPageFooter,
  StatusPageFooterActions,
  StatusPageFooterContent,
} from "@openstatus/ui/components/blocks/status-page-footer";
import {
  StatusPageHeader,
  StatusPageHeaderNav,
} from "@openstatus/ui/components/blocks/status-page-header";
import { Button } from "@openstatus/ui/components/ui/button";
import { SheetHeader, SheetTrigger } from "@openstatus/ui/components/ui/sheet";
import { cn } from "@openstatus/ui/lib/utils";

import { TimestampHoverCard } from "@/components/content/timestamp-hover-card";

export function PageHeader({
  className,
  ...props
}: React.ComponentProps<typeof StatusPageHeader>) {
  return (
    <StatusPageHeader
      className={cn(
        "w-full border-b group-data-[embed=true]/embed:hidden",
        className,
      )}
      {...props}
    />
  );
}

export function PageHeaderBrandImage({
  className,
  alt,
  ...props
}: React.ComponentProps<"img">) {
  return (
    <img
      data-slot="page-header-brand-image"
      alt={alt}
      className={cn("size-8", className)}
      {...props}
    />
  );
}

/** The inline nav; the mobile sheet takes over below `md`. */
export function PageHeaderNav({
  className,
  ...props
}: React.ComponentProps<typeof StatusPageHeaderNav>) {
  return (
    <StatusPageHeaderNav
      className={cn("hidden md:flex", className)}
      {...props}
    />
  );
}

export function PageNavMobileTrigger({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <SheetTrigger asChild>
      <Button
        variant="secondary"
        size="sm"
        className={cn("size-8 border md:hidden", className)}
        {...props}
      />
    </SheetTrigger>
  );
}

export function PageNavMobileHeader({
  className,
  ...props
}: React.ComponentProps<typeof SheetHeader>) {
  return <SheetHeader className={cn("border-b", className)} {...props} />;
}

export function PageNavMobileList({
  className,
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <div data-slot="page-nav-mobile-list" className="px-1 pb-4">
      <ul className={cn("flex flex-col gap-1", className)} {...props} />
    </div>
  );
}

/** One entry of the mobile nav; pass the link as its child. */
export function PageNavMobileItem({
  active = false,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { active?: boolean }) {
  return (
    <li data-slot="page-nav-mobile-item" className="w-full">
      <Button
        variant={active ? "secondary" : "ghost"}
        size="sm"
        className={cn("w-full justify-start", className)}
        asChild
        {...props}
      />
    </li>
  );
}

export function PageFooter({
  className,
  ...props
}: React.ComponentProps<typeof StatusPageFooter>) {
  return (
    <StatusPageFooter
      className={cn(
        "w-full border-t group-data-[embed=true]/embed:border-t-0",
        className,
      )}
      {...props}
    />
  );
}

export function PageFooterContent({
  className,
  ...props
}: React.ComponentProps<typeof StatusPageFooterContent>) {
  return (
    <StatusPageFooterContent
      className={cn("group-data-[embed=true]/embed:justify-center", className)}
      {...props}
    />
  );
}

export function PageFooterActions({
  className,
  ...props
}: React.ComponentProps<typeof StatusPageFooterActions>) {
  return (
    <StatusPageFooterActions
      className={cn("group-data-[embed=true]/embed:hidden", className)}
      {...props}
    />
  );
}

/** The zone the page renders in; hovering shows `date` in each zone. */
export function PageFooterTimezone({
  className,
  timezone,
  ...props
}: Omit<React.ComponentProps<typeof TimestampHoverCard>, "children"> & {
  timezone: string;
}) {
  return (
    <TimestampHoverCard
      side="top"
      align="end"
      className={cn(
        "text-muted-foreground/70 mr-2 flex items-center gap-1.5",
        className,
      )}
      {...props}
    >
      <Clock className="size-3" />
      <span className="font-mono text-xs">{timezone}</span>
    </TimestampHoverCard>
  );
}
