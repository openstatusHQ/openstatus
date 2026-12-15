import { thresholdTone } from "@/data/history-highlight.client";
import { formatAvailability } from "@/data/monitor-report.client";

import { MONO } from "./fonts";
import type { ShareColors } from "./theme";

const HEAD = 40;
const ROW = 46;
// a short table opens its rows up to this, so a tall image is not mostly empty
const ROW_MAX = 84;

/** The height at which a table of `lines` rows drops none of them. */
export const shareTableHeight = (lines: number) => HEAD + lines * ROW;

export type ShareCell = {
  text: string;
  tone?: "success" | "destructive" | "muted";
};

/** A percentage, colored like the History tabs color it against the viewer's highlight. */
export function percentCell(
  value: number | null,
  threshold: number | null,
): ShareCell {
  const tone = thresholdTone(value, threshold);
  return {
    text: formatAvailability(value),
    tone: tone === "faint" ? "muted" : tone === "foreground" ? undefined : tone,
  };
}

/** A `yyyy-MM` key as a row or column label. */
export const monthLabel = (key: string, month: "long" | "short") =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month,
    year: "numeric",
  });

export type ShareRow = {
  label: string;
  cells: ShareCell[];
  /** the row that sums the others up */
  strong?: boolean;
};

export type ShareCountLabel = [one: string, other: string];

/** "+ 3 more components": what an image had no room for. */
export const shareCount = (count: number, [one, other]: ShareCountLabel) =>
  `+ ${count} ${count === 1 ? one : other}`;

/**
 * Labelled rows of right-aligned figures. Rows that do not fit the height are
 * dropped from the end and counted in a last line, so the image never clips.
 */
export function ShareTable({
  width,
  height,
  labelWidth,
  corner,
  head,
  rows,
  hidden,
  more,
  colors,
}: {
  width: number;
  height: number;
  labelWidth: number;
  /** heads the label column */
  corner: string;
  head: string[];
  rows: ShareRow[];
  /** names the dropped rows, for one and for several */
  hidden: ShareCountLabel;
  /** joins the last line, e.g. the columns that were left off */
  more?: string;
  colors: ShareColors;
}) {
  const fits = Math.max(1, Math.floor((height - HEAD) / ROW));
  // `more` needs the last line even when every row would fit
  const shown =
    rows.length + (more ? 1 : 0) > fits ? rows.slice(0, fits - 1) : rows;
  const dropped = rows.length - shown.length;
  const last = [
    ...(dropped > 0 ? [shareCount(dropped, hidden)] : []),
    ...(more ? [more] : []),
  ].join(" · ");
  const lines = shown.length + (last ? 1 : 0);
  const rowHeight = Math.min(
    ROW_MAX,
    Math.max(ROW, Math.floor((height - HEAD) / lines)),
  );
  const column = (width - labelWidth) / Math.max(head.length, 1);
  const cell = {
    display: "flex",
    justifyContent: "flex-end",
    width: column,
  } as const;
  return (
    <div style={{ display: "flex", flexDirection: "column", width, height }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          height: HEAD,
          fontSize: 17,
          color: colors.muted,
        }}
      >
        <div style={{ display: "flex", width: labelWidth }}>{corner}</div>
        {head.map((label) => (
          <div key={label} style={cell}>
            {label}
          </div>
        ))}
      </div>
      {shown.map((row) => (
        <div
          key={row.label}
          style={{
            display: "flex",
            alignItems: "center",
            height: rowHeight,
            borderTop: `1px solid ${colors.border}`,
            fontSize: 20,
          }}
        >
          <div
            style={{
              display: "block",
              width: labelWidth,
              paddingRight: 16,
              lineClamp: 1,
              color: row.strong ? colors.foreground : colors.muted,
            }}
          >
            {row.label}
          </div>
          {row.cells.map((value, i) => (
            <div
              key={head[i]}
              style={{
                ...cell,
                fontFamily: MONO,
                color: value.tone ? colors[value.tone] : colors.foreground,
              }}
            >
              {value.text}
            </div>
          ))}
        </div>
      ))}
      {last ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            height: rowHeight,
            borderTop: `1px solid ${colors.border}`,
            fontSize: 18,
            color: colors.muted,
          }}
        >
          {last}
        </div>
      ) : null}
    </div>
  );
}
