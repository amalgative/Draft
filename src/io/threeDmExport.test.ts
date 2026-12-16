import { beforeAll, describe, expect, it } from "vitest";
import { contractKnots, exportThreeDm, hasThreeDmContent, type ThreeDmWriteLike } from "./threeDmExport";
import { importThreeDm, type ThreeDmLike } from "./threeDmImport";
import { Drawing } from "../engine/scene/drawing";
import { makeLayer } from "../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePoint,
  makePolyline,
  makeSpline,
  type Entity,
  type EntityId,
  type SolidEntity,
} from "../engine/scene/entity";
import type { SolidPrimitive } from "../engine/scene/solid";
import { pt } from "../engine/geometry/vec";

/**
 * `.3dm` EXPORT (spec.md §13) — the writer, checked by reading back.
 *
 * ## ⚠⚠ WHAT THIS SUITE IS AN ORACLE FOR, AND WHAT IT IS NOT
 *
 * **It is not evidence that the 3DM authoring application can open these
 * files.** openNURBS is on both sides of the byte stream, exactly as
 * `threeDmRealModels.test.ts` says of the reading direction, and no independent
 * `.3dm` implementation is present on this machine to disagree with it. **A
 * shared misunderstanding of the format would pass every test below.**
 *
 * ⚠ **What it IS an oracle for is the mapping, and that is where the defects
 * live.** `threeDmExport.ts` and `threeDmImport.ts` are independently written
 * Draft code that share no geometry helper, so a wrong knot direction, a dropped
 * weight or a misplaced arc is caught by the other half disagreeing. And the
 * reader is a **calibrated** instrument rather than a hopeful one: its A2–A6
 * were settled against six models the 3DM authoring application itself wrote.
 *
 * ⚠ **Every assertion here is on the GEOMETRY, never on the byte count.** A file
 * that is the right size and the wrong shape is the failure this format invites.
 */

let threeDm: ThreeDmWriteLike;
let reader: ThreeDmLike;

beforeAll(async () => {
  const { loadThreeDm, loadThreeDmWriter } = await import("./threeDmLoader");
  threeDm = await loadThreeDmWriter();
  reader = await loadThreeDm();
});

const ids = (): (() => EntityId) => {
  let n = 0;
  return () => `r${++n}` as EntityId;
};

/** Export a drawing and read it straight back through Draft's own reader. */
function roundTrip(d: Drawing): {
  out: ReturnType<typeof exportThreeDm>;
  back: ReturnType<typeof importThreeDm>;
} {
  const out = exportThreeDm(d, threeDm, "millimeters");
  expect(out.bytes, "the writer produced no bytes at all").toBeTruthy();
  const back = importThreeDm(out.bytes!, ids(), reader, "", "unitless");
  return { out, back };
}

const drawingOf = (...entities: Entity[]): Drawing => {
  const d = new Drawing("d", "test");
  d.addMany(entities);
  return d;
};

/** The one entity the reader gave back, insisting there is exactly one. */
function only(back: ReturnType<typeof importThreeDm>): Entity {
  expect(back.entities, `expected one entity, got ${back.entities.length}`).toHaveLength(1);
  return back.entities[0]!;
}

const near = (a: number, b: number, tol = 1e-6): void => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("what goes out exactly", () => {
  it("a line keeps both endpoints", () => {
    const d = drawingOf(makeLine("e1" as EntityId, pt(1, 2), pt(30, -4), "0"));
    const { back } = roundTrip(d);
    const e = only(back);
    expect(e.type).toBe("line");
    if (e.type !== "line") return;
    near(e.a.x, 1);
    near(e.a.y, 2);
    near(e.b.x, 30);
    near(e.b.y, -4);
  });

  it("a circle comes back a CIRCLE, not a full-turn arc", () => {
    const d = drawingOf(makeCircle("e1" as EntityId, pt(7, -3), 12.5, "0"));
    const e = only(roundTrip(d).back);
    // ⚠ The reader asks `isCircle` before `isArc` (its A1) precisely because a
    // circle answers both. This asserts the writer put a real circle there for
    // that order to find — a full-turn arc would also satisfy a radius check.
    expect(e.type).toBe("circle");
    if (e.type !== "circle") return;
    near(e.center.x, 7);
    near(e.center.y, -3);
    near(e.radius, 12.5);
  });

  /**
   * ⚠⚠ **THE ARC'S PLACE ON ITS CIRCLE, WHICH IS THE THING `new Arc(circle,
   * sweep)` GETS WRONG.** That constructor starts every arc at the plane's
   * x-axis, so an arc from 90° to 180° comes back running 0° to 90° — right
   * centre, right radius, right sweep, wrong quadrant. A test that checked only
   * the radius and the sweep would pass against exactly that defect.
   */
  it("an arc keeps its START and END, not just its sweep", () => {
    const start = Math.PI / 2;
    const end = Math.PI;
    const d = drawingOf(makeArc("e1" as EntityId, { center: pt(5, 5), radius: 10, startAngle: start, endAngle: end }, "0"));
    const e = only(roundTrip(d).back);
    expect(e.type).toBe("arc");
    if (e.type !== "arc") return;
    near(e.center.x, 5, 1e-5);
    near(e.center.y, 5, 1e-5);
    near(e.radius, 10, 1e-5);
    // The endpoints are what a drafter can see, so they are what is asserted.
    near(e.center.x + e.radius * Math.cos(e.startAngle), 5, 1e-5);
    near(e.center.y + e.radius * Math.sin(e.startAngle), 15, 1e-5);
    near(e.center.x + e.radius * Math.cos(e.endAngle), -5, 1e-5);
    near(e.center.y + e.radius * Math.sin(e.endAngle), 5, 1e-5);
  });

  it("an arc in the fourth quadrant is not silently reflected", () => {
    // A wrap: the end angle is numerically below the start.
    const d = drawingOf(
      makeArc("e1" as EntityId, { center: pt(0, 0), radius: 4, startAngle: (3 * Math.PI) / 2, endAngle: Math.PI / 4 }, "0"),
    );
    const e = only(roundTrip(d).back);
    if (e.type !== "arc") throw new Error("not an arc");
    near(e.center.y + e.radius * Math.sin(e.startAngle), -4, 1e-5);
    near(e.center.x + e.radius * Math.cos(e.endAngle), 4 * Math.SQRT1_2, 1e-5);
  });

  it("a straight polyline keeps every vertex and its closed flag", () => {
    const v = [pt(0, 0), pt(10, 0), pt(10, 8), pt(0, 8)].map((p) => ({ ...p, bulge: 0 }));
    const d = drawingOf(makePolyline("e1" as EntityId, v, true, "0"));
    const e = only(roundTrip(d).back);
    expect(e.type).toBe("polyline");
    if (e.type !== "polyline") return;
    expect(e.closed).toBe(true);
    // ⚠ Four, not five: the reader drops the repeated closing vertex because
    // `closed` carries it. A fifth would be a zero-length segment at every
    // corner count.
    expect(e.vertices).toHaveLength(4);
    near(e.vertices[2]!.x, 10);
    near(e.vertices[2]!.y, 8);
  });

  /**
   * ⚠⚠ **A BULGE IS AN ARC AND MUST NOT COME BACK AS CHORDS.** The cheap writer
   * flattens bulges into the point list; the file still opens, the shape still
   * looks about right, and a fillet has quietly become a straight line. This
   * measures the SAGITTA — the bulge's own bulge — which a chord cannot have.
   */
  it("a bulged polyline keeps the arc, measured by its sagitta", () => {
    const v = [
      { ...pt(0, 0), bulge: 1 }, // a semicircle up to (10, 0)
      { ...pt(10, 0), bulge: 0 },
    ];
    const d = drawingOf(makePolyline("e1" as EntityId, v, false, "0"));
    const { out, back } = roundTrip(d);
    // Not counted as approximated — this path is exact.
    expect(out.approximated.get("polylineBulge")).toBeUndefined();
    expect(back.entities.length).toBeGreaterThan(0);
    // The PolyCurve reads back as one curve. Whatever entity kind it lands on,
    // it must pass through the semicircle's apex at (5, 5).
    const apex = highestPointOf(back.entities[0]!);
    near(apex, 5, 0.05);
  });

  it("a control-vertex spline keeps degree, controls and knots", () => {
    const nurbs = {
      degree: 3,
      controls: [pt(0, 0), pt(1, 5), pt(6, 5), pt(8, 0)],
      knots: [0, 0, 0, 0, 1, 1, 1, 1],
    };
    const d = drawingOf(makeSpline("e1" as EntityId, { points: [], closed: false }, "0", nurbs));
    const e = only(roundTrip(d).back);
    expect(e.type).toBe("spline");
    if (e.type !== "spline" || !e.nurbs) throw new Error("no nurbs came back");
    expect(e.nurbs.degree).toBe(3);
    expect(e.nurbs.controls).toHaveLength(4);
    near(e.nurbs.controls[1]!.x, 1, 1e-5);
    near(e.nurbs.controls[1]!.y, 5, 1e-5);
    near(e.nurbs.controls[3]!.x, 8, 1e-5);
  });

  /**
   * ⚠⚠ **THE WEIGHTS, WHICH ARE SILENTLY DISCARDED WITHOUT `makeRational()`.**
   *
   * Measured before this test was written: `points().set(i, [wx, wy, wz, w])` on
   * a curve that has not been made rational reads back with `w = 1` and the
   * point unmoved — **no error, no warning.** The 3DM authoring application's
   * own arcs and circles are rational, so this is the defect that would ruin the
   * commonest curves while leaving a file that opens cleanly.
   */
  /**
   * ⚠⚠ **A RATIONAL QUARTER-CIRCLE COMES BACK AS AN ARC, AND THAT IS THE
   * ASSERTION.** The standard conic control net — three points, weights
   * `1, √2/2, 1` — is a circular arc **only because of the middle weight.**
   * Drop the weight and the same three control points describe a parabola:
   * still a smooth curve, still opens cleanly, radius wrong everywhere.
   *
   * ⚠ So openNURBS answering `isCircle`/`isArc` on the way back **is** the
   * measurement that the weight survived, and it is a far sharper one than
   * reading the number back would be — it is checked by the geometry library
   * rather than by this file's arithmetic.
   *
   * ⚠ Written after the first version of this test asserted a `nurbs` came back
   * and failed: the reader's A1 order asks `isCircle` before it ever reaches
   * `toNurbsCurve`. **The expectation was the wrong half.**
   */
  it("⚠⚠ a rational quarter-circle returns as an ARC — which only the weight makes true", () => {
    const w = Math.SQRT1_2;
    const nurbs = {
      degree: 2,
      controls: [pt(10, 0), pt(10, 10), pt(0, 10)],
      knots: [0, 0, 0, 1, 1, 1],
      weights: [1, w, 1],
    };
    const d = drawingOf(makeSpline("e1" as EntityId, { points: [], closed: false }, "0", nurbs));
    const e = only(roundTrip(d).back);
    expect(e.type, "a dropped weight turns this conic into a parabola").toBe("arc");
    if (e.type !== "arc") return;
    // Radius 10 about the origin — true of the circle, false of the parabola
    // the same control net describes when every weight is 1.
    near(e.radius, 10, 1e-5);
    near(e.center.x, 0, 1e-5);
    near(e.center.y, 0, 1e-5);
  });

  /**
   * And the same property where the reader has no special case to fall into, so
   * the weight is read back as a NUMBER rather than inferred from a shape.
   */
  it("a rational spline that is no conic keeps its weights and control net", () => {
    const nurbs = {
      degree: 3,
      controls: [pt(0, 0), pt(2, 9), pt(7, -4), pt(11, 3)],
      knots: [0, 0, 0, 0, 1, 1, 1, 1],
      weights: [1, 2.5, 0.4, 1],
    };
    const d = drawingOf(makeSpline("e1" as EntityId, { points: [], closed: false }, "0", nurbs));
    const e = only(roundTrip(d).back);
    if (e.type !== "spline" || !e.nurbs) throw new Error("no nurbs came back");
    expect(e.nurbs.weights, "weights were dropped — makeRational() missing?").toBeDefined();
    near(e.nurbs.weights![1]!, 2.5, 1e-6);
    near(e.nurbs.weights![2]!, 0.4, 1e-6);
    // ⚠ And the CONTROL POINT must survive the weighting round trip. A writer
    // that stored the euclidean point where openNURBS wants the weighted one
    // pulls the middle control toward the origin by a factor of w — the reader's
    // A3 defect, pointed the other way.
    near(e.nurbs.controls[1]!.x, 2, 1e-6);
    near(e.nurbs.controls[1]!.y, 9, 1e-6);
    near(e.nurbs.controls[2]!.x, 7, 1e-6);
    near(e.nurbs.controls[2]!.y, -4, 1e-6);
  });

  /**
   * A full ellipse goes out as an exact rational conic, so the curve that comes
   * back must lie ON the ellipse — not near a polygon inscribed in it.
   */
  it("a full ellipse comes back as a curve whose points lie on it", () => {
    const d = drawingOf(makeEllipse("e1" as EntityId, { center: pt(2, 3), major: pt(10, 0), ratio: 0.4 }, "0"));
    const { out, back } = roundTrip(d);
    expect(out.approximated.get("ellipseArc"), "a full ellipse must not be tessellated").toBeUndefined();
    const e = only(back);
    if (e.type !== "spline" || !e.nurbs) throw new Error("expected a nurbs curve");
    expect(e.nurbs.degree).toBe(2);
    expect(e.nurbs.weights).toBeDefined();
    // Quadrant controls sit ON the ellipse; shoulder controls sit off it. The
    // four on-curve ones are the check that the axes were applied correctly.
    const onEllipse = (p: { x: number; y: number }): number =>
      ((p.x - 2) / 10) ** 2 + ((p.y - 3) / 4) ** 2;
    near(onEllipse(e.nurbs.controls[0]!), 1, 1e-6);
    near(onEllipse(e.nurbs.controls[2]!), 1, 1e-6);
    near(onEllipse(e.nurbs.controls[4]!), 1, 1e-6);
    near(onEllipse(e.nurbs.controls[6]!), 1, 1e-6);
  });

  it("a tilted ellipse keeps its tilt", () => {
    // Major axis at 30°, length 10.
    const major = pt(10 * Math.cos(Math.PI / 6), 10 * Math.sin(Math.PI / 6));
    const d = drawingOf(makeEllipse("e1" as EntityId, { center: pt(0, 0), major, ratio: 0.5 }, "0"));
    const e = only(roundTrip(d).back);
    if (e.type !== "spline" || !e.nurbs) throw new Error("expected a nurbs curve");
    // The first control point is the major-axis endpoint.
    near(e.nurbs.controls[0]!.x, major.x, 1e-6);
    near(e.nurbs.controls[0]!.y, major.y, 1e-6);
  });

  it("layers are written and objects land on the right one", () => {
    const d = new Drawing("d", "test");
    d.addLayer(makeLayer("Walls"));
    d.addLayer(makeLayer("Grid"));
    d.add(makeLine("e1" as EntityId, pt(0, 0), pt(1, 0), "Walls"));
    d.add(makeCircle("e2" as EntityId, pt(0, 0), 1, "Grid"));
    const { out, back } = roundTrip(d);
    expect(out.layers).toBeGreaterThanOrEqual(3);
    expect(back.layers.map((l) => l.id)).toContain("Walls");
    expect(back.layers.map((l) => l.id)).toContain("Grid");
    const line = back.entities.find((e) => e.type === "line");
    const circle = back.entities.find((e) => e.type === "circle");
    expect(line?.layerId).toBe("Walls");
    expect(circle?.layerId).toBe("Grid");
  });
});

describe("what is reported rather than written", () => {
  it("an xline is unsupported and named by DRAFT's type", () => {
    const xline: Entity = {
      id: "e1" as EntityId,
      type: "xline",
      at: pt(0, 0),
      dir: pt(1, 0),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
    };
    const { out } = roundTrip(drawingOf(xline));
    expect(out.unsupported.get("xline")).toBe(1);
    expect(out.objects).toBe(0);
  });

  it("a fit-point spline is tessellated and SAYS so", () => {
    const d = drawingOf(
      makeSpline("e1" as EntityId, { points: [pt(0, 0), pt(5, 8), pt(10, 0)], closed: false }, "0"),
    );
    const { out } = roundTrip(d);
    // ⚠⚠ The whole point: it is written (the drafter gets their curve) AND the
    // loss is counted (they are told it is no longer a fit-point spline).
    expect(out.objects).toBe(1);
    expect(out.approximated.get("splineFit")).toBe(1);
  });

  it("an elliptical ARC goes out as an exact rational NURBS curve without tessellation", () => {
    const d = drawingOf(
      makeEllipse(
        "e1" as EntityId,
        { center: pt(0, 0), major: pt(10, 0), ratio: 0.5, startParam: 0, endParam: Math.PI },
        "0",
      ),
    );
    const { out } = roundTrip(d);
    expect(out.objects).toBe(1);
    expect(out.approximated.get("ellipseArc")).toBeUndefined();
  });

  it("a solid goes out as a mesh and is counted as approximated", () => {
    const box: SolidPrimitive = { kind: "box", length: 10, width: 6, height: 4 };
    const solid: SolidEntity = {
      id: "e1" as EntityId,
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(0, 0),
      rotation: 0,
      primitive: box,
    };
    const { out, back } = roundTrip(drawingOf(solid));
    expect(out.objects).toBe(1);
    expect(out.approximated.get("solidMesh")).toBe(1);
    // ⛔ This asserted the mesh came back in `unsupported` — "Draft wrote a
    // mesh, Draft cannot read one back" — which was D5 pinned as correct. The
    // reader has a mesh branch since 2026-09-23: the box returns as a mesh body,
    // and `threeDmMesh.test.ts` measures it.
    expect([...back.unsupported.keys()]).toEqual([]);
    expect(back.entities.map((e) => e.type)).toEqual(["solid"]);
  });

  it("nothing writable means no objects, and the refusal agrees", () => {
    const d = new Drawing("d", "test");
    expect(hasThreeDmContent(d)).toBe(false);
    const { out } = roundTrip(d);
    expect(out.objects).toBe(0);
  });

  /**
   * ⚠⚠ **`hasThreeDmContent` is asked BEFORE the save dialog and the switch is
   * asked after.** If they disagree, Draft either refuses an export it could
   * have done or opens a file chooser to write nothing. `mesh.ts` makes the same
   * point about `hasMeshBodies`; this holds it by MEASUREMENT rather than by
   * both lists being read carefully once.
   */
  it("⚠⚠ the pre-dialog refusal agrees with the writer, type by type", () => {
    const cases: [string, Entity][] = [
      ["line", makeLine("a" as EntityId, pt(0, 0), pt(1, 1), "0")],
      ["point", makePoint("a" as EntityId, pt(0, 0), "0")],
      ["circle", makeCircle("a" as EntityId, pt(0, 0), 1, "0")],
      ["arc", makeArc("a" as EntityId, { center: pt(0, 0), radius: 1, startAngle: 0, endAngle: 1 }, "0")],
      ["polyline", makePolyline("a" as EntityId, [{ ...pt(0, 0), bulge: 0 }, { ...pt(1, 0), bulge: 0 }], false, "0")],
      ["ellipse", makeEllipse("a" as EntityId, { center: pt(0, 0), major: pt(5, 0), ratio: 0.5 }, "0")],
      ["spline", makeSpline("a" as EntityId, { points: [pt(0, 0), pt(1, 1), pt(2, 0)], closed: false }, "0")],
    ];
    for (const [name, entity] of cases) {
      const d = drawingOf(entity);
      const claims = hasThreeDmContent(d);
      const wrote = exportThreeDm(d, threeDm, "millimeters").objects > 0;
      expect(claims, `hasThreeDmContent disagrees with the writer about ${name}`).toBe(wrote);
    }
  });
});

describe("contractKnots — the inverse of the reader's expandKnots", () => {
  /**
   * ⚠⚠ Measured against the library, not assumed: `NurbsCurve.create(false, 3,
   * [4 points])` reports 6 knots and `(false, 2, [3 points])` reports 4 — the
   * `degree + n - 1` reduced form the reader's A2 names.
   */
  it("the library really does want the reduced form", () => {
    const c3 = threeDm.NurbsCurve.create(false, 3, [[0, 0, 0], [1, 1, 0], [2, 1, 0], [3, 0, 0]]);
    expect(c3?.knots().count).toBe(3 + 4 - 1);
    const c2 = threeDm.NurbsCurve.create(false, 2, [[0, 0, 0], [1, 1, 0], [2, 0, 0]]);
    expect(c2?.knots().count).toBe(2 + 3 - 1);
  });

  it("drops the first and last of a standard vector", () => {
    expect(contractKnots([0, 0, 0, 0, 1, 1, 1, 1], 3, 4)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it("passes a vector that is already reduced straight through", () => {
    expect(contractKnots([0, 0, 0, 1, 1, 1], 3, 4)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  /**
   * ⚠ Neither length is REFUSED rather than guessed at. Handing openNURBS a
   * wrong-length vector sets the knots it can and leaves the rest at the
   * default — a curve that is subtly the wrong shape and reports no error.
   */
  it("refuses a vector of neither length", () => {
    expect(contractKnots([0, 1, 2], 3, 4)).toEqual([]);
  });

  it("a spline whose knots are neither length is tessellated, not mangled", () => {
    const nurbs = { degree: 3, controls: [pt(0, 0), pt(1, 5), pt(6, 5), pt(8, 0)], knots: [0, 1, 2] };
    const d = drawingOf(makeSpline("e1" as EntityId, { points: [pt(0, 0), pt(8, 0)], closed: false }, "0", nurbs));
    const { out } = roundTrip(d);
    expect(out.approximated.get("splineNurbs")).toBe(1);
  });
});

describe("SurfaceEntity export with material mapping", () => {
  it("exports surfaces as 3DM meshes and keeps layer and object material indices", () => {
    const surfaceEntity: Entity = {
      id: "surf-1" as EntityId,
      type: "surface",
      layerId: "L-SURF",
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: 0 },
      rotation: 0,
      file: "roof.stp",
      name: "RoofPatch",
      faces: [
        {
          faceId: 1,
          surface: { kind: "planar", origin: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
          rings: [],
          worstDeviation: 0,
          boundaryLimited: false,
          mesh: {
            verts: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0],
            tris: [0, 1, 2, 0, 2, 3],
          },
        },
      ],
    };
    const d = new Drawing("d", "surf-test");
    const matId = "mat-roof";
    d.setMaterial({
      id: matId,
      name: "CopperRoof",
      diffuse: { r: 0.72, g: 0.45, b: 0.25, a: 1 },
      ambient: { r: 0.1, g: 0.1, b: 0.1, a: 1 },
      emission: { r: 0, g: 0, b: 0, a: 1 },
      specular: { r: 0.8, g: 0.8, b: 0.8, a: 1 },
      reflection: { r: 0.2, g: 0.2, b: 0.2, a: 1 },
      transparent: { r: 1, g: 1, b: 1, a: 1 },
      shine: 120,
      transparency: 0,
      reflectivity: 0.3,
      indexOfRefraction: 1.5,
      fresnelIndexOfRefraction: 1.5,
      fresnelReflections: false,
      reflectionGlossiness: 1,
      refractionGlossiness: 1,
      disableLighting: false,
      textures: [],
    });
    d.addLayer({ ...makeLayer("L-SURF"), id: "L-SURF", name: "Roof", material: matId });
    d.addMany([surfaceEntity]);

    expect(hasThreeDmContent(d)).toBe(true);
    const { out, back } = roundTrip(d);
    expect(out.approximated.get("surfaceMesh")).toBe(1);
    expect(out.unsupported.get("surface")).toBeUndefined();
    expect(back.entities).toHaveLength(1);
    expect(back.layers.find((l) => l.name === "Roof")?.material).toBeTruthy();
  });
});

/** The greatest y an entity reaches, however the reader chose to represent it. */
function highestPointOf(e: Entity): number {
  switch (e.type) {
    case "polyline":
      return Math.max(...e.vertices.map((v) => v.y));
    case "spline":
      return Math.max(...e.points.map((p) => p.y), ...(e.nurbs?.controls.map((p) => p.y) ?? []));
    case "arc":
      return e.center.y + e.radius;
    case "line":
      return Math.max(e.a.y, e.b.y);
    default:
      return Number.NaN;
  }
}
