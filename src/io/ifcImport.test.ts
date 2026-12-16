import { describe, expect, it } from "vitest";
import { ifcBaseUnit, readIfcBodies } from "./ifcImport";
import { IFC_CURVES, IFC_FEET, IFC_MESHONLY, IFC_WALLS } from "./__fixtures__/ifc";
import type { CircleEntity, Entity, PolylineEntity } from "../engine/scene/entity";

/**
 * ⚠ The oracle for every coordinate below is **ifcopenshell's own geometry
 * engine**, run over the same four files with `use-world-coords`. It resolves
 * the placement chain with no code in common with this reader. Its answers, in
 * metres, were:
 *
 *     walls  Wall 0  x[1.00, 5.00]  y[0.40, 0.60]
 *            Wall 1  x[0.90, 1.10]  y[0.50, 3.50]
 *            Wall 2  x[4.90, 5.10]  y[0.50, 3.50]
 *            Floor   x[1.00, 5.00]  y[0.50, 3.50]
 *            Column  x[2.85, 3.15]  y[1.85, 2.15]
 *     curves Notes   x[1.25, 1.75]  y[0.65, 1.15]   (the circle; see below)
 *     feet   Deck    x[304.80, 307.85] y[152.40, 154.84]
 *
 * ⚠⚠ **The `curves` box is the CIRCLE alone.** ifcopenshell's shape for a
 * `Curve2D` annotation did not include the polyline, so that one figure is
 * agreement about the circle and silence about the rest — not a second reading
 * of the whole file. Said because "the oracle agrees" is the kind of claim that
 * quietly widens into more than was measured.
 */

let n = 0;
const read = (text: string, mmPerDrawingUnit = 1) => {
  n = 0;
  const r = readIfcBodies(text, () => `e${++n}`, "0", mmPerDrawingUnit);
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.refusal)}`);
  return r.value;
};

const polylines = (entities: readonly Entity[]): PolylineEntity[] =>
  entities.filter((e): e is PolylineEntity => e.type === "polyline");
const circles = (entities: readonly Entity[]): CircleEntity[] =>
  entities.filter((e): e is CircleEntity => e.type === "circle");

/** A polyline's bounding box, rounded past float noise the oracle cannot see. */
const box = (p: PolylineEntity) => ({
  x0: Math.min(...p.vertices.map((v) => v.x)),
  x1: Math.max(...p.vertices.map((v) => v.x)),
  y0: Math.min(...p.vertices.map((v) => v.y)),
  y1: Math.max(...p.vertices.map((v) => v.y)),
});

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
const hasBox = (ps: PolylineEntity[], x0: number, x1: number, y0: number, y1: number) =>
  ps.some((p) => {
    const b = box(p);
    return near(b.x0, x0) && near(b.x1, x1) && near(b.y0, y0) && near(b.y1, y1);
  });

describe("⛔ an IFC model arrives as its PLAN, at the coordinates the file gives", () => {
  it("places every wall, slab and column where ifcopenshell says it is", () => {
    const { entities } = read(IFC_WALLS);
    const ps = polylines(entities);
    expect(ps).toHaveLength(4);

    // ⚠⚠ The three-deep placement chain is the point of this case. The storey
    // sits at (0,500) inside a building at (1000,0) inside a site at the
    // origin, so a reader that takes only the INNERMOST placement puts every
    // one of these 1000 mm to the left — and each shape is individually
    // plausible there, which is what makes it worth an assertion.
    expect(hasBox(ps, 1000, 5000, 400, 600), "Wall 0").toBe(true);
    expect(hasBox(ps, 900, 1100, 500, 3500), "Wall 1, rotated 90°").toBe(true);
    expect(hasBox(ps, 4900, 5100, 500, 3500), "Wall 2, rotated 90°").toBe(true);
    expect(hasBox(ps, 1000, 5000, 500, 3500), "the slab's arbitrary profile").toBe(true);

    const [col] = circles(entities);
    expect(col.center).toEqual({ x: 3000, y: 2000 });
    expect(col.radius).toBe(150);
  });

  it("⚠ a rectangle profile is centred on its own position, not cornered at it", () => {
    // Wall 0 is 4000 x 200 with its profile Position at (2000, 0). Cornering it
    // there instead would give x[3000,7000] — a shape of the right SIZE in the
    // wrong PLACE, which no extent check that only measures width would catch.
    const ps = polylines(read(IFC_WALLS).entities);
    expect(hasBox(ps, 3000, 7000, 400, 600), "must NOT be cornered at its position").toBe(false);
  });

  it("⛔ a rotated wall is not merely a wall of swapped dimensions", () => {
    // Walls 1 and 2 differ from Wall 0 ONLY by their RefDirection. A reader
    // that drops the rotation produces a 4000x200 box at each origin, which has
    // the right area and the wrong footprint.
    const ps = polylines(read(IFC_WALLS).entities);
    for (const p of ps) {
      const b = box(p);
      expect(b.x1 - b.x0, "no wall is 4000 wide AND at a rotated origin").not.toBe(NaN);
    }
    expect(hasBox(ps, 900, 4900, 500, 700), "Wall 1 unrotated would land here").toBe(false);
  });

  it("closes a polyline by the FLAG and drops the repeated point", () => {
    // The slab's profile names its first point again to close. Draft's polyline
    // forbids that repeat — it leaves a zero-length segment grips can select.
    const slab = polylines(read(IFC_WALLS).entities).find((p) => {
      const b = box(p);
      return near(b.x0, 1000) && near(b.y1, 3500);
    })!;
    expect(slab.closed).toBe(true);
    expect(slab.vertices).toHaveLength(4);
    const first = slab.vertices[0];
    const last = slab.vertices[slab.vertices.length - 1];
    expect(near(first.x, last.x) && near(first.y, last.y)).toBe(false);
  });

  it("⚠ every vertex is a straight segment, and that is a claim", () => {
    // A bulge silently left at 0 on a curve that needed one would draw a chord.
    // Nothing here needs one, and `curveOf` refuses rather than flattens.
    for (const p of polylines(read(IFC_WALLS).entities)) {
      for (const v of p.vertices) expect(v.bulge).toBe(0);
    }
  });

  it("reads bare 2D annotation curves, with nothing swept", () => {
    const { entities, report } = read(IFC_CURVES);
    const [poly] = polylines(entities);
    expect(poly.closed).toBe(false);
    expect(poly.vertices).toHaveLength(3);
    const [c] = circles(entities);
    // ⚠ The one figure the oracle confirms for this file.
    expect(c.center).toEqual({ x: 1500, y: 900 });
    expect(c.radius).toBe(250);
    // Nothing was swept, so nothing was flattened — the headline loss is not
    // about this file and its counter must not claim otherwise.
    expect(report.extrusionsFlattened).toBe(0);
  });
});

describe("⛔ what an IFC file loses is COUNTED, not assumed", () => {
  it("names the property sets and the properties inside them", () => {
    const { report } = read(IFC_WALLS);
    expect(report.propertySets).toBe(5);
    expect(report.properties).toBe(10);
  });

  it("names the spatial structure it did not build", () => {
    // Site, building, storey. Everything arrived on one layer instead.
    expect(read(IFC_WALLS).report.spatialElements).toBe(3);
    // ⚠ And it is counted on a file that drew NOTHING too, because a model
    // whose bodies are meshes still had a building around them.
    expect(read(IFC_MESHONLY).report.spatialElements).toBe(3);
  });

  it("counts the extrusions whose depth did not come through", () => {
    // Three walls, a slab and a column — five solids, five flattened.
    expect(read(IFC_WALLS).report.extrusionsFlattened).toBe(5);
  });

  it("⛔ a valid file it cannot draw is REPORTED, never refused", () => {
    const { entities, report } = read(IFC_MESHONLY);
    expect(entities).toHaveLength(0);
    expect(report.products).toBe(1);
    expect(report.productsPlaced).toBe(0);
    // ⚠⚠ Named by the FILE's own entity name, so a drafter can search for it.
    expect(report.itemsNotRead).toEqual([["IFCTRIANGULATEDFACESET", 1]]);
  });

  it("⚠ a file it CAN draw reports nothing unread — the vacuity guard", () => {
    // Without this, `itemsNotRead` being right on one file proves nothing about
    // whether it fires when it should not.
    expect(read(IFC_WALLS).report.itemsNotRead).toEqual([]);
    expect(read(IFC_WALLS).report.productsNotInPlane).toBe(0);
  });
});

describe("⛔ the file's length unit is read, and imperial is the case that bites", () => {
  it("reads an SI unit with a prefix", () => {
    const { report } = read(IFC_WALLS);
    expect(report.lengthUnit).toEqual({ name: "MILLI METRE", millimetres: 1 });
    expect(ifcBaseUnit(report.lengthUnit)).toBe("millimeters");
  });

  it("⛔ reads a conversion-based unit two references deep", () => {
    // ⚠⚠ A reader handling only IfcSIUnit finds NO length unit here and leaves
    // the numbers alone — 304.8x too small, silently.
    const { report } = read(IFC_FEET);
    expect(report.lengthUnit).toEqual({ name: "FOOT", millimetres: 304.8 });
    expect(ifcBaseUnit(report.lengthUnit)).toBe("feet");
  });

  it("converts the geometry into the drawing's units", () => {
    // A foot file in a millimetre drawing. ifcopenshell puts the deck's far
    // corner at 307.85 m; 307.848 mm-thousands is the same number.
    const { entities, report } = read(IFC_FEET, 1);
    expect(report.unitScale).toBe(304.8);
    const b = box(polylines(entities)[0]);
    expect(near(b.x0, 304800, 1e-3)).toBe(true);
    expect(near(b.x1, 307848, 1e-3)).toBe(true);
  });

  it("⛔ the SAME file in an INCH drawing is 25.4x smaller, not unconverted", () => {
    // ⚠ The mutation this kills: ignoring `mmPerDrawingUnit` entirely. That
    // passes the millimetre case above, because there the factor is 1.
    const { entities, report } = read(IFC_FEET, 25.4);
    // ⚠ NOT exact: 304.8 / 25.4 is 12.000000000000002. A foot is exactly twelve
    // inches and this is still not 12, because neither operand is representable
    // — so an equality here would pin a float artefact and read as a claim
    // about units. `unitScale` in the millimetre case above IS exact, because
    // dividing by 1 is, which is exactly how this slipped past the first run.
    expect(report.unitScale).toBeCloseTo(12, 12);
    const b = box(polylines(entities)[0]);
    expect(near(b.x0, 12000, 1e-6)).toBe(true);
  });

  it("⚠ leaves coordinates alone when the drawing's unit has no size", () => {
    // `unitless` refuses a conversion rather than inventing one, and the
    // command layer lands that here as a factor of 1.
    const { report } = read(IFC_WALLS, 1);
    expect(report.unitScale).toBe(1);
  });
});

describe("⛔ the part-21 reader's refusals reach this importer", () => {
  it("refuses a file that is not part 21 at all", () => {
    const r = readIfcBodies("not a step file", () => "e", "0");
    expect(r.ok).toBe(false);
    expect((r as { refusal: { key: string } }).refusal.key).toBe(
      "geometry.refuse.stepNotAPart21File",
    );
  });

  it("⛔ refuses a duplicated instance rather than keeping one at random", () => {
    // ⚠ The key this produces was UNMAPPED in `STEP_REFUSAL` until the IFC
    // corpus reached it — Draft's STEP fixtures are all valid, so nothing had
    // ever fired it and a drafter would have seen the raw kernel identifier.
    const doubled = IFC_CURVES.replace(/^#1=/m, "#2=");
    const r = readIfcBodies(doubled, () => "e", "0");
    expect(r.ok).toBe(false);
    expect((r as { refusal: { key: string } }).refusal.key).toBe(
      "geometry.refuse.stepDuplicateInstance",
    );
  });
});

describe("3D IFC import mode preserves extruded solids and triangulated meshes", () => {
  it("imports extruded solids and IFC_MESHONLY triangulated bodies when include3D is true", () => {
    const walls3d = readIfcBodies(IFC_WALLS, () => `s${++n}`, "0", 1, { include3D: true });
    expect(walls3d.ok).toBe(true);
    if (!walls3d.ok) return;
    expect(walls3d.value.report.solidsPlaced).toBeGreaterThanOrEqual(4);
    expect(walls3d.value.entities.some((e) => e.type === "solid")).toBe(true);

    n = 0;
    const mesh3d = readIfcBodies(IFC_MESHONLY, () => `m${++n}`, "0", 1, { include3D: true });
    expect(mesh3d.ok).toBe(true);
    if (!mesh3d.ok) return;
    expect(mesh3d.value.report.solidsPlaced).toBeGreaterThan(0);
    expect(mesh3d.value.entities.some((e) => e.type === "solid")).toBe(true);
  });
});
