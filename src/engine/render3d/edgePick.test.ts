import { describe, expect, it } from "vitest";
import { pickSolidEdge, type SolidEdgeHit } from "./edgePick";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import { circleSegments, type BoxParams, type Point3 } from "../scene/solid";
import { pt } from "../geometry/vec";
import type { Projector } from "./pick3d";
import { solidTopology } from "./subobject";

/**
 * Picking a solid's edge ANYWHERE along it (decided 2026-10-03), against
 * projectors written by hand — no camera, no pane. The mounted pane is tested in
 * `ui/chamferOutline3d.test.tsx`; this pins the rules one at a time, at their
 * boundaries.
 */

const BOX: BoxParams = { kind: "box", length: 10, width: 6, height: 4 };

/** A 10 × 6 × 4 box with its base centred on `(cx, cy)`: x ±5, y ±3, z 0..4 about it. */
const box = (id: string, cx = 0, cy = 0, p: BoxParams = BOX): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(cx, cy),
  rotation: 0,
  primitive: p,
});

/**
 * An orthographic camera looking at the origin from (azimuth, elevation), world
 * +Z up, `scale` px per unit, the origin at (400, 300). Depth is distance along
 * the view direction — smaller is nearer.
 */
function orbitView(azimuthDeg: number, elevationDeg: number, scale = 10, cx = 0, cy = 0): Projector {
  const d = viewDir(azimuthDeg, elevationDeg);
  const rl = Math.hypot(d.y, -d.x);
  const right = { x: d.y / rl, y: -d.x / rl, z: 0 };
  const up = {
    x: right.y * d.z - right.z * d.y,
    y: right.z * d.x - right.x * d.z,
    z: right.x * d.y - right.y * d.x,
  };
  const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
  // Looking at (cx, cy, 0), as the pane's camera looks at its target: a view of
  // a body at 1e9 is centred there, not at the origin a billion units away.
  return (q) => {
    const p = { x: q.x - cx, y: q.y - cy, z: q.z };
    return { x: 400 + dot(p, right) * scale, y: 300 - dot(p, up) * scale, depth: dot(p, d) };
  };
}

/** The direction that camera looks in — from the camera toward its target. */
function viewDir(azimuthDeg: number, elevationDeg: number): Point3 {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  const ce = Math.cos(el);
  return { x: -ce * Math.cos(az), y: -ce * Math.sin(az), z: -Math.sin(el) };
}

const lerp = (a: Point3, b: Point3, t: number): Point3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

const P = (x: number, y: number, z: number): Point3 => ({ x, y, z });

/** The screen point `px` pixels off the projected edge a–b, perpendicular to it, at parameter t. */
function offEdge(project: Projector, a: Point3, b: Point3, t: number, px: number): { x: number; y: number } {
  const sa = project(a);
  const sb = project(b);
  const dx = sb.x - sa.x;
  const dy = sb.y - sa.y;
  const len = Math.hypot(dx, dy);
  return { x: sa.x + dx * t + (-dy / len) * px, y: sa.y + dy * t + (dx / len) * px };
}

/** Whether a hit is the edge a–b, in either direction. */
const isEdge = (h: SolidEdgeHit | null, a: Point3, b: Point3): boolean => {
  if (!h) return false;
  const same = (p: Point3, q: Point3) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-9;
  return (same(h.a, a) && same(h.b, b)) || (same(h.a, b) && same(h.b, a));
};

const PICKBOX = 6;
const TOL = 0.01;
const WIRE = { occlude: false } as const;
const HIDDEN = { occlude: true } as const;

describe("pickSolidEdge — anywhere along an edge", () => {
  const sw = orbitView(225, 35.264);

  it("takes an edge a quarter of the way along, and answers the point ON it under the cursor", () => {
    // The top edge of the -y face, which an SW view sees.
    const a = P(-5, -3, 4);
    const b = P(5, -3, 4);
    const hit = pickSolidEdge([box("s")], sw, offEdge(sw, a, b, 0.25, 3), PICKBOX, TOL, WIRE);
    expect(isEdge(hit, a, b)).toBe(true);
    // The FOOT of the perpendicular, which is the quarter point.
    expect(hit!.point.x).toBeCloseTo(-2.5, 9);
    expect(hit!.point.y).toBeCloseTo(-3, 9);
    expect(hit!.point.z).toBeCloseTo(4, 9);
    expect(hit!.distancePx).toBeCloseTo(3, 9);
    expect(hit!.entity.id).toBe("s");
  });

  it("the PICKBOX is the boundary: just inside takes the edge, just outside takes nothing", () => {
    const a = P(-5, -3, 4);
    const b = P(5, -3, 4);
    // Outward from the box (away from every other edge), so the only edge that
    // can answer is this one.
    const outward = (px: number) => {
      const o = offEdge(sw, a, b, 0.25, px);
      const centre = sw(P(0, 0, 2));
      // Flip to the side away from the box's centre.
      const toCentre = (o.x - centre.x) ** 2 + (o.y - centre.y) ** 2;
      const o2 = offEdge(sw, a, b, 0.25, -px);
      return toCentre > (o2.x - centre.x) ** 2 + (o2.y - centre.y) ** 2 ? o : o2;
    };
    expect(isEdge(pickSolidEdge([box("s")], sw, outward(PICKBOX - 0.25), PICKBOX, TOL, WIRE), a, b)).toBe(true);
    expect(pickSolidEdge([box("s")], sw, outward(PICKBOX + 0.25), PICKBOX, TOL, WIRE)).toBeNull();
  });

  it("empty space far from every edge takes nothing", () => {
    expect(pickSolidEdge([box("s")], sw, { x: 20, y: 20 }, PICKBOX, TOL, WIRE)).toBeNull();
  });

  it("only the solids it is given", () => {
    const a = P(-5, -3, 4);
    const b = P(5, -3, 4);
    expect(pickSolidEdge([], sw, offEdge(sw, a, b, 0.25, 1), PICKBOX, TOL, WIRE)).toBeNull();
  });
});

describe("pickSolidEdge — of two edges near each other, the NEARER wins", () => {
  /**
   * Two boxes side by side with a one-unit gap: A's +x face at x = 5, B's -x
   * face at x = 6. Seen from straight above at 10 px per unit, A's right edges
   * and B's left edges are parallel lines 10 px apart.
   */
  const top: Projector = (p) => ({ x: 400 + p.x * 10, y: 300 - p.y * 10, depth: -p.z });
  const A = box("A", 0, 0);
  const B = box("B", 11, 0);
  // Seen from straight above, A's x = 5 top edge and B's x = 6 top edge.
  const aTop = [P(5, -3, 4), P(5, 3, 4)] as const;
  const bTop = [P(6, -3, 4), P(6, 3, 4)] as const;

  it("rig: both edges are inside the pickbox from the points tested", () => {
    // 10 px apart, so a cursor 4.5 px from one is 5.5 px from the other.
    const sa = top(aTop[0]);
    const sb = top(bTop[0]);
    expect(Math.abs(sb.x - sa.x)).toBeCloseTo(10, 9);
  });

  it("nearer A takes A; nearer B takes B — whichever was listed first", () => {
    const at = (f: number) => ({ x: 400 + (5 + f) * 10, y: 300 });
    for (const order of [[A, B], [B, A]]) {
      // 4.5 px from A and 5.5 from B — both within the 6 px pickbox.
      const nearA = pickSolidEdge(order, top, at(0.45), PICKBOX, TOL, WIRE);
      expect(nearA?.entity.id).toBe("A");
      expect(isEdge(nearA, aTop[0], aTop[1])).toBe(true);
      const nearB = pickSolidEdge(order, top, at(0.55), PICKBOX, TOL, WIRE);
      expect(nearB?.entity.id).toBe("B");
      expect(isEdge(nearB, bTop[0], bTop[1])).toBe(true);
    }
  });

  it("two edges equally near — a top edge over the bottom one in a plan — take the one NEARER THE CAMERA", () => {
    const at = { x: 400 + 5 * 10 + 2, y: 300 };
    const hit = pickSolidEdge([A], top, at, PICKBOX, TOL, WIRE);
    expect(isEdge(hit, aTop[0], aTop[1])).toBe(true);
    expect(hit!.point.z).toBe(4);
  });
});

describe("pickSolidEdge — edges that project onto ONE line", () => {
  /**
   * ⚠ The pane's DEFAULT view is an exact isometric, and there a box as long as
   * it is high has its near top edge and its far bottom edge on one screen
   * line: (-2, y, 4) and (2, y + 4, 0) differ by a multiple of the view
   * direction. Which is "nearer the cursor" is then rounding in the last bit —
   * and the far edge won, in the mounted pane, before `SAME_PIXEL`.
   */
  const iso = orbitView(225, (Math.atan(1 / Math.SQRT2) * 180) / Math.PI);
  const cube = box("c", 0, 0, { kind: "box", length: 4, width: 6, height: 4 });
  const nearTop = [P(-2, -3, 4), P(-2, 3, 4)] as const;
  const farBottom = [P(2, -3, 0), P(2, 3, 0)] as const;

  it("rig: the two edges really do project onto one line", () => {
    const a = iso(P(-2, -2, 4));
    const b = iso(P(2, 2, 0));
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-9);
  });

  it("the cursor on that line takes the edge in FRONT, wherever along the overlap", () => {
    for (const y of [-2.8, -2.5, -2.2, -2, -1.7, -1.5, -1.2]) {
      const at = offEdge(iso, nearTop[0], nearTop[1], (y + 3) / 6, 0);
      const hit = pickSolidEdge([cube], iso, at, PICKBOX, TOL, WIRE);
      expect(isEdge(hit, nearTop[0], nearTop[1]), `y = ${y}`).toBe(true);
      expect(isEdge(hit, farBottom[0], farBottom[1]), `y = ${y}`).toBe(false);
    }
  });
});

describe("pickSolidEdge — a hidden back edge is not taken through a face", () => {
  /**
   * From above and in FRONT (the camera on the -y side, 80° up): the box's
   * back-top edge (y = 3, z = 4) and back-bottom edge (y = 3, z = 0) project
   * 4·cos 80° × 10 ≈ 6.9 px apart, the bottom one below the top one — inside
   * the top face's projection, so the top face hides it. The back-bottom edge
   * borders the +y face and the bottom, both turned away: a back edge.
   */
  const view = orbitView(-90, 80, 10);
  const backTop = [P(-5, 3, 4), P(5, 3, 4)] as const;
  const backBottom = [P(-5, 3, 0), P(5, 3, 0)] as const;

  it("rig: the two back edges are both within the pickbox of the cursor, the BOTTOM one nearer", () => {
    const at = offEdgeToward(view, backBottom, backTop, 0.25, 2);
    const dTop = segDist(at, view(backTop[0]), view(backTop[1]));
    const dBottom = segDist(at, view(backBottom[0]), view(backBottom[1]));
    expect(dBottom).toBeCloseTo(2, 6);
    expect(dTop).toBeLessThan(PICKBOX);
    expect(dTop).toBeGreaterThan(dBottom);
  });

  it("Wireframe takes the nearer back edge — it is drawn, so it is pickable", () => {
    const at = offEdgeToward(view, backBottom, backTop, 0.25, 2);
    expect(isEdge(pickSolidEdge([box("s")], view, at, PICKBOX, TOL, WIRE), backBottom[0], backBottom[1])).toBe(true);
  });

  it("an occluding style skips the hidden edge and takes the next nearest VISIBLE one", () => {
    const at = offEdgeToward(view, backBottom, backTop, 0.25, 2);
    expect(isEdge(pickSolidEdge([box("s")], view, at, PICKBOX, TOL, HIDDEN), backTop[0], backTop[1])).toBe(true);
  });

  it("with no visible edge in the pickbox, an occluding style takes NOTHING", () => {
    // Below the hidden edge, away from the visible one: it alone is in reach.
    const at = offEdgeToward(view, backBottom, backTop, 0.25, -3);
    expect(isEdge(pickSolidEdge([box("s")], view, at, PICKBOX, TOL, WIRE), backBottom[0], backBottom[1])).toBe(true);
    expect(pickSolidEdge([box("s")], view, at, PICKBOX, TOL, HIDDEN)).toBeNull();
  });

  it("ANOTHER solid's face hides an edge too", () => {
    // A plate held over the box at z 8..9, between its visible front-top edge
    // (y = -3, z = 4) and a camera that is nearly overhead.
    const slab: SolidEntity = { ...box("slab", 0, 0, { kind: "box", length: 30, width: 20, height: 1 }), elevation: 8 };
    const frontTop = [P(-5, -3, 4), P(5, -3, 4)] as const;
    const at = offEdgeToward(view, frontTop, [P(-5, 0, 4), P(5, 0, 4)], 0.25, 0);
    expect(isEdge(pickSolidEdge([box("s")], view, at, PICKBOX, TOL, HIDDEN), frontTop[0], frontTop[1])).toBe(true);
    const behind = pickSolidEdge([box("s"), slab], view, at, PICKBOX, TOL, HIDDEN);
    expect(isEdge(behind, frontTop[0], frontTop[1])).toBe(false);
  });

  /**
   * ⚠⚠ **What a visible edge is, stated independently**: on a CONVEX body an
   * edge is on screen exactly when one of its two faces turns toward the
   * camera. These sweep rotated, raised boxes, wedges and pyramids through 40
   * views each and point at every such edge at three places along it; every
   * one must be taken in an occluding style. Without the coplanar skip, 21% of
   * them were reported hidden at the origin; the case below adds 1e9.
   */
  const KINDS = [
    { kind: "box", length: 10, width: 6, height: 4 },
    { kind: "box", length: 1234.5, width: 77.7, height: 333.3 },
    { kind: "wedge", length: 10, width: 6, height: 4 },
    { kind: "pyramid", sides: 5, radius: 4, height: 7 },
  ];
  const facesToward = (topo: ReturnType<typeof solidTopology>, ia: number, ib: number, d: Point3) =>
    topo.faces
      .filter((f) => f.boundary.some(([p, q]) => (p === ia && q === ib) || (p === ib && q === ia)))
      .some((f) => f.normal.x * d.x + f.normal.y * d.y + f.normal.z * d.z < -1e-6);

  for (const offset of [0, 1e9]) {
    it(`every VISIBLE edge of a convex body is taken in an occluding style — coordinates near ${offset}`, () => {
      let tried = 0;
      const missed: string[] = [];
      for (const prim of KINDS) {
        for (let k = 0; k < 40; k++) {
          const e = {
            ...box("s", 3.3 * k + offset, -1.7 * k + offset * 0.3),
            rotation: (k * 0.37) % (2 * Math.PI),
            elevation: k * 0.9,
            primitive: prim,
          } as SolidEntity;
          const az = 17 + k * 23;
          const el = 10 + ((k * 7) % 70);
          const big = (prim as { length?: number }).length === 1234.5;
          const view = orbitView(az, el, big ? 0.5 : 40, e.at.x, e.at.y);
          const d = viewDir(az, el);
          const topo = solidTopology(e, TOL);
          for (const edge of topo.edges) {
            if (!facesToward(topo, edge.a, edge.b, d)) continue;
            for (const t of [0.13, 0.5, 0.77]) {
              const s = view(lerp(topo.points[edge.a], topo.points[edge.b], t));
              tried++;
              if (!pickSolidEdge([e], view, s, 0.01, TOL, HIDDEN)) missed.push(`${prim.kind} k=${k} t=${t}`);
            }
          }
        }
      }
      expect(tried, "rig: the sweep reached its edges").toBeGreaterThan(2500);
      expect(missed).toEqual([]);
    });

    it(`a FLUSH neighbour does not hide the edges on its shared face's plane — coordinates near ${offset}`, () => {
      // Two rotated boxes sharing A's +x face; A's top edge on that plane lies in
      // B's top face and in B's -x face. Without the skip, 2% were hidden (and
      // 9% at 1e9 with a body-relative depth tolerance in its place).
      let tried = 0;
      const missed: string[] = [];
      for (let k = 0; k < 200; k++) {
        const rot = k * 0.137;
        const L = 10 + (k % 7) * 1.3;
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        const p = { kind: "box", length: L, width: 6.1, height: 4.7 } as BoxParams;
        const A = { ...box("A", 3.3 * k + offset, -1.7 * k + offset * 0.3, p), rotation: rot, elevation: k * 0.3 };
        const B = { ...A, id: "B", at: pt(A.at.x + L * c, A.at.y + L * s) };
        const az = 17 + k * 23;
        const el = 10 + ((k * 7) % 70);
        const view = orbitView(az, el, 40, A.at.x, A.at.y);
        const topo = solidTopology(A, TOL);
        const local = (q: Point3) => (q.x - A.at.x) * c + (q.y - A.at.y) * s;
        for (const edge of topo.edges) {
          const ea = topo.points[edge.a];
          const eb = topo.points[edge.b];
          // A's TOP edge on the shared plane — seen from above, never behind B.
          if (Math.abs(local(ea) - L / 2) > 1e-9 * Math.max(1, offset) || Math.abs(local(eb) - L / 2) > 1e-9 * Math.max(1, offset)) continue;
          if (Math.abs(ea.z - (k * 0.3 + 4.7)) > 1e-9 || Math.abs(eb.z - ea.z) > 1e-9) continue;
          for (const t of [0.13, 0.5, 0.77]) {
            tried++;
            if (!pickSolidEdge([A, B], view, view(lerp(ea, eb, t)), 0.01, TOL, HIDDEN)) missed.push(`k=${k} t=${t}`);
          }
        }
      }
      expect(tried, "rig: the sweep reached the shared edges").toBe(600);
      expect(missed).toEqual([]);
    });
  }

  it("a THIN panel just in front still hides it — the coplanar skip is rounding, not nearness", () => {
    // A 5-thousandths panel 5 thousandths in front of the box's -y face, taller
    // than the box: both of its big faces are within 0.01 of the front-top
    // edge's plane, and both are genuinely in front of it.
    const view = orbitView(-90, 30, 10);
    const frontTop = [P(-5, -3, 4), P(5, -3, 4)] as const;
    const at = offEdge(view, frontTop[0], frontTop[1], 0.25, 0);
    expect(isEdge(pickSolidEdge([box("s")], view, at, PICKBOX, TOL, HIDDEN), frontTop[0], frontTop[1])).toBe(true);
    const panel = box("panel", 0, -3.0075, { kind: "box", length: 30, width: 0.005, height: 10 });
    expect(pickSolidEdge([box("s"), panel], view, at, PICKBOX, TOL, HIDDEN)).toBeNull();
  });

  it("an edge of a FLUSH neighbour's face plane is not hidden by it — float noise is not occlusion", () => {
    // B's -x face is A's +x face's plane; A's +x top edge lies in B's top and -x faces.
    const sw = orbitView(225, 35.264);
    const A = box("A", 0, 0);
    const B = box("B", 10, 0);
    const edge = [P(5, -3, 4), P(5, 3, 4)] as const;
    const at = offEdge(sw, edge[0], edge[1], 0.3, 0);
    const hit = pickSolidEdge([A, B], sw, at, PICKBOX, TOL, HIDDEN);
    expect(hit).not.toBeNull();
    expect(hit!.point.x).toBeCloseTo(5, 9);
    expect(hit!.point.z).toBeCloseTo(4, 9);
  });
});

/** `px` pixels from edge `e` at parameter t, toward (positive) or away from (negative) edge `toward`. */
function offEdgeToward(
  project: Projector,
  e: readonly [Point3, Point3],
  toward: readonly [Point3, Point3],
  t: number,
  px: number,
): { x: number; y: number } {
  const plus = offEdge(project, e[0], e[1], t, 1);
  const minus = offEdge(project, e[0], e[1], t, -1);
  const ta = project(toward[0]);
  const tb = project(toward[1]);
  const sign = segDist(plus, ta, tb) < segDist(minus, ta, tb) ? 1 : -1;
  return offEdge(project, e[0], e[1], t, sign * px);
}

function segDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/**
 * ⚠⚠ **A ROUND rim, picked the same way** (2026-10-27, CHAMFERSOLID on cylinders, cones and
 * revolutions). The pane picks among the edges Draft DRAWS, so a cylinder's rim is a ring of
 * short chords at the pane's tolerance; the command then maps the point to the kernel's rim
 * (`chamfer.ts`'s `edgeAtPoint`). These pin the pane's half: a rim is taken anywhere round it
 * within the pickbox, its hidden back half is not taken through the body, and the point
 * answered is ON the drawn chord — inside the true circle by at most the chord's sag.
 */
describe("pickSolidEdge — a cylinder's rims", () => {
  const sw = orbitView(225, 35.264);
  const cyl: SolidEntity = { ...box("c"), primitive: { kind: "cylinder", radius: 5, height: 10 } };
  const rimAt = (deg: number, z: number) => P(5 * Math.cos((deg * Math.PI) / 180), 5 * Math.sin((deg * Math.PI) / 180), z);
  /** The screen point `px` pixels straight below (+y) a world point's projection. */
  const below = (q: Point3, px: number) => ({ x: sw(q).x, y: sw(q).y + px });
  const tol = 0.2;
  const sag = 5 * (1 - Math.cos(Math.PI / circleSegments(5, tol)));

  it("the FRONT of the bottom rim, anywhere round it, 4 px off in an occluding style", () => {
    for (const deg of [190, 215, 225, 240, 260]) {
      const hit = pickSolidEdge([cyl], sw, below(rimAt(deg, 0), 4), PICKBOX, tol, HIDDEN);
      expect(hit, `${deg}°`).not.toBeNull();
      expect(hit!.point.z).toBeCloseTo(0, 9);
      // On a drawn chord: inside the circle by no more than its sag.
      const r = Math.hypot(hit!.point.x, hit!.point.y);
      expect(r).toBeLessThanOrEqual(5 + 1e-9);
      expect(r).toBeGreaterThanOrEqual(5 - sag - 1e-9);
    }
  });

  it("the pickbox is the boundary round a rim too: 9 px below the front of the base takes nothing", () => {
    expect(pickSolidEdge([cyl], sw, below(rimAt(225, 0), 9), PICKBOX, tol, HIDDEN)).toBeNull();
  });

  it("⚠ the BACK of the bottom rim is hidden by the body in an occluding style, and drawn — so taken — in Wireframe", () => {
    // Straight above the back of the base, on screen, is the cylinder's side: the back rim is behind it.
    const at = { x: sw(rimAt(45, 0)).x, y: sw(rimAt(45, 0)).y };
    const shaded = pickSolidEdge([cyl], sw, at, PICKBOX, tol, HIDDEN);
    expect(shaded === null || shaded.point.z > 1e-9).toBe(true);
    const wire = pickSolidEdge([cyl], sw, at, PICKBOX, tol, WIRE);
    expect(wire!.point.z).toBeCloseTo(0, 9);
  });

  it("the TOP rim is all in view from above: its back is taken in an occluding style", () => {
    const hit = pickSolidEdge([cyl], sw, below(rimAt(45, 10), -3), PICKBOX, tol, HIDDEN);
    expect(hit!.point.z).toBeCloseTo(10, 9);
  });
});
