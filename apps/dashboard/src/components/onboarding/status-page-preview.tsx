"use client";

// Canonical reference for the composition this mirrors:
//   apps/status-page/src/app/(status-page)/[domain]/[locale]/(public)/layout.tsx
//   apps/status-page/src/components/nav/header.tsx
//
// We intentionally do NOT extract a shared `<StatusPagePreview>` block — the
// real status page wires next/link nav, the email-subscribe form, locale
// switcher, password gate, status-fetcher, etc., and forcing those through
// slot props would turn the shared block into a configuration soup. The
// onboarding preview only needs visual chrome, so we compose the leaf blocks
// directly. When a leaf-block API changes, both consumers feel it; if the
// canonical composition reshuffles, update this file by hand against the
// reference above.

import type { ThemeKey, ThemeMode } from "@openstatus/theme-store";
import { StatusBanner } from "@openstatus/ui/components/blocks/status-banner";
import { StatusBar } from "@openstatus/ui/components/blocks/status-bar";
import {
  StatusComponent,
  StatusComponentBody,
  StatusComponentHeader,
  StatusComponentHeaderLeft,
  StatusComponentHeaderRight,
  StatusComponentIcon,
  StatusComponentTitle,
  StatusComponentUptime,
} from "@openstatus/ui/components/blocks/status-component";
import { StatusFeed } from "@openstatus/ui/components/blocks/status-feed";
import {
  StatusContent,
  StatusDescription,
  StatusHeader,
  StatusTitle,
} from "@openstatus/ui/components/blocks/status-layout";
import type { StatusBarData } from "@openstatus/ui/components/blocks/status.types";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";

import {
  StatusPagePreviewFrame,
  StatusPagePreviewSkeleton,
} from "@/components/content/onboarding/panels";

// 45 days of all-green placeholder data so the bars render solid instead of
// loading-skeleton on first paint. The user has no real history yet — this is
// "what the page will look like once data flows in," matching what every demo
// status page looks like the day it ships. Built per-mount (via useState
// initializer below) so the window stays current across long-lived sessions.
function buildPlaceholderBarData(): StatusBarData[] {
  return Array.from({ length: 45 }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - (44 - i));
    const iso = day.toISOString().slice(0, 10);
    return {
      day: iso,
      bar: [{ status: "success", height: 100 }],
      card: [{ status: "success", value: "100%" }],
      events: [],
    };
  });
}

export type OnboardingStatusPagePreviewProps = {
  slug: string;
  title?: string;
  description?: string;
  components: { name: string }[];
  monitorName?: string | null;
  themeKey: ThemeKey;
};

export function OnboardingStatusPagePreview({
  slug,
  title,
  description,
  components,
  monitorName,
  themeKey,
}: OnboardingStatusPagePreviewProps) {
  const { resolvedTheme } = useTheme();
  const mode: ThemeMode = resolvedTheme === "dark" ? "dark" : "light";

  // Single mount flag drives:
  //   1. theme mode resolution (next-themes only resolves `system`
  //      client-side, so SSR uses light and we settle on mount).
  //   2. `<StatusBar container>` — `previewRef.current` is null on the first
  //      render, so we wait until after mount before handing the ref to the
  //      Radix portal. Reading `mounted` in the JSX makes the dependency
  //      explicit instead of relying on a render side-effect.
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [placeholderBarData] = useState(buildPlaceholderBarData);

  const displayTitle = title?.trim() || slug || "My Status Page";
  const allComponents: { key: string; name: string }[] = [
    ...(monitorName ? [{ key: "__monitor", name: monitorName }] : []),
    ...components
      .filter((c) => c.name.trim().length > 0)
      .map((c, i) => ({ key: `c-${i}`, name: c.name })),
  ];

  if (!mounted) return <StatusPagePreviewSkeleton />;

  return (
    <StatusPagePreviewFrame
      ref={previewRef}
      themeKey={themeKey}
      mode={mode}
      title={displayTitle}
    >
      <StatusHeader>
        <StatusTitle>{displayTitle}</StatusTitle>
        {description ? (
          <StatusDescription>{description}</StatusDescription>
        ) : null}
      </StatusHeader>
      <StatusBanner status="success" />
      <StatusContent>
        {allComponents.map((c) => (
          <StatusComponent key={c.key} variant="success">
            <StatusComponentHeader>
              <StatusComponentHeaderLeft>
                <StatusComponentTitle>{c.name}</StatusComponentTitle>
              </StatusComponentHeaderLeft>
              <StatusComponentHeaderRight>
                <StatusComponentUptime>100%</StatusComponentUptime>
                <StatusComponentIcon />
              </StatusComponentHeaderRight>
            </StatusComponentHeader>
            <StatusComponentBody>
              <StatusBar
                data={placeholderBarData}
                container={mounted ? previewRef.current : null}
              />
            </StatusComponentBody>
          </StatusComponent>
        ))}
      </StatusContent>
      <Separator />
      <StatusContent>
        <StatusFeed statusReports={[]} maintenances={[]} />
      </StatusContent>
    </StatusPagePreviewFrame>
  );
}
