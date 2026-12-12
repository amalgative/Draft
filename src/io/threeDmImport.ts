import {
  BY_BACKGROUND,
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePoint,
  makePolyline,
  makeSpline,
  type Entity,
  type EntityId,
  type SolidEntity,
  type SplineNurbs,
  type SurfaceEntity,
} from "../engine/scene/entity";
import { bulgeFrom3Points } from "../engine/geometry/arc";
import type { Point } from "../engine/geometry/vec";
import type { Material } from "../engine/scene/material";
import { DEFAULT_LINEWEIGHT, makeLayer, type Layer } from "../engine/scene/layer";
import { linetypeByName } from "../engine/scene/linetype";
import { meshFaces } from "../engine/scene/solid";
import { planOfBody } from "../engine/scene/boolean";
import { readThreeDmMaterial, type ThreeDmMaterial } from "./threeDmMaterial";
import {
  readBrep,
  scaleBrepRead,
  type BrepRefusal,
  type BrepTolerance,
  type ThreeDmBrep,
} from "./threeDmBrep";
import { unitScaleFactor, type BaseUnit } from "../engine/units/units";
import { meshEntitiesFor, openEdgesOf } from "./meshImport";

/**
 * `.3dm` import (spec.md §13, §5.8).
 *
 * ## ⚠⚠ EVERY ASSUMPTION IN THIS FILE IS UNTESTED AGAINST A REAL AUTHORED FILE
 *
 * **There is not one `.3dm` on this machine** — checked, along with `.skp`, and
 * zero of both. So this reader was built against a fixture **written by the
 * 3DM library itself**, and that is a test of the mapping into Draft's entities
 * and **not evidence about what the 3DM authoring application actually
 * writes**. Both sides are one implementation; unlike `pdfImport.ts`, whose
 * fixtures come from `pdf-lib` and are read by `pdf.js` — different authors,
 * genuinely independent.
 *
 * ⚠⚠ **AND THE MOST VALUABLE THING THE LIBRARY OFFERS IS THE PART A SELF-MADE
 * FIXTURE CANNOT TEST.** `isLinear()` / `isArc()` / `tryGetCircle()` tell us what
 * a curve IS before we sample it — an arc arrives as an arc rather than as
 * points. But **a fixture written by the 3DM library reports its curves as the
 * kinds we asked it to write**, so that path is exercised in name only. **Untested
 * against reality, not covered.**
 *
 * ## ⚠ ASSUMPTIONS, NUMBERED, SO A REAL FILE IS SOMETHING TO CHECK AGAINST
 *
 * Each is written where it is made as well as listed here. When a `.3dm` from
 * the 3DM authoring application arrives, this list is the test plan — not the
 * suite below, which will pass either way.
 *
 * ⚠ **A1 is struck from that plan**: it is settled, by a test that needed no
 * file. **A2 through A6 are what a real model would answer**, and they are what
 * to check against when one arrives.
 *
 * ⚠⚠ **A1 — Classification order. SETTLED, and no longer on this list.** A line
 * reports `isPolyline() === true` and a circle reports `isArc() === true`, so
 * the tests are not disjoint and the order decides the answer: linear → circle →
 * arc → polyline → **PolyCurve** → NURBS.
 *
 * ⚠ **The `PolyCurve` step is not a predicate and does not join that matrix.**
 * It is a capability test — `explode` exists on `PolyCurve` and on no other
 * curve in this binding — asked after every predicate has declined, so
 * `threeDmPredicates.test.ts`'s four-name order is unchanged and still the
 * whole of it. See `bulgedPolylineOf`.
 *
 * ⚠ **It was settled without an authored file, because it never needed one:**
 * A1 is a fact about the 3DM library's PREDICATES, not about what the 3DM
 * authoring application writes. `threeDmPredicates.test.ts` asks all six of
 * every curve kind and records the matrix. **The order above is verified, and
 * the failure of each wrong order is named there rather than imagined here.**
 *
 * ⚠⚠ **And it found one this file did not predict: an ARC answers `isEllipse()`
 * true, and so does a circle.** Nothing here asks `isEllipse`, so nothing is
 * wrong today — **but an ellipse branch added above the arc branch would turn
 * every arc and every circle in every 3DM model into an ellipse.** That test
 * asserts `isEllipse` is not in the order, so adding one fails loudly.
 *
 * **A2 — Knot vectors are the REDUCED form.** The 3DM library gives `degree + n - 1`
 * knots where the standard vector has `degree + n + 1`: degree 3 with 4 controls
 * gives 6, degree 2 with 9 controls gives 10. **This reader duplicates the first
 * and last knot to expand them.** *Consistent across all fixture curves;
 * unverified against an authored file, and a wrong guess here bends every spline
 * near its ends rather than failing.*
 *
 * **A3 — Control points are WEIGHTED homogeneous `[wx, wy, wz, w]`. SETTLED
 * against a real authored file, and the original form of this assumption was
 * WRONG.** It said `[x, y, z, w]`, and the reader used `x` and `y` directly.
 * openNURBS pre-multiplies: a control point must be divided by `w` to become
 * the point it names. **The 3DM authoring application's arcs and circles are
 * rational** — a quarter-circle's corner carries `w ≈ 0.7071` — so the
 * undivided point sits at `w ×` the true one, pulled toward the ORIGIN rather
 * than toward the curve.
 * Every fixture written before `v7_my_curves.3dm` arrived had `w = 1` at every
 * control point, where dividing is the identity, so nothing could see it.
 *
 * **A4 — Z IS DROPPED AND REPORTED.** A `.3dm` is a 3D model and Draft's
 * geometry here is planar. Anything with a non-zero Z, or an arc whose plane is
 * not the world XY, arrives **flattened** and is counted in `approximated` —
 * which is honest and is also the assumption most likely to be wrong about a
 * real model, because a 3DM file is usually not flat.
 *
 * **A5 — Layers by index.** `attributes().layerIndex` indexes the document's
 * layer table. ⚠ **Nesting is read since 0.6.7** — `parentLayerId` becomes
 * §7.1's `parent` — and is tested on models the 3DM library writes
 * (`threeDmLayerProps.test.ts`). *No authored sample nests a layer, so what the
 * 3DM authoring application stores for a child of a hidden parent is the
 * library's answer, not a witness's.* ⚠ The `::`-joined name is `fullPath`;
 * `name` is the leaf, so a scan of `name` for `::` can never find a nested
 * layer. See `readThreeDmLayers`.
 *
 * **A6 — One object is one entity.** Instance references, hatches, meshes and
 * annotations are reported rather than expanded. *A real model is mostly the
 * things in that sentence, so the entity counts this reader produces on the
 * fixture say nothing about what an authored model would give.*
 *
 * ⛔⛔ **Meshes are NO LONGER in that sentence either (2026-09-23)** — a `Mesh`
 * becomes a mesh body, exactly as an STL or OBJ one does (`meshEntitiesFor`).
 * Until then every one was refused, and since `3DMOUT` writes every solid as a
 * `Mesh`, **Draft could not read back its own export**: a drawing of solids
 * made the round trip and came home empty (the 0.6.4 drive test, D5).
 *
 * ⛔⛔ **Breps are NO LONGER in that sentence (2026-09-23)** — nor extrusions
 * and single surfaces, which the binding turns into Breps. Until then **every
 * Brep was refused**, and a real model is mostly Breps: all six objects in
 * `v6_rhino_logo.3dm` were. A closed Brep now becomes a SOLID and an open one a
 * SURFACE, exactly as a STEP body does, every face keeping its exact NURBS
 * surface. `threeDmBrep.ts` carries the route and the measurements that chose
 * it; what it cannot place is REFUSED by the format's own type name and a reason.
 *
 * ⛔⛔ **A7 — The DRAWING's units, converted from the file's. SETTLED
 * 2026-09-23, and until then it was the other way round.** Every curve, point
 * and body landed at the numbers the file states, so a millimetre model
 * imported into an inch drawing — the default drawing — arrived 25.4× too big,
 * and nothing said so. Now ONE factor, `ThreeDmUnits.factor`, multiplies every
 * coordinate this reader emits, as STEP's import does (`stepEntitiesFor`):
 * curve points, radii and control points, points, and each body's mesh, rings
 * and exact surfaces together (`scaleBrepRead`). ⚠ Bulges, knots and weights
 * are dimensionless and do not move.
 *
 * ⚠ **The file's unit is read by openNURBS's NAME for it** — `settings()
 * .modelUnitSystem`, an enum MEMBER — never by an assumed numbering. The six
 * McNeel models measure: five in `Millimeters`, `v7_my_curves.3dm` in `Inches`.
 *
 * ⚠⚠ **What is NOT converted, and says so in the receipt:** a file stating no
 * unit (`None`), and a file in `CustomUnits` — the binding exposes no custom
 * scale (measured: `File3dmSettings` has `modelUnitSystem` and the tolerances,
 * nothing else about units) — and a UNITLESS drawing, which has no size to
 * convert into. Each keeps the file's own numbers, `dxfImport`'s rule for the
 * same `unitScaleFactor` answer.
 *
 * ⚠ **The READ still happens in the file's units**, and the Brep reader's
 * tolerances are stated in them (`brepToleranceOf`); the conversion is applied
 * to what the read produced. That is what keeps `BREP_TOLERANCE_FLOOR`'s 1e-7
 * a figure in the frame the coordinates were written in.
 */

/** The slice of the 3DM library this module uses, so a caller can inject it. */
export interface ThreeDmLike {
  File3dm: { fromByteArray(bytes: Uint8Array): ThreeDmFile | null };
  ObjectType: Record<string, number>;
  /**
   * The texture-type enum. ⚠ `getTexture` takes a MEMBER of it, never the
   * number — see `threeDmMaterial.ts`'s trap 1.
   */
  TextureType: Record<string, unknown>;
  /** `BrepFace.getMesh` takes a MEMBER of this, as `getTexture` does of its enum. */
  MeshType?: Record<string, unknown>;
  /** The unit enum, read by NAME so that no numbering is assumed. */
  UnitSystem?: Record<string, unknown>;
  /** A single `Surface` object becomes a Brep through this. */
  Brep?: { createFromSurface?(surface: unknown): ThreeDmBrep | null };
}

interface ThreeDmFile {
  objects(): { count: number; get(i: number): ThreeDmObject };
  layers(): {
    count: number;
    get(i: number): ThreeDmLayer | null;
  };
  /**
   * The linetype table, which a layer's `linetypeIndex` indexes by position.
   * ⚠ Optional: the stubs in this suite do not carry one, and a model whose
   * every layer is Continuous (`-1`) never needs it.
   */
  linetypes?(): { count: number; get(i: number): { name?: string; segmentCount?: number } | null };
  /**
   * ⛔ **Undeclared by this interface until 2026-09-23, and so never asked** —
   * `docs/internal/MATERIALS_SCOPE.md` §2's *"the library parses them; Draft never asks"*.
   */
  materials(): { count: number; get(i: number): ThreeDmMaterial | null };
  /** The model's unit and tolerance — the Brep reader sizes its mesh from them. */
  settings?(): {
    modelUnitSystem?: { value?: number } | null;
    modelAbsoluteTolerance?: number;
  } | null;
}

/**
 * One record of the 3DM layer table, as `readThreeDmLayers` reads it.
 *
 * ⚠ Everything but `name` is optional, so a binding (or a stub) that lacks a
 * field falls back to Draft's default for it rather than to `undefined`.
 * Measured on the 3DM library 8.32.2, and on the six sample models:
 *
 * - `name` is the LEAF name and `fullPath` is the `::`-joined one. A nested
 *   layer's `name` never contains `::`.
 * - `color` is `{r, g, b, a}` with `a: 255` opaque. `plotColor` reads back as
 *   the display colour when nobody set one.
 * - `parentLayerId` is the nil GUID for a top-level layer.
 * - `plotWeight` is millimetres; `0` is the default pen and `-1` is "do not
 *   print".
 * - `linetypeIndex` is `-1` for Continuous.
 * - `renderMaterialIndex` is -1 for a layer with no material.
 */
interface ThreeDmLayer {
  name: string;
  fullPath?: string;
  id?: string;
  parentLayerId?: string;
  color?: { r?: number; g?: number; b?: number; a?: number } | null;
  plotColor?: { r?: number; g?: number; b?: number; a?: number } | null;
  visible?: boolean;
  locked?: boolean;
  plotWeight?: number;
  linetypeIndex?: number;
  renderMaterialIndex?: number;
  /** What the layer returns to when a hidden parent is turned back on. */
  getPersistentVisibility?(): boolean;
  /** What the layer returns to when a locked parent is unlocked. */
  getPersistentLocking?(): boolean;
}

interface ThreeDmObject {
  geometry(): ThreeDmGeometry | null;
  attributes(): {
    layerIndex: number;
    name?: string;
    materialIndex?: number;
    /**
     * An ENUM MEMBER — `{ value }` — not a number: 0 from the layer, 1 from the
     * object, 2 from the parent. Measured on `v6_rhino_logo.3dm`: every object
     * is 1, from the object.
     */
    materialSource?: { value?: number } | null;
  } | null;
}

interface ThreeDmGeometry {
  objectType: number;
  /**
   * ⚠⚠ **EVERY ONE OF THESE TAKES A TOLERANCE, AND OMITTING IT IS NOT A
   * DEFAULT — IT IS A FALSE POSITIVE.** See `CLASSIFY_TOLERANCE`.
   */
  isLinear?(tolerance: number): boolean;
  isPolyline?(): boolean;
  isArc?(tolerance: number): boolean;
  isCircle?(tolerance: number): boolean;
  tryGetArc?(tolerance: number): ThreeDmArc | null;
  tryGetPolyline?(): { count: number; get(i: number): number[] } | null;
  toNurbsCurve?(): ThreeDmNurbs | null;
  pointAt?(t: number): number[];
  domain?: number[];
  pointAtStart?: number[];
  pointAtEnd?: number[];
  isClosed?: boolean;
  location?: number[];
  /**
   * ⚠⚠ **PRESENT ON `PolyCurve` AND ON NOTHING ELSE, WHICH IS WHAT MAKES IT THE
   * TEST.** Measured on the 3DM library 8.32.2: `LineCurve`, `ArcCurve`,
   * `NurbsCurve` and `PolylineCurve` all report `typeof explode === "undefined"`;
   * a `PolyCurve` reports `"function"` and answers with its segments. Every one of
   * those arrives through `objectType === Curve`, so the type cannot be asked
   * for directly — the capability is the only handle the binding offers.
   */
  explode?(): ThreeDmGeometry[] | null;
  /** ⚠ `PolyCurve` only, and a PROPERTY rather than a call — checked. */
  hasGap?: boolean;
  /** `Extrusion` only: the same body as a Brep. */
  toBrep?(splitKinkyFaces: boolean): ThreeDmBrep | null;
  /**
   * `Mesh` only. ⚠⚠ **`get()` answers in SINGLE precision even on a mesh that
   * stores doubles** — measured on the 3DM library 8.32.2: a vertex written with
   * `addPoint3d(1234.123456789012, …)` reads back from `get()` as
   * `1234.1234130859375` and from `point3dAt()` exactly. So the reader asks
   * `point3dAt` and falls back to `get` only where the binding lacks it.
   */
  vertices?(): {
    count: number;
    get(i: number): number[];
    point3dAt?(i: number): number[];
  };
  /** `Mesh` only: `[a, b, c, d]`, a triangle repeating `c` as `d` — openNURBS's quad-or-triangle. */
  faces?(): { count: number; get(i: number): number[] };
  /** `Mesh` only — what a mesh can store beyond its triangles. */
  normals?(): { count: number };
  vertexColors?(): { count: number };
  textureCoordinates?(): { count: number };
}

interface ThreeDmArc {
  radius: number;
  center: number[];
  startPoint: number[];
  endPoint: number[];
  plane?: { origin: number[]; xAxis: number[]; yAxis: number[]; zAxis: number[] };
}

interface ThreeDmNurbs {
  degree: number;
  isRational: boolean;
  points(): { count: number; get(i: number): number[] } | null;
  knots(): { count: number; get(i: number): number } | null;
}

export interface ThreeDmImportResult {
  entities: Entity[];
  /**
   * The model's layer table as Draft layers, in the file's order — colour,
   * on/off, lock, lineweight, plot, linetype and parent. See `readThreeDmLayers`.
   *
   * ⚠ Was a list of NAMES until 0.6.7, and the merge made each one with
   * `makeLayer(name)`: every layer of every model arrived white, on and
   * unlocked, so a hidden layer drew and plotted.
   */
  layers: Layer[];
  /**
   * What the layer table carried that a Draft layer cannot hold, by reason
   * code. `mergeThreeDm.ts` maps each to a sentence.
   *
   * - `plotColor` — layers whose PLOT colour differs from their display
   *   colour. A Draft layer has one colour, so these plot in the display one.
   */
  layerLosses: Map<string, number>;
  /**
   * Linetype NAMES that layers use and Draft does not define, so they draw
   * solid — DXF's `linetypeUndefined`, counted the same way: by name, and
   * only for names a layer uses. A one-segment linetype (the 3DM authoring
   * application's `Continuous-Cap(…)` family) draws solid anyway and is not
   * counted.
   */
  linetypeUndefined: number;
  /** §13.2's first channel: what Draft cannot represent, by the format's own name. */
  unsupported: Map<string, number>;
  /** §13.2's second channel: a record that could not be read. */
  skipped: Map<string, number>;
  /** §13.2's third channel — here, almost entirely **A4**, flattening. */
  approximated: number;
  /**
   * The model's WHOLE material table, in the file's order — referenced or not.
   * Kept, not drawn (`material.ts`). ⚠ Includes the materials of objects this
   * reader refuses — a Brep with a face at a pole and no stored mesh, say —
   * whose material is still this file's to keep.
   *
   * ⚠ Written when every Brep was refused, and `v6_rhino_logo.3dm`'s six
   * materials reached a drawing with nothing to carry them. Its six Breps now
   * arrive, each carrying its own — `threeDmMaterials.test.ts`.
   */
  materials: Material[];
  /**
   * What the material table carried that Draft's model does not, by REASON
   * code — `commands/file/mergeThreeDm.ts` maps each to a sentence. §13.2: a
   * loss is reported where it is observable, and only the reader can see these.
   *
   * - `renderContent` — materials linked to a renderer or a render-content
   *   definition, whose own settings are not read. Their basic fields are kept.
   * - `layerMaterialMissing` — layers naming a material the table could not
   *   supply; they arrive with none. ⚠ A layer's material itself is KEPT since
   *   fix/076 (`readThreeDmLayers`); until then every one was counted here as
   *   `layerMaterial` and dropped.
   * - `objectDefaultMaterial` — objects whose material is their own but names
   *   none (the authoring application's default), on a layer that has one:
   *   a Draft object without a material takes its layer's.
   * - `textureMapping` — textures kept as a path and a placement, without their
   *   wrap mode, mapping channel or blend, which the binding does not expose.
   */
  materialLosses: Map<string, number>;
  /**
   * What became of the model's Breps — and of its extrusions and single
   * surfaces, which arrive as Breps. `mergeThreeDm.ts` says each of these to
   * the drafter; `threeDmBrep.ts` says what each route means.
   */
  breps: BrepReport;
  /** What the file was drawn in, and what the import converted it to — A7. */
  units: ThreeDmUnits;
  /** What became of the model's `Mesh` objects — `mergeThreeDm.ts` says each. */
  meshes: MeshReport;
}

/**
 * The model's `Mesh` objects, as `mergeThreeDm.ts` reports them. ⚠ A mesh the
 * reader could not make a body of is NOT here: it is `skipped` under `Mesh`,
 * and a face naming a vertex the mesh lacks is `skipped` under `MeshFace`.
 */
export interface MeshReport {
  /** Mesh bodies placed. */
  placed: number;
  /** Their triangles, a quad counting as the two it is split into. */
  triangles: number;
  /** Bodies that do not close — some edge not shared by exactly two triangles. */
  open: number;
  /** The edges that keep them open — `meshImport.ts`'s count, for its sentence. */
  openEdges: number;
  /**
   * Meshes that stored vertex normals, colours or texture coordinates — none of
   * which `MeshCache` has anywhere to put. Counted by MESH, not by field: the
   * drafter's question is which objects will look different, not how.
   */
  extras: number;
}

/**
 * The file's length unit and the conversion applied to it — A7, and the
 * receipt `mergeThreeDm.ts` states on every import.
 */
export interface ThreeDmUnits {
  /**
   * openNURBS's own NAME for the file's unit — `Millimeters`, `Inches`,
   * `CustomUnits`, `None` — or null when the value names no member. For the
   * report and `threeDmBaseUnit`, never for arithmetic.
   */
  readonly file: string | null;
  /**
   * Millimetres per file unit, or null when the file gives no size: `None`,
   * `Unset`, `CustomUnits` (whose scale the binding does not expose).
   */
  readonly mmPerUnit: number | null;
  /** The drawing's unit, which the geometry is now in unless `factor` is 1. */
  readonly drawingUnit: BaseUnit;
  /**
   * What every coordinate was multiplied by. ⚠ Exactly 1 when nothing was
   * converted — a sizeless file or a unitless drawing — and ALSO when the two
   * units agree; `converted` tells those apart.
   */
  readonly factor: number;
  /** Whether a conversion was made at all — false for a sizeless file or a unitless drawing. */
  readonly converted: boolean;
}

export interface BrepReport {
  /** Bodies placed: a solid for a closed one, a surface for an open one. */
  placed: number;
  /** Their faces, every one keeping its exact surface. */
  faces: number;
  /** Bodies drawn with the mesh the FILE stores for them. */
  fromFileMesh: number;
  /**
   * The largest distance measured from a file's mesh to the exact surfaces it
   * stands in for, in the DRAWING's units — a lower bound; see `BrepRead`.
   * ⚠ A length, so it converts with the geometry it measures (A7): it was in
   * the file's units while the geometry was.
   */
  fileMeshDeviation: number;
  /** Faces the geometry kernel meshed coarser than it was asked to. */
  facesOverTolerance: number;
  /** Closed bodies whose file had their faces pointing in. */
  turnedOutward: number;
  /** Closed bodies with no projectable outline, shown in plan by their edges. */
  planFromEdges: number;
  /** Refused, by reason and then by the format's own type name. */
  refused: Map<BrepRefusal, Map<string, number>>;
}

/**
 * Millimetres per file unit, by openNURBS's unit NAME — the enum is asked for
 * the member's value rather than a numbering being assumed.
 *
 * ⚠ **Every length unit openNURBS names**, not only the ones a model is
 * plausibly drawn in: since A7 this table decides the SIZE of the import, and a
 * unit missing from it keeps the file's numbers — a wrong size, said in the
 * receipt but still wrong. Each is its definition: the inch is 25.4 mm exactly,
 * the nautical mile 1852 m, the astronomical unit 149 597 870 700 m (IAU 2012),
 * the light year 9 460 730 472 580 800 m and the parsec 648 000/π AU (IAU 2015).
 *
 * ⚠ `None`, `Unset` and `CustomUnits` are ABSENT on purpose — none of them
 * states a size. A file in them keeps its numbers and its tolerance is sized as
 * though they were millimetres, which is `unitless`'s rule in `stepSurfaces.ts`.
 */
const MM_PER_UNIT: Readonly<Record<string, number>> = {
  Angstroms: 1e-7,
  Nanometers: 1e-6,
  Microns: 1e-3,
  Millimeters: 1,
  Centimeters: 10,
  Decimeters: 100,
  Meters: 1000,
  Dekameters: 1e4,
  Hectometers: 1e5,
  Kilometers: 1e6,
  Megameters: 1e9,
  Gigameters: 1e12,
  Microinches: 25.4e-6,
  Mils: 25.4e-3,
  Inches: 25.4,
  Feet: 304.8,
  Yards: 914.4,
  Miles: 1_609_344,
  PrinterPoints: 25.4 / 72,
  PrinterPicas: 25.4 / 6,
  NauticalMiles: 1_852_000,
  AstronomicalUnits: 149_597_870_700_000,
  LightYears: 9_460_730_472_580_800_000,
  Parsecs: (648_000 / Math.PI) * 149_597_870_700_000,
};

/**
 * The Draft unit an openNURBS unit NAME is, for the receipt — or null for one
 * Draft has no word for, which the receipt states as a factor instead.
 */
const BASE_UNIT_OF: Readonly<Record<string, BaseUnit>> = {
  Millimeters: "millimeters",
  Centimeters: "centimeters",
  Meters: "meters",
  Inches: "inches",
  Feet: "feet",
};

export const threeDmBaseUnit = (name: string | null): BaseUnit | null =>
  (name && BASE_UNIT_OF[name]) || null;

/**
 * The file's unit by openNURBS's NAME, and its size.
 *
 * ⚠⚠ **`modelUnitSystem` is an enum MEMBER, `{ value }`, and is matched to the
 * enum by that value** — measured: `Millimeters` is 2 and `Inches` is 8, which
 * no ordering of the declaration would predict (`Microns` is 1).
 */
function fileUnitOf(file: ThreeDmFile, threeDm: ThreeDmLike): { name: string | null; mm: number | null } {
  const value = file.settings?.()?.modelUnitSystem?.value;
  const name =
    value === undefined
      ? null
      : (Object.keys(threeDm.UnitSystem ?? {}).find(
          (k) => (threeDm.UnitSystem![k] as { value?: number } | null)?.value === value,
        ) ?? null);
  return { name, mm: (name && MM_PER_UNIT[name]) || null };
}

/**
 * The conversion A7 applies. ⚠ `unitScaleFactor` answers `null` for a unitless
 * drawing, and that — like a file stating no size — keeps the file's numbers
 * rather than inventing one: `dxfImport`'s rule for the same call.
 */
function unitsOf(file: ThreeDmFile, threeDm: ThreeDmLike, drawingUnit: BaseUnit): ThreeDmUnits {
  const { name, mm } = fileUnitOf(file, threeDm);
  const mmPerDrawingUnit = unitScaleFactor(drawingUnit, "millimeters");
  const converted = mm !== null && mmPerDrawingUnit !== null && mmPerDrawingUnit > 0;
  return {
    file: name,
    mmPerUnit: mm,
    drawingUnit,
    factor: converted ? mm / mmPerDrawingUnit : 1,
    converted,
  };
}

/**
 * ⚠⚠ **STEP's tessellation tolerance, 0.05 mm, stated in the FILE's units** —
 * because the geometry is READ in them and converted only afterwards (A7). A
 * tolerance of 0.05 file units would be 1.27 mm on an inch model and 50 mm on a
 * metre one. ⚠ Both figures then travel with the geometry: `scaleBrepRead`
 * multiplies each surface's tolerance and each measured deviation by the same
 * factor as the coordinates, so neither is left in the file's frame.
 *
 * ⚠ `onSurface` is ten times the model's own absolute tolerance: the 3DM
 * authoring application keeps an edge within about that of the faces it bounds,
 * and an edge that far off is a model to refuse rather than to re-trim.
 */
function brepToleranceOf(file: ThreeDmFile, threeDm: ThreeDmLike): BrepTolerance {
  const settings = file.settings?.();
  const mm = fileUnitOf(file, threeDm).mm ?? 1;
  const tessellation = Math.max(BREP_TOLERANCE_FLOOR, 0.05 / mm);
  const abs = settings?.modelAbsoluteTolerance;
  return {
    tessellation,
    onSurface: Math.max(BREP_TOLERANCE_FLOOR, 10 * (typeof abs === "number" && abs > 0 ? abs : tessellation / 5)),
  };
}

/**
 * ⚠⚠ **The smallest either tolerance may be, so that neither stops being
 * expressible** (`tools/scaleTriage.mjs`). Both come from the FILE — its unit
 * and its stated absolute tolerance — and a model stating 1e-12 would ask
 * "is this point on the edge?" at a distance no coordinate past 4.5e3 can
 * resolve, and refuse every Brep in it as untrimmable. 1e-7 puts the onset at
 * 4.5e8 file units, `WELD_FLOOR`'s figure. It binds only on a kilometre model's
 * tessellation (0.05 mm is 5e-8 km) and on a file stating a tolerance finer
 * than 1e-8 — neither in the corpus.
 */
const BREP_TOLERANCE_FLOOR = 1e-7;

const FLAT = 1e-9;

/**
 * ⛔⛔ **THE TOLERANCE openNURBS'S SHAPE PREDICATES TAKE, AND CALLING THEM
 * WITHOUT IT SILENTLY TURNS CURVES INTO ARCS THEY ARE NOT.**
 *
 * `isArc()` and `isEllipse()` are declared in `rhino3dm.d.ts` with **no
 * parameter**, and the shipped binding takes one. Called bare, the tolerance
 * arrives as `undefined` across the WASM boundary and **every single-span
 * RATIONAL Bézier answers `isArc() === true`** — whatever shape it actually is.
 *
 * ⚠⚠ **Measured, on a degree-3 rational Bézier with control net
 * `(0,0) (2,9) (7,-4) (11,3)` and weights `1, 2.5, 0.4, 1`:** `isArc()` bare
 * returns true and `tryGetArc()` hands back a circle of radius **5.729** — while
 * the curve's own sampled distance from that centre runs **3.19 to 6.47**. A 57%
 * error, drawn as a clean arc, with **nothing in any loss channel**, because as
 * far as the reader was concerned openNURBS said it was an arc.
 *
 * ⚠ **Non-rational curves and multi-span rational ones are unaffected** — only
 * the single-span rational case trips it, which is exactly the case the 3DM
 * authoring application writes for conic segments, fillets and trimmed curves.
 *
 * ⚠ **The six sample models were CHECKED and none of their 7 curve objects
 * classify differently either way**, so this is a latent defect rather than an
 * observed corruption of those files. It is fixed because the path is ordinary,
 * not because the corpus caught it.
 *
 * ⚠⚠ **TIGHT ON PURPOSE, and the asymmetry is the reason.** A genuine arc
 * rejected here falls through to the NURBS branch, which represents it
 * **exactly** — nothing is lost. A non-arc accepted here becomes a circle of the
 * wrong radius, which cannot be recovered. So the direction that costs nothing
 * is the one to err in. 1e-6 rejects the errors above by six orders of magnitude
 * and still admits a genuine conic built from floating-point weights.
 */
const CLASSIFY_TOLERANCE = 1e-6;

/**
 * ⚠ **A4.** Z is dropped here and nowhere else, so the count is one place.
 *
 * ⛔ **A7.** `k` is the unit conversion and is NOT optional: every coordinate a
 * curve or point emits passes through here, and a default of 1 is exactly the
 * silent file-units answer A7 replaced.
 */
const xy = (p: readonly number[] | undefined, k: number): Point => ({
  x: (p?.[0] ?? 0) * k,
  y: (p?.[1] ?? 0) * k,
});
const isFlat = (p: readonly number[] | undefined): boolean => Math.abs(p?.[2] ?? 0) < FLAT;

const note = (m: Map<string, number>, what: string): void => {
  m.set(what, (m.get(what) ?? 0) + 1);
};

/**
 * ⚠⚠ **A2 — openNURBS gives the REDUCED knot vector.**
 *
 * `degree + n - 1` knots where the standard form has `degree + n + 1`, so the
 * first and last are duplicated to expand it. **A wrong guess here does not
 * fail** — it bends every spline near its ends, which is the shape of error a
 * drafter notices last and trusts most.
 */
function expandKnots(raw: number[], degree: number, controls: number): number[] {
  const want = degree + controls + 1;
  if (raw.length === want) return raw; // already standard
  if (raw.length === want - 2 && raw.length > 0) {
    return [raw[0]!, ...raw, raw[raw.length - 1]!];
  }
  return raw;
}

/**
 * One 3DM curve as the Draft entity that means the same thing.
 *
 * ⚠⚠ **A1 — THE ORDER OF THESE TESTS IS THE DECISION.** They are not disjoint:
 * a line answers `isPolyline()` true and a circle answers `isArc()` true. Asking
 * `isPolyline` first would turn every straight line into a two-point polyline,
 * and asking `isArc` before `isCircle` would turn every circle into a full-turn
 * arc. Both still draw correctly and neither is the entity the drafter had.
 */
function curveOf(
  g: ThreeDmGeometry,
  id: EntityId,
  layer: string,
  onApproximated: () => void,
  /** A7's unit conversion — see `xy`. */
  k: number,
): Entity | null {
  if (g.isLinear?.(CLASSIFY_TOLERANCE)) {
    if (!isFlat(g.pointAtStart) || !isFlat(g.pointAtEnd)) onApproximated();
    return makeLine(id, xy(g.pointAtStart, k), xy(g.pointAtEnd, k), layer);
  }

  if (g.isCircle?.(CLASSIFY_TOLERANCE) || g.isArc?.(CLASSIFY_TOLERANCE)) {
    const arc = g.tryGetArc?.(CLASSIFY_TOLERANCE);
    if (arc) {
      // ⚠ A4: an arc whose plane is not the world XY cannot be a planar arc
      // here. It is flattened rather than refused, and counted.
      const z = arc.plane?.zAxis;
      const upright = !z || Math.abs(Math.abs(z[2] ?? 1) - 1) < 1e-6;
      if (!upright || !isFlat(arc.center)) onApproximated();
      const c = xy(arc.center, k);
      // ⚠ The radius is a length and converts with the centre (A7).
      if (g.isCircle?.(CLASSIFY_TOLERANCE)) return makeCircle(id, c, arc.radius * k, layer);
      /**
       * ⚠ Angles are taken from the arc's START and END POINTS rather than from
       * its `startAngle`/`endAngle`, which are stated in the arc's own plane. On
       * a plane this reader has just flattened, those two disagree — and the
       * points are what a drafter can see.
       */
      const s = xy(arc.startPoint, k);
      const e = xy(arc.endPoint, k);
      return makeArc(
        id,
        {
          center: c,
          radius: arc.radius * k,
          startAngle: Math.atan2(s.y - c.y, s.x - c.x),
          endAngle: Math.atan2(e.y - c.y, e.x - c.x),
        },
        layer,
      );
    }
  }

  if (g.isPolyline?.()) {
    const pl = g.tryGetPolyline?.();
    if (pl && pl.count >= 2) {
      const pts: Point[] = [];
      let flat = true;
      for (let i = 0; i < pl.count; i++) {
        const raw = pl.get(i);
        if (!isFlat(raw)) flat = false;
        pts.push(xy(raw, k));
      }
      if (!flat) onApproximated();
      /**
       * ⚠ A closed polyline repeats its first point as its last; Draft's
       * `closed` flag carries that instead, so the duplicate is dropped. Keeping
       * it puts a zero-length segment in every closed shape from every 3DM
       * model — invisible, selectable, and wrong at every vertex count.
       */
      const closed =
        pts.length > 2 &&
        Math.abs(pts[0]!.x - pts[pts.length - 1]!.x) < FLAT &&
        Math.abs(pts[0]!.y - pts[pts.length - 1]!.y) < FLAT;
      const use = closed ? pts.slice(0, -1) : pts;
      return makePolyline(id, use.map((p) => ({ ...p, bulge: 0 })), closed, layer);
    }
  }

  const bulged = bulgedPolylineOf(g, id, layer, onApproximated, k);
  if (bulged) return bulged;

  const n = g.toNurbsCurve?.();
  if (n) {
    const cps = n.points();
    const kts = n.knots();
    if (!cps || !kts || cps.count < 2) return null;
    const controls: Point[] = [];
    const weights: number[] = [];
    let flat = true;
    let rational = false;
    for (let i = 0; i < cps.count; i++) {
      // ⚠⚠ A3: openNURBS stores control points WEIGHTED — `[wx, wy, wz, w]`,
      // not `[x, y, z, w]` — so a rational control point must be DIVIDED by its
      // weight to become the point it names. Measured on the 3DM authoring
      // application's own `v7_my_curves.3dm`, whose circle lies flat at
      // z = -1.5: its four w = 0.7071 control points read z = -1.0607 until
      // divided, and sit at four DIFFERENT distances from a centre they must be
      // equidistant from.
      // See `threeDmRealModels.test.ts`.
      const cp = cps.get(i);
      const w = cp[3] ?? 1;
      const p = w === 1 || w === 0 ? cp : [cp[0]! / w, cp[1]! / w, (cp[2] ?? 0) / w];
      if (!isFlat(p)) flat = false;
      // ⚠ Positions convert (A7); the weight beside it is dimensionless and
      // does not, and neither do the knots below — parameter space.
      controls.push(xy(p, k));
      weights.push(w);
      if (Math.abs(w - 1) > 1e-12) rational = true;
    }
    if (!flat) onApproximated();
    const knots: number[] = [];
    for (let i = 0; i < kts.count; i++) knots.push(kts.get(i));
    const nurbs: SplineNurbs = {
      degree: n.degree,
      controls,
      knots: expandKnots(knots, n.degree, controls.length),
      ...(rational ? { weights } : {}),
    };
    /**
     * ⚠⚠ **`points` IS THE SAMPLED POLYLINE, NOT THE CONTROL NET**, and
     * `makeSpline`'s own comment is why: nothing reads it when `nurbs` is set,
     * but *"anything reading the stored JSON without knowing about `nurbs` gets
     * a curve rather than an empty one"*. **The control net is not that curve**
     * — it does not pass through its own points — so putting it there would
     * hand an older reader a visibly wrong shape while looking like a courtesy.
     */
    return makeSpline(
      id,
      { points: sampleCurve(g, controls, k), closed: g.isClosed === true },
      layer,
      nurbs,
    );
  }
  return null;
}

/**
 * How deep a `PolyCurve` may nest before it is treated as something else.
 *
 * ⚠ **`explode()` does NOT flatten** — measured: a `PolyCurve` holding a
 * `PolyCurve` explodes to two segments, the first of which still has its own
 * `explode`. Draft's writer never nests, and an authored model may; the walk below
 * recurses and this is what stops a malformed archive hanging the reader, on
 * `layer.ts:MAX_DEPTH`'s reasoning.
 */
const MAX_POLYCURVE_DEPTH = 8;

/** A `PolyCurve`'s segments with any nesting removed, or null. */
function flatSegments(g: ThreeDmGeometry, depth: number): ThreeDmGeometry[] | null {
  const segments = g.explode?.();
  if (!segments || !segments.length) return null;
  const out: ThreeDmGeometry[] = [];
  for (const s of segments) {
    if (typeof s.explode !== "function") {
      out.push(s);
      continue;
    }
    if (depth >= MAX_POLYCURVE_DEPTH) return null;
    const inner = flatSegments(s, depth + 1);
    if (!inner) return null;
    out.push(...inner);
  }
  return out;
}

/**
 * ⛔⛔ **A `PolyCurve` AS THE POLYLINE IT IS — THE BRANCH WHOSE ABSENCE TURNED
 * EVERY BULGED POLYLINE DRAFT WROTE INTO A SPLINE.**
 *
 * `threeDmExport.ts` writes a polyline with any bulge as a `PolyCurve` of line
 * and arc segments, exactly and deliberately: §5.2's bulge IS a circular arc and
 * this format can hold one. Coming back there was no branch for it, so the curve
 * fell through to `toNurbsCurve` and a rounded rectangle returned as a degree-2
 * rational spline of 13 control points. **Measured: the SHAPE was preserved to
 * 5.3e-5 — this was never a loss of geometry.** What was lost is the entity kind
 * and the bulges as values a drafter can type.
 *
 * ⚠ **It is a REAL branch for the 3DM authoring application's own files too**,
 * not merely the inverse of Draft's writer: a `PolyCurve` is what that
 * application produces from `Join` on a mix of lines and arcs, and that is a
 * fillet outline drawn there.
 *
 * ## ⚠⚠ WHERE IT SITS IN A1'S ORDER, AND WHY IT IS LAST BUT ONE
 *
 * A `PolyCurve` of nothing but lines answers `isPolyline()` **true** and
 * `tryGetPolyline()` with its points — measured — so the branch above already
 * takes it and hands back a zero-bulge polyline, which is right. A `PolyCurve`
 * of one arc answers `isArc()` and becomes an arc. **So this only ever sees the
 * mixture**, which is the case nothing else claims.
 *
 * ## ⚠ WHAT IT REFUSES, AND WHY REFUSING COSTS NOTHING
 *
 * A gap between segments, a segment that is neither line nor arc, a segment
 * whose ends coincide (a whole circle — no bulge names one), a nesting deeper
 * than the cap. Every one of those falls through to the NURBS branch, **which
 * represents the curve exactly**. So the safe direction is to refuse, and a
 * wrong bulge — a segment silently straightened, a circle collapsed to a
 * zero-length span — is the one that cannot be recovered. That is `A1`'s
 * asymmetry and `CLASSIFY_TOLERANCE`'s, applied once more.
 */
function bulgedPolylineOf(
  g: ThreeDmGeometry,
  id: EntityId,
  layer: string,
  onApproximated: () => void,
  /** A7's unit conversion. ⚠ A bulge is a RATIO and does not take it. */
  k: number,
): Entity | null {
  /**
   * ⚠ A Draft polyline's spans meet. A gap closed silently here would move an
   * edge the drafter never drew.
   *
   * ⚠⚠ **UNTESTED, AND SAID SO RATHER THAN IMPLIED.** No fixture in
   * `threeDmLayers.test.ts` can make this fire: measured, `appendLine` and
   * `appendArc` CLOSE gaps by moving what is already there — two lines appended
   * as `(0,0)→(10,0)` and `(11,5)→(20,5)` explode as `(0,0)→(10,0)` and
   * `(10,0)→(20,5)`, and `hasGap` reads false. So this guard is reachable only
   * from a `PolyCurve` that arrives inside an archive some other application
   * wrote, which is exactly the case no instrument on this machine can produce.
   * A mutation removing it survives; that is a fact about the fixtures, not
   * evidence the property is never true.
   */
  if (g.hasGap) return null;
  const segments = flatSegments(g, 0);
  if (!segments) return null;

  const vertices: { x: number; y: number; bulge: number }[] = [];
  let flat = true;
  let end: Point | null = null;
  for (const s of segments) {
    const rawStart = s.pointAtStart;
    const rawEnd = s.pointAtEnd;
    if (!rawStart || !rawEnd) return null;
    if (!isFlat(rawStart) || !isFlat(rawEnd)) flat = false;
    const a = xy(rawStart, k);
    end = xy(rawEnd, k);
    if (s.isLinear?.(CLASSIFY_TOLERANCE)) {
      vertices.push({ ...a, bulge: 0 });
      continue;
    }
    if (!s.isArc?.(CLASSIFY_TOLERANCE)) return null;
    // A segment that returns to its own start is a full circle. A bulge is
    // `tan(sweep/4)` and a full turn has no finite one, and three points two of
    // which coincide name no circle at all — so it is refused rather than
    // collapsed into a zero-length span.
    if (Math.abs(a.x - end.x) < FLAT && Math.abs(a.y - end.y) < FLAT) return null;
    const d = s.domain;
    if (!s.pointAt || !d || d.length < 2) return null;
    /**
     * ⚠⚠ **`bulgeFrom3Points`, NOT `arcToBulge`, and the difference is an
     * argument that can be wrong.** `arcToBulge` takes a `ccw` flag the caller
     * has to derive from the arc's stored direction — and this reader has just
     * flattened the arc's plane, which is where that direction lived. The
     * three-point form reads the orientation out of the cross product of points
     * taken FROM THE CURVE, so there is no flag to get backwards. §5.2's own
     * PLINE command uses it for the same reason.
     */
    vertices.push({ ...a, bulge: bulgeFrom3Points(a, xy(s.pointAt((d[0]! + d[1]!) / 2), k), end) });
  }
  if (!end || vertices.length < 1) return null;

  const first = vertices[0]!;
  const closed =
    g.isClosed === true && Math.abs(first.x - end.x) < FLAT && Math.abs(first.y - end.y) < FLAT;
  // ⚠ An open run needs its final point as a vertex; a closed one already has
  // it as vertex 0, and repeating it would put a zero-length span in every
  // closed shape — the same rule the `isPolyline` branch above states.
  if (!closed) vertices.push({ ...end, bulge: 0 });
  if (vertices.length < 2) return null;
  if (!flat) onApproximated();
  return makePolyline(id, vertices, closed, layer);
}

/** How many points the forward-compatibility polyline gets. */
const CURVE_SAMPLES = 64;

/**
 * The curve as points, for `SplineEntity.points`.
 *
 * ⚠ Falls back to the control net when the curve cannot be evaluated. That is
 * the wrong shape, and it is better than an empty one — but it is only ever read
 * by something that does not understand `nurbs`, which is why the fallback is
 * acceptable here and would not be anywhere else.
 */
function sampleCurve(g: ThreeDmGeometry, controls: Point[], k: number): Point[] {
  const d = g.domain;
  if (!g.pointAt || !d || d.length < 2) return controls;
  const out: Point[] = [];
  for (let i = 0; i <= CURVE_SAMPLES; i++) {
    out.push(xy(g.pointAt(d[0]! + ((d[1]! - d[0]!) * i) / CURVE_SAMPLES), k));
  }
  return out;
}

/**
 * A `Mesh` object as Draft's flat arrays, converted by `k` (A7).
 *
 * ⚠ **A quad is split a-b-c / a-c-d**, the rule `threeDmBrep.ts`'s
 * `storedMesh` applies to the mesh a Brep face carries — one rule for the two
 * places a `.3dm` hands Draft a quad. The 3DM authoring application draws a
 * quad as two triangles too, so the split is a choice rather than a loss, and
 * is not reported.
 *
 * ⚠⚠ **A face naming a vertex the mesh does not have is DROPPED and counted**,
 * never read: `verts[3 * 99]` is `undefined`, and an `undefined` coordinate
 * reaches the kernel as NaN.
 */
function meshOf(
  g: ThreeDmGeometry,
  k: number,
): { verts: number[]; tris: number[]; badFaces: number; extras: boolean } {
  const vs = g.vertices?.();
  const fs = g.faces?.();
  const verts: number[] = [];
  const tris: number[] = [];
  let badFaces = 0;
  const n = vs?.count ?? 0;
  for (let i = 0; i < n; i++) {
    const p = vs!.point3dAt ? vs!.point3dAt(i) : vs!.get(i);
    verts.push((p[0] ?? 0) * k, (p[1] ?? 0) * k, (p[2] ?? 0) * k);
  }
  const ok = (i: number | undefined): i is number => Number.isInteger(i) && i! >= 0 && i! < n;
  for (let i = 0; i < (fs?.count ?? 0); i++) {
    const [a, b, c, d] = fs!.get(i);
    const quad = d !== undefined && d !== c;
    if (!ok(a) || !ok(b) || !ok(c) || (quad && !ok(d))) {
      badFaces++;
      continue;
    }
    tris.push(a, b, c);
    if (quad) tris.push(a, c, d!);
  }
  const extras =
    (g.normals?.().count ?? 0) > 0 ||
    (g.vertexColors?.().count ?? 0) > 0 ||
    (g.textureCoordinates?.().count ?? 0) > 0;
  return { verts, tris, badFaces, extras };
}

/** The GUID openNURBS gives a top-level layer's `parentLayerId` — measured. */
const NIL_ID = "00000000-0000-0000-0000-000000000000";

/**
 * A 3DM layer colour as Draft's, which holds a TRUE colour — so no index
 * colour is chosen and nothing is approximated.
 *
 * ⚠⚠ **BLACK BECOMES `BY_BACKGROUND`, the inverse of the writer's rule.**
 * `threeDmExport.ts`'s `colorOf` writes Draft's `ByBackground` as black because
 * the 3DM authoring application's viewport is light and black is what reads
 * against it — and black is that application's DEFAULT layer colour: five of
 * the six sample models have only black layers. A literal `#000000` would be
 * invisible on Draft's dark model canvas while plotting the same as
 * `ByBackground` does, so the sentinel is the colour that looks on both
 * surfaces the way it looked to the drafter. A layer with no readable colour
 * takes it too, as an uncoloured DXF or DWG layer does.
 *
 * ⚠ Alpha is not read. `a` is 255 on every layer of every sample model, and a
 * 3DM layer's transparency is not its colour's alpha.
 */
export function threeDmLayerColor(
  c: { r?: number; g?: number; b?: number } | null | undefined,
): string {
  const ch = (v: number | undefined): number | null =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(255, Math.max(0, Math.round(v))) : null;
  const rgb = [ch(c?.r), ch(c?.g), ch(c?.b)];
  if (rgb.some((v) => v === null)) return BY_BACKGROUND;
  if (rgb.every((v) => v === 0)) return BY_BACKGROUND;
  return "#" + rgb.map((v) => v!.toString(16).padStart(2, "0")).join("");
}

/** What `readThreeDmLayers` hands `importThreeDm`. */
interface ThreeDmLayerRead {
  layers: Layer[];
  losses: Map<string, number>;
  linetypeUndefined: number;
  /**
   * Layers naming a material the table could not supply — an index past its
   * end, or a slot the binding would not hand over — `materialLosses`'
   * `layerMaterialMissing`.
   */
  materialMissing: number;
}

/**
 * The 3DM layer table as Draft layers, one per record and in the file's order,
 * so `layerIndex` still indexes it (A5).
 *
 * What each field becomes:
 *
 * - **colour** — `threeDmLayerColor`.
 * - **visible → `on`, locked → `locked`.** 3DM has no frozen state, so nothing
 *   arrives frozen; the writer's frozen layer comes back merely off, which is
 *   the loss its `layerFrozen` sentence already names.
 * - **`plotWeight`** → `lineweight` when positive. `0` is the 3DM "default pen"
 *   and becomes Draft's default; `-1` is "do not print" and becomes `plot: false`.
 * - **`linetypeIndex`** → the linetype's NAME, which is what a Draft layer
 *   stores. `-1` is Continuous. A name Draft does not define is kept, draws
 *   solid, and is counted in `linetypeUndefined`. ⚠ A name Draft DOES define
 *   draws with Draft's pattern, not the file's — DXF's rule for the same names.
 * - **`parentLayerId`** → §7.1's `parent`.
 * - **`renderMaterialIndex`** → `material`, the id of that slot of the
 *   material table (`materialAt`) — the material every object on the layer
 *   whose source is `MaterialFromLayer` takes, which is what a Draft layer's
 *   material is (`Layer.material`). `-1` is the library's "no material
 *   assigned" and lands ABSENT, DXF's `Global`. ⛔ Until fix/076 (2026-10-20)
 *   this was counted as `layerMaterial` and dropped, though Draft layers have
 *   held a material since 0.6.6. An index the table cannot supply is counted
 *   (`materialMissing`) and the layer arrives with none.
 *
 * ## ⛔⛔ A CHILD OF A HIDDEN OR LOCKED PARENT
 *
 * The 3DM authoring application hides every child of a hidden parent and locks
 * every child of a locked one, and keeps each child's OWN setting as its
 * PERSISTENT visibility and locking — what it returns to when the parent comes
 * back. §7.1's hierarchy is the same rule (a layer is on only if every ancestor
 * is, locked if any is), so the faithful mapping is to carry the parent and
 * give each child its own setting:
 *
 * - **with no hidden ancestor, `on` is `visible`**;
 * - **under a hidden ancestor, `on` is `getPersistentVisibility()`**, and the
 *   hierarchy hides it. Reading `visible` there would be right on arrival and
 *   wrong the moment the drafter turned the parent back on, if the file stored
 *   the propagated state.
 *
 * Locking is the same with `getPersistentLocking()`. ⚠ Measured on the 3DM
 * library 8.32.2: a child written `visible: false` with persistent visibility
 * `true` reads back `visible: true` — the archive stores the child's own
 * setting — so both readings agree on what the library writes. The persistent
 * call is what holds if a file stores the propagated state instead. Either
 * way, nothing on a child of a hidden parent draws, which is what the drafter
 * saw.
 *
 * ## ⚠ NAMES
 *
 * `name` is the LEAF, and leaves repeat in a nested model — `Doors` under each
 * floor. The name is the id in Draft, so two leaves would merge into one layer
 * and carry one parent. **A leaf shared by two layers of the file (ignoring
 * case) is replaced on each of them by its full `::`-joined path**, the 3DM
 * authoring application's own spelling of it; every other layer keeps its
 * leaf, which is what the drafter saw in its layer list. Names are trimmed
 * here, as `makeLayer` trims an id, so an object's layer and the layer agree.
 *
 * ## ⚠ WHAT IS NOT READ
 *
 * Plot colour (counted under `plotColor` when it differs from the display
 * colour), per-viewport overrides, the IGES level and the expanded state.
 */
function readThreeDmLayers(
  file: ThreeDmFile,
  /** The material table by INDEX, read first — `importThreeDm`'s `materialAt`. */
  materialAt: readonly (Material | undefined)[],
): ThreeDmLayerRead {
  const table = file.layers();
  const records: (ThreeDmLayer | null)[] = [];
  for (let i = 0; i < table.count; i++) records.push(table.get(i));

  const leaf = (i: number): string => records[i]?.name?.trim() || `Layer${i}`;
  const indexById = new Map<string, number>();
  records.forEach((r, i) => {
    if (r?.id && r.id !== NIL_ID) indexById.set(r.id.toLowerCase(), i);
  });
  const parentOf = (i: number): number | undefined => {
    const p = records[i]?.parentLayerId;
    if (!p || p === NIL_ID) return undefined;
    const j = indexById.get(p.toLowerCase());
    return j === i ? undefined : j;
  };
  /** Ancestors, nearest first. ⚠ Seen-set guarded: a file can hold a cycle. */
  const ancestors = (i: number): number[] => {
    const out: number[] = [];
    const seen = new Set([i]);
    for (let j = parentOf(i); j !== undefined && !seen.has(j); j = parentOf(j)) {
      out.push(j);
      seen.add(j);
    }
    return out;
  };

  const leafUses = new Map<string, number>();
  for (let i = 0; i < records.length; i++) {
    const k = leaf(i).toLowerCase();
    leafUses.set(k, (leafUses.get(k) ?? 0) + 1);
  }
  const taken = new Set<string>();
  const ids: string[] = [];
  for (let i = 0; i < records.length; i++) {
    const base =
      (leafUses.get(leaf(i).toLowerCase()) ?? 0) > 1
        ? [...ancestors(i).reverse(), i].map(leaf).join("::")
        : leaf(i);
    // ⚠ Only a malformed table reaches the suffix: siblings are unique there.
    let id = base;
    for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${base} (${n})`;
    taken.add(id.toLowerCase());
    ids.push(id);
  }

  const linetypes = file.linetypes?.();
  const undefinedLinetypes = new Set<string>();
  const losses = new Map<string, number>();
  let materialMissing = 0;
  const layers: Layer[] = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const up = ancestors(i).map((j) => records[j]);
    const underHidden = up.some((a) => a?.visible === false);
    const underLocked = up.some((a) => a?.locked === true);
    const on = underHidden
      ? (r?.getPersistentVisibility?.() ?? r?.visible ?? true)
      : (r?.visible ?? true);
    const locked = underLocked
      ? (r?.getPersistentLocking?.() ?? r?.locked ?? false)
      : (r?.locked ?? false);

    const w = r?.plotWeight;
    const weighed = typeof w === "number" && Number.isFinite(w);
    const plot = !(weighed && w < 0);
    const lineweight = weighed && w > 0 ? w : DEFAULT_LINEWEIGHT;

    let linetype = "Continuous";
    const li = r?.linetypeIndex ?? -1;
    if (Number.isInteger(li) && li >= 0 && li < (linetypes?.count ?? 0)) {
      const lt = linetypes!.get(li);
      const name = lt?.name?.trim();
      if (name) {
        linetype = name;
        if (!linetypeByName(name) && (lt?.segmentCount ?? 2) > 1) {
          undefinedLinetypes.add(name.toLowerCase());
        }
      }
    }

    const pc = r?.plotColor;
    const c = r?.color;
    if (pc && c && (pc.r !== c.r || pc.g !== c.g || pc.b !== c.b)) note(losses, "plotColor");
    const mi = r?.renderMaterialIndex ?? -1;
    const material = Number.isInteger(mi) && mi >= 0 ? materialAt[mi] : undefined;
    if (Number.isInteger(mi) && mi >= 0 && !material) materialMissing++;

    const p = parentOf(i);
    layers.push({
      ...makeLayer(ids[i]!, threeDmLayerColor(c)),
      on,
      locked,
      lineweight,
      linetype,
      plot,
      ...(p !== undefined ? { parent: ids[p]! } : {}),
      ...(material ? { material: material.id } : {}),
    });
  }
  return { layers, losses, linetypeUndefined: undefinedLinetypes.size, materialMissing };
}

/**
 * Read a `.3dm`.
 *
 * ⚠ The 3DM library is INJECTED for `pdfImport.ts`'s reason: it is a 2.66 MB
 * WebAssembly binary and must stay behind a dynamic `import()`, so nothing that
 * reaches the app graph may name it. `threeDmLoader.ts` is the only module that
 * does, and `lazyDeps.test.ts` is what holds that.
 */
export function importThreeDm(
  bytes: Uint8Array,
  nextId: () => EntityId,
  threeDm: ThreeDmLike,
  /** The file's path, which a placed body carries so a report can name it. */
  path: string,
  /**
   * ⛔ **The DRAWING's base unit, which everything this reader emits is
   * converted into — A7.** Required, and deliberately without a default: the
   * default was the defect. A millimetre model in the default inch drawing
   * arrived 25.4× too big because nothing asked. `unitless` keeps the file's
   * own numbers, and says so.
   */
  drawingUnit: BaseUnit,
): ThreeDmImportResult {
  const result: ThreeDmImportResult = {
    entities: [],
    layers: [],
    layerLosses: new Map(),
    linetypeUndefined: 0,
    unsupported: new Map(),
    skipped: new Map(),
    approximated: 0,
    materials: [],
    materialLosses: new Map(),
    breps: {
      placed: 0,
      faces: 0,
      fromFileMesh: 0,
      fileMeshDeviation: 0,
      facesOverTolerance: 0,
      turnedOutward: 0,
      planFromEdges: 0,
      refused: new Map(),
    },
    units: { file: null, mmPerUnit: null, drawingUnit, factor: 1, converted: false },
    meshes: { placed: 0, triangles: 0, open: 0, openEdges: 0, extras: 0 },
  };

  const file = threeDm.File3dm.fromByteArray(bytes);
  if (!file) {
    note(result.skipped, "file");
    return result;
  }
  const units = unitsOf(file, threeDm, drawingUnit);
  result.units = units;
  /** ⛔ A7 — ONE factor, applied to everything placed below. */
  const k = units.factor;

  /**
   * ⚠ The material table, by INDEX — which is how an object's attributes name
   * one. Read whole, before any object, for the layer table's reason below.
   *
   * ⚠ A material the binding will not hand over keeps its slot as `undefined`
   * so the indexes after it still line up, and is counted where every
   * unreadable record here is: `skipped`.
   */
  const materialAt: (Material | undefined)[] = [];
  const mats = file.materials?.();
  for (let i = 0; i < (mats?.count ?? 0); i++) {
    const m = mats!.get(i);
    if (!m) {
      materialAt.push(undefined);
      note(result.skipped, "material");
      continue;
    }
    const { material, loss } = readThreeDmMaterial(m, threeDm.TextureType ?? {});
    materialAt.push(material);
    result.materials.push(material);
    if (loss.renderContent) note(result.materialLosses, "renderContent");
    for (let t = 0; t < loss.textures; t++) note(result.materialLosses, "textureMapping");
  }

  // ⚠ A5: layers are addressed by INDEX from each object's attributes.
  const layerRead = readThreeDmLayers(file, materialAt);
  result.layers = layerRead.layers;
  result.layerLosses = layerRead.losses;
  result.linetypeUndefined = layerRead.linetypeUndefined;
  for (let i = 0; i < layerRead.materialMissing; i++) note(result.materialLosses, "layerMaterialMissing");
  /** Draft's layer id for each index of the file's table. */
  const names = result.layers.map((l) => l.id);

  /** The format's own name for a type, so a report says what the drafter's model has. */
  const nameOf = (t: number): string =>
    Object.keys(threeDm.ObjectType).find((k) => threeDm.ObjectType[k] === t) ?? `type ${t}`;

  const brepTolerance = brepToleranceOf(file, threeDm);
  /**
   * The object as a Brep, when it is one or the binding can make it one.
   *
   * ⚠ An `Extrusion` is the 3DM authoring application's lightweight form of a
   * box, a cylinder or an extruded curve — what those commands make by default —
   * and `toBrep` is the same body with its caps. A single `Surface` is an
   * untrimmed one-face Brep.
   * Neither is approximated by the conversion; both are the same geometry
   * restated.
   */
  const brepOf = (g: ThreeDmGeometry): ThreeDmBrep | null => {
    if (g.objectType === threeDm.ObjectType.Brep) return g as unknown as ThreeDmBrep;
    if (g.objectType === threeDm.ObjectType.Extrusion) return g.toBrep?.(true) ?? null;
    if (g.objectType === threeDm.ObjectType.Surface) return threeDm.Brep?.createFromSurface?.(g) ?? null;
    return null;
  };

  const objects = file.objects();
  for (let i = 0; i < objects.count; i++) {
    const object = objects.get(i);
    const g = object.geometry();
    if (!g) {
      note(result.skipped, "object");
      continue;
    }
    const attrs = object.attributes();
    const layer = names[attrs?.layerIndex ?? 0] ?? "0";
    /**
     * This object's OWN material, or none. ⚠ Only `MaterialFromObject` (1)
     * names one: from-layer is Draft's absent-means-by-layer, and from-parent
     * applies to members of a block this reader does not expand (A6).
     */
    const fromObject = attrs?.materialSource?.value === 1;
    const own = fromObject ? materialAt[attrs.materialIndex ?? -1] : undefined;
    /**
     * ⚠ **From the object, with NO material it can name** — index `-1`, the
     * library's default material, or a slot it would not hand over — **on a
     * layer that HAS one** (fix/076). The authoring application draws the
     * default; a Draft object has no "default" of its own, only ByLayer, so it
     * arrives with its layer's material. Counted once per object, and only when
     * it lands, so the count is of objects the drafter has.
     */
    let defaultOnLayer = fromObject && !own && result.layers[attrs?.layerIndex ?? 0]?.material !== undefined;
    const withMaterial = (e: Entity): Entity => {
      if (own) return { ...e, material: own.id };
      if (defaultOnLayer) {
        note(result.materialLosses, "objectDefaultMaterial");
        defaultOnLayer = false;
      }
      return e;
    };

    if (g.objectType === threeDm.ObjectType.Curve) {
      const entity = curveOf(g, nextId(), layer, () => void result.approximated++, k);
      if (entity) result.entities.push(withMaterial(entity));
      else note(result.skipped, "curve");
      continue;
    }

    /**
     * ⛔⛔ **A POINT, WHICH `threeDmExport.ts` WRITES AND THIS READER USED TO
     * THROW AWAY.**
     *
     * §5.7 is a Draft entity and `addPoint` is in the writer's switch, so a
     * drafter's point went out into the `.3dm` correctly and came back as a line
     * in the loss report saying *"Point × n — not supported"*. **Measured before
     * the fix: one point in, one `Point` object in the file (confirmed by
     * the 3DM library reading Draft's own bytes), zero entities out.**
     *
     * ⚠ **A writer and a reader disagreeing about a type is invisible to both
     * halves' own suites** — the export tests assert the object was written and
     * the import tests never had a point to read, because no file in the sample
     * corpus contains one. It took reading Draft's OUTPUT with the 3DM library
     * and comparing the two inventories.
     *
     * ⚠ **A4 applies here exactly as it does to curves**: a point off the world
     * plane is flattened and counted. `PointSet` and `PointCloud` are DIFFERENT
     * object types and stay in `unsupported` — this branch is the single point
     * only.
     */
    if (g.objectType === threeDm.ObjectType.Point) {
      const loc = g.location;
      if (!loc) {
        note(result.skipped, "point");
        continue;
      }
      if (!isFlat(loc)) result.approximated++;
      result.entities.push(withMaterial(makePoint(nextId(), xy(loc, k), layer)));
      continue;
    }

    /**
     * ⛔⛔ **A MESH — WHICH `3DMOUT` WRITES FOR EVERY SOLID, AND WHICH THIS
     * READER REFUSED UNTIL 2026-09-23.** So Draft could not read back its own
     * export: a drawing of solids made the round trip and came home as
     * *"Not imported: Mesh (6)"* and an empty canvas (D5).
     *
     * ⚠ It becomes what an STL or OBJ body becomes — `meshEntitiesFor`, the
     * same `imported` solid, `closed` DERIVED by the same exact weld
     * (`openEdgesOf`) — because a 3DM `Mesh` makes no more claim than they do:
     * `ON_Mesh::IsClosed` is computed from topology, not stored.
     */
    if (g.objectType === threeDm.ObjectType.Mesh) {
      const read = meshOf(g, k);
      if (read.badFaces) {
        result.skipped.set("MeshFace", (result.skipped.get("MeshFace") ?? 0) + read.badFaces);
      }
      if (!read.tris.length) {
        note(result.skipped, "Mesh");
        continue;
      }
      const mesh = { verts: read.verts, tris: read.tris };
      const openEdges = openEdgesOf(mesh);
      const [solid] = meshEntitiesFor(
        [{ name: attrs?.name ?? "", mesh, triangles: read.tris.length / 3, closed: openEdges === 0 }],
        path,
        nextId,
        layer,
      );
      result.entities.push(withMaterial(solid!));
      result.meshes.placed++;
      result.meshes.triangles += read.tris.length / 3;
      if (openEdges) {
        result.meshes.open++;
        result.meshes.openEdges += openEdges;
      }
      if (read.extras) result.meshes.extras++;
      continue;
    }

    /**
     * ⛔⛔ **A BREP — and an extrusion or a single surface, as the Brep the
     * binding makes of it. EVERY ONE OF THESE WAS REFUSED until 2026-09-23.**
     *
     * The comment below this branch said it: *a real authored model is mostly
     * the things in this branch*. `v6_rhino_logo.3dm` (the 3DM library's logo
     * sample) is six Breps and nothing else, and it arrived as an empty drawing
     * and `Not imported: Brep (6)`.
     */
    const brep = brepOf(g);
    if (brep) {
      const what = nameOf(g.objectType);
      const read = readBrep(brep, threeDm.MeshType?.Any, brepTolerance);
      if (!read.ok) {
        const byType = result.breps.refused.get(read.refusal) ?? new Map<string, number>();
        note(byType, what);
        result.breps.refused.set(read.refusal, byType);
        continue;
      }
      /**
       * ⚠⚠ **Converted AFTER the read, whole** — faces, exact surfaces, rings,
       * mesh and the measured deviation together (A7). The read itself stays in
       * the file's frame, where its tolerances were stated; scaling only some of
       * it is the defect `stepSurfaces.ts` records twice, a body whose mesh and
       * surfaces disagree about where it is.
       */
      const body = scaleBrepRead(read.value, k);
      const name = attrs?.name ?? "";
      result.breps.placed++;
      result.breps.faces += body.faces.length;
      result.breps.facesOverTolerance += body.facesOverTolerance;
      if (body.turnedOutward) result.breps.turnedOutward++;
      if (body.route === "fileMesh") {
        result.breps.fromFileMesh++;
        result.breps.fileMeshDeviation = Math.max(result.breps.fileMeshDeviation, body.worstDeviation);
      }
      /**
       * ⚠⚠ **`closed` is the FILE's claim** — `ON_Brep::IsSolid` — read, not
       * inferred from the mesh, on `stepSurfaces.ts`'s rule: a sheet handed to
       * `SolidEntity` would be a solid with no inside, and every question about
       * its volume would get a number instead of a refusal.
       */
      if (!body.closed) {
        const surface: SurfaceEntity = {
          id: nextId(),
          layerId: layer,
          ...DEFAULT_APPEARANCE,
          type: "surface",
          at: { x: 0, y: 0 },
          rotation: 0,
          faces: body.faces,
          file: path,
          name,
        };
        result.entities.push(withMaterial(surface));
        continue;
      }
      /**
       * ⚠⚠ The plan outline is projected by the manifold kernel, which the
       * import row loads BEFORE reading — the STEP row's rule, and for its
       * reason: a body read while it loads gets no outline and draws NOTHING in
       * plan. Every body this reader places is closed under an exact weld
       * (measured), so the projection is expected to succeed; where it does
       * not, the body is shown in plan by its trimming edges rather than not at
       * all, and the drafter is told.
       */
      let plan = planOfBody(meshFaces(body.mesh, { x: 0, y: 0 }, 0, 0), { x: 0, y: 0, z: 0 }) ?? [];
      if (!plan.length) {
        result.breps.planFromEdges++;
        plan = body.faces.flatMap((f) => f.rings.map((r) => r.map((p) => ({ x: p.x, y: p.y }))));
      }
      const solid: SolidEntity = {
        id: nextId(),
        layerId: layer,
        ...DEFAULT_APPEARANCE,
        type: "solid",
        at: { x: 0, y: 0 },
        rotation: 0,
        primitive: {
          kind: "imported",
          mesh: body.mesh,
          plan,
          file: path,
          name,
          closed: true,
          faces: body.faces,
        },
      } as SolidEntity;
      result.entities.push(withMaterial(solid));
      continue;
    }

    /**
     * ⚠⚠ **A6 — everything else is REPORTED, not expanded**, under the format's
     * own type name so the report says what the model actually holds.
     *
     * **A real authored model is mostly the things in this branch** — meshes,
     * instance references, annotations — so the entity count this reader
     * produces on a fixture full of curves says nothing about what it would do
     * with a building.
     */
    note(result.unsupported, nameOf(g.objectType));
  }

  return result;
}
