// Shared by the share dialog and the image routes: the look every share image
// takes, and the helpers a route reads its own options with.

export const SHARE_SIZES = {
  landscape: { label: "Landscape", width: 1200, height: 630 },
  square: { label: "Square", width: 1080, height: 1080 },
  portrait: { label: "Portrait", width: 1080, height: 1350 },
} as const;
export type ShareSize = keyof typeof SHARE_SIZES;
const SIZES = Object.keys(SHARE_SIZES) as ShareSize[];

/**
 * Besides the fixed sizes: as wide as the landscape, and as tall as it takes
 * to show every row. Only an image whose route sets `plotHeight` has one.
 */
export const SHARE_FULL = "full";
export type ShareLookSize = ShareSize | typeof SHARE_FULL;

export const SHARE_THEMES = ["light", "dark"] as const;
export type ShareTheme = (typeof SHARE_THEMES)[number];

// Unknown or missing values fall back, so a hand-edited URL still renders.

/** The value if it is one of `values`, the fallback otherwise. */
export const pick = <T extends string>(
  values: readonly T[],
  value: string | null,
  fallback: T,
): T => values.find((v) => v === value) ?? fallback;

/** A route's id segment as a number; null unless it is digits only and an exact integer, so `12abc` is not monitor 12. */
export const parseShareId = (value: string) =>
  /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : null;

/** No such thing to draw: a malformed id answers like an unknown one. */
export const shareNotFound = () => new Response("Not found", { status: 404 });

/** The number of `values` the value spells, null otherwise. */
export const pickNumber = <T extends number>(
  values: readonly T[],
  value: string | null,
): T | null => values.find((v) => String(v) === value) ?? null;

function timeZone(value: string | null) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: value ?? "UTC",
    }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

/** What the dialog adds to every image URL: the look, and the zone its dates are read in. */
export function parseShareLook(params: URLSearchParams) {
  return {
    theme: pick(SHARE_THEMES, params.get("theme"), "dark"),
    // a full-length image is laid out like the landscape, which is the fallback
    size: pick(SIZES, params.get("size"), "landscape"),
    full: params.get("size") === SHARE_FULL,
    timeZone: timeZone(params.get("tz")),
  };
}
export type ShareLook = ReturnType<typeof parseShareLook>;

/** `path` with the set values as its query; null and undefined are left out. */
export function shareUrl(
  path: string,
  query: Record<string, string | number | null | undefined>,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined) params.set(key, String(value));
  }
  return `${path}?${params}`;
}
