import {
  add,
  angleTo,
  dist,
  normalizeAngle,
  readableAngle,
  TAU,
  type Point,
} from "../geometry/vec";
import { lineLine } from "../geometry/intersect";
import { estimateTextWidth } from "../scene/textStyle";
import { applyTextOverride, type DimensionEntityFields } from "../scene/dimension";
import type { DimStyle } from "../scene/dimStyle";
import { emptyGeometry, type DimArrow, type DimGeometry } from "./types";

/**
 * Angular dimensions (spec.md §8.6).
 *
 * The dimension line is an ARC centred on the vertex, its radius set by how far
 * the placement point is from that vertex — so dragging outward grows the arc
 * rather than sliding a straight line, which is the whole shape of the gesture.
 */

/** A point on the ray, at unit distance, for the leg through `p`. */
function legAngle(vertex: Point, p: Point): number {
  return angleTo(vertex, p);
}

/**
 * Which of the two sweeps between the legs is being measured.
 *
 * THE four-quadrant problem (§8.6): two crossing lines define four angles, and
 * nothing about the two legs alone says which one the drafter means. The
 * placement point does — the measured sweep is the one the cursor is inside.
 * Picking the smaller sweep instead, which looks reasonable, makes the reflex
 * angle unreachable and the dimension jump between quadrants as the cursor
 * crosses a leg.
 */
export function sweepContaining(
  startAngle: number,
  endAngle: number,
  through: number,
): { start: number; sweep: number } {
  const ccw = normalizeAngle(endAngle - startAngle);
  const offset = normalizeAngle(through - startAngle);
  // Inside the CCW sweep from start to end?
  if (offset <= ccw) return { start: startAngle, sweep: ccw };
  // Otherwise it is the complementary sweep, measured the other way round.
  return { start: endAngle, sweep: TAU - ccw };
}

/** The measured angle in RADIANS — not a length, so it formats as an angle. */
/**
 * §8.14's ARC LENGTH — the distance ALONG the arc between the two origins.
 *
 * ⚠⚠ **It shares `sweepContaining` with `measureAngular` deliberately.** The two
 * dimensions draw the same arc through the same placement point, so if they
 * disagreed about WHICH sweep that is — the minor arc or the major one — the
 * same pair of picks would give a length belonging to a different arc from the
 * one on screen. One function, one answer, and the placement point is what
 * chooses.
 *
 * ⚠ The radius comes from `origin1` rather than from `linePoint`: the origins
 * are ON the arc being measured, and `linePoint` is only where the drafter
 * dragged the dimension line to. Measuring at the placement radius would make
 * the answer change as the label is moved.
 */
export function measureArcLength(d: DimensionEntityFields): number {
  const v = d.vertex;
  if (!v) return 0;
  const radius = dist(v, d.origin1);
  if (radius <= 0) return 0;
  const a1 = legAngle(v, d.origin1);
  const a2 = legAngle(v, d.origin2);
  const through = legAngle(v, d.linePoint);
  return radius * sweepContaining(a1, a2, through).sweep;
}

export function measureAngular(d: DimensionEntityFields): number {
  const v = d.vertex;
  if (!v) return 0;
  const a1 = legAngle(v, d.origin1);
  const a2 = legAngle(v, d.origin2);
  const through = legAngle(v, d.linePoint);
  return sweepContaining(a1, a2, through).sweep;
}

/**
 * An angular dimension's two leg points in COUNTER-CLOCKWISE order — `first`
 * where the measured sweep starts, `second` where it ends — or null with no
 * vertex. The 13 and 14 points of a DXF or DWG 3-point angular record.
 *
 * ⚠⚠ **Not always Draft's own order.** Draft measures the sweep its arc point
 * is in, whichever way round the legs were picked (`sweepContaining`). ezdxf
 * 1.4.4 measures 13 → 14 counter-clockwise ALWAYS
 * (`measure_angle_between_three_points`), and says that "does not always
 * match the result in CAD applications". Written in pick order, a clockwise
 * pick read there as its REFLEX — 90° as 270°. In this order a reader that
 * goes by the arc point and one that goes by the order both find Draft's
 * sweep. One function, so the DXF and DWG writers cannot disagree about it.
 */
export function angularLegsCcw(d: DimensionEntityFields): { first: Point; second: Point } | null {
  const v = d.vertex;
  if (!v) return null;
  const a1 = legAngle(v, d.origin1);
  const { start } = sweepContaining(a1, legAngle(v, d.origin2), legAngle(v, d.linePoint));
  return start === a1 ? { first: d.origin1, second: d.origin2 } : { first: d.origin2, second: d.origin1 };
}

/**
 * The vertex of two lines, including the VIRTUAL intersection of lines that do
 * not physically touch (§8.6). Null for parallel lines, which have no vertex at
 * any extension — the caller reports that rather than inventing one.
 */
export function virtualVertex(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): Point | null {
  const hit = lineLine(a1, a2, b1, b2, false, false);
  return hit ? hit.point : null;
}

export function angularDimensionGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  formatted: string,
): DimGeometry | null {
  const v = d.vertex;
  if (!v) return null;

  const radius = dist(v, d.linePoint);
  // A placement point on the vertex gives the arc no radius; there is nothing to
  // draw and nothing the drafter could have meant.
  if (radius <= 0) return null;

  const a1 = legAngle(v, d.origin1);
  const a2 = legAngle(v, d.origin2);
  if (dist(v, d.origin1) === 0 || dist(v, d.origin2) === 0) return null;

  const { start, sweep } = sweepContaining(a1, a2, legAngle(v, d.linePoint));
  const end = start + sweep;

  const onArc = (angle: number, r = radius): Point =>
    add(v, { x: r * Math.cos(angle), y: r * Math.sin(angle) });

  const geometry = emptyGeometry();

  // --- extension lines ---------------------------------------------------
  // Each runs along its leg, from just past the picked leg point out to just past
  // the arc. When the arc is INSIDE the legs there is nothing to extend — the
  // legs already reach it.
  for (const [angle, legPoint] of [
    [start, start === a1 ? d.origin1 : d.origin2],
    [end, start === a1 ? d.origin2 : d.origin1],
  ] as const) {
    const legLength = dist(v, legPoint);
    const from = Math.max(legLength, 0) + style.extensionOffset;
    const to = radius + style.extensionOvershoot;
    if (to <= from) continue;
    geometry.extensions.push([onArc(angle, from), onArc(angle, to)]);
  }

  // --- fit ---------------------------------------------------------------
  const content = applyTextOverride(
    d.textOverride,
    `${style.prefix}${formatted}${style.suffix}`,
  );
  const arcLength = radius * sweep;
  const textWidth = estimateTextWidth(content, style.textHeight);
  const centred = style.textPlacement === "centered";
  const arrowRoom = style.arrow === "none" ? 0 : style.arrowSize * 2;
  const needed = (centred ? textWidth + style.textGap * 2 : 0) + arrowRoom;
  const tooTight = arcLength < needed;

  const arrowsOutside =
    tooTight && (style.fit === "arrows-outside" || style.fit === "both-outside");
  // ⚠ Text the drafter MOVED (`textAlong`, a fraction of the sweep) is where
  // they put it, as for a linear dimension: the fit rule does not push it.
  const placed = d.textAlong !== undefined && Number.isFinite(d.textAlong) && sweep > 0;
  const textOutside =
    !placed && tooTight && (style.fit === "text-outside" || style.fit === "both-outside");
  geometry.arrowsOutside = arrowsOutside;
  geometry.textOutside = textOutside;
  const placedAngle = placed ? start + sweep * d.textAlong! : start + sweep / 2;
  const placedInSweep = !placed || (d.textAlong! >= 0 && d.textAlong! <= 1);

  // --- the arc -----------------------------------------------------------
  if (centred && !textOutside && !tooTight && placedInSweep) {
    // Split for the text, in ANGLE rather than length — the gap has to subtend
    // the same arc length whatever the radius.
    const halfGap = (textWidth / 2 + style.textGap) / radius;
    const mid = placedAngle;
    geometry.dimArcs.push({
      center: v,
      radius,
      startAngle: start,
      endAngle: mid - halfGap,
    });
    geometry.dimArcs.push({ center: v, radius, startAngle: mid + halfGap, endAngle: end });
  } else {
    geometry.dimArcs.push({ center: v, radius, startAngle: start, endAngle: end });
  }
  // Text moved past a leg: the arc is drawn on round to it — under the whole
  // label above the arc, to a text gap short of it in the arc.
  if (!placedInSweep) {
    const beyondEnd = d.textAlong! > 1;
    const half = (textWidth / 2 + (centred ? style.textGap : 0)) / radius;
    if (beyondEnd) {
      const reach = centred ? placedAngle - half : placedAngle + half;
      if (reach > end) geometry.dimArcs.push({ center: v, radius, startAngle: end, endAngle: reach });
    } else {
      const reach = centred ? placedAngle + half : placedAngle - half;
      if (reach < start) geometry.dimArcs.push({ center: v, radius, startAngle: reach, endAngle: start });
    }
  }

  if (arrowsOutside) {
    // Extend the arc past each end so the outward-pointing heads have something
    // to sit on (§8.6: "flip them outside and extend the arc").
    const stubAngle = (style.arrowSize * 2) / radius;
    geometry.dimArcs.push({
      center: v,
      radius,
      startAngle: start - stubAngle,
      endAngle: start,
    });
    geometry.dimArcs.push({ center: v, radius, startAngle: end, endAngle: end + stubAngle });
  }

  // --- arrowheads --------------------------------------------------------
  // Rotated TANGENT to the arc at its ends (§8.6). For a CCW arc the tangent at
  // angle θ is θ + 90°; the head at the start points backward along it, the head
  // at the end forward.
  if (style.arrow !== "none") {
    const heads: DimArrow[] = [
      {
        at: onArc(start),
        angle: start - Math.PI / 2 + (arrowsOutside ? Math.PI : 0),
        kind: style.arrow,
        size: style.arrowSize,
      },
      {
        at: onArc(end),
        angle: end + Math.PI / 2 + (arrowsOutside ? Math.PI : 0),
        kind: style.arrow,
        size: style.arrowSize,
      },
    ];
    geometry.arrows.push(...heads);
  }

  // --- text --------------------------------------------------------------
  const midAngle = textOutside ? end + (arrowRoom + style.textGap) / radius : placedAngle;
  const textRadius = centred ? radius : radius + style.textGap + style.textHeight / 2;
  const at = onArc(midAngle, textRadius);
  // Aligned to the arc tangent, then folded into the readable half so it never
  // renders upside down past 90°/270° (§8.6) — or HORIZONTAL, per the style.
  //
  // Horizontal needs no folding: zero is already the readable half, and putting
  // it through `readableAngle` would be a no-op that implied otherwise.
  const rotation = style.angularTextHorizontal ? 0 : readableAngle(midAngle + Math.PI / 2);

  return {
    ...geometry,
    measurement: sweep,
    text: {
      at,
      content,
      height: style.textHeight,
      rotation,
      hAlign: textOutside ? "left" : "center",
      vAlign: centred ? "middle" : "bottom",
    },
  };
}
