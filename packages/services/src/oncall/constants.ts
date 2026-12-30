/**
 * Oldest mobile app version the backend will serve. Bump deliberately in
 * the same change that ships a breaking mobile-router (v1) shape change.
 */
export const MINIMUM_SUPPORTED_APP_VERSION = "1.0.0";

/** True when `version` sorts before `minimum` (dotted numeric compare). */
export function isAppVersionTooOld(
  version: string,
  minimum: string = MINIMUM_SUPPORTED_APP_VERSION,
): boolean {
  const parse = (v: string) =>
    v
      .split(".")
      .map((part) => Number.parseInt(part, 10))
      .map((n) => (Number.isNaN(n) ? 0 : n));
  const a = parse(version);
  const b = parse(minimum);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff < 0;
  }
  return false;
}
