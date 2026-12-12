import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { surfaceDomain, surfacePointAt, type NurbsSurface } from "@amalgative/geometry-kernel";
import { importThreeDm, type ThreeDmImportResult, type ThreeDmLike } from "./threeDmImport";
import { readBrep, scaleBrepRead } from "./threeDmBrep";
import { exportThreeDm, type ThreeDmWriteLike } from "./threeDmExport";
import { mergeThreeDm, unitReceipt } from "../commands/file/mergeThreeDm";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";
import { loadKernel } from "../engine/scene/boolean";
import { solidMassProperties } from "../engine/scene/massProperties";
import { Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { entityBounds, type Entity, type EntityId, type SolidEntity } from "../engine/scene/entity";
import type { ImportedParams } from "../engine/scene/solid";
import type { BaseUnit } from "../engine/units/units";
import type { CommandDef } from "../commands/types";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ A 3DM MODEL ARRIVES IN THE DRAWING'S UNITS — `threeDmImport.ts`'s A7.
 *
 * Until 2026-09-23 every curve, point and body landed at the numbers the file
 * states, so a millimetre model in the default INCH drawing was 25.4× too big,
 * and every `.3dm` Draft wrote declared millimetres whatever the drawing was in
 * — so an inch drawing's 10-inch line opened in the 3DM authoring application
 * as 10 mm.
 *
 * ## ⚠⚠ The oracles are the SHAPES the tests asked for
 *
 * A 100 mm line is 100/25.4 inches; a 10×20×30 box is 6000·k³; a cylinder's
 * side sits at its radius from its axis. Each is written from what the fixture
 * was BUILT as, never from what the importer returned in another unit — a
 * conversion compared to itself cannot see a factor applied twice or not at all.
 *
 * ⚠ The McNeel models the 3DM authoring application itself wrote are the second
 * `describe`, which skips without the sample set (`siblingRepoNames.test.ts`
 * names what that costs).
 */

/** The binding as these tests build and read models with it — wider than either view. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

let threeDm: ThreeDmLike;
let writer: ThreeDmWriteLike;
let raw: Raw;

beforeAll(async () => {
  const { loadThreeDm, loadThreeDmWriter } = await import("./threeDmLoader");
  threeDm = await loadThreeDm();
  writer = await loadThreeDmWriter();
  raw = threeDm as Raw;
  // ⚠ A closed body's plan outline is projected by the manifold kernel.
  await loadKernel();
}, 120_000);

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `u${++n}` as EntityId;
};

const read = (bytes: Uint8Array, drawingUnit: BaseUnit): ThreeDmImportResult =>
  importThreeDm(bytes, ids(), threeDm, "model.3dm", drawingUnit);

/**
 * One model in the given openNURBS unit, as the bytes a drafter's file would be.
 *
 * ⚠ The unit is assigned as the enum MEMBER — a number writes `None`, measured.
 */
function modelIn(unit: string, add: (objects: Raw) => void): Uint8Array {
  const file = new raw.File3dm();
  file.settings().modelUnitSystem = raw.UnitSystem[unit];
  expect(file.settings().modelUnitSystem.value, `the premise: ${unit} was set`).toBe(
    raw.UnitSystem[unit].value,
  );
  add(file.objects());
  return new Uint8Array(file.toByteArray());
}

/**
 * Every kind of object the reader converts, at sizes chosen so no two lengths
 * coincide: a line, a circle, an arc, a NURBS curve, a point, a bulged
 * polyline and a closed box.
 */
function everything(unit: string): Uint8Array {
  return modelIn(unit, (o) => {
    o.add(new raw.LineCurve([0, 0, 0], [100, 0, 0]), null);
    o.add(raw.ArcCurve.createFromCircle(new raw.Circle([50, 40, 0], 25)), null);
    // ⚠ OFF the origin: an arc centred on it has its angles unchanged by a start
    // point left unconverted — measured, that mutant survived a centred arc.
    o.add(raw.ArcCurve.createFromArc(new raw.Arc(new raw.Circle([20, 10, 0], 7), Math.PI / 2)), null);
    o.add(
      raw.NurbsCurve.create(false, 3, [
        [0, 0, 0],
        [30, 60, 0],
        [70, -20, 0],
        [110, 10, 0],
      ]),
      null,
    );
    o.addPoint([12, 34, 0], null);
    // ⚠ A PLAIN polyline — the `isPolyline` branch, which the bulged one below
    // never reaches. Measured: without it, that branch's points went unconverted
    // and every test here passed.
    const pl = new raw.Polyline(3);
    pl.add(0, 80, 0);
    pl.add(30, 80, 0);
    pl.add(30, 95, 0);
    o.add(new raw.PolylineCurve(pl), null);
    // ⚠ A line THEN an arc: a PolyCurve of one arc is taken by the arc branch.
    const pc = new raw.PolyCurve();
    pc.appendLine(new raw.Line([0, -50, 0], [40, -50, 0]));
    pc.appendArc(raw.Arc.createFromPoints([40, -50, 0], [50, -40, 0], [40, -30, 0]));
    o.addCurve(pc, null);
    o.addBrep(raw.Brep.createFromBoundingBox(new raw.BoundingBox([0, 0, 0], [10, 20, 30])), null);
  });
}

function boundsOf(verts: readonly number[]): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, verts[i]!);
    max[i % 3] = Math.max(max[i % 3]!, verts[i]!);
  }
  return { min, max };
}

const byType = <T extends Entity["type"]>(r: ThreeDmImportResult, type: T): Extract<Entity, { type: T }>[] =>
  r.entities.filter((e): e is Extract<Entity, { type: T }> => e.type === type);

function context(drawing: Drawing) {
  const said: { text: string; severity?: string }[] = [];
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `m${++n}` as EntityId,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  return { ctx, said };
}

/**
 * Every length in `everything`'s model, as it must arrive: `k` is the size of
 * one FILE unit in DRAWING units, written by the test from the two units'
 * definitions — never read back from the importer.
 */
function expectEverythingAt(r: ThreeDmImportResult, k: number, label: string): void {
  const near = (got: number, want: number, what: string) =>
    expect(Math.abs(got - want), `${label}: ${what} — got ${got}, want ${want}`).toBeLessThanOrEqual(
      1e-9 * Math.max(1, Math.abs(want)),
    );
  expect(r.entities.map((e) => e.type), label).toEqual([
    "line",
    "circle",
    "arc",
    "spline",
    "point",
    "polyline",
    "polyline",
    "solid",
  ]);

  const [line] = byType(r, "line");
  near(line!.b.x, 100 * k, "the line's end");
  near(line!.a.x, 0, "the line's start");

  const [circle] = byType(r, "circle");
  near(circle!.center.x, 50 * k, "the circle's centre x");
  near(circle!.center.y, 40 * k, "the circle's centre y");
  near(circle!.radius, 25 * k, "the circle's radius");

  const [arc] = byType(r, "arc");
  near(arc!.radius, 7 * k, "the arc's radius");
  near(arc!.center.x, 20 * k, "the arc's centre x");
  near(arc!.startAngle, 0, "the arc's start angle");
  // ⚠ Angles are not lengths: a quarter turn stays a quarter turn.
  near(arc!.endAngle - arc!.startAngle, Math.PI / 2, "the arc's sweep");

  const [spline] = byType(r, "spline");
  const controls = spline!.nurbs!.controls;
  near(controls[1]!.x, 30 * k, "a control point x");
  near(controls[2]!.y, -20 * k, "a control point y");
  near(controls[3]!.x, 110 * k, "the last control point");
  // ⚠ The KNOTS are parameter space and must not move — a clamped cubic of four
  // controls on the 3DM library's default parameterisation.
  expect(spline!.nurbs!.knots.length, `${label}: knot count`).toBe(8);
  // The forward-compatibility polyline is the curve, in the same frame.
  near(spline!.points[0]!.x, 0, "the sampled curve's start");
  near(spline!.points[spline!.points.length - 1]!.x, 110 * k, "the sampled curve's end");

  const [point] = byType(r, "point");
  near(point!.at.x, 12 * k, "the point x");
  near(point!.at.y, 34 * k, "the point y");

  const [plain, poly] = byType(r, "polyline");
  const pv = plain!.vertices;
  expect(pv.length, `${label}: the plain polyline's vertices`).toBe(3);
  near(pv[0]!.y, 80 * k, "the plain polyline's first vertex");
  near(pv[1]!.x, 30 * k, "the plain polyline's corner");
  near(pv[2]!.y, 95 * k, "the plain polyline's end");
  const v = poly!.vertices;
  near(v[0]!.x, 0, "the polyline's first vertex x");
  near(v[0]!.y, -50 * k, "the polyline's first vertex y");
  near(v[1]!.x, 40 * k, "the polyline's corner");
  near(v[2]!.y, -30 * k, "the polyline's end");
  // ⚠ A bulge is a RATIO — a half circle is 1 in any unit.
  near(Math.abs(v[1]!.bulge ?? 0), 1, "the half-circle's bulge");

  const [solid] = byType(r, "solid") as SolidEntity[];
  const p = solid!.primitive as ImportedParams;
  const b = boundsOf(p.mesh.verts);
  for (const [i, size] of [10, 20, 30].entries()) {
    near(b.min[i]!, 0, `the box's min ${i}`);
    near(b.max[i]!, size * k, `the box's max ${i}`);
  }
  near(solidMassProperties(solid!).volume, 6000 * k ** 3, "the box's volume");
  // The plan outline is projected from the CONVERTED mesh. ⚠ In SINGLE
  // precision: the manifold kernel projects in float32 — measured, 10 comes
  // back exact (a float32 number) and 10/25.4 off by 2.3e-8 of itself.
  const plan = entityBounds(solid!);
  const float32 = (got: number, want: number, what: string) =>
    expect(Math.abs(got - want), `${label}: ${what}`).toBeLessThanOrEqual(1e-6 * Math.abs(want));
  float32(plan.maxX, 10 * k, "the plan outline x");
  float32(plan.maxY, 20 * k, "the plan outline y");
  for (const f of p.faces!) {
    // ⛔ Every face's mesh, rings AND exact surface in one frame: the surface's
    // control net spans exactly the face on a box, so its extent is the oracle.
    const s = (f.surface as { surface: NurbsSurface }).surface;
    const net = boundsOf(s.controls.flat().flatMap((q) => [q.x, q.y, q.z]));
    const mesh = boundsOf(f.mesh.verts);
    const ring = boundsOf(f.rings.flat().flatMap((q) => [q.x, q.y, q.z]));
    for (let i = 0; i < 3; i++) {
      near(net.max[i]!, mesh.max[i]!, "a face's surface against its mesh");
      near(ring.max[i]!, mesh.max[i]!, "a face's rings against its mesh");
      near(net.min[i]!, mesh.min[i]!, "a face's surface against its mesh (min)");
    }
  }
}

describe("⛔⛔ A7 — a model arrives in the DRAWING's units", () => {
  it("a MILLIMETRE model: unchanged in a millimetre drawing, 1/25.4 in an inch one", () => {
    const bytes = everything("Millimeters");
    const same = read(bytes, "millimeters");
    const inch = read(bytes, "inches");
    expectEverythingAt(same, 1, "mm → mm");
    expectEverythingAt(inch, 1 / 25.4, "mm → in");
    expectEverythingAt(read(bytes, "meters"), 1 / 1000, "mm → m");
    // ⚠ Knots and weights are parameter space and ratios: IDENTICAL whatever the unit.
    const nurbs = (r: ThreeDmImportResult) => byType(r, "spline")[0]!.nurbs!;
    expect(nurbs(inch).knots).toEqual(nurbs(same).knots);
    expect(nurbs(inch).weights).toEqual(nurbs(same).weights);
  });

  it("an INCH model: 25.4 in a millimetre drawing, unchanged in an inch one", () => {
    const bytes = everything("Inches");
    expectEverythingAt(read(bytes, "millimeters"), 25.4, "in → mm");
    expectEverythingAt(read(bytes, "inches"), 1, "in → in");
    expectEverythingAt(read(bytes, "feet"), 1 / 12, "in → ft");
  });

  it("a unit Draft has no word for is still SIZED: one yard is 36 inches", () => {
    const r = read(
      modelIn("Yards", (o) => o.add(new raw.LineCurve([0, 0, 0], [1, 0, 0]), null)),
      "inches",
    );
    const [line] = byType(r, "line");
    expect(line!.b.x).toBeCloseTo(36, 12);
    expect(unitReceipt(r.units)).toBe(
      "This model was drawn in a unit Draft has no name for, 914.4 mm. Draft has converted it to inches.",
    );
  });

  /**
   * ⚠ The three cases that keep the file's numbers — each must SAY so, and
   * each must actually keep them. A factor silently applied here would be a
   * guess at a size nobody stated.
   */
  it("a file with no unit, a custom unit, or a unitless drawing keeps the file's numbers", () => {
    const line = (unit: string) =>
      modelIn(unit, (o) => o.add(new raw.LineCurve([0, 0, 0], [100, 0, 0]), null));
    const none = read(line("None"), "inches");
    expect(byType(none, "line")[0]!.b.x).toBe(100);
    expect(unitReceipt(none.units)).toBe(
      "This model states no length unit. Its coordinates arrived unchanged.",
    );

    const custom = read(line("CustomUnits"), "inches");
    expect(custom.units.file, "the premise: the archive keeps CustomUnits").toBe("CustomUnits");
    expect(byType(custom, "line")[0]!.b.x).toBe(100);
    expect(unitReceipt(custom.units)).toBe(
      "This model is drawn in custom units whose size Draft cannot read. Its coordinates arrived unchanged.",
    );

    // ⚠ An INCH file: a millimetre one would read 100 even if a unitless
    // drawing were wrongly taken as millimetres, and hide it.
    const unitless = read(line("Inches"), "unitless");
    expect(byType(unitless, "line")[0]!.b.x).toBe(100);
    expect(unitReceipt(unitless.units)).toBe(
      "This drawing has no unit, so the model's coordinates arrived unchanged.",
    );
  });

  /**
   * ⚠⚠ **The tolerance travels with its geometry.** A face's surface carries
   * the tolerance it was built to, and each face its measured deviation; both
   * are lengths. Driven on `readBrep` directly so the deviation is non-zero —
   * a cylinder's side is meshed by the kernel, which misses it by a measured
   * amount, where a box's planar faces miss by nothing and would hide a factor.
   */
  it("scaleBrepRead moves the tolerance and the deviation with the coordinates", () => {
    const brep = raw.Brep.createFromCylinder(new raw.Cylinder(new raw.Circle(5), 12), true, true);
    const got = readBrep(brep, raw.MeshType.Any, { tessellation: 0.05, onSurface: 0.01 });
    if (!got.ok) throw new Error(`the cylinder was refused: ${got.refusal}`);
    const before = got.value;
    expect(before.worstDeviation, "the premise: a non-zero deviation").toBeGreaterThan(0);
    const k = 1 / 25.4;
    const after = scaleBrepRead(before, k);
    expect(after.worstDeviation).toBeCloseTo(before.worstDeviation * k, 15);
    for (const [i, f] of after.faces.entries()) {
      const was = before.faces[i]!;
      expect(f.worstDeviation).toBeCloseTo(was.worstDeviation * k, 15);
      const s = (f.surface as { surface: NurbsSurface }).surface;
      const w = (was.surface as { surface: NurbsSurface }).surface;
      expect(s.tolerance.tessellation).toBeCloseTo(w.tolerance.tessellation * k, 15);
      // ⚠ Knots and weights are not lengths.
      expect(s.knotsU).toEqual(w.knotsU);
      expect(s.weights).toEqual(w.weights);
    }
    // ⛔ The side's EXACT surface is at the converted radius — the shape the
    // cylinder was built as, 5 and 12 — not merely a copy scaled the same way.
    const side = after.faces.find((f) => {
      const s = (f.surface as { surface: NurbsSurface }).surface;
      return s.weights !== undefined;
    });
    expect(side, "the rational side face").toBeDefined();
    const s = (side!.surface as { surface: NurbsSurface }).surface;
    const d = surfaceDomain(s);
    for (let a = 0; a <= 4; a++) {
      for (let b = 0; b <= 4; b++) {
        const q = surfacePointAt(s, d.u[0] + ((d.u[1] - d.u[0]) * a) / 4, d.v[0] + ((d.v[1] - d.v[0]) * b) / 4);
        expect(Math.hypot(q.x, q.y)).toBeCloseTo(5 * k, 12);
        expect(q.z).toBeGreaterThanOrEqual(-1e-12);
        expect(q.z).toBeLessThanOrEqual(12 * k + 1e-12);
      }
    }
    expect(scaleBrepRead(before, 1), "a factor of 1 is the read untouched").toBe(before);
  });
});

describe("⛔ the RECEIPT — what the model was drawn in, and what it became", () => {
  it("is said on every import, at info, before the count", () => {
    const { ctx, said } = context(new Drawing("d", "D"));
    expect(mergeThreeDm(ctx, read(everything("Millimeters"), "inches"))).toBe(true);
    expect(said[0]).toEqual({
      text: "This model was drawn in millimeters. Draft has converted it to inches.",
      severity: "info",
    });
    expect(said[1]!.text).toMatch(/^Imported 8 entities/);
  });

  it("⚠ is said when the units AGREE too — its absence would mean something", () => {
    const { ctx, said } = context(new Drawing("d", "D"));
    mergeThreeDm(ctx, read(everything("Inches"), "inches"));
    /**
     * ⛔ **This said "Draft has converted it to inches"** — of an inch model in
     * an inch drawing, describing a conversion that did not happen (the 0.6.4
     * drive test). A factor of 1 is a model arriving at its own size, and the
     * receipt now says so.
     */
    const texts = said.map((s) => s.text);
    expect(texts).toContain(
      "This model was drawn in inches, the same unit as this drawing, so it arrived at its own size.",
    );
    expect(texts.some((t) => t.includes("converted")), texts.join("\n")).toBe(false);
  });

  it("⚠ and in French: the same-size sentence, and the units in lower case", () => {
    setLanguageSource(() => "fr-FR");
    try {
      expect(unitReceipt(read(everything("Millimeters"), "millimeters").units)).toBe(
        "Ce modèle a été dessiné en millimètres, l'unité de ce dessin : il est donc arrivé à sa propre taille.",
      );
      expect(unitReceipt(read(everything("Millimeters"), "inches").units)).toBe(
        "Ce modèle a été dessiné en millimètres. Draft l'a converti en pouces.",
      );
    } finally {
      resetLanguageSource();
    }
  });

  it("⚠ is NOT said when nothing landed — nothing was converted", () => {
    const { ctx, said } = context(new Drawing("d", "D"));
    const r = read(
      modelIn("Millimeters", (o) => o.addBrep(raw.Brep.createFromSphere(new raw.Sphere([0, 0, 0], 1)), null)),
      "inches",
    );
    expect(r.entities, "the premise: a sphere with no stored mesh is refused").toEqual([]);
    mergeThreeDm(ctx, r);
    expect(said.some((s) => s.text.includes("converted"))).toBe(false);
  });
});

describe("⛔⛔ 3DM EXPORT declares the drawing's unit", () => {
  const drawingWithLine = (): Drawing => {
    const d = new Drawing("d", "units");
    d.addMany([
      { ...(read(everything("Millimeters"), "millimeters").entities[0] as Entity), id: "x1" as EntityId },
    ]);
    return d;
  };

  it("each Draft unit is written as openNURBS's own, and the numbers are NOT converted", () => {
    const want: Record<BaseUnit, string> = {
      unitless: "None",
      inches: "Inches",
      feet: "Feet",
      millimeters: "Millimeters",
      centimeters: "Centimeters",
      meters: "Meters",
    };
    for (const [unit, name] of Object.entries(want) as [BaseUnit, string][]) {
      const out = exportThreeDm(drawingWithLine(), writer, unit);
      const file = raw.File3dm.fromByteArray(out.bytes!);
      expect(file.settings().modelUnitSystem.value, `${unit} → ${name}`).toBe(raw.UnitSystem[name].value);
      expect(out.unit).toBe(name);
      // ⚠ Declared, never applied — STEP's rule: the drawing's 100 stays 100.
      expect(file.objects().get(0).geometry().pointAtEnd[0], unit).toBe(100);
    }
  });
});

describe("⛔⛔ 3DM → Draft → 3DM keeps the model's SIZE", () => {
  /**
   * A millimetre model through an INCH drawing — the default one, and the
   * case both halves got wrong. Out of Draft it declares inches, so its
   * numbers are 1/25.4 of the source's; the size in millimetres is the same.
   */
  it("a millimetre model through an inch drawing comes back 100 mm long and 10×20×30", () => {
    const source = everything("Millimeters");
    const inDrawing = read(source, "inches");
    const d = new Drawing("d", "roundtrip");
    d.addMany(inDrawing.entities);
    const out = exportThreeDm(d, writer, "inches");
    const file = raw.File3dm.fromByteArray(out.bytes!);
    expect(file.settings().modelUnitSystem.value).toBe(raw.UnitSystem.Inches.value);

    // Read with the LIBRARY, not Draft's reader: the file's own claim, in its unit.
    const mmPerFileUnit = 25.4;
    const objects = file.objects();
    let line = null as Raw;
    let mesh = null as Raw;
    for (let i = 0; i < objects.count; i++) {
      const g = objects.get(i).geometry();
      if (g.objectType === raw.ObjectType.Curve && !line) line = g;
      if (g.objectType === raw.ObjectType.Mesh) mesh = g;
    }
    expect(line.pointAtEnd[0] * mmPerFileUnit).toBeCloseTo(100, 9);
    // ⚠ A mesh's vertices are FLOAT32 in the archive (`threeDmBrep.test.ts`
    // measured the same), so the box is held to single precision: 10 mm came
    // back 9.99999977, 2.3e-8 of itself. A lost 25.4 is 96% of it.
    const box = mesh.getBoundingBox();
    for (const [i, size] of [10, 20, 30].entries()) {
      expect(Math.abs((box.max[i] * mmPerFileUnit) / size - 1), `the box's ${i}`).toBeLessThan(1e-6);
    }

    // …and Draft's reader, into a millimetre drawing, agrees.
    const back = read(new Uint8Array(out.bytes!), "millimeters");
    const [again] = byType(back, "line");
    expect(again!.b.x).toBeCloseTo(100, 9);
    expect(byType(back, "circle")[0]!.radius).toBeCloseTo(25, 9);
  });
});

const CORPUS = corpusPath("mcneel-samples/");
const bytesOf = (name: string): Uint8Array => new Uint8Array(readFileSync(CORPUS + name));

/**
 * ⚠⚠ THE 3DM AUTHORING APPLICATION'S OWN SAMPLE MODELS. Five of the six are
 * millimetres and `v7_my_curves.3dm` is inches — measured through the binding,
 * and asserted here first so a changed sample set says so rather than passing
 * vacuously.
 *
 * The extents are the file's own numbers, measured once through a UNITLESS
 * drawing (no conversion) and written down: `v7_my_curves.3dm`'s line runs
 * (1, 2) → (5, 3) and its four curves span x −4…10, y −5…7; `v7_my_brep.3dm`'s
 * twisted box spans x 0…10, y 0…8 in plan with a volume of 749.008 (the figure
 * `threeDmBrep.ts` records for its inward-facing file).
 */
withPrivate([CORPUS]).describe("⛔ A7 on the 3DM authoring application's own sample models", () => {
  it("each model's unit is the one it was measured in", () => {
    const want: Record<string, string> = {
      "v6_rhino_logo.3dm": "Millimeters",
      "v7_my_brep.3dm": "Millimeters",
      "v7_my_curves.3dm": "Inches",
      "v7_my_surfaces.3dm": "Millimeters",
      "v7_my_trimmed_surface.3dm": "Millimeters",
      "v8_caps_and_joins.3dm": "Millimeters",
    };
    for (const [f, unit] of Object.entries(want)) {
      expect(importThreeDm(bytesOf(f), ids(), threeDm, f, "inches").units.file, f).toBe(unit);
    }
  }, 120_000);

  it("the INCH curves: as drawn in an inch drawing, ×25.4 in a millimetre one", () => {
    for (const [unit, k] of [
      ["inches", 1],
      ["millimeters", 25.4],
    ] as const) {
      const r = read(bytesOf("v7_my_curves.3dm"), unit);
      const [line] = byType(r, "line");
      expect(line!.a.x, unit).toBeCloseTo(1 * k, 9);
      expect(line!.a.y, unit).toBeCloseTo(2 * k, 9);
      expect(line!.b.x, unit).toBeCloseTo(5 * k, 9);
      expect(line!.b.y, unit).toBeCloseTo(3 * k, 9);
      const all = r.entities.map((e) => entityBounds(e));
      expect(Math.min(...all.map((b) => b.minX)), unit).toBeCloseTo(-4 * k, 9);
      expect(Math.max(...all.map((b) => b.maxX)), unit).toBeCloseTo(10 * k, 9);
      expect(Math.min(...all.map((b) => b.minY)), unit).toBeCloseTo(-5 * k, 9);
      expect(Math.max(...all.map((b) => b.maxY)), unit).toBeCloseTo(7 * k, 9);
    }
    const { ctx, said } = context(new Drawing("d", "D"));
    mergeThreeDm(ctx, read(bytesOf("v7_my_curves.3dm"), "millimeters"));
    expect(said[0]).toEqual({
      text: "This model was drawn in inches. Draft has converted it to millimeters.",
      severity: "info",
    });
  }, 120_000);

  it("the MILLIMETRE twisted box: 10 × 8 in plan and 749.008 in a millimetre drawing, /25.4 in an inch one", () => {
    for (const [unit, k] of [
      ["millimeters", 1],
      ["inches", 1 / 25.4],
    ] as const) {
      const r = read(bytesOf("v7_my_brep.3dm"), unit);
      const [solid] = byType(r, "solid") as SolidEntity[];
      // ⚠ The plan outline is float32 — see `expectEverythingAt` — so it is
      // held relatively; the MESH, in double, is held tight.
      const b = entityBounds(solid!);
      expect(Math.abs(b.minX), unit).toBeLessThan(1e-6);
      expect(Math.abs(b.maxX / (10 * k) - 1), unit).toBeLessThan(1e-6);
      expect(Math.abs(b.maxY / (8 * k) - 1), unit).toBeLessThan(1e-6);
      const m = boundsOf((solid!.primitive as ImportedParams).mesh.verts);
      expect(m.max[0], unit).toBeCloseTo(10 * k, 12);
      expect(m.max[1], unit).toBeCloseTo(8 * k, 12);
      // ⚠ Relative: 749.008 in³ ÷ 25.4³ is 0.0457, and toBeCloseTo is absolute.
      const volume = solidMassProperties(solid!).volume;
      expect(Math.abs(volume / (749.008 * k ** 3) - 1), unit).toBeLessThan(1e-6);
    }
  }, 120_000);

  it("the logo's stored-mesh deviation is a length, and converts with its geometry", () => {
    const mm = read(bytesOf("v6_rhino_logo.3dm"), "millimeters").breps.fileMeshDeviation;
    const inch = read(bytesOf("v6_rhino_logo.3dm"), "inches").breps.fileMeshDeviation;
    // Measured through a unitless drawing: 0.02581992030624846, the file's number.
    expect(mm).toBeCloseTo(0.02581992030624846, 12);
    expect(inch).toBeCloseTo(0.02581992030624846 / 25.4, 12);
  }, 240_000);

  it("the inch curves through a millimetre drawing and back out keep their size in inches", () => {
    const d = new Drawing("d", "corpus");
    d.addMany(read(bytesOf("v7_my_curves.3dm"), "millimeters").entities);
    const out = exportThreeDm(d, writer, "millimeters");
    const back = read(new Uint8Array(out.bytes!), "inches");
    const [line] = byType(back, "line");
    expect(line!.a.x).toBeCloseTo(1, 9);
    expect(line!.b.x).toBeCloseTo(5, 9);
    expect(line!.b.y).toBeCloseTo(3, 9);
  }, 120_000);
});
