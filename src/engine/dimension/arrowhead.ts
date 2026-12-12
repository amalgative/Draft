import type { Point } from "../geometry/vec";
import type { DimArrow, DimGeometry } from "./types";

/**
 * **THE ONE PLACE AN ARROWHEAD'S SHAPE IS DEFINED** — the screen
 * (`dimensionRenderer.ts`), the paper (`plotGeometry.ts`) and both exchange
 * writers (`dimensionPicture.ts`, which DXF and DWG draw from) all ask here.
 *
 * ⛔⛔ Until 2026-09-24 there were THREE copies of `const w = size / 3`, one in
 * each of those files, agreeing only because nobody had changed one.
 *
 * ## ⛔ The closed filled arrowhead is the reference application's: `DIMASZ` long, `DIMASZ / 3` wide
 *
 * Measured from the reference application's own redraw (its 2027 release) of a Draft
 * dimension (`fixtures/dwg/refapp-resaved-draft-sample-dimensions-AC1032.dwg`, SOLIDs
 * 223 and 224, `dwgRefappResaveDimensions.test.ts`): each is 1.5 long along
 * the dimension line for `DIMASZ` 1.5, with its base corners ±0.25 across —
 * a half-width of exactly `DIMASZ / 6`, on both. Draft's was `DIMASZ / 3`,
 * twice as wide.
 *
 * ⚠⚠ **Those two SOLIDs are the only closed filled arrowheads in any file the
 * reference application wrote that Draft has.** The 20 DWGs under
 * `~/Dev/Test files/CAD/` hold 120 dimensions and 240 arrowheads, and all 240 are
 * INSERTs of `_ARCHTICK` (measured 2026-09-24); no closed filled one, no
 * `_ClosedFilled` block. The independent second witness is ezdxf 1.4.4 (MIT), whose
 * `DEFAULT_ARROW_ANGLE` is 18.924644° — `2·atan(1/6)` to the seven digits it prints.
 *
 * ⚠ The OPEN arrowhead and the DOT keep Draft's own `size / 3`: nothing in
 * the corpus or the re-save draws one, so there is nothing to match. The
 * TICK's line is the corpus's `_ARCHTICK` — (−½, −½) to (½, ½) of the size,
 * 20 definitions of 20 — but the reference application's is an LWPOLYLINE
 * `0.15 × size` WIDE, which Draft does not draw.
 */
export const CLOSED_FILLED_HALF_WIDTH = 1 / 6;

/** The open arrowhead's wings and the dot's radius, as fractions of the size. */
export const OPEN_HALF_WIDTH = 1 / 3;
export const DOT_RADIUS = 1 / 3;

/**
 * A point `along` BEHIND the tip and `across` to the left of the direction the
 * tip points — the arrowhead's own frame, in world coordinates.
 */
export function arrowFrame(arrow: Pick<DimArrow, "at" | "angle">): (along: number, across: number) => Point {
  const { at, angle } = arrow;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (along, across) => ({
    x: at.x - cos * along - sin * across,
    y: at.y - sin * along + cos * across,
  });
}

/**
 * The closed filled arrowhead's triangle: the two base corners, then the tip.
 *
 * ⚠ **The base corners in the reference application's order** — the upper one first
 * (the left one when they are level). Its two SOLIDs both open with the corner
 * above the dimension line, whichever way the tip points: it MIRRORS the first
 * arrowhead rather than rotating it. That is witnessed for a horizontal line
 * only; the rule for any other angle is Draft's, and it cannot change what is
 * drawn — only the order the same three points are listed in.
 */
export function closedFilledTriangle(arrow: Pick<DimArrow, "at" | "angle" | "size">): [Point, Point, Point] {
  const back = arrowFrame(arrow);
  const w = arrow.size * CLOSED_FILLED_HALF_WIDTH;
  const a = back(arrow.size, w);
  const b = back(arrow.size, -w);
  // ⚠ "Level" within a billionth of the size: `cos(π / 2)` is 6e-17, not 0,
  // and an exact comparison let that noise pick opposite corners for the two
  // ends of one vertical dimension.
  const rise = a.y - b.y;
  const aFirst = Math.abs(rise) > arrow.size * 1e-9 ? rise > 0 : a.x < b.x;
  return aFirst ? [a, b, { ...arrow.at }] : [b, a, { ...arrow.at }];
}

/** The open arrowhead: wing, TIP, wing — a path to stroke, never to fill. */
export function openArrowPath(arrow: Pick<DimArrow, "at" | "angle" | "size">): [Point, Point, Point] {
  const back = arrowFrame(arrow);
  const w = arrow.size * OPEN_HALF_WIDTH;
  return [back(arrow.size, -w), { ...arrow.at }, back(arrow.size, w)];
}

/** The architectural tick: one stroke through the tip at 45°, `_ARCHTICK`'s line. */
export function tickEnds(arrow: Pick<DimArrow, "at" | "angle" | "size">): [Point, Point] {
  const back = arrowFrame(arrow);
  return [back(arrow.size / 2, -arrow.size / 2), back(-arrow.size / 2, arrow.size / 2)];
}

/** The dot's radius — its centre is the tip. */
export const dotRadius = (size: number): number => size * DOT_RADIUS;

/**
 * The filled outline of an arrowhead, in world coordinates — what the paper
 * fills (`plotGeometry.ts`) and what a dimension's EXTENT includes
 * (`associativity.ts`), so an arrowhead flipped outside its extension lines is
 * inside the frame that plots it. Moved here from `plotGeometry.ts` so both ask
 * the one module that defines the shapes.
 */
export function arrowPolygon(
  at: Point,
  angle: number,
  kind: string,
  size: number,
): Point[] {
  if (kind === "none" || !(size > 0)) return [];
  const arrow = { at, angle, size };

  switch (kind) {
    case "closed-filled":
      return closedFilledTriangle(arrow);
    case "open":
      // ⚠ Wing, APEX, wing — an open path rather than the closed triangle's
      // order, because the caller strokes this one. Filled, the two orders look
      // the same; stroked, the triangle order draws a chord across the mouth.
      return openArrowPath(arrow);
    case "dot": {
      const r = dotRadius(size);
      const ring: Point[] = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ring.push({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r });
      }
      return ring;
    }
    case "tick": {
      // A stroke through the line, given a thin body so it can be filled like
      // the others rather than needing a separate stroked path: `_ARCHTICK`'s
      // line and a sliver a twelfth of the size along it.
      const [a, b] = tickEnds(arrow);
      return [a, b, arrowFrame(arrow)(-size / 2 + size / 12, size / 2)];
    }
    default:
      return [];
  }
}

/**
 * **The dimension line stops at a closed filled arrowhead's BASE**, as it does
 * in the reference application's redraw (11.5 to 38.5 between tips at 10 and 40, `DIMASZ`
 * 1.5) and in ezdxf's `connection_point`, which trims every arrow but the ticks,
 * dots-small and `none` by its size.
 *
 * ⚠ Why it matters more now than it did: at a sixth of the size the head is
 * narrower than a heavy line for the first three line-widths behind its tip,
 * so a line drawn under it to the tip shows beside it.
 *
 * Any straight part of the dimension line that ENDS at a closed filled tip and
 * runs back under the head is shortened to start at the base, if it is longer
 * than the head. A part running forward from the tip — the span between two
 * arrowheads flipped outside — is left alone. ⚠ Arcs are not trimmed: an
 * angular dimension's arc still runs to its tips. ⚠ Only the linear case is
 * witnessed; radial, jogged and leader lines follow the same rule, as ezdxf's
 * radius, diameter and multileader renderers do.
 */
export function trimDimLineUnderArrows(g: DimGeometry): void {
  for (const arrow of g.arrows) {
    if (arrow.kind !== "closed-filled" || !(arrow.size > 0)) continue;
    const touch = arrow.size * 1e-9;
    const dx = Math.cos(arrow.angle);
    const dy = Math.sin(arrow.angle);
    const kept: [Point, Point][] = [];
    for (const seg of g.dimLine) {
      const atTip = [seg[0], seg[1]].findIndex((p) => Math.hypot(p.x - arrow.at.x, p.y - arrow.at.y) <= touch);
      if (atTip < 0) {
        kept.push(seg);
        continue;
      }
      const other = seg[1 - atTip]!;
      // Distance BEHIND the tip, and off the arrow's axis.
      const behind = -((other.x - arrow.at.x) * dx + (other.y - arrow.at.y) * dy);
      const off = Math.abs((other.x - arrow.at.x) * dy - (other.y - arrow.at.y) * dx);
      if (!(behind > 0) || off > touch + behind * 1e-9) {
        kept.push(seg);
        continue;
      }
      // ⚠ A part no longer than the head is left WHOLE: it lies under the head
      // either way, and dropping it would take a short leader or a jog's last
      // stroke out of the picture's structure for nothing drawn.
      if (behind <= arrow.size) {
        kept.push(seg);
        continue;
      }
      // The base as a point ON the part, so it stays exactly on its line —
      // `sin(π)` is 1.2e-16, and the head's own frame would lift it off.
      const k = arrow.size / behind;
      const base = { x: arrow.at.x + (other.x - arrow.at.x) * k, y: arrow.at.y + (other.y - arrow.at.y) * k };
      kept.push(atTip === 0 ? [base, other] : [other, base]);
    }
    g.dimLine = kept;
  }
}
