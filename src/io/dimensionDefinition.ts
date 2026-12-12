import { add, cross, dist, dot, scale, sub, type Point } from "../engine/geometry/vec";
import { makeDimensionFields, type DimensionEntityFields } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { linearBaseline } from "../engine/dimension/linearGeometry";

/**
 * What a DXF or DWG dimension's DEFINITION means in Draft's terms — the two
 * questions both readers ask and used to answer separately: which of Draft's
 * kinds a ROTATED dimension is, and where a TWO-LINE angular dimension's vertex
 * and legs are.
 *
 * ⛔⛔ **One module so the two doors cannot disagree.** `dxfImport.ts` and
 * `dwgImport.ts` each carried `|sin θ| > 0.5 ? "vertical" : "horizontal"` and
 * both had the same defect: a rotated dimension at any angle that is not an
 * axis was SNAPPED to the nearer one and measured along it — 50 read as 40.
 */

/**
 * ⚠ The tolerance on an ANGLE, in radians, and nothing else: every quantity it
 * is compared with below is the sine or cosine of an angle between two unit
 * vectors, so it has no length unit and does not change with the drawing's
 * size. 1e-6 rad is 0.2 arc seconds — a 10 m dimension's line turned by it
 * moves 0.01 mm at its far end. ⚠ An angle written to fewer decimals than a
 * double holds (`53.13` for 53.130102…, 1.8e-6 rad off) is OUTSIDE it, and is
 * read and counted as approximated — with a number within 1e-10 of the
 * points' distance, so the cost is a notice, never a wrong number.
 */
const ANGLE_TOLERANCE = 1e-6;

/**
 * Draft's reading of a ROTATED dimension (DXF type 0, DWG's LINEAR): the two
 * extension line origins, and the angle the dimension measures along.
 *
 * - **On an axis** (0°, 90°, 180°, 270°): Draft's `linear`, with that axis.
 *   Exact.
 * - **Along its own points** — how ezdxf writes every ALIGNED dimension, and
 *   what a rotated dimension dragged along its points is: Draft's `aligned`.
 *   Exact: same number, same line, same extension lines.
 * - **Any other angle**: Draft's dimensions measure along an axis or along
 *   their points and nothing else, so it cannot be held. It comes in as the
 *   NEAREST form, an `aligned` dimension whose second origin is moved ALONG ITS
 *   OWN EXTENSION LINE to where the first's projection meets it — so the number,
 *   the dimension line and both extension lines' directions are exactly the
 *   file's, and only where the second extension line starts differs.
 *   `approximated` says so, and the readers count it.
 *
 * ⚠ Null for a rotated dimension that measures NOTHING at an angle that is not
 * an axis — its points perpendicular to its own line, or coincident. Either
 * form would be a zero-length aligned dimension, which has no direction to draw
 * along; the old answer, snapping to an axis, gave it a measurement it does not
 * have.
 */
export type RotatedDimensionReading =
  | {
      dimType: "linear";
      axis: "horizontal" | "vertical";
      origin1: Point;
      origin2: Point;
      measurement: number;
      approximated: false;
    }
  | {
      dimType: "aligned";
      origin1: Point;
      origin2: Point;
      measurement: number;
      approximated: boolean;
    };

export function readRotatedDimension(
  origin1: Point,
  origin2: Point,
  angle: number,
): RotatedDimensionReading | null {
  const u = { x: Math.cos(angle), y: Math.sin(angle) };
  if (Math.abs(u.y) <= ANGLE_TOLERANCE)
    return {
      dimType: "linear",
      axis: "horizontal",
      origin1,
      origin2,
      measurement: Math.abs(origin2.x - origin1.x),
      approximated: false,
    };
  if (Math.abs(u.x) <= ANGLE_TOLERANCE)
    return {
      dimType: "linear",
      axis: "vertical",
      origin1,
      origin2,
      measurement: Math.abs(origin2.y - origin1.y),
      approximated: false,
    };

  const d = sub(origin2, origin1);
  const length = Math.hypot(d.x, d.y);
  if (length === 0) return null;
  // ⚠ Both are unit-free: the sine and cosine of the angle between the points'
  // direction and the dimension line's.
  const sine = cross(d, u) / length;
  const along = dot(d, u);
  if (Math.abs(along) / length <= ANGLE_TOLERANCE) return null;
  if (Math.abs(sine) <= ANGLE_TOLERANCE)
    return { dimType: "aligned", origin1, origin2, measurement: length, approximated: false };
  return {
    dimType: "aligned",
    origin1,
    origin2: add(origin1, scale(u, along)),
    measurement: Math.abs(along),
    approximated: true,
  };
}

/**
 * A TWO-LINE angular dimension (DXF type 2, DWG's ANG2LN) as Draft's angular
 * one — its vertex and a point on each leg — or null when it has no angle.
 *
 * ⛔ **Exact, not an approximation.** Draft's angular dimension is a vertex, a
 * point on each leg and a point on the arc, and measures the sweep its arc
 * point is in (`sweepContaining`). Two lines cross in four angles, and the arc
 * point is in exactly one of them: its two bounding RAYS are found by writing
 * the arc point as `s·line1 + t·line2` about the vertex, and taking each line's
 * direction with the sign of its coefficient. That is the quadrant a drafter's
 * arc chose, and it is always under 180°.
 *
 * ⚠⚠ **ezdxf 1.4.4 does NOT do this.** Its `measure_angle_between_two_lines`
 * measures from the first line's DIRECTION to the second's, counter-clockwise,
 * and ignores the arc point — so an arc in the next quadrant reads 45° where it
 * is 135°, and its renderer draws the arc in the first quadrant whichever one
 * the file's arc point is in. Its own docstring says it "does not always match
 * the result in CAD applications". The tests compare with ezdxf where the two
 * rules agree and with the geometry where they do not.
 *
 * ⚠ Each leg's point is the end of its line FURTHER along its ray — Draft's own
 * rule when a drafter picks two lines (`dimCommands.ts`), so an imported
 * dimension is the one picking the same two lines would have made. A line lying
 * wholly on the far side of the vertex has no end on the ray; its near end's
 * distance is used, on the ray, which is on the line and leaves the number and
 * the arc exact.
 *
 * Null when either line has no length, when they are parallel (no vertex at any
 * extension — Draft's own command refuses the same pick), or when the arc point
 * is ON the vertex, which says nothing about which quadrant is meant.
 */
export function readTwoLineAngular(
  line1: readonly [Point, Point],
  line2: readonly [Point, Point],
  arcPoint: Point,
): { vertex: Point; origin1: Point; origin2: Point } | null {
  const [a1, a2] = line1;
  const [b1, b2] = line2;
  const da = sub(a2, a1);
  const db = sub(b2, b1);
  const la = Math.hypot(da.x, da.y);
  const lb = Math.hypot(db.x, db.y);
  if (la === 0 || lb === 0) return null;
  const ua = scale(da, 1 / la);
  const ub = scale(db, 1 / lb);
  // ⚠ The sine of the angle between the lines: unit-free, on `ANGLE_TOLERANCE`.
  const sine = cross(ua, ub);
  if (Math.abs(sine) <= ANGLE_TOLERANCE) return null;
  const vertex = add(a1, scale(ua, cross(sub(b1, a1), ub) / sine));

  const w = sub(arcPoint, vertex);
  if (w.x === 0 && w.y === 0) return null;
  // arcPoint − vertex = s·ua + t·ub.
  const s = cross(w, ub) / sine;
  const t = cross(ua, w) / sine;
  const legOn = (p1: Point, p2: Point, ray: Point): Point => {
    const t1 = dot(sub(p1, vertex), ray);
    const t2 = dot(sub(p2, vertex), ray);
    const far = t1 >= t2 ? p1 : p2;
    if (Math.max(t1, t2) > 0) return far;
    // ⚠ A line ending AT the vertex has a near end there; its far end's
    // distance is used instead, since a leg point on the vertex has no ray.
    const near = Math.min(dist(vertex, p1), dist(vertex, p2));
    return add(vertex, scale(ray, near > 0 ? near : Math.max(dist(vertex, p1), dist(vertex, p2))));
  };
  // ⚠ An arc point exactly ON one line has a zero coefficient there; the
  // positive ray is taken, which is one of the two sweeps it bounds.
  const rayA = s < 0 ? scale(ua, -1) : ua;
  const rayB = t < 0 ? scale(ub, -1) : ub;
  return { vertex, origin1: legOn(a1, a2, rayA), origin2: legOn(b1, b2, rayB) };
}

/**
 * A dimension's group 1 / DWG `User text` as Draft's `textOverride`.
 *
 * ⚠ Both formats spell "just the measurement" as an EMPTY text or the literal
 * `<>`; Draft spells it as an ABSENT `textOverride`, because an empty string
 * there is a deliberate blank dimension. A `<>` copied straight through would
 * turn every ordinary dimension into a suppressed one.
 */
export function dimensionTextOverride(raw: string): string | undefined {
  return raw && raw !== "<>" ? raw : undefined;
}

/**
 * A LINEAR or ALIGNED dimension's text position — DXF group 11 / DWG's text
 * midpoint, read when the record says the drafter placed it (DXF 70 bit 128;
 * DWG `Flags 1` bit 0 CLEAR, its opposite) — as Draft's `textAlong`: the
 * fraction of the dimension line the text's middle stands over.
 *
 * ⚠ **Undefined for text at the middle**, which is where Draft's own default
 * placement puts it — Draft's writers set bit 128 on every dimension (they
 * place the text themselves), so reading the middle back as "moved" would
 * freeze the label of every dimension on its first round trip, and a later
 * change of style would no longer move it.
 *
 * ⚠ The text is kept ON the line — Draft's model (`textAlong`) — so a record
 * whose text stands OFF its line (the reference application's DIMTMOVE 2)
 * comes in with the label over the same station, on the line.
 */
export function movedTextAlong(fields: DimensionEntityFields, text: Point): number | undefined {
  if (fields.dimType !== "linear" && fields.dimType !== "aligned") return undefined;
  const base = linearBaseline(fields);
  if (!base) return undefined;
  const span = dot(sub(base.p2, base.p1), base.dir);
  if (Math.abs(span) < 1e-12) return undefined;
  const t = dot(sub(text, base.p1), base.dir) / span;
  return Number.isFinite(t) && Math.abs(t - 0.5) > 1e-6 ? t : undefined;
}

/**
 * The definition points of the five dimension kinds that are neither rotated
 * nor aligned, NAMED — each by what it is, with the DXF group it comes from.
 *
 * ⚠⚠ **The two formats letter these points identically**: DXF's 10, 13, 14,
 * 15 and 16 are §20.4.23–§20.4.29's `10-pt`, `13-pt`, `14-pt`, `15-pt` and
 * `16-pt`. Only their ORDER on the wire differs, record by record, and each
 * reader owns that; what the letters MEAN is decided once, here.
 */
export type DimensionDefinition =
  /** 3-point angular (DXF type 5, DWG ANG3PT): 10 on the arc, 13 and 14 the legs, 15 the vertex. */
  | { kind: "angular3pt"; arc: Point; leg1: Point; leg2: Point; vertex: Point }
  /** 2-line angular (DXF type 2, DWG ANG2LN): 13→14 the first line, 15→10 the second, 16 on the arc. */
  | { kind: "angular2ln"; line1: [Point, Point]; line2: [Point, Point]; arc: Point }
  /** Radius (type 4): 10 the centre, 15 where the arrowhead touches the curve, 11 the text's middle. */
  | { kind: "radius"; centre: Point; near: Point; text: Point | null }
  /** Diameter (type 3): 10 the far end, 15 the near end — the centre is in NEITHER — and 42 as stated. */
  | { kind: "diameter"; far: Point; near: Point; text: Point | null; stated: number }
  /** Ordinate (type 6): 10 the datum, 13 the feature, 14 the leader's end; `xType` is DXF's 64 and DWG's `Flags 2` bit 0. */
  | { kind: "ordinate"; datum: Point; feature: Point; leaderEnd: Point; xType: boolean };

/**
 * **One of {@link DimensionDefinition}'s five kinds as Draft's dimension** —
 * `dxfImport`'s mapping since 2026-10-02 (the two-line angular since 0.6.7),
 * and `dwgImport`'s since 0.6.7, so one drawing saved both ways comes in as one
 * drawing. Before that the DWG reader counted all five unmapped.
 *
 * Returns the fields with Draft's own measurement; `null` when the record has
 * no geometry to measure, and `undefined` for a form Draft deliberately refuses.
 * Each caller COUNTS both — what a broken record is called is the format's.
 *
 * ⚠⚠ **The measurement is RECOMPUTED from the points, not carried from 42** —
 * unlike LINEAR and ALIGNED in the DWG reader, whose number is the file's. Each
 * kind's points fix its number exactly, and an angle is the sweep its arc point
 * is in (below), which a 42 measured the other way round would contradict.
 *
 * ⚠ The legacy forms refused or repaired below are Draft's OWN DXF exports up to
 * 0.6.5. Draft's DWG writer never wrote them — it wrote LINEAR only until
 * 2026-10-02 — and each test is one a well-formed record of its kind cannot
 * meet, so a DWG reaching one holds that same broken shape.
 */
export function dimensionFromDefinition(
  def: DimensionDefinition,
  textOverride: string | undefined,
): DimensionEntityFields | null | undefined {
  const withText = textOverride !== undefined ? { textOverride } : {};
  const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
  const measured = (fields: DimensionEntityFields): DimensionEntityFields => ({
    ...fields,
    measurement: measureDimension(fields),
  });

  /**
   * Where a radius or diameter was PLACED — Draft's `linePoint`, which no
   * group holds. It lies on the ray from the centre through the arrowhead's
   * point, at the text midpoint's distance along that ray: so the arrowhead
   * stays exactly where the file put it, and the dimension stays inside or
   * outside its curve as its text is.
   *
   * ⚠ Approximate for a text placed OUTSIDE: Draft sets its text a text gap
   * above the leader's end, so the end comes back up to that gap further
   * along the ray. Inside, Draft's picture does not depend on the distance
   * at all. ⚠ A RADIUS is never placed behind its centre: there
   * `radialRayEnds` would turn the ray round and move the arrowhead, so the
   * centre itself is used, and it falls back to the arrowhead's point for
   * its direction. A DIAMETER may be — its line runs right through the
   * centre, and a text across it is a dimension placed on the other side.
   */
  const placed = (centre: Point, near: Point, text: Point | null, throughCentre: boolean): Point => {
    const len = Math.hypot(near.x - centre.x, near.y - centre.y);
    const at = text ?? near;
    const along = ((at.x - centre.x) * (near.x - centre.x) + (at.y - centre.y) * (near.y - centre.y)) / len;
    const t = throughCentre ? along : Math.max(0, along);
    return { x: centre.x + ((near.x - centre.x) / len) * t, y: centre.y + ((near.y - centre.y) / len) * t };
  };

  switch (def.kind) {
    case "angular3pt": {
      const { arc, leg1, leg2, vertex } = def;
      // ⚠ An arc point AT the vertex says nothing about which sweep is meant.
      if (same(arc, vertex) || same(leg1, vertex) || same(leg2, vertex)) return null;
      /**
       * ⚠ The SWEEP is the one the arc point is in — Draft's rule, and what
       * a drafter dragging the arc chose. ezdxf instead always measures 13 →
       * 14 counter-clockwise; Draft's own writers order the legs so the two
       * agree, and a file whose arc point is OUTSIDE that sweep is one where
       * they cannot both be right. Unwitnessed by the reference application.
       */
      return measured(makeDimensionFields("angular", leg1, leg2, arc, { vertex, ...withText }));
    }
    case "angular2ln": {
      /**
       * ⚠⚠ **Draft's own DXF exports up to 0.6.5** wrote a 3-point angular as
       * type 2 with its vertex in 10 AND 15, so read as two lines its second
       * has no length. `undefined`, not null: refused AND COUNTED, as every
       * type 2 was — the arc point that chose the sweep is not in it.
       */
      if (same(def.line2[0], def.line2[1])) return undefined;
      const read = readTwoLineAngular(def.line1, def.line2, def.arc);
      if (!read) return null;
      return measured(
        makeDimensionFields("angular", read.origin1, read.origin2, def.arc, { vertex: read.vertex, ...withText }),
      );
    }
    case "radius": {
      if (same(def.centre, def.near)) return null;
      return measured(
        makeDimensionFields("radial", def.near, def.near, placed(def.centre, def.near, def.text, false), {
          vertex: def.centre,
          ...withText,
        }),
      );
    }
    case "diameter": {
      const { far, near, stated } = def;
      if (same(far, near)) return null;
      const span = Math.hypot(near.x - far.x, near.y - far.y);
      /**
       * ⚠⚠ **Draft's own DXF exports up to 0.6.5 put the CENTRE in 10**, and
       * their 42 says so: the measurement is TWICE the 10–15 distance, where a
       * diameter whose 10 is the far end measures exactly that distance.
       * Read as written, they would come back at half their size.
       */
      const legacy =
        Number.isFinite(stated) &&
        Math.abs(stated - 2 * span) <= 1e-9 * Math.max(1, stated) &&
        Math.abs(stated - span) > 1e-9 * Math.max(1, stated);
      const centre = legacy ? far : { x: (far.x + near.x) / 2, y: (far.y + near.y) / 2 };
      return measured(
        makeDimensionFields("diameter", near, near, placed(centre, near, def.text, true), { vertex: centre, ...withText }),
      );
    }
    case "ordinate": {
      const { datum, feature, leaderEnd, xType } = def;
      /**
       * ⚠⚠ **Draft's own DXF exports up to 0.6.5 put the DATUM in 13 as well
       * as 10** and the feature in 14, with no leader end and no X flag.
       * Refused and counted, as every ordinate was before: the axis and the
       * leader are gone, and reading 14 as the leader would measure nothing.
       */
      if (same(feature, datum) && !same(leaderEnd, datum) && !xType) return undefined;
      const axis = xType ? "horizontal" : "vertical";
      return measured(makeDimensionFields("ordinate", feature, datum, leaderEnd, { axis, ...withText }));
    }
  }
}
