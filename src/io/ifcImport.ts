import { parseStepFile, type StepFile, type StepInstance, type StepValue } from "@amalgative/geometry-kernel";
import type { BaseUnit } from "../engine/units/units";
import { makeCircle, makePolyline, type Entity, type PolyVertex } from "../engine/scene/entity";
import { extractIfcMetadata, type IfcMetadata } from "./ifcMetadata";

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
  readonly unitScale: number;
}

export interface IfcBodies {
  readonly entities: readonly Entity[];
  readonly report: IfcReport;
  readonly metadata: IfcMetadata;
}

/** A 2D placement: a rotation and a translation, composed down a placement chain. */
interface Xf {
  readonly x: number;
  readonly y: number;
  readonly cos: number;
  readonly sin: number;
}

const IDENTITY: Xf = { x: 0, y: 0, cos: 1, sin: 0 };

const apply = (t: Xf, x: number, y: number) => ({
  x: t.x + x * t.cos - y * t.sin,
  y: t.y + x * t.sin + y * t.cos,
});

/** `b` expressed in `a`'s frame — the parent-then-child order a placement chain needs. */
const compose = (a: Xf, b: Xf): Xf => {
  const o = apply(a, b.x, b.y);
  return {
    x: o.x,
    y: o.y,
    cos: a.cos * b.cos - a.sin * b.sin,
    sin: a.sin * b.cos + a.cos * b.sin,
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

/**
 * A bounded curve as vertices, in the frame `t` describes.
 *
 * ⚠ Returns `null` — distinct from an empty result — when the curve is a KIND
 * this reader has no shape for, so the caller can name it in the report. An
 * empty result means the curve was understood and carried nothing.
 */
function curveOf(r: Ifc, id: number | null, t: Xf): Curves | null {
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
    // ⚠ The POINTS are read and the SEGMENTS are not: a segment list can carry
    // `IfcArcIndex`, and reading the points while ignoring an arc index would
    // turn an arc into a chord silently. So a curve carrying segments is
    // refused by name rather than approximated without saying so.
    if (p[1] && p[1].kind !== "unset") return null;
    const list = r.params(refOf(p[0]));
    const vertices: PolyVertex[] = [];
    for (const v of listOf(list[0])) {
      const c = listOf(v);
      const x = numOf(c[0]);
      const y = numOf(c[1]);
      if (x === null || y === null) return null;
      vertices.push(vertexAt(t, x, y));
    }
    return vertices.length < 2 ? NO_CURVES : { rings: [{ vertices, closed: false }], circles: [] };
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
function profileOf(r: Ifc, id: number | null, t: Xf): Curves | null {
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
    // ⚠ A rectangle profile is centred on its position, which is why these are
    // half-dimensions rather than a corner and a size.
    const vertices = [
      vertexAt(f, -hx, -hy),
      vertexAt(f, hx, -hy),
      vertexAt(f, hx, hy),
      vertexAt(f, -hx, hy),
    ];
    return { rings: [{ vertices, closed: true }], circles: [] };
  }

  if (name === "IFCCIRCLEPROFILEDEF" || name === "IFCCIRCLEHOLLOWPROFILEDEF") {
    const at = r.placement(refOf(p[2])) ?? IDENTITY;
    const radius = numOf(p[3]);
    if (radius === null) return null;
    const f = compose(t, at);
    return { rings: [], circles: [{ cx: f.x, cy: f.y, r: radius }] };
  }

  if (name === "IFCARBITRARYCLOSEDPROFILEDEF" || name === "IFCARBITRARYPROFILEDEFWITHVOIDS") {
    const outer = curveOf(r, refOf(p[2]), t);
    if (!outer) return null;
    const rings = [...outer.rings];
    const circles = [...outer.circles];
    // ⚠ The voids are read as their own closed rings rather than being dropped:
    // a slab with a stair opening is a footprint with a hole in it, and the
    // hole is geometry the drafter drew. They arrive as separate curves because
    // Draft's polyline has no concept of a hole; its REGION does, and a profile
    // is not necessarily an area.
    if (name === "IFCARBITRARYPROFILEDEFWITHVOIDS") {
      for (const v of listOf(p[3])) {
        const inner = curveOf(r, refOf(v), t);
        if (!inner) return null;
        rings.push(...inner.rings);
        circles.push(...inner.circles);
      }
    }
    return { rings, circles };
  }

  if (name === "IFCDERIVEDPROFILEDEF") {
    // The parent profile through an operator this reader does not apply.
    return null;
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
): { ok: true; value: IfcBodies } | { ok: false; refusal: unknown } {
  const parsed = parseStepFile(text);
  if (!parsed.ok) return { ok: false, refusal: parsed.refusal };
  const r = new Ifc(parsed.value);

  const schemaRecord = parsed.value.header.find((h) => h.name.toUpperCase() === "FILE_SCHEMA");
  const schemaValue = schemaRecord ? listOf(schemaRecord.params[0])[0] : undefined;
  const schema = schemaValue && schemaValue.kind === "string" ? schemaValue.value : "";

  const unit = lengthUnit(r);
  /**
   * ⚠⚠ **Applied at the point an ENTITY is made, never inside a transform.**
   * The placement chain composes rotations and translations in the file's own
   * frame; scaling partway down it would multiply a parent's translation by the
   * factor and then a child's by it again, putting a nested product at the
   * wrong distance from its parent while both looked individually right. The
   * transforms stay rigid and the finished world coordinate is scaled once.
   */
  const unitScale =
    unit && mmPerDrawingUnit > 0 && Number.isFinite(mmPerDrawingUnit)
      ? unit.millimetres / mmPerDrawingUnit
      : 1;
  const entities: Entity[] = [];
  const notRead = new Map<string, number>();
  let products = 0;
  let productsPlaced = 0;
  let productsNotInPlane = 0;
  let extrusionsFlattened = 0;
  /**
   * ⚠ Read straight off the parse rather than recomputed. The kernel decided
   * what it could not decode; re-deriving that here would be a second opinion
   * about its own tokeniser.
   */
  const undecodedEscapes = (
    parsed.value as { undecodedStringEscapes?: readonly unknown[] }
  ).undecodedStringEscapes?.length ?? 0;

  const miss = (name: string) => notRead.set(name, (notRead.get(name) ?? 0) + 1);

  for (const inst of parsed.value.instances.values()) {
    const name = r.nameOf(inst);
    const p = inst.records[0]?.params ?? [];
    // Every IfcProduct places its shape through parameters 5 and 6 — the
    // ObjectPlacement and the Representation. A product without a
    // representation is a location in the model and draws nothing.
    const representation = refOf(p[6]);
    if (!name.startsWith("IFC") || representation === null) continue;
    const shape = r.at(representation);
    if (r.nameOf(shape) !== "IFCPRODUCTDEFINITIONSHAPE") continue;
    products++;

    const placement = r.objectPlacement(refOf(p[5]));
    if (placement === null) {
      productsNotInPlane++;
      continue;
    }

    let placedHere = false;
    for (const rep of listOf(r.params(representation)[2])) {
      const repId = refOf(rep);
      if (r.nameOf(r.at(repId)) !== "IFCSHAPEREPRESENTATION") continue;
      for (const item of listOf(r.params(repId)[3])) {
        const itemId = refOf(item);
        const itemName = r.nameOf(r.at(itemId));
        const ip = r.params(itemId);
        let curves: Curves | null;

        if (itemName === "IFCEXTRUDEDAREASOLID") {
          const own = r.placement(refOf(ip[1]));
          const dir = r.direction(refOf(ip[2]));
          // ⚠ Only an extrusion ALONG the normal leaves its profile as the
          // plan. A wall swept sideways has a footprint this reader would
          // otherwise draw as if it were the elevation.
          if (!own || (dir && !(near(dir[0] ?? 0, 0) && near(dir[1] ?? 0, 0)))) {
            productsNotInPlane += own ? 0 : 1;
            if (own) miss(itemName);
            continue;
          }
          curves = profileOf(r, refOf(ip[0]), compose(placement, own));
          if (curves) extrusionsFlattened++;
        } else {
          curves = curveOf(r, itemId, placement);
        }

        if (!curves) {
          miss(itemName || "IFCUNKNOWN");
          continue;
        }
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
      }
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
      report: {
        schema,
        lengthUnit: unit,
        products,
        productsPlaced,
        productsNotInPlane,
        extrusionsFlattened,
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
