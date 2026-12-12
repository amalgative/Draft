import { describe, expect, it } from "vitest";
import { cycle3d, pick3d, pickWindow3d, type Projector } from "./pick3d";
import { worldPathsOf } from "./wireframe";
import { DEFAULT_APPEARANCE, makeCircle, makeLine, makeText, type Entity } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * Picking in the 3D pane (spec.md §16.6).
 *
 * The projector is written BY HAND here, which is the point of the split: the
 * camera lives in the pane and what crosses into the engine is one function from
 * a world point to a screen point and a depth. "Does this click take the near
 * box or the far one" is then a question with an answer and no WebGL context.
 *
 * **The projector below is a FRONT view**: the camera looks along +Y, so screen
 * x is world x, screen y is world −z (pixels run down), and depth is world y.
 * Deliberately not a top view — a top view cannot tell a depth-ordered answer
 * from one that ignored depth, because everything flat is at the same distance.
 */
const front: Projector = (p) => ({ x: p.x, y: -p.z, depth: p.y });

const L = "0";
const TOL = 0.01;

/** A box centred on the origin: x -5..5, y -4..4, z 0..6. */
const solidBox = (): Entity => ({
  id: "b",
  type: "solid",
  layerId: L,
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: { kind: "box", length: 10, width: 8, height: 6 },
});

/** A vertical wall panel: a line with a thickness, so it has real extent in z. */
const wall = (id: string, y: number, x0 = 0, x1 = 10): Entity => ({
  ...makeLine(id, pt(x0, y), pt(x1, y), L),
  thickness: 6,
});

describe("a click resolves to the entity NEAREST the camera", () => {
  it("takes the near wall when two are behind each other", () => {
    // Both project to exactly the same pixels; only depth can separate them.
    const near = wall("near", 2);
    const far = wall("far", 40);
    const hits = pick3d([far, near], front, pt(5, -3), 4, TOL);
    expect(hits.map((h) => h.entity.id)).toEqual(["near", "far"]);
  });

  it("reports the depth of the point CLICKED, not of either end", () => {
    // A line running diagonally away from the camera is nearer at one end than
    // the other, and the part being pointed at is the part that decides what is
    // in front. Diagonal on purpose: a line running STRAIGHT away projects to a
    // single pixel, where every point on it is the closest one and the right
    // answer cannot be told from the wrong one.
    const away: Entity = makeLine("away", pt(0, 0), pt(40, 100), L);
    expect(pick3d([away], front, pt(4, 0), 1, TOL)[0].depth).toBeCloseTo(10, 6);
    expect(pick3d([away], front, pt(36, 0), 1, TOL)[0].depth).toBeCloseTo(90, 6);
  });

  it("reports the NEAREST of several hits on one entity", () => {
    // A box's silhouette puts a near edge and a far one at the same pixel. The
    // entity is as near as its nearest part, or a body would sort behind one it
    // is standing in front of.
    const box = solidBox();
    // Its left silhouette: the vertical edges at x = -5, at y = -4 and y = +4.
    expect(pick3d([box], front, pt(-5, -3), 1, TOL)[0].depth).toBeCloseTo(-4, 6);
  });

  it("misses what the pickbox does not reach, and catches what it does", () => {
    const w = wall("w", 0);
    expect(pick3d([w], front, pt(5, 40), 4, TOL)).toHaveLength(0);
    expect(pick3d([w], front, pt(5, -3), 4, TOL)).toHaveLength(1);
  });

  it("measures the pickbox in SCREEN units, identically at any depth", () => {
    // §16.6: "the pickbox stays a screen-space box, which in 3D means picking
    // accuracy degrades with distance exactly as the projection does". Under
    // this orthographic projector two identical walls 900 apart in depth
    // project alike, so the same box must catch and miss them in the same
    // places — a world-space radius would not.
    const near = wall("near", 1);
    const far = wall("far", 900);
    for (const e of [near, far]) {
      // On its base edge: caught however small the box.
      expect(pick3d([e], front, pt(5, 0), 0.5, TOL)).toHaveLength(1);
      // Three above that edge: caught by a box that reaches and missed by one
      // that does not — the SAME two answers at both depths, which is the claim.
      expect(pick3d([e], front, pt(5, -3), 4, TOL)).toHaveLength(1);
      expect(pick3d([e], front, pt(5, -3), 2, TOL)).toHaveLength(0);
    }
  });

  it("picks a SOLID by its edges, which are genuinely three-dimensional", () => {
    // Not by a plan footprint: from the front, a box's footprint is a line and
    // most of the body would be unclickable.
    const box = solidBox();
    // The top edge of the box, six units up.
    expect(pick3d([box], front, pt(0, -6), 4, TOL)).toHaveLength(1);
    // Well clear of it.
    expect(pick3d([box], front, pt(0, -60), 4, TOL)).toHaveLength(0);
  });

  it("picks a thickened entity by its EDGES, not across its face", () => {
    // The pane draws §16.8's surface as a wireframe, so its middle is empty —
    // and picking follows what is DRAWN. It is also what the 2D pane does: a
    // stroked path picks, an interior does not. Keeping it style-INDEPENDENT
    // matters more than matching a shaded view: the same click has to mean the
    // same thing in every visual style, and picking a FACE is §16.6's subobject
    // selection, which is a different operation and is not built.
    const w = wall("w", 0);
    // Dead centre of the panel, well inside its outline: nothing there.
    expect(pick3d([w], front, pt(5, -3), 2, TOL)).toHaveLength(0);
    // Every one of its four edges, though.
    for (const at of [pt(5, 0), pt(5, -6), pt(0, -3), pt(10, -3)]) {
      expect(pick3d([w], front, at, 0.5, TOL)).toHaveLength(1);
    }
  });

  it("cannot pick what the pane cannot draw, and that is ONE gap not two", () => {
    // Text, dimensions, hatches and block references produce no path here, so
    // they are neither drawn nor pickable in the 3D pane. Inventing a pick for
    // something invisible would be worse than the absence.
    const t = makeText("t", pt(0, 0), "hello", 2.5, L);
    expect(worldPathsOf(t, TOL)).toHaveLength(0);
    expect(pick3d([t], front, pt(0, 0), 20, TOL)).toHaveLength(0);
  });
});

describe("cycling walks the stack in DEPTH order", () => {
  const stack = [wall("a", 1), wall("b", 5), wall("c", 9)];
  const at = pt(5, -3);

  it("offers each in turn and then starts over", () => {
    const hits = pick3d(stack, front, at, 4, TOL);
    const seen = new Set<string>();
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      const next = cycle3d(hits, seen)!;
      order.push(next.id);
      seen.add(next.id);
    }
    // Near to far, then round again — draw order never comes into it.
    expect(order).toEqual(["a", "b", "c", "a"]);
  });

  it("is near-to-far whatever order the entities arrive in", () => {
    const hits = pick3d([...stack].reverse(), front, at, 4, TOL);
    expect(hits.map((h) => h.entity.id)).toEqual(["a", "b", "c"]);
  });

  it("answers nothing when nothing is under the cursor", () => {
    expect(cycle3d([], new Set())).toBeNull();
  });
});

describe("Window and Crossing keep §3.1's grammar", () => {
  // The wall spans x 0..10 and z 0..6, so on screen it is x 0..10, y −6..0.
  const w = wall("w", 3);
  const whole = { minX: -1, minY: -7, maxX: 11, maxY: 1 };
  const partial = { minX: 4, minY: -7, maxX: 6, maxY: 1 };
  const elsewhere = { minX: 50, minY: 50, maxX: 60, maxY: 60 };

  it("Window takes what is ENTIRELY inside", () => {
    expect(pickWindow3d([w], front, whole, false, TOL).map((e) => e.id)).toEqual(["w"]);
    expect(pickWindow3d([w], front, partial, false, TOL)).toHaveLength(0);
  });

  it("Crossing takes what it TOUCHES", () => {
    expect(pickWindow3d([w], front, partial, true, TOL).map((e) => e.id)).toEqual(["w"]);
    expect(pickWindow3d([w], front, whole, true, TOL).map((e) => e.id)).toEqual(["w"]);
    expect(pickWindow3d([w], front, elsewhere, true, TOL)).toHaveLength(0);
  });

  it("Crossing catches a segment that spans the box with NEITHER end inside", () => {
    // Most of what Crossing is for: a marquee dropped across the middle of a
    // long wall, touching no vertex at all.
    const long = makeLine("long", pt(-100, 3), pt(100, 3), L);
    const middle = { minX: -2, minY: -1, maxX: 2, maxY: 1 };
    expect(pickWindow3d([long], front, middle, true, TOL).map((e) => e.id)).toEqual(["long"]);
    expect(pickWindow3d([long], front, middle, false, TOL)).toHaveLength(0);
  });

  it("selects on the PROJECTION, so depth does not exempt anything", () => {
    // A frustum sweeps the whole scene: a rectangle catches what is behind
    // what it catches, which is the behaviour a drafter expects from a marquee
    // and the reason this is a screen-space test.
    const near = wall("near", 1);
    const far = wall("far", 900);
    expect(pickWindow3d([near, far], front, whole, false, TOL).map((e) => e.id)).toEqual([
      "near",
      "far",
    ]);
  });

  it("encloses geometry the rectangle lands exactly ON", () => {
    // The wall projects to x 0..10, y -6..0. A marquee dropped precisely on its
    // outline must enclose it: a drafter snapping a window to what they can see
    // is the case an exclusive boundary test silently selects nothing in.
    expect(pickWindow3d([w], front, { minX: 0, minY: -6, maxX: 10, maxY: 0 }, false, TOL))
      .toHaveLength(1);
  });

  it("ignores entities with no geometry rather than counting them as enclosed", () => {
    // An entity with no points is vacuously "entirely inside" any rectangle,
    // which would make a Window over empty space select every label.
    const t = makeText("t", pt(0, 0), "hello", 2.5, L);
    expect(pickWindow3d([t], front, whole, false, TOL)).toHaveLength(0);
  });

  it("takes a CIRCLE's whole curve into account, not its bounding box", () => {
    // A rectangle inside a circle's box but outside the curve encloses nothing.
    const c = makeCircle("c", pt(0, 3), 10, L);
    // The circle lies flat, so from the front it projects to the line z = 0.
    expect(pickWindow3d([c], front, { minX: -11, minY: -1, maxX: 11, maxY: 1 }, false, TOL))
      .toHaveLength(1);
    expect(pickWindow3d([c], front, { minX: -1, minY: -1, maxX: 1, maxY: 1 }, false, TOL))
      .toHaveLength(0);
  });
});

describe("the world geometry picking is written against", () => {
  it("is the same accessor the wireframe draws from", () => {
    // The seam §16.1's entity plane will move through (plan.md 4.10): what is
    // drawn and what is picked cannot disagree about where an entity is.
    const e: Entity = { ...makeLine("l", pt(0, 0), pt(10, 0), L), elevation: 12.5 };
    const paths = worldPathsOf(e, TOL);
    expect(paths).toHaveLength(1);
    expect(paths[0].every((p) => p.z === 12.5)).toBe(true);
  });

  it("includes the thickness sweep, so a wall is pickable on its FACE", () => {
    const w = wall("w", 0);
    const paths = worldPathsOf(w, TOL);
    // Base, top, and one vertical per vertex.
    expect(paths).toHaveLength(4);
    expect(Math.max(...paths.flat().map((p) => p.z))).toBe(6);
  });
});
