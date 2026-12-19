import { describe, expect, it } from "vitest";
import {
  boxCorners,
  circleSegments,
  pressPullTop,
  scalePrimitive,
  solidEdges,
  solidFaces,
  solidFootprint,
  solidOutlineHit,
  solidPlanBounds,
  type BoxParams,
  type ConeParams,
  type CylinderParams,
  type LoftParams,
  type Point3,
  type PyramidParams,
  type SolidPrimitive,
  type SphereParams,
  type TorusParams,
  type WedgeParams,
} from "./solid";
import { entityBounds, hitTest, flatten, DEFAULT_APPEARANCE, type SolidEntity } from "./entity";
import { translateEntity, rotateEntity, scaleEntity, mirrorEntity } from "../geometry/transform";
import { pt } from "../geometry/vec";

const box: BoxParams = { kind: "box", length: 10, width: 6, height: 4 };

const solid = (over: Partial<SolidEntity> = {}): SolidEntity => ({
  id: "1",
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: box,
  ...over,
});

describe("boxCorners", () => {
  it("gives eight corners, base ring then top ring", () => {
    const c = boxCorners(pt(0, 0), 0, 0, box);
    expect(c).toHaveLength(8);
    expect(c.slice(0, 4).every((p) => p.z === 0)).toBe(true);
    expect(c.slice(4).every((p) => p.z === 4)).toBe(true);
  });

  it("centres the footprint on the base point", () => {
    const c = boxCorners(pt(100, 50), 0, 0, box);
    expect(Math.min(...c.map((p) => p.x))).toBe(95);
    expect(Math.max(...c.map((p) => p.x))).toBe(105);
    expect(Math.min(...c.map((p) => p.y))).toBe(47);
    expect(Math.max(...c.map((p) => p.y))).toBe(53);
  });

  it("starts the top ring at the base Z, so elevation stacks", () => {
    const c = boxCorners(pt(0, 0), 12, 0, box);
    expect(c[0].z).toBe(12);
    expect(c[4].z).toBe(16);
  });

  it("extrudes DOWNWARD for a negative height", () => {
    const c = boxCorners(pt(0, 0), 0, 0, { ...box, height: -4 });
    expect(c[4].z).toBe(-4);
  });

  it("rotates the footprint about the base point", () => {
    // A quarter turn swaps the plan extents.
    const c = boxCorners(pt(0, 0), 0, Math.PI / 2, box);
    const w = Math.max(...c.map((p) => p.x)) - Math.min(...c.map((p) => p.x));
    const d = Math.max(...c.map((p) => p.y)) - Math.min(...c.map((p) => p.y));
    expect(w).toBeCloseTo(6, 9);
    expect(d).toBeCloseTo(10, 9);
  });
});

describe("solidEdges", () => {
  it("describes a box's twelve edges", () => {
    // Base ring (4) + top ring (4) + four verticals, as six polylines: two
    // closed rings and four segments.
    const edges = solidEdges(pt(0, 0), 0, 0, box);
    const segments = edges.reduce((n, e) => n + e.length - 1, 0);
    expect(segments).toBe(12);
  });

  it("closes both rings", () => {
    const [base, top] = solidEdges(pt(0, 0), 0, 0, box);
    expect(base[0]).toEqual(base[base.length - 1]);
    expect(top[0]).toEqual(top[top.length - 1]);
  });

  it("joins base to top, not base to base", () => {
    // The verticals must actually change Z. A vertical that did not would draw
    // the box as two flat rings with nothing connecting them.
    const verticals = solidEdges(pt(0, 0), 0, 0, box).slice(2);
    expect(verticals).toHaveLength(4);
    for (const v of verticals) {
      expect(v[0].z).toBe(0);
      expect(v[1].z).toBe(4);
      expect(v[0].x).toBe(v[1].x);
      expect(v[0].y).toBe(v[1].y);
    }
  });
});

describe("the solid entity in the 2D pane", () => {
  it("bounds are the plan footprint, unaffected by height", () => {
    const b = entityBounds(solid());
    expect(b).toEqual({ minX: -5, minY: -3, maxX: 5, maxY: 3 });
    const tall = entityBounds(solid({ primitive: { ...box, height: 1000 } }));
    expect(tall).toEqual(b);
  });

  it("picks by its outline, not its interior", () => {
    // A solid that swallowed every click inside its plan extent would make
    // anything drawn within it unselectable.
    expect(hitTest(solid(), pt(5, 0), 0.1)).toBe(true); // on the edge
    expect(hitTest(solid(), pt(0, 0), 0.1)).toBe(false); // dead centre
  });

  it("flattens to its footprint so the 2D pane draws it", () => {
    const paths = flatten(solid(), 0.1);
    expect(paths).toHaveLength(1);
    expect(paths[0]).toHaveLength(5); // closed rectangle
  });
});

describe("transforms (spec.md §16.13)", () => {
  it("MOVE shifts the base point and leaves parameters alone", () => {
    const m = translateEntity(solid(), 10, 5) as SolidEntity;
    expect(m.at).toEqual({ x: 10, y: 5 });
    expect(m.primitive).toEqual(box);
  });

  it("ROTATE turns the solid as well as moving it", () => {
    // Moving the base point alone would slide the box around the origin while
    // it stubbornly kept facing its original way.
    const r = rotateEntity(solid({ at: pt(10, 0) }), pt(0, 0), Math.PI / 2) as SolidEntity;
    expect(r.at.x).toBeCloseTo(0, 9);
    expect(r.at.y).toBeCloseTo(10, 9);
    expect(r.rotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it("SCALE is uniform and includes the HEIGHT", () => {
    // The dimension a purely 2D reading would forget.
    const s = scaleEntity(solid(), pt(0, 0), 2) as SolidEntity;
    expect(s.primitive).toEqual({ kind: "box", length: 20, width: 12, height: 8 });
  });

  it("SCALE leaves the ELEVATION alone", () => {
    // Elevation is a position in Z and the scale origin is a 2D point with no
    // Z, so there is no defined centre to scale it about. Guessing z = 0 would
    // silently move every raised solid whenever someone scaled a drawing.
    const s = scaleEntity(solid({ elevation: 30 }), pt(0, 0), 2) as SolidEntity;
    expect(s.elevation).toBe(30);
  });

  it("MIRROR reflects the plan orientation and leaves height alone", () => {
    const m = mirrorEntity(solid({ at: pt(4, 0), rotation: 0.3 }), pt(0, 0), pt(0, 1)) as SolidEntity;
    expect(m.at.x).toBeCloseTo(-4, 9);
    expect(m.primitive).toEqual(box);
    // Reflected about the Y axis (axis angle π/2): 2·(π/2) − 0.3.
    expect(m.rotation).toBeCloseTo(Math.PI - 0.3, 9);
  });
});

describe("solidFootprint", () => {
  it("is one closed loop of five points", () => {
    const loops = solidFootprint(pt(0, 0), 0, box);
    expect(loops).toHaveLength(1);
    expect(loops[0]).toHaveLength(5);
    expect(loops[0][0]).toEqual(loops[0][4]);
  });

  it("ignores height entirely — it is a plan outline", () => {
    const a = solidFootprint(pt(0, 0), 0, box);
    const b = solidFootprint(pt(0, 0), 0, { ...box, height: 999 });
    expect(a).toEqual(b);
  });
});

const cyl: CylinderParams = { kind: "cylinder", radius: 10, height: 25 };
const cylinder = (over: Partial<SolidEntity> = {}): SolidEntity =>
  solid({ primitive: cyl, ...over });

describe("cylinder — the first curved solid", () => {
  it("facets its rings and gives FOUR verticals, not one per facet", () => {
    // A vertical per facet draws a picket fence that hides everything behind
    // it and gets denser as you zoom in. Four is what reads as a cylinder.
    const edges = solidEdges(pt(0, 0), 0, 0, cyl, 0.1);
    expect(edges.length).toBe(2 + 4);
    expect(edges[0].length).toBeGreaterThan(8); // base ring is tessellated
    for (const v of edges.slice(2)) expect(v).toHaveLength(2);
  });

  it("facets more finely at a tighter tolerance", () => {
    const coarse = solidEdges(pt(0, 0), 0, 0, cyl, 2)[0].length;
    const fine = solidEdges(pt(0, 0), 0, 0, cyl, 0.01)[0].length;
    expect(fine).toBeGreaterThan(coarse);
  });

  it("stacks on its base Z like every other solid", () => {
    const edges = solidEdges(pt(0, 0), 40, 0, cyl, 0.5);
    expect(edges[0][0].z).toBe(40);
    expect(edges[1][0].z).toBe(65);
  });

  it("has EXACT plan bounds, not the tessellated ones", () => {
    // The whole point of §16.9's rule. A faceted loop falls inside the true
    // circle by up to the sagitta; bounds taken from it would index the solid
    // smaller than it draws, which is a picking bug that appears only at some
    // zooms.
    const b = entityBounds(cylinder());
    expect(b).toEqual({ minX: -10, minY: -10, maxX: 10, maxY: 10 });

    // The facet loop is INSCRIBED — every vertex sits exactly on the circle and
    // the chords fall inside it — so a tessellated extent can never exceed the
    // exact one, and coincides with it whenever a vertex lands on the axis.
    // That is why the axis-aligned extents alone cannot distinguish exact from
    // tessellated, and why the pick test below is the one that does.
    for (const tol of [0.5, 2, 5]) {
      const faceted = solidFootprint(pt(0, 0), 0, cyl, tol)[0];
      expect(Math.max(...faceted.map((p) => Math.hypot(p.x, p.y)))).toBeCloseTo(10, 9);
    }

    // At tolerance 0.1 the loop takes an ODD 23 segments, so no vertex lands on
    // the +Y axis and the tessellated extent really is short of the true one.
    // This is the case that distinguishes exact bounds from derived ones — at
    // the 8-segment floor a vertex sits on every axis and the two coincide.
    const odd = solidFootprint(pt(0, 0), 0, cyl, 0.1)[0];
    expect(odd.length - 1).toBe(23);
    expect(Math.max(...odd.map((p) => p.y))).toBeLessThan(10);
    expect(b.maxY).toBe(10);
  });

  it("picks against the TRUE circle, at any tessellation", () => {
    // A point exactly on the circle but between two coarse facets must still
    // pick. Against a faceted outline it would miss by the sagitta.
    const onCircle = pt(10 * Math.cos(0.31), 10 * Math.sin(0.31));
    expect(hitTest(cylinder(), onCircle, 1e-9)).toBe(true);
    expect(hitTest(cylinder(), pt(0, 0), 0.1)).toBe(false); // centre is interior
  });

  it("is rotation-invariant in plan", () => {
    expect(entityBounds(cylinder({ rotation: 0.7 }))).toEqual(
      entityBounds(cylinder({ rotation: 0 })),
    );
  });

  it("SCALE scales radius and height together", () => {
    const s = scaleEntity(cylinder(), pt(0, 0), 3) as SolidEntity;
    expect(s.primitive).toEqual({ kind: "cylinder", radius: 30, height: 75 });
  });
});

describe("solidFaces", () => {
  it("gives a box six quads", () => {
    const f = solidFaces(pt(0, 0), 0, 0, box);
    expect(f).toHaveLength(6);
    for (const face of f) expect(face).toHaveLength(4);
  });

  it("gives a cylinder side quads plus two caps", () => {
    const n = circleSegments(cyl.radius, 0.5);
    const f = solidFaces(pt(0, 0), 0, 0, cyl, 0.5);
    // n sides, and n−2 triangles per cap. Not n: a cap is EAR-CLIPPED rather
    // than fanned from a centre point, which needs no extra vertex and is the
    // minimum a polygon can be cut into.
    expect(f).toHaveLength(n + 2 * (n - 2));
  });

  it("closes the cylinder's side ring", () => {
    // The last side quad must return to the first vertex; a gap would leave a
    // visible slit down the cylinder once faces are shaded.
    const f = solidFaces(pt(0, 0), 0, 0, cyl, 0.5);
    const n = circleSegments(cyl.radius, 0.5);
    const first = f[0];
    const last = f[n - 1];
    expect(last[1].x).toBeCloseTo(first[0].x, 9);
    expect(last[1].y).toBeCloseTo(first[0].y, 9);
  });
});

describe("circleSegments", () => {
  it("never drops below eight, however coarse the tolerance", () => {
    // Fewer than eight stops reading as a circle at all. Tolerance 5 on radius
    // 10 computes THREE segments, so this exercises the floor itself — a
    // tolerance so large it trips the early guard would not.
    expect(circleSegments(10, 5)).toBe(8);
    expect(circleSegments(10, 1000)).toBe(8);
  });

  it("increases as the tolerance tightens", () => {
    expect(circleSegments(10, 0.01)).toBeGreaterThan(circleSegments(10, 1));
  });

  it("increases with radius at a fixed tolerance", () => {
    // A bigger circle needs more facets to stay within the same sagitta.
    expect(circleSegments(1000, 0.1)).toBeGreaterThan(circleSegments(10, 0.1));
  });

  it("degrades safely on nonsense input rather than looping forever", () => {
    expect(circleSegments(0, 0.1)).toBe(8);
    expect(circleSegments(10, 0)).toBe(8);
    expect(circleSegments(10, -5)).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// The ring-prism primitives: cone, pyramid, and the wedge that is not one.
// ---------------------------------------------------------------------------

const cone: ConeParams = { kind: "cone", radius: 10, topRadius: 0, height: 30 };
const frustum: ConeParams = { ...cone, topRadius: 5 };
const pyr: PyramidParams = { kind: "pyramid", sides: 4, radius: 10, topRadius: 0, height: 20 };
const wedge: WedgeParams = { kind: "wedge", length: 10, width: 6, height: 4 };

/**
 * Signed volume of a face set, by the divergence theorem.
 *
 * For a CLOSED surface whose faces are wound counter-clockwise seen from
 * outside, Σ (a × b) · c / 6 over every fan triangle is the enclosed volume, and
 * it is positive. Wind one face backwards and its contribution flips sign; leave
 * a hole and the sum stops being origin-independent. So one number checks three
 * separate claims at once — the mesh closes, every normal points out, and the
 * primitive really is the size its parameters say.
 *
 * That is why the tests below also translate the solid away from the origin: an
 * OPEN mesh's "volume" changes when it moves, a closed one's does not.
 */
function meshVolume(faces: Point3[][]): number {
  let v = 0;
  for (const f of faces) {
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

const volumeOf = (p: SolidPrimitive, at = pt(0, 0), baseZ = 0, rotation = 0, tol = 0.001) =>
  meshVolume(solidFaces(at, baseZ, rotation, p, tol));

describe("solidFaces enclose the right volume, wound outward (§16.7 needs normals)", () => {
  // Established here rather than when shading lands: five primitives are cheap
  // to wind consistently and expensive to re-wind once a lit view is the only
  // thing that shows which ones are inside out.
  it("a box encloses length x width x height", () => {
    expect(volumeOf(box)).toBeCloseTo(10 * 6 * 4, 9);
  });

  it("stays positive and unchanged wherever the box is put", () => {
    // Origin independence is the closure test: an open mesh's signed volume
    // depends on where the origin is, a closed one's does not.
    expect(volumeOf(box, pt(500, -300), 90, 0.7)).toBeCloseTo(240, 6);
  });

  it("stays POSITIVE for a negative height", () => {
    // A negative height mirrors the solid through its base, which inverts every
    // normal. Missing that would light the whole solid inside out — and it is
    // invisible in a wireframe, which is all the pane draws today.
    expect(volumeOf({ ...box, height: -4 })).toBeCloseTo(240, 9);
    expect(volumeOf({ ...wedge, height: -4 })).toBeCloseTo(120, 9);
    expect(volumeOf({ ...cone, height: -30 })).toBeGreaterThan(0);
    expect(volumeOf({ ...pyr, height: -20 })).toBeCloseTo((2 * 100 * 20) / 3, 9);
  });

  it("a wedge is exactly half its box", () => {
    expect(volumeOf(wedge)).toBeCloseTo((10 * 6 * 4) / 2, 9);
  });

  it("a pyramid's volume is EXACT — a polygon is not an approximation", () => {
    // Base area of a regular n-gon of circumradius R is (n/2)R²sin(2π/n): 200
    // for a square of R = 10. A pyramid is base x height / 3.
    expect(volumeOf(pyr)).toBeCloseTo((200 * 20) / 3, 9);
    const hex = { ...pyr, sides: 6 };
    expect(volumeOf(hex)).toBeCloseTo((3 * 100 * Math.sin(Math.PI / 3) * 20) / 3, 9);
    // And it does not move with the tessellation tolerance, unlike a cylinder's.
    expect(volumeOf(hex, pt(0, 0), 0, 0, 5)).toBeCloseTo(volumeOf(hex), 9);
  });

  it("a pyramid frustum is the general h(A1 + A2 + sqrt(A1A2))/3", () => {
    // = h·A1(1 + s + s²)/3 for a top scale s. Square base R = 10, top 5, h = 30.
    expect(volumeOf({ ...pyr, topRadius: 5, height: 30 })).toBeCloseTo(
      (30 * 200 * (1 + 0.5 + 0.25)) / 3,
      9,
    );
  });

  it("a cylinder and a cone approach their true volumes FROM BELOW", () => {
    // The facet loop is inscribed, so a tessellated solid is always slightly
    // smaller than the curve it stands for. Under is the honest direction: §16.9
    // says a measurement across a facet is short by the sagitta.
    const trueCyl = Math.PI * 100 * 25;
    const vCyl = volumeOf(cyl);
    expect(vCyl).toBeLessThan(trueCyl);
    expect(vCyl / trueCyl).toBeGreaterThan(0.999);

    const trueCone = (Math.PI * 100 * 30) / 3;
    const vCone = volumeOf(cone);
    expect(vCone).toBeLessThan(trueCone);
    expect(vCone / trueCone).toBeGreaterThan(0.999);
  });

  it("a cone frustum interpolates between cone and cylinder", () => {
    const v = volumeOf(frustum);
    const exact = (Math.PI * 30 * (100 + 50 + 25)) / 3;
    expect(v).toBeLessThan(exact);
    expect(v / exact).toBeGreaterThan(0.999);
  });

  it("keeps a box six quads rather than fanning its caps", () => {
    // A cap of three or four vertices IS a face. Fanning it would export a box
    // as four quads and eight triangles for no gain.
    const f = solidFaces(pt(0, 0), 0, 0, box);
    expect(f).toHaveLength(6);
    for (const face of f) expect(face).toHaveLength(4);
  });

  it("gives a square pyramid four triangles and one quad base", () => {
    const f = solidFaces(pt(0, 0), 0, 0, pyr);
    expect(f).toHaveLength(5);
    expect(f.filter((q) => q.length === 3)).toHaveLength(4);
    expect(f.filter((q) => q.length === 4)).toHaveLength(1);
  });

  it("gives a wedge two triangles and three quads", () => {
    const f = solidFaces(pt(0, 0), 0, 0, wedge);
    expect(f).toHaveLength(5);
    expect(f.filter((q) => q.length === 3)).toHaveLength(2);
    expect(f.filter((q) => q.length === 4)).toHaveLength(3);
  });

  it("closes a cone's tip with no top cap at all", () => {
    // n side triangles + n base-fan triangles, and nothing for a top that is a
    // point. A degenerate zero-area cap would still export and still shade.
    const n = circleSegments(10, 0.5);
    expect(solidFaces(pt(0, 0), 0, 0, cone, 0.5)).toHaveLength(n + (n - 2));
    // The frustum, by contrast, has a real top: n quads and two capped ends.
    expect(solidFaces(pt(0, 0), 0, 0, frustum, 0.5)).toHaveLength(n + 2 * (n - 2));
  });
});

describe("cone", () => {
  it("draws its base ring and four verticals converging on the apex", () => {
    const edges = solidEdges(pt(0, 0), 0, 0, cone, 0.5);
    expect(edges).toHaveLength(1 + 4); // no top ring — the top is a point
    for (const v of edges.slice(1)) {
      expect(v).toHaveLength(2);
      expect(v[1].x).toBeCloseTo(0, 9);
      expect(v[1].y).toBeCloseTo(0, 9);
      expect(v[1].z).toBe(30);
    }
  });

  it("draws a frustum's top ring as well", () => {
    const edges = solidEdges(pt(0, 0), 0, 0, frustum, 0.5);
    expect(edges).toHaveLength(2 + 4);
    // The top ring sits at the top radius, not the base one.
    expect(Math.hypot(edges[1][0].x, edges[1][0].y)).toBeCloseTo(5, 9);
  });

  it("bounds by the WIDER circle, so a flared frustum is not clipped", () => {
    // A frustum whose top is broader than its base would index inside its own
    // top edge if the base radius alone were used — a pick that misses at some
    // zooms and not others.
    const flared: ConeParams = { ...cone, topRadius: 18 };
    expect(solidPlanBounds(pt(0, 0), 0, flared)).toEqual({
      minX: -18,
      minY: -18,
      maxX: 18,
      maxY: 18,
    });
    expect(solidPlanBounds(pt(0, 0), 0, cone)).toEqual({
      minX: -10,
      minY: -10,
      maxX: 10,
      maxY: 10,
    });
  });

  it("shows both circles in plan, and picks against either", () => {
    // A frustum in top view is two concentric circles; drawing only the outer
    // one would render it as a cylinder and leave its top edge unsnappable.
    expect(solidFootprint(pt(0, 0), 0, frustum)).toHaveLength(2);
    expect(solidFootprint(pt(0, 0), 0, cone)).toHaveLength(1); // an apex is a point

    // Exactly on the top circle, deliberately BETWEEN two facets.
    const onTop = pt(5 * Math.cos(0.31), 5 * Math.sin(0.31));
    expect(solidOutlineHit(pt(0, 0), 0, frustum, onTop, 1e-9)).toBe(true);
    expect(solidOutlineHit(pt(0, 0), 0, cone, onTop, 1e-9)).toBe(false);
  });

  it("SCALE takes the top radius with it", () => {
    // The parameter a cylinder does not have, and so the one a copied-from-
    // cylinder implementation would forget.
    expect(scalePrimitive(frustum, 2)).toEqual({
      kind: "cone",
      radius: 20,
      topRadius: 10,
      height: 60,
    });
  });
});

describe("pyramid", () => {
  it("has EXACT bounds at any tolerance — a polygon is not tessellated", () => {
    // The opposite of the cylinder rule, and worth stating: deriving a
    // pyramid's bounds from its outline is not the shortcut it would be for a
    // circle, because that outline IS the geometry.
    const square = solidPlanBounds(pt(0, 0), 0, pyr);
    // Circumradius 10, first vertex straight up: the square's corners are on
    // the axes, so it spans ±10 both ways.
    expect(square.maxX).toBeCloseTo(10, 9);
    expect(square.maxY).toBeCloseTo(10, 9);

    const hex = solidFootprint(pt(0, 0), 0, { ...pyr, sides: 6 });
    for (const q of hex[0]) expect(Math.hypot(q.x, q.y)).toBeCloseTo(10, 9);
    expect(solidFootprint(pt(0, 0), 0, { ...pyr, sides: 6 }, 9)).toEqual(hex);
  });

  it("starts at the vertex straight UP, and turns from there", () => {
    // A square is symmetric enough that its extents cannot tell one start angle
    // from another — only the vertex positions can, and where they sit is what
    // a drafter sees. Straight up is where the conventional POLYGON puts the first one
    // when the radius is typed rather than picked.
    const [first] = solidFootprint(pt(0, 0), 0, { ...pyr, sides: 5 })[0];
    expect(first.x).toBeCloseTo(0, 9);
    expect(first.y).toBeCloseTo(10, 9);

    // ...and `rotation` turns the polygon rather than being ignored.
    const [turned] = solidFootprint(pt(0, 0), Math.PI / 2, { ...pyr, sides: 5 })[0];
    expect(turned.x).toBeCloseTo(-10, 9);
    expect(turned.y).toBeCloseTo(0, 9);
  });

  it("puts a vertical at every corner, because a pyramid IS faceted", () => {
    // Not the four indicative verticals a curved surface gets: these are real
    // edges of the solid, and dropping five of them would draw a hexagonal
    // pyramid as a cone.
    const edges = solidEdges(pt(0, 0), 0, 0, { ...pyr, sides: 6 });
    expect(edges).toHaveLength(1 + 6);
  });

  it("closes its base loop exactly, not merely nearly", () => {
    const [base] = solidEdges(pt(0, 0), 0, 0, { ...pyr, sides: 7 });
    expect(base[base.length - 1]).toEqual(base[0]);
  });

  it("SCALE leaves the SIDE COUNT alone", () => {
    // The case that justifies scaling per-kind instead of spreading over the
    // numeric fields: a spread would turn a hexagonal pyramid into a 12-gon.
    const s = scalePrimitive({ ...pyr, sides: 6, topRadius: 4 }, 2) as PyramidParams;
    expect(s).toEqual({ kind: "pyramid", sides: 6, radius: 20, topRadius: 8, height: 40 });
  });
});

describe("wedge", () => {
  it("draws nine edges — a triangular prism's", () => {
    const edges = solidEdges(pt(0, 0), 0, 0, wedge);
    expect(edges.reduce((n, e) => n + e.length - 1, 0)).toBe(9);
  });

  it("stands the ridge on two TRUE verticals and slopes down to the far edge", () => {
    // Counting nine edges is not enough: swapping a vertical's foot for the
    // corner next to it keeps the count at nine, duplicates a slope line and
    // leaves the high corner floating free of the ridge. What the edges CONNECT
    // is the claim, so that is what is asserted.
    const segs = solidEdges(pt(0, 0), 0, 0, wedge).flatMap((e) =>
      e.slice(1).map((b, i) => [e[i], b] as const),
    );
    const vertical = segs.filter(([a, b]) => a.x === b.x && a.y === b.y && a.z !== b.z);
    expect(vertical).toHaveLength(2);
    for (const [a] of vertical) expect(a.x).toBeCloseTo(-5, 9);

    const sloping = segs.filter(([a, b]) => a.z !== b.z && !(a.x === b.x && a.y === b.y));
    expect(sloping).toHaveLength(2);
    for (const [, b] of sloping) expect(b.x).toBeCloseTo(5, 9);
  });

  it("puts the ridge above the low-X edge, at full height", () => {
    const [, ridge] = solidEdges(pt(0, 0), 0, 0, wedge);
    expect(ridge).toHaveLength(2);
    expect(ridge[0].x).toBeCloseTo(-5, 9);
    expect(ridge[1].x).toBeCloseTo(-5, 9);
    expect(ridge[0].z).toBe(4);
    // ...and the far end really does come down to the base, or it is a box.
    const far = solidEdges(pt(0, 0), 0, 0, wedge)[0].filter((q) => q.x > 0);
    for (const q of far) expect(q.z).toBe(0);
  });

  it("turns the slope round under rotation, without a direction flag", () => {
    // Half a turn is how a wedge whose first corner is the greater-X one is
    // expressed. A stored flag would be a second way to say the same thing, and
    // ROTATE would move one and not the other.
    const [, ridge] = solidEdges(pt(0, 0), 0, Math.PI, wedge);
    expect(ridge[0].x).toBeCloseTo(5, 9);
  });

  it("is a plain rectangle in plan, exactly as its box is", () => {
    // The ridge projects onto the base's own edge, so there is no extra line.
    expect(solidFootprint(pt(0, 0), 0, wedge)).toEqual(
      solidFootprint(pt(0, 0), 0, { kind: "box", length: 10, width: 6, height: 4 }),
    );
  });
});

// ---------------------------------------------------------------------------
// The revolved primitives. Neither is a swept ring: a sphere's silhouette
// closes on itself, and a torus has a hole.
// ---------------------------------------------------------------------------

const sphere: SphereParams = { kind: "sphere", radius: 10 };
const torus: TorusParams = { kind: "torus", radius: 20, tubeRadius: 5 };

describe("sphere", () => {
  it("encloses 4/3 pi r^3, approached FROM BELOW", () => {
    // Same honest direction as the cylinder's: the tessellation is inscribed,
    // so the mesh is always slightly smaller than the sphere it stands for.
    const exact = (4 / 3) * Math.PI * 1000;
    const v = volumeOf(sphere);
    expect(v).toBeLessThan(exact);
    expect(v / exact).toBeGreaterThan(0.999);
  });

  it("is wound OUTWARD wherever it is put, at any tessellation", () => {
    // The volume is positive and origin-independent, which together say the
    // mesh closes and no face is inside out. A wireframe cannot show either.
    for (const tol of [0.001, 0.5, 3]) {
      expect(volumeOf(sphere, pt(300, -120), 45, 0, tol)).toBeGreaterThan(0);
    }
    expect(volumeOf(sphere, pt(300, -120), 45)).toBeCloseTo(volumeOf(sphere), 6);
  });

  it("caps its poles with TRIANGLES, not sliver quads", () => {
    // sin(pi) is 1.2e-16, not 0, so a computed south pole sits a hair off the
    // axis and the cap comes out as a four-sided sliver that still exports and
    // still shades. The profile writes both poles as exact zeros.
    const n = circleSegments(10, 0.5);
    const f = solidFaces(pt(0, 0), 0, 0, sphere, 0.5);
    const triangles = f.filter((q) => q.length === 3);
    expect(triangles).toHaveLength(n * 2); // one ring at each pole
    for (const t of triangles) {
      expect(Math.abs(t.find((q) => Math.hypot(q.x, q.y) < 1e-9)!.z)).toBeCloseTo(10, 9);
    }
  });

  it("spends HALF as many latitude bands as longitude segments", () => {
    // A band spans half the angle a segment does at the equator, so equal counts
    // tessellate the poles twice as finely as they earn — invisible in the
    // result and paid for on every regenerate and every DXF export.
    for (const tol of [0.5, 0.05]) {
      const n = circleSegments(10, tol);
      const bands = Math.ceil(n / 2);
      expect(solidFaces(pt(0, 0), 0, 0, sphere, tol)).toHaveLength(n * bands);
    }
  });

  it("draws three great circles, not a latitude grid", () => {
    // An equator and two meridians is what reads as a sphere; a full grid at the
    // tessellation density is the picket fence the cylinder already refused.
    const edges = solidEdges(pt(0, 0), 0, 0, sphere, 0.1);
    expect(edges).toHaveLength(3);
    for (const loop of edges) {
      for (const q of loop) {
        expect(Math.hypot(q.x, q.y, q.z)).toBeCloseTo(10, 9);
      }
      expect(loop[loop.length - 1]).toEqual(loop[0]);
    }
  });

  it("straddles the construction plane rather than standing on it", () => {
    // `at` is the CENTRE, so an ELEV-60 sphere of radius 10 is centred at z = 60
    // and reaches BELOW the plane. That is the visible consequence of §16.10
    // prompting for a centre, and the thing a drafter has to be able to see.
    const pts = solidEdges(pt(0, 0), 60, 0, sphere, 0.1).flat();
    for (const q of pts) expect(Math.hypot(q.x, q.y, q.z - 60)).toBeCloseTo(10, 9);
    // Not asserted as exactly 50 and 70: the facet rings are INSCRIBED and an
    // odd segment count puts no vertex at either pole, so the drawn extremes
    // fall short by the sagitta. They still reach far past the plane, which is
    // the claim being made.
    expect(Math.min(...pts.map((q) => q.z))).toBeLessThan(51);
    expect(Math.max(...pts.map((q) => q.z))).toBeGreaterThan(69);
  });

  it("has exact bounds and picks against the true circle", () => {
    expect(solidPlanBounds(pt(0, 0), 0, sphere)).toEqual({
      minX: -10,
      minY: -10,
      maxX: 10,
      maxY: 10,
    });
    const between = pt(10 * Math.cos(0.31), 10 * Math.sin(0.31));
    expect(solidOutlineHit(pt(0, 0), 0, sphere, between, 1e-9)).toBe(true);
    expect(solidOutlineHit(pt(0, 0), 0, sphere, pt(0, 0), 0.1)).toBe(false);
  });
});

describe("torus", () => {
  it("encloses 2 pi^2 R r^2, approached FROM BELOW", () => {
    const exact = 2 * Math.PI * Math.PI * 20 * 25;
    const v = volumeOf(torus);
    expect(v).toBeLessThan(exact);
    expect(v / exact).toBeGreaterThan(0.999);
  });

  it("is wound OUTWARD — the failure a wireframe cannot show", () => {
    // Sweeping the tube profile the intuitive way (z rising with the index)
    // turns the whole torus inside out. Every edge still draws correctly, so
    // nothing but the sign of this number would ever catch it.
    expect(volumeOf(torus)).toBeGreaterThan(0);
    expect(volumeOf(torus, pt(-400, 250), 33)).toBeCloseTo(volumeOf(torus), 5);
  });

  it("bounds by its OUTER reach, not its centreline", () => {
    // `radius` is centre-to-tube-centre, so half the tube lies outside it.
    // Indexing at 20 would clip 5 units of solid out of the R-tree.
    expect(solidPlanBounds(pt(0, 0), 0, torus)).toEqual({
      minX: -25,
      minY: -25,
      maxX: 25,
      maxY: 25,
    });
  });

  it("shows its HOLE in plan, and picks against the inner rim", () => {
    // The case that makes footprints LOOPS rather than one loop.
    const loops = solidFootprint(pt(0, 0), 0, torus);
    expect(loops).toHaveLength(2);
    const inner = pt(15 * Math.cos(0.31), 15 * Math.sin(0.31));
    expect(solidOutlineHit(pt(0, 0), 0, torus, inner, 1e-9)).toBe(true);
  });

  it("closes its hole when the tube outgrows the ring", () => {
    // A tube fatter than the ring leaves no hole, so drawing an inner circle
    // would draw a rim that does not exist. Not an error — other CAD programs allow
      // it.
    const fat: TorusParams = { kind: "torus", radius: 5, tubeRadius: 8 };
    expect(solidFootprint(pt(0, 0), 0, fat)).toHaveLength(1);
    expect(solidOutlineHit(pt(0, 0), 0, fat, pt(3, 0), 1e-9)).toBe(false);
    // The outer silhouette is still there, at R + r.
    expect(solidOutlineHit(pt(0, 0), 0, fat, pt(13, 0), 1e-9)).toBe(true);
  });

  it("draws two silhouettes and four tube sections", () => {
    const edges = solidEdges(pt(0, 0), 0, 0, torus, 0.5);
    expect(edges).toHaveLength(2 + 4);
    // Every point of the body is one tube radius from the centreline circle.
    for (const q of edges.flat()) {
      const toAxis = Math.hypot(Math.hypot(q.x, q.y) - 20, q.z);
      expect(toAxis).toBeLessThanOrEqual(5 + 1e-9);
    }
  });

  it("facets by its OUTER circle, so the tolerance means what it says", () => {
    // The sweep has to follow the outer equator, which is `radius + tubeRadius`
    // around. Facetting by the centreline would under-tessellate exactly the
    // part of the surface furthest from the axis, so the sagitta out there would
    // quietly exceed the tolerance the caller asked for.
    for (const tol of [0.5, 0.05]) {
      const around = circleSegments(25, tol);
      const section = circleSegments(5, tol);
      expect(around).toBeGreaterThan(circleSegments(20, tol));
      expect(solidFaces(pt(0, 0), 0, 0, torus, tol)).toHaveLength(around * section);
    }
  });

  it("SCALE takes the tube with it", () => {
    expect(scalePrimitive(torus, 3)).toEqual({ kind: "torus", radius: 60, tubeRadius: 15 });
  });
});

describe("pressPullTop — §16.11's PRESSPULL, applied to a solid", () => {
  it("moves a height along the solid's OWN direction, so pull grows and press shrinks", () => {
    // Measured along the face's outward normal rather than along world Z, which
    // is what makes the two words mean what they say for a solid built downward:
    // there, growing IS downward.
    const up = pressPullTop({ ...box, height: 4 }, 3);
    expect("primitive" in up && (up.primitive as BoxParams).height).toBe(7);
    const down = pressPullTop({ ...box, height: -4 }, 3);
    expect("primitive" in down && (down.primitive as BoxParams).height).toBe(-7);
    const pressed = pressPullTop({ ...box, height: -4 }, -1);
    expect("primitive" in pressed && (pressed.primitive as BoxParams).height).toBe(-3);
  });

  it("refuses to press a face through the solid's own base", () => {
    // Not a solid the other way up — one turned inside out through geometry that
    // is no longer there.
    expect(pressPullTop({ ...box, height: 4 }, -4)).toEqual({
      refusal: "that would press the face through the solid's own base.",
    });
    expect(pressPullTop({ ...box, height: 4 }, -9)).toHaveProperty("refusal");
    expect(pressPullTop({ ...box, height: -4 }, -9)).toHaveProperty("refusal");
  });

  it("changes ONLY the height, leaving every other parameter alone", () => {
    const pulled = pressPullTop({ kind: "cone", radius: 5, topRadius: 2, height: 8 }, 2);
    expect(pulled).toEqual({
      primitive: { kind: "cone", radius: 5, topRadius: 2, height: 10 },
    });
  });

  it("moves a LOFT's last section, and refuses one pressed past the one below", () => {
    const sections = [
      { id: "A", loop: [pt(0, 0), pt(4, 0), pt(4, 4), pt(0, 0)], z: 0 },
      { id: "B", loop: [pt(0, 0), pt(4, 0), pt(4, 4), pt(0, 0)], z: 10 },
      { id: "C", loop: [pt(0, 0), pt(4, 0), pt(4, 4), pt(0, 0)], z: 20 },
    ];
    const pulled = pressPullTop({ kind: "loft", sections }, 5);
    expect("primitive" in pulled && (pulled.primitive as LoftParams).sections.map((s) => s.z)).toEqual([
      0, 10, 25,
    ]);
    // Pressed below the section under it, the stack doubles back — the same
    // refusal LOFT gives at creation, from the same rule.
    expect(pressPullTop({ kind: "loft", sections }, -12)).toHaveProperty("refusal");
  });

  it("names what a sphere, a torus, a revolve and a sweep have instead of a top face", () => {
    // Decided per kind rather than defaulted. Guessing at "the nearest parameter"
    // for these would be a different command wearing this one's name.
    for (const p of [
      { kind: "sphere", radius: 5 } as SolidPrimitive,
      { kind: "torus", radius: 20, tubeRadius: 5 } as SolidPrimitive,
      { kind: "revolution", profileId: "P", section: [{ t: 0, r: 1 }] } as SolidPrimitive,
      {
        kind: "sweep",
        profileId: "P",
        pathId: "Q",
        section: [pt(0, 0)],
        path: [pt(0, 0), pt(1, 0)],
        pathClosed: false,
        aligned: true,
      } as SolidPrimitive,
    ]) {
      const res = pressPullTop(p, 3);
      expect(res, p.kind).toHaveProperty("refusal");
      expect("refusal" in res && res.refusal).toMatch(/face|press/);
    }
  });
});

describe("solidPlanBounds & entityBounds — imported mesh fallback", () => {
  it("falls back to rotated/translated mesh XY bounds when plan is empty", () => {
    const prim: SolidPrimitive = {
      kind: "imported",
      file: "test.stl",
      name: "test",
      closed: true,
      mesh: {
        verts: [0, 0, 0, 10, 0, 0, 0, 4, 2],
        tris: [0, 1, 2],
      },
      plan: [],
    };
    const b = solidPlanBounds(pt(5, -3), Math.PI / 2, prim);
    expect(b.minX).toBeCloseTo(1, 6);
    expect(b.maxX).toBeCloseTo(5, 6);
    expect(b.minY).toBeCloseTo(-3, 6);
    expect(b.maxY).toBeCloseTo(7, 6);

    const tilted = entityBounds(
      solid({ at: pt(5, -3), rotation: 0, primitive: prim, tilt: { x: 0.2, y: 0, z: 0, w: Math.sqrt(0.96) } }),
    );
    expect(
      Number.isFinite(tilted.minX) &&
        Number.isFinite(tilted.minY) &&
        Number.isFinite(tilted.maxX) &&
        Number.isFinite(tilted.maxY),
    ).toBe(true);
  });

  it("falls back to insertion point when both plan and mesh are empty", () => {
    const prim: SolidPrimitive = {
      kind: "imported",
      file: "empty.stl",
      name: "empty",
      closed: true,
      mesh: { verts: [], tris: [] },
      plan: [],
    };
    expect(entityBounds(solid({ at: pt(12, -7), primitive: prim }))).toEqual({
      minX: 12,
      minY: -7,
      maxX: 12,
      maxY: -7,
    });
    expect(
      entityBounds(
        solid({ at: pt(12, -7), primitive: prim, tilt: { x: 0.2, y: 0, z: 0, w: Math.sqrt(0.96) } }),
      ),
    ).toEqual({ minX: 12, minY: -7, maxX: 12, maxY: -7 });
  });
});
