import { describe, expect, it } from "vitest";
import {
  compareSubobjectHits,
  cycleSubobject,
  pickSubobjects,
  refindSubobject,
  solidTopology,
  subobjectAnchor,
  subobjectHighlight,
  subobjectPoints,
} from "./subobject";
import { meshEdit } from "../scene/meshEdit";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import type { BoxParams, CylinderParams, Point3 } from "../scene/solid";
import { tiltAbout } from "../scene/solid";
import { pt } from "../geometry/vec";
import type { Projector } from "./pick3d";

/**
 * Subobject selection (spec.md §16.13), tested against a projector written by
 * hand — the same seam `pick3d` and `gizmo` are tested through, so none of this
 * needs a WebGL context.
 */

const box: BoxParams = { kind: "box", length: 10, width: 6, height: 4 };

const solid = (over: Partial<SolidEntity> = {}): SolidEntity => ({
  id: "s1",
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: box,
  ...over,
});

/**
 * Straight down: x right, y down the screen, depth is minus Z so a HIGHER point
 * is nearer the camera. A top view, which is the one where a box's top face and
 * its bottom face are both under the cursor — the whole reason a cycle is in
 * depth order.
 */
const topDown: Projector = (p) => ({ x: p.x, y: -p.y, depth: -p.z });

describe("solidTopology", () => {
  it("gives a box its six faces, twelve edges and eight vertices", () => {
    const t = solidTopology(solid(), 0.1);
    expect(t.faces).toHaveLength(6);
    expect(t.edges).toHaveLength(12);
    expect(t.vertices).toHaveLength(8);
    expect(t.points).toHaveLength(8);
  });

  it("MERGES the coplanar triangles of a mesh back into six faces", () => {
    // The case the grouping exists for. A severed box is twelve triangles, and
    // a drafter who pushes the top of it must not get half the top.
    const meshed = meshEdit(solid(), solidTopology(solid(), 0.1), new Set(), (p) => p);
    const t = solidTopology(meshed, 0.1);
    expect(t.faces).toHaveLength(6);
    expect(t.faces.every((f) => f.polys.length === 2)).toBe(true);
    expect(t.edges).toHaveLength(12);
  });

  it("does not merge across an edge the wireframe DRAWS", () => {
    // The invariant that keeps the outline and the faces one rule: every face
    // boundary is a drawn edge, and every drawn edge separates two faces.
    const t = solidTopology(solid(), 0.1);
    const drawn = new Set(t.edges.map((e) => key(e.a, e.b)));
    for (const f of t.faces) {
      for (const [a, b] of f.boundary) expect(drawn.has(key(a, b))).toBe(true);
    }
  });

  it("winds every face's normal OUTWARD", () => {
    // `solidFaces` guarantees it, and the push direction depends on it: a face
    // whose normal pointed inward would grow the body when told to shrink it.
    const t = solidTopology(solid(), 0.1);
    const centre: Point3 = { x: 0, y: 0, z: 2 };
    for (const f of t.faces) {
      const out = {
        x: f.centroid.x - centre.x,
        y: f.centroid.y - centre.y,
        z: f.centroid.z - centre.z,
      };
      expect(f.normal.x * out.x + f.normal.y * out.y + f.normal.z * out.z).toBeGreaterThan(0);
    }
  });

  it("counts a cylinder's caps as ONE face each and its facets separately", () => {
    // FINELY tessellated on purpose: at 0.001 the facets are a fraction of a
    // degree apart, which is exactly the case a merge rule that chained through
    // neighbours got wrong — it swallowed the whole curved side into one face,
    // and pushing that would have translated a tube off its own caps. A coarse
    // fixture cannot see it, because coarse facets are far enough apart to be
    // refused by any rule.
    const cyl: CylinderParams = { kind: "cylinder", radius: 5, height: 3 };
    const t = solidTopology(solid({ primitive: cyl }), 0.001);
    const caps = t.faces.filter((f) => Math.abs(Math.abs(f.normal.z) - 1) < 1e-9);
    expect(caps).toHaveLength(2);
    // One face per facet of the side, and each pickable on its own — §16.9's
    // faceting, visible rather than hidden.
    const sides = t.faces.filter((f) => Math.abs(f.normal.z) < 1e-9);
    expect(sides.length).toBeGreaterThan(50);
    // Each side facet is its own face — one quad, four corners.
    expect(sides.every((f) => f.polys.length === 1 && f.points.length === 4)).toBe(true);
    // The CAPS are the other half of the same rule: a ring is ear-clipped into
    // many triangles that ARE coplanar, and they merge back into one face.
    expect(caps.every((f) => f.polys.length > 50)).toBe(true);
  });

  it("follows a TILT, because the topology is world space", () => {
    // Tipped 45° about X rather than 90°, which is the fixture that can tell
    // right from wrong: a quarter turn maps the +Y face onto +Z, so a box tipped
    // that far still has a face pointing straight up and every "is anything
    // level" assertion passes whether the tilt was applied or not.
    const tilted = solid({ tilt: tiltAbout({ x: 1, y: 0, z: 0 }, Math.PI / 4) });
    const t = solidTopology(tilted, 0.1);
    expect(t.faces).toHaveLength(6);
    expect(t.faces.some((f) => f.normal.z > 0.99)).toBe(false);
    // FOUR faces now lean at 45° — the old top and bottom and the old two sides
    // — and the one that was the TOP is the one leaning back over −Y.
    expect(t.faces.filter((f) => Math.abs(f.normal.z) > 0.7)).toHaveLength(4);
    const wasTop = t.faces.find((f) => f.normal.z > 0.7 && f.normal.y < 0)!;
    expect(wasTop.normal.z).toBeCloseTo(Math.SQRT1_2, 9);
    expect(wasTop.normal.y).toBeCloseTo(-Math.SQRT1_2, 9);
  });
});

const key = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

describe("picking", () => {
  it("offers the VERTEX before the edge and the edge before the face", () => {
    // All three are at the same depth under a corner, so depth cannot decide
    // between them. The smallest wins, which is what every modeller does.
    const t = solidTopology(solid(), 0.1);
    // The corner at local (−5, −3), top ring: world (−5, −3, 4).
    const hits = pickSubobjects(t, topDown, { x: -5, y: 3 }, 2);
    expect(hits[0].kind).toBe("vertex");
    expect(hits.map((h) => h.kind)).toContain("edge");
    expect(hits.map((h) => h.kind)).toContain("face");
  });

  it("picks a face by its INTERIOR, where no edge is within the pickbox", () => {
    const t = solidTopology(solid(), 0.1);
    const hits = pickSubobjects(t, topDown, { x: 0, y: 0 }, 2);
    expect(hits.every((h) => h.kind === "face")).toBe(true);
    // The TOP and the BOTTOM, both under a top-down cursor.
    expect(hits).toHaveLength(2);
  });

  it("orders two overlapping faces NEAR to far", () => {
    const t = solidTopology(solid(), 0.1);
    const [near, far] = pickSubobjects(t, topDown, { x: 0, y: 0 }, 2);
    expect(t.faces[near.index].normal.z).toBe(1);
    expect(t.faces[far.index].normal.z).toBe(-1);
    expect(near.depth).toBeLessThan(far.depth);
  });

  it("measures a face's depth WHERE THE CURSOR IS, not at its centroid", () => {
    // A face seen at an angle is nearer at one end than the other, and taking
    // the centroid's depth would put a large sloping face in front of a small
    // one it is behind. This projector slants the view so that depth VARIES
    // across the top face — the centroid's depth is 0 and the answer is not.
    const t = solidTopology(solid(), 0.1);
    const top = t.faces.findIndex((f) => f.normal.z > 0.99);
    const project: Projector = (p) => ({ x: p.x, y: -(p.y + p.z), depth: p.y });
    // Screen (0, −6) is world y = 2 on the top face, where the depth is 2.
    const hit = pickSubobjects(t, project, { x: 0, y: -6 }, 1).find(
      (h) => h.kind === "face" && h.index === top,
    );
    expect(hit).toBeDefined();
    expect(hit!.depth).toBeCloseTo(2, 9);
  });

  it("finds nothing where the body is not", () => {
    const t = solidTopology(solid(), 0.1);
    expect(pickSubobjects(t, topDown, { x: 100, y: 100 }, 2)).toEqual([]);
  });

  it("refuses a face JUST outside its own outline", () => {
    // Two units past the x = 5 edge with a one-pixel pickbox: no edge is within
    // reach and no face contains it. A hundred units away cannot test this —
    // a barycentric test that had been relaxed to three times the triangle
    // would still answer "outside" there, and does not here.
    const t = solidTopology(solid(), 0.1);
    expect(pickSubobjects(t, topDown, { x: 7, y: 0 }, 1)).toEqual([]);
    // And one unit INSIDE it still picks, so the fixture is not merely far away.
    // A half-pixel box, because at a whole one the x = 5 edge is exactly within
    // reach and the answer would be four things rather than two faces.
    expect(pickSubobjects(t, topDown, { x: 4, y: 0 }, 0.5)).toHaveLength(2);
  });

  it("uses ONE comparator for the merged stack and for a single body", () => {
    const a = { kind: "face" as const, depth: 1 };
    const b = { kind: "edge" as const, depth: 9 };
    expect(compareSubobjectHits(a, b)).toBeGreaterThan(0);
    expect(
      compareSubobjectHits({ kind: "face", depth: 1 }, { kind: "face", depth: 2 }),
    ).toBeLessThan(0);
  });
});

describe("cycling", () => {
  const hits = [
    { kind: "vertex" as const, index: 0, depth: 0 },
    { kind: "edge" as const, index: 3, depth: 0 },
    { kind: "face" as const, index: 1, depth: 0 },
  ];

  it("walks the stack and then starts over", () => {
    let seen = new Set<string>();
    const walked: string[] = [];
    for (let i = 0; i < 4; i++) {
      const next = cycleSubobject(hits, seen)!;
      walked.push(next.kind);
      seen = new Set([...seen, `${next.kind}:${next.index}`]);
    }
    // The fourth click returns to the top rather than selecting nothing.
    expect(walked).toEqual(["vertex", "edge", "face", "vertex"]);
  });

  it("takes a key function, so two bodies' first faces are two entries", () => {
    const merged = [
      { kind: "face" as const, index: 0, depth: 1, entity: "a" },
      { kind: "face" as const, index: 0, depth: 2, entity: "b" },
    ];
    const k = (h: (typeof merged)[number]) => `${h.entity}/${h.kind}:${h.index}`;
    const first = cycleSubobject(merged, new Set(), k)!;
    expect(first.entity).toBe("a");
    expect(cycleSubobject(merged, new Set([k(first)]), k)!.entity).toBe("b");
  });

  it("selects nothing when there is nothing", () => {
    expect(cycleSubobject([], new Set())).toBeNull();
  });
});

describe("the gizmo anchor", () => {
  it("puts a FACE's frame third axis on its normal, at its centroid", () => {
    const t = solidTopology(solid(), 0.1);
    const top = t.faces.findIndex((f) => f.normal.z > 0.99);
    const a = subobjectAnchor(t, "face", top)!;
    expect(a.origin).toEqual({ x: 0, y: 0, z: 4 });
    expect(a.frame[2].z).toBeCloseTo(1, 9);
    // Right-handed and orthonormal, or a rotate drag turns the wrong way.
    expect(dot(a.frame[0], a.frame[1])).toBeCloseTo(0, 9);
    expect(cross(a.frame[0], a.frame[1]).z).toBeCloseTo(1, 9);
  });

  it("puts an EDGE's frame FIRST axis along the edge, at its midpoint", () => {
    const t = solidTopology(solid(), 0.1);
    const i = t.edges.findIndex((e) => {
      const a = t.points[e.a];
      const b = t.points[e.b];
      return Math.abs(a.z - b.z) > 1e-9;
    });
    const a = subobjectAnchor(t, "edge", i)!;
    expect(Math.abs(a.frame[0].z)).toBeCloseTo(1, 9);
    expect(a.origin.z).toBeCloseTo(2, 9);
  });

  it("leaves a VERTEX in world axes, because a point has no direction", () => {
    const t = solidTopology(solid(), 0.1);
    const a = subobjectAnchor(t, "vertex", 0)!;
    expect(a.frame[0]).toEqual({ x: 1, y: 0, z: 0 });
    expect(a.frame[2]).toEqual({ x: 0, y: 0, z: 1 });
    expect(a.origin).toEqual(t.points[t.vertices[0]]);
  });

  it("returns null for an index the body does not have", () => {
    const t = solidTopology(solid(), 0.1);
    expect(subobjectAnchor(t, "face", 99)).toBeNull();
    expect(subobjectPoints(t, "edge", 99)).toBeNull();
  });
});

describe("the highlight", () => {
  it("draws a merged face's OUTLINE and not its internal seams", () => {
    const meshed = meshEdit(solid(), solidTopology(solid(), 0.1), new Set(), (p) => p);
    const t = solidTopology(meshed, 0.1);
    const top = t.faces.findIndex((f) => f.normal.z > 0.99);
    // Two triangles make a quad: four boundary edges, not five.
    expect(subobjectHighlight(t, "face", top).segments).toHaveLength(4);
  });

  it("marks a vertex as a point and draws no line for it", () => {
    const t = solidTopology(solid(), 0.1);
    const h = subobjectHighlight(t, "vertex", 0);
    expect(h.segments).toEqual([]);
    expect(h.points).toHaveLength(1);
  });
});

describe("refindSubobject", () => {
  it("finds the same face by its moved points after an edit", () => {
    const t = solidTopology(solid(), 0.1);
    const top = t.faces.findIndex((f) => f.normal.z > 0.99);
    const move = (p: Point3) => ({ ...p, z: p.z + 3 });
    const after = meshEdit(solid(), t, new Set(t.faces[top].points), move);
    const t2 = solidTopology(after, 0.1);
    const found = refindSubobject(t2, "face", t.faces[top].points.map((i) => move(t.points[i])));
    expect(found).not.toBeNull();
    expect(t2.faces[found!].centroid.z).toBeCloseTo(7, 9);
  });

  it("reports GONE when the points do not describe a face any more", () => {
    const t = solidTopology(solid(), 0.1);
    expect(refindSubobject(t, "face", [{ x: 99, y: 99, z: 99 }])).toBeNull();
  });
});

const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Point3, b: Point3): Point3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
