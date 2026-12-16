import {
  BY_BACKGROUND,
  BY_BLOCK,
  splineOf,
  splinePolyline,
  type ArcEntity,
  type CircleEntity,
  type EllipseEntity,
  type Entity,
  type FitPointSpline,
  type LineEntity,
  type PointEntity,
  type PolylineEntity,
  type PolyVertex,
  type SolidEntity,
  type SplineEntity,
  type SurfaceEntity,
} from "../engine/scene/entity";
import { surfaceWorldTriangles } from "../engine/scene/surface";
import type { Point3 } from "../engine/geometry/plane";
import { bulgeToArc } from "../engine/geometry/arc";
import { ellipsePointAt, isFullEllipse } from "../engine/geometry/ellipse";
import { splineSpans } from "../engine/geometry/spline";
import { solidFacesOf } from "../engine/scene/entity";
import { DEFAULT_LAYER_ID, layerState, makeLayer, type Layer } from "../engine/scene/layer";
import { parseColor } from "../engine/export/dxfColor";
import type { Point } from "../engine/geometry/vec";
import type { Drawing } from "../engine/scene/drawing";
import { THREE_DM_WRITABLE as WRITABLE } from "./threeDmContent";
import type { BaseUnit } from "../engine/units/units";
import { writeThreeDmMaterial, type ThreeDmMaterial, type ThreeDmTexture } from "./threeDmMaterial";
import { threeDmLossesOf, type MaterialLoss } from "./acadMaterial";

/**
 * `.3dm` EXPORT (spec.md §13, §5.8) — the other half of `threeDmImport.ts`.
 *
 * ## ⚠⚠ WHAT THIS WRITER IS, AND WHAT IT DELIBERATELY IS NOT
 *
 * **Draft is a 2D-first CAD application and a `.3dm` is a 3D modelling format.**
 * The honest consequence is that this writer is *narrow and exact* rather than
 * *broad and approximate*: every entity it claims to write, it writes as the
 * thing the 3DM format calls by the same name, and **everything else is named
 * in the report rather than degraded into a shape that looks plausible.**
 * §13.2's rule, applied to the direction that has nobody downstream to catch it
 * — a drafter reading a bad DXF we wrote can compare it to Draft, and a drafter
 * opening our `.3dm` in the 3DM authoring application next week cannot.
 *
 * ## WHAT GOES OUT EXACTLY
 *
 * - **line** → `addLine`. Two points, no representation in between.
 * - **point** → `addPoint`.
 * - **circle** → `Circle(center, radius)`, `addCircle`.
 * - **arc** → `Arc.createFromPoints(start, mid, end)`, `addArc`. See
 *   `arcOf` for why the three points rather than `new Arc(circle, angle)`.
 * - **polyline** with every bulge zero → `addPolyline`.
 * - **polyline** with any bulge → a `PolyCurve` of line and arc segments, which
 *   is **one object for one entity and exact**. A bulge IS a circular arc
 *   (§5.2), so faceting one is a loss this format never had to take.
 * - **spline carrying `nurbs`** → `NurbsCurve`, with degree, control net, knots
 *   and weights. **Rational curves stay rational** — see `nurbsOf`, and A3.
 * - **full ellipse** → the standard **rational quadratic** nine-point NURBS. An
 *   ellipse is a conic and a conic is exactly representable here; tessellating
 *   one would be a loss taken for the writer's convenience.
 *
 * ## WHAT IS APPROXIMATED, AND WHY EACH ONE IS
 *
 * Every entry here is counted in `approximated` under the reason, so the report
 * says what changed rather than that something did.
 *
 * - **elliptical arc** (`startParam`/`endParam` set) → tessellated polyline.
 *   The full ellipse's nine-point form does not trim, and building the trimmed
 *   rational form is real work that has not been done. **Named rather than
 *   quietly folded in with the full ellipses above.**
 * - **spline with no `nurbs`** (§5.8 fit points) → tessellated polyline. Draft's
 *   fit-point spline interpolates its points; openNURBS's `NurbsCurve.create`
 *   takes CONTROL points. **Handing fit points to it produces a different
 *   curve** that passes through none of them — a silent, plausible-looking
 *   wrong answer, which is the one outcome worth spending a loss line to avoid.
 *   This is the same call `dxf.ts` makes for R12, for the same reason.
 * - **solid** → a triangle `Mesh`. §16.9's promise that a solid can be
 *   regenerated finer later **ends at the export**, exactly as `mesh.ts` says of
 *   STL and OBJ, and this writer borrows that file's tolerance so the two cannot
 *   drift.
 *
 * ## ⚠⚠ Z IS ZERO ON EVERY CURVE, AND THAT IS NOT A LOSS TO REPORT
 *
 * The reader's **A4** drops Z coming in and counts it, because a 3DM model has
 * a Z that Draft cannot hold. Going out there is nothing to drop: Draft's curve
 * entities are planar by construction and `z = 0` is where they are. **Counting
 * it as an approximation would put a loss line on every object in every export**
 * and teach a drafter to ignore the channel.
 *
 * ⚠ Solids are the exception and genuinely carry Z, which they keep.
 *
 * ## ⚠⚠ LAYERS — WHAT TRAVELS, AND THE ONE MAPPING THAT IS A DECISION
 *
 * The 3DM `Layer` carries a name, an RGBA colour, `visible` and `locked`, and
 * all four are written. The flags are **resolved through §7.1's hierarchy
 * first**, because the hierarchy itself does not travel: a child of an off
 * parent would otherwise arrive as a top-level layer that is on.
 *
 * ⚠⚠ **Draft has TWO hiding flags and 3DM has ONE, and `on && !frozen` is the
 * mapping.** §7.1's `on: false` hides and stays in extents; `frozen: true` hides
 * and also leaves extents and regeneration. The 3DM `visible` means only
 * *hidden or not*, and **both of Draft's states hide** — so this is the only
 * mapping that opens the layer in the state the drafter can see.
 * Writing `on` alone would open a frozen layer **visible**, which is the one
 * thing the drafter acted to prevent.
 *
 * ⚠ **The cost is the return trip**, and it is counted rather than absorbed: an
 * off layer and a frozen layer are the same bit in the archive, so a frozen
 * layer cannot come home frozen. That decision belongs to whoever teaches the
 * reader to read `visible` at all — it does not read it today — and `layerFrozen`
 * is what tells the drafter it is owed.
 *
 * ⚠ `lineweight`, `linetype`, `plot` and nested `parent` are NOT written, and
 * are counted as `layerSettings` **only for a layer that has moved one off its
 * default**. Asserting `plotWeight` on every layer would be this writer telling
 * the 3DM authoring application a lineweight nobody chose.
 *
 * ## MATERIALS — THE WHOLE TABLE, AND EACH OBJECT'S OWN
 *
 * Every material in the drawing's table is written, in the table's order and
 * whether or not anything written names it — the table is the drawing's, and an
 * import that kept a Brep's material has no other way to hand it back. An
 * object with its own `material` gets `MaterialFromObject` and that index;
 * every other object is left `MaterialFromLayer`, the format's default and what
 * Draft's absent field means. See `threeDmMaterial.ts` for the binding's traps.
 *
 * ⚠ An object naming a material the table does not hold is written WITHOUT one
 * and counted under `materialMissing`, rather than handed a neighbour's index.
 *
 * A LAYER's material (`Layer.material`) goes out as its `renderMaterialIndex`
 * (fix/078, 2026-10-20) — so the TABLE is written before the layers, for the
 * library's reason on `ThreeDmWriteLayer.renderMaterialIndex`. A layer naming a
 * material the table does not hold is written without one and counted under
 * `layerMaterialMissing`, the object rule's counterpart.
 *
 * ## ⚠ WHAT IS NOT WRITTEN AT ALL
 *
 * `xline` (3DM has no infinite curve), `region`, `text`, `dimension`,
 * `blockref`, `hatch`, `viewport`, `array`, `table`, `underlay` and `image`.
 * Each is counted in `unsupported` under **Draft's own type name**,
 * which is the name the drafter sees in the properties panel — the mirror of the
 * reader reporting the 3DM format's names for what it could not take. (`surface`
 * now writes as a tessellated triangle mesh alongside `solid`.)
 */

/**
 * The slice of the 3DM library this module writes through, so a caller can inject it.
 *
 * ⚠ Mirrors `ThreeDmLike` in the reader and for the same reason: **nothing that
 * reaches the app graph may name the package.** `threeDmLoader.ts` is the only
 * module that does and `lazyDeps.test.ts` is what holds that line.
 */
export interface ThreeDmWriteLike {
  File3dm: new () => ThreeDmWriteFile;
  Layer: new () => ThreeDmWriteLayer;
  ObjectAttributes: new () => ThreeDmWriteAttributes;
  Circle: new (center: number[], radius: number) => ThreeDmWriteCircle;
  Arc: { createFromPoints(a: number[], b: number[], c: number[]): ThreeDmWriteArc | null };
  ArcCurve: { createFromArc(arc: ThreeDmWriteArc): ThreeDmWriteGeometry | null };
  LineCurve: new (a: number[], b: number[]) => ThreeDmWriteGeometry;
  /**
   * ⛔⛔ **`PolyCurve.appendLine` TAKES A `Line`, NOT TWO POINTS**, and the
   * declaration this interface used to carry said otherwise. See
   * `bulgedPolyCurveOf`. Declared here because the fix needs the constructor.
   */
  Line: new (from: number[], to: number[]) => ThreeDmWriteLine;
  PolyCurve: new () => ThreeDmWritePolyCurve;
  NurbsCurve: {
    create(periodic: boolean, degree: number, points: number[][]): ThreeDmWriteNurbs | null;
  };
  Mesh: new () => ThreeDmWriteMesh;
  Material: new () => ThreeDmMaterial;
  Texture: new () => ThreeDmTexture;
  /**
   * ⛔ `materialSource` is assigned a MEMBER of this, never the number: the
   * number `1` stores `MaterialFromLayer`, and the object's index is then written
   * as -1 — measured. The opposite of `Texture.textureType`.
   */
  ObjectMaterialSource: { MaterialFromObject: unknown; MaterialFromParent: unknown };
  /**
   * ⛔ `modelUnitSystem` is assigned a MEMBER of this, never the number —
   * measured: assigning `8` (Inches' value) writes `None`, silently. The trap
   * `ObjectMaterialSource` above records, a third time.
   */
  UnitSystem: Record<string, unknown>;
}

/** Opaque to this module — it is handed back to `addCurve` and nothing else. */
export type ThreeDmWriteGeometry = object;

export interface ThreeDmWriteFile {
  objects(): ThreeDmWriteObjects;
  layers(): { add(layer: ThreeDmWriteLayer): number; count: number };
  /** ⚠ `add` returns nothing; the index is the count before it. */
  materials(): { add(material: ThreeDmMaterial): void; count: number };
  /**
   * The model's settings. ⚠ Measured: the object returned is LIVE — assigning
   * through it reaches the archive, and a fresh `settings()` reads it back.
   */
  settings(): { modelUnitSystem: unknown };
  toByteArray(): Uint8Array | number[];
}

export interface ThreeDmWriteObjects {
  addLine(a: number[], b: number[], attributes: ThreeDmWriteAttributes | null): string | null;
  addPoint(p: number[], attributes: ThreeDmWriteAttributes | null): string | null;
  addCircle(circle: ThreeDmWriteCircle, attributes: ThreeDmWriteAttributes | null): string | null;
  addArc(arc: ThreeDmWriteArc, attributes: ThreeDmWriteAttributes | null): string | null;
  addPolyline(points: number[][], attributes: ThreeDmWriteAttributes | null): string | null;
  addCurve(curve: ThreeDmWriteGeometry, attributes: ThreeDmWriteAttributes | null): string | null;
  addMesh(mesh: ThreeDmWriteMesh, attributes: ThreeDmWriteAttributes | null): string | null;
}

export interface ThreeDmWriteLayer {
  name: string;
  /**
   * ⛔⛔ **`a` IS NOT OPTIONAL IN PRACTICE, AND OMITTING IT WRITES A FULLY
   * TRANSPARENT LAYER.** Measured on the 3DM library 8.32.2, through a real archive:
   * `l.color = { r: 10, g: 20, b: 30 }` reads back `{r:10,g:20,b:30,a:0}`,
   * while `{ r: 10, g: 20, b: 30, a: 255 }` reads back with `a: 255`. The
   * field is declared REQUIRED here so the compiler catches the omission that
   * the library answers with silence.
   */
  color: { r: number; g: number; b: number; a: number };
  /**
   * The 3DM format's ONE visibility flag. Draft has two, `on` and `frozen` — see the
   * header's layer section and `exportThreeDm`'s layer loop.
   */
  visible: boolean;
  locked: boolean;
  /**
   * The material table's index of the layer's material, `-1` for none (the
   * library's default). ⛔ **The material must already be IN the table when the
   * layer is added**: `layers().add` resets an index naming a slot not yet there
   * to -1 (measured on the 3DM library 8.32.2) — which is why the table is
   * written first. Optional, so a layer with none is left as the library made it.
   */
  renderMaterialIndex?: number;
}

export interface ThreeDmWriteAttributes {
  layerIndex: number;
  materialIndex: number;
  /** A MEMBER of `ObjectMaterialSource` — see `ThreeDmWriteLike`. */
  materialSource: unknown;
}

export type ThreeDmWriteCircle = object;
export type ThreeDmWriteArc = object;
export type ThreeDmWriteLine = object;

export interface ThreeDmWritePolyCurve {
  /**
   * ⛔⛔ **ONE argument, a `Line`.** Measured against the 3DM library 8.32.2:
   * `appendLine([0,0,0], [10,0,0])` throws
   * `BindingError: Cannot pass "0,0,0" as a Line`, and
   * `appendLine(new Line([0,0,0], [10,0,0]))` returns `true`.
   */
  appendLine(line: ThreeDmWriteLine): boolean;
  appendArc(arc: ThreeDmWriteArc): boolean;
}

export interface ThreeDmWriteNurbs {
  points(): {
    count: number;
    set(i: number, point: number[]): void;
    makeRational(): boolean;
  };
  knots(): { count: number; set(i: number, value: number): void };
}

export interface ThreeDmWriteMesh {
  /**
   * ⛔ `addPoint3d`, NOT `add`. `add` stores the vertex in SINGLE precision —
   * measured on the 3DM library 8.32.2: `add(0.1, …)` reads back as
   * `0.10000000149011612` — and `meshOf` used it until 2026-09-23.
   */
  vertices(): { addPoint3d(x: number, y: number, z: number): number };
  faces(): { addTriFace(a: number, b: number, c: number): boolean };
}

export interface ThreeDmExportResult {
  /** The `.3dm`, or null when the library would not produce one. */
  bytes: Uint8Array | null;
  /** Objects actually written. NOT the entity count — see `unsupported`. */
  objects: number;
  /** Layers written to the layer table. */
  layers: number;
  /** Entities 3DM has no equivalent for, by **Draft's** type name. */
  unsupported: Map<string, number>;
  /**
   * What went out as something other than what it was, by REASON.
   *
   * ⚠ **Entities AND layers**, which is why the reasons are codes rather than
   * sentences and why `saveFormats.ts` keeps two maps of them: a count of
   * `solidMesh` is a number of objects and a count of `layerFrozen` is a number
   * of layers, and one message shape cannot say both.
   */
  approximated: Map<string, number>;
  /** Entities of a writable type that could not be written, by reason. */
  skipped: Map<string, number>;
  /** openNURBS's name for the unit the file DECLARES — the drawing's. */
  unit: string;
  /**
   * What the materials held that a 3DM file cannot — the DWG half of a DWG or
   * DXF material (`acadMaterial.ts`'s `threeDmLossesOf`). REPORTED by name.
   */
  materialLosses: Set<MaterialLoss>;
}

/**
 * The openNURBS unit NAME for each Draft base unit — `threeDmImport.ts`'s
 * `BASE_UNIT_OF`, the other way round.
 *
 * ⚠ `unitless` is `None`, which is a real openNURBS answer and not a guess —
 * unlike STEP, which has no spelling for "no unit" and must assume one
 * (`exportStep`'s `unitAssumed`).
 */
const THREE_DM_UNIT: Readonly<Record<BaseUnit, string>> = {
  unitless: "None",
  inches: "Inches",
  feet: "Feet",
  millimeters: "Millimeters",
  centimeters: "Centimeters",
  meters: "Meters",
};

/**
 * How finely a curve or solid is tessellated when it has to be.
 *
 * ⚠ **The same 0.005 `mesh.ts` uses, and for the identical reason stated there**:
 * a file is not a display, it is measured somewhere else, and nobody downstream
 * can re-tessellate it. Two export tolerances that drifted apart would make STL
 * and 3DM disagree about the same solid.
 */
const TOLERANCE = 0.005;

/** ⚠ Draft's curve entities are planar; `z` is where they are, not a loss. */
const xyz = (p: Point): number[] => [p.x, p.y, 0];

/**
 * §7.1's defaults, READ from `makeLayer` rather than restated.
 *
 * ⚠ The loss line below asks "has anyone actually SET this?", and a second copy
 * of the answer is how that question starts being asked against a default that
 * moved. `layer.ts` exports `DEFAULT_LINEWEIGHT` for the same reason; the
 * linetype has no such constant, so the whole default layer is taken instead.
 */
const LAYER_DEFAULTS = makeLayer(DEFAULT_LAYER_ID);

/** What a layer whose colour this writer cannot name goes out as. */
const BLACK = { r: 0, g: 0, b: 0, a: 255 } as const;

/**
 * A Draft layer colour as the 3DM `{r, g, b, a}`, or null when it has none.
 *
 * ⚠⚠ **`ByBackground` RETURNS NULL AND IS NOT A LOSS, and that distinction is
 * the reason this returns null rather than defaulting internally.** §7.3's
 * `BY_BACKGROUND` means *whatever reads against what is behind it* — it is
 * already resolved to `#000000` for the plot, and the 3DM authoring
 * application's viewport is white, so black is the same resolution `plotPdf.ts`
 * makes rather than a colour being lost. **Layer 0 carries it in every
 * drawing**, so counting it would put a loss line on every export ever made and
 * teach a drafter to skip the channel — the failure this writer's Z note
 * already names.
 *
 * ⚠ A colour that is neither `ByBackground` nor parseable — an `rgba()`, an
 * `hsl()`, a named colour outside `parseColor`'s handful — also goes out black,
 * and **that one IS counted**, because the drafter chose it.
 *
 * ⚠ `parseColor` is reused rather than re-implemented. It lives beside the DXF
 * writer and is generic CSS-colour parsing with its own tests; a third copy of
 * the same regex is how `plotPdf.ts`'s and `dxfColor.ts`'s would drift apart.
 */
function colorOf(color: string): { r: number; g: number; b: number; a: number } | null {
  const rgb = parseColor(color);
  // ⚠ `a: 255` is not decoration — see `ThreeDmWriteLayer.color`. Omitted, the
  // archive stores alpha 0.
  return rgb ? { r: rgb[0], g: rgb[1], b: rgb[2], a: 255 } : null;
}

const note = (m: Map<string, number>, what: string): void => {
  m.set(what, (m.get(what) ?? 0) + 1);
};

/**
 * ⚠⚠ **THE INVERSE OF THE READER'S `expandKnots`, AND IT MUST STAY THAT WAY.**
 *
 * openNURBS stores the **reduced** knot vector — `degree + n - 1` where the
 * textbook form has `degree + n + 1` — so the first and last knot are dropped on
 * the way out exactly as the reader duplicates them on the way in. **Measured,
 * not assumed**: `NurbsCurve.create(false, 3, [4 points])` reports
 * `knots().count === 6`, and `(false, 2, [3 points])` reports `4`.
 *
 * ⚠ A wrong guess here **does not fail** — it bends every spline near its ends,
 * which is the reader's own A2 warning pointed the other way.
 */
export function contractKnots(knots: readonly number[], degree: number, controls: number): number[] {
  const standard = degree + controls + 1;
  const reduced = degree + controls - 1;
  if (knots.length === standard) return knots.slice(1, -1);
  if (knots.length === reduced) return [...knots];
  // Neither form. Handing openNURBS a vector of the wrong length would be
  // rejected per-knot and silently leave the default in place, so the caller is
  // told instead.
  return [];
}

/**
 * A Draft arc as a 3DM arc.
 *
 * ⚠⚠ **Three points, NOT `new Arc(circle, angle)`, and the difference is where
 * the arc STARTS.** `new Arc(circle, sweep)` builds an arc running from the
 * circle plane's x-axis — so a Draft arc from 90° to 180° would come out running
 * from 0° to 90°: right radius, right centre, right sweep, **wrong place on the
 * circle**, and it draws as a perfectly ordinary arc while being the wrong one.
 * Placing it properly needs a rotated `Plane`, and **`Plane` has no accessible
 * constructor in this binding** — checked, not assumed.
 *
 * `Arc.createFromPoints(start, interior, end)` takes the orientation from the
 * interior point, so the CCW convention §5.3 stores survives without a plane.
 */
function arcOf(e: ArcEntity, threeDm: ThreeDmWriteLike): ThreeDmWriteArc | null {
  const { center, radius, startAngle } = e;
  // ⚠ Normalised CCW sweep: Draft stores CCW from start to end, and an end angle
  // numerically below the start is a wrap rather than a negative arc.
  let sweep = e.endAngle - startAngle;
  while (sweep <= 0) sweep += Math.PI * 2;
  const at = (a: number): number[] => [
    center.x + radius * Math.cos(a),
    center.y + radius * Math.sin(a),
    0,
  ];
  return threeDm.Arc.createFromPoints(at(startAngle), at(startAngle + sweep / 2), at(startAngle + sweep));
}

/**
 * A polyline's vertices as a 3DM `PolyCurve` of lines and arcs.
 *
 * ⚠⚠ **A BULGE IS A CIRCULAR ARC (§5.2), AND THIS FORMAT CAN HOLD ONE.**
 * Flattening bulges into a point list is the obvious writer and it throws away
 * exactness that costs nothing to keep — a fillet exported and re-imported would
 * come back as chords. `appendArc` keeps the arc an arc, and `PolyCurve` keeps
 * **one entity as one object**, so the drafter's polyline is still a polyline in
 * the 3DM authoring application rather than a pile of fragments that happen to
 * touch.
 *
 * ⛔⛔ **`appendLine` TAKES A `Line` OBJECT, AND CALLING IT WITH TWO POINT ARRAYS
 * THREW OUT OF THE WHOLE EXPORT.** Measured on the 3DM library 8.32.2:
 * `pc.appendLine([0,0,0], [10,0,0])` raises
 * `BindingError: Cannot pass "0,0,0" as a Line`, while
 * `pc.appendLine(new Line([0,0,0], [10,0,0]))` returns `true`. **That exception
 * is caught nowhere** — not here, not in `exportThreeDm`, not in
 * `saveFormats.ts`'s `THREE_DM.write` — so the 3DM export died writing nothing
 * for any drawing holding a polyline with at least one bulged span AND at least
 * one straight one.
 *
 * ⚠⚠ **Which is the ordinary polyline**: a rounded rectangle, a slot, a filleted
 * outline. The two shapes the suite happened to hold both miss it — an
 * all-straight polyline never enters this function (`addPolyline` takes it) and
 * an all-bulged one only ever reaches `appendArc`.
 *
 * ⚠ **`ThreeDmWritePolyCurve` declared the wrong arity**, so `tsc` was satisfied
 * and nothing but running the binding could find it.
 * `threeDmRoundTrip.test.ts` pins it with a mixed polyline read back by the 3DM
 * library.
 */
function bulgedPolyCurveOf(
  vertices: readonly PolyVertex[],
  closed: boolean,
  threeDm: ThreeDmWriteLike,
): ThreeDmWriteGeometry | null {
  const pc = new threeDm.PolyCurve();
  const last = closed ? vertices.length : vertices.length - 1;
  let appended = 0;
  for (let i = 0; i < last; i++) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % vertices.length]!;
    const arc = a.bulge ? bulgeToArc(a, b, a.bulge) : null;
    if (arc) {
      // ⚠ Built from the SAME three points the segment already implies, so the
      // arc cannot disagree with the vertices it joins.
      const mid = arcMidpoint(arc.center, arc.radius, arc.startAngle, arc.endAngle);
      const built = threeDm.Arc.createFromPoints(xyz(a), xyz(mid), xyz(b));
      if (built && pc.appendArc(built)) {
        appended++;
        continue;
      }
      // ⚠ A degenerate bulge falls through to a straight segment rather than
      // dropping the span — a missing edge is worse than a chord, and the
      // caller counts it.
      return null;
    }
    if (!pc.appendLine(new threeDm.Line(xyz(a), xyz(b)))) return null;
    appended++;
  }
  return appended ? pc : null;
}

/** The point halfway along a CCW arc, which is what fixes its orientation. */
function arcMidpoint(center: Point, radius: number, startAngle: number, endAngle: number): Point {
  let sweep = endAngle - startAngle;
  while (sweep <= 0) sweep += Math.PI * 2;
  const a = startAngle + sweep / 2;
  return { x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) };
}

/**
 * A control-vertex spline as a 3DM `NurbsCurve`.
 *
 * ⚠⚠ **`makeRational()` COMES FIRST, AND WITHOUT IT EVERY WEIGHT IS SILENTLY
 * DISCARDED.** Measured: on a curve built by `NurbsCurve.create`,
 * `points().set(i, [wx, wy, wz, w])` with `w = 0.7071` reads back as
 * `[1, 1, 0, 1]` — **the weight gone, `isRational` still false, and no error.**
 * After `makeRational()` the same call reads back `[0.7071, 0.7071, 0, 0.7071]`.
 *
 * ⚠ That is **the reader's A3 defect pointed the other way**, and it has the same
 * shape: the 3DM authoring application's own circles and arcs are rational, so
 * the curves this would silently ruin are exactly the ones a drafter is most
 * likely to have.
 *
 * ⚠ Control points are written **WEIGHTED** — `[x·w, y·w, z·w, w]` — because that
 * is how openNURBS stores them. A3 settled this against a real file from the 3DM
 * authoring application on the reading side; it is the identical convention
 * here.
 */
function nurbsOf(e: SplineEntity, threeDm: ThreeDmWriteLike): ThreeDmWriteGeometry | null {
  const n = e.nurbs;
  if (!n || n.controls.length < 2) return null;
  const knots = contractKnots(n.knots, n.degree, n.controls.length);
  if (!knots.length) return null;

  const curve = threeDm.NurbsCurve.create(
    false,
    n.degree,
    n.controls.map((p) => xyz(p)),
  );
  if (!curve) return null;

  const pts = curve.points();
  const kts = curve.knots();
  if (pts.count !== n.controls.length || kts.count !== knots.length) return null;

  const rational = n.weights?.some((w) => w !== 1) ?? false;
  if (rational && !pts.makeRational()) return null;
  for (let i = 0; i < n.controls.length; i++) {
    const p = n.controls[i]!;
    const w = n.weights?.[i] ?? 1;
    pts.set(i, rational ? [p.x * w, p.y * w, 0, w] : [p.x, p.y, 0, 1]);
  }
  for (let i = 0; i < knots.length; i++) kts.set(i, knots[i]!);
  return curve;
}

/** √2/2 — the weight on a conic's shoulder control points. */
const CONIC_W = Math.SQRT1_2;

/**
 * A FULL ellipse as an exact rational quadratic NURBS.
 *
 * ⚠⚠ **An ellipse is a conic, and a conic is EXACT here** — nine control points,
 * degree 2, alternating weights of 1 and √2/2. Tessellating one would be a loss
 * taken purely for the writer's convenience, in a format that never asked for it.
 *
 * ⚠ The control net is built from the ellipse's own axis vectors, so a tilted
 * ellipse needs no rotation step and cannot pick up one applied in the wrong
 * order: `major` is §5.6's vector from the centre, and the minor axis is its
 * perpendicular scaled by `ratio`.
 *
 * ⚠ **Elliptical ARCS do not come here.** The nine-point form is the whole
 * ellipse; trimming it is a different construction that has not been written, so
 * `exportThreeDm` sends those to the tessellator and counts them.
 */
function fullEllipseOf(e: EllipseEntity, threeDm: ThreeDmWriteLike): ThreeDmWriteGeometry | null {
  const c = e.center;
  const M = e.major;
  // ⚠ Perpendicular, scaled by the ratio — §5.6's minor axis, derived rather
  // than stored, so it cannot disagree with the major one.
  const m = { x: -M.y * e.ratio, y: M.x * e.ratio };
  const at = (a: number, b: number): number[] => [c.x + M.x * a + m.x * b, c.y + M.y * a + m.y * b, 0];
  // Quadrants and the corners between them, counter-clockwise from +major.
  const controls = [
    at(1, 0), at(1, 1), at(0, 1), at(-1, 1),
    at(-1, 0), at(-1, -1), at(0, -1), at(1, -1),
    at(1, 0),
  ];
  const weights = [1, CONIC_W, 1, CONIC_W, 1, CONIC_W, 1, CONIC_W, 1];
  // The standard vector is [0,0,0, 1,1, 2,2, 3,3, 4,4,4]; openNURBS wants it
  // reduced, which is what `contractKnots` produces.
  const knots = contractKnots([0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4], 2, controls.length);

  const curve = threeDm.NurbsCurve.create(false, 2, controls);
  if (!curve) return null;
  const pts = curve.points();
  const kts = curve.knots();
  if (pts.count !== controls.length || kts.count !== knots.length) return null;
  if (!pts.makeRational()) return null;
  for (let i = 0; i < controls.length; i++) {
    const [x, y] = controls[i] as [number, number];
    const w = weights[i]!;
    pts.set(i, [x * w, y * w, 0, w]);
  }
  for (let i = 0; i < knots.length; i++) kts.set(i, knots[i]!);
  return curve;
}

/**
 * A trimmed elliptical arc as an exact multi-span rational quadratic NURBS.
 */
function ellipticalArcOf(e: EllipseEntity, threeDm: ThreeDmWriteLike): ThreeDmWriteGeometry | null {
  const start = e.startParam ?? 0;
  let sweep = (e.endParam ?? Math.PI * 2) - start;
  while (sweep <= 0) sweep += Math.PI * 2;
  if (!Number.isFinite(sweep) || sweep <= 1e-9 || Math.hypot(e.major.x, e.major.y) <= 1e-12 || e.ratio <= 1e-9) {
    return null;
  }
  const spans = Math.max(1, Math.min(4, Math.ceil(sweep / (Math.PI / 2))));
  const dTheta = sweep / spans;
  const half = dTheta / 2;
  const w = Math.cos(half);
  const c = e.center;
  const M = e.major;
  const m = { x: -M.y * e.ratio, y: M.x * e.ratio };
  const pointAtAngle = (a: number): number[] => {
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return [c.x + M.x * cos + m.x * sin, c.y + M.y * cos + m.y * sin, 0];
  };
  const controls: number[][] = [];
  const weights: number[] = [];
  const stdKnots: number[] = [0, 0, 0];
  for (let i = 0; i < spans; i++) {
    const a0 = start + i * dTheta;
    const am = a0 + half;
    controls.push(pointAtAngle(a0));
    weights.push(1);
    const cos = Math.cos(am);
    const sin = Math.sin(am);
    controls.push([
      c.x + (M.x * cos + m.x * sin) / w,
      c.y + (M.y * cos + m.y * sin) / w,
      0,
    ]);
    weights.push(w);
    if (i > 0) stdKnots.push(i, i);
  }
  controls.push(pointAtAngle(start + sweep));
  weights.push(1);
  stdKnots.push(spans, spans, spans);

  const knots = contractKnots(stdKnots, 2, controls.length);
  if (!knots.length) return null;
  const curve = threeDm.NurbsCurve.create(false, 2, controls);
  if (!curve) return null;
  const pts = curve.points();
  const kts = curve.knots();
  if (pts.count !== controls.length || kts.count !== knots.length) return null;
  if (!pts.makeRational()) return null;
  for (let i = 0; i < controls.length; i++) {
    const [x, y] = controls[i] as [number, number];
    const wi = weights[i]!;
    pts.set(i, [x * wi, y * wi, 0, wi]);
  }
  for (let i = 0; i < knots.length; i++) kts.set(i, knots[i]!);
  return curve;
}

/**
 * A fit-point spline as an exact piecewise degree-3 B-spline curve.
 */
function fitSplineOf(e: SplineEntity, threeDm: ThreeDmWriteLike): ThreeDmWriteGeometry | null {
  const spans = splineSpans(splineOf(e as FitPointSpline));
  if (spans.length === 0) return null;
  const controls: number[][] = [xyz(spans[0]!.p0)];
  for (const s of spans) {
    controls.push(xyz(s.p1), xyz(s.p2), xyz(s.p3));
  }
  const stdKnots = [0, 0, 0, 0];
  for (let i = 1; i < spans.length; i++) stdKnots.push(i, i, i);
  stdKnots.push(spans.length, spans.length, spans.length, spans.length);
  const knots = contractKnots(stdKnots, 3, controls.length);
  if (!knots.length) return null;
  const curve = threeDm.NurbsCurve.create(false, 3, controls);
  if (!curve) return null;
  const pts = curve.points();
  const kts = curve.knots();
  if (pts.count !== controls.length || kts.count !== knots.length) return null;
  for (let i = 0; i < controls.length; i++) {
    const [x, y] = controls[i] as [number, number];
    pts.set(i, [x, y, 0, 1]);
  }
  for (let i = 0; i < knots.length; i++) kts.set(i, knots[i]!);
  return curve;
}

/**
 * ⚠ The most segments one elliptical arc may cost, and the limit it buys.
 *
 * ⚠⚠ **A STATED LIMIT RATHER THAN A CLEAN CLAIM, AND IT IS A REAL ONE.**
 * Measured on a near-full-sweep elliptical arc (ratio 0.5), sagitta taken
 * against the curve the 3DM library rebuilt from Draft's own bytes:
 *
 *     semi-major      1 →    32 segs, 0.0047   (0.95× TOLERANCE)
 *     semi-major     10 →   100 segs, 0.0049   (0.99×)
 *     semi-major   1000 →   994 segs, 0.0050   (1.00×)
 *     semi-major  17000 →  4096 segs, 0.0050   (1.00×)  ← the cap binds HERE
 *     semi-major  20000 →  4096 segs, 0.0059   (1.17×)
 *     semi-major 100000 →  4096 segs, 0.0294   (5.87×)
 *
 * ⚠ **So `TOLERANCE` is honoured up to a semi-major axis of about 17,000
 * drawing units on a full sweep, and past that the error grows in proportion to
 * the size.** That is a deliberate trade — **measured: a capped 4,096-segment
 * arc is a 138,378-byte `.3dm` for ONE ellipse** — but it is a limit rather than
 * an absence of one, and it is written here rather than discovered. The segments
 * a given arc asks for are `sweep · √(semiMajor / 8·TOLERANCE)`, so a shorter
 * sweep reaches the cap at a proportionally larger ellipse.
 *
 * ⚠⚠ **The bound does NOT depend on the ellipse's ratio, and that was CHECKED
 * rather than argued.** At ratios 0.05, 0.1, 0.25, 0.5, 0.75, 0.95 and 1 the
 * step count is identical and the sagitta runs 0.84× to 1.00× `TOLERANCE` —
 * never over. A flat ellipse costs no more than a round one of the same length.
 */
const MAX_ELLIPSE_STEPS = 4096;

/**
 * An ellipse or elliptical arc as points, for the cases that cannot be exact.
 *
 * ⛔⛔ **THE OLD STEP COUNT IGNORED THE ELLIPSE'S SIZE, SO `TOLERANCE` WAS
 * HONOURED AT SEMI-MAJOR 1 AND NOWHERE ELSE.** It was
 * `ceil(sweep / acos(1 - TOLERANCE) / 2)` — a pure angle, with no length in it —
 * and a sagitta is a LENGTH. **Measured, half-sweep arc, ratio 0.5, against the
 * curve the 3DM library rebuilt from the bytes Draft wrote:**
 *
 *     semi-major      1 → 0.0047   (0.9× TOLERANCE)
 *     semi-major     10 → 0.047    (9.5×)
 *     semi-major    100 → 0.47     (95×)
 *     semi-major   1000 → 4.7      (949×)
 *     semi-major  10000 → 47       (9495×)
 *
 * ⚠ A 47-unit error on a 10,000-unit ellipse **draws as a perfectly smooth
 * curve** — it is the error a drafter measures rather than sees, which is the
 * one this format has nobody downstream to catch.
 *
 * ⚠⚠ **The corrected step is `√(8·TOLERANCE / a)`, and `a` is the SEMI-MAJOR
 * axis rather than the local radius on purpose.** A chord subtending a parameter
 * step `Δ` has its largest sagitta at the ends of the MINOR axis, where the
 * parametric speed is `a` and the radius of curvature is `a²/b`: the two `b`
 * terms cancel and the bound is `Δ²·a/8`, independent of the ratio. Solving that
 * for `Δ` is the line below, and it is why a very flat ellipse costs no more
 * than a round one of the same length.
 *
 * ⚠ `splinePolyline`, the other tessellator this writer uses, was checked the
 * same way and is scale-correct already: 3.3e-3, 3.6e-3, 3.6e-3 at scales 1, 10
 * and 100. **The defect was local to this function**, not to `TOLERANCE`.
 */
function ellipsePoints(e: EllipseEntity): Point[] {
  const start = e.startParam ?? 0;
  let sweep = (e.endParam ?? Math.PI * 2) - start;
  while (sweep <= 0) sweep += Math.PI * 2;
  const semiMajor = Math.hypot(e.major.x, e.major.y);
  // ⚠ A degenerate ellipse has no length to be wrong by, so it takes the floor
  // of 16 rather than dividing by a zero axis.
  const step = semiMajor > TOLERANCE ? Math.sqrt((8 * TOLERANCE) / semiMajor) : Math.PI / 8;
  const steps = Math.min(MAX_ELLIPSE_STEPS, Math.max(16, Math.ceil(sweep / step)));
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) out.push(ellipsePointAt(e, start + (sweep * i) / steps));
  return out;
}

/**
 * A solid as a triangle mesh.
 *
 * ⚠ `solidFacesOf` is the SAME tessellator `mesh.ts` hands STL and OBJ, at the
 * same tolerance, so the three exports cannot describe one solid three ways.
 *
 * ⚠⚠ Vertices are **not** deduplicated. A shared vertex written twice is a
 * heavier file and the identical surface; `Mesh.compact()` and the 3DM
 * authoring application's own weld both exist downstream. Guessing at a weld
 * tolerance HERE would move geometry.
 *
 * ⛔⛔ **Written in DOUBLE precision — and until 2026-09-23 they were not.** The
 * binding's `add` stores a float32, so every vertex moved by up to half a
 * float32 ulp, which grows with the distance from the origin. **Measured, a
 * cylinder at x ≈ 12 346 mm came back off by 0.00049 mm in a millimetre file
 * and by 0.0124 mm in an inch one** — nothing reported it, because nothing
 * read the mesh back until the reader learned to (`threeDmMesh.test.ts`).
 * `addPoint3d` keeps the double; every other object this writer emits already
 * went out in doubles.
 */
function buildMeshFromFaces(faces: readonly (readonly Point3[])[], threeDm: ThreeDmWriteLike): ThreeDmWriteMesh | null {
  if (!faces.length) return null;
  const mesh = new threeDm.Mesh();
  const v = mesh.vertices();
  const f = mesh.faces();
  let wrote = 0;
  for (const face of faces) {
    if (face.length < 3) continue;
    // A fan, which is correct for the convex planar faces `solidFacesOf`
    // produces and is what `mesh.ts` already relies on for STL.
    const base = v.addPoint3d(face[0]!.x, face[0]!.y, face[0]!.z);
    let prev = v.addPoint3d(face[1]!.x, face[1]!.y, face[1]!.z);
    for (let i = 2; i < face.length; i++) {
      const next = v.addPoint3d(face[i]!.x, face[i]!.y, face[i]!.z);
      if (f.addTriFace(base, prev, next)) wrote++;
      prev = next;
    }
  }
  return wrote ? mesh : null;
}

function meshOf(e: SolidEntity, threeDm: ThreeDmWriteLike): ThreeDmWriteMesh | null {
  return buildMeshFromFaces(solidFacesOf(e, TOLERANCE), threeDm);
}

function meshOfSurface(e: SurfaceEntity, threeDm: ThreeDmWriteLike): ThreeDmWriteMesh | null {
  return buildMeshFromFaces(surfaceWorldTriangles(e), threeDm);
}

/**
 * Write a drawing as a `.3dm`.
 *
 * ⚠ The 3DM library is INJECTED for `threeDmImport.ts`'s reason: it is a
 * 2.66 MB WebAssembly binary behind a dynamic `import()`, and nothing reaching
 * the app graph may name it.
 *
 * ⚠⚠ **`modelSpace()`, NEVER `drawing.all()`** — `all()` is the ACTIVE space, so
 * exporting while a layout tab is open would write that layout instead of the
 * model. `dxf.ts` and `mesh.ts` both carry this note; it is the same question.
 *
 * ## ⛔⛔ THE DRAWING'S UNIT IS DECLARED — AND UNTIL 2026-09-23 IT WAS NOT
 *
 * A new archive says `Millimeters` (measured: `modelUnitSystem.value === 2`),
 * and nothing here changed it, so **every `.3dm` Draft wrote claimed
 * millimetres whatever the drawing was in.** The default drawing is in inches:
 * its 10-inch line arrived in the 3DM authoring application as 10 mm, 25.4×
 * too small, with nothing said on either side. The coordinates are written as
 * they are, in the drawing's unit, and the file now says which unit that is —
 * STEP's rule (`exportStep`): declared, never applied.
 */
export function exportThreeDm(
  drawing: Drawing,
  threeDm: ThreeDmWriteLike,
  /** ⛔ The drawing's base unit, which the file declares. Required: the default was the defect. */
  unit: BaseUnit,
): ThreeDmExportResult {
  const result: ThreeDmExportResult = {
    bytes: null,
    objects: 0,
    layers: 0,
    unsupported: new Map(),
    approximated: new Map(),
    skipped: new Map(),
    unit: THREE_DM_UNIT[unit],
    materialLosses: new Set(),
  };

  const file = new threeDm.File3dm();
  file.settings().modelUnitSystem = threeDm.UnitSystem[result.unit];
  const objects = file.objects();

  /**
   * The material table, FIRST — before any layer or object names an index in it.
   * ⛔ Before the LAYERS too since fix/078: `layers().add` resets a layer's
   * `renderMaterialIndex` naming a slot not yet in the table to -1, so a table
   * written after the layers left every layer without its material. See the
   * header's MATERIALS section.
   */
  const materialIndexOf = new Map<string, number>();
  const materialTable = file.materials();
  /**
   * ⚠ What a DWG material loses here is asked only of the materials an
   * object or a LAYER names. `Global` is in every DWG and DXF, takes the
   * object's colour in all three channels, and names nothing — reporting it
   * would put a line on every 3DM export of every drawing that came from a DWG
   * or DXF. *A loss is reported where it is observable*, and nothing draws with
   * an unnamed one; a layer's material is drawn on every by-layer object.
   */
  const named = new Set<string>();
  for (const e of [...drawing.modelSpace().all(), ...drawing.blocks().flatMap((b) => b.entities)]) {
    if (e.material !== undefined) named.add(e.material);
  }
  for (const layer of drawing.layers()) {
    if (layer.material !== undefined) named.add(layer.material);
  }
  for (const m of drawing.materials()) {
    const target = new threeDm.Material();
    writeThreeDmMaterial(m, target, () => new threeDm.Texture());
    materialIndexOf.set(m.id, materialTable.count);
    materialTable.add(target);
    if (named.has(m.id)) threeDmLossesOf(m, result.materialLosses);
  }

  /**
   * Layers next — after the material table, before any object — so an object
   * naming one finds it.
   *
   * ⚠ 3DM addresses layers by INDEX from each object's attributes — the
   * reader's A5, used from the writing side — so the map from Draft's layer id
   * to that index is built here once rather than searched per entity.
   */
  const indexOf = new Map<string, number>();
  const lookup = (id: string): Layer | undefined => drawing.layer(id);
  for (const layer of drawing.layers()) {
    const l = new threeDm.Layer();
    l.name = layer.name;
    /**
     * ⚠⚠ **RESOLVED THROUGH THE HIERARCHY, because the hierarchy itself does
     * not travel.** §7.1's nested layers are a Draft structure this writer does
     * not reproduce — `parentLayerId` exists in the binding and nothing sets it
     * — so a child of an off or locked parent would arrive in the 3DM
     * authoring application as a top-level layer with its OWN flags, visible
     * and pickable. `layerState` flattens the chain the way §7.1 says it
     * resolves, so the layer that arrives behaves as the drafter's did even
     * though the tree is gone.
     */
    const state = layerState(layer, lookup);
    // ⚠ ONE call, used for both the colour and the sentence about it. Asking
    // twice is how an artefact and the only message describing it diverge —
    // `saveFormats.ts`'s DXF version note is the same lesson written down.
    const color = colorOf(layer.color);
    l.color = color ?? BLACK;
    l.locked = state.locked;
    /**
     * ⚠⚠ **DRAFT HAS TWO HIDING FLAGS AND 3DM HAS ONE. THE WRITE DIRECTION IS
     * NOT AMBIGUOUS; THE RETURN IS.**
     *
     * §7.1: `on: false` hides and stays in extents, `frozen: true` hides AND
     * drops out of extents and regeneration. **Both hide**, and the single 3DM
     * `visible` means exactly "hidden or not" — so `on && !frozen` is the only
     * mapping that opens the layer in the state the drafter can see.
     * The alternative, writing `on` alone, would open a drafter's frozen layer
     * **visible** in the 3DM authoring application, which is the one outcome
     * they took an action to prevent.
     *
     * ⚠ **What it costs is the return trip, and that is what is counted.** An
     * off layer and a frozen layer are the same bit in the archive, so nothing
     * downstream can tell them apart — a frozen layer that comes back is merely
     * off, and rebuilding it is a decision the reader has to make with less
     * information than it was written with. That is a real loss and it is named
     * rather than absorbed, which is the whole of §13.2's rule.
     */
    l.visible = state.on && !state.frozen;
    if (state.frozen) note(result.approximated, "layerFrozen");
    // ⚠ Counted only for a colour that will not PARSE. `ByBackground` is
    // resolved deliberately below and is not a loss; see `colorOf`.
    if (!color && layer.color !== BY_BACKGROUND) note(result.approximated, "layerColor");
    /**
     * ⚠⚠ **THE REST OF §7.1, NAMED AS ONE LINE RATHER THAN LEFT SILENT.**
     *
     * The 3DM `Layer` also carries `plotWeight`, `linetypeIndex`, `plotColor`
     * and `parentLayerId`, and this writer sets none of them. **Counted only
     * when the drafter has actually MOVED one off its default** — `plotWeight`
     * asserted on every layer of every export would be this writer telling
     * the 3DM authoring application a lineweight nobody chose, and a loss line
     * on every export teaches a drafter to skip the channel.
     * `DEFAULT_LINEWEIGHT` is exported from `layer.ts` for exactly this
     * question.
     */
    if (
      layer.lineweight !== LAYER_DEFAULTS.lineweight ||
      layer.linetype !== LAYER_DEFAULTS.linetype ||
      layer.plot !== LAYER_DEFAULTS.plot ||
      layer.parent !== undefined
    ) {
      note(result.approximated, "layerSettings");
    }
    /**
     * A layer's MATERIAL (`Layer.material`, 0.6.6) as its `renderMaterialIndex`
     * — the material every `MaterialFromLayer` object on it takes, which is what
     * Draft's absent object material means (fix/078). ⛔ Until then it was not
     * written at all and counted as `layerMaterial`, because this writer added
     * the layers before the table (see the table above). A layer naming a
     * material the table does not hold is written without one and COUNTED —
     * an object that takes its layer's material would arrive with none.
     */
    if (layer.material !== undefined) {
      const m = materialIndexOf.get(layer.material);
      if (m !== undefined) l.renderMaterialIndex = m;
      else note(result.approximated, "layerMaterialMissing");
    }
    const index = file.layers().add(l);
    // ⚠ `add` answers with the index it used. Trusting the loop counter instead
    // would silently misfile every object if the table ever refused one.
    if (index >= 0) indexOf.set(layer.id, index);
  }
  result.layers = file.layers().count;

  /**
   * The index every object whose layer this drawing does not list falls to.
   *
   * ⚠ Draft's own fallback is layer `"0"` — `threeDmImport.ts` uses the same
   * one reading an object whose `layerIndex` is out of range — so the FALLBACK
   * is looked up rather than assumed to be index 0. They coincide in a
   * `Drawing`, which opens holding "0" and adds it first, and they would not in
   * a layer table assembled in another order.
   */
  const fallbackIndex = indexOf.get(DEFAULT_LAYER_ID);

  /**
   * ⚠⚠ **AN ENTITY WHOSE LAYER THE DRAWING DOES NOT LIST USED TO BE FILED ON
   * INDEX 0 SILENTLY, BY THE LIBRARY, BECAUSE THE ATTRIBUTES WERE `null`.**
   *
   * Geometry is still written — refusing the entity would trade a misfiled line
   * for a missing one, and this writer's own rule elsewhere is that *a missing
   * edge is worse than a chord*. What was wrong is that nothing said so: the
   * object landed on whatever layer happens to be first, and `unsupported`,
   * `approximated` and `skipped` were all empty.
   *
   * ⚠ So the action is unchanged and the REPORT is the fix. The index is now
   * chosen here rather than left to the binding's handling of a null, so the
   * destination is Draft's stated fallback rather than a position.
   */
  const attributesFor = (e: Entity): ThreeDmWriteAttributes | null => {
    let index = indexOf.get(e.layerId);
    if (index === undefined) {
      note(result.approximated, "layerMissing");
      index = fallbackIndex;
      if (index === undefined) return null;
    }
    const a = new threeDm.ObjectAttributes();
    a.layerIndex = index;
    if (e.material === BY_BLOCK) {
      // ⚠ ByBlock — a DWG or DXF object taking its block reference's material —
      // is openNURBS's from-parent, spelled as the enum MEMBER for the trap above.
      a.materialSource = threeDm.ObjectMaterialSource.MaterialFromParent;
    } else if (e.material !== undefined) {
      const m = materialIndexOf.get(e.material);
      if (m !== undefined) {
        a.materialIndex = m;
        // ⛔ The enum MEMBER. See `ThreeDmWriteLike.ObjectMaterialSource`.
        a.materialSource = threeDm.ObjectMaterialSource.MaterialFromObject;
      } else if (WRITABLE.has(e.type)) {
        // ⚠ Only for an object that is actually written: an unsupported one
        // already has its own line, and a second about its material would count
        // one loss twice.
        note(result.approximated, "materialMissing");
      }
    }
    return a;
  };

  /** Tessellate to a polyline, count the reason, and write it. */
  const asPolyline = (
    points: readonly Point[],
    closed: boolean,
    attributes: ThreeDmWriteAttributes | null,
    reason: string,
  ): boolean => {
    if (points.length < 2) return false;
    // A closed tessellation returns to its first point; a 3DM polyline wants
    // that repeat to close, which is the opposite of the reader's rule and is
    // why the two are written out rather than shared.
    const pts = points.map((p) => xyz(p));
    if (closed) {
      const a = points[0]!;
      const b = points[points.length - 1]!;
      if (Math.abs(a.x - b.x) > 1e-9 || Math.abs(a.y - b.y) > 1e-9) pts.push(xyz(a));
    }
    if (!objects.addPolyline(pts, attributes)) return false;
    note(result.approximated, reason);
    return true;
  };

  for (const e of drawing.modelSpace().all()) {
    const at = attributesFor(e);
    let id: string | null = null;

    switch (e.type) {
      case "line": {
        const l = e as LineEntity;
        id = objects.addLine(xyz(l.a), xyz(l.b), at);
        break;
      }
      case "point": {
        id = objects.addPoint(xyz((e as PointEntity).at), at);
        break;
      }
      case "circle": {
        const c = e as CircleEntity;
        id = objects.addCircle(new threeDm.Circle(xyz(c.center), c.radius), at);
        break;
      }
      case "arc": {
        const arc = arcOf(e as ArcEntity, threeDm);
        id = arc ? objects.addArc(arc, at) : null;
        break;
      }
      case "polyline": {
        const p = e as PolylineEntity;
        if (p.vertices.length < 2) break;
        if (p.vertices.some((v) => v.bulge)) {
          const pc = bulgedPolyCurveOf(p.vertices, p.closed, threeDm);
          // ⚠ No silent fallback to a chord list: a bulge that will not build is
          // an approximation the drafter is told about.
          id = pc
            ? objects.addCurve(pc, at)
            : asPolyline(p.vertices, p.closed, at, "polylineBulge")
              ? "written"
              : null;
          break;
        }
        const pts = p.vertices.map((v) => xyz(v));
        if (p.closed) pts.push(xyz(p.vertices[0]!));
        id = objects.addPolyline(pts, at);
        break;
      }
      case "ellipse": {
        const el = e as EllipseEntity;
        const c = isFullEllipse(el) ? fullEllipseOf(el, threeDm) : ellipticalArcOf(el, threeDm);
        if (c) {
          id = objects.addCurve(c, at);
          break;
        }
        id = asPolyline(ellipsePoints(el), isFullEllipse(el), at, "ellipseArc") ? "written" : null;
        break;
      }
      case "spline": {
        const s = e as SplineEntity;
        if (s.nurbs) {
          const c = nurbsOf(s, threeDm);
          if (c) {
            id = objects.addCurve(c, at);
            break;
          }
          // The curve exists and could not be built — a knot vector of neither
          // length, or a binding that refused. Tessellated, and SAID.
          id = asPolyline(splinePolyline(s, TOLERANCE), s.closed, at, "splineNurbs") ? "written" : null;
          break;
        }
        const fitCurve = fitSplineOf(s, threeDm);
        if (fitCurve) {
          id = objects.addCurve(fitCurve, at);
          if (id) note(result.approximated, "splineFit");
          break;
        }
        id = asPolyline(splinePolyline(s, TOLERANCE), s.closed, at, "splineFit") ? "written" : null;
        break;
      }
      case "solid": {
        const mesh = meshOf(e as SolidEntity, threeDm);
        if (mesh) {
          id = objects.addMesh(mesh, at);
          if (id) note(result.approximated, "solidMesh");
        }
        break;
      }
      case "surface": {
        const mesh = meshOfSurface(e as SurfaceEntity, threeDm);
        if (mesh) {
          id = objects.addMesh(mesh, at);
          if (id) note(result.approximated, "surfaceMesh");
        }
        break;
      }
      default:
        // ⚠ Draft's OWN type name — what the properties panel calls it — so the
        // report names something the drafter can go and look at.
        note(result.unsupported, e.type);
        continue;
    }

    if (id) result.objects++;
    else note(result.skipped, e.type);
  }

  const bytes = file.toByteArray();
  result.bytes = bytes ? new Uint8Array(bytes) : null;
  return result;
}

export { hasThreeDmContent, threeDmHasSomethingToWrite } from "./threeDmContent";
