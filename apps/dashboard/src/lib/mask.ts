export const MASK = "•".repeat(8);

export type MaskVisible = "none" | "start" | "end";

/**
 * Fixed dots plus `count` characters of the one-line value at `visible`'s end.
 * The mask hides the length; a value under `3 × count` characters is masked whole.
 */
export function maskValue(
  value: string,
  {
    visible = "none",
    count = 4,
  }: { visible?: MaskVisible; count?: number } = {},
): string {
  if (visible === "none" || count <= 0) return MASK;
  // code points, so an emoji or accented letter is never split in half
  const chars = Array.from(value.replace(/\s+/g, " ").trim());
  if (chars.length < count * 3) return MASK;
  return visible === "start"
    ? `${chars.slice(0, count).join("")}${MASK}`
    : `${MASK}${chars.slice(-count).join("")}`;
}
