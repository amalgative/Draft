import {
  add,
  dist,
  dot,
  normalize,
  perp,
  readableAngle,
  scale,
  sub,
  type Point,
} from "../geometry/vec";
import { estimateTextWidth } from "../scene/textStyle";
import type { DimStyle } from "../scene/dimStyle";
import type { DimensionEntityFields } from "../scene/dimension";
import { emptyGeometry, type DimArrow, type DimGeometry, type DimText } from "./types";
import { applyTextOverride } from "../scene/dimension";

/**
 * Composite geometry for linear and aligned dimensions (spec.md §8.5).
 *
 * A PURE function from (dimension, style, formatted measurement) to drawable
 * parts. Keeping it out of the renderer is what makes the fit rules — text
 * flipping for readability, arrowheads flipping outward in a narrow gap — testable
 * without a canvas, and they are exactly the rules most likely to be subtly wrong.
 */

export function linearAxis(
  o1: Point,
  o2: Point,
  placement: Point,
): "horizontal" | "vertical" {
  const minX = Math.min(o1.x, o2.x);
  const maxX = Math.max(o1.x, o2.x);
  const minY = Math.min(o1.y, o2.y);
  const maxY = Math.max(o1.y, o2.y);
  const dx = maxX - minX;
  const dy = maxY - minY;

  // Strictly horizontal or vertical spans always measure their non-zero axis
  // rather than flipping to a zero-length dimension along the span.
  if (dy <= 1e-9 && dx > 1e-9) return "horizontal";
  if (dx <= 1e-9 && dy > 1e-9) return "vertical";

  // Outside the origins' bounding box, choose whichever side the cursor
  // exited furthest from (above/below -> horizontal, left/right -> vertical).
  const outX =
    placement.x < minX ? minX - placement.x : placement.x > maxX ? placement.x - maxX : 0;
  const outY =
    placement.y < minY ? minY - placement.y : placement.y > maxY ? placement.y - maxY : 0;
  if (outX > 0 || outY > 0) {
    return outY >= outX ? "horizontal" : "vertical";
  }

  // Inside the bounding box (diagonal origins): follow the cursor's
  // displacement from the second origin (where placement starts), breaking
  // ties by the wider span.
  const moveX = Math.abs(placement.x - o2.x);
  const moveY = Math.abs(placement.y - o2.y);
  if (Math.abs(moveY - moveX) > 1e-9) {
    return moveY > moveX ? "horizontal" : "vertical";
  }
  return dx >= dy ? "horizontal" : "vertical";
}

/**
 * The direction the dimension line runs, and the two measured points projected
 * onto it.
 *
 * For `aligned` this is the direction between the origins, so the value is the
 * true distance. For `linear` it is strictly horizontal or vertical, so the value
 * is the X or Y delta — which is why the axis is stored on the entity rather than
 * re-derived: a horizontal dimension dragged far above its points still measures X.
 *
 * ⚠ Exported for the DWG writer: an ALIGNED dimension's 10-point is `p2`, the
 * second origin on the line this picture is drawn along — this very point.
 */
export function linearBaseline(d: DimensionEntityFields): {
  dir: Point;
  p1: Point;
  p2: Point;
  measurement: number;
} | null {
  const o1 = d.origin1;
  const o2 = d.origin2;

  let dir: Point | null;
  if (d.dimType === "linear") {
    dir = d.axis === "vertical" ? { x: 0, y: 1 } : { x: 1, y: 0 };
  } else {
    dir = normalize(sub(o2, o1));
  }
  // Coincident origins give an aligned dimension no direction at all. Returning
  // null lets the caller report that rather than emit a zero-length dimension.
  if (!dir) return null;

  // The dimension line passes through the placement point, parallel to `dir`.
  const project = (p: Point): Point => {
    const t = dot(sub(p, d.linePoint), dir!);
    return add(d.linePoint, scale(dir!, t));
  };
  const p1 = project(o1);
  const p2 = project(o2);
  return { dir, p1, p2, measurement: dist(p1, p2) };
}

/**
 * The measured value on its own — used on every associativity recompute, where
 * building the full composite geometry would be wasted work.
 */
export function measureLinear(d: DimensionEntityFields): number {
  if (d.dimType === "linear") {
    return d.axis === "vertical"
      ? Math.abs(d.origin2.y - d.origin1.y)
      : Math.abs(d.origin2.x - d.origin1.x);
  }
  return dist(d.origin1, d.origin2);
}

export function linearDimensionGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  formatted: string,
): DimGeometry | null {
  const base = linearBaseline(d);
  if (!base) return null;
  const { dir, p1, p2, measurement } = base;

  const content = applyTextOverride(
    d.textOverride,
    `${style.prefix}${formatted}${style.suffix}`,
  );

  // --- extension lines --------------------------------------------------
  // Each runs from just clear of the measured point (the origin offset) to just
  // past the dimension line (the overshoot), along the perpendicular that
  // actually separates them.
  const extensions: [Point, Point][] = [];
  for (const [origin, onLine] of [
    [d.origin1, p1],
    [d.origin2, p2],
  ] as const) {
    const u = normalize(sub(onLine, origin));
    // The origin already lies on the dimension line: there is nothing to extend,
    // and normalising a zero vector would be a division by zero.
    if (!u) continue;
    const start = add(origin, scale(u, style.extensionOffset));
    const end = add(onLine, scale(u, style.extensionOvershoot));
    // A gap wider than the whole extension would invert the line.
    if (dot(sub(end, start), u) <= 0) continue;
    extensions.push([start, end]);
  }

  // --- fit ---------------------------------------------------------------
  const textWidth = estimateTextWidth(content, style.textHeight);
  const arrowRoom = style.arrow === "none" ? 0 : style.arrowSize * 2;
  const centred = style.textPlacement === "centered";
  const along = Math.atan2(dir.y, dir.x);
  /**
   * How much of the DIMENSION LINE the text covers (§8.5).
   *
   * ⚠⚠ **This is the half of `linearTextHorizontal` that is not a rotation, and
   * it is the half that would have been wrong.** Aligned text runs along the
   * line, so its footprint there is simply its width. HORIZONTAL text across a
   * sloped dimension presents a box, and what the line must make room for is
   * that box's shadow on `dir` — the width where the dimension is horizontal,
   * the text HEIGHT where it is vertical, and a blend between.
   *
   * ⚠ **ONE answer with THREE readers** — the fit test just below, the
   * dimension line's split, and the end-inset in `textAlongT` — for the same
   * reason `textAlongT` itself is one answer with two: three copies of this is
   * three chances for the gap, the break and the nudge to disagree about the
   * same string.
   *
   * ⚠ At `linearTextHorizontal: false` it is `textWidth` EXACTLY, `cos`/`sin`
   * never evaluated, so nothing about an aligned dimension can move.
   */
  const textAlong = style.linearTextHorizontal
    ? Math.abs(textWidth * Math.cos(along)) + Math.abs(style.textHeight * Math.sin(along))
    : textWidth;
  // Centred text sits IN the dimension line, so it competes with the arrows for
  // the same span. Text above the line only has to clear the arrowheads.
  const needed = (centred ? textAlong + style.textGap * 2 : 0) + arrowRoom;
  const tooTight = measurement < needed;

  const arrowsOutside =
    tooTight && (style.fit === "arrows-outside" || style.fit === "both-outside");
  /**
   * ⚠ Text the drafter MOVED (`textAlong`) is where they put it, and the fit
   * rule's "push it outside" does not apply to it: a label dragged into a tight
   * span is a label the drafter wants there. The arrowheads still flip.
   */
  const placedSpan = dot(sub(p2, p1), dir);
  const placed =
    d.textAlong !== undefined && Number.isFinite(d.textAlong) && Math.abs(placedSpan) > 1e-12;
  const textOutside =
    !placed && tooTight && (style.fit === "text-outside" || style.fit === "both-outside");

  /**
   * Where along the dimension line the text sits, as a distance from
   * `d.linePoint` measured along `dir` (§8.3's horizontal placement, §8.5).
   *
   * ⚠ **ONE answer, and it has TWO callers** — the dimension-line split below
   * and the text position further down. Both used to compute the midpoint
   * separately, which was harmless while the answer was always the midpoint and
   * would have become a text sitting beside its own gap the moment it was not.
   */
  const t1 = dot(sub(p1, d.linePoint), dir);
  const span = dot(sub(p2, p1), dir);
  const textAlongT = (() => {
    if (placed) return t1 + span * d.textAlong!;
    if (style.textHorizontal === "centered") return t1 + span / 2;
    // Clear of the arrowhead at the end it is pushed to, plus half the string,
    // so the ANCHOR lands where the whole label fits rather than where its edge
    // does — the anchor is the centre (`hAlign: "center"`).
    const inset = arrowRoom + style.textGap + textAlong / 2;
    // ⚠ CLAMPED to the midpoint: on a short dimension the inset can exceed half
    // the span, and an unclamped nudge would push the text past the far
    // extension line — labelling the wrong gap, which is the opposite of what
    // this option is for. Meeting in the middle degrades to centred, which is
    // the honest answer when there is no room to favour an end.
    const forward = span >= 0 ? 1 : -1;
    const room = Math.min(inset, Math.abs(span) / 2);
    return style.textHorizontal === "at-first"
      ? t1 + forward * room
      : t1 + span - forward * room;
  })();

  // --- the dimension line ------------------------------------------------
  const dimLine: [Point, Point][] = [];
  // Is the text's station between the two extension lines? Always, unless the
  // drafter moved it past one.
  const inSpan = (span >= 0 ? textAlongT >= t1 && textAlongT <= t1 + span : textAlongT <= t1 && textAlongT >= t1 + span);
  if (centred && !textOutside && !tooTight && inSpan) {
    // Split to make room for the text (§8.5 composite geometry), at wherever the
    // text actually is rather than at the midpoint.
    const half = textAlong / 2 + style.textGap;
    const centre = add(d.linePoint, scale(dir, textAlongT));
    dimLine.push([p1, add(centre, scale(dir, -half))]);
    dimLine.push([add(centre, scale(dir, half)), p2]);
  } else {
    dimLine.push([p1, p2]);
  }

  /**
   * Text MOVED beyond an extension line: the dimension line is drawn out to it,
   * as the reference application draws it — under the whole label when the
   * text sits above the line, and up to a text gap short of it when the text
   * sits IN the line.
   */
  if (placed && !inSpan) {
    const end = Math.abs(textAlongT - t1) <= Math.abs(textAlongT - (t1 + span)) ? t1 : t1 + span;
    const away = textAlongT >= end ? 1 : -1;
    const reach = centred
      ? textAlongT - away * (textAlong / 2 + style.textGap)
      : textAlongT + away * (textAlong / 2);
    if ((reach - end) * away > 0) {
      dimLine.push([add(d.linePoint, scale(dir, end)), add(d.linePoint, scale(dir, reach))]);
    }
  }

  // Outward arrows need something to sit on beyond each end.
  if (arrowsOutside) {
    const stub = style.arrowSize * 2;
    const forward = dot(sub(p2, p1), dir) >= 0 ? 1 : -1;
    dimLine.push([p1, add(p1, scale(dir, -stub * forward))]);
    dimLine.push([p2, add(p2, scale(dir, stub * forward))]);
  }

  // --- arrowheads --------------------------------------------------------
  // Tips point OUT at each end normally — toward the extension line they touch —
  // and flip to point inward when they have been moved outside (§8.5).
  // ⚠ `along` is computed with the fit block above, which needs it too.
  const forwardSign = dot(sub(p2, p1), dir) >= 0 ? 1 : -1;
  const outward1 = along + (forwardSign > 0 ? Math.PI : 0);
  const outward2 = along + (forwardSign > 0 ? 0 : Math.PI);
  const arrows: DimArrow[] =
    style.arrow === "none"
      ? []
      : [
          {
            at: p1,
            angle: arrowsOutside ? outward1 + Math.PI : outward1,
            kind: style.arrow,
            size: style.arrowSize,
          },
          {
            at: p2,
            angle: arrowsOutside ? outward2 + Math.PI : outward2,
            kind: style.arrow,
            size: style.arrowSize,
          },
        ];

  // --- text --------------------------------------------------------------
  // Readability: the text reads from the bottom or the right of the sheet, so a
  // right-to-left dimension vector flips it 180° rather than rendering upside
  // down (§8.5).
  const lineAngle = readableAngle(along);
  /**
   * ⚠ **HORIZONTAL needs no readability fold**, exactly as §8.6's angular text
   * does not: zero is already the readable half, and putting it through
   * `readableAngle` would be a no-op that implied otherwise.
   */
  const rotation = style.linearTextHorizontal ? 0 : lineAngle;
  /**
   * ⚠⚠ **THE OFFSET IS PERPENDICULAR TO THE LINE, NEVER TO THE TEXT.** This
   * read `perp(rotation)` while the two were always the same angle. They are
   * not any more: on a VERTICAL dimension with horizontal text, `perp(0)` is
   * straight up the page — which runs ALONG the dimension line, so the "above
   * the line" gap would slide the label up the line and leave it sitting on the
   * geometry it is supposed to clear.
   */
  const up = perp({ x: Math.cos(lineAngle), y: Math.sin(lineAngle) });

  let at: Point;
  let hAlign: DimText["hAlign"] = "center";
  let vAlign: DimText["vAlign"] = centred ? "middle" : "bottom";

  if (textOutside) {
    // Beyond the second extension line, offset far enough to clear its arrow.
    const outT = dot(sub(p2, d.linePoint), dir) + forwardSign * (arrowRoom + style.textGap);
    at = add(d.linePoint, scale(dir, outT));
    // Anchored at the end nearest the dimension, so it reads outward from it.
    hAlign = forwardSign > 0 ? "left" : "right";
    // Flipping the text through readableAngle can swap which side of the line the
    // anchor is on; measuring alignment from the un-flipped direction would put
    // the string on top of the geometry it labels.
    // ⚠ `lineAngle`, not `rotation` — this asks whether the LINE's readable
    // direction was folded, which is still the question when the text itself is
    // horizontal and no longer follows it.
    if (Math.abs(lineAngle - along) > 1e-9) hAlign = hAlign === "left" ? "right" : "left";
    if (style.linearTextHorizontal) {
      /**
       * ⚠⚠ **A horizontal string is anchored in WORLD terms**, because "left"
       * and "right" are the page's once the text stops following the line. The
       * outward direction is `dir · forwardSign`; the string has to grow AWAY
       * from the dimension, so a rightward outward takes a left anchor.
       *
       * ⚠ **A vertical dimension takes CENTER**, and that is not a fallback: it
       * is the only honest answer. The label sits directly beyond the end of
       * the line with nothing to either side of it to read outward from, so
       * either edge anchor would offset it sideways for no reason.
       */
      const outwardX = dir.x * forwardSign;
      hAlign = Math.abs(outwardX) < 1e-9 ? "center" : outwardX > 0 ? "left" : "right";
    }
    if (!centred) at = add(at, scale(up, style.textGap));
  } else {
    at = add(d.linePoint, scale(dir, textAlongT));
    if (!centred) at = add(at, scale(up, style.textGap));
  }

  return {
    ...emptyGeometry(),
    measurement,
    extensions,
    dimLine,
    arrows,
    text: { at, content, height: style.textHeight, rotation, hAlign, vAlign },
    textOutside,
    arrowsOutside,
  };
}

/**
 * The direction the dimension line runs, from the entity alone.
 *
 * Null when an aligned dimension's origins are coincident and so define no
 * direction.
 */
export function dimensionDirection(d: DimensionEntityFields): Point | null {
  if (d.dimType === "linear") {
    return d.axis === "vertical" ? { x: 0, y: 1 } : { x: 1, y: 0 };
  }
  return normalize(sub(d.origin2, d.origin1));
}

/**
 * The two ends of the dimension line, derived from the entity ALONE.
 *
 * Bounds and hit-testing live in the headless entity module and have no style
 * table to consult, but they still need to know where the dimension line runs.
 * The style only governs decoration — extension overshoot, arrow size, text — so
 * the spine is available without it.
 */
export function dimensionSpine(d: DimensionEntityFields): [Point, Point] | null {
  const base = linearBaseline(d);
  return base ? [base.p1, base.p2] : null;
}
