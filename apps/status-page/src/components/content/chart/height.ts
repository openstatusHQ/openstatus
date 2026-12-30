export const CHART_HEIGHT = {
  sm: "h-[80px]",
  lg: "h-[250px]",
} as const;

/** Omit for the chart's own default height. */
export type ChartHeight = keyof typeof CHART_HEIGHT;
