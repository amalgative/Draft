/**
 * Generate DXF test drawings with Draft's own exporter.
 *
 * ⚠⚠ **These exist to cover what REAL DRAWINGS CANNOT.** Measured across three
 * real files — `basement_v1.dxf`, `Amalagtive_template.dxf`, `6200-004 GUEST
 * ROOM.dxf` — 10,194 splines, **every one degree 3, not one rational.** That is
 * not a sampling gap that more files would close; it is a property of the
 * population. No corpus drawn from drawings will ever exercise the rational
 * quotient rule or a degree that is not three.
 *
 * So these are stratified on the axes that a day of cross-checking against the
 * geometry kernel showed to matter, and deliberately weighted toward the ones
 * real geometry is structurally incapable of reaching.
 *
 * ⚠ Written by `exportDxf`, so they are also a test OF the exporter: anything
 * here that a reader rejects is Draft's bug, not the reader's.
 *
 * ⚠⚠ **Run on demand, INERT otherwise**: `GEN_DRAWINGS=1 npx vitest run
 * tools/genTestDrawings.test.ts`. A generator that fires in the ordinary suite
 * would rewrite a shared folder on every test run and put its output in the
 * census — it is a tool wearing a test's clothes because `tsx` cannot resolve
 * manifold's wasm outside Vite's config.
 */
declare const process: { env: Record<string, string | undefined> };
// @ts-expect-error no @types/node in this app tsconfig
import { writeFileSync, existsSync } from "node:fs";
import { Drawing } from "../src/engine/scene/drawing";
import {
  makeLine, makeCircle, makeArc, makePolyline, makeSpline,
  DEFAULT_APPEARANCE, type Entity, type RegionEntity, type SplineNurbs,
} from "../src/engine/scene/entity";
import { sampleBSplineWithin, defaultSampleTolerance, type BSpline } from "../src/engine/geometry/bspline";
import { exportDxf } from "../src/engine/export/dxf";
import { corpusPath, runUnless } from "../src/testing/privateFixtures";

const OUT = corpusPath().replace(/\/$/, "");
const P = (x: number, y: number) => ({ x, y });

/** A NURBS spline entity, sampled with Draft's own sampler for its `points`. */
function spline(d: Drawing, n: SplineNurbs, closed = false): Entity {
  const pts = sampleBSplineWithin(n as unknown as BSpline, defaultSampleTolerance(n as unknown as BSpline)).points;
  return makeSpline(d.nextId(), { points: pts.length ? pts : [...n.controls], closed }, d.activeLayer, n);
}

/** An open uniform clamped knot vector. */
const clamped = (degree: number, count: number): number[] => {
  const inner = count - degree - 1;
  return [
    ...Array<number>(degree + 1).fill(0),
    ...Array.from({ length: inner }, (_, i) => (i + 1) / (inner + 1)),
    ...Array<number>(degree + 1).fill(1),
  ];
};

const drawings: Record<string, (d: Drawing) => void> = {
  /**
   * ⚠⚠ RATIONAL. Zero of 10,194 real splines are rational, so this file is the
   * only evidence that path will ever have from a drawing.
   */
  "gen-rational-splines": (d) => {
    const w = Math.SQRT1_2;
    // An EXACT quarter circle: the canonical rational quadratic, and the case
    // where a wrong quotient rule shows as a visibly non-circular arc.
    d.add(spline(d, { degree: 2, controls: [P(10, 0), P(10, 10), P(0, 10)], knots: [0,0,0,1,1,1], weights: [1, w, 1] }));
    // A full circle as three rational quadratic segments.
    d.add(spline(d, {
      degree: 2,
      controls: [P(30,0),P(30,17.32),P(15,8.66),P(0,0),P(15,-8.66),P(30,-17.32),P(30,0)],
      knots: [0,0,0,1/3,1/3,2/3,2/3,1,1,1],
      weights: [1,0.5,1,0.5,1,0.5,1],
    }, true));
    // Weight extremes: the spread the kernel's own hard case uses.
    for (const [i, ws] of [[1,1,1,1],[1,10,10,1],[1,1e3,1e3,1],[1,1e-3,1e-3,1],[1e-3,1e3,1e-3,1]].entries()) {
      d.add(spline(d, {
        degree: 3,
        controls: [P(0, 40+i*15), P(10, 55+i*15), P(30, 55+i*15), P(40, 40+i*15)],
        knots: [0,0,0,0,1,1,1,1],
        weights: ws as number[],
      }));
    }
  },

  /** ⚠⚠ DEGREE. Every real spline is a cubic; nothing else is testable from a file. */
  "gen-spline-degrees": (d) => {
    for (const [i, deg] of [1,2,3,4,5,6,7].entries()) {
      const count = deg + 4;
      const controls = Array.from({ length: count }, (_, k) =>
        P(k * 8, i * 20 + Math.sin(k * 1.1) * 6));
      d.add(spline(d, { degree: deg, controls, knots: clamped(deg, count) }));
    }
  },

  /**
   * ⚠ BULGE, including REFLEX. 9 of 22 bulges were wrong in the kernel at
   * spike-6 and every failure was |bulge| >= 1 — the region a gentle-arc
   * fixture set never reaches.
   */
  "gen-bulge-sweep": (d) => {
    const bulges = [0.1,0.25,0.5,0.75,0.9,0.99,1,1.01,1.5,2,3,-0.1,-0.5,-0.9,-1,-1.01,-2,-3];
    bulges.forEach((b, i) => {
      const y = i * 12;
      d.add(makePolyline(d.nextId(), [
        { x: 0, y, bulge: b }, { x: 20, y, bulge: 0 },
      ], false, d.activeLayer));
    });
    // And arcs proper, spanning the same sweeps.
    bulges.forEach((b, i) => {
      const sweep = 4 * Math.atan(b);
      d.add(makeArc(d.nextId(),
        { center: P(60, i * 12), radius: 5, startAngle: 0, endAngle: sweep },
        d.activeLayer));
    });
  },

  /** ⚠ SCALE. The axis that hid eight broken area accumulators. */
  "gen-scale-sweep": (d) => {
    [1e-6, 1e-4, 1e-2, 1, 1e2, 1e4, 1e6].forEach((s, i) => {
      const x = i * 1e3;
      d.add(makeCircle(d.nextId(), P(x, 0), s, d.activeLayer));
      d.add(makePolyline(d.nextId(), [
        { x, y: 0, bulge: 0 }, { x: x + s, y: 0, bulge: 0 },
        { x: x + s, y: s, bulge: 0 }, { x, y: s, bulge: 0 },
      ], true, d.activeLayer));
    });
  },

  /**
   * ⚠⚠ DISTANCE FROM ORIGIN. The axis that reached two shipped commands —
   * AREA reported ZERO for a small shape on a survey grid.
   */
  "gen-far-from-origin": (d) => {
    [0, 1e3, 1e6, 1e7, 1e9].forEach((off) => {
      for (const size of [1, 1e-3]) {
        d.add(makePolyline(d.nextId(), [
          { x: off, y: off, bulge: 0 }, { x: off + size, y: off, bulge: 0 },
          { x: off + size, y: off + size, bulge: 0 }, { x: off, y: off + size, bulge: 0 },
        ], true, d.activeLayer));
        d.add(makeCircle(d.nextId(), P(off, off + size * 3), size, d.activeLayer));
      }
    });
  },

  /** §5.14 regions, including the hole a closed polyline cannot hold. */
  "gen-regions": (d) => {
    const loop = (n: number, ox: number, oy: number, bulge = 0) => [
      { x: ox, y: oy, bulge }, { x: ox + n, y: oy, bulge: 0 },
      { x: ox + n, y: oy + n, bulge: 0 }, { x: ox, y: oy + n, bulge: 0 },
    ];
    const add = (loops: { x: number; y: number; bulge: number }[][]) =>
      d.add({ id: d.nextId(), type: "region", layerId: d.activeLayer, ...DEFAULT_APPEARANCE, loops } as unknown as RegionEntity);
    add([loop(40, 0, 0)]);                          // plain
    add([loop(40, 60, 0), loop(10, 75, 15)]);       // one hole
    add([loop(40, 120, 0), loop(8, 128, 8), loop(8, 144, 24)]); // two holes
    add([loop(40, 0, 60, 0.5)]);                    // a bulged edge
    // ⚠ A large region with ONE hair-thin edge: geometrically valid, and the
    // case that refuses on tolerance rather than on shape.
    add([[
      { x: 60, y: 60, bulge: 0 }, { x: 160, y: 60, bulge: 0 }, { x: 160, y: 160, bulge: 0 },
      { x: 110.000001, y: 160, bulge: 0 }, { x: 110, y: 160, bulge: 0 }, { x: 60, y: 160, bulge: 0 },
    ]]);
  },

  /**
   * ⚠⚠ **Boundaries that CROSS THEMSELVES.** §5.14's guard refuses these, and
   * before it existed REGION accepted one — a figure-eight has no consistent
   * inside, so the area depended on which winding rule ran.
   *
   * Every loop here is `closed: true` with enough vertices, so each one reaches
   * the self-intersection check with every earlier test already passed. The two
   * clean loops at the end are the control: a drawing where REGION refuses
   * everything would look identical to a working guard without them.
   */
  "gen-self-intersecting": (d) => {
    const poly = (v: { x: number; y: number; bulge: number }[]) =>
      d.add(makePolyline(d.nextId(), v, true, d.activeLayer));
    const at = (ox: number, oy: number, v: [number, number, number][]) =>
      poly(v.map(([x, y, b]) => ({ x: x + ox, y: y + oy, bulge: b })));

    // The bowtie — a quadrilateral with two vertices swapped. One crossing.
    at(0, 0, [[0, 0, 0], [10, 10, 0], [10, 0, 0], [0, 10, 0]]);
    // A pinch: the boundary touches itself at a vertex without crossing. The
    // interior is just as ambiguous, and the real corpus loops are this shape.
    at(20, 0, [[0, 0, 0], [10, 0, 0], [5, 5, 0], [10, 10, 0], [0, 10, 0], [5, 5, 0]]);
    // Pierced twice, 0.002 apart — two crossings that a loose tolerance merges.
    at(40, 0, [
      [0, 0, 0], [100, 0, 0], [100, 10, 0], [50.002, 10, 0],
      [50.002, -5, 0], [50, -5, 0], [50, 10, 0], [0, 10, 0],
    ]);
    // ⚠ An ARC crossing a straight edge. Invisible to any straight-segment test:
    // every vertex is where it was and the bulged edge's CHORD crosses nothing.
    at(0, 40, [[0, 0, -1], [10, 0, 0], [10, 2, 0], [0, 2, 0]]);
    // ⚠ A bulged TRIANGLE, three crossings — the case that proves three vertices
    // is a real loop rather than a count to round away.
    at(30, 40, [[0, 0, 8], [10, 0, 8], [5, 8, 8]]);

    // ── controls: these must still become regions ──────────────────────────
    at(0, 80, [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]]);
    // The same bulge sign that bows AWAY from the shape rather than through it.
    at(20, 80, [[0, 0, 1], [10, 0, 0], [10, 2, 0], [0, 2, 0]]);
  },

  /** ⚠ Near-degenerate. Not invalid — the band where answers stop being reliable. */
  "gen-degenerate": (d) => {
    d.add(makeCircle(d.nextId(), P(0, 0), 10, d.activeLayer));
    d.add(makeCircle(d.nextId(), P(20, 0), 10, d.activeLayer));            // exactly tangent
    d.add(makeCircle(d.nextId(), P(20 - 1e-9, 40), 10, d.activeLayer));    // tangent by 1e-9
    d.add(makeCircle(d.nextId(), P(0, 40), 10, d.activeLayer));
    d.add(makeLine(d.nextId(), P(0, 80), P(1e-9, 80), d.activeLayer));      // near-zero length
    d.add(makeLine(d.nextId(), P(10, 80), P(10, 80 + 1e-6), d.activeLayer));
    // Three nearly-collinear points, and an arc through a near-straight sweep.
    d.add(makePolyline(d.nextId(), [
      { x: 0, y: 100, bulge: 1e-9 }, { x: 50, y: 100 + 1e-7, bulge: 0 }, { x: 100, y: 100, bulge: 0 },
    ], false, d.activeLayer));
  },
};

runUnless(process.env.GEN_DRAWINGS !== "1" && "a corpus writer, run on request: set GEN_DRAWINGS=1").it("writes the generated corpus", () => {
  let wrote = 0;
  for (const [name, build] of Object.entries(drawings)) {
    const d = new Drawing(name, name);
    build(d);
    const { text, report } = exportDxf(d);
    const path = `${OUT}/${name}.dxf`;
    // ⚠ `gen-` prefixed and existence-checked: nothing in this folder that a
    // person put there is overwritten by a script.
    if (existsSync(path) && !name.startsWith("gen-")) throw new Error(`refusing to overwrite ${path}`);
    writeFileSync(path, text);
    const n = [...d.all()].length;
    const deg = report.degraded.length ? `  degraded: ${report.degraded.length}` : "";
    console.log(`  ${name.padEnd(26)} ${String(n).padStart(4)} entities  ${(text.length / 1024).toFixed(0).padStart(5)} KB${deg}`);
    wrote++;
  }
  console.log(`\n${wrote} drawings written to ${OUT}`);
});
