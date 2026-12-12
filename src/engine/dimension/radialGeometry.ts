import { centerMarkStrokes } from "./centerGeometry";
import { add, angleTo, dist, normalize, readableAngle, scale, sub, type Point } from "../geometry/vec";
import { estimateTextWidth } from "../scene/textStyle";
import { applyTextOverride, type DimensionEntityFields } from "../scene/dimension";
import type { DimStyle } from "../scene/dimStyle";
import { emptyGeometry, type DimGeometry } from "./types";

/**
 * Radial and diameter dimensions (spec.md §8.7).
 *
 * `vertex` is the centre and `origin1` a point on the curve, so the radius is
 * the distance between them — stored rather than re-derived from the measured
 * entity, which is what lets a detached dimension keep reporting what it last
 * measured.
 *
 * Placement projects a ray from the centre through the cursor, and whether the
 * cursor is INSIDE or OUTSIDE the curve changes the whole construction: inside
 * it is a dimension line across the circle, outside it is a leader with a
 * horizontal dogleg.
 */

/** `R` for radial, `Ø` for diameter, prepended automatically (§8.7). */
export function autoPrefix(dimType: DimensionEntityFields["dimType"]): string {
  // §8.15's jogged radius takes `R` too — it IS a radius, drawn with a kink.
  return dimType === "diameter" ? "Ø" : dimType === "radial" || dimType === "jogged" ? "R" : "";
}

/** Radius for a radial dimension, diameter for a diameter one. */
export function measureRadial(d: DimensionEntityFields): number {
  const c = d.vertex;
  if (!c) return 0;
  const r = dist(c, d.origin1);
  return d.dimType === "diameter" ? r * 2 : r;
}

/**
 * Where a radial or diameter dimension's line meets its curve: `near` on the
 * ray from the centre through the placement point, `far` diametrically
 * opposite — or null when there is no curve (no centre, zero radius).
 *
 * ⚠ **`near` is where the arrowhead is drawn, and it is NOT `origin1`** unless
 * the placement point lies on the ray through it: `origin1` only fixes the
 * radius. Exported so the DWG writer's 15-point (the point on the curve) is
 * this very point rather than a second derivation of it.
 */
export function radialRayEnds(d: DimensionEntityFields): { center: Point; radius: number; rayAngle: number; near: Point; far: Point } | null {
  const c = d.vertex;
  if (!c) return null;
  const radius = dist(c, d.origin1);
  if (radius <= 0) return null;
  // The ray from the centre through the placement point. A placement exactly ON
  // the centre has no direction, so the last stored origin defines it instead.
  const rayAngle = dist(c, d.linePoint) > 0 ? angleTo(c, d.linePoint) : angleTo(c, d.origin1);
  const onCurve = (angle: number): Point =>
    add(c, { x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
  return { center: c, radius, rayAngle, near: onCurve(rayAngle), far: onCurve(rayAngle + Math.PI) };
}

export function radialDimensionGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  formatted: string,
): DimGeometry | null {
  const ray = radialRayEnds(d);
  if (!ray) return null;
  const { center: c, radius, rayAngle, near, far } = ray;

  const isDiameter = d.dimType === "diameter";
  const measurement = isDiameter ? radius * 2 : radius;
  const content = applyTextOverride(
    d.textOverride,
    `${autoPrefix(d.dimType)}${style.prefix}${formatted}${style.suffix}`,
  );

  const geometry = emptyGeometry();

  const outside = dist(c, d.linePoint) > radius;

  const textWidth = estimateTextWidth(content, style.textHeight);
  const arrowRoom = style.arrow === "none" ? 0 : style.arrowSize * 2;
  // A small circle cannot hold its own arrowheads, let alone the text (§8.7).
  const span = isDiameter ? radius * 2 : radius;
  const tooTight = span < arrowRoom + textWidth;

  if (!outside) {
    // --- inside the curve ------------------------------------------------
    // Radial runs from the centre to the edge; diameter from edge to edge.
    geometry.dimLine.push([isDiameter ? far : { ...c }, near]);

    const arrowsOutside = tooTight && style.fit !== "text-outside";
    geometry.arrowsOutside = arrowsOutside;

    if (style.arrow !== "none") {
      geometry.arrows.push({
        at: near,
        angle: arrowsOutside ? rayAngle + Math.PI : rayAngle,
        kind: style.arrow,
        size: style.arrowSize,
      });
      if (isDiameter) {
        geometry.arrows.push({
          at: far,
          angle: arrowsOutside ? rayAngle : rayAngle + Math.PI,
          kind: style.arrow,
          size: style.arrowSize,
        });
      }
    }

    const midT = isDiameter ? 0 : radius / 2;
    const at = add(c, { x: midT * Math.cos(rayAngle), y: midT * Math.sin(rayAngle) });
    const rotation = readableAngle(rayAngle);
    // Lifted clear of the dimension line it sits on, along the line's own normal.
    const lifted = add(at, {
      x: -Math.sin(rotation) * style.textGap,
      y: Math.cos(rotation) * style.textGap,
    });

    return {
      ...geometry,
      measurement,
      text: {
        at: lifted,
        content,
        height: style.textHeight,
        rotation,
        hAlign: "center",
        vAlign: "bottom",
      },
    };
  }

  // --- outside the curve -------------------------------------------------
  // A leader pointing AT the centre, breaking into a horizontal dogleg before the
  // text (§8.7). The arrow touches the curve and points inward, because what it
  // identifies is the circle, not the placement point.
  geometry.dimLine.push([near, { ...d.linePoint }]);

  if (style.arrow !== "none") {
    geometry.arrows.push({
      at: near,
      angle: rayAngle + Math.PI,
      kind: style.arrow,
      size: style.arrowSize,
    });
  }

  // The dogleg extends left or right depending on the QUADRANT (§8.7): away from
  // the circle, so the text never doubles back over the leader it hangs from.
  const toRight = Math.cos(rayAngle) >= 0;
  const legLength = textWidth + style.textGap * 2;
  const landing = add(d.linePoint, { x: toRight ? legLength : -legLength, y: 0 });
  geometry.dimLine.push([{ ...d.linePoint }, landing]);

  // Centre marks are generated when the dimension is placed OUTSIDE (§8.7) —
  // inside, the dimension line already passes through the centre and marks it.
  // ⚠ Through the SHARED builder since 2026-08-30, not inline. §8.13's
  // CENTERMARK is this same mark on its own, and two copies of "the same mark"
  // is how they come to differ by a style field read in only one of them.
  geometry.centerMark.push(...centerMarkStrokes(c, style.centerMarkSize));

  return {
    ...geometry,
    measurement,
    textOutside: true,
    text: {
      // Sitting just above the dogleg, anchored at the end the leader arrives at,
      // so the string reads outward from the circle.
      at: add(d.linePoint, { x: 0, y: style.textGap }),
      content,
      height: style.textHeight,
      rotation: 0, // horizontal: the dogleg exists precisely to make it so
      hAlign: toRight ? "left" : "right",
      vAlign: "bottom",
    },
  };
}

/**
 * §8.15's JOGGED RADIUS — the radius of a curve whose centre is off the sheet.
 *
 * A big arc's centre can be metres away. A plain radius dimension would draw a
 * line from there to the curve, crossing the whole drawing to reach a point
 * nobody can see; the jogged form breaks that line with a kink and starts it at
 * a CENTRE OVERRIDE the drafter places somewhere useful.
 *
 * ⚠⚠ **The override is in `origin2` and the measurement never reads it.**
 * `vertex` is the true centre and `origin1` a point on the curve, exactly as for
 * a plain radius, so `measureRadial` returns the real radius and no placement a
 * drafter can make will change the number. The position is the fiction; the
 * value is not. Moving the override moves the picture and nothing else — which
 * is testable, and tested.
 *
 * ⚠ **The jog is fixed at 45 degrees** and its size comes from the arrowhead,
 * which is the style quantity that already scales with the drawing and with
 * §8.8's annotative scaling. The format exposes this as `DIMJOGANG` and Draft does
 * not, which is a real omission rather than a property of the editor — a drafter
 * could reasonably want it, and this file is not the place that argument gets
 * settled. It is recorded in §8.15 rather than defended here.
 */
export function joggedDimensionGeometry(
  d: DimensionEntityFields,
  style: DimStyle,
  formatted: string,
): DimGeometry | null {
  const c = d.vertex;
  if (!c) return null;
  const radius = dist(c, d.origin1);
  if (radius <= 0) return null;

  const content = applyTextOverride(
    d.textOverride,
    `${autoPrefix(d.dimType)}${style.prefix}${formatted}${style.suffix}`,
  );
  const geometry = emptyGeometry();

  const tip = { ...d.origin1 };
  const origin = { ...d.origin2 };
  const along = normalize(sub(tip, origin));
  // The override sitting exactly on the point it points at gives the leader no
  // direction. Refusing beats drawing a zero-length leader with a jog on it.
  if (!along) return null;
  const across = { x: -along.y, y: along.x };

  // Half the jog's width along the leader. The two strokes are the hypotenuses
  // of equal right triangles, so they leave at 45 degrees whatever the size.
  const half = style.arrowSize > 0 ? style.arrowSize : style.textHeight / 2;
  const leaderLength = dist(origin, tip);
  const peak = add(origin, scale(along, leaderLength / 2));

  if (leaderLength > half * 2) {
    const before = add(peak, scale(along, -half));
    const apex = add(peak, scale(across, half));
    const after = add(peak, scale(along, half));
    geometry.dimLine.push([origin, before], [before, apex], [apex, after], [after, tip]);
  } else {
    // Too short to hold a kink. The leader is still drawn, because a jogged
    // dimension with no leader is not a smaller version of one — it is nothing.
    geometry.dimLine.push([origin, tip]);
  }

  if (style.arrow !== "none") {
    geometry.arrows.push({
      at: tip,
      // Pointing INTO the curve, along the leader — what it identifies is the
      // curve, not the override the drafter chose.
      angle: angleTo(origin, tip),
      kind: style.arrow,
      size: style.arrowSize,
    });
  }

  const rotation = readableAngle(angleTo(origin, tip));
  const lifted = add(d.linePoint, {
    x: -Math.sin(rotation) * style.textGap,
    y: Math.cos(rotation) * style.textGap,
  });

  return {
    ...geometry,
    measurement: radius,
    text: {
      at: lifted,
      content,
      height: style.textHeight,
      rotation,
      hAlign: "center",
      vAlign: "bottom",
    },
  };
}
