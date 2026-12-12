import type { PaperSize } from "../../engine/scene/layout";
import {
  arrangeViewports,
  type PaperRect,
  type ViewportArrangement,
} from "../../engine/scene/viewportArrangement";

/**
 * The Sheet panel's Add… ICONS (requested 2026-10-19): each item's picture of the
 * sheet with its windows in it.
 *
 * ⛔⛔ **Drawn from `arrangeViewports` — the function MVIEW places its windows
 * with — on the SHEET'S OWN paper and printable area**, so the picture is the
 * windows that item will make on this sheet, scaled down, and never a drawing of
 * what somebody thought it made. `sheetPanelIcons.test.tsx` runs MVIEW for every
 * item and compares its windows with the icon's rectangles.
 *
 * ⚠ The pixel grid: every edge lands on a whole CSS pixel and every 1 px stroke
 * is centred half a pixel in, so the lines are opaque at 1× and two device pixels
 * wide at 2×, rather than grey smears. Windows that share an edge share its
 * pixel, as they share the edge on the sheet. The cost is up to half a pixel of
 * position, which the test's tolerance states.
 *
 * Colours are `currentColor`, the option row's own text colour — `--text`, and
 * `--accent-fg` on the highlighted row — so the icon follows both themes and the
 * highlight with no colour of its own to keep in step.
 */

/** The box an icon is fitted into, in CSS pixels: sized to a menu row's text. */
export const ICON_BOX = { width: 22, height: 16 } as const;

/** A rectangle in the icon, by its pixel EDGES: `left`..`right` and `top`..`bottom`, y down. */
export interface IconRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface IconGeometry {
  /** The SVG's size: the sheet's edges plus the pixel its far strokes stand on. */
  readonly width: number;
  readonly height: number;
  /** The paper's outline. */
  readonly sheet: IconRect;
  /** The windows the item makes, in MVIEW's order. */
  readonly windows: readonly IconRect[];
}

/**
 * The icon for `arrangement` on a sheet of `paper` whose printable area is
 * `printable` — null when its margins leave nothing, which MVIEW refuses, so
 * the icon is the empty sheet.
 */
export function arrangementIconGeometry(
  paper: PaperSize,
  printable: PaperRect | null,
  arrangement: ViewportArrangement,
  box: { width: number; height: number } = ICON_BOX,
): IconGeometry {
  // The whole sheet fitted into the box, a pixel kept for the far stroke.
  const s = Math.min((box.width - 1) / paper.width, (box.height - 1) / paper.height);
  const w = Math.round(paper.width * s);
  const h = Math.round(paper.height * s);
  const x = (v: number) => Math.round(v * s);
  // ⚠ Paper Y runs UP and the icon's runs DOWN.
  const y = (v: number) => Math.round((paper.height - v) * s);
  const edges = (r: PaperRect): IconRect => ({ left: x(r.minX), right: x(r.maxX), top: y(r.maxY), bottom: y(r.minY) });
  return {
    width: w + 1,
    height: h + 1,
    sheet: { left: 0, top: 0, right: w, bottom: h },
    windows: printable ? arrangeViewports(printable, arrangement).map(edges) : [],
  };
}

/** One rectangle as an SVG `rect`, its 1 px stroke on the pixels of its edges. */
const rectAttrs = (r: IconRect) => ({
  x: r.left + 0.5,
  y: r.top + 0.5,
  width: Math.max(0, r.right - r.left),
  height: Math.max(0, r.bottom - r.top),
});

export function ArrangementIcon({ geometry }: { geometry: IconGeometry }) {
  return (
    <svg
      className="sheet-arrangement-icon"
      width={geometry.width}
      height={geometry.height}
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      aria-hidden="true"
      focusable="false"
      style={{ flex: "0 0 auto", display: "block" }}
    >
      <rect data-part="sheet" {...rectAttrs(geometry.sheet)} fill="none" stroke="currentColor" strokeOpacity={0.45} />
      {geometry.windows.map((r, i) => (
        <rect
          key={i}
          data-part="window"
          {...rectAttrs(r)}
          fill="currentColor"
          fillOpacity={0.18}
          stroke="currentColor"
        />
      ))}
    </svg>
  );
}
