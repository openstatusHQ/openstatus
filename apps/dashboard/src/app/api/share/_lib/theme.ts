import type { ShareTheme } from "@/lib/share/options";

/**
 * The design tokens of `globals.css` as plain colors: the image renderer has
 * no stylesheet, so `var(--success)` and `oklch()` mean nothing to it.
 */
export const SHARE_COLORS = {
  light: {
    background: "#ffffff",
    card: "#fafafa",
    border: "#e5e5e5",
    foreground: "#0a0a0a",
    muted: "#737373",
    success: "#20c45f",
    warning: "#f49f1e",
    destructive: "#e7000b",
    empty: "#e5e5e5",
  },
  dark: {
    background: "#0a0a0a",
    card: "#171717",
    border: "#262626",
    foreground: "#fafafa",
    muted: "#a1a1a1",
    success: "#20c45f",
    warning: "#f49f1e",
    destructive: "#ff6467",
    empty: "#262626",
  },
} satisfies Record<ShareTheme, Record<string, string>>;

export type ShareColors = (typeof SHARE_COLORS)[ShareTheme];

/**
 * One color per latency percentile, the same in both themes. None is a status
 * color past p50: a red or amber line would read as failing or degraded.
 */
export const PERCENTILE_COLORS = {
  p50: "#20c45f",
  p90: "#3a81f6",
  p95: "#a06cf5",
  p99: "#e879a6",
} as const;
