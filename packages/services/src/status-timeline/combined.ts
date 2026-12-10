import { floorPct } from "./uptime";

export type SlaMonth = {
  /** floored to three decimals, for display only */
  percentage: number;
  downtimeMs: number;
  totalMs: number;
  met: boolean;
};

/** `target` in thousandths of a percent; judged on the unrounded ratio. */
export function slaMonth(
  downtimeMs: number,
  totalMs: number,
  target: number,
): SlaMonth | null {
  if (totalMs <= 0) return null;
  const down = Math.min(Math.max(0, downtimeMs), totalMs);
  const ratio = (totalMs - down) / totalMs;
  return {
    percentage: floorPct(ratio),
    downtimeMs: down,
    totalMs,
    met: ratio * 100_000 + 1e-8 >= target,
  };
}
