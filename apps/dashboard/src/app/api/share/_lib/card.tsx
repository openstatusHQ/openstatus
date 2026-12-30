import type { ReactNode } from "react";

import {
  SHARE_SIZES,
  type ShareSize,
  type ShareTheme,
} from "@/lib/share/options";

import { MONO, SANS } from "./fonts";
import { SHARE_COLORS, type ShareColors } from "./theme";

const PAD = 56;
const HEADER = 92;
const FIGURE = 118;
const FOOTER = 44;
const GAP = 32;
// a full-length image stops growing here; the plot counts what it left out
const MAX_PLOT = 6000;

export type ShareFigure = {
  label: string;
  value: string;
  tone?: "success" | "warning" | "destructive";
  /** a dot before the label, in the color of the figure's line in the plot */
  dot?: string;
};

/** The box a plot draws into, and the theme's colors to draw it with. */
export type SharePlotBox = {
  width: number;
  height: number;
  colors: ShareColors;
};

/** What an image route decides; `shareImage` adds the look and the footer. */
export type ShareCardContent = {
  title: string;
  subtitle: string;
  /** the strip under the title; left out, the plot takes its room */
  figures?: ShareFigure[];
  /**
   * Draws into the box left for the plot. A prop, not `children`: the renderer
   * walks `children` for images before rendering and throws on a function.
   */
  plot: (box: SharePlotBox) => ReactNode;
  /**
   * The height the plot needs to show all it has. With it the image can be
   * asked for at full length, where the frame grows around a plot this tall.
   */
  plotHeight?: number;
};

type ShareCardLook = { size: ShareSize; full?: boolean };

/** How the figures are laid out and how tall everything but the plot is. */
function frame(figures: number, size: ShareSize) {
  // the taller sizes stack the figures two by two, so the plot is not stretched to fill
  const columns = size === "landscape" ? figures : 2;
  const rows = Math.ceil(figures / columns);
  return {
    columns,
    rows,
    // a card without figures gives their room, and their gap, to the plot
    chrome:
      2 * PAD + HEADER + FOOTER + 2 * GAP + (rows ? rows * FIGURE + GAP : 0),
  };
}

/** The pixels an image is drawn at: its size, or at full length what its plot takes. */
export function shareCardSize(
  {
    figures = [],
    plotHeight,
  }: Pick<ShareCardContent, "figures" | "plotHeight">,
  { size, full }: ShareCardLook,
) {
  const { width, height } = SHARE_SIZES[size];
  return full && plotHeight
    ? {
        width,
        height:
          frame(figures.length, size).chrome + Math.min(plotHeight, MAX_PLOT),
      }
    : { width, height };
}

/** The width a plot gets at `size`, for content that depends on it before it is drawn. */
export const sharePlotWidth = (size: ShareSize) =>
  SHARE_SIZES[size].width - 2 * PAD;

/**
 * The frame every share image uses: title, a row of figures, one plot and the
 * wordmark. The plot's box grows with the size.
 */
export function ShareCard({
  size,
  full,
  theme,
  title,
  subtitle,
  figures = [],
  note,
  plot,
  plotHeight,
}: ShareCardContent &
  ShareCardLook & {
    theme: ShareTheme;
    /** bottom left: when the image was drawn */
    note: string;
  }) {
  const { width, height } = shareCardSize(
    { figures, plotHeight },
    { size, full },
  );
  const colors = SHARE_COLORS[theme];
  const { columns, rows, chrome } = frame(figures.length, size);
  const box = { width: sharePlotWidth(size), height: height - chrome, colors };
  return (
    <div
      style={{
        width,
        height,
        display: "flex",
        flexDirection: "column",
        padding: PAD,
        background: colors.background,
        color: colors.foreground,
        fontFamily: SANS,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", height: HEADER }}>
        <div
          style={{
            display: "block",
            fontSize: 44,
            lineHeight: 1.2,
            // one line: a long monitor name is cut, never wrapped into the figures
            lineClamp: 1,
          }}
        >
          {title}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 22,
            color: colors.muted,
            marginTop: 6,
          }}
        >
          {subtitle}
        </div>
      </div>
      {rows ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            height: rows * FIGURE,
            marginTop: GAP,
            border: `1px solid ${colors.border}`,
            borderRadius: 14,
            background: colors.card,
            overflow: "hidden",
          }}
        >
          {figures.map((figure, i) => (
            <div
              key={figure.label}
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                width: `${100 / columns}%`,
                height: FIGURE,
                padding: "0 24px",
                // no `undefined` style values: the renderer throws on them
                ...(i % columns
                  ? { borderLeft: `1px solid ${colors.border}` }
                  : {}),
                ...(i >= columns
                  ? { borderTop: `1px solid ${colors.border}` }
                  : {}),
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  fontSize: 19,
                  color: colors.muted,
                }}
              >
                {figure.dot ? (
                  <div
                    style={{
                      width: 10,
                      height: 10,
                      marginRight: 8,
                      borderRadius: 5,
                      background: figure.dot,
                    }}
                  />
                ) : null}
                {figure.label}
              </div>
              <div
                style={{
                  display: "flex",
                  marginTop: 8,
                  fontFamily: MONO,
                  fontSize: 32,
                  color: figure.tone ? colors[figure.tone] : colors.foreground,
                }}
              >
                {figure.value}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <div style={{ display: "flex", marginTop: GAP, height: box.height }}>
        {plot(box)}
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          height: FOOTER,
          marginTop: GAP,
          fontSize: 20,
          color: colors.muted,
        }}
      >
        <div style={{ display: "flex" }}>{note}</div>
        <div style={{ display: "flex", color: colors.foreground }}>
          openstatus.dev
        </div>
      </div>
    </div>
  );
}

/** Fills the plot box when there is nothing to chart. */
export function ShareEmpty({
  colors,
  children,
}: {
  colors: ShareColors;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        border: `1px dashed ${colors.border}`,
        borderRadius: 14,
        fontSize: 22,
        color: colors.muted,
      }}
    >
      {children}
    </div>
  );
}
