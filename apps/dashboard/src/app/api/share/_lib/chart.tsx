import type { ReactNode } from "react";

import type { ShareColors } from "./theme";

// Charts for share images, drawn as plain SVG. Two things rule a chart
// library out: the image renderer throws on `<text>` inside an `<svg>`
// (vercel/satori#186), so labels are HTML laid over the plot, and Recharts
// cannot be imported in a route handler (React's server build has no classes).

const AXIS = 68;
// how far over the highest value a reference line may sit and still be drawn
const REFERENCE_REACH = 2;
const LABELS = 28;
const TOP = 8;

const linear =
  (d0: number, d1: number, r0: number, r1: number) => (v: number) =>
    d1 === d0 ? r0 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);

/** Round steps (1, 2, 5 × 10ⁿ) from 0 to at least `max`, in about `count` ticks. */
export function niceTicks(max: number, count = 4) {
  const raw = Math.max(max, 1) / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const out = [];
  for (let v = 0; v < max + step; v += step) out.push(v);
  return out;
}

/** Monotone cubic interpolation (Fritsch–Carlson), the curve the dashboard's charts draw. */
export function monotonePath(points: [number, number][]) {
  const n = points.length;
  if (n === 0) return "";
  if (n < 3) {
    return points.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join("");
  }
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1][0] - points[i][0]);
    slope.push((points[i + 1][1] - points[i][1]) / dx[i]);
  }
  const m = [slope[0]];
  for (let i = 1; i < n - 1; i++) {
    m.push(
      slope[i - 1] * slope[i] <= 0
        ? 0
        : (3 * (dx[i - 1] + dx[i])) /
            ((2 * dx[i] + dx[i - 1]) / slope[i - 1] +
              (dx[i] + 2 * dx[i - 1]) / slope[i]),
    );
  }
  m.push(slope[n - 2]);
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const h = dx[i] / 3;
    d += `C${x0 + h},${y0 + m[i] * h} ${x1 - h},${y1 - m[i + 1] * h} ${x1},${y1}`;
  }
  return d;
}

function XLabels({
  labels,
  x,
  top,
  color,
  width,
}: {
  labels: string[];
  x: (i: number) => number;
  top: number;
  color: string;
  width: number;
}) {
  const BOX = 140;
  const GAP = 130;
  // an empty label is a bucket without a tick; the rest thin out to stay `GAP` apart
  const shown: { label: string; at: number }[] = [];
  for (const [i, label] of labels.entries()) {
    const at = x(i);
    if (!label || at - (shown.at(-1)?.at ?? Number.NEGATIVE_INFINITY) < GAP) {
      continue;
    }
    // only the first and last bucket may sit off-centre at the edge: a
    // shifted label in between would point at its neighbour
    const edge = i === 0 || i === labels.length - 1;
    if (!edge && (at < BOX / 2 || at > width - BOX / 2)) continue;
    shown.push({ label, at });
  }
  // one element, no nulls: the renderer takes neither a fragment nor an empty child
  return (
    <div
      style={{
        position: "absolute",
        top,
        left: 0,
        width,
        height: LABELS,
        display: "flex",
        fontSize: 15,
        color,
      }}
    >
      {shown.map(({ label, at }) => {
        const left = at - BOX / 2;
        return (
          <div
            key={at}
            style={{
              position: "absolute",
              top: 0,
              // the edge labels stay inside the plot
              left: Math.min(Math.max(left, 0), width - BOX),
              width: BOX,
              display: "flex",
              justifyContent:
                left < 0
                  ? "flex-start"
                  : left + BOX > width
                    ? "flex-end"
                    : "center",
            }}
          >
            {label}
          </div>
        );
      })}
    </div>
  );
}

export type StatusBar = { ok: number; degraded: number; error: number };

/**
 * One bar per bucket, split by outcome. A failed or degraded share is drawn
 * at least `MIN_PX` tall: one failed check in a thousand stays visible as a
 * sliver, without reading as an outage.
 */
export function StatusBars({
  width,
  height,
  bars,
  labels,
  colors,
}: {
  width: number;
  height: number;
  bars: StatusBar[];
  labels: string[];
  colors: ShareColors;
}) {
  const MIN_PX = 6;
  const plot = height - LABELS;
  const band = width / Math.max(bars.length, 1);
  const gap = Math.min(4, band * 0.2);
  const x = (i: number) => band * (i + 0.5);
  return (
    <div style={{ display: "flex", position: "relative", width, height }}>
      <svg width={width} height={plot} viewBox={`0 0 ${width} ${plot}`}>
        {bars.flatMap((bar, i) => {
          const total = bar.ok + bar.degraded + bar.error;
          const left = x(i) - (band - gap) / 2;
          if (total === 0) {
            return [
              <rect
                key={i}
                x={left}
                y={0}
                width={band - gap}
                height={plot}
                rx={2}
                fill={colors.empty}
              />,
            ];
          }
          const share = (n: number) =>
            n === 0 ? 0 : Math.max(n / total, MIN_PX / plot);
          // the minimum sliver can push the two over the bar: the larger gives way
          const over = Math.max(share(bar.error) + share(bar.degraded) - 1, 0);
          const error =
            share(bar.error) - (bar.error >= bar.degraded ? over : 0);
          const degraded =
            share(bar.degraded) - (bar.error >= bar.degraded ? 0 : over);
          const parts: [number, string][] = [
            [error, colors.destructive],
            [degraded, colors.warning],
            [Math.max(1 - error - degraded, 0), colors.success],
          ];
          let y = 0;
          return parts.flatMap(([part, fill], j) => {
            const top = y;
            y += part * plot;
            return part > 0
              ? [
                  <rect
                    key={`${i}-${j}`}
                    x={left}
                    y={top}
                    width={band - gap}
                    height={part * plot}
                    fill={fill}
                  />,
                ]
              : [];
          });
        })}
      </svg>
      <XLabels
        labels={labels}
        x={x}
        top={plot + 8}
        color={colors.muted}
        width={width}
      />
    </div>
  );
}

export type LineSeries = { key: string; color: string; values: number[] };

/**
 * One line per series over a shared y axis, each with a faint fill,
 * and an optional threshold line. List the series back to front.
 */
export function Lines({
  width,
  height,
  series,
  labels,
  format,
  reference,
  colors,
}: {
  width: number;
  height: number;
  series: LineSeries[];
  labels: string[];
  /** a y tick as text; gets the largest tick too, to pick one unit for the axis */
  format: (tick: number, max: number) => string;
  /** a dashed horizontal line, e.g. the degraded threshold; skipped when far above the data */
  reference?: { value: number; label: string };
  colors: ShareColors;
}) {
  const bottom = height - LABELS;
  const right = width - AXIS;
  const count = labels.length;
  const peak = Math.max(...series.flatMap((s) => s.values), 0);
  // a reference a little over the data stretches the axis to show it: a healthy
  // monitor sits under its threshold. One far above would flatten the lines.
  const reach =
    reference && reference.value <= peak * REFERENCE_REACH
      ? Math.max(peak, reference.value)
      : peak;
  const ticks = niceTicks(reach);
  const max = ticks.at(-1) ?? 1;
  const y = linear(0, max, bottom, TOP);
  const step = right / Math.max(count - 1, 1);
  const x = (i: number) => (count === 1 ? right / 2 : step * i);
  const paths = series.map(({ key, color, values }) => {
    const points = values.map((v, i): [number, number] => [x(i), y(v)]);
    const line = monotonePath(points);
    return {
      key,
      color,
      line,
      area:
        points.length > 1
          ? `${line}L${points.at(-1)?.[0]},${bottom}L${points[0][0]},${bottom}Z`
          : "",
    };
  });
  const ref = reference && reference.value <= max ? reference : null;
  return (
    <div style={{ display: "flex", position: "relative", width, height }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <defs>
          {paths.map(({ key, color }) => (
            <linearGradient
              key={key}
              id={`fill-${key}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={color} stopOpacity={0.18} />
              <stop offset="100%" stopColor={color} stopOpacity={0.01} />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((t) => (
          <line
            key={t}
            x1={0}
            x2={right}
            y1={y(t)}
            y2={y(t)}
            stroke={colors.border}
            strokeWidth={1}
          />
        ))}
        {paths.flatMap(({ key, area }) =>
          area ? [<path key={key} d={area} fill={`url(#fill-${key})`} />] : [],
        )}
        {paths.map(({ key, color, line }) => (
          <path
            key={key}
            d={line}
            fill="none"
            stroke={color}
            strokeWidth={2.5}
          />
        ))}
        {ref ? (
          <line
            x1={0}
            x2={right}
            y1={y(ref.value)}
            y2={y(ref.value)}
            stroke={colors.warning}
            strokeWidth={1.5}
            strokeDasharray="6 6"
          />
        ) : null}
      </svg>
      {ticks.map((t) => (
        <AxisLabel
          key={t}
          top={y(t) - 10}
          left={right + 10}
          color={colors.muted}
        >
          {format(t, max)}
        </AxisLabel>
      ))}
      {ref ? (
        <AxisLabel top={y(ref.value) - 24} left={0} color={colors.warning}>
          {ref.label}
        </AxisLabel>
      ) : null}
      <XLabels
        labels={labels}
        x={x}
        top={bottom + 8}
        color={colors.muted}
        width={right}
      />
    </div>
  );
}

function AxisLabel({
  top,
  left,
  color,
  children,
}: {
  top: number;
  left: number;
  color: string;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        position: "absolute",
        top,
        left,
        display: "flex",
        fontSize: 15,
        color,
      }}
    >
      {children}
    </div>
  );
}
