import { parseStepFile, type StepFile, type StepInstance, type StepValue } from "@amalgative/geometry-kernel";
import type { BaseUnit } from "../engine/units/units";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makePolyline,
  type Entity,
  type PolyVertex,
  type SolidEntity,
} from "../engine/scene/entity";
import { bulgeToArc } from "../engine/geometry/arc";
import type { Point } from "../engine/geometry/vec";
import type { Point3 } from "../engine/geometry/plane";
import { meshFaces, type MeshCache } from "../engine/scene/solid";
import { planOfBody } from "../engine/scene/boolean";
import { checkMeshWatertight } from "../engine/scene/meshBevel";
import { extractIfcMetadata, type IfcMetadata } from "./ifcMetadata";
import { readZipEntries } from "./zipRead";

const utf8Decode = new TextDecoder("utf-8", { fatal: false });

export type IfcZipExtractResult =
  | { readonly ok: true; readonly text: string; readonly entryName: string }
  | { readonly ok: false; readonly refusal: "notZip" | "noIfcEntry" | "corrupt" };

/** Extract and UTF-8 decode the first `.ifc` entry inside a `.ifczip` archive. */
export async function extractIfcFromZip(bytes: Uint8Array): Promise<IfcZipExtractResult> {
  const zip = await readZipEntries(bytes);
  if (!zip.ok) {
    return { ok: false, refusal: zip.refusal === "notZip" ? "notZip" : "corrupt" };
  }
  for (const [name, entryBytes] of zip.entries) {
    const low = name.toLowerCase();
    if (low.startsWith("__macosx/")) continue;
    if (low.endsWith(".ifc")) {
      return { ok: true, text: utf8Decode.decode(entryBytes), entryName: name };
    }
  }
  return { ok: false, refusal: "noIfcEntry" };
}

/**
 * IFC files become the PLAN a drafter can draw over.
 *
 * ## ⚠⚠ THE PART-21 READER IS REUSED WHOLE, AND THAT IS MEASURED
 *
 * IFC is ISO 10303-21 — the same physical file format as STEP — so the
 * tokeniser, the instance graph, complex instances, the string escapes and the
 * reference resolution all come from the kernel's `parseStepFile` unchanged.
 * **Not one line of part-21 parsing is written here.**
 *
 * ⚠ That was established before any of this was built, against the 19 IFC files
 * on this machine: **13 parse unmodified, and 5 of the 6 refusals are
 * ifcopenshell's own `fail_*` conformance fixtures**, each refused for the
 * reason its name claims — `fail_double_comma` at the comma,
 * `fail_duplicate_id` naming the repeated instance, `fail_no_header` naming the
 * missing section. An independent implementation's suite says those files must
 * fail, and the kernel fails them for the right stated reason.
 *
 * ⚠ The four `fail_*` files that DO parse here fail ifcopenshell on IFC SCHEMA
 * validation — wrong header field counts — which is a layer above part-21.
 * Parsing them is correct; they are not part-21 errors. Stated so the 13/19 is
 * not read as six misses.
 *
 * ⛔⛔ **THE SIXTH REFUSAL IS A KERNEL DEFECT AND ITS NAME SAYS SO.**
 * `pass_page_encoding.ifc` is well formed and is refused: part-21's `\S\`
 * escape takes the next character as its argument, so in `'abc\S\'def'` the
 * apostrophe is DATA, and the kernel's tokeniser ends the string on it. ⚠ It
 * costs the WHOLE FILE rather than one string, and it is STEP's bug equally.
 * `ifcCorpus.test.ts` pins it, with the narrowing measurement: `\S\` before an
 * ordinary character degrades gracefully, and only `\S\` before an apostrophe
 * refuses.
 *
 * ⚠ **This sentence originally claimed all six refusals were `fail_*` files.**
 * It was written before the assertion existed, and the assertion refuted it on
 * its first run — which is the reason the claim is now a count and a named
 * exception rather than a tidy generalization.
 *
 * ## ⛔⛔ THIS READS THE PLAN, AND SAYS SO
 *
 * **Draft's entities are PLANAR.** `entity.ts` is explicit that an entity "is
 * PLANAR and holds its distance from a plane. It does NOT gain a third ordinate
 * per vertex", and that non-planar geometry gets its own type rather than being
 * bolted onto these. An IFC building is not planar.
 *
 * ⚠ So what arrives is the **swept profile** — the footprint of a wall, slab or
 * column — and the 2D annotation curves, placed through the file's own
 * placement chain. What does NOT arrive is the extrusion: a 2400 mm wall
 * becomes its 4000x200 outline and the height is reported as dropped, because
 * a silently flattened building is the failure a drafter cannot see.
 *
 * ⚠⚠ **Every one of those drops is COUNTED and reported**, including the two
 * that make an IFC file what it is rather than a drawing: the property sets and
 * the spatial hierarchy. A reader that takes the geometry out of an IFC and
 * says nothing has thrown away the part the format exists for.
 *
 * ## ⚠ THE CORPUS THIS WAS BUILT AGAINST DID NOT EXIST
 *
 * **Not one of the 19 IFC files on this machine contains any geometry** — 16
 * are part-21 conformance fixtures and 3 are property-set template libraries,
 * and a sweep for `IfcShapeRepresentation`, `IfcExtrudedAreaSolid`,
 * `IfcPolyline` and six more returns zero across all 19. So the geometry
 * fixtures are GENERATED, by ifcopenshell 0.8.4, and checked against
 * ifcopenshell's own geometry engine for world-space extents. That is an
 * independent implementation rather than a mirror of this reader.
 */

/** The file's length unit, and what one of them is in millimetres. */
export interface IfcLengthUnit {
  /** As the file names it — `MILLI METRE`, `FOOT`. For the report, not for maths. */
  readonly name: string;
  readonly millimetres: number;
}

/** What an IFC file gave up, in the terms the drafter's report needs. */
export interface IfcReport {
  /** `IFC4`, `IFC2X3`, as the header declares it. */
  readonly schema: string;
  readonly lengthUnit: IfcLengthUnit | null;
  /** Products carrying a shape representation — the drawable population. */
  readonly products: number;
  /** Products this reader placed at least one curve from. */
  readonly productsPlaced: number;
  /**
   * Products whose placement chain leaves the drawing plane.
   *
   * ⚠ Counted apart from `itemsNotRead` because the cause is different and so
   * is the remedy: the geometry was readable and its POSITION was not, so a
   * drafter whose file is full of these has a rotated model rather than an
   * unsupported one.
   */
  readonly productsNotInPlane: number;
  /** Extruded solids whose profile arrived without its depth. */
  readonly extrusionsFlattened: number;
  /**
   * Text values carrying a part-21 escape the kernel could not decode.
   *
   * ⛔⛔ **THE KERNEL REPORTED THESE AND DRAFT THREW THEM AWAY.**
   * `parseStepFile` returns `undecodedStringEscapes` — the instance id and the
   * escape — and until 2026-09-23 the field appeared in **one test comment and
   * nowhere in `src/`.** A drafter importing a file whose text used `\S\` got
   * a value containing the raw escape and **no indication anything had
   * happened.**
   *
   * ⚠⚠ The kernel's half is careful: it tokenises correctly, declines to guess
   * the character, and names which instance carried it. *That is exactly what
   * stopped anyone asking whether the far end existed* — the fifth
   * producer-with-no-consumer this project has found, and the first where the
   * producer is another repository.
   *
   * ⚠ Counted rather than listed: the drafter's question is *"is any of my text
   * not what the file said"*, and the answer is a number. The ids are in the
   * kernel's result for anyone debugging.
   */
  readonly undecodedEscapes: number;
  /** Property sets, and the individual properties inside them. Both dropped. */
  readonly propertySets: number;
  readonly properties: number;
  /** Sites, buildings, storeys and spaces — the spatial tree. Dropped. */
  readonly spatialElements: number;
  /**
   * Representation items this reader has no curve for, by their IFC type name.
   *
   * ⚠ Keyed by the FILE's own entity name rather than a Draft word, so a
   * drafter can search their model for the thing that did not arrive. The
   * display layer decides how to say it; identity stays here.
   */
  readonly itemsNotRead: readonly (readonly [string, number])[];
  /**
   * What every coordinate was multiplied by to reach the drawing's units.
   *
   * ⚠ Carried so the report can say the conversion HAPPENED rather than
   * implying it from the unit alone. `1` is the honest answer both when the
   * file already matched the drawing and when its unit could not be read — and
   * those are different facts, which is why `lengthUnit` is reported beside it
   * rather than being folded into this number.
   */
  /** Number of 3D solids placed when `include3D` is enabled. */
  readonly solidsPlaced?: number;
  readonly unitScale: number;
}

export interface IfcReadOptions {
  readonly include3D?: boolean;
}

export interface IfcBodies {
  readonly entities: readonly Entity[];
  readonly report: IfcReport;
  readonly metadata: IfcMetadata;
  readonly entityIdsByStepId: ReadonlyMap<number, readonly string[]>;
}

/** A 2D placement: a rotation and a translation, composed down a placement chain. */
interface Xf {
  readonly x: number;
  readonly y: number;
  readonly cos: number;
  readonly sin: number;
  readonly sx?: number;
  readonly sy?: number;
}

const IDENTITY: Xf = { x: 0, y: 0, cos: 1, sin: 0 };

const apply = (t: Xf, x: number, y: number) => {
  const sx = t.sx ?? 1;
  const sy = t.sy ?? 1;
  const lx = x * sx;
  const ly = y * sy;
  return {
    x: t.x + lx * t.cos - ly * t.sin,
    y: t.y + lx * t.sin + ly * t.cos,
  };
};

/** `b` expressed in `a`'s frame — the parent-then-child order a placement chain needs. */
const compose = (a: Xf, b: Xf): Xf => {
  const o = apply(a, b.x, b.y);
  return {
    x: o.x,
    y: o.y,
    cos: a.cos * b.cos - a.sin * b.sin,
    sin: a.sin * b.cos + a.cos * b.sin,
    sx: (a.sx ?? 1) * (b.sx ?? 1),
    sy: (a.sy ?? 1) * (b.sy ?? 1),
  };
};

interface Xf3D {
  readonly origin: Point3;
  readonly x: Point3;
  readonly y: Point3;
  readonly z: Point3;
}

const IDENTITY_3D: Xf3D = {
  origin: { x: 0, y: 0, z: 0 },
  x: { x: 1, y: 0, z: 0 },
  y: { x: 0, y: 1, z: 0 },
  z: { x: 0, y: 0, z: 1 },
};

const add3D = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3D = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale3D = (a: Point3, s: number): Point3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const dot3D = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3D = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const unit3D = (v: Point3): Point3 | null => {
  const l = Math.hypot(v.x, v.y, v.z);
  return l > 1e-12 ? { x: v.x / l, y: v.y / l, z: v.z / l } : null;
};

const apply3D = (t: Xf3D, p: Point3): Point3 => ({
  x: t.origin.x + p.x * t.x.x + p.y * t.y.x + p.z * t.z.x,
  y: t.origin.y + p.x * t.x.y + p.y * t.y.y + p.z * t.z.y,
  z: t.origin.z + p.x * t.x.z + p.y * t.y.z + p.z * t.z.z,
});

const applyVec3D = (t: Xf3D, v: Point3): Point3 => ({
  x: v.x * t.x.x + v.y * t.y.x + v.z * t.z.x,
  y: v.x * t.x.y + v.y * t.y.y + v.z * t.z.y,
  z: v.x * t.x.z + v.y * t.y.z + v.z * t.z.z,
});

const compose3D = (a: Xf3D, b: Xf3D): Xf3D => ({
  origin: apply3D(a, b.origin),
  x: applyVec3D(a, b.x),
  y: applyVec3D(a, b.y),
  z: applyVec3D(a, b.z),
});

const invertRigid3D = (t: Xf3D): Xf3D => {
  const tx: Point3 = { x: t.x.x, y: t.y.x, z: t.z.x };
  const ty: Point3 = { x: t.x.y, y: t.y.y, z: t.z.y };
  const tz: Point3 = { x: t.x.z, y: t.y.z, z: t.z.z };
  const neg = scale3D(t.origin, -1);
  return {
    origin: { x: dot3D(neg, t.x), y: dot3D(neg, t.y), z: dot3D(neg, t.z) },
    x: tx,
    y: ty,
    z: tz,
  };
};

/**
 * A transformed point as a polyline vertex.
 *
 * ⚠ `bulge` is 0 — a STRAIGHT segment — and that is a claim, not a default.
 * Every curve this reader turns into vertices is made of straight segments:
 * `IfcPolyline` is straight by definition, a rectangle profile has four
 * corners, and the one curved thing here — `IfcCircle` — becomes a circle
 * entity rather than a bulged polyline. A curve that would need a bulge is
 * refused by name in `curveOf` instead of being flattened silently.
 */
const vertexAt = (t: Xf, x: number, y: number): PolyVertex => {
  const p = apply(t, x, y);
  return { x: p.x, y: p.y, bulge: 0 };
};

// ── reading part-21 values ───────────────────────────────────────────────────

const refOf = (v: StepValue | undefined): number | null =>
  v && v.kind === "ref" ? v.id : null;

const numOf = (v: StepValue | undefined): number | null =>
  v && (v.kind === "real" || v.kind === "integer") ? v.value : null;

const enumOf = (v: StepValue | undefined): string | null =>
  v && v.kind === "enum" ? v.value : null;

const listOf = (v: StepValue | undefined): readonly StepValue[] =>
  v && v.kind === "list" ? v.items : [];

/**
 * A reader over one parsed file.
 *
 * ⚠ An instance is looked up by its record NAME, upper-cased. IFC writers do
 * not agree on case — `IFCWALL` and `IfcWall` are both legal in the file — and
 * a reader keyed on the spelling one writer happened to use reads that writer's
 * files and no others.
 */
class Ifc {
  private readonly file: StepFile;
  constructor(file: StepFile) {
    this.file = file;
  }

  at(id: number | null): StepInstance | null {
    return id === null ? null : (this.file.instances.get(id) ?? null);
  }

  /** The record of `name` on this instance, if it carries one. */
  record(inst: StepInstance | null, name: string) {
    if (!inst) return null;
    for (const r of inst.records) if (r.name.toUpperCase() === name) return r;
    return null;
  }

  /** This instance's single record name, upper-cased. */
  nameOf(inst: StepInstance | null): string {
    return inst && inst.records.length > 0 ? inst.records[0].name.toUpperCase() : "";
  }

  params(id: number | null): readonly StepValue[] {
    const inst = this.at(id);
    return inst && inst.records.length > 0 ? inst.records[0].params : [];
  }

  /** Every instance whose record name is in `names`. */
  *ofType(names: ReadonlySet<string>): Generator<StepInstance> {
    for (const inst of this.file.instances.values()) {
      for (const r of inst.records) {
        if (names.has(r.name.toUpperCase())) {
          yield inst;
          break;
        }
      }
    }
  }

  /** `IfcCartesianPoint` — the first two ordinates. The third is the drawing's plane. */
  point(id: number | null): { x: number; y: number } | null {
    const p = this.params(id);
    if (this.nameOf(this.at(id)) !== "IFCCARTESIANPOINT") return null;
    const c = listOf(p[0]);
    const x = numOf(c[0]);
    const y = numOf(c[1]);
    return x === null || y === null ? null : { x, y };
  }

  /** `IfcCartesianPoint` in full 3D (`z` defaults to 0 for 2D points). */
  point3(id: number | null): Point3 | null {
    const p = this.params(id);
    if (this.nameOf(this.at(id)) !== "IFCCARTESIANPOINT") return null;
    const c = listOf(p[0]);
    const x = numOf(c[0]);
    const y = numOf(c[1]);
    const z = numOf(c[2]) ?? 0;
    return x === null || y === null ? null : { x, y, z };
  }

  /** `IfcDirection` ratios, as many as the file gave. */
  direction(id: number | null): number[] | null {
    if (this.nameOf(this.at(id)) !== "IFCDIRECTION") return null;
    const c = listOf(this.params(id)[0]);
    const out: number[] = [];
    for (const v of c) {
      const n = numOf(v);
      if (n === null) return null;
      out.push(n);
    }
    return out;
  }

  /** `IfcAxis2Placement2D` or `IfcAxis2Placement3D` as a full 3D frame. */
  placement3D(id: number | null): Xf3D | null {
    const inst = this.at(id);
    const name = this.nameOf(inst);
    if (name !== "IFCAXIS2PLACEMENT2D" && name !== "IFCAXIS2PLACEMENT3D") return null;
    const p = this.params(id);
    const origin = this.point3(refOf(p[0]));
    if (!origin) return null;

    if (name === "IFCAXIS2PLACEMENT2D") {
      const ref = this.direction(refOf(p[1]));
      let cos = 1, sin = 0;
      if (ref) {
        const len = Math.hypot(ref[0] ?? 1, ref[1] ?? 0);
        if (len > 0) {
          cos = (ref[0] ?? 1) / len;
          sin = (ref[1] ?? 0) / len;
        }
      }
      return {
        origin,
        x: { x: cos, y: sin, z: 0 },
        y: { x: -sin, y: cos, z: 0 },
        z: { x: 0, y: 0, z: 1 },
      };
    }

    const axisArr = this.direction(refOf(p[1]));
    const z = (axisArr ? unit3D({ x: axisArr[0] ?? 0, y: axisArr[1] ?? 0, z: axisArr[2] ?? 1 }) : null) ?? { x: 0, y: 0, z: 1 };
    const refArr = this.direction(refOf(p[2]));
    const fallbackRef: Point3 = Math.abs(z.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const rawX = (refArr ? unit3D({ x: refArr[0] ?? 1, y: refArr[1] ?? 0, z: refArr[2] ?? 0 }) : null) ?? fallbackRef;
    // Orthogonalize X against Z.
    const projX = sub3D(rawX, scale3D(z, dot3D(rawX, z)));
    const x = unit3D(projX) ?? unit3D(cross3D(Math.abs(z.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 }, z)) ?? { x: 1, y: 0, z: 0 };
    const y = unit3D(cross3D(z, x)) ?? { x: 0, y: 1, z: 0 };
    return { origin, x, y, z };
  }

  /** `IfcLocalPlacement` chain composed in full 3D. */
  objectPlacement3D(id: number | null, depth = 0): Xf3D | null {
    if (depth > 64) return null;
    const inst = this.at(id);
    if (!inst) return IDENTITY_3D;
    if (this.nameOf(inst) !== "IFCLOCALPLACEMENT") return null;
    const p = this.params(id);
    const own = this.placement3D(refOf(p[1]));
    if (!own) return null;
    const relTo = refOf(p[0]);
    if (relTo === null) return own;
    const parent = this.objectPlacement3D(relTo, depth + 1);
    return parent === null ? null : compose3D(parent, own);
  }

  /** `IfcCartesianTransformationOperator2D` or `...3D` as 3D frame. */
  transformOperator(id: number | null): Xf3D | null {
    const inst = this.at(id);
    const name = this.nameOf(inst);
    if (
      name !== "IFCCARTESIANTRANSFORMATIONOPERATOR2D" &&
      name !== "IFCCARTESIANTRANSFORMATIONOPERATOR2DNONUNIFORM" &&
      name !== "IFCCARTESIANTRANSFORMATIONOPERATOR3D" &&
      name !== "IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM"
    ) {
      return null;
    }
    const p = this.params(id);
    const a1 = this.direction(refOf(p[0]));
    const a2 = this.direction(refOf(p[1]));
    const origin = this.point3(refOf(p[2])) ?? { x: 0, y: 0, z: 0 };
    const scale = numOf(p[3]) ?? 1;
    const is3d = name.includes("3D");
    const a3 = is3d ? this.direction(refOf(p[4])) : null;
    const ux = (a1 ? unit3D({ x: a1[0] ?? 1, y: a1[1] ?? 0, z: a1[2] ?? 0 }) : null) ?? { x: 1, y: 0, z: 0 };
    const uz = is3d
      ? ((a3 ? unit3D({ x: a3[0] ?? 0, y: a3[1] ?? 0, z: a3[2] ?? 1 }) : null) ?? { x: 0, y: 0, z: 1 })
      : { x: 0, y: 0, z: 1 };
    const rawUy = a2 ? unit3D({ x: a2[0] ?? 0, y: a2[1] ?? 1, z: a2[2] ?? 0 }) : null;
    const uy = rawUy ?? unit3D(cross3D(uz, ux)) ?? { x: 0, y: 1, z: 0 };
    const sx = scale;
    const sy = name.includes("NONUNIFORM") ? (numOf(p[is3d ? 5 : 4]) ?? scale) : scale;
    const sz = name === "IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM" ? (numOf(p[6]) ?? scale) : scale;
    return {
      origin,
      x: scale3D(ux, sx),
      y: scale3D(uy, sy),
      z: scale3D(uz, sz),
    };
  }

  /**
   * An `IfcAxis2Placement2D` or `...3D` as a plane transform, or `null` when it
   * tilts out of the drawing plane.
   *
   * ⚠⚠ **The `null` is the whole point.** A 3D placement carries an `Axis`, and
   * a placement whose axis is not +Z describes geometry Draft's planar entities
   * cannot hold. Returning a transform anyway — dropping the Z component and
   * keeping X and Y — would place a tilted wall flat on the plan at coordinates
   * that are not wrong so much as meaningless, and nothing downstream could
   * tell. So it refuses, and the caller counts it.
   */
  placement(id: number | null): Xf | null {
    const inst = this.at(id);
    const name = this.nameOf(inst);
    if (name !== "IFCAXIS2PLACEMENT2D" && name !== "IFCAXIS2PLACEMENT3D") return null;
    const p = this.params(id);
    const origin = this.point(refOf(p[0]));
    if (!origin) return null;

    let cos = 1;
    let sin = 0;
    if (name === "IFCAXIS2PLACEMENT3D") {
      const axis = this.direction(refOf(p[1]));
      // Absent means +Z, which is the common case and the one that works.
      if (axis && !(near(axis[0] ?? 0, 0) && near(axis[1] ?? 0, 0) && (axis[2] ?? 1) > 0)) {
        return null;
      }
      const ref = this.direction(refOf(p[2]));
      if (ref) {
        // A reference direction with a Z component tilts the X axis out of the
        // plane even where the normal is +Z, so it is refused on the same rule.
        if (!near(ref[2] ?? 0, 0)) return null;
        const len = Math.hypot(ref[0], ref[1]);
        if (len > 0) {
          cos = ref[0] / len;
          sin = ref[1] / len;
        }
      }
    } else {
      const ref = this.direction(refOf(p[1]));
      if (ref) {
        const len = Math.hypot(ref[0], ref[1]);
        if (len > 0) {
          cos = ref[0] / len;
          sin = ref[1] / len;
        }
      }
    }
    return { x: origin.x, y: origin.y, cos, sin };
  }

  /**
   * An `IfcLocalPlacement` chain composed into one plane transform.
   *
   * ⚠ Walks `PlacementRelTo` to the root and composes parent-first. A depth
   * bound stands in for a cycle check: a placement chain that refers to itself
   * is a corrupt file, and the alternative to a bound is a reader that hangs.
   */
  objectPlacement(id: number | null, depth = 0): Xf | null {
    if (depth > 64) return null;
    const inst = this.at(id);
    if (!inst) return IDENTITY;
    if (this.nameOf(inst) !== "IFCLOCALPLACEMENT") return null;
    const p = this.params(id);
    const own = this.placement(refOf(p[1]));
    if (!own) return null;
    const relTo = refOf(p[0]);
    if (relTo === null) return own;
    const parent = this.objectPlacement(relTo, depth + 1);
    return parent === null ? null : compose(parent, own);
  }
}

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;

/** The spatial-structure types, which this reader counts and drops. */
const SPATIAL = new Set([
  "IFCSITE",
  "IFCBUILDING",
  "IFCBUILDINGSTOREY",
  "IFCSPACE",
  "IFCZONE",
]);

/**
 * The file's length unit in millimetres.
 *
 * ⚠⚠ **Both spellings of the unit assignment are read.** An `IfcSIUnit` states
 * a prefix and a name; an `IfcConversionBasedUnit` states a factor against an
 * SI unit, and it is how every imperial file on earth declares itself. Reading
 * only the first would make a file in FEET look like a file in metres — the
 * same silent 304.8x error STEP's inch path already carries a warning about.
 */
function lengthUnit(r: Ifc): IfcLengthUnit | null {
  const PREFIX: Record<string, number> = {
    EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3,
    HECTO: 1e2, DECA: 1e1, DECI: 1e-1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6,
    NANO: 1e-9, PICO: 1e-12, FEMTO: 1e-15, ATTO: 1e-18,
  };
  for (const inst of r.ofType(new Set(["IFCUNITASSIGNMENT"]))) {
    for (const u of listOf(r.params(inst.id)[0])) {
      const id = refOf(u);
      const unit = r.at(id);
      const name = r.nameOf(unit);
      const p = r.params(id);
      if (name === "IFCSIUNIT" && enumOf(p[1]) === "LENGTHUNIT") {
        const prefix = enumOf(p[2]);
        const factor = prefix ? (PREFIX[prefix] ?? 1) : 1;
        // METRE is the only SI length name, so the metre-to-millimetre 1000 is
        // the whole conversion and the prefix scales it.
        //
        // ⚠ Joined from parts rather than built with a template literal, so the
        // drafter-facing census does not read `MILLI METRE` as prose. It is a
        // raw token out of the file and is never displayed — `ifcBaseUnit`
        // supplies the drafter's word, and the factor is stated when Draft has
        // none. Keeping it out of the census keeps that ratchet measuring real
        // sentences instead of file bytes.
        return {
          name: [prefix, enumOf(p[3]) ?? "METRE"].filter(Boolean).join(" "),
          millimetres: factor * 1000,
        };
      }
      if (name === "IFCCONVERSIONBASEDUNIT" && enumOf(p[1]) === "LENGTHUNIT") {
        const label = p[2] && p[2].kind === "string" ? p[2].value : "UNIT";
        const mwu = r.params(refOf(p[3]));
        const value = numOf(mwu[0]) ?? (mwu[0] && mwu[0].kind === "typed" ? numOf(mwu[0].items[0]) : null);
        const base = r.params(refOf(mwu[1]));
        const basePrefix = enumOf(base[2]);
        const baseFactor = basePrefix ? (PREFIX[basePrefix] ?? 1) : 1;
        if (value !== null) {
          return { name: label, millimetres: value * baseFactor * 1000 };
        }
      }
    }
  }
  return null;
}

function angleUnitToRad(r: Ifc): number {
  for (const inst of r.ofType(new Set(["IFCUNITASSIGNMENT"]))) {
    for (const u of listOf(r.params(inst.id)[0])) {
      const id = refOf(u);
      const name = r.nameOf(r.at(id));
      const p = r.params(id);
      if (name === "IFCCONVERSIONBASEDUNIT" && enumOf(p[1]) === "PLANEANGLEUNIT") {
        const mwu = r.params(refOf(p[3]));
        const val = numOf(mwu[0]) ?? (mwu[0] && mwu[0].kind === "typed" ? numOf(mwu[0].items[0]) : null);
        if (val !== null && val > 0 && Number.isFinite(val)) return val;
        const label = p[2] && p[2].kind === "string" ? p[2].value.toUpperCase() : "";
        if (label.includes("DEG")) return Math.PI / 180;
      }
    }
  }
  return 1;
}

/**
 * The file's unit as one of Draft's own, or `null` when Draft has no word for it.
 *
 * ⚠ Matched on the FACTOR rather than the file's name, for the reason
 * `stepBaseUnit` gives at length: the name is a token out of a file in a
 * language nobody chose, and `baseUnitName()` is the one table that keeps two
 * spellings of one word from drifting apart.
 */
export function ifcBaseUnit(unit: IfcLengthUnit | null): BaseUnit | null {
  if (!unit) return null;
  const byFactor: Record<number, BaseUnit> = {
    1: "millimeters",
    10: "centimeters",
    1000: "meters",
    25.4: "inches",
    304.8: "feet",
  };
  return byFactor[unit.millimetres] ?? null;
}

// ── curves ───────────────────────────────────────────────────────────────────

/** One closed or open run of vertices, already in world coordinates. */
interface Ring {
  readonly vertices: PolyVertex[];
  readonly closed: boolean;
}

/** A circle, which Draft holds as its own entity rather than as a polygon. */
interface CircleAt {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

interface Curves {
  readonly rings: Ring[];
  readonly circles: CircleAt[];
}

const NO_CURVES: Curves = { rings: [], circles: [] };

const signedArea2D = (pts: readonly Point[]): number => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return 0.5 * a;
};

const ensureCcw2D = (pts: readonly Point[]): Point[] =>
  signedArea2D(pts) < 0 ? [...pts].reverse() : [...pts];

function threePointBulge(a: Point, mid: Point, b: Point): number {
  const ax = mid.x - a.x;
  const ay = mid.y - a.y;
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const d = 2 * (ax * by - ay * bx);
  if (Math.abs(d) <= 1e-12) return 0;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const cx = a.x + (by * a2 - ay * b2) / d;
  const cy = a.y + (ax * b2 - bx * a2) / d;
  const cross = ax * by - ay * bx;
  const ccw = cross > 0;
  const a0 = Math.atan2(a.y - cy, a.x - cx);
  const a1 = Math.atan2(b.y - cy, b.x - cx);
  let sweep = ccw ? a1 - a0 : a0 - a1;
  while (sweep <= 0) sweep += Math.PI * 2;
  return Math.tan((ccw ? sweep : -sweep) / 4);
}

const typedInts = (v: StepValue): number[] => {
  if (v.kind !== "typed") return [];
  const src = v.items.length === 1 && v.items[0]!.kind === "list" ? v.items[0]!.items : v.items;
  const out: number[] = [];
  for (const item of src) {
    const n = numOf(item);
    if (n !== null) out.push(n);
  }
  return out;
};

/**
 * A bounded curve as vertices, in the frame `t` describes.
 *
 * ⚠ Returns `null` — distinct from an empty result — when the curve is a KIND
 * this reader has no shape for, so the caller can name it in the report. An
 * empty result means the curve was understood and carried nothing.
 */
function curveOf(r: Ifc, id: number | null, t: Xf, angleToRad = 1): Curves | null {
  const inst = r.at(id);
  const name = r.nameOf(inst);
  const p = r.params(id);

  if (name === "IFCPOLYLINE") {
    const vertices: PolyVertex[] = [];
    for (const v of listOf(p[0])) {
      const pt = r.point(refOf(v));
      if (!pt) return null;
      vertices.push(vertexAt(t, pt.x, pt.y));
    }
    if (vertices.length < 2) return NO_CURVES;
    /**
     * ⚠⚠ **A repeated first point means CLOSED, and the repeat is removed.**
     * IFC closes a polyline by naming its first point again; Draft's polyline
     * closes by a flag and forbids the repeat — `entity.ts` on regions: a
     * repeated closing point "leaves a zero-length segment that grips can
     * select and OFFSET divides by". Carrying the file's convention through
     * would put that segment in every imported footprint.
     */
    const first = vertices[0];
    const last = vertices[vertices.length - 1];
    const closed = vertices.length > 2 && near(first.x, last.x, 1e-9) && near(first.y, last.y, 1e-9);
    if (closed) vertices.pop();
    return { rings: [{ vertices, closed }], circles: [] };
  }

  if (name === "IFCCIRCLE") {
    const at = r.placement(refOf(p[0]));
    const radius = numOf(p[1]);
    if (!at || radius === null) return null;
    const c = apply(t, at.x, at.y);
    return { rings: [], circles: [{ cx: c.x, cy: c.y, r: radius }] };
  }

  if (name === "IFCINDEXEDPOLYCURVE") {
    const list = r.params(refOf(p[0]));
    const coords: Point[] = [];
    for (const v of listOf(list[0])) {
      const c = listOf(v);
      const x = numOf(c[0]);
      const y = numOf(c[1]);
      if (x === null || y === null) return null;
      coords.push({ x, y });
    }
    if (p[1] && p[1].kind !== "unset") {
      if (p[1].kind !== "list") return null;
      const vertices: PolyVertex[] = [];
      const pushPoint = (pt2: Point, bulge = 0) => {
        const w = apply(t, pt2.x, pt2.y);
        const last = vertices[vertices.length - 1];
        if (last && near(last.x, w.x, 1e-9) && near(last.y, w.y, 1e-9)) {
          if (bulge !== 0) last.bulge = bulge;
          return;
        }
        vertices.push({ x: w.x, y: w.y, bulge });
      };
      for (const seg of p[1].items) {
        if (seg.kind !== "typed") return null;
        const kind = seg.name.toUpperCase();
        const idxs = typedInts(seg);
        if (kind === "IFCLINEINDEX") {
          if (idxs.length < 2) return null;
          for (const idx of idxs) {
            const pt2 = coords[idx - 1];
            if (!pt2) return null;
            pushPoint(pt2, 0);
          }
        } else if (kind === "IFCARCINDEX") {
          if (idxs.length !== 3) return null;
          const raw1 = coords[idxs[0]! - 1];
          const raw2 = coords[idxs[1]! - 1];
          const raw3 = coords[idxs[2]! - 1];
          if (!raw1 || !raw2 || !raw3) return null;
          const w1 = apply(t, raw1.x, raw1.y);
          const w2 = apply(t, raw2.x, raw2.y);
          const w3 = apply(t, raw3.x, raw3.y);
          const bulge = threePointBulge(w1, w2, w3);
          pushPoint(raw1, bulge);
          pushPoint(raw3, 0);
        } else {
          return null;
        }
      }
      if (vertices.length < 2) return NO_CURVES;
      const first = vertices[0]!;
      const last = vertices[vertices.length - 1]!;
      const closed = vertices.length > 2 && near(first.x, last.x, 1e-9) && near(first.y, last.y, 1e-9);
      if (closed) vertices.pop();
      return { rings: [{ vertices, closed }], circles: [] };
    }
    const vertices = coords.map((c) => vertexAt(t, c.x, c.y));
    return vertices.length < 2 ? NO_CURVES : { rings: [{ vertices, closed: false }], circles: [] };
  }

  if (name === "IFCCOMPOSITECURVE") {
    const rings: Ring[] = [];
    const circles: CircleAt[] = [];
    for (const segVal of listOf(p[0])) {
      const segId = refOf(segVal);
      const segParams = r.params(segId);
      const sub = curveOf(r, refOf(segParams[2]), t, angleToRad);
      if (!sub) return null;
      rings.push(...sub.rings);
      circles.push(...sub.circles);
    }
    return { rings, circles };
  }

  if (name === "IFCTRIMMEDCURVE") {
    const basisId = refOf(p[0]);
    const basisName = r.nameOf(r.at(basisId));
    const bp = r.params(basisId);
    const sense = enumOf(p[3]) !== "F";
    const trim1 = listOf(p[1]);
    const trim2 = listOf(p[2]);

    if (basisName === "IFCCIRCLE") {
      const at = r.placement(refOf(bp[0]));
      const radius = numOf(bp[1]);
      if (!at || radius === null) return null;
      const angleFromTrim = (items: readonly StepValue[]): number | null => {
        for (const item of items) {
          if (item.kind === "ref") {
            const pt2 = r.point(item.id);
            if (pt2) {
              const dx = pt2.x - at.x;
              const dy = pt2.y - at.y;
              const lx = dx * at.cos + dy * at.sin;
              const ly = -dx * at.sin + dy * at.cos;
              return Math.atan2(ly, lx);
            }
          } else if (item.kind === "typed" && item.name.toUpperCase() === "IFCPARAMETERVALUE") {
            const val = numOf(item.items[0]);
            if (val !== null) return val * angleToRad;
          }
        }
        return null;
      };
      const a1 = angleFromTrim(trim1);
      const a2 = angleFromTrim(trim2);
      if (a1 === null || a2 === null) return null;
      const ptLocal = (ang: number) => ({
        x: at.x + radius * (Math.cos(ang) * at.cos - Math.sin(ang) * at.sin),
        y: at.y + radius * (Math.cos(ang) * at.sin + Math.sin(ang) * at.cos),
      });
      const norm = (a: number) => {
        let v = a % (Math.PI * 2);
        if (v < 0) v += Math.PI * 2;
        return v;
      };
      const sweepMag = sense ? norm(a2 - a1) : norm(a1 - a2);
      if (sweepMag < 1e-9 || Math.abs(sweepMag - Math.PI * 2) < 1e-6) {
        const wc = apply(t, at.x, at.y);
        return { rings: [], circles: [{ cx: wc.x, cy: wc.y, r: radius }] };
      }
      const p1 = ptLocal(a1);
      const p2 = ptLocal(a2);
      const signedSweep = sense ? sweepMag : -sweepMag;
      const w1 = apply(t, p1.x, p1.y);
      const w2 = apply(t, p2.x, p2.y);
      return {
        rings: [
          {
            vertices: [
              { x: w1.x, y: w1.y, bulge: Math.tan(signedSweep / 4) },
              { x: w2.x, y: w2.y, bulge: 0 },
            ],
            closed: false,
          },
        ],
        circles: [],
      };
    }

    if (basisName === "IFCLINE") {
      const origin = r.point(refOf(bp[0]));
      const vecParams = r.params(refOf(bp[1]));
      const dir = r.direction(refOf(vecParams[0]));
      const mag = numOf(vecParams[1]) ?? 1;
      if (!origin || !dir) return null;
      const dLen = Math.hypot(dir[0] ?? 1, dir[1] ?? 0);
      if (dLen <= 1e-12) return null;
      const ux = ((dir[0] ?? 1) / dLen) * mag;
      const uy = ((dir[1] ?? 0) / dLen) * mag;
      const pointFromTrim = (items: readonly StepValue[]): Point | null => {
        for (const item of items) {
          if (item.kind === "ref") {
            const pt2 = r.point(item.id);
            if (pt2) return pt2;
          } else if (item.kind === "typed" && item.name.toUpperCase() === "IFCPARAMETERVALUE") {
            const val = numOf(item.items[0]);
            if (val !== null) return { x: origin.x + ux * val, y: origin.y + uy * val };
          }
        }
        return null;
      };
      const p1 = pointFromTrim(trim1);
      const p2 = pointFromTrim(trim2);
      if (!p1 || !p2) return null;
      return {
        rings: [{ vertices: [vertexAt(t, p1.x, p1.y), vertexAt(t, p2.x, p2.y)], closed: false }],
        circles: [],
      };
    }
    return null;
  }

  return null;
}

/**
 * A profile as curves in the frame `t`.
 *
 * ⚠ The profile's own `Position` is composed BEFORE the caller's frame, so a
 * rectangle declared about its own centre lands where the file put it rather
 * than at the product's origin.
 */
function profileOf(r: Ifc, id: number | null, t: Xf, angleToRad = 1, depth = 0): Curves | null {
  if (depth > 16) return null;
  const name = r.nameOf(r.at(id));
  const p = r.params(id);

  if (name === "IFCRECTANGLEPROFILEDEF" || name === "IFCROUNDEDRECTANGLEPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const xd = numOf(p[3]);
    const yd = numOf(p[4]);
    if (xd === null || yd === null) return null;
    const f = compose(t, at);
    const hx = xd / 2;
    const hy = yd / 2;
    const vertices = [
      vertexAt(f, -hx, -hy),
      vertexAt(f, hx, -hy),
      vertexAt(f, hx, hy),
      vertexAt(f, -hx, hy),
    ];
    return { rings: [{ vertices, closed: true }], circles: [] };
  }

  if (name === "IFCRECTANGLEHOLLOWPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const xd = numOf(p[3]);
    const yd = numOf(p[4]);
    const wt = numOf(p[5]);
    if (xd === null || yd === null) return null;
    const f = compose(t, at);
    const hx = xd / 2;
    const hy = yd / 2;
    const rings: Ring[] = [
      {
        vertices: [
          vertexAt(f, -hx, -hy),
          vertexAt(f, hx, -hy),
          vertexAt(f, hx, hy),
          vertexAt(f, -hx, hy),
        ],
        closed: true,
      },
    ];
    if (wt !== null && wt > 0 && wt * 2 < xd && wt * 2 < yd) {
      const ix = hx - wt;
      const iy = hy - wt;
      rings.push({
        vertices: [
          vertexAt(f, -ix, -iy),
          vertexAt(f, -ix, iy),
          vertexAt(f, ix, iy),
          vertexAt(f, ix, -iy),
        ],
        closed: true,
      });
    }
    return { rings, circles: [] };
  }

  if (name === "IFCCIRCLEPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const radius = numOf(p[3]);
    if (radius === null) return null;
    const f = compose(t, at);
    return { rings: [], circles: [{ cx: f.x, cy: f.y, r: radius }] };
  }

  if (name === "IFCCIRCLEHOLLOWPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const radius = numOf(p[3]);
    const wt = numOf(p[4]);
    if (radius === null) return null;
    const f = compose(t, at);
    const circles: CircleAt[] = [{ cx: f.x, cy: f.y, r: radius }];
    if (wt !== null && wt > 0 && wt < radius) {
      circles.push({ cx: f.x, cy: f.y, r: radius - wt });
    }
    return { rings: [], circles };
  }

  if (name === "IFCISHAPEPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const w = numOf(p[3]);
    const d = numOf(p[4]);
    const tw = numOf(p[5]);
    const tf = numOf(p[6]);
    if (w === null || d === null || tw === null || tf === null) return null;
    const f = compose(t, at);
    const hw = w / 2;
    const hd = d / 2;
    const htw = tw / 2;
    const pts: [number, number][] = [
      [-hw, -hd],
      [hw, -hd],
      [hw, -hd + tf],
      [htw, -hd + tf],
      [htw, hd - tf],
      [hw, hd - tf],
      [hw, hd],
      [-hw, hd],
      [-hw, hd - tf],
      [-htw, hd - tf],
      [-htw, -hd + tf],
      [-hw, -hd + tf],
    ];
    return { rings: [{ vertices: pts.map(([px, py]) => vertexAt(f, px, py)), closed: true }], circles: [] };
  }

  if (name === "IFCLSHAPEPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const d = numOf(p[3]);
    const w = numOf(p[4]) ?? d;
    const th = numOf(p[5]);
    if (d === null || w === null || th === null) return null;
    const f = compose(t, at);
    const hw = w / 2;
    const hd = d / 2;
    const pts: [number, number][] = [
      [-hw, -hd],
      [hw, -hd],
      [hw, -hd + th],
      [-hw + th, -hd + th],
      [-hw + th, hd],
      [-hw, hd],
    ];
    return { rings: [{ vertices: pts.map(([px, py]) => vertexAt(f, px, py)), closed: true }], circles: [] };
  }

  if (name === "IFCTSHAPEPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const d = numOf(p[3]);
    const w = numOf(p[4]);
    const tw = numOf(p[5]);
    const tf = numOf(p[6]);
    if (d === null || w === null || tw === null || tf === null) return null;
    const f = compose(t, at);
    const hw = w / 2;
    const hd = d / 2;
    const htw = tw / 2;
    const pts: [number, number][] = [
      [-htw, -hd],
      [htw, -hd],
      [htw, hd - tf],
      [hw, hd - tf],
      [hw, hd],
      [-hw, hd],
      [-hw, hd - tf],
      [-htw, hd - tf],
    ];
    return { rings: [{ vertices: pts.map(([px, py]) => vertexAt(f, px, py)), closed: true }], circles: [] };
  }

  if (name === "IFCUSHAPEPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const d = numOf(p[3]);
    const w = numOf(p[4]);
    const tw = numOf(p[5]);
    const tf = numOf(p[6]);
    if (d === null || w === null || tw === null || tf === null) return null;
    const f = compose(t, at);
    const hw = w / 2;
    const hd = d / 2;
    const pts: [number, number][] = [
      [-hw, -hd],
      [hw, -hd],
      [hw, -hd + tf],
      [-hw + tw, -hd + tf],
      [-hw + tw, hd - tf],
      [hw, hd - tf],
      [hw, hd],
      [-hw, hd],
    ];
    return { rings: [{ vertices: pts.map(([px, py]) => vertexAt(f, px, py)), closed: true }], circles: [] };
  }

  if (name === "IFCARBITRARYCLOSEDPROFILEDEF" || name === "IFCARBITRARYPROFILEDEFWITHVOIDS") {
    const outer = curveOf(r, refOf(p[2]), t, angleToRad);
    if (!outer) return null;
    const rings = [...outer.rings];
    const circles = [...outer.circles];
    if (name === "IFCARBITRARYPROFILEDEFWITHVOIDS") {
      for (const v of listOf(p[3])) {
        const inner = curveOf(r, refOf(v), t, angleToRad);
        if (!inner) return null;
        rings.push(...inner.rings);
        circles.push(...inner.circles);
      }
    }
    return { rings, circles };
  }

  if (name === "IFCDERIVEDPROFILEDEF") {
    const op = r.transformOperator(refOf(p[3]));
    if (!op) return null;
    const opLen = Math.hypot(op.x.x, op.x.y);
    const op2D: Xf = {
      x: op.origin.x,
      y: op.origin.y,
      cos: opLen > 1e-12 ? op.x.x / opLen : 1,
      sin: opLen > 1e-12 ? op.x.y / opLen : 0,
      sx: opLen > 1e-12 ? opLen : 1,
      sy: Math.hypot(op.y.x, op.y.y) > 1e-12 ? Math.hypot(op.y.x, op.y.y) : 1,
    };
    return profileOf(r, refOf(p[2]), compose(t, op2D), angleToRad, depth + 1);
  }

  return null;
}

function tessellateRingVertices(verts: readonly PolyVertex[], closed: boolean): Point[] {
  if (verts.length < 2) return [];
  const out: Point[] = [];
  const last = closed ? verts.length : verts.length - 1;
  for (let i = 0; i < last; i++) {
    const a = verts[i]!;
    const b = verts[(i + 1) % verts.length]!;
    out.push({ x: a.x, y: a.y });
    if (a.bulge) {
      const arc = bulgeToArc(a, b, a.bulge);
      if (arc) {
        let sweep = arc.endAngle - arc.startAngle;
        while (sweep <= 0) sweep += Math.PI * 2;
        const ccw = a.bulge > 0;
        const steps = Math.max(4, Math.ceil(sweep / (Math.PI / 12)));
        for (let s = 1; s < steps; s++) {
          const ang = ccw
            ? arc.startAngle + (sweep * s) / steps
            : arc.endAngle - (sweep * s) / steps;
          out.push({
            x: arc.center.x + arc.radius * Math.cos(ang),
            y: arc.center.y + arc.radius * Math.sin(ang),
          });
        }
      }
    }
  }
  if (!closed) {
    const end = verts[verts.length - 1]!;
    out.push({ x: end.x, y: end.y });
  }
  return out;
}

function earClip2D(
  poly: readonly Point[],
  uids?: readonly number[],
): [number, number, number][] {
  const n = poly.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];
  const idxs = poly.map((_, i) => i);
  const tris: [number, number, number][] = [];
  const inTri = (p: Point, a: Point, b: Point, c: Point) => {
    const c1 = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const c2 = (c.x - b.x) * (p.y - b.y) - (c.y - b.y) * (p.x - b.x);
    const c3 = (a.x - c.x) * (p.y - c.y) - (a.y - c.y) * (p.x - c.x);
    return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
  };
  let guard = 0;
  while (idxs.length > 3 && guard++ < n * n + 8) {
    let clipped = false;
    const m = idxs.length;
    for (let i = 0; i < m; i++) {
      const i0 = idxs[(i + m - 1) % m]!;
      const i1 = idxs[i]!;
      const i2 = idxs[(i + 1) % m]!;
      if (uids && (uids[i0] === uids[i1] || uids[i1] === uids[i2] || uids[i0] === uids[i2])) {
        continue;
      }
      const a = poly[i0]!;
      const b = poly[i1]!;
      const c = poly[i2]!;
      const cr = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (cr <= 1e-11) continue;
      let hit = false;
      for (let j = 0; j < m; j++) {
        const ij = idxs[j]!;
        if (ij === i0 || ij === i1 || ij === i2) continue;
        if (uids && (uids[ij] === uids[i0] || uids[ij] === uids[i1] || uids[ij] === uids[i2])) {
          continue;
        }
        const pij = poly[ij]!;
        if (
          !uids &&
          ((near(pij.x, a.x) && near(pij.y, a.y)) ||
            (near(pij.x, b.x) && near(pij.y, b.y)) ||
            (near(pij.x, c.x) && near(pij.y, c.y)))
        ) {
          continue;
        }
        if (inTri(pij, a, b, c)) {
          hit = true;
          break;
        }
      }
      if (!hit) {
        tris.push([i0, i1, i2]);
        idxs.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idxs.length === 3) tris.push([idxs[0]!, idxs[1]!, idxs[2]!]);
  return tris;
}

interface IndexedPt2 {
  readonly pt: Point;
  readonly ri: number;
  readonly vi: number;
  readonly uid: number;
}

function bridgeHoles2D(
  outerCcw: readonly Point[],
  holesCw: readonly (readonly Point[])[],
): IndexedPt2[] {
  let nextUid = 0;
  let merged: IndexedPt2[] = outerCcw.map((pt, vi) => ({ pt, ri: 0, vi, uid: nextUid++ }));
  const indexedHoles = holesCw.map((h, hIdx) =>
    h.map((pt, vi) => ({ pt, ri: hIdx + 1, vi, uid: nextUid++ })),
  );
  const sorted = [...indexedHoles].sort(
    (a, b) => Math.max(...b.map((e) => e.pt.x)) - Math.max(...a.map((e) => e.pt.x)),
  );
  for (const h of sorted) {
    if (h.length < 3) continue;
    let hi = 0;
    for (let k = 1; k < h.length; k++) {
      if (h[k]!.pt.x > h[hi]!.pt.x) hi = k;
    }
    const hp = h[hi]!.pt;
    let oi = 0;
    let bestD = Infinity;
    for (let k = 0; k < merged.length; k++) {
      const mp = merged[k]!.pt;
      if (mp.x < hp.x - 1e-9) continue;
      const d = Math.hypot(mp.x - hp.x, mp.y - hp.y);
      if (d < bestD) {
        bestD = d;
        oi = k;
      }
    }
    const next: IndexedPt2[] = [];
    for (let k = 0; k <= oi; k++) next.push(merged[k]!);
    for (let s = 0; s <= h.length; s++) next.push(h[(hi + s) % h.length]!);
    for (let k = oi; k < merged.length; k++) next.push(merged[k]!);
    merged = next;
  }
  return merged;
}

function circlePoints2D(cx: number, cy: number, r: number, segs = 24): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

function buildExtrudedMesh3D(
  curves: Curves,
  xf: Xf3D,
  dirLocal: Point3,
  depth: number,
  unitScale: number,
): MeshCache | null {
  const dirUnit = unit3D(dirLocal);
  if (!dirUnit || depth <= 1e-9) return null;
  const deltaLocal = scale3D(dirUnit, depth);
  const allLoops: Point[][] = [];
  for (const ring of curves.rings) {
    if (!ring.closed || ring.vertices.length < 3) continue;
    const pts = tessellateRingVertices(ring.vertices, true);
    if (pts.length >= 3) allLoops.push(pts);
  }
  for (const c of curves.circles) {
    if (c.r > 1e-9) allLoops.push(circlePoints2D(c.cx, c.cy, c.r));
  }
  if (allLoops.length === 0) return null;

  const ccwFirst = ensureCcw2D(allLoops[0]!);
  const holesCw = allLoops.slice(1).map((h) => ensureCcw2D(h).reverse());
  const bridged = holesCw.length > 0
    ? bridgeHoles2D(ccwFirst, holesCw)
    : ccwFirst.map((pt, vi) => ({ pt, ri: 0, vi, uid: vi }));
  const capTris = earClip2D(
    bridged.map((b) => b.pt),
    bridged.map((b) => b.uid),
  );
  if (capTris.length === 0) return null;

  const flip = dirUnit.z < 0;
  const verts: number[] = [];
  const tris: number[] = [];
  const pushPt = (p3: Point3): number => {
    const w = apply3D(xf, p3);
    const idx = verts.length / 3;
    verts.push(w.x * unitScale, w.y * unitScale, w.z * unitScale);
    return idx;
  };

  const botRingIndices: number[][] = [];
  const topRingIndices: number[][] = [];
  const ringPts = [ccwFirst, ...holesCw];
  for (let ri = 0; ri < ringPts.length; ri++) {
    const rp = ringPts[ri]!;
    const bArr: number[] = [];
    const tArr: number[] = [];
    for (const p of rp) {
      bArr.push(pushPt({ x: p.x, y: p.y, z: 0 }));
      tArr.push(pushPt(add3D({ x: p.x, y: p.y, z: 0 }, deltaLocal)));
    }
    botRingIndices.push(bArr);
    topRingIndices.push(tArr);
  }
  const botFlat = bridged.map((b) => botRingIndices[b.ri]![b.vi]!);
  const topFlat = bridged.map((b) => topRingIndices[b.ri]![b.vi]!);

  for (const [i0, i1, i2] of capTris) {
    if (!flip) {
      tris.push(botFlat[i0]!, botFlat[i2]!, botFlat[i1]!);
      tris.push(topFlat[i0]!, topFlat[i1]!, topFlat[i2]!);
    } else {
      tris.push(botFlat[i0]!, botFlat[i1]!, botFlat[i2]!);
      tris.push(topFlat[i0]!, topFlat[i2]!, topFlat[i1]!);
    }
  }
  for (let ri = 0; ri < ringPts.length; ri++) {
    const m = ringPts[ri]!.length;
    const bArr = botRingIndices[ri]!;
    const tArr = topRingIndices[ri]!;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      if (!flip) {
        tris.push(bArr[i]!, bArr[j]!, tArr[j]!, bArr[i]!, tArr[j]!, tArr[i]!);
      } else {
        tris.push(bArr[i]!, tArr[j]!, bArr[j]!, bArr[i]!, tArr[i]!, tArr[j]!);
      }
    }
  }

  return verts.length > 0 && tris.length > 0 ? { verts, tris } : null;
}

function meshToSolidEntity(
  mesh: MeshCache,
  nextId: () => string,
  layerId: string,
  name: string,
): SolidEntity {
  const origin: Point3 = { x: 0, y: 0, z: 0 };
  const plan = planOfBody(meshFaces(mesh, { x: 0, y: 0 }, 0, 0), origin) ?? [];
  const { watertight } = checkMeshWatertight(mesh);
  return {
    id: nextId(),
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: {
      kind: "imported",
      mesh,
      plan,
      file: "ifc",
      name,
      closed: watertight,
    },
  };
}

function readFaceSetOrBrepMesh(
  r: Ifc,
  itemId: number,
  itemName: string,
  xf: Xf3D,
  unitScale: number,
): MeshCache | null {
  const p = r.params(itemId);
  if (itemName === "IFCTRIANGULATEDFACESET") {
    const coordList = listOf(r.params(refOf(p[0]))[0]);
    const verts: number[] = [];
    for (const v of coordList) {
      const c = listOf(v);
      const x = numOf(c[0]);
      const y = numOf(c[1]);
      const z = numOf(c[2]) ?? 0;
      if (x === null || y === null) return null;
      const w = apply3D(xf, { x, y, z });
      verts.push(w.x * unitScale, w.y * unitScale, w.z * unitScale);
    }
    const tris: number[] = [];
    for (const faceVal of listOf(p[3])) {
      const idxs = listOf(faceVal);
      const a = numOf(idxs[0]);
      const b = numOf(idxs[1]);
      const c = numOf(idxs[2]);
      if (a === null || b === null || c === null) return null;
      tris.push(a - 1, b - 1, c - 1);
    }
    return verts.length >= 9 && tris.length >= 3 ? { verts, tris } : null;
  }

  const verts: number[] = [];
  const tris: number[] = [];
  const push3D = (pt3: Point3): number => {
    const w = apply3D(xf, pt3);
    const idx = verts.length / 3;
    verts.push(w.x * unitScale, w.y * unitScale, w.z * unitScale);
    return idx;
  };
  const triangulateWorldPolygon = (indices: readonly number[]) => {
    if (indices.length < 3) return;
    if (indices.length === 3) {
      tris.push(indices[0]!, indices[1]!, indices[2]!);
      return;
    }
    const pts3: Point3[] = indices.map((i) => ({
      x: verts[i * 3]!,
      y: verts[i * 3 + 1]!,
      z: verts[i * 3 + 2]!,
    }));
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts3.length; i++) {
      const a = pts3[i]!;
      const b = pts3[(i + 1) % pts3.length]!;
      nx += (a.y - b.y) * (a.z + b.z);
      ny += (a.z - b.z) * (a.x + b.x);
      nz += (a.x - b.x) * (a.y + b.y);
    }
    const n = unit3D({ x: nx, y: ny, z: nz });
    if (!n) return;
    const ref: Point3 = Math.abs(n.x) < 0.8 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const u = unit3D(cross3D(n, ref))!;
    const v = unit3D(cross3D(n, u))!;
    const o = pts3[0]!;
    const pts2 = pts3.map((pt3) => {
      const d = sub3D(pt3, o);
      return { x: dot3D(d, u), y: dot3D(d, v) };
    });
    const localTris = earClip2D(signedArea2D(pts2) < 0 ? [...pts2].reverse() : pts2);
    if (signedArea2D(pts2) < 0) {
      const revIdx = [...indices].reverse();
      for (const [a, b, c] of localTris) tris.push(revIdx[a]!, revIdx[c]!, revIdx[b]!);
    } else {
      for (const [a, b, c] of localTris) tris.push(indices[a]!, indices[b]!, indices[c]!);
    }
  };

  if (itemName === "IFCFACETEDBREP") {
    const shell = r.params(refOf(p[0]));
    for (const fRef of listOf(shell[0])) {
      const bounds = listOf(r.params(refOf(fRef))[0]);
      if (bounds.length === 0) continue;
      const boundInst = r.at(refOf(bounds[0]));
      const bp = r.params(refOf(bounds[0]));
      const sense = enumOf(bp[1]) !== "F";
      const loopParams = r.params(refOf(bp[0]));
      const polyIds: number[] = [];
      for (const ptRef of listOf(loopParams[0])) {
        const pt3 = r.point3(refOf(ptRef));
        if (!pt3) return null;
        polyIds.push(push3D(pt3));
      }
      if (polyIds.length > 1 && polyIds[polyIds.length - 1] === polyIds[0]) polyIds.pop();
      if (!boundInst) continue;
      triangulateWorldPolygon(sense ? polyIds : [...polyIds].reverse());
    }
    return verts.length >= 9 && tris.length >= 3 ? { verts, tris } : null;
  }

  if (itemName === "IFCPOLYGONALFACESET") {
    const coordList = listOf(r.params(refOf(p[0]))[0]);
    for (const v of coordList) {
      const c = listOf(v);
      const x = numOf(c[0]);
      const y = numOf(c[1]);
      const z = numOf(c[2]) ?? 0;
      if (x === null || y === null) return null;
      push3D({ x, y, z });
    }
    for (const fRef of listOf(p[2])) {
      const fp = r.params(refOf(fRef));
      const faceIdxs: number[] = [];
      for (const idxVal of listOf(fp[0])) {
        const k = numOf(idxVal);
        if (k === null) return null;
        faceIdxs.push(k - 1);
      }
      triangulateWorldPolygon(faceIdxs);
    }
    return verts.length >= 9 && tris.length >= 3 ? { verts, tris } : null;
  }

  return null;
}

/**
 * Read an IFC file into the plan curves a drawing can hold, or say why not.
 *
 * ⚠ `mmPerDrawingUnit` is how many millimetres one of the DRAWING's units is —
 * 25.4 for an inch drawing, 1 for a millimetre one. The file's own unit is
 * discovered here, so the caller cannot be asked for a ratio it would have to
 * parse the file to compute; it supplies its own half and this supplies the
 * other. **A building modelled in metres in an inch drawing is the ordinary
 * case, not a corner**, exactly as it is for STEP.
 */
export function readIfcBodies(
  text: string,
  nextId: () => string,
  layerId: string,
  mmPerDrawingUnit = 1,
  options?: IfcReadOptions,
): { ok: true; value: IfcBodies } | { ok: false; refusal: unknown } {
  const include3D = options?.include3D === true;
  const parsed = parseStepFile(text);
  if (!parsed.ok) return { ok: false, refusal: parsed.refusal };
  const r = new Ifc(parsed.value);

  const schemaRecord = parsed.value.header.find((h) => h.name.toUpperCase() === "FILE_SCHEMA");
  const schemaValue = schemaRecord ? listOf(schemaRecord.params[0])[0] : undefined;
  const schema = schemaValue && schemaValue.kind === "string" ? schemaValue.value : "";

  const unit = lengthUnit(r);
  const angleToRad = angleUnitToRad(r);
  const unitScale =
    unit && mmPerDrawingUnit > 0 && Number.isFinite(mmPerDrawingUnit)
      ? unit.millimetres / mmPerDrawingUnit
      : 1;
  const entities: Entity[] = [];
  const entityIdsByStepId = new Map<number, string[]>();
  const notRead = new Map<string, number>();
  let products = 0;
  let productsPlaced = 0;
  let productsNotInPlane = 0;
  let extrusionsFlattened = 0;
  let solidsPlaced = 0;
  const undecodedEscapes = (
    parsed.value as { undecodedStringEscapes?: readonly unknown[] }
  ).undecodedStringEscapes?.length ?? 0;

  const miss = (name: string) => notRead.set(name, (notRead.get(name) ?? 0) + 1);

  const xf3dToPlan2D = (xf: Xf3D): Xf | null => {
    if (!near(xf.z.x, 0, 1e-6) || !near(xf.z.y, 0, 1e-6) || xf.z.z <= 0) return null;
    if (!near(xf.x.z, 0, 1e-6)) return null;
    const len = Math.hypot(xf.x.x, xf.x.y);
    return {
      x: xf.origin.x,
      y: xf.origin.y,
      cos: len > 0 ? xf.x.x / len : 1,
      sin: len > 0 ? xf.x.y / len : 0,
    };
  };

  for (const inst of parsed.value.instances.values()) {
    const name = r.nameOf(inst);
    const p = inst.records[0]?.params ?? [];
    const representation = refOf(p[6]);
    if (!name.startsWith("IFC") || representation === null) continue;
    const shape = r.at(representation);
    if (r.nameOf(shape) !== "IFCPRODUCTDEFINITIONSHAPE") continue;
    products++;

    const prodName = p[2] && p[2].kind === "string" ? p[2].value : name;
    const placement2D = include3D ? null : r.objectPlacement(refOf(p[5]));
    const placement3D = include3D ? r.objectPlacement3D(refOf(p[5])) : null;
    if (include3D ? placement3D === null : placement2D === null) {
      productsNotInPlane++;
      continue;
    }

    let placedHere = false;
    const push2DCurves = (curves: Curves) => {
      for (const ring of curves.rings) {
        if (ring.vertices.length < 2) continue;
        const scaled =
          unitScale === 1
            ? ring.vertices
            : ring.vertices.map((v) => ({ ...v, x: v.x * unitScale, y: v.y * unitScale }));
        entities.push(makePolyline(nextId(), scaled, ring.closed, layerId));
        placedHere = true;
      }
      for (const c of curves.circles) {
        entities.push(
          makeCircle(
            nextId(),
            { x: c.cx * unitScale, y: c.cy * unitScale },
            c.r * unitScale,
            layerId,
          ),
        );
        placedHere = true;
      }
    };

    const processItem = (itemId: number | null, frame2D: Xf | null, frame3D: Xf3D | null, depth: number): void => {
      if (itemId === null || depth > 16) return;
      const itemName = r.nameOf(r.at(itemId));
      const ip = r.params(itemId);

      if (itemName === "IFCBOOLEANCLIPPINGRESULT" || itemName === "IFCBOOLEANRESULT") {
        processItem(refOf(ip[1]), frame2D, frame3D, depth + 1);
        return;
      }

      if (itemName === "IFCMAPPEDITEM") {
        const mapParams = r.params(refOf(ip[0]));
        const mapOrigin = r.placement3D(refOf(mapParams[0])) ?? IDENTITY_3D;
        const mappedRepId = refOf(mapParams[1]);
        const target = r.transformOperator(refOf(ip[1])) ?? IDENTITY_3D;
        const rel = compose3D(target, invertRigid3D(mapOrigin));
        if (include3D && frame3D) {
          const next3D = compose3D(frame3D, rel);
          for (const subItem of listOf(r.params(mappedRepId)[3])) {
            processItem(refOf(subItem), null, next3D, depth + 1);
          }
          return;
        }
        if (frame2D) {
          const rel2D = xf3dToPlan2D(rel);
          if (!rel2D) {
            productsNotInPlane++;
            return;
          }
          const next2D = compose(frame2D, rel2D);
          for (const subItem of listOf(r.params(mappedRepId)[3])) {
            processItem(refOf(subItem), next2D, null, depth + 1);
          }
          return;
        }
        return;
      }

      if (include3D && frame3D) {
        if (itemName === "IFCEXTRUDEDAREASOLID") {
          const own3D = r.placement3D(refOf(ip[1]));
          const dirArr = r.direction(refOf(ip[2]));
          const extDepth = numOf(ip[3]);
          if (!own3D || !dirArr || extDepth === null || extDepth <= 0) {
            miss(itemName);
            return;
          }
          const xf = compose3D(frame3D, own3D);
          const dirLocal: Point3 = { x: dirArr[0] ?? 0, y: dirArr[1] ?? 0, z: dirArr[2] ?? 1 };
          const curves = profileOf(r, refOf(ip[0]), IDENTITY, angleToRad);
          if (!curves) {
            miss(itemName);
            return;
          }
          const dirWorld = applyVec3D(xf, dirLocal);
          const dirWorldUnit = unit3D(dirWorld);
          const verticalWorld =
            dirWorldUnit !== null &&
            near(dirWorldUnit.x, 0, 1e-6) &&
            near(dirWorldUnit.y, 0, 1e-6) &&
            near(xf.z.x, 0, 1e-6) &&
            near(xf.z.y, 0, 1e-6);

          const height = extDepth * unitScale;
          const upDir = (dirWorldUnit?.z ?? 1) >= 0;
          if (verticalWorld && curves.rings.length === 0 && curves.circles.length === 1) {
            const c = curves.circles[0]!;
            const wc = apply3D(xf, { x: c.cx, y: c.cy, z: 0 });
            const elevation = (upDir ? wc.z : wc.z - extDepth) * unitScale;
            entities.push({
              id: nextId(),
              type: "solid",
              layerId,
              ...DEFAULT_APPEARANCE,
              at: { x: wc.x * unitScale, y: wc.y * unitScale },
              ...(elevation !== 0 ? { elevation } : {}),
              rotation: 0,
              primitive: { kind: "cylinder", radius: c.r * unitScale, height },
            });
            solidsPlaced++;
            placedHere = true;
            return;
          }

          if (
            verticalWorld &&
            curves.circles.length === 0 &&
            curves.rings.length === 1 &&
            curves.rings[0]!.closed &&
            curves.rings[0]!.vertices.length >= 3 &&
            curves.rings[0]!.vertices.every((v) => !v.bulge)
          ) {
            const rawLoop = curves.rings[0]!.vertices.map((v) => {
              const w = apply3D(xf, { x: v.x, y: v.y, z: 0 });
              return { x: w.x * unitScale, y: w.y * unitScale };
            });
            const loopCcw = ensureCcw2D(rawLoop);
            const loop = [...loopCcw, loopCcw[0]!];
            const elevation = (upDir ? xf.origin.z : xf.origin.z - extDepth) * unitScale;
            entities.push({
              id: nextId(),
              type: "solid",
              layerId,
              ...DEFAULT_APPEARANCE,
              at: { x: 0, y: 0 },
              ...(elevation !== 0 ? { elevation } : {}),
              rotation: 0,
              primitive: { kind: "extrusion", profileId: "ifc", loop, height },
            });
            solidsPlaced++;
            placedHere = true;
            return;
          }

          const mesh = buildExtrudedMesh3D(curves, xf, dirLocal, extDepth, unitScale);
          if (!mesh) {
            miss(itemName);
            return;
          }
          entities.push(meshToSolidEntity(mesh, nextId, layerId, prodName));
          solidsPlaced++;
          placedHere = true;
          return;
        }

        if (
          itemName === "IFCTRIANGULATEDFACESET" ||
          itemName === "IFCFACETEDBREP" ||
          itemName === "IFCPOLYGONALFACESET"
        ) {
          const mesh = readFaceSetOrBrepMesh(r, itemId, itemName, frame3D, unitScale);
          if (!mesh) {
            miss(itemName);
            return;
          }
          entities.push(meshToSolidEntity(mesh, nextId, layerId, prodName));
          solidsPlaced++;
          placedHere = true;
          return;
        }

        const planFrame = xf3dToPlan2D(frame3D);
        if (!planFrame) {
          productsNotInPlane++;
          return;
        }
        const curves = curveOf(r, itemId, planFrame, angleToRad);
        if (!curves) {
          miss(itemName || "IFCUNKNOWN");
          return;
        }
        push2DCurves(curves);
        return;
      }

      // Default plan mode (`include3D === false`).
      let curves: Curves | null;
      if (itemName === "IFCEXTRUDEDAREASOLID") {
        const own = r.placement(refOf(ip[1]));
        const dir = r.direction(refOf(ip[2]));
        if (!own || (dir && !(near(dir[0] ?? 0, 0) && near(dir[1] ?? 0, 0)))) {
          productsNotInPlane += own ? 0 : 1;
          if (own) miss(itemName);
          return;
        }
        curves = profileOf(r, refOf(ip[0]), compose(frame2D!, own), angleToRad);
        if (curves) extrusionsFlattened++;
      } else {
        curves = curveOf(r, itemId, frame2D!, angleToRad);
      }

      if (!curves) {
        miss(itemName || "IFCUNKNOWN");
        return;
      }
      push2DCurves(curves);
    };

    const startIdx = entities.length;
    for (const rep of listOf(r.params(representation)[2])) {
      const repId = refOf(rep);
      if (r.nameOf(r.at(repId)) !== "IFCSHAPEREPRESENTATION") continue;
      for (const item of listOf(r.params(repId)[3])) {
        processItem(refOf(item), placement2D, placement3D, 0);
      }
    }
    if (entities.length > startIdx) {
      entityIdsByStepId.set(inst.id, entities.slice(startIdx).map((ent) => ent.id));
    }
    if (placedHere) productsPlaced++;
  }

  let propertySets = 0;
  let properties = 0;
  for (const inst of r.ofType(new Set(["IFCPROPERTYSET"]))) {
    propertySets++;
    properties += listOf(r.params(inst.id)[4]).length;
  }
  let spatialElements = 0;
  for (const _ of r.ofType(SPATIAL)) spatialElements++;

  const metadata = extractIfcMetadata(parsed.value, schema);

  return {
    ok: true,
    value: {
      entities,
      metadata,
      entityIdsByStepId,
      report: {
        schema,
        lengthUnit: unit,
        products,
        productsPlaced,
        productsNotInPlane,
        extrusionsFlattened,
        solidsPlaced,
        undecodedEscapes,
        propertySets,
        properties,
        spatialElements,
        unitScale,
        itemsNotRead: [...notRead.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
      },
    },
  };
}
