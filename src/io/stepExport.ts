import {
  splinePolyline,
  type ArcEntity,
  type CircleEntity,
  type EllipseEntity,
  type LineEntity,
  type PointEntity,
  type PolylineEntity,
  type PolyVertex,
  type RegionEntity,
  type SolidEntity,
  type SplineEntity,
  type SurfaceEntity,
} from "../engine/scene/entity";
import { emitSolidBrep, emitSurfaceBrep } from "./stepBrepExport";
import { parseColor } from "../engine/export/dxfColor";
import { resolveEntityMaterial } from "../engine/render3d/pbrMaterials";
import { arcSweep, bulgeToArc, pointAtAngle } from "../engine/geometry/arc";
import { ellipsePointAt, ellipseSweep, isFullEllipse } from "../engine/geometry/ellipse";
import { normalizeAngle, TAU } from "../engine/geometry/vec";
import { DEFAULT_LAYER_ID, defaultLayers, makeLayer, type Layer } from "../engine/scene/layer";
import type { BaseUnit } from "../engine/units/units";
import type { Point } from "../engine/geometry/vec";
import type { Drawing } from "../engine/scene/drawing";

/**
 * STEP EXPORT — ISO 10303-21 part 21 text, AP214 (spec.md §13.2).
 *
 * ## ⚠⚠ WHAT THIS WRITER IS: A WIREFRAME, AND IT SAYS SO ON EVERY RUN
 *
 * Draft has READ STEP since the converter shipped and could not write it, so a
 * drafter's model could not go back to the CAD system it came from. This is the
 * other half, and it is deliberately **narrow and exact** rather than broad:
 * every curve it claims to write is written as the entity STEP calls by the same
 * name, at full precision, and **everything else is named in the report**.
 *
 * ⚠⚠ **The conformance class is `geometrically_bounded_wireframe_shape`** — one
 * `GEOMETRIC_CURVE_SET` of curves and points inside a
 * `GEOMETRICALLY_BOUNDED_WIREFRAME_SHAPE_REPRESENTATION`. That is a class of AP214
 * in its own right, not a truncated solid model: a consumer reading it gets
 * exactly what the schema says is there rather than a B-rep with pieces missing.
 *
 * ## ⛔⛔ NO SOLIDS, AND THAT IS THE MAIN DECISION IN THIS FILE
 *
 * `MANIFOLD_SOLID_BREP` is where STEP earns its reputation and it is also where
 * a writer gets things subtly wrong: every `ADVANCED_FACE` needs a surface, an
 * `EDGE_LOOP` of `ORIENTED_EDGE`s over shared `EDGE_CURVE`s, consistent face
 * senses, and — for anything a consumer will trust — `PCURVE`s in each adjacent
 * surface's parameter space. `box-refkernel.step` in `fixtures/step/` is **350
 * entities for a rectangular box**, and 312 of them are the topology.
 *
 * ⚠ A solid written with the loops closed but the senses inconsistent OPENS. It
 * draws, it measures, and its volume is wrong — the failure mode is a plausible
 * answer rather than a refusal, and nobody downstream can catch it, because the
 * drafter sent the file precisely because they cannot check it here.
 *
 * ⚠⚠ So `solid` and `surface` are **counted in `unsupported` by Draft's own type
 * name** and the drafter is pointed at STL, OBJ and 3DM, which already write a
 * solid as the mesh it is. §13.2's rule is that a loss is reported where it is
 * observable; refusing a whole entity type by name is the loudest form of that.
 *
 * ## WHAT GOES OUT EXACTLY
 *
 * - **line** → `TRIMMED_CURVE` over a `LINE`. The direction vector has magnitude
 *   1, so the parameter is arc length, and both endpoints are written as
 *   `CARTESIAN_POINT` as well — the trim carries both forms, which is what the
 *   reference-kernel files in `fixtures/step/` do for their edges.
 * - **point** → `CARTESIAN_POINT`, directly in the curve set.
 * - **circle** → `CIRCLE`, untrimmed.
 * - **arc** → `TRIMMED_CURVE` over a `CIRCLE`, by PARAMETER. STEP parameterises a
 *   circle by angle in the placement frame and the context declares `RADIAN`, so
 *   §5.3's stored angles are the parameters with no conversion at all.
 * - **ellipse** → `ELLIPSE`. ⚠ The semi-axes come from §5.6's `major` vector and
 *   `ratio`, and the placement's reference direction is `major` normalised, so a
 *   tilted ellipse needs no rotation step to pick up in the wrong order.
 * - **elliptical arc** → `TRIMMED_CURVE` over an `ELLIPSE`. §5.6's
 *   `startParam`/`endParam` are STEP's parameterisation exactly — both are
 *   `centre + a·cos(t)·x + b·sin(t)·y` — so this is exact where the `.3dm`
 *   writer beside it has to tessellate.
 * - **spline carrying `nurbs`** → `B_SPLINE_CURVE_WITH_KNOTS`, or the complex
 *   rational instance when any weight differs from 1. Degree, control net, knots
 *   and weights all travel.
 * - **polyline, no bulges** → `POLYLINE`.
 * - **polyline with any bulge** → `COMPOSITE_CURVE` of trimmed lines and trimmed
 *   circles. ⚠ A bulge IS a circular arc (§5.2) and this format holds one, so
 *   faceting it would be a loss taken for the writer's convenience.
 *
 * ## WHAT IS APPROXIMATED OR PARTIAL, EACH COUNTED UNDER ITS OWN REASON
 *
 * - **spline with no `nurbs`** (§5.8 fit points) → `POLYLINE`. Draft's fit-point
 *   spline interpolates its points and a `B_SPLINE_CURVE` takes CONTROL points;
 *   handing one to the other produces a different curve through none of them.
 *   The same call `threeDmExport.ts` and `dxf.ts` make, for the same reason.
 * - **region** → its boundary loops as closed curves, and the AREA is gone.
 *   §5.14's `loops[0]` is the outer boundary and the rest are holes; nothing in
 *   the wireframe class records which is which, so a consumer sees rings.
 *
 * ## ⚠⚠ UNITS — DECLARED, NEVER APPLIED
 *
 * The file declares the drawing's base unit and the **coordinates are written
 * unchanged**. Scaling here would be this writer inventing a size: §8.1's
 * `unitScaleFactor` refuses a unitless conversion for that reason, and a STEP
 * file whose numbers do not match the drawing's is the harder defect to find.
 *
 * ⚠ `unitless` has no STEP spelling. The file then declares millimetres, the
 * numbers still do not move, and `unitAssumed` is what tells the drafter — an
 * assumption that is reported is a different object from one that is silent.
 *
 * ## ⚠ WHAT IS NOT WRITTEN AT ALL
 *
 * `solid`, `surface`, `xline`, `text`, `dimension`, `blockref`, `hatch`,
 * `viewport`, `array`, `table`, `underlay` and `image`, each counted in
 * `unsupported` under **Draft's own type name** — the name the properties panel
 * shows, so the report names something the drafter can go and select.
 *
 * ⚠ Layer NAMES travel, as `PRESENTATION_LAYER_ASSIGNMENT`. Colour, lineweight,
 * linetype, visibility and locking do not: they need AP214's presentation
 * machinery (`STYLED_ITEM`, `PRESENTATION_STYLE_ASSIGNMENT`, `COLOUR_RGB`), which
 * this writer does not produce and Draft's own reader does not read.
 *
 * ## ⛔⛔ NO FILE THIS WRITER PRODUCES HAS BEEN OPENED BY ANOTHER CAD SYSTEM
 *
 * What is measured is that Draft's STEP reader — the kernel's `parseStepFile`,
 * `readContext` and `readCurve`, verified against 22 real third-party files —
 * reads this writer's output back to the same geometry. **That is Draft agreeing
 * with Draft.** It is worth having because the text form has no hidden layout to
 * get wrong and the parser was proved elsewhere, and it is not acceptance.
 *
 * ⚠ The one structural independence is deliberate: **this module imports nothing
 * from `@amalgative/geometry-kernel` and nothing from `stepImport.ts`.** The
 * writer and the reader share no code, so a round trip is two implementations
 * meeting rather than one function inverted.
 */

/** What `exportStep` produced, and what it could not. */
export interface StepExportResult {
  /** The part 21 text, or null when nothing could be written. */
  text: string | null;
  /**
   * Curves and points placed in the `GEOMETRIC_CURVE_SET`.
   *
   * ⚠ **NOT the entity count.** A region with two holes is one entity and three
   * curves; a refused entity is neither. `unsupported` and `skipped` are the
   * rest of the arithmetic.
   */
  objects: number;
  /** `MANIFOLD_SOLID_BREP` solid bodies written. */
  solids: number;
  /** `SHELL_BASED_SURFACE_MODEL` surface models written. */
  surfaces: number;
  /** `PRESENTATION_LAYER_ASSIGNMENT` records written — layers that hold geometry. */
  layers: number;
  /** The length unit the file DECLARES. Geometry is not converted into it. */
  unit: BaseUnit;
  /** The drawing is `unitless` and the file says millimetres. See the header. */
  unitAssumed: boolean;
  /** Entity types this writer does not produce, by **Draft's** type name. */
  unsupported: Map<string, number>;
  /**
   * What went out as something other than what it was, by REASON.
   *
   * ⚠ **Entities AND layers**, which is why the reasons are codes rather than
   * sentences: a count of `splineFit` is a number of objects and a count of
   * `layerAppearance` is a number of layers, and one message shape cannot say
   * both. `saveFormats.ts` keeps two tables of them for exactly that reason —
   * the arrangement `threeDmExport.ts` arrived at first.
   */
  approximated: Map<string, number>;
  /** Entities of a writable type that produced no curve, by Draft's type name. */
  skipped: Map<string, number>;
}

/**
 * How finely a fit-point spline is sampled when it has to be, in DRAWING UNITS.
 *
 * ⚠ **The same 0.005 `mesh.ts` and `threeDmExport.ts` use, and for the reason
 * stated there**: a file is not a display, it is measured somewhere else, and
 * nobody downstream can re-tessellate it. Three export tolerances that drifted
 * apart would make one spline three different curves.
 *
 * ⚠ It is a length in the drawing's own unit, not in millimetres — this writer
 * converts no coordinates, so there is no other frame it could be in.
 */
const TOLERANCE = 0.005;

/**
 * The coordinate accuracy the file DECLARES, in the file's own length unit.
 *
 * ⚠⚠ **A declaration, not a measurement, and the distinction matters because
 * Draft's own reader acts on it.** `readContext` takes the coarser of the
 * caller's tolerance and this number, so a file declaring something loose would
 * make Draft read its own output more coarsely than it wrote it.
 *
 * ⚠ It is the same 1e-7 `STEP_TOLERANCE.modelling` asks of files Draft READS,
 * and `stepExport.test.ts` pins the two together. It is NOT imported from
 * `stepImport.ts`: this module shares no code with the reader, deliberately, so
 * that a round trip is two implementations meeting.
 */
const DECLARED_UNCERTAINTY = 1e-7;

/**
 * §7.1's defaults, READ from `makeLayer` rather than restated.
 *
 * ⚠ The layer loss line below asks "has anyone actually SET this?", and a second
 * copy of the answer is how that question starts being asked against a default
 * that has moved. `threeDmExport.ts` takes the whole default layer for the
 * identical reason.
 */
const LAYER_DEFAULTS = makeLayer(DEFAULT_LAYER_ID);

/**
 * ⛔⛔ **THERE ARE TWO DEFAULT LAYER COLOURS AND COMPARING AGAINST ONE FIRED ON
 * EVERY DRAWING EVER MADE.**
 *
 * `makeLayer` — the factory a drafter's NEW layer comes from — defaults to
 * `#ffffff`. `defaultLayers()` — the table a drawing OPENS with — gives layer 0
 * `ByBackground`, and §7.3's note says why: the literal it replaced plotted
 * nearly invisible. Measured: comparing a fresh drawing's layer 0 against
 * `makeLayer`'s default reported `layerAppearance` on **every export of every
 * drawing**, which is precisely the *"teaches a drafter to skip the channel"*
 * failure the loss line below is arranged to avoid.
 *
 * ⚠ Both are read from their factories rather than written out here, so a
 * default that moves moves this with it. A colour outside the set is one
 * somebody chose.
 */
const UNCHOSEN_COLORS: ReadonlySet<string> = new Set([
  LAYER_DEFAULTS.color,
  ...defaultLayers().map((l) => l.color),
]);

const note = (m: Map<string, number>, what: string): void => {
  m.set(what, (m.get(what) ?? 0) + 1);
};

/**
 * A JavaScript number as a part 21 REAL.
 *
 * ⚠⚠ **The decimal point is the TYPE, not formatting.** The kernel's own
 * tokenizer says so — *"`2` and `2.` are different types in EXPRESS"* — so
 * `String(30)` written bare is an INTEGER where the schema wants a REAL, and a
 * strict consumer rejects the entity rather than rounding it.
 *
 * ⚠ The exponent form is normalised to `1.E-07` because that is what the
 * reference-kernel files in `fixtures/step/` carry, and `-0` is written `0.`: a
 * signed zero is true of the float and reads as an error in a coordinate.
 */
export function stepReal(x: number): string {
  // ⚠ A non-finite coordinate cannot be written at all. Callers reject the
  // entity before reaching here; this is the floor under that, so a NaN can
  // never reach the file as the token `NaN`.
  if (!Number.isFinite(x)) return "0.";
  const v = Object.is(x, -0) ? 0 : x;
  const s = String(v);
  const e = s.indexOf("e");
  if (e < 0) return s.includes(".") ? s : `${s}.`;
  const mantissa = s.slice(0, e);
  const exponent = Number(s.slice(e + 1));
  const sign = exponent < 0 ? "-" : "+";
  const magnitude = String(Math.abs(exponent)).padStart(2, "0");
  return `${mantissa.includes(".") ? mantissa : `${mantissa}.`}E${sign}${magnitude}`;
}

/**
 * A drafter's text as a part 21 string literal.
 *
 * ⚠⚠ **A layer called `O'Brien` or `Niveau —` is the ordinary case, not a
 * hostile one.** Part 21 doubles an apostrophe, treats a backslash as its own
 * escape introducer, and has no way to carry a character outside its 8-bit set
 * except the `\X2\....\X0\` form. An unescaped name terminates the string early
 * and every entity after it shifts by one parameter — a file that parses and is
 * wrong, which is the failure worth spending code on.
 *
 * ⚠ Astral characters (an emoji in a layer name) are UTF-16 surrogate pairs and
 * both units are emitted, which is what `\X2\` is defined over.
 */
export function stepString(s: string): string {
  let out = "";
  for (const ch of s) {
    for (let i = 0; i < ch.length; i++) {
      const code = ch.charCodeAt(i);
      if (code === 39) out += "''";
      else if (code === 92) out += "\\\\";
      else if (code >= 0x20 && code <= 0x7e) out += ch[i];
      else out += `\\X2\\${code.toString(16).toUpperCase().padStart(4, "0")}\\X0\\`;
    }
  }
  return `'${out}'`;
}

/** Accumulates `#id = RECORD;` lines and hands out the ids. */
class Part21 {
  private readonly lines: string[] = [];
  private next = 1;

  add(body: string): number {
    const id = this.next++;
    this.lines.push(`#${id} = ${body};`);
    return id;
  }

  get data(): string {
    return this.lines.join("\n");
  }
}

/** ⚠ Draft's curve entities are planar; `z = 0` is where they are, not a loss. */
const point3 = (out: Part21, p: Point): number =>
  out.add(`CARTESIAN_POINT('',(${stepReal(p.x)},${stepReal(p.y)},0.))`);

const direction3 = (out: Part21, x: number, y: number, z: number): number =>
  out.add(`DIRECTION('',(${stepReal(x)},${stepReal(y)},${stepReal(z)}))`);

/**
 * An `AXIS2_PLACEMENT_3D` in Draft's plane, with `refX` as the local x axis.
 *
 * ⚠ The axis is always `+Z` and the reference direction is what orients the
 * conic. For a circle §5.3's angles are then STEP's parameters unchanged; for an
 * ellipse §5.6's `major` normalised makes `startParam` STEP's parameter
 * unchanged. Writing an identity frame and rotating the geometry instead would
 * be the same curve and would lose that correspondence.
 */
function placement(out: Part21, origin: Point, refX: Point): number {
  const p = point3(out, origin);
  const z = direction3(out, 0, 0, 1);
  const x = direction3(out, refX.x, refX.y, 0);
  return out.add(`AXIS2_PLACEMENT_3D('',#${p},#${z},#${x})`);
}

/** A trimming set naming a point and the parameter that reaches it. */
const trim = (pointId: number, parameter: number): string =>
  `(#${pointId},PARAMETER_VALUE(${stepReal(parameter)}))`;

/**
 * A straight span as a bounded curve.
 *
 * ⚠ The `VECTOR` magnitude is 1, so the trim parameters are arc length and the
 * two forms in each trimming set agree. A magnitude of `|b-a|` would also be
 * legal and would make the parameter 0..1, which reads as a normalised curve
 * that it is not.
 */
function trimmedLine(out: Part21, a: Point, b: Point): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  // ⚠ A zero-length span has no direction to write. STEP refuses a zero-magnitude
  // VECTOR outright — the kernel's `readVector` says so — so the caller is told
  // rather than handed a file that will not read.
  if (!(length > 0)) return null;
  const origin = point3(out, a);
  const dir = direction3(out, dx / length, dy / length, 0);
  const vector = out.add(`VECTOR('',#${dir},1.)`);
  const line = out.add(`LINE('',#${origin},#${vector})`);
  const pa = point3(out, a);
  const pb = point3(out, b);
  return out.add(
    `TRIMMED_CURVE('',#${line},${trim(pa, 0)},${trim(pb, length)},.T.,.CARTESIAN.)`,
  );
}

/** A full `CIRCLE`, untrimmed — the reference direction is +X. */
function circle(out: Part21, center: Point, radius: number): number | null {
  if (!(radius > 0) || !Number.isFinite(center.x) || !Number.isFinite(center.y)) return null;
  const frame = placement(out, center, { x: 1, y: 0 });
  return out.add(`CIRCLE('',#${frame},${stepReal(radius)})`);
}

/**
 * A circular arc as a `TRIMMED_CURVE` by PARAMETER.
 *
 * ⚠⚠ **The parameters are §5.3's angles with no conversion**, because the
 * context declares `SI_UNIT($,.RADIAN.)` and the placement's x axis is +X. A
 * writer that built a rotated frame and trimmed from zero would produce the same
 * curve and would make every future reader reconstruct which it had done.
 *
 * ## ⛔⛔ BOTH TRIMS STAY INSIDE [0, 2π], AND A WRAP IS `trim_2 < trim_1`
 *
 * The first version of this wrote `start` and `start + sweep`, which put the
 * lower trim NEGATIVE on a bulged span (measured: `-0.761` on an ordinary
 * filleted polyline) and the upper trim ABOVE 2π on an arc crossing +X.
 * ISO 10303-42 gives a `circle` the parametric range 0 to 2π and requires a
 * `trimmed_curve`'s trims to lie within its basis curve's range, so both were
 * outside it.
 *
 * ⚠⚠ **The cost is real and is stated rather than hidden**: with the trims
 * normalised, an arc that crosses +X has `trim_2 < trim_1`, and it is
 * `sense_agreement` of `.T.` — run in the direction of increasing parameter,
 * around the period — that says it wraps. **A consumer that subtracts the two
 * without knowing the curve is periodic reads a negative sweep.** The
 * alternative fails the range rule instead. Nothing here has been checked
 * against a third-party consumer either way; what settled it is that one of the
 * two is what the schema says and the other is not.
 *
 * ⚠ A sweep of a full turn is written as the UNTRIMMED circle: normalised, its
 * two trims would be the same number, which is an empty arc rather than a whole
 * one.
 */
function trimmedArc(
  out: Part21,
  center: Point,
  radius: number,
  startAngle: number,
  sweep: number,
  /**
   * The endpoints to write in the trimming sets, when the caller HAS them.
   *
   * ⚠ A polyline's bulged span knows its own two vertices exactly; recomputing
   * them from the derived centre and radius lands an ulp or two away, so the
   * cartesian half of the trim would disagree with the neighbouring segment's by
   * a hair. Measured on an ordinary bulge: `-2` came back `-2.0000000000000004`.
   */
  ends?: readonly [Point, Point],
): number | null {
  // ⚠ A whole turn is the whole curve. Exact rather than toleranced: `arcSweep`
  // returns 2π only for coincident angles, which IS a full circle.
  if (!(sweep < TAU)) return circle(out, center, radius);
  const basis = circle(out, center, radius);
  if (basis === null) return null;
  const start = normalizeAngle(startAngle);
  const raw = start + sweep;
  const end = raw > TAU ? raw - TAU : raw;
  const pStart = point3(out, ends?.[0] ?? pointAtAngle(center, radius, startAngle));
  const pEnd = point3(out, ends?.[1] ?? pointAtAngle(center, radius, startAngle + sweep));
  return out.add(
    `TRIMMED_CURVE('',#${basis},${trim(pStart, start)},${trim(pEnd, end)},.T.,.PARAMETER.)`,
  );
}

/** The semi-axes and reference direction §5.6's fields imply. */
function ellipseFrame(e: EllipseEntity): { a: number; b: number; refX: Point } | null {
  const a = Math.hypot(e.major.x, e.major.y);
  const b = a * e.ratio;
  if (!(a > 0) || !(b > 0)) return null;
  return { a, b, refX: { x: e.major.x / a, y: e.major.y / a } };
}

/**
 * An `ELLIPSE`, whole or trimmed — §5.6's parameters ARE STEP's.
 *
 * ⚠⚠ Both parameterisations are `centre + a·cos(t)·x + b·sin(t)·y`, so an
 * elliptical arc goes out EXACT here where `threeDmExport.ts` has to tessellate
 * one. §5.6's note that these are parameters rather than angles is what makes
 * that true; a writer treating them as angles would be right only on a circle.
 *
 * ⚠ The trims are normalised into [0, 2π] for `trimmedArc`'s stated reason — an
 * ellipse has the same parametric range as a circle — so a wrapping arc has
 * `trim_2 < trim_1` and the `.T.` sense is what resolves it.
 */
function ellipseCurve(out: Part21, e: EllipseEntity): number | null {
  const f = ellipseFrame(e);
  if (f === null) return null;
  const frame = placement(out, e.center, f.refX);
  const basis = out.add(`ELLIPSE('',#${frame},${stepReal(f.a)},${stepReal(f.b)})`);
  if (isFullEllipse(e)) return basis;

  const from = e.startParam ?? 0;
  // ⚠ §5.6's own sweep, so a change to how Draft reads a closed ellipse moves
  // this with it rather than leaving a second rule here to drift.
  const sweep = ellipseSweep(e);
  if (!(sweep < TAU)) return basis;
  const start = normalizeAngle(from);
  const raw = start + sweep;
  const pStart = point3(out, ellipsePointAt(e, from));
  const pEnd = point3(out, ellipsePointAt(e, from + sweep));
  return out.add(
    `TRIMMED_CURVE('',#${basis},${trim(pStart, start)},` +
      `${trim(pEnd, raw > TAU ? raw - TAU : raw)},.T.,.PARAMETER.)`,
  );
}

/**
 * The expanded knot vector as STEP states one: distinct values, and how many
 * times each repeats.
 *
 * ⚠⚠ **Draft holds the EXPANDED vector and STEP holds the compressed one**, and
 * a reader that took the expanded form as `knots` would build a curve of a
 * different degree without failing. The kernel's `readBSplineCurve` expands on
 * the way in, so this is that function's inverse and is tested against it.
 *
 * ⚠ Equality is exact rather than toleranced. These are numbers Draft STORED,
 * not measurements, and merging two knots that differ in the last bit changes
 * the curve's continuity at that span.
 */
export function compressKnots(knots: readonly number[]): {
  values: number[];
  multiplicities: number[];
} {
  const values: number[] = [];
  const multiplicities: number[] = [];
  for (const k of knots) {
    if (values.length > 0 && values[values.length - 1] === k) {
      multiplicities[multiplicities.length - 1]!++;
      continue;
    }
    values.push(k);
    multiplicities.push(1);
  }
  return { values, multiplicities };
}

/**
 * A control-vertex spline as `B_SPLINE_CURVE_WITH_KNOTS`.
 *
 * ⚠⚠ **The rational form is a COMPLEX instance and not the simple one with
 * weights bolted on.** `B_SPLINE_CURVE` carries the degree and control points,
 * `B_SPLINE_CURVE_WITH_KNOTS` carries ONLY the knots, `RATIONAL_B_SPLINE_CURVE`
 * carries the weights and the name lives in `REPRESENTATION_ITEM`. The kernel's
 * reader documents the same split from the reading side, having been caught by
 * it: *"there is no fixed index for the degree"*.
 *
 * ⚠ So a writer that emitted the simple record plus a weight list would produce
 * a file whose degree and control points are at the indices a reader expects and
 * whose weights are at none of them — right wherever the weights happen to be
 * equal, wrong on exactly the arcs a CAD system stored exactly.
 *
 * ⚠ Non-rational is written as the SIMPLE form rather than a complex instance
 * with weights of 1: that is what `bspline-refkernel.step` carries, and a reader that
 * only handles the simple form is a reader this file still opens in.
 */
function bsplineCurve(out: Part21, s: SplineEntity): number | null {
  const n = s.nurbs;
  if (!n || n.degree < 1 || n.controls.length < n.degree + 1) return null;
  if (n.knots.length !== n.degree + n.controls.length + 1) return null;
  if (n.weights && n.weights.length !== n.controls.length) return null;
  if (n.controls.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;

  const controls = n.controls.map((p) => `#${point3(out, p)}`).join(",");
  const { values, multiplicities } = compressKnots(n.knots);
  const knotValues = values.map(stepReal).join(",");
  const mults = multiplicities.join(",");
  const rational = n.weights?.some((w) => w !== 1) ?? false;

  if (!rational) {
    return out.add(
      `B_SPLINE_CURVE_WITH_KNOTS('',${n.degree},(${controls}),.UNSPECIFIED.,` +
        `${s.closed ? ".T." : ".F."},.U.,(${mults}),(${knotValues}),.UNSPECIFIED.)`,
    );
  }
  const weights = n.weights!.map(stepReal).join(",");
  return out.add(
    `( BOUNDED_CURVE() B_SPLINE_CURVE(${n.degree},(${controls}),.UNSPECIFIED.,` +
      `${s.closed ? ".T." : ".F."},.U.) ` +
      `B_SPLINE_CURVE_WITH_KNOTS((${mults}),(${knotValues}),.UNSPECIFIED.) CURVE() ` +
      `GEOMETRIC_REPRESENTATION_ITEM() RATIONAL_B_SPLINE_CURVE((${weights})) ` +
      `REPRESENTATION_ITEM('') )`,
  );
}

/**
 * A run of straight vertices as a `POLYLINE`.
 *
 * ⚠ **A degenerate loop is WRITTEN, not refused**, and that is the opposite of
 * `trimmedLine`'s rule two functions up. The difference is what the format can
 * hold: a `VECTOR` of zero magnitude is a file the reader REFUSES, so writing
 * one would be writing a broken file — while a `POLYLINE` whose points coincide
 * is a legal curve of no extent, and it is what the drafter's polyline actually
 * is. Measured: a two-vertex closed loop at one point exports as three
 * coincident `CARTESIAN_POINT`s.
 */
function polylineCurve(out: Part21, points: readonly Point[], closed: boolean): number | null {
  if (points.length < 2) return null;
  if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  const ids = points.map((p) => `#${point3(out, p)}`);
  // ⚠ STEP's POLYLINE is a point LIST with no closed flag, so a closed one
  // repeats its first point. §5.2 stores no repeat, which is why this is written
  // here rather than assumed of the vertices.
  if (closed) ids.push(ids[0]!);
  return out.add(`POLYLINE('',(${ids.join(",")}))`);
}

/**
 * A vertex loop with at least one bulge, as a `COMPOSITE_CURVE`.
 *
 * ⚠⚠ **A BULGE IS A CIRCULAR ARC (§5.2) AND THIS FORMAT HOLDS ONE.** Flattening
 * one into a chord list is the obvious writer and throws away exactness that
 * costs nothing to keep: a filleted outline exported and re-imported would come
 * back as facets.
 *
 * ⚠⚠ **`same_sense` is `.F.` on a negative bulge, and that is not decoration.**
 * `bulgeToArc` returns the arc stored CCW, so a negative bulge — the arc running
 * CLOCKWISE from `a` to `b` — comes back as an arc from `b` to `a`. Its trimmed
 * curve therefore runs the wrong way along the composite, and `same_sense`
 * reverses it. Written with `.T.` throughout, the file is a closed-looking
 * composite whose segments zig-zag, which draws as something plausible.
 *
 * ⚠ The LAST segment's transition is `.DISCONTINUOUS.` on an open curve and
 * `.CONTINUOUS.` on a closed one: `composite_curve.closed_curve` is DERIVED from
 * exactly that flag, so this is how the file says which it is.
 */
function compositeCurve(
  out: Part21,
  vertices: readonly PolyVertex[],
  closed: boolean,
): number | null {
  const spans = closed ? vertices.length : vertices.length - 1;
  if (spans < 1) return null;
  const segments: string[] = [];
  for (let i = 0; i < spans; i++) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % vertices.length]!;
    const arc = a.bulge ? bulgeToArc(a, b, a.bulge) : null;
    let parent: number | null;
    let sameSense = true;
    if (arc) {
      // ⚠ The CCW endpoints, in the arc's own direction: `bulgeToArc` swaps them
      // for a negative bulge, so the span's start point is `b` there. Passing
      // them keeps the written coordinates the drafter's own rather than an
      // ulp-shifted recomputation — see `trimmedArc`'s `ends`.
      parent = trimmedArc(out, arc.center, arc.radius, arc.startAngle, arcSweep(arc), [
        a.bulge > 0 ? a : b,
        a.bulge > 0 ? b : a,
      ]);
      sameSense = a.bulge > 0;
    } else {
      // ⚠ A degenerate bulge falls through to the straight span rather than
      // dropping it: a missing edge is worse than a chord. A zero-length span
      // has no curve at all and refuses the whole loop, because a composite with
      // a gap in it is not a curve.
      parent = trimmedLine(out, a, b);
    }
    if (parent === null) return null;
    const last = i === spans - 1;
    const transition = last && !closed ? ".DISCONTINUOUS." : ".CONTINUOUS.";
    segments.push(
      `#${out.add(
        `COMPOSITE_CURVE_SEGMENT(${transition},${sameSense ? ".T." : ".F."},#${parent})`,
      )}`,
    );
  }
  return out.add(`COMPOSITE_CURVE('',(${segments.join(",")}),.U.)`);
}

/** A vertex loop as one curve — `POLYLINE` when straight, composite when not. */
function loopCurve(out: Part21, vertices: readonly PolyVertex[], closed: boolean): number | null {
  if (vertices.some((v) => v.bulge)) return compositeCurve(out, vertices, closed);
  return polylineCurve(out, vertices, closed);
}

/**
 * The length unit records, and the id of the `LENGTH_UNIT` among them.
 *
 * ⚠ `unitless` is written as millimetres by the caller before it gets here —
 * see `exportStep`'s `unitAssumed`. This function never invents one.
 */
function lengthUnit(out: Part21, unit: Exclude<BaseUnit, "unitless">): number {
  const si = (prefix: string): number =>
    out.add(`( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(${prefix},.METRE.) )`);
  if (unit === "millimeters") return si(".MILLI.");
  if (unit === "centimeters") return si(".CENTI.");
  if (unit === "meters") return si("$");
  /**
   * ⚠⚠ An imperial unit is a `CONVERSION_BASED_UNIT` over an SI one, which is
   * three extra records rather than a name. `fixtures/step/box-refkernel-inch.step`
   * carries exactly this shape (`#346`, `#900`-`#902`), and the kernel's
   * `readLengthUnit` resolves the factor through the base unit rather than
   * assuming metres — so the millimetre base below is read, not ignored.
   */
  const base = si(".MILLI.");
  const exponents = out.add("DIMENSIONAL_EXPONENTS(1.,0.,0.,0.,0.,0.,0.)");
  const millimetres = unit === "inches" ? 25.4 : 304.8;
  const measure = out.add(`LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(${stepReal(millimetres)}),#${base})`);
  // ⚠ The label is the STEP token for the unit, not a drafter-facing word: it is
  // read by machines and is the same string on every locale.
  const label = unit === "inches" ? "INCH" : "FOOT";
  return out.add(`( CONVERSION_BASED_UNIT('${label}',#${measure}) LENGTH_UNIT() NAMED_UNIT(#${exponents}) )`);
}

/**
 * ⚠ The part 21 timestamp is `YYYY-MM-DDTHH:MM:SS` with no fraction and no zone
 * suffix — `toISOString()` gives both, and the reference-kernel files carry
 * neither.
 */
const stepTimestamp = (d: Date): string => d.toISOString().slice(0, 19);

/**
 * Write a drawing as ISO 10303-21 text.
 *
 * ⚠⚠ **`modelSpace()`, NEVER `drawing.all()`** — `all()` is the ACTIVE space, so
 * exporting while a layout tab is open would write that layout instead of the
 * model. `dxf.ts`, `mesh.ts` and `threeDmExport.ts` all carry this note; it is
 * the same question and it has been got wrong before.
 *
 * ⚠ `unit` is a parameter rather than read from the settings store, because a
 * geometry module that reached into the store could not be tested without one.
 * `saveFormats.ts` supplies it, the way it already supplies the DXF version.
 */
/**
 * The originating system, as §21's `FILE_NAME` means it — the reference
 * kernel writes its own name in the same two fields.
 *
 * ⚠⚠ A constant rather than the literal twice, and not only for tidiness:
 * `ownFolderName.test.ts` watches for this repository's folder name used as a
 * PATH, and its pattern is `"X", "` — a `join`. Two adjacent quoted literals in
 * a part 21 record have that exact shape, so the guard read a header field as a
 * hardcoded path. The guard is right about the shape and wrong about this one;
 * naming the value is what tells the two apart.
 */
const ORIGINATOR = "Amalgative Draft";

export function exportStep(
  drawing: Drawing,
  unit: BaseUnit,
  options: { readonly now?: Date } = {},
): StepExportResult {
  const result: StepExportResult = {
    text: null,
    objects: 0,
    solids: 0,
    surfaces: 0,
    layers: 0,
    unit,
    unitAssumed: unit === "unitless",
    unsupported: new Map(),
    approximated: new Map(),
    skipped: new Map(),
  };

  const out = new Part21();
  /** Curve and point ids in the order they were written, for the wireframe curve set. */
  const items: number[] = [];
  /** B-rep solid / surface model ids for ADVANCED_BREP_SHAPE_REPRESENTATION. */
  const brepItems: number[] = [];
  /** Which layer each item belongs to, for the layer assignments. */
  const byLayer = new Map<string, number[]>();
  /** B-rep item ids carrying explicit/layer/material RGB color for AP214 styling. */
  const styledItems: { itemId: number; rgb: readonly [number, number, number] }[] = [];

  const lookup = (id: string): Layer | undefined => drawing.layer(id);
  const resolveRgb = (e: SolidEntity | SurfaceEntity): [number, number, number] | null => {
    const rawColor = e.color;
    if (typeof rawColor === "string" && rawColor.startsWith("#")) {
      const c = parseColor(rawColor);
      if (c) return [c[0] / 255, c[1] / 255, c[2] / 255];
    }
    const mat = resolveEntityMaterial(e, drawing);
    if (mat) return [mat.diffuse.r, mat.diffuse.g, mat.diffuse.b];
    const layer = lookup(e.layerId);
    if (layer && !UNCHOSEN_COLORS.has(layer.color)) {
      const c = parseColor(layer.color);
      if (c) return [c[0] / 255, c[1] / 255, c[2] / 255];
    }
    return null;
  };
  const assignLayer = (id: number, layerId: string): void => {
    let target = layerId;
    if (lookup(layerId) === undefined) {
      note(result.approximated, "layerMissing");
      target = DEFAULT_LAYER_ID;
    }
    const list = byLayer.get(target);
    if (list) list.push(id);
    else byLayer.set(target, [id]);
  };
  /**
   * ⚠⚠ **An entity whose layer the drawing does not list is still WRITTEN**, on
   * the default layer, and counted. Refusing it would trade a misfiled curve for
   * a missing one — `threeDmExport.ts` reached the same answer and records that
   * the defect it was fixing was not the destination but the silence.
   */
  const place = (id: number, layerId: string): void => {
    items.push(id);
    assignLayer(id, layerId);
    result.objects++;
  };
  const placeBrep = (ids: readonly number[], layerId: string): void => {
    for (const id of ids) {
      brepItems.push(id);
      assignLayer(id, layerId);
      result.objects++;
    }
  };
  const writer = {
    add: (body: string) => out.add(body),
    real: stepReal,
    str: stepString,
    compressKnots,
  };

  for (const e of drawing.modelSpace().all()) {
    let wrote = false;
    switch (e.type) {
      case "line": {
        const l = e as LineEntity;
        const id = trimmedLine(out, l.a, l.b);
        if (id !== null) {
          place(id, e.layerId);
          wrote = true;
        }
        break;
      }
      case "point": {
        // ⚠ A bare CARTESIAN_POINT, which `geometric_set_select` admits. §5.7's
        // point symbol is a DRAWING-WIDE display setting and not geometry, so
        // there is nothing else about a point to write.
        place(point3(out, (e as PointEntity).at), e.layerId);
        wrote = true;
        break;
      }
      case "circle": {
        const c = e as CircleEntity;
        const id = circle(out, c.center, c.radius);
        if (id !== null) {
          place(id, e.layerId);
          wrote = true;
        }
        break;
      }
      case "arc": {
        const a = e as ArcEntity;
        // ⚠ §5.3's own sweep rather than a second normalisation here, so
        // coincident angles mean a full circle in both places.
        const id = trimmedArc(out, a.center, a.radius, a.startAngle, arcSweep(a));
        if (id !== null) {
          place(id, e.layerId);
          wrote = true;
        }
        break;
      }
      case "ellipse": {
        const id = ellipseCurve(out, e as EllipseEntity);
        if (id !== null) {
          place(id, e.layerId);
          wrote = true;
        }
        break;
      }
      case "polyline": {
        const p = e as PolylineEntity;
        const id = loopCurve(out, p.vertices, p.closed);
        if (id !== null) {
          place(id, e.layerId);
          wrote = true;
        }
        // ⚠ §5.2's world-space `width` has no wireframe equivalent — a curve set
        // holds curves, not ribbons — and it is counted only for a polyline that
        // actually HAS one, so the channel does not fire on every export.
        if (id !== null && p.width !== undefined) note(result.approximated, "polylineWidth");
        break;
      }
      case "spline": {
        const s = e as SplineEntity;
        const exact = s.nurbs ? bsplineCurve(out, s) : null;
        if (exact !== null) {
          place(exact, e.layerId);
          wrote = true;
          break;
        }
        /**
         * ⚠⚠ **Fit points are NOT control points.** §5.8's spline passes
         * THROUGH its points; a `B_SPLINE_CURVE` takes a control net. Writing
         * the fit points as controls produces a different curve that passes
         * through none of them — a silent, plausible-looking wrong answer, which
         * is the one outcome worth spending a loss line to avoid.
         *
         * ⚠ A `nurbs` spline whose knot vector will not build also lands here,
         * under the same reason rather than a second one: the drafter's curve is
         * a polyline now, and which of two internal causes produced that is not
         * something they can act on.
         */
        const points = splinePolyline(s, TOLERANCE);
        const id = polylineCurve(out, points, s.closed);
        if (id !== null) {
          place(id, e.layerId);
          note(result.approximated, "splineFit");
          wrote = true;
        }
        break;
      }
      case "region": {
        /**
         * ⚠⚠ **A region goes out as its boundary LOOPS and the area is gone.**
         * §5.14's `loops[0]` is the outer boundary and every loop after it is a
         * hole; the wireframe class has nowhere to record that distinction, so a
         * consumer sees rings and has to infer containment.
         *
         * ⚠ One entity becomes several curves, which is why `objects` is
         * documented as not being an entity count.
         */
        const r = e as RegionEntity;
        /**
         * ⛔⛔ **ALL THE LOOPS OR NONE, and the first version wrote whichever
         * ones happened to build.** A region whose HOLE failed would have gone
         * out as its outer boundary alone — a part that reads as solid where it
         * has a hole in it — and nothing would have said so: `regionBoundary`
         * was counted once for the region either way. **A silently missing hole
         * is the one outcome a machine shop cannot recover from**, and §13.2's
         * rule is that a loss is reported where it is observable.
         *
         * ⚠ Built into a list first, and placed only if every loop built, so
         * the curves cannot be half-committed. The orphaned records stay in the
         * file's `DATA` section unreferenced — legal, and a part 21 file is read
         * from its roots.
         */
        const built: number[] = [];
        for (const loop of r.loops) {
          const id = loopCurve(out, loop, true);
          if (id === null) {
            built.length = 0;
            break;
          }
          built.push(id);
        }
        if (built.length === r.loops.length && built.length > 0) {
          for (const id of built) place(id, e.layerId);
          note(result.approximated, "regionBoundary");
          wrote = true;
        }
        break;
      }
      case "solid": {
        const s = e as SolidEntity;
        if (s.consumedBy) continue;
        const emitted = emitSolidBrep(writer, s);
        if (emitted !== null) {
          placeBrep(emitted.ids, e.layerId);
          const rgb = resolveRgb(s);
          if (rgb) {
            for (const bid of emitted.ids) styledItems.push({ itemId: bid, rgb });
          }
          result.solids++;
          if (emitted.loss) note(result.approximated, emitted.loss);
          wrote = true;
        }
        break;
      }
      case "surface": {
        const s = e as SurfaceEntity;
        const emitted = emitSurfaceBrep(writer, s);
        if (emitted !== null) {
          placeBrep(emitted.ids, e.layerId);
          const rgb = resolveRgb(s);
          if (rgb) {
            for (const bid of emitted.ids) styledItems.push({ itemId: bid, rgb });
          }
          result.surfaces++;
          if (emitted.loss) note(result.approximated, emitted.loss);
          wrote = true;
        }
        break;
      }
      default:
        // ⚠ Draft's OWN type name — what the properties panel calls it — so the
        // report names something the drafter can go and select.
        note(result.unsupported, e.type);
        continue;
    }
    if (!wrote) note(result.skipped, e.type);
  }

  if (items.length === 0 && brepItems.length === 0) return result;

  /**
   * ⚠⚠ **The geometry is written BEFORE the wrapper, so the wrapper's ids come
   * last.** Part 21 has no ordering requirement — references resolve by name —
   * and building it this way means the curve set can name every item without a
   * second pass or a reserved id block.
   */
  const declared: Exclude<BaseUnit, "unitless"> = unit === "unitless" ? "millimeters" : unit;
  const length = lengthUnit(out, declared);
  const angle = out.add("( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )");
  const solidAngle = out.add("( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )");
  const uncertainty = out.add(
    `UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(${stepReal(DECLARED_UNCERTAINTY)}),#${length},` +
      `'distance_accuracy_value','confusion accuracy')`,
  );
  const context = out.add(
    `( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${uncertainty})) ` +
      `GLOBAL_UNIT_ASSIGNED_CONTEXT((#${length},#${angle},#${solidAngle})) ` +
      `REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY') )`,
  );

  const wireRep =
    items.length > 0
      ? (() => {
          const curveSet = out.add(`GEOMETRIC_CURVE_SET('',(${items.map((i) => `#${i}`).join(",")}))`);
          return out.add(
            `GEOMETRICALLY_BOUNDED_WIREFRAME_SHAPE_REPRESENTATION('',(#${curveSet}),#${context})`,
          );
        })()
      : null;

  const brepRep =
    brepItems.length > 0
      ? (() => {
          const originPlace = placement(out, { x: 0, y: 0 }, { x: 1, y: 0 });
          const refs = [originPlace, ...brepItems].map((i) => `#${i}`).join(",");
          return out.add(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${refs}),#${context})`);
        })()
      : null;

  const applicationContext = out.add(
    `APPLICATION_CONTEXT('core data for automotive mechanical design processes')`,
  );
  out.add(
    `APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${applicationContext})`,
  );
  const productContext = out.add(`PRODUCT_CONTEXT('',#${applicationContext},'mechanical')`);
  const name = stepString(drawing.name);
  const product = out.add(`PRODUCT(${name},${name},'',(#${productContext}))`);
  const formation = out.add(`PRODUCT_DEFINITION_FORMATION('','',#${product})`);
  const definitionContext = out.add(
    `PRODUCT_DEFINITION_CONTEXT('part definition',#${applicationContext},'design')`,
  );
  const definition = out.add(`PRODUCT_DEFINITION('design','',#${formation},#${definitionContext})`);
  const shape = out.add(`PRODUCT_DEFINITION_SHAPE('','',#${definition})`);
  if (brepRep !== null) out.add(`SHAPE_DEFINITION_REPRESENTATION(#${shape},#${brepRep})`);
  if (wireRep !== null) out.add(`SHAPE_DEFINITION_REPRESENTATION(#${shape},#${wireRep})`);
  out.add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(#${product}))`);

  if (styledItems.length > 0) {
    const styleByColor = new Map<string, number>();
    const styledRefs: number[] = [];
    for (const entry of styledItems) {
      const [r, g, b] = entry.rgb;
      const key = `${r.toFixed(4)},${g.toFixed(4)},${b.toFixed(4)}`;
      let psa = styleByColor.get(key);
      if (psa === undefined) {
        const col = out.add(`COLOUR_RGB('',${stepReal(r)},${stepReal(g)},${stepReal(b)})`);
        const fac = out.add(`FILL_AREA_STYLE_COLOUR('',#${col})`);
        const fas = out.add(`FILL_AREA_STYLE('',(#${fac}))`);
        const ssfa = out.add(`SURFACE_STYLE_FILL_AREA(#${fas})`);
        const sss = out.add(`SURFACE_SIDE_STYLE('',(#${ssfa}))`);
        const ssu = out.add(`SURFACE_STYLE_USAGE(.BOTH.,#${sss})`);
        psa = out.add(`PRESENTATION_STYLE_ASSIGNMENT((#${ssu}))`);
        styleByColor.set(key, psa);
      }
      styledRefs.push(out.add(`STYLED_ITEM('',(#${psa}),#${entry.itemId})`));
    }
    out.add(
      `MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(${styledRefs.map((i) => `#${i}`).join(",")}),#${context})`,
    );
  }

  /**
   * ⚠⚠ **Layer NAMES travel and nothing else about a layer does.**
   * `PRESENTATION_LAYER_ASSIGNMENT` is a name and a list of items, which is the
   * whole of what AP214 offers without the presentation-style machinery.
   *
   * ⚠ Only layers that HOLD something get a record: an assignment with an empty
   * item list is refused by the schema, and a drawing's unused layers are not a
   * loss worth a line — the drafter did not put anything on them.
   */
  for (const [layerId, ids] of byLayer) {
    const layer = lookup(layerId);
    out.add(
      `PRESENTATION_LAYER_ASSIGNMENT(${stepString(layer?.name ?? layerId)},'',` +
        `(${ids.map((i) => `#${i}`).join(",")}))`,
    );
    result.layers++;
    /**
     * ⚠⚠ **Counted only where the drafter has MOVED something off its default.**
     * Colour, lineweight, linetype, visibility, locking, plotting and nesting
     * are all absent from the file — that is true of every layer — but a loss
     * line on every export of every drawing teaches a drafter to skip the
     * channel, and then it is not read on the one that matters.
     * `threeDmExport.ts` records the same trade and the same reasoning.
     */
    if (
      layer !== undefined &&
      (!UNCHOSEN_COLORS.has(layer.color) ||
        layer.lineweight !== LAYER_DEFAULTS.lineweight ||
        layer.linetype !== LAYER_DEFAULTS.linetype ||
        layer.on !== LAYER_DEFAULTS.on ||
        layer.frozen !== LAYER_DEFAULTS.frozen ||
        layer.locked !== LAYER_DEFAULTS.locked ||
        layer.plot !== LAYER_DEFAULTS.plot ||
        layer.parent !== undefined)
    ) {
      note(result.approximated, "layerAppearance");
    }
  }

  const modelKind = brepRep !== null ? "B-rep model" : "wireframe model";
  const stamp = stepTimestamp(options.now ?? new Date());
  const header = [
    "ISO-10303-21;",
    "HEADER;",
    `FILE_DESCRIPTION(('${ORIGINATOR} ${modelKind}'),'2;1');`,
    `FILE_NAME(${name},'${stamp}',(''),(''),'${ORIGINATOR}','${ORIGINATOR}','');`,
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
    "ENDSEC;",
    "DATA;",
  ].join("\n");
  result.text = `${header}\n${out.data}\nENDSEC;\nEND-ISO-10303-21;\n`;
  return result;
}

export { hasStepContent } from "./stepContent";
