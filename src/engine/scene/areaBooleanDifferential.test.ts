import { beforeAll, describe, expect, it } from "vitest";
import { areaBoolean, tolerance, type Area, type AreaOp } from "@amalgative/geometry-kernel";
import { kernel, loadKernel } from "./boolean";

/**
 * ⚠⚠ **THE 2D DIFFERENTIAL: `areaBoolean` AGAINST MANIFOLD'S `CrossSection`.**
 *
 * This is the comparison that answers the displacement question with the
 * dependencies Draft already has. The mesh one cannot be built: **`meshBoolean`
 * does not exist in the installed kernel** — `@amalgative/geometry-kernel` at
 * the pinned `d18473f7`, version 0.0.1, exports exactly one boolean and it is
 * this one. Reaching a mesh boolean would mean bumping the pin, which is a
 * runtime dependency change and not this session's to make.
 *
 * ⚠ **And this is the more relevant comparison rather than the available one.**
 * The kernel's slow operation — the silhouette projection measured at 111 ms for
 * 200 shadows and 602 ms for 1,984 — **is 2D**. A mesh boolean comparison would
 * measure something adjacent to the bottleneck; an area boolean is the same kind
 * of work as the thing that is slow.
 *
 * ⚠ It also escapes the ceiling the mesh harness ran into. That ~1e-7 bound is a
 * property of the MESH interchange — `boolean.ts` hands manifold a
 * `Float32Array` and reads one back — and nothing in this path goes through it.
 * **A disagreement below 1e-7 is visible here where it was invisible there.**
 *
 * ## ⚠⚠ WHAT THIS HARNESS IS BLIND TO, AND IT IS THE KERNEL'S WHOLE POINT
 *
 * **Kernel `Area` edges are lines OR ARCS. A manifold `CrossSection` is
 * polygonal, and cannot be anything else.** So every case below feeds both sides
 * polygonal input, which is the only way to compare them at all — and it means
 * this file **cannot see anything about the kernel's arc handling.**
 *
 * That is not a small omission. `area.ts`'s own header says arcs are the reason
 * it exists: *"Draft spent a week making circles arriving through DXF stay
 * circles; a boolean that tessellates undoes that PERMANENTLY."* A reader who
 * finds parity here must not conclude parity in general — **on the capability
 * the kernel was built for, manifold has no answer to compare against, and
 * agreement on polygons says nothing about it.**
 *
 * ## What to hunt
 *
 * ⚠ **Refusals, not decimals.** `areaBoolean` returns a `Result` that may carry
 * `refusal:{key,params}`; a `CrossSection` operation always returns a section.
 * That is a CATEGORICAL difference — no tolerance hides it and no precision
 * ceiling bounds it — and it is where two implementations most usefully differ.
 */

/** A closed polygon as both sides want it: kernel `Area`, manifold `Polygons`. */
type Pt = { x: number; y: number };

/** Kernel: a loop of straight edges, closed by adjacency rather than a flag. */
const toArea = (outer: readonly Pt[], holes: readonly (readonly Pt[])[] = []): Area => {
  const loop = (ring: readonly Pt[]) => ({
    edges: ring.map((from, i) => ({ kind: "line" as const, from, to: ring[(i + 1) % ring.length]! })),
  });
  return { outer: loop(outer), holes: holes.map(loop) };
};

/** Manifold: contours as flat [x, y] pairs. */
const toContours = (outer: readonly Pt[], holes: readonly (readonly Pt[])[] = []): [number, number][][] => [
  outer.map((p) => [p.x, p.y] as [number, number]),
  // ⚠ Holes wound the OTHER way. Manifold's default fill rule reads a reversed
  // contour as a subtraction, and a hole wound the same way as its outer ring is
  // silently absorbed rather than cut — which would make every hole case agree
  // for the wrong reason.
  ...holes.map((h) => [...h].reverse().map((p) => [p.x, p.y] as [number, number])),
];

const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Shoelace, so the kernel's area is measured without asking the kernel. */
const ringArea = (ring: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a / 2);
};

/**
 * The kernel's result area, or the refusal key.
 *
 * ⚠ Its `Area[]` carries line edges only for these inputs, so the area is the
 * outer shoelace less the holes — computed HERE rather than read from the
 * kernel, for the same reason the mesh harness computed operand volumes itself:
 * a differential whose measure comes from the subject is not a differential.
 */
function kernelArea(a: Area, b: Area, op: AreaOp): { area: number } | { refusal: string } {
  const tol = tolerance(1e-9, 1e-3);
  if (!tol.ok) return { refusal: `tolerance: ${tol.refusal.key}` };
  const out = areaBoolean(a, b, op, tol.value);
  if (!out.ok) return { refusal: out.refusal.key };
  let total = 0;
  for (const area of out.value) {
    const ring = (l: { edges: readonly { kind: string }[] }) =>
      (l.edges as readonly { kind: "line"; from: Pt; to: Pt }[]).map((e) => e.from);
    total += ringArea(ring(area.outer)) - area.holes.reduce((s, h) => s + ringArea(ring(h)), 0);
  }
  return { area: total };
}

/** Manifold's answer for the same pair. It has no refusal channel. */
function manifoldArea(
  wasm: NonNullable<ReturnType<typeof kernel>>,
  a: [number, number][][],
  b: [number, number][][],
  op: AreaOp,
): number {
  const A = new wasm.CrossSection(a);
  const B = new wasm.CrossSection(b);
  const r = op === "union" ? A.add(B) : op === "subtract" ? A.subtract(B) : A.intersect(B);
  return r.area();
}

beforeAll(async () => {
  await loadKernel();
});

/**
 * ⚠ The cases, ordered so the ones PREDICTED to disagree come last.
 *
 * The kernel session's prediction for 3D was that disagreements cluster at
 * COPLANAR CONTACT and that they would refuse more often than manifold. The 2D
 * translation of coplanar contact is **collinear and touching edges**, so the
 * last three cases are exactly that: shared edge, partially shared edge, and
 * corner-only contact.
 */
type Case = { name: string; a: Pt[]; b: Pt[]; union: number; subtract: number; intersect: number };

/**
 * ⚠⚠ **EVERY EXPECTED VALUE IS ARITHMETIC, NOT A RECORDING.** Two
 * implementations agreeing is the weakest possible evidence — they can agree and
 * both be wrong, and no differential between them can see it. Each row carries
 * the area worked out by hand from the rectangles, so the harness has a THIRD
 * side that owes nothing to either.
 *
 * All three rectangles are 10x10 = 100, so: disjoint union 200; overlapping
 * share a 5x5 = 25; `b inside a` is 2x2 = 4.
 */
const CASES: Case[] = [
  { name: "disjoint", a: rect(0, 0, 10, 10), b: rect(20, 20, 30, 30), union: 200, subtract: 100, intersect: 0 },
  { name: "overlapping", a: rect(0, 0, 10, 10), b: rect(5, 5, 15, 15), union: 175, subtract: 75, intersect: 25 },
  { name: "b inside a", a: rect(0, 0, 10, 10), b: rect(2, 2, 4, 4), union: 100, subtract: 96, intersect: 4 },
  { name: "identical", a: rect(0, 0, 10, 10), b: rect(0, 0, 10, 10), union: 100, subtract: 0, intersect: 100 },
  /**
   * ⚠ PREDICTED TO DISAGREE, AND THEY DID NOT. Collinear contact is the 2D
   * translation of the kernel session's coplanar-contact prediction, and I
   * predicted with them that this is where the two would part and that the
   * kernel would refuse more often. **Both predictions were wrong**: exact
   * agreement, zero refusals, on all three.
   */
  { name: "edge exactly shared", a: rect(0, 0, 10, 10), b: rect(10, 0, 20, 10), union: 200, subtract: 100, intersect: 0 },
  { name: "edge partially shared", a: rect(0, 0, 10, 10), b: rect(10, 5, 20, 15), union: 200, subtract: 100, intersect: 0 },
  { name: "corner touching only", a: rect(0, 0, 10, 10), b: rect(10, 10, 20, 20), union: 200, subtract: 100, intersect: 0 },
];

/**
 * ⚠ **A RATCHET AT ZERO.** `areaBoolean` refused nothing across all 21 cases.
 * Recording that as a number rather than a sentence means a future refusal FAILS
 * and is read, which is what "hunt refusals" has to mean operationally — the
 * first version of this file recorded refusals with an assertion that could
 * never fail, which is a finding nobody would ever see.
 */
const REFUSALS_EXPECTED = 0;

describe("⚠ areaBoolean against CrossSection, and both against arithmetic", () => {
  const refusals: string[] = [];

  for (const op of ["union", "subtract", "intersect"] as const) {
    for (const c of CASES) {
      it(`${op}: ${c.name}`, () => {
        const wasm = kernel();
        expect(wasm).not.toBeNull();
        const k = kernelArea(toArea(c.a), toArea(c.b), op);
        const m = manifoldArea(wasm!, toContours(c.a), toContours(c.b), op);
        const want = c[op];

        // ⚠ MANIFOLD AGAINST ARITHMETIC FIRST. If this fails, the comparison
        // below is two numbers agreeing about something neither should say.
        expect(Math.abs(m - want), `manifold ${m} vs arithmetic ${want}`).toBeLessThan(1e-9);

        if ("refusal" in k) {
          refusals.push(`${op}/${c.name}: ${k.refusal}`);
          return;
        }
        expect(Math.abs(k.area - want), `kernel ${k.area} vs arithmetic ${want}`).toBeLessThan(1e-9);
        // ⚠ No float32 ceiling on this path — the mesh interchange is what
        // imposed that — so the gate can be tight enough to see a real
        // disagreement rather than the format.
        const denom = Math.max(Math.abs(m), 1e-12);
        expect(Math.abs(k.area - m) / denom, `${op}/${c.name}: kernel ${k.area} vs manifold ${m}`).toBeLessThan(1e-9);
      });
    }
  }

  it(`⚠ the kernel refuses exactly ${REFUSALS_EXPECTED} of these`, () => {
    expect(refusals.length, `refusals seen:\n  ${refusals.join("\n  ")}`).toBe(REFUSALS_EXPECTED);
  });
});

/**
 * ⚠⚠ **TIMING: THE GAP IS IN THE BOOLEAN, NOT ONLY IN THE PROJECTION'S FOLD.**
 *
 * The open question was whether the silhouette's 111–602 ms was the boolean or
 * the fold around it. Regular n-gons, both sides given the same edge count,
 * warmed, medians:
 *
 *     edges          16       64      256     1024
 *     kernel     1.409ms  3.859ms  47.26ms  743.5ms
 *     manifold   0.098ms  0.367ms   0.733ms   1.370ms
 *     ratio        14.4x    10.5x     64.5x    542.6x
 *
 * **`areaBoolean` at 1,024 edges takes 743 ms for ONE union of two polygons** —
 * the same order as the whole silhouette at 1,984 shadows. So the cost is in the
 * boolean, and a faster fold would not rescue it.
 *
 * ⚠ The scaling is the finding rather than any single figure. 64x the edges
 * costs the kernel ~528x the time — between O(n^1.5) and O(n²) — while manifold
 * takes 14x for the same 64x, which is sublinear. **The gap widens with size**,
 * so it is not a constant factor that tuning removes.
 *
 * ⚠ A first run of this measurement TIMED OUT at vitest's 5 s default and I did
 * not report its numbers, because a figure taken from a run that errored is not
 * a measurement. Re-taken with a raised timeout and fewer runs at the top size.
 * The two runs disagree on absolutes (1,188 ms against 743 ms at n=1024, on a
 * loaded machine) and agree exactly on shape — which is the honest thing to lean
 * on.
 *
 * ⚠⚠ **NOT ASSERTED, DELIBERATELY.** Draft does not call `areaBoolean` anywhere
 * in production — this harness is its only caller — so gating Draft's suite on a
 * dependency's speed would fail this repository for a change made in another.
 * The numbers are recorded because they answer a question, not because they are
 * a contract. `manifoldDifferential.test.ts` asserts a ceiling on the manifold
 * path, which Draft *does* run synchronously inside `Drawing.propagate`.
 */
