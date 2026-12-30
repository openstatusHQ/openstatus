"use client";

import { ArrowUpRight } from "@openstatus/icons";
import {
  THEMES,
  type ThemeKey,
  type ThemeMode,
  type ThemeVars,
} from "@openstatus/theme-store";
import { Status } from "@openstatus/ui/components/blocks/status-layout";
import {
  StatusPageHeader,
  StatusPageHeaderActions,
  StatusPageHeaderBrand,
  StatusPageHeaderBrandFallback,
  StatusPageHeaderContent,
} from "@openstatus/ui/components/blocks/status-page-header";
import {
  StatusPageMain,
  StatusPageShell,
} from "@openstatus/ui/components/blocks/status-page-shell";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import NextLink from "next/link";
import { useMemo } from "react";

import { cn } from "@/lib/utils";

export function OnboardingResultGroup({
  className,
  fill,
  ...props
}: React.ComponentProps<"div"> & {
  /** Takes the rest of the result column and lets its panel scroll. */
  fill?: boolean;
}) {
  return (
    <div
      data-slot="onboarding-result-group"
      className={cn(
        "flex flex-col gap-3",
        fill && "md:min-h-0 md:flex-1",
        className,
      )}
      {...props}
    />
  );
}

export function OnboardingResultPanel({
  className,
  scroll,
  ...props
}: React.ComponentProps<"div"> & { scroll?: boolean }) {
  return (
    <div
      data-slot="onboarding-result-panel"
      className={cn(
        "border-border bg-background rounded-md border p-4",
        scroll && "md:min-h-0 md:flex-1 md:overflow-y-auto",
        className,
      )}
      {...props}
    />
  );
}

export function OnboardingFeatureLabel({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="onboarding-feature-label"
      className={cn(
        "font-commit-mono text-muted-foreground text-xs tracking-wide uppercase",
        className,
      )}
      {...props}
    />
  );
}

export function OnboardingFeatureList({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="onboarding-feature-list"
      className={cn("flex flex-wrap gap-x-4 gap-y-1.5", className)}
      {...props}
    />
  );
}

export function OnboardingFeatureLink({
  icon: Glyph,
  external,
  children,
  className,
  ...props
}: React.ComponentProps<typeof NextLink> & {
  icon: React.ComponentType<{ className?: string }>;
  external?: boolean;
}) {
  const externalProps = external
    ? { target: "_blank" as const, rel: "noopener noreferrer" }
    : {};
  return (
    <NextLink
      data-slot="onboarding-feature-link"
      className={cn(
        "group font-commit-mono text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm transition-colors",
        className,
      )}
      {...externalProps}
      {...props}
    >
      <Glyph className="size-3" />
      <span>{children}</span>
      {external ? (
        <ArrowUpRight className="text-muted-foreground/70 group-hover:text-foreground size-3" />
      ) : null}
    </NextLink>
  );
}

export function OnboardingChecksError({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="onboarding-checks-error"
      className={cn(
        "border-border bg-muted/30 flex flex-col items-center gap-3 rounded-md border p-6 text-center",
        className,
      )}
      {...props}
    />
  );
}

export function OnboardingChecksScroller({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="onboarding-checks-scroller"
      className={cn("overflow-auto md:min-h-0 md:flex-1", className)}
      {...props}
    />
  );
}

export function StatusPagePreviewSkeleton() {
  return <Skeleton className="border-border h-full w-full rounded-md border" />;
}

/**
 * The status-page chrome around a preview: themed frame, header with the
 * brand fallback, and the `Status` column the children land in.
 */
export function StatusPagePreviewFrame({
  ref,
  themeKey,
  mode,
  title,
  children,
}: {
  ref?: React.Ref<HTMLDivElement>;
  themeKey: ThemeKey;
  mode: ThemeMode;
  title: string;
  children: React.ReactNode;
}) {
  // Inline, not `:root`, so the palette stays inside the preview. The status
  // page forces `--radius: 0rem`; without it every theme renders rounded here.
  const themeStyle = useMemo(() => {
    const theme = THEMES[themeKey] ?? THEMES.default;
    const vars: ThemeVars = mode === "dark" ? theme.dark : theme.light;
    // safe because CSSProperties has no index signature for custom properties
    return { "--radius": "0rem", ...vars } as React.CSSProperties;
  }, [themeKey, mode]);

  return (
    <div
      ref={ref}
      data-slot="status-page-preview"
      data-status-preview
      style={themeStyle}
      className="border-border bg-background text-foreground flex h-full w-full flex-col overflow-y-auto rounded-md border"
    >
      <StatusPageShell className="min-h-0 shrink-0">
        <StatusPageHeader className="border-border w-full border-b">
          <StatusPageHeaderContent>
            <StatusPageHeaderBrand>
              <div className="border-border bg-background flex size-8 items-center justify-center overflow-hidden rounded-md border">
                <StatusPageHeaderBrandFallback title={title} />
              </div>
            </StatusPageHeaderBrand>
            <StatusPageHeaderActions />
          </StatusPageHeaderContent>
        </StatusPageHeader>
        <StatusPageMain>
          <Status variant="success" className="gap-6">
            {children}
          </Status>
        </StatusPageMain>
      </StatusPageShell>
    </div>
  );
}
