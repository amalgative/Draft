/**
 * How many ribbon panels fit (spec.md §11.3's overflow).
 *
 * §11.3: "narrow windows collapse tool groups into flyouts rather than breaking
 * the layout." Everything about that is a measurement except the RULE, which is
 * here so it can be tested without a browser.
 *
 * **The rule is dimension-agnostic on purpose.** Docked left or right, the
 * scarce axis is HEIGHT rather than width, and the arithmetic is identical — so
 * the caller measures whichever one the dock makes scarce and this stays one
 * function. A second `fitPanelsVertically` would have been two places for the
 * reservation rule to drift.
 */

/**
 * Where the ribbon sits (spec.md §11.3).
 *
 * §11.3 also lists FLOATING, which is deliberately absent — §11.6 settled that
 * argument for the same shape: "a floating palette of buttons is a window to
 * manage, and a ribbon panel undocked is the same thing with a better home."
 * Draft ships no floating surfaces, and one exception would be the whole
 * feature.
 */
export const RIBBON_DOCKS = ["top", "bottom", "left", "right"] as const;
export type RibbonDock = (typeof RIBBON_DOCKS)[number];

/** Do panels stack down the screen rather than along it? */
export const isVertical = (dock: RibbonDock): boolean => dock === "left" || dock === "right";

/**
 * How big the ribbon's icons are (spec.md §11.3's customization).
 *
 * NAMED sizes rather than a pixel number, and the reason is the panel widths:
 * the overflow measurement caches a natural width per tab, so a free-form size
 * would be a continuous knob that invalidates that cache on every keystroke. A
 * drafter wants "bigger", not 27.
 */
export const RIBBON_ICON_SIZES = ["small", "medium", "large"] as const;
export type RibbonIconSize = (typeof RIBBON_ICON_SIZES)[number];

/**
 * Pixels per named size.
 *
 * Medium is 20, which is what the ribbon shipped with — so a drafter who never
 * touches this setting sees no change, which is the only acceptable default for
 * a preference added to a surface people are already using.
 */
export const ICON_PX: Record<RibbonIconSize, number> = {
  small: 14,
  medium: 20,
  large: 28,
};

/**
 * Where the panels sit along the strip.
 *
 * A wide window leaves the ribbon mostly empty to the right of its panels, and
 * which end that space belongs on is a preference rather than an answer —
 * `centre` puts the tools under the drafter's gaze, `right` puts them near the
 * panels most drafters dock on that side.
 */
export const RIBBON_ALIGNMENTS = ["left", "centre", "right"] as const;
export type RibbonAlign = (typeof RIBBON_ALIGNMENTS)[number];

/** Width the "»" button needs, including the gap before it. */
export const OVERFLOW_WIDTH = 30;

/**
 * How many of `widths` to show, in order, given `available` pixels.
 *
 * **Room for the "»" is reserved only when something will actually overflow**,
 * and getting that backwards is the classic bug: reserving unconditionally makes
 * the last panel disappear at a width where everything fitted, and the drafter
 * sees a flyout holding one item for no reason.
 *
 * **At least one panel always shows.** A ribbon rendered as a single "»" is
 * indistinguishable from a broken one — it costs its full height and displays no
 * tool at all, which is worse than clipping. A drafter with a window that narrow
 * has §11.3's collapse-to-tabs, which is the honest way to get the height back.
 *
 * Panels are dropped from the RIGHT because `groups.ts` is ordered by how much a
 * drafter reaches for them; the first panel of Draw is Lines, and the last is the
 * one they can afford to open a flyout for.
 */
export function fitPanels(
  widths: readonly number[],
  available: number,
  overflow: number = OVERFLOW_WIDTH,
): number {
  if (!widths.length) return 0;
  const total = widths.reduce((a, b) => a + b, 0);
  if (total <= available) return widths.length;

  const room = available - overflow;
  let used = 0;
  let n = 0;
  for (const w of widths) {
    if (used + w > room) break;
    used += w;
    n++;
  }
  return Math.max(1, n);
}

/* ── Stacked lines: a side dock in COLUMNS, a top or bottom dock in ROWS ──────
   Requested 2026-10-07: *in a left or right dock, dragging right/left to
   stack additional icons into view*, as some 3D modellers do.

   ⚠⚠ **ONE MODEL FOR ALL FOUR DOCKS, and that is the same decision `fitPanels`
   made.** Docked to a side, each panel's buttons run in rows of `n` COLUMNS and
   the strip widens a column at a time; docked top or bottom, each panel's
   buttons run in columns of `n` ROWS and the strip deepens a row at a time.
   Either way a panel gets SHORTER along the scarce axis as `n` grows, so more
   panels fit and fewer go into the `»`. The arithmetic below is the same
   arithmetic with the axes named differently, and two copies of it would be two
   places for it to drift. */

/**
 * Button width per named icon size, in CSS px before `--ui-scale`.
 *
 * ⚠ **A MIRROR of `tokens.css`** (`.ribbon-btn`, `.ribbon.icons-small
 * .ribbon-btn`, `.ribbon.icons-large .ribbon-btn`), because a side dock's width
 * is computed from it: a strip one pixel too narrow wraps every row of a panel
 * to one column fewer. `ribbonLines.test.ts` reads the stylesheet and fails if
 * the two disagree.
 */
export const BUTTON_PX: Record<RibbonIconSize, number> = {
  small: 46,
  medium: 58,
  large: 68,
};

/** The flex `gap` between two buttons in a panel body — not scaled. */
export const BUTTON_GAP = 1;

/**
 * What a side dock is wide BEYOND its columns: the strip's 6px padding either
 * side, its 1px border on the drawing's side, and **1px of slack**.
 *
 * ⚠ The slack is not tidiness. Button widths are `calc(… * var(--ui-scale))`,
 * which is fractional at any scale but 1, and a flex row that comes out a
 * hundredth of a pixel short wraps to one column fewer than the drafter dragged.
 */
export const SIDE_CHROME_PX = 6 + 6 + 1 + 1;

/**
 * How many columns a side dock had before it could be widened — what fits across
 * the old fixed 178px at each size.
 *
 * ⚠⚠ **The default is the old CONTENT, not the old width.** The strip used to be
 * 178px whatever the icons were, so it held three small buttons a row and two of
 * either larger size. Keeping those counts means a drafter who never drags sees
 * the same buttons in the same rows; only the dead space past them is gone. A
 * single default of two would have taken a column away from every small-icon
 * side dock on the day this shipped.
 */
export const DEFAULT_SIDE_COLUMNS: Record<RibbonIconSize, number> = {
  small: 3,
  medium: 2,
  large: 2,
};

/** The old fixed width, kept only so a test can derive the defaults above from it. */
export const LEGACY_SIDE_WIDTH = 178;

/**
 * The ceiling on stacked lines whatever the screen, so a hand-edited
 * `"left": 400` in `settings.json` cannot render a strip metres wide. The real
 * limit is the drawing's minimum (`MIN_CANVAS_PX`), which is usually lower.
 */
export const MAX_RIBBON_LINES = 12;

/**
 * The least the drawing keeps when the ribbon is widened or deepened, in px.
 *
 * A strip that can be dragged across the whole window is one a drafter can lose
 * the drawing behind, and dragging it back means finding a 5px handle at the far
 * edge of the screen.
 */
export const MIN_CANVAS_PX = { width: 320, height: 200 } as const;

/**
 * Stacked lines per dock. **`0` means "the shipped default for this dock and
 * icon size"** — one row across the top or bottom, `DEFAULT_SIDE_COLUMNS` down a
 * side — so a drafter who never drags keeps following the default if it moves.
 *
 * ⚠ Per DOCK, not one number: the request was for the width to be kept per side, and
 * a column count means nothing to a top dock, which counts rows.
 */
export type RibbonLines = Record<RibbonDock, number>;
export const AUTO_RIBBON_LINES: RibbonLines = { top: 0, bottom: 0, left: 0, right: 0 };

/**
 * The lines a dock renders with, from what is stored.
 *
 * ⚠ Read defensively: `settings.json` is hand-editable and the cascade only
 * checks that the value is a NUMBER, so `2.7`, `-1` and `1e9` all arrive. A
 * fraction is rounded, anything below one is the default, and anything above
 * the ceiling is the ceiling.
 */
export function effectiveLines(
  stored: number | undefined,
  dock: RibbonDock,
  size: RibbonIconSize,
): number {
  const fallback = isVertical(dock) ? DEFAULT_SIDE_COLUMNS[size] : 1;
  if (typeof stored !== "number" || !Number.isFinite(stored)) return fallback;
  const n = Math.round(stored);
  if (n < 1) return fallback;
  return Math.min(n, MAX_RIBBON_LINES);
}

/**
 * The width of a side dock holding `columns` buttons a row, in px.
 *
 * ⚠ This IS the strip's width — `Ribbon.tsx` sets it inline — rather than a
 * prediction of one, so the column count a drafter drags to is the one the
 * panels wrap at.
 */
export function sideDockWidth(columns: number, size: RibbonIconSize, scale = 1): number {
  const n = Math.max(1, Math.round(columns));
  return n * BUTTON_PX[size] * scale + (n - 1) * BUTTON_GAP + SIDE_CHROME_PX;
}

/**
 * How many whole columns fit across `px` at this icon size — at least one.
 *
 * The inverse of `sideDockWidth`: `columnsForWidth(sideDockWidth(n)) === n`.
 */
export function columnsForWidth(px: number, size: RibbonIconSize, scale = 1): number {
  const pitch = BUTTON_PX[size] * scale + BUTTON_GAP;
  const n = Math.floor((px - SIDE_CHROME_PX + BUTTON_GAP + 1e-6) / pitch);
  return Math.max(1, n);
}

/**
 * The line count a drag has reached: `start` plus whole `pitch`es of `delta`,
 * snapped to the NEAREST whole line and clamped to `[1, max]`.
 *
 * ⚠ `delta` is already signed toward the drawing — positive means "wider" or
 * "deeper" whichever edge the strip is on. The caller owns that sign because it
 * owns the dock; this owns the snapping.
 *
 * ⚠ NEAREST, not floor: a drag that has gone most of the way to the next column
 * is a drafter asking for it, and flooring would make the handle feel sticky in
 * one direction only.
 */
export function linesForDrag(start: number, delta: number, pitch: number, max: number): number {
  const top = Math.max(1, max);
  if (!(pitch > 0)) return Math.max(1, Math.min(start, top));
  return Math.max(1, Math.min(start + Math.round(delta / pitch), top));
}

/**
 * The most lines the drawing can afford.
 *
 * `spare` is how far the drawing extends PAST its minimum along the axis the
 * strip grows into, measured with `current` lines showing; each extra line costs
 * one `pitch`. ⚠⚠ The answer is the same whichever line count it is measured
 * at — a line added to the strip is a line taken from the drawing — which is
 * what lets the shell re-measure on every resize without the clamp feeding back
 * into itself.
 *
 * A window too small for even the current count gives fewer, never less than
 * one: one column is the strip, and below it there is only hiding the ribbon.
 */
export function maxLines(current: number, pitch: number, spare: number): number {
  if (!(pitch > 0) || !Number.isFinite(spare)) return MAX_RIBBON_LINES;
  const n = current + Math.floor(spare / pitch);
  return Math.max(1, Math.min(n, MAX_RIBBON_LINES));
}

/**
 * The extent of a panel's BODY along the scarce axis, with its buttons stacked
 * `lines` to a line.
 *
 * `items` are the buttons' own extents along that axis — their HEIGHTS down a
 * side, their WIDTHS across the top — and they flow in order, `lines` at a time:
 * a row of `lines` columns down a side, a column of `lines` rows across the top.
 * Each group is as deep as its deepest button, which is what a wrapped flex row
 * and a column-flowing grid both do.
 */
export function bodyExtent(items: readonly number[], lines: number, gap = BUTTON_GAP): number {
  if (!items.length) return 0;
  const per = Math.max(1, Math.round(lines));
  let total = 0;
  let groups = 0;
  for (let i = 0; i < items.length; i += per) {
    total += Math.max(...items.slice(i, i + per));
    groups++;
  }
  return total + (groups - 1) * gap;
}

/**
 * One panel as measured: the part of its extent along the scarce axis that is
 * NOT its buttons (caption, separator, padding), and each button's own extent.
 * A collapsed panel has no buttons, so stacking never changes it.
 *
 * `floor` is the least its content can be, whatever the buttons do — across the
 * top that is the CAPTION's width, because a panel is as wide as the wider of
 * its buttons and its name. Down a side the caption stacks under the buttons
 * instead, so it is in `fixed` and there is no floor.
 */
export interface MeasuredPanel {
  readonly fixed: number;
  readonly items: readonly number[];
  readonly floor?: number;
}

/** A measured panel's extent at `lines`. */
export function panelExtent(p: MeasuredPanel, lines: number, gap = BUTTON_GAP): number {
  return p.fixed + Math.max(bodyExtent(p.items, lines, gap), p.floor ?? 0);
}

/**
 * The line count that shows every panel, for the handle's double-click.
 *
 * The SMALLEST count in `[1, max]` at which `fitPanels` shows them all — the
 * narrowest strip that needs no `»`. If no count up to `max` does, the smallest
 * one that shows the MOST: past that point a wider strip costs the drawing and
 * buys nothing.
 *
 * `panelGap` is what the caller charges each panel beyond its own box (its
 * margin), so this fits with exactly the arithmetic the live overflow uses.
 */
export function linesToFit(
  panels: readonly MeasuredPanel[],
  available: number,
  max: number,
  panelGap = 0,
  overflow = OVERFLOW_WIDTH,
): number {
  const top = Math.max(1, Math.min(max, MAX_RIBBON_LINES));
  let best = 1;
  let bestShown = -1;
  for (let n = 1; n <= top; n++) {
    const shown = fitPanels(
      panels.map((p) => panelExtent(p, n) + panelGap),
      available,
      overflow,
    );
    if (shown === panels.length) return n;
    if (shown > bestShown) {
      best = n;
      bestShown = shown;
    }
  }
  return best;
}

/* ── Where a side dock's flyouts open (fix/115) ───────────────────────────────
   The `»` overflow's and a collapsed panel's flyout, down a side. Pure, so the
   placement can be held without a layout engine; `Ribbon.tsx` feeds it rects. */

/** The gap between a side flyout and the strip, and its least distance from the window's edges. */
export const FLYOUT_PAD_PX = 6;

/** A side flyout's place, in viewport px. */
export interface SideFlyoutPlace {
  readonly left: number;
  readonly top: number;
  /** The tallest it may be: the window less a pad above and below. */
  readonly maxHeight: number;
  /** Taller than `maxHeight`, so it scrolls. */
  readonly scrolls: boolean;
  /**
   * What it is wide BEYOND the strip's width: the scrollbar when it scrolls,
   * otherwise nothing.
   */
  readonly extraWidth: number;
}

/**
 * Where a side dock's flyout opens: BESIDE the strip on the DRAWING's side —
 * right of a left dock, left of a right dock — level with what opened it, and
 * kept on screen.
 *
 * ⚠⚠ **A scrolling flyout is widened by its scrollbar** (fix/115). It is the
 * strip's width so its panels keep the strip's columns, and a classic scrollbar
 * takes its width from INSIDE the box: measured in WebKitGTK, a two-column
 * flyout that scrolled laid every button out in ONE column, and a one-column
 * flyout overflowed sideways as well as down.
 *
 * ⚠ Clamped on screen along both axes. Along x that can only bite in a window
 * narrower than the drawing's own minimum, and on screen beats beside there.
 */
export function sideFlyoutPlace(
  dock: "left" | "right",
  anchorTop: number,
  strip: { readonly left: number; readonly right: number },
  flyout: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  scrollbar = 0,
): SideFlyoutPlace {
  const pad = FLYOUT_PAD_PX;
  const maxHeight = Math.max(0, viewport.height - 2 * pad);
  const scrolls = flyout.height > maxHeight;
  const extraWidth = scrolls ? Math.max(0, scrollbar) : 0;
  const width = flyout.width + extraWidth;
  const top = Math.max(pad, Math.min(anchorTop, viewport.height - pad - Math.min(flyout.height, maxHeight)));
  const beside = dock === "left" ? strip.right + pad : strip.left - pad - width;
  const left = Math.max(pad, Math.min(beside, viewport.width - pad - width));
  return { left, top, maxHeight, scrolls, extraWidth };
}

/** A top/bottom flyout's place, in viewport px. */
export interface HorizontalFlyoutPlace {
  readonly left: number;
  readonly top: number | null;
  readonly bottom: number | null;
  readonly width: number | null;
  readonly maxWidth: number;
  readonly maxHeight: number;
}

/**
 * Where a top or bottom dock's flyout opens.
 *
 * For the `>>` overflow flyout (`fullWidth: true`), the flyout spans the full
 * viewport width (`0 .. viewport.width`) instead of shooting off the left edge,
 * and clamps `maxHeight` to the remaining vertical room so every wrapped button
 * stays reachable inside the window. For a collapsed single-panel flyout
 * (`fullWidth: false`), it anchors near `anchor.left` and clamps inside the
 * viewport with a horizontal margin.
 */
export function horizontalFlyoutPlace(
  dock: "top" | "bottom",
  anchor: { readonly left: number; readonly right: number },
  strip: { readonly top: number; readonly bottom: number },
  flyout: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  fullWidth: boolean,
): HorizontalFlyoutPlace {
  const top = dock === "top" ? Math.max(0, strip.bottom) : null;
  const bottom = dock === "bottom" ? Math.max(0, viewport.height - strip.top) : null;
  const maxHeight =
    dock === "top"
      ? Math.max(120, viewport.height - (top ?? 0) - FLYOUT_PAD_PX)
      : Math.max(120, strip.top - FLYOUT_PAD_PX);

  if (fullWidth) {
    return {
      left: 0,
      top,
      bottom,
      width: viewport.width,
      maxWidth: viewport.width,
      maxHeight,
    };
  }

  const maxWidth = Math.max(0, viewport.width - 2 * FLYOUT_PAD_PX);
  const clampedW = Math.min(flyout.width, maxWidth);
  const left = Math.max(
    FLYOUT_PAD_PX,
    Math.min(anchor.left, viewport.width - FLYOUT_PAD_PX - clampedW),
  );
  return {
    left,
    top,
    bottom,
    width: null,
    maxWidth,
    maxHeight,
  };
}

/**
 * One button's label along a row of the strip (fix/115), in viewport px: the
 * button's own box, the label's NATURAL extent (what it covers unbroken — a
 * word longer than the button overhangs it, centred), and the span its panel
 * may use — from its divider to the next panel's, or the strip's edge.
 */
export interface LabelSpan {
  readonly box: readonly [number, number];
  readonly ink: readonly [number, number];
  readonly room: readonly [number, number];
}

/**
 * Which labels in ONE ROW must break inside their button, in order (fix/115).
 *
 * ⛔⛔ **Only a label that would TOUCH something.** A word longer than its button
 * overhangs into the gap beside it, which is harmless until the neighbour's
 * label is there too — in German "Konstruktionslinie" ran into "Strahl" across
 * the top. Breaking every overhanging word would fix that and also break
 * "Construction" at small icons in English, where it overhangs into empty space
 * and reads perfectly well; so a label breaks only when its natural extent
 * reaches a neighbour's, its panel's divider, or the strip's edge — and only on
 * the side where it leaves its own button, so the label that overhangs is the
 * one that gives way. Two that both overhang toward each other both break.
 *
 * `row` is in left-to-right order. ⚠ "Touching" a neighbour's label means
 * coming within `LABEL_CLEARANCE_PX` of it, not overlapping it: measured in
 * WebKitGTK at small icons, "Region" and "Revisionswolke" sat a pixel apart
 * without overlapping and read as one word. A divider or the edge is touched
 * only by crossing it.
 */
export const LABEL_CLEARANCE_PX = 4;

export function labelsThatCollide(row: readonly LabelSpan[], clearance = LABEL_CLEARANCE_PX): boolean[] {
  const slack = 0.5;
  return row.map((s, i) => {
    const prev = row[i - 1];
    const next = row[i + 1];
    const leftLimit = Math.max(s.room[0], prev ? prev.ink[1] + clearance : -Infinity);
    const rightLimit = Math.min(s.room[1], next ? next.ink[0] - clearance : Infinity);
    const outLeft = s.ink[0] < s.box[0] - slack;
    const outRight = s.ink[1] > s.box[1] + slack;
    return (outLeft && s.ink[0] < leftLimit - slack) || (outRight && s.ink[1] > rightLimit + slack);
  });
}

/**
 * The collapse button's arrow (fix/115): it points the way the gesture moves
 * the strip — toward the window's EDGE to minimise, back out to restore.
 *
 * ⚠ The right dock drew the LEFT dock's arrows, pointing into the drawing to
 * minimise. Top and bottom keep the glyphs they have always had.
 */
export function collapseGlyph(dock: RibbonDock, minimised: boolean): string {
  if (dock === "left") return minimised ? "▸" : "◂";
  if (dock === "right") return minimised ? "◂" : "▸";
  return minimised ? "▾" : "▴";
}

/**
 * A collapsed panel's arrow (fix/115): the way its flyout opens. Down a side
 * that is TOWARD THE DRAWING — sideways — and `▾` said "down"; across the top
 * and bottom it keeps the `▾` it has always had.
 */
export function collapsedPanelGlyph(dock: RibbonDock | undefined): string {
  if (dock === "left") return "▸";
  if (dock === "right") return "◂";
  return "▾";
}
