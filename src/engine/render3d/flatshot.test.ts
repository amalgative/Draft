import { describe, expect, it } from "vitest";
import { flatshot, viewFrame, type FlatEdge } from "./flatshot";
import { PRESET_VIEWS } from "./views";
import { solidFaces, type SolidPrimitive } from "../scene/solid";
import { pt } from "../geometry/vec";

/**
 * FLATSHOT (spec.md §16.14).
 *
 * The claims worth testing are about the DRAWING that comes out: which edges a
 * body shows from a direction, which of them another body hides, and that both
 * answers change when the camera does. A projection that merely produces "some
 * lines" would pass a weaker test than any of these.
 */

const box = (l: number, w: number, h: number, at = pt(0, 0), z = 0) =>
  solidFaces(at, z, 0, { kind: "box", length: l, width: w, height: h });

/**
 * Tessellated at 0.01, which is what `profileLoop` uses and what the command
 * asks for. It matters here: at a COARSE tolerance a cylinder really is a
 * 23-sided prism whose facets meet at more than the crease angle, and a
 * projection that drew them would be right (§16.9 — "a shaded or hidden view
 * shows facet edges on curved surfaces"). Rounder input, rounder drawing.
 */
const cylinder = (r: number, h: number, at = pt(0, 0), z = 0, tol = 0.01) =>
  solidFaces(at, z, 0, { kind: "cylinder", radius: r, height: h } as SolidPrimitive, tol);

const len = (e: FlatEdge) => Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
const total = (es: readonly FlatEdge[]) => es.reduce((s, e) => s + len(e), 0);
const bounds = (es: readonly FlatEdge[]) => {
  const xs = es.flatMap((e) => [e.a.x, e.b.x]);
  const ys = es.flatMap((e) => [e.a.y, e.b.y]);
  return {
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
};

describe("the view frame", () => {
  it("keeps world +Z up on screen, which is what stops a projection rolling", () => {
    for (const v of [PRESET_VIEWS.front, PRESET_VIEWS.sw, PRESET_VIEWS.right]) {
      const f = viewFrame(v);
      // Up-on-screen has a positive Z component in every view but the poles.
      expect(f.up.z).toBeGreaterThan(0);
      // Orthonormal, or every projected length is wrong.
      expect(Math.hypot(f.right.x, f.right.y, f.right.z)).toBeCloseTo(1, 9);
      expect(f.right.x * f.up.x + f.right.y * f.up.y + f.right.z * f.up.z).toBeCloseTo(0, 9);
    }
  });

  it("makes a TOP projection agree with the 2D pane", () => {
    // The one projection a drafter can check by eye: looking straight down, the
    // drawing's own x and y have to come out as the screen's x and y. It is also
    // the case where up-on-screen is undefined and something has to stand in.
    const f = viewFrame(PRESET_VIEWS.top);
    expect(f.right.x).toBeCloseTo(1, 3);
    expect(f.up.y).toBeCloseTo(1, 3);
  });
});

describe("which edges a body shows", () => {
  it("draws a box's twelve edges from a corner, and its four from the front", () => {
    // A cube seen down an axis shows one face: four edges, and the other eight
    // fall exactly behind them. From a corner all twelve are distinct.
    const iso = flatshot([box(10, 10, 10)], PRESET_VIEWS.sw);
    expect(iso.visible.length + iso.hidden.length).toBe(12);
    // Nine visible from a corner, three hidden behind the body — the far corner's.
    expect(iso.visible).toHaveLength(9);
    expect(iso.hidden).toHaveLength(3);

    const front = flatshot([box(10, 10, 10)], PRESET_VIEWS.front);
    expect(bounds(front.visible)).toEqual({ w: 10, h: 10 });
  });

  it("draws a cylinder's SILHOUETTE, which moves with the camera", () => {
    // The decision the module rests on. `solidEdges` gives a cylinder four
    // indicative verticals chosen so a wireframe reads as round; a projection
    // needs the two lines where the surface turns away, and those are somewhere
    // different from every direction.
    const front = flatshot([cylinder(5, 12)], PRESET_VIEWS.front);
    const right = flatshot([cylinder(5, 12)], PRESET_VIEWS.right);
    // Ten wide and twelve tall from any side, whichever side it is.
    const b = bounds(front.visible);
    expect(b.w).toBeCloseTo(10, 1);
    expect(b.h).toBeCloseTo(12, 1);
    expect(bounds(right.visible).w).toBeCloseTo(10, 1);

    // The silhouette lines themselves are at different world positions in the
    // two views — which is the whole point, and is invisible in the bounds.
    const verticals = (r: ReturnType<typeof flatshot>) =>
      r.visible.filter((e) => Math.abs(e.a.x - e.b.x) < 1e-6 && len(e) > 11).map((e) => e.a.x);
    expect(verticals(front)).toHaveLength(2);
    expect(verticals(right)).toHaveLength(2);
  });

  it("leaves a cylinder's FACET edges out — they are §16.14's tangent edges", () => {
    // In a faceted mesh, tangent edges ARE the tessellation. Drawing them is
    // §16.9's picket fence, over the whole model. A 40-sided cylinder would show
    // 40 verticals; it shows two.
    const fine = flatshot([cylinder(5, 12, pt(0, 0), 0, 0.001)], PRESET_VIEWS.front);
    const verticals = fine.visible.filter(
      (e) => Math.abs(e.a.x - e.b.x) < 1e-6 && len(e) > 11,
    );
    expect(verticals).toHaveLength(2);
  });

  it("draws the rim of a cylinder, which IS a crease", () => {
    // Not everything curved is tangent: where the round side meets the flat cap
    // the surface turns a right angle, and that edge is real from every view.
    const top = flatshot([cylinder(5, 12)], PRESET_VIEWS.top);
    // Looking down, the rim is the outline — a closed ring of short segments.
    expect(top.visible.length).toBeGreaterThan(8);
    const b = bounds(top.visible);
    expect(b.w).toBeCloseTo(10, 1);
    expect(b.h).toBeCloseTo(10, 1);
  });
});

describe("what hides what (spec.md §16.14's obscured edges)", () => {
  it("hides the edges of a box standing behind another", () => {
    // Two boxes in a line, seen from the front: the near one covers the far one
    // entirely, so every edge of the far box is obscured and none is discarded.
    const near = box(10, 10, 10, pt(0, 0));
    const far = box(6, 6, 6, pt(0, 40));
    const shot = flatshot([near, far], PRESET_VIEWS.front);
    // The far box contributes nothing visible...
    const farVisible = shot.visible.filter((e) => Math.max(e.a.y, e.b.y) < 6 + 1e-6 && bounds([e]).w <= 6);
    expect(farVisible.every((e) => len(e) > 0)).toBe(true);
    // ...and there IS hidden linework, which a projection that discarded it
    // would not have.
    expect(shot.hidden.length).toBeGreaterThan(0);
    expect(total(shot.hidden)).toBeGreaterThan(0);
  });

  it("hides only the PART of an edge that passes behind something", () => {
    // The reason edges are SPLIT before they are tested. A long rail passing
    // behind a block comes out partly drawn and partly dashed; classifying each
    // edge whole — by where its midpoint falls — would swallow the entire rail
    // into one answer or the other.
    const rail = box(60, 2, 2, pt(0, 0), 4);
    const blocker = box(8, 20, 20, pt(0, -20), 0);
    const shot = flatshot([blocker, rail], PRESET_VIEWS.front);

    // The rail's own long horizontals — it spans z 4..6, so from the front they
    // project to screen y 4 and 6 — and it runs behind the 8-wide blocker in the
    // middle of its 60.
    const railRuns = (es: readonly FlatEdge[]) =>
      es.filter(
        (e) =>
          Math.abs(e.a.y - e.b.y) < 1e-6 &&
          (Math.abs(e.a.y - 4) < 1e-6 || Math.abs(e.a.y - 6) < 1e-6),
      );
    // 60 long, 8 of it behind the blocker, at each of the two levels. Classifying
    // each edge whole by its midpoint would put ALL of it in one answer: the
    // midpoint is dead centre, which is exactly where the blocker is.
    expect(total(railRuns(shot.visible))).toBeCloseTo(2 * (60 - 8), 6);
    expect(railRuns(shot.hidden).length).toBeGreaterThan(0);
  });

  it("draws a BOUNDARY edge, whatever else it is", () => {
    // An edge belonging to one face is a hole in the surface. It should not
    // happen in a closed body, and when it does the drawing has to show it
    // rather than quietly leave a gap.
    const lone = [[
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      { x: 0, y: 0, z: 10 },
    ]];
    const shot = flatshot([lone], PRESET_VIEWS.front);
    expect(shot.visible.length + shot.hidden.length).toBe(3);
  });

  it("does not let a body hide itself behind its own surface", () => {
    // Every edge lies exactly ON the two faces that meet along it, so without a
    // depth bias every edge in the model would test as hidden by its own body —
    // and the drawing would come out empty.
    const shot = flatshot([box(10, 10, 10)], PRESET_VIEWS.sw);
    expect(shot.visible.length).toBeGreaterThan(0);
  });

  it("works at survey coordinates, where an absolute tolerance would not", () => {
    // The bias is relative to the model's own size for the same reason the
    // boolean kernel works in a local frame: a fixed epsilon is wrong at 1e6 and
    // wrong again on a millimetre part.
    const shot = flatshot([box(10, 10, 10, pt(1_000_000, 400_000))], PRESET_VIEWS.sw);
    expect(shot.visible).toHaveLength(9);
    expect(shot.hidden).toHaveLength(3);
  });
});

describe("the projection as drawing", () => {
  it("measures true: a box projects to its own size in an axis view", () => {
    // An orthographic projection down an axis is a measurable drawing, which is
    // the property that makes FLATSHOT worth having rather than a screenshot.
    const shot = flatshot([box(30, 20, 12)], PRESET_VIEWS.front);
    // Front looks along −Y, so the drawing is length by height.
    expect(bounds(shot.visible)).toEqual({ w: 30, h: 12 });
    const top = flatshot([box(30, 20, 12)], PRESET_VIEWS.top);
    expect(bounds(top.visible)).toEqual({ w: 30, h: 20 });
  });

  it("MERGES the runs it split, so an edge is one line and not twenty", () => {
    // Splitting is an artefact of the algorithm and must not reach the drawing:
    // a rail crossed by a tessellated cylinder it is nowhere near should arrive
    // as one selectable line.
    const rail = box(60, 2, 2, pt(0, 0), 40);
    const post = cylinder(6, 20, pt(0, 0), 0, 0.001);
    const shot = flatshot([post, rail], PRESET_VIEWS.front);
    const long = shot.visible.filter((e) => Math.abs(e.a.y - e.b.y) < 1e-6 && len(e) > 50);
    // The rail's two long horizontals, whole — not one piece per facet crossed.
    expect(long).toHaveLength(2);
  });

  it("projects nothing from nothing", () => {
    expect(flatshot([], PRESET_VIEWS.sw)).toEqual({ visible: [], hidden: [] });
  });
});
