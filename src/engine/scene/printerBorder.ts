import { unitScaleFactor, type BaseUnit } from "../units/units";
import { hardwareMargin } from "./plotPresets";

/**
 * The border a FIT keeps off the paper's edge, and where that number came from
 * (decided 2026-10-06: ask each printer for its real printable area).
 *
 * ⚠⚠ **The rule, in order:**
 * - a PDF has no printer, so it keeps the stated stand-in — `hardwareMargin`,
 *   a quarter inch converted to the drawing's units;
 * - a PRINTER keeps what its queue says it cannot print in, for THIS paper
 *   (`MediaArea`, from `printer_imageable_areas`);
 * - a printer that cannot say — the query failed, or it offers no paper of this
 *   size — keeps the stand-in too, and the source is `unknown` so the surface
 *   SAYS so. ⚠ Never silently: a quarter inch that looks like the printer's
 *   own answer is the defect this replaces.
 *
 * ⚠ The preset's own MARGINS still come first wherever they already did (a
 * model plot); this replaces only the stand-in, which is what was ruled.
 *
 * ⚠⚠ **SYMMETRIC per axis — the larger of each pair.** A fit is CENTRED on the
 * whole paper, so it can only use as much room on each side as the tighter
 * side allows; and which way a driver turns a landscape page onto portrait
 * media is not something Draft can know, so the pair is never split.
 */

/** One paper a queue offers — ⚠ mirrors Rust's `MediaArea`: POINTS, portrait as the queue gives it. */
export interface MediaArea {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
}

/** Where a plot is going, as far as its border is concerned. */
export type PlotOutput =
  | { readonly kind: "pdf" }
  | {
      readonly kind: "printer";
      readonly printer: string;
      /** The queue's answer; `null` when it could not be asked or did not answer. */
      readonly areas: readonly MediaArea[] | null;
    };

export interface FitBorder {
  /** In from the LEFT and RIGHT edges, in paper units. */
  readonly x: number;
  /** In from the TOP and BOTTOM edges, in paper units. */
  readonly y: number;
  /** `default`: no printer. `printer`: the queue's own answer. `unknown`: a printer that could not say. */
  readonly source: "default" | "printer" | "unknown";
  readonly printer?: string;
}

/**
 * How close a queue's paper must be to ours to be the same paper, in points.
 *
 * ⚠ PPDs round to whole points — A4 is `"595 842"` against 595.28 × 841.89 —
 * and the nearest two papers anyone stocks (Letter and A4) are 17 pt apart.
 */
export const MEDIA_MATCH_POINTS = 2;

/** Points per paper unit — ⚠ unitless reads as inches, as `hardwareMargin` does. */
export const pointsPerUnit = (base: BaseUnit): number => 72 / (unitScaleFactor("inches", base) ?? 1);

const near = (a: number, b: number): boolean => Math.abs(a - b) <= MEDIA_MATCH_POINTS;

/**
 * The queue's border for a `widthPt` × `heightPt` page, per axis, in POINTS —
 * or null when the queue offers no paper of that size.
 *
 * ⚠ Matched by SIZE, never by name: Draft says `ANSI-A`, a PPD says `Letter`,
 * an IPP Everywhere queue says `na_letter_8.5x11in`.
 *
 * ⚠⚠ **Several matches take the LARGEST border** — a PPD lists `Letter` beside
 * `Letter.Borderless`, and which one the driver picks for a page of that size
 * is its business; the fit must not reach where either might not print.
 */
export function mediaBorderPoints(
  areas: readonly MediaArea[],
  widthPt: number,
  heightPt: number,
): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  for (const a of areas) {
    const upright = near(a.width, widthPt) && near(a.height, heightPt);
    const turned = near(a.width, heightPt) && near(a.height, widthPt);
    if (!upright && !turned) continue;
    const sides = Math.max(a.left, a.right);
    const ends = Math.max(a.top, a.bottom);
    // ⚠ A SQUARE paper matches both ways round, so neither pairing is known.
    const x = upright && turned ? Math.max(sides, ends) : upright ? sides : ends;
    const y = upright && turned ? Math.max(sides, ends) : upright ? ends : sides;
    best = best ? { x: Math.max(best.x, x), y: Math.max(best.y, y) } : { x, y };
  }
  return best;
}

/** The border a fit onto this `paper` keeps, for this output. See the file header. */
export function fitBorder(
  paper: { readonly width: number; readonly height: number },
  base: BaseUnit,
  output?: PlotOutput,
): FitBorder {
  const m = hardwareMargin(base);
  if (!output || output.kind === "pdf") return { x: m, y: m, source: "default" };
  const k = pointsPerUnit(base);
  const hit = output.areas ? mediaBorderPoints(output.areas, paper.width * k, paper.height * k) : null;
  if (!hit) return { x: m, y: m, source: "unknown", printer: output.printer };
  return { x: hit.x / k, y: hit.y / k, source: "printer", printer: output.printer };
}
