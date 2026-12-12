import { describe, expect, it } from "vitest";
import type { PolyVertex } from "../scene/entity";
import { exactLoopArea, reverseLoop } from "../scene/regionArea";
import { kerfLoop, offsetLoop } from "./kerf";

/**
 * CAM S6 — the kerf offset itself (`docs/internal/CAM_SCOPE.md` §3, §4).
 *
 * ⛔ **CAM_SCOPE §4: "A kerf-offset part that is the wrong size and looks right.
 * Every S6 test asserts a measured width, not that output exists."** So every
 * case here MEASURES — an extent, a radius, an area against a formula worked out
 * by hand, a corner's position — and the property test at the bottom measures the
 * whole offset against its DEFINITION, by an arithmetic this file writes out for
 * itself rather than borrowing from the module under test.
 */

const v = (x: number, y: number, bulge = 0): PolyVertex => ({ x, y, bulge });

/** A 100 × 50 rectangle, anticlockwise — a part. */
const rect = (w: number, h: number, x = 0, y = 0): PolyVertex[] => [v(x, y), v(x + w, y), v(x + w, y + h), v(x, y + h)];

/* ─────────────────────────────── an independent arithmetic for the spans */

interface Span {
  a: PolyVertex;
  b: PolyVertex;
  /** For an arc: centre, radius, start angle and signed sweep. */
  arc: { cx: number; cy: number; r: number; a0: number; sweep: number } | null;
}

/** Written out here from the bulge's definition — θ = 4·atan(b) — not imported. */
function spans(loop: readonly PolyVertex[]): Span[] {
  return loop.map((a, i) => {
    const b = loop[(i + 1) % loop.length];
    const bulge = a.bulge ?? 0;
    if (!bulge) return { a, b, arc: null };
    const theta = 4 * Math.atan(bulge);
    const c = Math.hypot(b.x - a.x, b.y - a.y);
    const r = c / (2 * Math.sin(Math.abs(theta) / 2));
    // Distance from the chord's midpoint to the centre, signed to the chord's left.
    const h = (c / 2) / Math.tan(theta / 2);
    const cx = (a.x + b.x) / 2 - ((b.y - a.y) / c) * h;
    const cy = (a.y + b.y) / 2 + ((b.x - a.x) / c) * h;
    return { a, b, arc: { cx, cy, r, a0: Math.atan2(a.y - cy, a.x - cx), sweep: theta } };
  });
}

const onSweep = (s: NonNullable<Span["arc"]>, x: number, y: number): boolean => {
  const ang = Math.atan2(y - s.cy, x - s.cx);
  const rel = (((s.sweep > 0 ? ang - s.a0 : s.a0 - ang) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return rel <= Math.abs(s.sweep);
};

/** Shortest distance from a point to a loop. */
function distanceTo(loop: readonly PolyVertex[], x: number, y: number): number {
  let best = Infinity;
  for (const s of spans(loop)) {
    if (s.arc && onSweep(s.arc, x, y)) {
      best = Math.min(best, Math.abs(Math.hypot(x - s.arc.cx, y - s.arc.cy) - s.arc.r));
    } else if (s.arc) {
      best = Math.min(best, Math.hypot(x - s.a.x, y - s.a.y), Math.hypot(x - s.b.x, y - s.b.y));
    } else {
      const dx = s.b.x - s.a.x;
      const dy = s.b.y - s.a.y;
      const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (y - s.a.y) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - s.a.x - dx * t, y - s.a.y - dy * t));
    }
  }
  return best;
}

/**
 * Winding number, exactly, arcs included: each span contributes the angle its
 * CHORD subtends, plus a whole turn when the point lies in the sliver between
 * the chord and the arc (on the arc's side — the right for an anticlockwise one).
 */
function winding(loop: readonly PolyVertex[], x: number, y: number): number {
  let total = 0;
  for (const s of spans(loop)) {
    const ax = s.a.x - x;
    const ay = s.a.y - y;
    const bx = s.b.x - x;
    const by = s.b.y - y;
    total += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    if (s.arc && Math.hypot(x - s.arc.cx, y - s.arc.cy) < s.arc.r) {
      const side = (s.b.x - s.a.x) * (y - s.a.y) - (s.b.y - s.a.y) * (x - s.a.x); // > 0: left of the chord
      if (s.arc.sweep > 0 ? side < 0 : side > 0) total += 2 * Math.PI * Math.sign(s.arc.sweep);
    }
  }
  return Math.round(total / (2 * Math.PI));
}

/** Where a loop reaches, arcs included. */
function extent(loop: readonly PolyVertex[]) {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const take = (x: number, y: number) => {
    box.minX = Math.min(box.minX, x);
    box.maxX = Math.max(box.maxX, x);
    box.minY = Math.min(box.minY, y);
    box.maxY = Math.max(box.maxY, y);
  };
  for (const s of spans(loop)) {
    take(s.a.x, s.a.y);
    if (!s.arc) continue;
    for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const x = s.arc.cx + s.arc.r * Math.cos(ang);
      const y = s.arc.cy + s.arc.r * Math.sin(ang);
      if (onSweep(s.arc, x, y)) take(x, y);
    }
  }
  return { ...box, width: box.maxX - box.minX, height: box.maxY - box.minY };
}

const ok = (loop: PolyVertex[], half: number): PolyVertex[] => {
  const r = kerfLoop(loop, half);
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.narrow)}`);
  return r.vertices;
};

/* ───────────────────────────────────────────────────── measured by hand */

describe("S6: a part grows by half the kerf, and measures what was drawn plus the kerf", () => {
  it("⚠⚠ a 100 × 50 rectangle at kerf 0.2 measures 100.2 × 50.2", () => {
    const e = extent(ok(rect(100, 50), 0.1));
    expect(e.width).toBeCloseTo(100.2, 12);
    expect(e.height).toBeCloseTo(50.2, 12);
    expect(e.minX).toBeCloseTo(-0.1, 12);
    expect(e.minY).toBeCloseTo(-0.1, 12);
  });

  it("⚠⚠ its corners are ROUND, radius exactly half the kerf, centred on the drawn corner", () => {
    const out = ok(rect(100, 50), 0.1);
    const arcs = spans(out).filter((s) => s.arc);
    expect(arcs, "one arc per corner").toHaveLength(4);
    for (const s of arcs) {
      expect(s.arc!.r).toBeCloseTo(0.1, 12);
      expect(s.arc!.sweep, "a quarter turn, turning WITH the part").toBeCloseTo(Math.PI / 2, 12);
    }
    // `+ 0` turns a rounded −0 into 0, which `toEqual` tells apart.
    const centres = arcs.map((s) => [Math.round(s.arc!.cx * 1e9) / 1e9 + 0, Math.round(s.arc!.cy * 1e9) / 1e9 + 0]);
    expect(centres.sort()).toEqual([[0, 0], [0, 50], [100, 0], [100, 50]].sort());
    // The area of a rectangle grown by a disc: A + P·d + π·d² (Steiner).
    expect(exactLoopArea(out)).toBeCloseTo(5000 + 300 * 0.1 + Math.PI * 0.01, 9);
  });

  it("⚠ a circle part: radius r + k/2, and still a circle — two bulges, not facets", () => {
    const out = ok([v(-10, 0, 1), v(10, 0, 1)], 0.1);
    expect(out).toHaveLength(2);
    for (const s of spans(out)) {
      expect(s.arc!.r).toBeCloseTo(10.1, 12);
      expect(Math.hypot(s.arc!.cx, s.arc!.cy)).toBeLessThan(1e-12);
    }
    expect(exactLoopArea(out)).toBeCloseTo(Math.PI * 10.1 ** 2, 9);
  });

  it("⚠⚠ direction is kept: a part stays anticlockwise", () => {
    expect(exactLoopArea(ok(rect(100, 50), 0.1))).toBeGreaterThan(0);
  });
});

describe("S6: a hole shrinks by half the kerf", () => {
  it("⚠⚠ a Ø20 hole at kerf 0.2 is written radius exactly 9.9 — an arc, not facets, still clockwise", () => {
    const hole = [v(-10, 0, -1), v(10, 0, -1)];
    const out = ok(hole, 0.1);
    expect(out).toHaveLength(2);
    for (const s of spans(out)) {
      expect(s.arc!.r).toBeCloseTo(9.9, 12);
      expect(s.arc!.sweep).toBeCloseTo(-Math.PI, 12);
    }
    expect(exactLoopArea(out)).toBeCloseTo(-Math.PI * 9.9 ** 2, 9);
  });

  it("⚠ a rectangular hole: 10 × 10 becomes 9.8 × 9.8, its corners sharp — the beam rounds the MATERIAL there", () => {
    const out = ok(reverseLoop(rect(10, 10)), 0.1);
    const e = extent(out);
    expect(e.width).toBeCloseTo(9.8, 12);
    expect(e.height).toBeCloseTo(9.8, 12);
    expect(out.every((q) => !q.bulge), "an inside corner is a mitre point: the beam centre stops there").toBe(true);
    expect(exactLoopArea(out)).toBeCloseTo(-(9.8 * 9.8), 9);
  });
});

describe("S6: inside corners are cleaned up — the fish-tails removed, the corner exact", () => {
  // An L: 20 × 20 less its top-right 10 × 10, anticlockwise. One inside corner.
  const L = [v(0, 0), v(20, 0), v(20, 10), v(10, 10), v(10, 20), v(0, 20)];

  it("⚠⚠ the inside corner of an L part lands exactly half a kerf out on BOTH edges", () => {
    const out = ok(L, 0.1);
    const inside = out.filter((q) => Math.abs(q.x - 10.1) < 1e-9 && Math.abs(q.y - 10.1) < 1e-9);
    expect(inside, "one vertex at (10.1, 10.1), where the two offset edges meet").toHaveLength(1);
    // Every vertex of the result is exactly half a kerf from the drawn L — none
    // of the raw offset's fish-tail survives, which would sit closer.
    for (const q of out) expect(distanceTo(L, q.x, q.y)).toBeCloseTo(0.1, 12);
  });

  it("⚠⚠ and its AREA is the hand formula — which a surviving fish-tail would change", () => {
    // A + P·d + (Σ outside turns / 2)·d² − (inside corner overlap d²·tan(45°)).
    // Five outside quarter turns and one inside: 5π/4 − 1.
    const d = 0.1;
    expect(exactLoopArea(ok(L, d))).toBeCloseTo(300 + 80 * d + ((5 * Math.PI) / 4 - 1) * d * d, 9);
  });

  it("⚠ a small chamfer on a hole's corner, shorter than the kerf, is a CORNER — cut, not refused", () => {
    // 10 × 10 hole, clockwise, one corner chamfered by 0.05.
    const hole = reverseLoop([v(0, 0), v(10, 0), v(10, 9.95), v(9.95, 10), v(0, 10)]);
    const out = ok(hole, 0.15);
    expect(extent(out).width).toBeCloseTo(9.7, 12);
    for (const q of out) expect(distanceTo(hole, q.x, q.y)).toBeCloseTo(0.15, 12);
  });

  it("⚠ a fillet smaller than half the kerf on a hole's corner is a corner too", () => {
    // A 10 × 10 clockwise hole whose corner at (10, 10) is a fillet of radius 0.05.
    const r = 0.05;
    const b = Math.tan(Math.PI / 8);
    const hole = reverseLoop([v(0, 0), v(10, 0), v(10, 10 - r, b), v(10 - r, 10), v(0, 10)]);
    const out = ok(hole, 0.15);
    expect(extent(out).width).toBeCloseTo(9.7, 12);
    expect(exactLoopArea(out)).toBeCloseTo(-(9.7 * 9.7), 9);
  });
});

describe("⛔ S6: a feature narrower than the kerf is REFUSED, with its measured width", () => {
  /** A 100 × 50 part with a notch `w` wide and 5 deep in its top edge, centred at x = 50. */
  const notched = (w: number) => [
    v(0, 0), v(100, 0), v(100, 50), v(50 + w / 2, 50), v(50 + w / 2, 45), v(50 - w / 2, 45), v(50 - w / 2, 50), v(0, 50),
  ];

  it("⛔ a notch 0.2 wide at kerf 0.3: refused, and the number is 0.2", () => {
    const r = kerfLoop(notched(0.2), 0.15);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.narrow.width).toBeCloseTo(0.2, 6);
    // Named at the notch's bottom, on the drawn outline.
    expect(r.narrow.at.x).toBeCloseTo(50, 9);
    expect(r.narrow.at.y).toBeCloseTo(45, 9);
  });

  it("⚠⚠ the control: a notch 1 wide at kerf 0.3 is cut, and measures 1 − 0.3 across its offset", () => {
    const out = ok(notched(1), 0.15);
    // The beam centre runs 0.15 inside each wall of the notch: 0.7 apart.
    const walls = out.filter((q) => q.y > 45 && q.y < 50.0001 && q.x > 49 && q.x < 51).map((q) => q.x);
    expect(Math.min(...walls)).toBeCloseTo(49.65, 12);
    expect(Math.max(...walls)).toBeCloseTo(50.35, 12);
    const bottom = out.filter((q) => Math.abs(q.y - 45.15) < 1e-9);
    expect(bottom, "the notch floor, half a kerf up").toHaveLength(2);
  });

  it("⛔ a slot HOLE 0.2 wide at kerf 0.3 — nothing of it can be cut — refused with 0.2", () => {
    const r = kerfLoop(reverseLoop(rect(10, 0.2)), 0.15);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.narrow.width).toBeCloseTo(0.2, 6);
  });

  it("⛔ a round hole Ø0.25 at kerf 0.3: refused, and the width is its diameter", () => {
    const r = kerfLoop([v(-0.125, 0, -1), v(0.125, 0, -1)], 0.15);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.narrow.width).toBeCloseTo(0.25, 4);
  });

  it("⛔ a C whose mouth is narrower than the kerf: the outward offset would make it an O — refused", () => {
    // A 20 × 20 square ring 4 thick, with a 0.2 gap cut through its bottom side.
    const c = [
      v(10.1, 0), v(20, 0), v(20, 20), v(0, 20), v(0, 0), v(9.9, 0),
      v(9.9, 4), v(4, 4), v(4, 16), v(16, 16), v(16, 4), v(10.1, 4),
    ];
    expect(exactLoopArea(c), "the fixture is a part, anticlockwise").toBeGreaterThan(0);
    expect(offsetLoop(c, 0.15).loops, "two loops: the outline and the enclosed inside").toHaveLength(2);
    const r = kerfLoop(c, 0.15);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.narrow.width).toBeCloseTo(0.2, 6);
  });

  it("⚠ a notch EXACTLY the kerf is cut: the beam fits, and a rounding is not a finding", () => {
    expect(kerfLoop(notched(0.3), 0.15).ok).toBe(true);
  });

  it("⚠⚠ a ROUND-bottomed notch exactly the kerf wide is cut too — the beam runs in and straight back out", () => {
    // ⚠ The square notch above never reaches the slack: its floor's offset has
    // no length, a one-span run that turns nothing, so the rule never fails.
    // Mutating the slack to 0 passed every test until this one — a U whose
    // floor is a half circle of radius k/2 collapses to a POINT, fails the
    // half-turn rule, and is measured at the kerf to within a rounding.
    const r = 0.15;
    const u = [
      v(0, 0), v(100, 0), v(100, 50), v(50 + r, 50), v(50 + r, 45, -1), v(50 - r, 45), v(50 - r, 50), v(0, 50),
    ];
    const out = kerfLoop(u, 0.15);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    // The beam's centre goes down the notch's centre line to the half circle's
    // centre, 45, and back: the deepest point of the path is exactly there.
    const inNotch = out.vertices.filter((q) => Math.abs(q.x - 50) < 1e-6);
    expect(Math.min(...inNotch.map((q) => q.y))).toBeCloseTo(45, 9);
    // And the control: 0.01 narrower is refused, measured at 0.29.
    const narrower = [
      v(0, 0), v(100, 0), v(100, 50), v(50.145, 50), v(50.145, 45, -1), v(49.855, 45), v(49.855, 50), v(0, 50),
    ];
    const refused = kerfLoop(narrower, 0.15);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.narrow.width).toBeCloseTo(0.29, 6);
  });
});

/* ──────────────────────────────────────── the definition, as a property */

/**
 * ⚠⚠ **The offset measured against its DEFINITION, everywhere.** For a part
 * (anticlockwise), the region the beam must leave is every point within `d` of
 * the drawing or inside it; for a hole (clockwise), every point inside it and more
 * than `d` from it. The union of the offset loops — by winding, so a C's enclosed
 * inside counts as outside — must be EXACTLY that region, at every point of a
 * grid. A surviving fish-tail, a dropped piece, a wrong side, a full kerf in place
 * of half: each changes which points are in, and is caught here on shapes nobody
 * designed.
 */
describe("S6: the offset IS the set of points at distance d — on random outlines", () => {
  /** A deterministic generator, so a failure can be re-run. */
  const rng = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  /** A star-shaped outline — so it cannot cross itself — some spans bulged. */
  function star(rand: () => number, rough: boolean): PolyVertex[] {
    const n = 5 + Math.floor(rand() * (rough ? 20 : 10));
    const angles = Array.from({ length: n }, (_, i) => ((i + 0.2 + rand() * 0.6) / n) * 2 * Math.PI);
    return angles.map((a) => {
      // Rough outlines reach nearly to the centre: deep narrow spikes and notches,
      // where the offset pinches, splits and vanishes.
      const r = rough ? 1 + rand() * 9 : 4 + rand() * 6;
      // Gentle bulges only: a large one could swing a span through the centre.
      const bulge = rand() < 0.35 ? (rand() - 0.5) * 0.3 : 0;
      return v(r * Math.cos(a), r * Math.sin(a), bulge);
    });
  }

  it.each(Array.from({ length: 60 }, (_, i) => i + 1))("⚠⚠ outline %i, as a part and as a hole", (seed) => {
    const rand = rng(seed);
    const rough = seed > 30;
    const shape = star(rand, rough);
    const d = 0.1 + rand() * (rough ? 3 : 1.5);
    for (const [role, loop] of [
      ["part", shape],
      ["hole", reverseLoop(shape)],
    ] as const) {
      const result = offsetLoop(loop, d);
      expect(result.broken, `${role}: the stitching broke`).toBe(false);
      let checked = 0;
      for (let gx = -12; gx <= 12; gx += 0.37) {
        for (let gy = -12; gy <= 12; gy += 0.41) {
          const dist = distanceTo(loop, gx, gy);
          // Points ON a boundary — the drawing's or the offset's — decide nothing.
          if (Math.abs(dist - d) < 1e-6 || dist < 1e-6) continue;
          const inside = winding(loop, gx, gy) !== 0;
          const want = role === "part" ? inside || dist < d : inside && dist > d;
          const got = result.loops.reduce((w, l) => w + winding(l.vertices, gx, gy), 0) !== 0;
          if (got !== want) {
            throw new Error(`${role} seed ${seed} d ${d}: (${gx}, ${gy}) is ${got ? "in" : "out"}, should be ${want ? "in" : "out"} (distance ${dist})`);
          }
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(3000);
      // And every vertex written is exactly `d` from the drawing.
      for (const l of result.loops) for (const q of l.vertices) expect(distanceTo(loop, q.x, q.y)).toBeCloseTo(d, 9);
    }
  });
});
