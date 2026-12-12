import { describe, expect, it } from "vitest";
import type { Point } from "../geometry/vec";
import { mergeRuns, type Run, type Seg } from "./merge";

/**
 * CAM S4 — duplicates and overlaps cut ONCE (`docs/internal/CAM_SCOPE.md` §3), measured.
 *
 * ⚠ Every assertion is a SIZE or a POINT: what is left of a span, where it now
 * ends, how long the removed stretch was. "Something was merged" would pass a
 * merger that removed the wrong half, or the whole line.
 */

const NEAR = 1e-5;
const line = (ax: number, ay: number, bx: number, by: number): Seg => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, bulge: 0 });
const open = (...segs: Seg[]): Run => ({ closed: false, segs });
const ring = (...segs: Seg[]): Run => ({ closed: true, segs });
const rect = (x: number, y: number, w: number, h: number): Seg[] => [
  line(x, y, x + w, y),
  line(x + w, y, x + w, y + h),
  line(x + w, y + h, x, y + h),
  line(x, y + h, x, y),
];
/** An arc on a circle about `c`, from angle `from` sweeping `sweep` (signed). */
const arc = (c: Point, r: number, from: number, sweep: number): Seg => ({
  a: { x: c.x + r * Math.cos(from), y: c.y + r * Math.sin(from) },
  b: { x: c.x + r * Math.cos(from + sweep), y: c.y + r * Math.sin(from + sweep) },
  bulge: Math.tan(sweep / 4),
});
const len = (s: Seg): number => {
  const chord = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  if (!s.bulge) return chord;
  const sweep = 4 * Math.atan(s.bulge);
  return (chord / (2 * Math.sin(Math.abs(sweep) / 2))) * Math.abs(sweep);
};
const radius = (s: Seg): number => {
  const chord = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  return (chord * (1 + s.bulge * s.bulge)) / (4 * Math.abs(s.bulge));
};
const near = (p: Point, x: number, y: number, tol = 1e-12): boolean => Math.hypot(p.x - x, p.y - y) <= tol;

describe("S4: straight lines", () => {
  it("⚠⚠ 0→10 then 5→15: the later is cut to 10→15, starting EXACTLY at the first's end; 5 removed at 7.5", () => {
    const { results, merges } = mergeRuns([open(line(0, 0, 10, 0)), open(line(5, 0, 15, 0))], NEAR);
    expect(results[0]).toEqual({ kind: "same" });
    const r = results[1];
    expect(r.kind).toBe("cut");
    if (r.kind !== "cut") return;
    expect(r.chains).toHaveLength(1);
    const [s] = r.chains[0];
    expect(s.a).toEqual({ x: 10, y: 0 });
    expect(s.b).toEqual({ x: 15, y: 0 });
    expect(merges).toHaveLength(1);
    expect(merges[0].length).toBeCloseTo(5, 12);
    expect(near(merges[0].at, 7.5, 0)).toBe(true);
  });

  it("a line inside another is removed whole — its length reported", () => {
    const { results, merges } = mergeRuns([open(line(0, 0, 10, 0)), open(line(2, 0, 8, 0))], NEAR);
    expect(results[1]).toEqual({ kind: "cut", chains: [] });
    expect(merges.map((m) => m.length)).toEqual([6]);
  });

  it("a duplicate drawn the OTHER way is the same cut, and goes", () => {
    const { results, merges } = mergeRuns([open(line(0, 0, 10, 0)), open(line(10, 0, 0, 0))], NEAR);
    expect(results[1]).toEqual({ kind: "cut", chains: [] });
    expect(merges[0].length).toBeCloseTo(10, 12);
  });

  it("a line longer than the one before it keeps BOTH ends, as two pieces meeting the first exactly", () => {
    const { results } = mergeRuns([open(line(3, 0, 7, 0)), open(line(0, 0, 10, 0))], NEAR);
    const r = results[1];
    if (r.kind !== "cut") throw new Error(r.kind);
    expect(r.chains.map((c) => c.map((s) => [s.a, s.b]))).toEqual([
      [[{ x: 0, y: 0 }, { x: 3, y: 0 }]],
      [[{ x: 7, y: 0 }, { x: 10, y: 0 }]],
    ]);
  });

  it("⛔⛔ the tolerance, both sides of it: ½ near apart is one cut, 2 × near apart is two", () => {
    const merged = mergeRuns([open(line(0, 0, 10, 0)), open(line(0, NEAR / 2, 10, NEAR / 2))], NEAR);
    expect(merged.results[1]).toEqual({ kind: "cut", chains: [] });
    const apart = mergeRuns([open(line(0, 0, 10, 0)), open(line(0, 2 * NEAR, 10, 2 * NEAR))], NEAR);
    expect(apart.results[1]).toEqual({ kind: "same" });
    expect(apart.merges).toEqual([]);
  });

  it("⚠ lines that only TOUCH end to end, or cross, or overlap by less than near, are not touched at all", () => {
    // ⚠ The RESULT, not only the report: a mutant counting a touch as an overlap
    // SURVIVED `merges === []` — it re-cut the line to the same point and
    // recorded nothing. A line overlapping by ½ near would have lost ½ near.
    for (const other of [line(10, 0, 20, 0), line(5, -5, 5, 5), line(10 - NEAR / 2, 0, 20, 0)]) {
      const r = mergeRuns([open(line(0, 0, 10, 0)), open(other)], NEAR);
      expect(r.merges).toEqual([]);
      expect(r.results).toEqual([{ kind: "same" }, { kind: "same" }]);
    }
  });

  it("⚠⚠ what is left starts at the OTHER line's end, not at its own projection of it", () => {
    // The later line sits ½ near above the first: its remainder must begin at the
    // first's end (10, 0), so S1 chains the two at `meet` — float noise — rather
    // than leaving a ½-near gap for healing to bridge and report.
    const { results } = mergeRuns([open(line(0, 0, 10, 0)), open(line(5, NEAR / 2, 15, NEAR / 2))], NEAR);
    const r = results[1];
    if (r.kind !== "cut") throw new Error(r.kind);
    expect(r.chains[0][0].a).toEqual({ x: 10, y: 0 });
    expect(r.chains[0][0].b).toEqual({ x: 15, y: NEAR / 2 });
  });

  it("⚠ what is left of one line is itself a line the next must not cut again", () => {
    // B is cut to 10→15; C lies inside that remainder, so C goes.
    const { results } = mergeRuns([open(line(0, 0, 10, 0)), open(line(5, 0, 15, 0)), open(line(12, 0, 14, 0))], NEAR);
    expect(results[2]).toEqual({ kind: "cut", chains: [] });
  });

  it("⚠ a sliver left shorter than near goes with the rest — no spur at the other's end", () => {
    const { results } = mergeRuns([open(line(0, 0, 10, 0)), open(line(-NEAR / 3, 0, 10, 0))], NEAR);
    expect(results[1]).toEqual({ kind: "cut", chains: [] });
  });

  it("a path that doubles back over ITSELF is cut once", () => {
    const { results, merges } = mergeRuns([open(line(0, 0, 10, 0), line(10, 0, 4, 0))], NEAR);
    const r = results[0];
    if (r.kind !== "cut") throw new Error(r.kind);
    expect(r.chains).toEqual([[line(0, 0, 10, 0)]]);
    expect(merges[0].length).toBeCloseTo(6, 12);
  });
});

describe("S4: arcs", () => {
  const c = { x: 5, y: -2 };
  it("⚠⚠ 0°→90° then 45°→135° on one circle: the later is cut to 90°→135°, radius kept, from the first's end", () => {
    const first = arc(c, 4, 0, Math.PI / 2);
    const { results, merges } = mergeRuns([open(first), open(arc(c, 4, Math.PI / 4, Math.PI / 2))], NEAR);
    const r = results[1];
    if (r.kind !== "cut") throw new Error(r.kind);
    const [s] = r.chains[0];
    expect(s.a).toEqual(first.b);
    expect(radius(s)).toBeCloseTo(4, 12);
    expect(4 * Math.atan(s.bulge)).toBeCloseTo(Math.PI / 4, 12);
    expect(merges[0].length).toBeCloseTo((4 * Math.PI) / 4, 12);
  });

  it("the same overlap drawn CLOCKWISE is found too", () => {
    const { results } = mergeRuns([open(arc(c, 4, 0, Math.PI / 2)), open(arc(c, 4, (3 * Math.PI) / 4, -Math.PI / 2))], NEAR);
    const r = results[1];
    if (r.kind !== "cut") throw new Error(r.kind);
    const [s] = r.chains[0];
    // What is left runs 135° → 90°, clockwise: a quarter of the removed half.
    expect(4 * Math.atan(s.bulge)).toBeCloseTo(-Math.PI / 4, 12);
    expect(near(s.b, c.x, c.y + 4, 1e-12)).toBe(true);
  });

  it("across angle zero: −30°→30° against 0°→60° leaves −30°→0°", () => {
    const { results } = mergeRuns([open(arc(c, 4, 0, Math.PI / 3)), open(arc(c, 4, -Math.PI / 6, Math.PI / 3))], NEAR);
    const r = results[1];
    if (r.kind !== "cut") throw new Error(r.kind);
    expect(4 * Math.atan(r.chains[0][0].bulge)).toBeCloseTo(Math.PI / 6, 12);
    expect(near(r.chains[0][0].b, c.x + 4, c.y, 1e-12)).toBe(true);
  });

  it("⛔ concentric arcs 2 × near apart are two cuts; a line and an arc are never merged", () => {
    expect(mergeRuns([open(arc(c, 4, 0, 1)), open(arc(c, 4 + 2 * NEAR, 0, 1))], NEAR).merges).toEqual([]);
    expect(mergeRuns([open(arc(c, 4, 0, 1)), open(arc(c, 4 + NEAR / 2, 0, 1))], NEAR).merges).toHaveLength(1);
    expect(mergeRuns([open(line(0, 0, 10, 0)), open(arc({ x: 5, y: 1e6 }, 1e6, -Math.PI / 2 - 1e-6, 2e-6))], NEAR).merges).toEqual([]);
  });
});

describe("S4: closed outlines", () => {
  it("⚠⚠ a duplicate outline is removed WHOLE, and its perimeter reported", () => {
    const { results, merges } = mergeRuns([ring(...rect(0, 0, 40, 20)), ring(...rect(0, 0, 40, 20))], NEAR);
    expect(results).toEqual([{ kind: "same" }, { kind: "removed" }]);
    expect(merges).toHaveLength(1);
    expect(merges[0].outline).toBe(true);
    expect(merges[0].length).toBeCloseTo(120, 12);
  });

  it("⛔⛔ two outlines SHARING an edge are NOT merged — neither may become an open chain", () => {
    const { results, merges } = mergeRuns([ring(...rect(0, 0, 10, 10)), ring(...rect(10, 0, 10, 10))], NEAR);
    expect(results).toEqual([{ kind: "same" }, { kind: "same" }]);
    expect(merges).toEqual([]);
  });

  it("⚠⚠ open yields to closed: a line drawn over an edge goes, the outline stays whole", () => {
    // The line is listed FIRST, and still the one removed.
    const { results, merges } = mergeRuns([open(line(0, 0, 40, 0)), ring(...rect(0, 0, 40, 20))], NEAR);
    expect(results[0]).toEqual({ kind: "cut", chains: [] });
    expect(results[1]).toEqual({ kind: "same" });
    expect(merges[0].length).toBeCloseTo(40, 12);
  });

  it("a line running past an outline's corner keeps the part past it, from the corner exactly", () => {
    const { results } = mergeRuns([ring(...rect(0, 0, 40, 20)), open(line(10, 0, 60, 0))], NEAR);
    const r = results[1];
    if (r.kind !== "cut") throw new Error(r.kind);
    expect(r.chains).toEqual([[line(40, 0, 60, 0)]]);
  });

  it("a circle drawn twice (two half-arc rings) is one circle", () => {
    const c = { x: 0, y: 0 };
    const circle = (): Run => ring(arc(c, 5, 0, Math.PI), arc(c, 5, Math.PI, Math.PI));
    const { results, merges } = mergeRuns([circle(), circle()], NEAR);
    expect(results[1]).toEqual({ kind: "removed" });
    expect(merges[0].length).toBeCloseTo(10 * Math.PI, 12);
  });

  it("⚠ lengths are the span's own: a quarter arc removed reports a quarter circumference", () => {
    const q = arc({ x: 0, y: 0 }, 2, 0, Math.PI / 2);
    const { merges } = mergeRuns([open(q), open(q)], NEAR);
    expect(merges[0].length).toBeCloseTo(len(q), 12);
    expect(merges[0].length).toBeCloseTo(Math.PI, 12);
  });
});
