import type { Layout } from "./layout";
import type { PlotMargins } from "../../ui/common/plotDialogModel";
import { sheetPrintableRect } from "./plotPresets";
import type { BaseUnit } from "../units/units";

/**
 * §9's VIEWPORT PRESETS — `MVIEW 2`, `3` and `4`, and `MVIEW Fit` (added
 * 2026-10-06: the Sheet panel creates one fitted window, or the presets
 * 2 / 3 / 4).
 *
 * The arrangements are the conventional ones, word for word, because the familiarity
 * principle is the whole reason a preset exists: a drafter who has typed
 * `MVIEW 3 Right` for twenty years should get the picture they expect.
 *
 * | count | arrangement | picture |
 * |---|---|---|
 * | 2 | `Vertical` (default) | two side by side — the dividing line is vertical |
 * | 2 | `Horizontal` | one above the other — the dividing line is horizontal |
 * | 3 | `Right` (default) | one large window on the RIGHT, two stacked on the left |
 * | 3 | `Left` | one large window on the LEFT, two stacked on the right |
 * | 3 | `Above` | one large window ABOVE, two side by side below |
 * | 3 | `Below` | one large window BELOW, two side by side above |
 * | 3 | `Horizontal` | three stacked rows |
 * | 3 | `Vertical` | three columns |
 * | 4 | — | two by two |
 *
 * ⚠ **The windows SHARE their edges, with no gutter between them** — that is
 * what other CAD programs draw, and a gutter is a decision about the sheet (how much,
 * in which unit) that a preset has no business making. A drafter who wants one
 * moves an edge by its grip.
 *
 * ⚠ **Reading order**: top row first, left to right — the order a drafter
 * numbers them in, and the order the Sheet panel lists them.
 */
export interface PaperRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export const TWO_ARRANGEMENTS = ["Horizontal", "Vertical"] as const;
export const THREE_ARRANGEMENTS = ["Horizontal", "Vertical", "Above", "Below", "Left", "Right"] as const;
export type TwoArrangement = (typeof TWO_ARRANGEMENTS)[number];
export type ThreeArrangement = (typeof THREE_ARRANGEMENTS)[number];

/** A rectangle cut into `cols` × `rows` equal cells, in reading order (top row first). */
function grid(r: PaperRect, cols: number, rows: number): PaperRect[] {
  const w = (r.maxX - r.minX) / cols;
  const h = (r.maxY - r.minY) / rows;
  const out: PaperRect[] = [];
  // ⚠ Paper Y runs UP, so the TOP row is the one at `maxY`.
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      out.push({
        minX: r.minX + col * w,
        maxX: r.minX + (col + 1) * w,
        maxY: r.maxY - row * h,
        minY: r.maxY - (row + 1) * h,
      });
    }
  }
  return out;
}

export function arrangeTwo(r: PaperRect, how: TwoArrangement): PaperRect[] {
  return how === "Vertical" ? grid(r, 2, 1) : grid(r, 1, 2);
}

export function arrangeThree(r: PaperRect, how: ThreeArrangement): PaperRect[] {
  const midX = (r.minX + r.maxX) / 2;
  const midY = (r.minY + r.maxY) / 2;
  switch (how) {
    case "Horizontal":
      return grid(r, 1, 3);
    case "Vertical":
      return grid(r, 3, 1);
    case "Above":
      // The large window across the top, the two small ones below it.
      return [{ ...r, minY: midY }, ...grid({ ...r, maxY: midY }, 2, 1)];
    case "Below":
      return [...grid({ ...r, minY: midY }, 2, 1), { ...r, maxY: midY }];
    case "Left":
      // Reading order: the large left one starts the top row, then the
      // right column top to bottom.
      return [{ ...r, maxX: midX }, ...grid({ ...r, minX: midX }, 1, 2)];
    case "Right": {
      const [top, bottom] = grid({ ...r, maxX: midX }, 1, 2);
      return [top!, { ...r, minX: midX }, bottom!];
    }
  }
}

export function arrangeFour(r: PaperRect): PaperRect[] {
  return grid(r, 2, 2);
}

/**
 * ONE of the presets, as data: `MVIEW Fit`, or a count and — for 2 and 3 — which
 * arrangement of it (added 2026-10-19 for the Sheet panel's ICONS).
 */
export type ViewportArrangement =
  | { readonly count: "Fit" }
  | { readonly count: "2"; readonly how: TwoArrangement }
  | { readonly count: "3"; readonly how: ThreeArrangement }
  | { readonly count: "4" };

/**
 * ⛔ **The ONE door from a preset to its windows**, for `MVIEW` and for the Sheet
 * panel's Add… icons alike (2026-10-19).
 *
 * The panel draws each menu item's picture from the rectangles THIS returns, and
 * MVIEW places its windows on the rectangles this returns, so the picture and
 * what the item makes cannot come from two places. `sheetPanelIcons.test.tsx`
 * runs the command for every item and compares.
 */
export function arrangeViewports(r: PaperRect, a: ViewportArrangement): PaperRect[] {
  switch (a.count) {
    case "Fit":
      return [r];
    case "2":
      return arrangeTwo(r, a.how);
    case "3":
      return arrangeThree(r, a.how);
    case "4":
      return arrangeFour(r);
  }
}

export const NO_MARGINS: PlotMargins = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The part of the sheet a window may be placed in: **inside the dashed line
 * the sheet draws** (ruled 2026-10-19, "Inside the dashed line").
 *
 * ⛔⛔ **The rectangle is `plotPresets.sheetPrintableRect`**, the one function
 * the renderer draws the dashed line from and whose border numbers the plot's
 * fit uses (`hardwareBorder`), so a window placed here lands exactly inside the
 * line the drafter sees. Per side it is the TIGHTER of the sheet's margin and
 * the hardware border: no margins is the quarter inch all round (converted to
 * `base`), and margins wider than that are the margins, as before.
 *
 * ⚠⚠ **2026-10-06's ruling was "no margins means Fit fills the paper"** — this
 * function returned the WHOLE paper then, and `MVIEW Fit`'s frame sat on the
 * paper's edge, where no printer prints. Overturned 2026-10-19.
 *
 * ⚠ **The margins are the SHEET's, resolved by `plotPresets.sheetMargins`**
 * (its own settings, else its preset, else the drawing's default) and passed
 * in by the caller; `undefined` is none. `base` is the drawing's unit, which
 * the quarter INCH is converted to.
 *
 * ⚠ A margin wider than the paper leaves NOTHING, and that is returned as
 * null rather than as an inside-out rectangle, so a caller refuses instead of
 * making a window with negative size.
 */
export function printableArea(
  layout: Layout,
  margins: PlotMargins | undefined,
  base: BaseUnit,
): PaperRect | null {
  const r = sheetPrintableRect(layout.paper, margins, base);
  return r.maxX > r.minX && r.maxY > r.minY ? r : null;
}
