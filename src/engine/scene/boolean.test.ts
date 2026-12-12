import { beforeAll, describe, expect, it } from "vitest";
import {
  evaluateBoolean,
  evaluateSlice,
  kernel,
  loadKernel,
  interferences,
  operandRefusal,
  sectionAt,
  type Clash,
} from "./boolean";
import {
  meshFaces,
  pressPullTop,
  solidEdges,
  solidFaces,
  solidFootprint,
  solidOutlineHit,
  solidPlanBounds,
  type CutPlane,
  type MeshCache,
  type Point3,
  type SolidPrimitive,
} from "./solid";
import { DEFAULT_APPEARANCE, makeCircle, makeLine, makePolyline, type SolidEntity } from "./entity";
import { Drawing } from "./drawing";
import { cloneEntities, mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { pt, type Point } from "../geometry/vec";

/**
 * Booleans (spec.md §16.12).
 *
 * The claims worth testing are not "the kernel works" — that is `manifold`'s
 * business — but the two joints Draft owns: that Draft's faces convert into a
 * body the kernel accepts as CLOSED, and that every outcome §16.12 specifies
 * comes back distinguishable.
 */

const ORIGIN: Point3 = { x: 0, y: 0, z: 0 };

const facesOf = (p: SolidPrimitive, at = pt(0, 0), baseZ = 0, tolerance = 0.05) =>
  solidFaces(at, baseZ, 0, p, tolerance);

/** Volume of a mesh cache by the divergence theorem — the same check as everywhere. */
function volumeOf(mesh: MeshCache): number {
  let v = 0;
  for (const f of meshFaces(mesh, pt(0, 0), 0, 0)) {
    const [a, b, c] = f;
    v +=
      (a.x * (b.y * c.z - b.z * c.y) -
        a.y * (b.x * c.z - b.z * c.x) +
        a.z * (b.x * c.y - b.y * c.x)) /
      6;
  }
  return v;
}

beforeAll(async () => {
  await loadKernel();
});

describe("the kernel bridge", () => {
  it("is resident once loaded, so the SYNCHRONOUS recompute pass can use it", () => {
    // The whole reason the loader is separate from the evaluator: `propagate`
    // runs inside the mutation and cannot await. Everything downstream depends
    // on this being answerable without a promise.
    expect(kernel()).not.toBeNull();
  });

  it("accepts every solid Draft can build as a CLOSED body", () => {
    // The joint that had to be got right: `solidFaces` emits independent loops
    // whose shared corners are equal in value and separate in identity, and the
    // kernel defines an edge by the vertex INDICES it joins. Unwelded, each of
    // these is a cloud of loose triangles with no inside and every boolean below
    // would refuse. A curved primitive is the real test — a box has 8 corners
    // and a cylinder has hundreds.
    const each: SolidPrimitive[] = [
      { kind: "box", length: 10, width: 6, height: 4 },
      { kind: "cylinder", radius: 5, height: 12 },
      { kind: "cone", radius: 5, topRadius: 0, height: 9 },
      { kind: "pyramid", sides: 6, radius: 5, topRadius: 2, height: 7 },
      { kind: "wedge", length: 10, width: 6, height: 4 },
      { kind: "sphere", radius: 6 },
      { kind: "torus", radius: 20, tubeRadius: 4 },
    ];
    for (const p of each) {
      // Unioned with a box far away: a union of disjoint solids is legal
      // (§16.12), so this succeeds if and only if BOTH bodies are closed.
      const out = evaluateBoolean(
        "union",
        [facesOf(p), facesOf({ kind: "box", length: 1, width: 1, height: 1 }, pt(500, 500))],
        ORIGIN,
      );
      expect(out.kind, `${p.kind} did not convert to a closed body`).toBe("solid");
    }
  });

  it("subtracts, to the volume the two bodies say", () => {
    // 10×6×4 with a 2×2 hole punched right through it.
    const block = facesOf({ kind: "box", length: 10, width: 6, height: 4 });
    const punch = facesOf({ kind: "box", length: 2, width: 2, height: 40 }, pt(0, 0), -20);
    const out = evaluateBoolean("subtract", [block, punch], ORIGIN);
    if (out.kind !== "solid") throw new Error(out.kind);
    expect(volumeOf(out.mesh)).toBeCloseTo(10 * 6 * 4 - 2 * 2 * 4, 3);
  });

  it("⚠⚠ a SMALL body is not told that nothing happened — the epsilon is relative", () => {

    /**

     * `SAME_VOLUME` was an absolute `1e-6`, and an absolute epsilon has a unit it

     * never stated. Draft stores unitless drawing units, so what it means

     * physically depends on `$INSUNITS` — a millionth of a cubic millimetre in a

     * millimetre drawing, a cubic MILLIMETRE in a metre one. Volume scales as the

     * cube, so the exposure is severe.

     *

     * Measured before the fix:

     *

     *   cube 0.020  removes 4.00e-6  -> solid

     *   cube 0.012  removes 8.64e-7  -> NO-OP   "the solids do not overlap"

     *   cube 0.005  removes 6.25e-8  -> NO-OP

     *

     * In a metre drawing 0.012 units is a 12 mm feature: a bolt hole, a chamfer,

     * a service penetration. The drafter was told both bodies were left as they

     * were, which was false.

     */

    for (const s of [1, 0.1, 0.012, 0.005]) {

      const cube = (ox = 0) =>

        facesOf({ kind: "box", length: s, width: s, height: s } as SolidPrimitive, pt(ox, 0));

      const out = evaluateBoolean("subtract", [cube(), cube(s / 2)], ORIGIN);

      expect(out.kind, `cube ${s} reported ${out.kind}`).toBe("solid");

      if (out.kind === "solid") {

        // ⚠ RELATIVE, and deliberately so in a test about an absolute epsilon.
      // `toBeCloseTo` compares absolute difference, so a fixed precision here
      // would be a tight bound on a large cube and a vacuous one on a small
      // cube — the exact mistake this test exists to catch.
      expect(volumeOf(out.mesh) / ((s ** 3) / 2), `cube ${s}`).toBeCloseTo(1, 6);

      }

    }


    // ⚠ And a body that genuinely misses is STILL a no-op at the small end. The

    // fix must not work by making the no-op branch unreachable.

    const tiny = (ox: number) =>

      facesOf({ kind: "box", length: 0.005, width: 0.005, height: 0.005 } as SolidPrimitive, pt(ox, 0));

    expect(evaluateBoolean("subtract", [tiny(0), tiny(10)], ORIGIN).kind).toBe("noop");

  });



  it("keeps the result WOUND OUTWARD, so a cut body still shades", () => {
    // The kernel's convention and Draft's are both counter-clockwise seen from
    // outside, which is worth asserting rather than assuming: if they disagreed,
    // every boolean result would be lit from within and nothing else would show it.
    const block = facesOf({ kind: "box", length: 10, width: 6, height: 4 });
    const punch = facesOf({ kind: "box", length: 2, width: 2, height: 40 }, pt(0, 0), -20);
    const out = evaluateBoolean("subtract", [block, punch], ORIGIN);
    if (out.kind !== "solid") throw new Error(out.kind);
    expect(volumeOf(out.mesh)).toBeGreaterThan(0);
  });

  it("projects the PLAN of a body neither operand has", () => {
    // A cut block's outline is not either operand's: the punched hole is a real
    // loop in plan, and that is what makes a footprint loops rather than a loop.
    const block = facesOf({ kind: "box", length: 10, width: 6, height: 4 });
    const punch = facesOf({ kind: "box", length: 2, width: 2, height: 40 }, pt(0, 0), -20);
    const out = evaluateBoolean("subtract", [block, punch], ORIGIN);
    if (out.kind !== "solid") throw new Error(out.kind);
    expect(out.plan).toHaveLength(2);
    for (const loop of out.plan) {
      // Closed explicitly, as every other footprint in Draft is.
      expect(loop[0]).toEqual(loop[loop.length - 1]);
    }
  });

  it("stores the mesh in the frame it was given, which is what keeps float32 honest", () => {
    // `vertProperties` is single precision: a body at survey coordinates would
    // lose about a tenth of a unit to rounding before the boolean even ran.
    const far = pt(1_000_000, 400_000);
    const block = facesOf({ kind: "box", length: 10, width: 6, height: 4 }, far);
    const punch = facesOf({ kind: "box", length: 2, width: 2, height: 40 }, far, -20);
    const origin: Point3 = { x: far.x, y: far.y, z: 0 };
    const out = evaluateBoolean("subtract", [block, punch], origin);
    if (out.kind !== "solid") throw new Error(out.kind);
    // Local coordinates, so nothing in the cache is bigger than the body itself.
    expect(Math.max(...out.mesh.verts.map(Math.abs))).toBeLessThan(25);
    // ...and the volume survives, which at 1e6 in float32 it would not have.
    expect(volumeOf(out.mesh)).toBeCloseTo(10 * 6 * 4 - 2 * 2 * 4, 3);
  });

  it("UNIONS disjoint solids into one body, which is not an error", () => {
    // §16.12: a railing and its posts are one component. Two lumps, one entity.
    const a = facesOf({ kind: "box", length: 4, width: 4, height: 4 });
    const b = facesOf({ kind: "box", length: 4, width: 4, height: 4 }, pt(100, 0));
    const out = evaluateBoolean("union", [a, b], ORIGIN);
    if (out.kind !== "solid") throw new Error(out.kind);
    expect(volumeOf(out.mesh)).toBeCloseTo(128, 3);
    expect(out.plan).toHaveLength(2);
  });

  it("reports a subtraction that removes EVERYTHING rather than a solid", () => {
    const small = facesOf({ kind: "box", length: 4, width: 4, height: 4 });
    const big = facesOf({ kind: "box", length: 40, width: 40, height: 40 }, pt(0, 0), -18);
    expect(evaluateBoolean("subtract", [small, big], ORIGIN).kind).toBe("empty");
  });

  it("reports a NO-OP rather than consuming operands that do not overlap", () => {
    // §16.12: leaving the drafter with a result identical to one operand, and
    // both sources swallowed into it, is a state they have to undo to escape.
    const a = facesOf({ kind: "box", length: 4, width: 4, height: 4 });
    const b = facesOf({ kind: "box", length: 4, width: 4, height: 4 }, pt(100, 0));
    expect(evaluateBoolean("subtract", [a, b], ORIGIN).kind).toBe("noop");
    expect(evaluateBoolean("intersect", [a, b], ORIGIN).kind).toBe("noop");
  });

  it("intersects to the overlap, and a target INSIDE the others is not a no-op", () => {
    const a = facesOf({ kind: "box", length: 10, width: 10, height: 10 });
    const b = facesOf({ kind: "box", length: 10, width: 10, height: 10 }, pt(5, 0));
    const out = evaluateBoolean("intersect", [a, b], ORIGIN);
    if (out.kind !== "solid") throw new Error(out.kind);
    expect(volumeOf(out.mesh)).toBeCloseTo(5 * 10 * 10, 3);

    // The whole of a small box lies inside a big one: the answer IS the small
    // box, and reporting that as "nothing happened" would be wrong.
    const small = facesOf({ kind: "box", length: 2, width: 2, height: 2 });
    const big = facesOf({ kind: "box", length: 20, width: 20, height: 20 }, pt(0, 0), -9);
    const inside = evaluateBoolean("intersect", [small, big], ORIGIN);
    if (inside.kind !== "solid") throw new Error(inside.kind);
    expect(volumeOf(inside.mesh)).toBeCloseTo(8, 3);
  });

  it("REFUSES a body that is not closed, naming what is wrong with it", () => {
    // A box with a face missing. §16.12: a mesh with a hole has no defined
    // inside, so the operation has no defined answer, and refusing is the only
    // honest response.
    const open = facesOf({ kind: "box", length: 10, width: 6, height: 4 }).slice(1);
    const other = facesOf({ kind: "box", length: 4, width: 4, height: 4 });
    const out = evaluateBoolean("subtract", [open, other], ORIGIN);
    expect(out.kind).toBe("refused");
    expect(out.kind === "refused" && out.reason).toMatch(/not a closed body/);
  });

  it("needs two solids", () => {
    const a = facesOf({ kind: "box", length: 4, width: 4, height: 4 });
    expect(evaluateBoolean("union", [a], ORIGIN).kind).toBe("refused");
  });
});

describe("what may be an operand (spec.md §16.12)", () => {
  it("refuses a SURFACE by name, and points at EXTRUDE", () => {
    // The case a drafter will actually hit: a thickened entity (§16.8) looks
    // solid in a shaded view and has no volume at all.
    const wall = { ...makePolyline("W", [{ x: 0, y: 0, bulge: 0 }, { x: 5, y: 0, bulge: 0 }], true, "0"), thickness: 3 };
    expect(operandRefusal(wall)).toMatch(/no volume.*EXTRUDE/);
  });

  it("refuses ordinary 2D geometry by naming its type", () => {
    expect(operandRefusal(makeLine("L", pt(0, 0), pt(1, 1), "0"))).toMatch(/line/);
    expect(operandRefusal(makeCircle("C", pt(0, 0), 5, "0"))).toMatch(/circle/);
  });
});

/** A boolean solid built the way the command builds one. */
function booleanOf(
  op: "union" | "subtract" | "intersect",
  operands: SolidEntity[],
  id = "R",
  targets = 1,
): SolidEntity {
  const target = operands[0];
  const origin = { x: target.at.x, y: target.at.y, z: target.elevation ?? 0 };
  const out = evaluateBoolean(
    op,
    operands.map((s) => solidFaces(s.at, s.elevation ?? 0, s.rotation, s.primitive)),
    origin,
    targets,
  );
  if (out.kind !== "solid") throw new Error(out.kind);
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: { ...target.at },
    rotation: 0,
    primitive: { kind: "boolean", op, operandIds: operands.map((s) => s.id), targets, mesh: out.mesh, plan: out.plan },
  };
}

const boxSolid = (id: string, at: Point, p: SolidPrimitive): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at,
  rotation: 0,
  primitive: p,
});

/** Signed volume of a whole solid entity, in world space. */
function solidVolume(s: SolidEntity): number {
  let v = 0;
  for (const f of solidFaces(s.at, s.elevation ?? 0, s.rotation, s.primitive)) {
    for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [f[0], f[i], f[i + 1]];
      v +=
        (a.x * (b.y * c.z - b.z * c.y) -
          a.y * (b.x * c.z - b.z * c.x) +
          a.z * (b.x * c.y - b.y * c.x)) /
        6;
    }
  }
  return v;
}

describe("a boolean as a SOLID (spec.md §16.12, §16.9)", () => {
  const block = () => boxSolid("A", pt(0, 0), { kind: "box", length: 10, width: 6, height: 4 });
  const punch = () => boxSolid("B", pt(0, 0), { kind: "box", length: 2, width: 2, height: 40 });
  const cut = () => booleanOf("subtract", [block(), punch()]);
  const CUT_VOLUME = 10 * 6 * 4 - 2 * 2 * 4;

  it("encloses the volume of the body it is", () => {
    expect(solidVolume(cut())).toBeCloseTo(CUT_VOLUME, 3);
  });

  it("MOVES, TURNS and SCALES like every other solid", () => {
    // The mesh is cached in the solid's own frame, which is what makes this true
    // rather than a special case in four transforms.
    const s = cut();
    for (const t of [
      translateEntity(s, 500, -300) as SolidEntity,
      rotateEntity(s, pt(3, 3), 0.7) as SolidEntity,
    ]) {
      expect(solidVolume(t)).toBeCloseTo(CUT_VOLUME, 3);
    }
    expect(solidVolume(scaleEntity(cut(), pt(0, 0), 2) as SolidEntity)).toBeCloseTo(
      CUT_VOLUME * 8,
      2,
    );
  });

  it("stays wound OUTWARD through a MIRROR — the one cache that cannot re-wind itself", () => {
    // Every other cache is an outline, and an outline's winding can be recomputed
    // from its own signed area, so `ringOf` and `loftLoops` fix themselves. A
    // triangle's cannot: reflecting the vertices inverts every normal, and the
    // body has to be turned back the right way round explicitly. The sign of this
    // number is the only thing that shows it.
    const m = mirrorEntity(cut(), pt(0, 0), pt(0, 1)) as SolidEntity;
    expect(solidVolume(m)).toBeCloseTo(CUT_VOLUME, 3);
  });

  it("MIRRORS to the reflected shape, not to a turned one", () => {
    const off = boxSolid("A", pt(7, 2), { kind: "box", length: 10, width: 6, height: 4 });
    const s = booleanOf("subtract", [off, boxSolid("B", pt(9, 3), { kind: "box", length: 2, width: 2, height: 40 })]);
    const m = mirrorEntity(s, pt(0, 0), pt(0, 1)) as SolidEntity;
    const xs = (e: SolidEntity) => solidFootprint(e.at, e.rotation, e.primitive).flat().map((q) => q.x);
    expect(Math.max(...xs(m))).toBeCloseTo(-Math.min(...xs(s)), 4);
    expect(Math.min(...xs(m))).toBeCloseTo(-Math.max(...xs(s)), 4);
  });

  it("shows the CUT in plan, and picks by it", () => {
    // The hole is a real loop in the footprint — which is what makes a footprint
    // loops rather than a loop, the same reason a torus needs two.
    const s = cut();
    expect(solidFootprint(s.at, s.rotation, s.primitive)).toHaveLength(2);
    expect(solidPlanBounds(s.at, s.rotation, s.primitive)).toEqual({
      minX: -5,
      minY: -3,
      maxX: 5,
      maxY: 3,
    });
    expect(solidOutlineHit(s.at, s.rotation, s.primitive, pt(1, 0), 0.05)).toBe(true); // the hole's rim
    expect(solidOutlineHit(s.at, s.rotation, s.primitive, pt(2, 0), 0.05)).toBe(false);
  });

  it("draws the CREASES, not every triangle", () => {
    // A mesh has no curves to take edges from. Every triangle edge is the picket
    // fence §16.9 refused for the cylinder, many times over; the edges where the
    // surface actually creases are what a drafter reads as edges.
    const s = cut();
    const edges = solidEdges(s.at, 0, s.rotation, s.primitive);
    const triangles = solidFaces(s.at, 0, s.rotation, s.primitive).length;
    // A box with a square hole through it, counted rather than eyeballed: the
    // box's own 12, the hole's 4 walls, and the 4-sided rim it cuts in each of
    // the two faces it passes through. The coplanar triangles the top face is
    // made of share edges that are not creases, and none of those is drawn.
    expect(edges).toHaveLength(12 + 4 + 4 + 4);
    expect(edges.length).toBeLessThan(triangles);
  });

  it("has no face to PRESS, and says what to press instead", () => {
    const s = cut();
    const res = pressPullTop(s.primitive, 3);
    expect("refusal" in res && res.refusal).toMatch(/made from/);
  });
});

describe("a boolean's associativity — §16.12 through §3.10's graph", () => {
  function scene() {
    const a = boxSolid("A", pt(0, 0), { kind: "box", length: 10, width: 6, height: 4 });
    const b = boxSolid("B", pt(0, 0), { kind: "box", length: 2, width: 2, height: 40 });
    const result = booleanOf("subtract", [a, b]);
    const d = new Drawing("d", "test");
    d.addMany([{ ...a, consumedBy: result.id }, { ...b, consumedBy: result.id }, result]);
    return { d, result };
  }

  it("regenerates when an OPERAND changes", () => {
    // §16.12: "editing an operand through source edit regenerates the result".
    // The same graph, the same pass — the fourth kind of geometry to use it.
    const { d, result } = scene();
    d.replace({
      ...boxSolid("B", pt(0, 0), { kind: "box", length: 4, width: 4, height: 40 }),
      consumedBy: result.id,
    });
    const after = d.get(result.id) as SolidEntity;
    expect(solidVolume(after)).toBeCloseTo(10 * 6 * 4 - 4 * 4 * 4, 2);
  });

  it("consumes every operand", () => {
    const { d, result } = scene();
    expect(d.visible(d.get("A")!)).toBe(false);
    expect(d.visible(d.get("B")!)).toBe(false);
    expect(d.consumedSourcesOf([result.id]).sort()).toEqual(["A", "B"]);
  });

  it("keeps its last good mesh when an operand is ERASED", () => {
    // The rule every operation solid follows: a body that emptied itself would be
    // unselectable and so unfixable, which is far worse than one that has stopped
    // following.
    const { d, result } = scene();
    const before = solidVolume(d.get(result.id) as SolidEntity);
    d.remove(["B"]);
    expect(solidVolume(d.get(result.id) as SolidEntity)).toBeCloseTo(before, 6);
  });

  it("COPY rewires the clone to its own operands", () => {
    const { result } = scene();
    let n = 0;
    const clones = cloneEntities(
      [result, boxSolid("A", pt(0, 0), { kind: "box", length: 10, width: 6, height: 4 })],
      () => `c${n++}`,
    );
    const copy = clones[0] as SolidEntity;
    if (copy.primitive.kind !== "boolean") throw new Error("kind");
    expect(copy.primitive.operandIds[0]).toBe("c1");
    // The operand that was not cloned detaches rather than pointing at someone
    // else's geometry.
    expect(copy.primitive.operandIds[1]).toBe("");
    expect(copy.primitive.mesh.verts).not.toBe(
      (result.primitive as { mesh: { verts: number[] } }).mesh.verts,
    );
  });
});

describe("the frame a boolean's cache is read in", () => {
  // Every one of these was a mutation survivor first: a fixture at the origin
  // cannot tell whether `at` is applied, an unrotated one cannot tell whether
  // `rotation` is, and a body symmetric in y cannot tell a mirror from a turn.
  const offset = () =>
    booleanOf("subtract", [
      boxSolid("A", pt(40, 25), { kind: "box", length: 10, width: 6, height: 4 }),
      boxSolid("B", pt(43, 26), { kind: "box", length: 2, width: 2, height: 40 }),
    ]);

  it("places the plan at the solid's own point, not at the origin", () => {
    const s = offset();
    expect(solidPlanBounds(s.at, s.rotation, s.primitive)).toEqual({
      minX: 35,
      minY: 22,
      maxX: 45,
      maxY: 28,
    });
  });

  it("TURNS the mesh and the plan with the solid", () => {
    // A quarter turn about the solid's own point swaps its plan extents. Volume
    // cannot see this — a rotation preserves it exactly.
    const s = offset();
    const t = rotateEntity(s, s.at, Math.PI / 2) as SolidEntity;
    const b = solidPlanBounds(t.at, t.rotation, t.primitive);
    expect(b.maxX - b.minX).toBeCloseTo(6, 4);
    expect(b.maxY - b.minY).toBeCloseTo(10, 4);
    // ...and the MESH turns with it, which the plan cannot show: the footprint
    // is a separate cache read through a separate path, so a mesh left unturned
    // would draw a body lying across its own outline and shade the wrong way up.
    const faces = solidFaces(t.at, 0, t.rotation, t.primitive).flat();
    const xs = faces.map((q) => q.x);
    const ys = faces.map((q) => q.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6, 4);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(10, 4);
    expect(Math.max(...faces.map((q) => q.z))).toBeCloseTo(4, 4);
  });

  it("lifts the mesh to the solid's ELEVATION", () => {
    const s = { ...offset(), elevation: 60 };
    const zs = solidFaces(s.at, s.elevation, s.rotation, s.primitive).flat().map((q) => q.z);
    expect(Math.min(...zs)).toBeCloseTo(60, 4);
    expect(Math.max(...zs)).toBeCloseTo(64, 4);
  });

  it("SCALES the plan along with the mesh", () => {
    // Scaling the mesh alone leaves a body that draws and picks at its old size
    // in the 2D pane while shading at its new one in the 3D pane.
    const s = booleanOf("subtract", [
      boxSolid("A", pt(0, 0), { kind: "box", length: 10, width: 6, height: 4 }),
      boxSolid("B", pt(0, 0), { kind: "box", length: 2, width: 2, height: 40 }),
    ]);
    const big = scaleEntity(s, pt(0, 0), 3) as SolidEntity;
    const b = solidPlanBounds(big.at, big.rotation, big.primitive);
    expect(b.maxX - b.minX).toBeCloseTo(30, 3);
    expect(b.maxY - b.minY).toBeCloseTo(18, 3);
  });

  it("MIRRORS the plan, which a body symmetric in y could not show", () => {
    // The punch is off centre in Y on purpose: reflecting a symmetric body looks
    // exactly like leaving it alone.
    const s = booleanOf("subtract", [
      boxSolid("A", pt(0, 0), { kind: "box", length: 10, width: 6, height: 4 }),
      boxSolid("B", pt(0, 1), { kind: "box", length: 2, width: 2, height: 40 }),
    ]);
    const hole = (e: SolidEntity) => {
      const loops = solidFootprint(e.at, e.rotation, e.primitive);
      // The inner loop is the hole; found by extent rather than by order.
      const span = (l: { x: number; y: number }[]) =>
        Math.max(...l.map((q) => q.x)) - Math.min(...l.map((q) => q.x));
      const inner = loops.reduce((a, b) => (span(a) < span(b) ? a : b));
      // The MIDDLE of its extent, not the mean of its points: a projected loop
      // carries a repeated closing point and may carry vertices the cut put
      // there, so an average is weighted by nothing meaningful.
      const ys = inner.map((q) => q.y);
      return (Math.min(...ys) + Math.max(...ys)) / 2;
    };
    expect(hole(s)).toBeCloseTo(1, 4);
    expect(hole(mirrorEntity(s, pt(0, 0), pt(1, 0)) as SolidEntity)).toBeCloseTo(-1, 4);
  });
});

describe("§16.12's operand grouping and its legitimate results", () => {
  it("SUBTRACTS from a GROUP of targets, unioned first", () => {
    // §16.12 prompts for both sides in the plural. Two blocks with one slot cut
    // across both is ONE result — and treating only the first as the target
    // would make the second a cutter instead.
    const a = boxSolid("A", pt(-6, 0), { kind: "box", length: 8, width: 6, height: 4 });
    const b = boxSolid("B", pt(6, 0), { kind: "box", length: 8, width: 6, height: 4 });
    const punch = boxSolid("C", pt(0, 0), { kind: "box", length: 40, width: 2, height: 40 });
    const r = booleanOf("subtract", [a, b, punch], "R", 2);
    expect(solidVolume(r)).toBeCloseTo(2 * (8 * 6 * 4 - 8 * 2 * 4), 2);
  });

  it("UNIONS a solid that CONTAINS another, which is not a no-op", () => {
    // The result equals the bigger operand, and that is a legitimate answer: the
    // two really are one body now. Reporting it as "nothing happened" would leave
    // a drafter unable to combine a boss with its plate.
    const big = boxSolid("A", pt(0, 0), { kind: "box", length: 20, width: 20, height: 20 });
    const small = boxSolid("B", pt(0, 0), { kind: "box", length: 4, width: 4, height: 4 });
    expect(solidVolume(booleanOf("union", [big, small]))).toBeCloseTo(8000, 1);
  });

  it("draws a BOUNDARY edge, if a mesh ever has one", () => {
    // An edge belonging to one triangle is a hole in the surface. It should not
    // happen in a body the kernel accepted — and if one ever does, seeing it is
    // the point, so it is drawn whatever its angle.
    const lone: SolidEntity = {
      id: "T",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(0, 0),
      rotation: 0,
      primitive: {
        kind: "boolean",
        op: "union",
        operandIds: [],
        targets: 1,
        mesh: { verts: [0, 0, 0, 10, 0, 0, 0, 10, 0], tris: [0, 1, 2] },
        plan: [],
      },
    };
    expect(solidEdges(lone.at, 0, lone.rotation, lone.primitive)).toHaveLength(3);
  });
});

describe("SLICE and SECTION — cutting with a plane (spec.md §16.13)", () => {
  const block = () => boxSolid("A", pt(0, 0), { kind: "box", length: 10, width: 6, height: 4 });
  /** A slice solid built the way the command builds one. */
  const sliceOf = (solid: SolidEntity, plane: CutPlane, id = "S"): SolidEntity => {
    const origin = { x: solid.at.x, y: solid.at.y, z: solid.elevation ?? 0 };
    const out = evaluateSlice(
      solidFaces(solid.at, origin.z, solid.rotation, solid.primitive),
      origin,
      plane,
    );
    if (out.kind !== "solid") throw new Error(out.kind);
    return {
      ...solid,
      id,
      primitive: {
        kind: "boolean",
        op: "slice",
        operandIds: [solid.id],
        targets: 1,
        plane,
        mesh: out.mesh,
        plan: out.plan,
      },
    };
  };

  it("keeps the side the normal points INTO, and Both is the two together", () => {
    // A vertical plane through the middle: each half is half the block, and
    // "Both" is the same operation with the sign flipped rather than a third case.
    const up: CutPlane = { normal: { x: 1, y: 0, z: 0 }, offset: 0 };
    const down: CutPlane = { normal: { x: -1, y: 0, z: 0 }, offset: 0 };
    expect(solidVolume(sliceOf(block(), up))).toBeCloseTo(120, 3);
    expect(solidVolume(sliceOf(block(), down))).toBeCloseTo(120, 3);
    // ...and each is the half it says: the +X normal keeps the +X side.
    const b = solidPlanBounds(sliceOf(block(), up).at, 0, sliceOf(block(), up).primitive);
    expect(b.minX).toBeCloseTo(0, 4);
    expect(b.maxX).toBeCloseTo(5, 4);
  });

  it("cuts at a LEVEL, which is the other plane a drafter can name", () => {
    // Everything above z = 1 of a block 4 tall: three quarters of it.
    const above: CutPlane = { normal: { x: 0, y: 0, z: 1 }, offset: 1 };
    const s = sliceOf(block(), above);
    expect(solidVolume(s)).toBeCloseTo(10 * 6 * 3, 3);
    const zs = solidFaces(s.at, 0, s.rotation, s.primitive).flat().map((q) => q.z);
    expect(Math.min(...zs)).toBeCloseTo(1, 4);
  });

  it("reports a plane that MISSES rather than cutting nothing", () => {
    // Not an error and not a slice: §16.12's own distinction, applied to a cut.
    const origin = { x: 0, y: 0, z: 0 };
    const faces = solidFaces(pt(0, 0), 0, 0, block().primitive);
    expect(evaluateSlice(faces, origin, { normal: { x: 1, y: 0, z: 0 }, offset: -50 }).kind).toBe(
      "noop",
    );
    expect(evaluateSlice(faces, origin, { normal: { x: 1, y: 0, z: 0 }, offset: 50 }).kind).toBe(
      "empty",
    );
  });

  it("RE-CUTS along the same plane when the body it came from changes", () => {
    // The whole reason a slice is an operation solid rather than a destructive
    // edit: the plane is stored in the result's own frame, so it survives.
    const solid = sliceOf(block(), { normal: { x: 1, y: 0, z: 0 }, offset: 0 });
    const d = new Drawing("d", "test");
    d.addMany([{ ...block(), consumedBy: solid.id }, solid]);
    expect(solidVolume(d.get(solid.id) as SolidEntity)).toBeCloseTo(120, 3);

    // Twice as long, cut in the same place: the kept half doubles in x-extent.
    d.replace({
      ...boxSolid("A", pt(0, 0), { kind: "box", length: 20, width: 6, height: 4 }),
      consumedBy: solid.id,
    });
    const after = d.get(solid.id) as SolidEntity;
    expect(solidVolume(after)).toBeCloseTo(10 * 6 * 4, 2);
    expect(solidPlanBounds(after.at, after.rotation, after.primitive).maxX).toBeCloseTo(10, 3);
  });

  it("SECTIONS at a level, leaving the solid alone", () => {
    // A floor plan cut through the model, which is the case §16.1 makes
    // expressible: the outline of a horizontal cut lies in a horizontal plane.
    const loops = sectionAt(solidFaces(pt(0, 0), 0, 0, block().primitive), ORIGIN, 2)!;
    expect(loops).toHaveLength(1);
    const xs = loops[0].map((q) => q.x);
    const ys = loops[0].map((q) => q.y);
    expect(Math.min(...xs)).toBeCloseTo(-5, 4);
    expect(Math.max(...xs)).toBeCloseTo(5, 4);
    expect(Math.min(...ys)).toBeCloseTo(-3, 4);
    expect(Math.max(...ys)).toBeCloseTo(3, 4);
    // Closed, as every loop Draft produces is.
    expect(loops[0][0]).toEqual(loops[0][loops[0].length - 1]);
  });

  it("SECTIONS a cut body into the loops the cut actually leaves", () => {
    // The case worth having: a block with a hole through it sections into an
    // outer loop and the hole, which is what a plan of it should show.
    const holed = booleanOf("subtract", [
      boxSolid("A", pt(0, 0), { kind: "box", length: 10, width: 6, height: 4 }),
      boxSolid("B", pt(0, 0), { kind: "box", length: 2, width: 2, height: 40 }),
    ]);
    const loops = sectionAt(
      solidFaces(holed.at, 0, holed.rotation, holed.primitive),
      { x: holed.at.x, y: holed.at.y, z: 0 },
      2,
    )!;
    expect(loops).toHaveLength(2);
  });

  it("returns nothing where the plane misses the body", () => {
    expect(sectionAt(solidFaces(pt(0, 0), 0, 0, block().primitive), ORIGIN, 99)).toBeNull();
  });

  it("cuts an ELEVATED body at the level it was asked for", () => {
    // The cut is taken in the body's own frame, so the level has to be brought
    // into that frame too. A body sitting on the ground cannot show this: there
    // the two are the same number.
    const raised = { ...block(), elevation: 60 };
    const faces = solidFaces(raised.at, raised.elevation, raised.rotation, raised.primitive);
    const origin = { x: 0, y: 0, z: raised.elevation };
    expect(sectionAt(faces, origin, 62)).not.toBeNull();
    // ...and nothing at a level the body does not reach, which is where a cut
    // taken in the wrong frame would have found it.
    expect(sectionAt(faces, origin, 2)).toBeNull();
  });

  it("sections in WORLD coordinates, not in the solid's own frame", () => {
    // The section is taken in the body's frame for the same single-precision
    // reason everything else here is, and has to come back out of it.
    const away = boxSolid("A", pt(400, -250), { kind: "box", length: 10, width: 6, height: 4 });
    const loops = sectionAt(
      solidFaces(away.at, 0, 0, away.primitive),
      { x: 400, y: -250, z: 0 },
      2,
    )!;
    const xs = loops[0].map((q) => q.x);
    expect(Math.min(...xs)).toBeCloseTo(395, 3);
    expect(Math.max(...xs)).toBeCloseTo(405, 3);
  });
});

describe("a slice's PLANE travels with the body it cut", () => {
  // The plane is stored in the solid's own frame, so move and rotate leave it
  // alone — but a scale and a mirror do not, and both only show themselves at
  // the next regenerate, which is a long way from the command that caused them.
  const scene = (transform: (e: SolidEntity) => SolidEntity) => {
    const source = boxSolid("A", pt(0, 0), { kind: "box", length: 10, width: 6, height: 4 });
    const origin = { x: 0, y: 0, z: 0 };
    const plane: CutPlane = { normal: { x: 0, y: 1, z: 0 }, offset: 1 };
    const out = evaluateSlice(solidFaces(pt(0, 0), 0, 0, source.primitive), origin, plane);
    if (out.kind !== "solid") throw new Error(out.kind);
    const sliced: SolidEntity = {
      ...source,
      id: "S",
      primitive: {
        kind: "boolean",
        op: "slice",
        operandIds: ["A"],
        targets: 1,
        plane,
        mesh: out.mesh,
        plan: out.plan,
      },
    };
    const moved = transform(sliced);
    const d = new Drawing("d", "test");
    d.addMany([{ ...transform(source), id: "A", consumedBy: "S" }, moved]);
    // Touch the source so the slice re-cuts from its stored plane.
    d.replace({ ...(d.get("A") as SolidEntity), consumedBy: "S" });
    return d.get("S") as SolidEntity;
  };

  it("SCALES the plane's offset, so a scaled slice re-cuts in the same place", () => {
    // Cut at y = 1 on a body 6 wide: the kept side is 2 deep. Scaled 3×, the
    // body is 18 wide and the kept side must be 6 deep — which needs the offset
    // at y = 3. An unscaled offset would leave it cutting at y = 1 and keep 8.
    const s = scene((e) => scaleEntity(e, pt(0, 0), 3) as SolidEntity);
    const b = solidPlanBounds(s.at, s.rotation, s.primitive);
    expect(b.minY).toBeCloseTo(3, 3);
    expect(b.maxY).toBeCloseTo(9, 3);
  });

  it("MIRRORS the plane's normal, so a mirrored slice keeps the mirrored half", () => {
    // Reflected in Y, the kept side must become y ≤ −1. A normal left pointing
    // +Y would re-cut and keep the wrong half — and the mesh would still LOOK
    // right until something touched the source.
    const s = scene((e) => mirrorEntity(e, pt(0, 0), pt(1, 0)) as SolidEntity);
    const b = solidPlanBounds(s.at, s.rotation, s.primitive);
    expect(b.minY).toBeCloseTo(-3, 3);
    expect(b.maxY).toBeCloseTo(-1, 3);
  });
});

/**
 * INTERFERE (spec.md §16.12).
 *
 * A clash check answers three separable questions — WHICH pairs overlap, HOW
 * MUCH, and in what order they should be worked — and each is tested on its own,
 * because a check that finds the right clashes and reports them in an arbitrary
 * order is a list nobody works from.
 */
describe("interferences", () => {
  /** A unit-ish box at (x, 0), 4 long and 4 wide, 4 tall. */
  const at = (x: number, size = 4) =>
    facesOf({ kind: "box", length: size, width: size, height: size }, pt(x, 0));

  it("finds a pair that OVERLAPS and measures how much", () => {
    // Two 4-cubes, centres 2 apart: they share a 2 × 4 × 4 slab = 32.
    const found = interferences([at(0), at(2)], ORIGIN);
    expect(Array.isArray(found)).toBe(true);
    const clashes = found as Clash[];
    expect(clashes).toHaveLength(1);
    expect(clashes[0].volume).toBeCloseTo(32, 3);
    expect(clashes[0].a).toBe(0);
    expect(clashes[0].b).toBe(1);
  });

  it("reports NOTHING for bodies that merely TOUCH", () => {
    // Centres exactly 4 apart: the faces are coincident and the shared volume is
    // zero. A wall standing on a slab touches it everywhere, and reporting that
    // as a clash would bury every real one under a model's worth of contact.
    expect(interferences([at(0), at(4)], ORIGIN)).toEqual([]);
  });

  it("reports nothing for bodies that are simply apart", () => {
    expect(interferences([at(0), at(100)], ORIGIN)).toEqual([]);
  });

  it("counts each pair ONCE, not once per direction", () => {
    // Three mutually overlapping bodies are three problems, not six. The count
    // is what a coordinator drives to zero, so double-reporting is not cosmetic.
    const found = interferences([at(0), at(1), at(2)], ORIGIN) as Clash[];
    expect(found).toHaveLength(3);
    expect(found.map((c) => `${c.a}${c.b}`).sort()).toEqual(["01", "02", "12"]);
  });

  it("is PAIRWISE, not an n-way intersection", () => {
    // The distinction the command is built on. A body clashing with two others
    // that do not reach each other is two problems for two trades; the volume
    // common to all three is nothing, and an n-way check would report a clean
    // model. Here the middle box overlaps each end box and they miss each other.
    const found = interferences([at(-3), at(0), at(3)], ORIGIN) as Clash[];
    expect(found.map((c) => `${c.a}${c.b}`).sort()).toEqual(["01", "12"]);
  });

  it("orders them WORST FIRST", () => {
    // Deliberately given in the opposite order to the one expected back: a list
    // that happened to arrive sorted would pass without the sort existing.
    const found = interferences([at(0), at(3.5), at(1)], ORIGIN) as Clash[];
    expect(found.length).toBeGreaterThan(1);
    for (let i = 1; i < found.length; i++) {
      expect(found[i - 1].volume).toBeGreaterThanOrEqual(found[i].volume);
    }
    // And the biggest really is the closest pair, not merely the first given.
    expect(found[0].volume).toBeCloseTo(48, 3);
  });

  it("checks ACROSS two sets only, ignoring clashes within each", () => {
    // The reason the second selection exists: structure hits itself at every
    // joint, and that is true and is not a clash. Set A is the first two, which
    // overlap each other; set B is the third, which overlaps the second only.
    const found = interferences([at(0), at(1), at(1.5)], ORIGIN, 2, false) as Clash[];
    expect(found.map((c) => `${c.a}${c.b}`).sort()).toEqual(["02", "12"]);
  });

  it("gives back a MESH of the overlap, not just a number", () => {
    // The results surface §16.12 asked for: a volume says there is a problem, a
    // body says where. Checked by the divergence theorem, like every other mesh
    // in this file, so the triangles are wound as well as present.
    const found = interferences([at(0), at(2)], ORIGIN) as Clash[];
    expect(volumeOf(found[0].mesh)).toBeCloseTo(32, 3);
    expect(found[0].plan.length).toBeGreaterThan(0);
  });

  it("refuses fewer than two solids rather than reporting a clean model", () => {
    // "No interference" and "nothing was checked" are different answers, and a
    // clash check that says the first when it means the second is dangerous.
    expect(interferences([at(0)], ORIGIN)).toEqual({
      refused: "a clash check needs at least two solids.",
    });
  });
});
