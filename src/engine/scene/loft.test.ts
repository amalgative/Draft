import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makePolyline,
  type Entity,
  type SolidEntity,
} from "./entity";
import { profileBase, profileLoop } from "./profile";
import { alignSections, stackRefusal } from "./loft";
import {
  scalePrimitive,
  solidEdges,
  solidFootprint,
  solidFaces,
  solidOutlineHit,
  solidPlanBounds,
  toLocal,
  type LoftSection,
} from "./solid";
import {
  cloneEntities,
  mirrorEntity,
  rotateEntity,
  scaleEntity,
  translateEntity,
} from "../geometry/transform";
import { pt, type Point } from "../geometry/vec";

/**
 * LOFT (spec.md §16.11).
 *
 * The fixtures are deliberately ASYMMETRIC where they can be. A square is
 * unchanged by a quarter turn, so it cannot tell a correspondence that lines up
 * from one rotated by 90°; a centred outline cannot tell whether centring
 * happened. The chevron below is unchanged by nothing at all, which is what makes
 * it able to fail.
 */

/** A square of side `2*half`, centred on `c`. Area 4·half². */
const square = (id: string, half = 2, c = pt(0, 0), elevation?: number): Entity => ({
  ...makePolyline(
    id,
    [
      { x: c.x - half, y: c.y - half, bulge: 0 },
      { x: c.x + half, y: c.y - half, bulge: 0 },
      { x: c.x + half, y: c.y + half, bulge: 0 },
      { x: c.x - half, y: c.y + half, bulge: 0 },
    ],
    true,
    "0",
  ),
  elevation,
});

/**
 * A CHEVRON — five vertices, one of them reflex, and no symmetry that survives a
 * rotation. Its area is the 12×8 bounding rectangle less the 12×4 notch triangle:
 * 96 − 24 = 72.
 */
const chevron = (id: string, elevation?: number, scale = 1, at = pt(0, 0)): Entity => ({
  ...makePolyline(
    id,
    [
      { x: -6, y: -4, bulge: 0 },
      { x: 6, y: -4, bulge: 0 },
      { x: 6, y: 4, bulge: 0 },
      { x: 0, y: 0, bulge: 0 }, // the reflex vertex
      { x: -6, y: 4, bulge: 0 },
    ].map((v) => ({ ...v, x: v.x * scale + at.x, y: v.y * scale + at.y })),
    true,
    "0",
  ),
  elevation,
});

const CHEVRON_AREA = 72;

/** Build the loft a command would build, so the geometry is tested as it ships. */
function loftOf(sections: readonly Entity[], id = "L"): SolidEntity {
  const first = sections[0];
  const baseZ = first.elevation ?? 0;
  const at = profileBase(profileLoop(first) as never);
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: baseZ,
    at,
    rotation: 0,
    primitive: {
      kind: "loft",
      sections: sections.map(
        (e): LoftSection => ({
          id: e.id,
          loop: toLocal(at, 0, profileLoop(e) as never),
          z: (e.elevation ?? 0) - baseZ,
        }),
      ),
    },
  };
}

/**
 * Signed volume by the divergence theorem — the strongest single check available
 * here. One number says the mesh CLOSES, that every normal points outward, and
 * that the body is the size its inputs claim; and because the true volume is
 * origin-independent, measuring it again from somewhere else is the closure test.
 */
function volumeOf(solid: SolidEntity, tolerance = 0.002): number {
  let v = 0;
  for (const f of solidFaces(solid.at, solid.elevation ?? 0, solid.rotation, solid.primitive, tolerance)) {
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

/** Total area of every face, which the volume check cannot see (spurious cap area cancels). */
function faceArea(solid: SolidEntity, tolerance = 0.002): number {
  let sum = 0;
  for (const f of solidFaces(solid.at, solid.elevation ?? 0, solid.rotation, solid.primitive, tolerance)) {
    for (let i = 1; i + 1 < f.length; i++) {
      const u = { x: f[i].x - f[0].x, y: f[i].y - f[0].y, z: f[i].z - f[0].z };
      const w = { x: f[i + 1].x - f[0].x, y: f[i + 1].y - f[0].y, z: f[i + 1].z - f[0].z };
      sum +=
        Math.hypot(
          u.y * w.z - u.z * w.y,
          u.z * w.x - u.x * w.z,
          u.x * w.y - u.y * w.x,
        ) / 2;
    }
  }
  return sum;
}

describe("stackRefusal — which stacks are a body (spec.md §16.11)", () => {
  it("needs two sections", () => {
    expect(stackRefusal([0])).toMatch(/at least two/);
  });

  it("refuses two sections at the SAME elevation", () => {
    // The band between them has no height, so the body has no volume there.
    expect(stackRefusal([0, 0])).toMatch(/share an elevation/);
    expect(stackRefusal([0, 10, 10, 20])).toMatch(/share an elevation/);
  });

  it("refuses a stack that DOUBLES BACK", () => {
    // Up then down is a body that passes through itself — the same thing §16.11
    // refuses a revolve for when its profile crosses its own axis.
    expect(stackRefusal([0, 10, 5])).toMatch(/double back/);
    expect(stackRefusal([0, -10, -5])).toMatch(/double back/);
  });

  it("accepts a stack that DESCENDS", () => {
    // §16.11 says "in order", not "upward". A drafter working down from a roof
    // plan is ordering sections just as deliberately as one working up.
    expect(stackRefusal([20, 10, 0])).toBeNull();
    expect(stackRefusal([0, 10, 20])).toBeNull();
  });
});

describe("alignSections — the correspondence (the only genuinely new problem)", () => {
  const loopOf = (e: Entity) => profileLoop(e) as never as { x: number; y: number }[];

  it("maps every vertex of one section onto its twin in an identical one", () => {
    // The case that matters most: a plan copied upward must not twist. A chevron
    // rather than a square, because a square lofted onto a square rotated 90° is
    // the SAME correspondence by symmetry and could not tell the two apart.
    const rings = alignSections([loopOf(chevron("A")), loopOf(chevron("B"))])!;
    expect(rings).toHaveLength(2);
    expect(rings[0]).toHaveLength(5);
    for (let k = 0; k < rings[0].length; k++) {
      expect(rings[1][k].x).toBeCloseTo(rings[0][k].x, 9);
      expect(rings[1][k].y).toBeCloseTo(rings[0][k].y, 9);
    }
  });

  it("finds the alignment when the second section was DRAWN from another vertex", () => {
    // Same outline, traced starting two corners along. Arc length alone would
    // start it in the wrong place and shear the body; the offset search is what
    // brings it back.
    const rotatedStart = makePolyline(
      "B",
      [
        { x: 6, y: 4, bulge: 0 },
        { x: 0, y: 0, bulge: 0 },
        { x: -6, y: 4, bulge: 0 },
        { x: -6, y: -4, bulge: 0 },
        { x: 6, y: -4, bulge: 0 },
      ],
      true,
      "0",
    );
    const rings = alignSections([loopOf(chevron("A")), loopOf(rotatedStart)])!;
    for (let k = 0; k < rings[0].length; k++) {
      expect(rings[1][k].x).toBeCloseTo(rings[0][k].x, 9);
      expect(rings[1][k].y).toBeCloseTo(rings[0][k].y, 9);
    }
  });

  it("keeps every CORNER of every section — the union of parameters, not an even division", () => {
    // A square sampled at 40 even divisions loses its corners: the section that
    // goes into the loft is not the section that was drawn. Taking the union of
    // the sections' own vertex parameters preserves all four exactly, at the cost
    // of a few extra points along each edge.
    const rings = alignSections([
      loopOf(square("A", 2)),
      loopOf(makeCircle("B", pt(0, 0), 2, "0")),
    ])!;
    for (const corner of [pt(-2, -2), pt(2, -2), pt(2, 2), pt(-2, 2)]) {
      const hit = rings[0].some(
        (q) => Math.abs(q.x - corner.x) < 1e-9 && Math.abs(q.y - corner.y) < 1e-9,
      );
      expect(hit).toBe(true);
    }
    // Both rings resampled to the same length, which is what makes them stitchable.
    expect(rings[1]).toHaveLength(rings[0].length);
  });

  it("puts a square's corners over the DIAGONALS of a circle, not at an arbitrary phase", () => {
    // The twist test. A circle scores every offset equally to within rounding, so
    // without a deliberate tie-break the correspondence lands wherever floating
    // point happens to favour and the loft spirals by a fraction of a facet.
    const rings = alignSections([
      loopOf(square("A", 2)),
      loopOf(makeCircle("B", pt(0, 0), 2, "0")),
    ])!;
    const corner = rings[0].findIndex((q) => Math.abs(q.x - 2) < 1e-9 && Math.abs(q.y - 2) < 1e-9);
    const opposite = rings[1][corner];
    // 45° on the circle, to within one facet of its tessellation.
    expect(Math.atan2(opposite.y, opposite.x)).toBeCloseTo(Math.PI / 4, 1);
  });

  it("follows the ANGLE round, so a square onto a square turned 45° does not twist", () => {
    // The corners of one run to the middles of the other's edges, which is the
    // shortest way round. Aligning corner TO corner instead — the answer you get
    // from considering only each section's own vertices as starting points — is a
    // 45° spiral up a body whose two ends are the same square.
    const turned = makePolyline(
      "B",
      [0, 1, 2, 3].map((k) => {
        const a = (k * Math.PI) / 2;
        return { x: 2 * Math.SQRT2 * Math.cos(a), y: 2 * Math.SQRT2 * Math.sin(a), bulge: 0 };
      }),
      true,
      "0",
    );
    const rings = alignSections([loopOf(square("A", 2)), loopOf(turned)])!;
    const angle = (q: { x: number; y: number }) => Math.atan2(q.y, q.x);
    for (let k = 0; k < rings[0].length; k++) {
      expect(angle(rings[1][k])).toBeCloseTo(angle(rings[0][k]), 6);
    }
  });

  it("refuses a degenerate section rather than meshing NaNs", () => {
    // Three ways to be degenerate, and each has its own guard: too few points,
    // no perimeter at all, and a stack of one.
    expect(alignSections([loopOf(square("A")), [pt(0, 0), pt(1, 1), pt(0, 0)]])).toBeNull();
    const dot = pt(3, 3);
    expect(alignSections([loopOf(square("A")), [dot, dot, dot, dot]])).toBeNull();
    expect(alignSections([loopOf(square("A"))])).toBeNull();
  });
});

describe("a loft's geometry", () => {
  it("is a PRISM when both sections are the same — volume, and no twist", () => {
    // A twisted correspondence would still close and still be wound outward; what
    // it would not be is 72 x 10. This is the no-twist test that matters, because
    // it measures the body rather than the indices.
    const v = volumeOf(loftOf([chevron("A", 0), chevron("B", 10)]));
    expect(v).toBeCloseTo(CHEVRON_AREA * 10, 6);
  });

  it("is a PRISM when the section is SYMMETRIC too — an antiprism is not the answer", () => {
    // The chevron above cannot catch this one. A square lines up with itself at
    // four different offsets, all costing exactly the same, so the correspondence
    // is decided by which of an exact tie is taken — and taking the last leaves a
    // square copied straight upward stitched to itself a quarter turn round. The
    // body still closes and is still wound outward; it is just 2/3 of the volume.
    const v = volumeOf(loftOf([square("A", 2, pt(0, 0), 0), square("B", 2, pt(0, 0), 10)]));
    expect(v).toBeCloseTo(16 * 10, 6);
  });

  it("is a FRUSTUM between two sizes, to the exact prismatoid volume", () => {
    // h/3 · (A₁ + A₂ + √(A₁A₂)) — exact here, because the ruled surface between
    // two homothetic squares is planar on each side.
    const v = volumeOf(loftOf([square("A", 2, pt(0, 0), 0), square("B", 1, pt(0, 0), 12)]));
    expect(v).toBeCloseTo((12 / 3) * (16 + 4 + Math.sqrt(16 * 4)), 6);
  });

  it("CLOSES, which is what origin-independence proves", () => {
    // A signed volume that changes when the body moves is a mesh with a hole in
    // it: the divergence theorem only holds over a closed surface.
    const s = loftOf([chevron("A", 0), chevron("B", 10, 0.5)]);
    const here = volumeOf(s);
    expect(volumeOf(translateEntity(s, 900, -400) as SolidEntity)).toBeCloseTo(here, 4);
  });

  it("caps a CONCAVE section without painting across the notch", () => {
    // The volume check cannot see this: a cap triangle spanning the chevron's
    // notch adds area that cancels against the matching one at the other end.
    // Total face area can — 2 caps of 72 plus 5 walls of (edge × 10).
    const s = loftOf([chevron("A", 0), chevron("B", 10)]);
    const perimeter = 12 + 8 + Math.hypot(6, 4) * 2 + 8;
    expect(faceArea(s)).toBeCloseTo(2 * CHEVRON_AREA + perimeter * 10, 6);
  });

  it("is wound OUTWARD whether the stack climbs or FALLS", () => {
    // A descending stack is the ascending one mirrored through its base, which
    // inverts every normal. Nothing in a wireframe would show it; the sign does.
    const up = volumeOf(loftOf([chevron("A", 0), chevron("B", 10, 0.5)]));
    const down = volumeOf(loftOf([chevron("B", 10, 0.5), chevron("A", 0)]));
    expect(up).toBeGreaterThan(0);
    expect(down).toBeCloseTo(up, 6);
  });

  it("lofts through THREE sections, not just two", () => {
    // Two stacked frustums, which the graph, the cache and the stitch all have to
    // handle as one body rather than as a pair.
    const v = volumeOf(
      loftOf([square("A", 2, pt(0, 0), 0), square("B", 1, pt(0, 0), 12), square("C", 1, pt(0, 0), 20)]),
    );
    const frustum = (12 / 3) * (16 + 4 + Math.sqrt(16 * 4));
    expect(v).toBeCloseTo(frustum + 8 * 4, 6);
  });

  it("takes each section where it was DRAWN — a leaning stack is not upright", () => {
    // Sections need not share a centre. One offset from the other makes a sheared
    // body, and its plan extent covers both outlines rather than either.
    const s = loftOf([square("A", 2, pt(0, 0), 0), square("B", 2, pt(10, 0), 10)]);
    expect(volumeOf(s)).toBeCloseTo(16 * 10, 6);
    expect(solidPlanBounds(s.at, s.rotation, s.primitive)).toEqual({
      minX: -2,
      minY: -2,
      maxX: 12,
      maxY: 2,
    });
  });

  it("bounds EXACTLY, from the sections alone", () => {
    // A ruled line between two sections projects to a straight segment in plan,
    // and a segment's extreme along any direction is at one of its ends — so
    // nothing between two sections reaches outside them both.
    const s = loftOf([square("A", 2, pt(0, 0), 0), square("B", 1, pt(0, 0), 10)]);
    expect(solidPlanBounds(s.at, s.rotation, s.primitive)).toEqual({
      minX: -2,
      minY: -2,
      maxX: 2,
      maxY: 2,
    });
    // Both sections in plan, not just the outer one — the top edge of a frustum
    // is a real curve on the body and has to be snappable.
    expect(solidFootprint(s.at, s.rotation, s.primitive)).toHaveLength(2);
  });

  it("caps from the SECTION, not from the resampled ring", () => {
    // A square stitched to a circle is resampled to the circle's vertex count, so
    // capping from the ring would end a square-bottomed loft in forty triangles.
    // The section itself is still a square, and caps as one quad.
    const s = loftOf([square("A", 2, pt(0, 0), 0), { ...makeCircle("B", pt(0, 0), 2, "0"), elevation: 10 }]);
    const faces = solidFaces(s.at, 0, s.rotation, s.primitive);
    const bottom = faces.filter((f) => f.every((q) => q.z === 0));
    expect(bottom).toHaveLength(1);
    expect(bottom[0]).toHaveLength(4);
  });

  it("picks by its section OUTLINES, which is what the 2D pane draws", () => {
    // The plan of a solid is loops, and a pick has to agree with them: a click on
    // the empty grid inside a frustum's top circle is not a click on the solid.
    const s = loftOf([square("A", 4, pt(0, 0), 0), square("B", 1, pt(0, 0), 10)]);
    const hit = (p: Point) => solidOutlineHit(s.at, s.rotation, s.primitive, p, 0.1);
    expect(hit(pt(4, 0))).toBe(true); // on the base outline
    expect(hit(pt(1, 0))).toBe(true); // on the top outline, a real edge in plan
    expect(hit(pt(2.5, 0))).toBe(false); // between the two, on neither
  });

  it("draws each section plus four longitudinals, and no picket fence", () => {
    // §16.9: facets are a display artefact. Two tessellated circles have no corner
    // between them, so the fallback of four spaced runs is what reads as a round
    // form — one run per sample would hide the body behind its own edges.
    const round = loftOf([
      { ...makeCircle("A", pt(0, 0), 5, "0"), elevation: 0 },
      { ...makeCircle("B", pt(0, 0), 3, "0"), elevation: 10 },
    ]);
    expect(solidEdges(round.at, 0, round.rotation, round.primitive)).toHaveLength(2 + 4);

    // A chevron has five corners, and every one earns an edge.
    const kinked = loftOf([chevron("A", 0), chevron("B", 10, 0.5)]);
    expect(solidEdges(kinked.at, 0, kinked.rotation, kinked.primitive)).toHaveLength(2 + 5);
  });

  it("SCALE takes the outlines and the stack HEIGHT together", () => {
    // Volume goes as the cube of a uniform scale. Scaling the plan alone would
    // give the square, which is the mistake a purely 2D reading makes.
    const s = loftOf([chevron("A", 0), chevron("B", 10, 0.5)]);
    const before = volumeOf(s);
    const bigger = scaleEntity(s, pt(0, 0), 3) as SolidEntity;
    expect(volumeOf(bigger)).toBeCloseTo(before * 27, 4);
    // ...and directly, so a failure names the primitive rather than the command.
    const p = scalePrimitive(s.primitive, 2);
    if (p.kind !== "loft") throw new Error("kind");
    expect(p.sections[1].z).toBeCloseTo(20, 9);
  });

  it("MIRRORS to the reflected SHAPE, not merely to a body of the same size", () => {
    // `rotation` cannot express a reflection, so mirroring the frame alone leaves
    // a chevron pointing its original way — turned, not reflected. The winding is
    // re-normalised either way, so the volume is right and nothing about it is
    // wrong except the shape. Only the geometry can see this.
    // The chevron above is no good here, and neither is any outline symmetric
    // about EITHER axis: mirroring the frame alone comes out as a half turn, so a
    // shape a flip in y maps onto itself compares equal to its own reflection.
    // This one has no symmetry at all — a corner is raised as well as the apex
    // being off centre.
    const leaning = (id: string, elevation: number, scale = 1): Entity => ({
      ...makePolyline(
        id,
        [
          { x: -6, y: -4, bulge: 0 },
          { x: 6, y: -4, bulge: 0 },
          { x: 6, y: 7, bulge: 0 },
          { x: 3, y: 0, bulge: 0 },
          { x: -6, y: 4, bulge: 0 },
        ].map((v) => ({ ...v, x: v.x * scale, y: v.y * scale })),
        true,
        "0",
      ),
      elevation,
    });
    const s = loftOf([leaning("A", 0), leaning("B", 10, 0.5)]);
    const m = mirrorEntity(s, pt(1, 0), pt(1, 3)) as SolidEntity;
    const plan = (e: SolidEntity) =>
      new Set(
        solidFootprint(e.at, e.rotation, e.primitive)[0].map(
          (q) => `${q.x.toFixed(6)},${q.y.toFixed(6)}`,
        ),
      );
    const reflected = new Set(
      solidFootprint(s.at, s.rotation, s.primitive)[0].map(
        (q) => `${(2 - q.x).toFixed(6)},${q.y.toFixed(6)}`,
      ),
    );
    expect(plan(m)).toEqual(reflected);
  });

  it("stays wound outward through MOVE, ROTATE and MIRROR", () => {
    // A reflection reverses orientation, so a mirrored loft whose sections were
    // not flipped in local Y comes out entirely inside out — correct in
    // wireframe, correct in volume to the SIGN, and lit from within when shaded.
    const s = loftOf([chevron("A", 0), chevron("B", 10, 0.5)]);
    const v = volumeOf(s);
    for (const t of [
      translateEntity(s, 55, -20) as SolidEntity,
      rotateEntity(s, pt(4, 4), 0.9) as SolidEntity,
      mirrorEntity(s, pt(0, 0), pt(0, 1)) as SolidEntity,
      mirrorEntity(s, pt(3, 1), pt(7, 9)) as SolidEntity,
    ]) {
      expect(volumeOf(t)).toBeCloseTo(v, 5);
    }
  });
});

describe("a loft's associativity — N inputs through one graph", () => {
  function scene() {
    const solid = loftOf([chevron("A", 0), chevron("B", 10, 0.5)]);
    const d = new Drawing("d", "test");
    d.addMany([
      { ...chevron("A", 0), consumedBy: solid.id },
      { ...chevron("B", 10, 0.5), consumedBy: solid.id },
      solid,
    ]);
    return { d, solid };
  }

  const sectionsOf = (d: Drawing, id: string) => {
    const e = d.get(id) as SolidEntity;
    if (e.primitive.kind !== "loft") throw new Error("kind");
    return e.primitive.sections;
  };

  it("regenerates when ANY section changes — one edge per section", () => {
    // A per-feature observer would have needed to know how many inputs a solid
    // has. The graph took a list of ids and the same recompute pass did the rest.
    const { d, solid } = scene();
    d.replace({ ...chevron("B", 10, 0.9), consumedBy: solid.id });
    const after = sectionsOf(d, solid.id);
    expect(Math.max(...after[1].loop.map((q) => q.x))).toBeCloseTo(6 * 0.9, 9);
    // ...and the section that did not change is untouched.
    expect(Math.max(...after[0].loop.map((q) => q.x))).toBeCloseTo(6, 9);
  });

  it("regenerates in the solid's OWN frame, so a body that has been moved stays put", () => {
    // The cache is local to the solid, and the pass has to re-derive it there. In
    // world coordinates the geometry comes out doubly offset the moment anything
    // regenerates — invisible whenever a fixture happens to sit on the origin,
    // which is why this one is drawn 300 units away.
    const away = (id: string, elevation: number, scale = 1) =>
      chevron(id, elevation, scale, pt(300, -120));
    const solid = loftOf([away("A", 0), away("B", 10, 0.5)]);
    const d = new Drawing("d", "test");
    d.addMany([
      { ...away("A", 0), consumedBy: solid.id },
      { ...away("B", 10, 0.5), consumedBy: solid.id },
      solid,
    ]);
    const before = solidPlanBounds(solid.at, solid.rotation, solid.primitive);
    d.replace({ ...away("A", 0), consumedBy: solid.id });
    const after = d.get(solid.id) as SolidEntity;
    expect(solidPlanBounds(after.at, after.rotation, after.primitive)).toEqual(before);
  });

  it("consumes EVERY section, so none is left drawn inside the body", () => {
    const { d, solid } = scene();
    expect(d.visible(d.get("A")!)).toBe(false);
    expect(d.visible(d.get("B")!)).toBe(false);
    expect(d.consumedSourcesOf([solid.id]).sort()).toEqual(["A", "B"]);
  });

  it("keeps a section whose source has GONE, and lets the others follow", () => {
    // Independently per section, as a dimension keeps its last measurement. A
    // stack that froze whole because one input vanished would be far worse.
    const { d, solid } = scene();
    d.remove(["A"]);
    d.replace({ ...chevron("B", 10, 0.9), consumedBy: solid.id });
    const after = sectionsOf(d, solid.id);
    expect(Math.max(...after[0].loop.map((q) => q.x))).toBeCloseTo(6, 9);
    expect(Math.max(...after[1].loop.map((q) => q.x))).toBeCloseTo(6 * 0.9, 9);
  });

  it("COPY rewires the clone to its OWN sections", () => {
    // A copy still wired to the original's sections re-derives its outlines in
    // the clone's local frame from geometry that never moved, so the copy jumps
    // back across the drawing on the next edit.
    const { solid } = scene();
    const sources = [
      { ...chevron("A", 0), consumedBy: solid.id },
      { ...chevron("B", 10, 0.5), consumedBy: solid.id },
    ];
    let n = 0;
    const clones = cloneEntities([solid, ...sources], () => `c${n++}`);
    const copy = clones[0] as SolidEntity;
    if (copy.primitive.kind !== "loft") throw new Error("kind");
    expect(copy.primitive.sections.map((s) => s.id)).toEqual(["c1", "c2"]);
    expect(clones[1].consumedBy).toBe("c0");
  });

  it("deep-copies every section, so editing one body cannot deform the other", () => {
    const { solid } = scene();
    let n = 0;
    const [copy] = cloneEntities([solid], () => `c${n++}`) as SolidEntity[];
    if (copy.primitive.kind !== "loft" || solid.primitive.kind !== "loft") throw new Error("kind");
    expect(copy.primitive.sections[0].loop).not.toBe(solid.primitive.sections[0].loop);
    expect(copy.primitive.sections[0].loop[0]).not.toBe(solid.primitive.sections[0].loop[0]);
  });

  it("DETACHES a copy made without its sections", () => {
    // Pointing at the originals is the one genuinely wrong answer.
    const { solid } = scene();
    let n = 0;
    const [copy] = cloneEntities([solid], () => `c${n++}`) as SolidEntity[];
    if (copy.primitive.kind !== "loft") throw new Error("kind");
    expect(copy.primitive.sections.every((s) => s.id === "")).toBe(true);
    // ...and it keeps the geometry it had, rather than emptying.
    expect(volumeOf(copy)).toBeCloseTo(volumeOf(solid), 6);
  });
});
