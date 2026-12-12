import { describe, expect, it } from "vitest";
// ⚠ The same escape hatch, for the same reason, as `rulerCheckSheet.test.ts`:
// this repo has NO `@types/node` and `tsconfig.json` is a DOM config. The day
// somebody adds the types this becomes an unused-directive ERROR and gets
// removed. ⚠⚠ And `npm run build` is the ONLY gate that says so — vitest ran all
// 5018 of these green with this line missing.
// @ts-expect-error no @types/node in this app tsconfig
import { readFileSync } from "node:fs";
import { DXF_SKIP_CAUSES, importDxf } from "./dxfImport";
import { dwgHatchEntity } from "./dwgImport";
import type { DwgHatch, DwgHatchSegment } from "./convert/dwg";
import { describePrivate, extractPath, privateJson } from "../testing/privateFixtures";
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dxf-hatch-real.dxf"), extractPath("dxf-hatch-real.expected.json")];

/**
 * ⚠⚠ **THE GEOMETRIC ORACLE FOR HATCH IMPORT.** `dxfHatchImport.test.ts` checks
 * the STRUCTURE — that every hatch imports and that its loop count matches the
 * file's own `91`. **A hatch covering the wrong region passes every one of those
 * checks**, and shipped doing exactly that: `dxfImport.ts` read a CLOCKWISE arc
 * edge as a swap of group codes 50 and 51 when DXF also stores each angle as its
 * COMPLEMENT, so a 4.8° arc became the 355.2° one going the other way round.
 * Measured on `basement_v1.dxf`: a wall hatch of area 267 imported as 1538,
 * across a bounding box ten times too wide, and 45% of sampled points fell on
 * the wrong side of the boundary. It looked like a hatch.
 *
 * ## What makes this an oracle rather than a restatement
 *
 * The expected loops in `draft-fixtures/dxf-hatch-real.expected.json` were produced by
 * **ezdxf 1.4.4**, an independent implementation, reading the original drawings.
 * Nothing in this repo computed them. That is the same standard the DIMENSION
 * import was held to, where the measurements were checked against the files' own
 * group code 42 — an outside source, not this importer checking its own sums.
 *
 * ## Why a fixture rather than the real files
 *
 * The four hatch records are lifted VERBATIM out of `~/Dev/Test files/CAD/`
 * (`basement_v1.dxf` hatches 0, 2 and 4; `6200-004 GUEST ROOM.dxf` hatch 0) into
 * a 8 KB DXF. ⚠ That DXF was committed until 2026-10-10 and this test never
 * skipped; it is a real drawing's data, so for the open-source release it moved to
 * the private root (`src/testing/privateRoot.ts`) and the test SKIPS without it.
 * ⚠ **The extraction was
 * proven faithful rather than assumed**: ezdxf reading the fixture returns loops
 * IDENTICAL, to nine decimal places, to ezdxf reading the 9 MB and 30 MB
 * originals. Between them they cover the three shapes real drawings use — a
 * polyline path with bulges, an edge path of lines and arcs, and a two-path
 * hatch, which is an island — and their four arc edges are two clockwise and two
 * counter-clockwise in two orientations.
 *
 * ## ⚠ Why the comparison is by REGION and not by vertex
 *
 * Both sides flatten curves to a chord tolerance and neither is the true curve,
 * so vertex lists legitimately differ — 22 points against 26 for the same
 * boundary. What must agree is **which points the hatch covers**, which is the
 * only thing a drafter sees. Area and a sampled point-in-region test both answer
 * that; the vertex counts do not.
 */

const FIXTURE = extractPath("dxf-hatch-real.dxf");

type Pt = { x: number; y: number };
type Expected = { handle: string; pattern: string; loops: [number, number][][] };

// ⚠ Module level runs even when the suites below skip: an absent extract reads as empty here.
const expected = (privateJson("dxf-hatch-real.expected.json") ?? []) as Expected[];

const imported = () => {
  let n = 0;
  return importDxf(readFileSync(FIXTURE, "latin1"), () => `e${++n}`)
    .entities.filter((e) => e.type === "hatch") as unknown as Array<{
      patternName: string;
      loops: Pt[][];
    }>;
};

/** Unsigned shoelace area — the loops' winding is not what is under test. */
const area = (loop: readonly Pt[]) => {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i];
    const q = loop[(i + 1) % loop.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a / 2);
};

const bounds = (pts: readonly Pt[]) => ({
  minX: Math.min(...pts.map((p) => p.x)),
  minY: Math.min(...pts.map((p) => p.y)),
  maxX: Math.max(...pts.map((p) => p.x)),
  maxY: Math.max(...pts.map((p) => p.y)),
});

/**
 * Even-odd crossing over EVERY loop at once, which is what "normal" island mode
 * means: the outer boundary minus the islands inside it.
 */
const covers = (loops: readonly (readonly Pt[])[], x: number, y: number) => {
  let crossings = 0;
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i];
      const q = loop[(i + 1) % loop.length];
      if ((p.y > y) !== (q.y > y) && x < p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x)) crossings++;
    }
  }
  return crossings % 2 === 1;
};

/** Fraction of a 120 × 120 grid over the union of both bounding boxes that agrees. */
const regionAgreement = (a: readonly (readonly Pt[])[], b: readonly (readonly Pt[])[]) => {
  const ab = bounds(a.flat());
  const bb = bounds(b.flat());
  const box = {
    minX: Math.min(ab.minX, bb.minX),
    minY: Math.min(ab.minY, bb.minY),
    maxX: Math.max(ab.maxX, bb.maxX),
    maxY: Math.max(ab.maxY, bb.maxY),
  };
  const N = 120;
  let agree = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = box.minX + ((i + 0.5) / N) * (box.maxX - box.minX);
      const y = box.minY + ((j + 0.5) / N) * (box.maxY - box.minY);
      if (covers(a, x, y) === covers(b, x, y)) agree++;
    }
  }
  return agree / (N * N);
};

describePrivate("DXF hatch import, against an independent implementation", PRIVATE, () => {
  /**
   * ⚠⚠ **THE POPULATION CHECK, FIRST.** Four separate measurement errors in this
   * repo's DXF work came from comparing two lists that were not the same list.
   * The pairing below is by ORDER — the fixture's records are in file order and
   * `importDxf` emits entities in the order it reads them — so if the counts ever
   * disagree, every comparison after it is meaningless and none of them runs.
   */
  it("imports exactly the hatches ezdxf found, in the same order", () => {
    const mine = imported();
    expect(mine.length).toBe(expected.length);
    expect(mine.map((h) => h.loops.length)).toEqual(expected.map((e) => e.loops.length));
    expect(mine.map((h) => h.patternName)).toEqual(expected.map((e) => e.pattern));
  });

  expected.forEach((want, i) => {
    describe(`hatch ${want.handle} (${want.pattern}, ${want.loops.length} loop(s))`, () => {
      const ez = want.loops.map((loop) => loop.map(([x, y]) => ({ x, y })));

      /**
       * ⚠ 1e-4 relative, where the measured disagreement is 9e-6 and comes from
       * the two sides' chord tolerances. The defect this test exists to catch was
       * a factor of SIX, so the threshold has four orders of margin and is still
       * nowhere near able to admit a wrong boundary.
       *
       * ⚠⚠ **And this is the assertion that catches the REVERSAL half**, which
       * the region test below does not — measured, by reverting each half of the
       * fix separately. A boundary that runs one shallow arc backwards crosses
       * itself, which moves the enclosed area by more than 1e-4 while leaving
       * over 99.8% of a 120 × 120 grid on the correct side. Neither assertion
       * subsumes the other and the pair was checked, not assumed.
       */
      it("encloses the same area, loop for loop", () => {
        const got = imported()[i].loops;
        got.forEach((loop, k) => {
          const a = area(loop);
          const b = area(ez[k]);
          expect(Math.abs(a - b) / b).toBeLessThan(1e-4);
        });
      });

      /**
       * ⚠⚠ Area alone can be right while the region is wrong — a boundary
       * reflected about its own centre encloses exactly the same area, and the
       * mirrored plot sink is this repo's standing reminder that a mirror moves
       * neither extent nor centre. It is the REGION a drafter sees.
       *
       * ⚠ Measured teeth: reverting the complement drops this to 0.45 on the two
       * edge-path hatches. It does NOT catch the reversal half — see above.
       */
      it("covers the same region", () => {
        expect(regionAgreement(imported()[i].loops, ez)).toBeGreaterThan(0.998);
      });
    });
  });
});

/** One edge of a boundary path as the generator's `rawPaths` states it. */
type RawEdge =
  | { kind: "line"; a: [number, number]; b: [number, number] }
  | { kind: "arc"; center: [number, number]; radius: number; start: number; end: number; ccw: boolean }
  | {
      kind: "ellipse";
      center: [number, number];
      major: [number, number];
      ratio: number;
      start: number;
      end: number;
      ccw: boolean;
    }
  | {
      kind: "spline";
      degree: number;
      rational: boolean;
      periodic: boolean;
      knots: number[];
      controls: [number, number][];
      weights: number[];
      fitPoints: [number, number][];
      startTangent: [number, number];
      endTangent: [number, number];
    };
type RawPath = { polyline: [number, number, number][]; closed: boolean } | { edges: RawEdge[] };
type Invented = Expected & {
  rawPaths: RawPath[];
  /** By loop index, for the hatches with an ellipse or a spline edge. */
  intendedAreas?: Record<string, number>;
  /** What a reader taking the ANGLES as parameters would enclose — hatches 7 and 8. */
  angleAsParameterArea?: number;
  /**
   * What each MISREADING of a spline edge would enclose, by name — hatches 10 to 14:
   * the control polygon, the knot domain mirrored, the weights dropped, the fit
   * points joined by chords or put on uniform parameters, the end tangents ignored.
   */
  splineMisreadings?: Record<string, number>;
};

const hasCurve = (h: Invented) => edgesOf(h).some((e) => e.kind === "ellipse" || e.kind === "spline");

const edgesOf = (h: Invented): RawEdge[] => h.rawPaths.flatMap((p) => ("edges" in p ? p.edges : []));

/** A §20.4.75 record carrying the generator's raw paths — the fields `dwgHatchEntity` reads. */
const dwgHatchOf = (h: Invented): DwgHatch => ({
  name: h.pattern,
  solidFill: false,
  associative: false,
  gradient: false,
  elevation: 0,
  style: 0,
  patternType: 1,
  angle: 0,
  scale: 1,
  definition: [],
  paths: h.rawPaths.map((p) =>
    "edges" in p
      ? { flag: 0, segments: p.edges as DwgHatchSegment[], polyline: [], closed: false }
      : { flag: 2, segments: [], polyline: p.polyline.map(([x, y, bulge]) => ({ x, y, bulge })), closed: p.closed },
  ),
});

/**
 * ⚠⚠ **THE SAME ORACLE ON AN INVENTED DRAWING — added 2026-10-10**, when the real
 * records above moved to the private root. `tools/ezdxfHatchOracle.py` writes
 * fourteen hatches with ezdxf and reads them back with ezdxf: a polyline path with
 * bulges of both signs, an edge path with a counter-clockwise arc, a clockwise
 * boundary with a deep and a shallow CLOCKWISE arc (the complemented angles of the
 * defect that shipped), an island, and — since 2026-10-18 — five with ELLIPSE
 * edges: a half, a full one as an island, a partial one, a CLOCKWISE partial one on
 * a rotated axis, and one path mixing lines, an arc and an ellipse edge; and five
 * with SPLINE edges: a cubic on lopsided knots, a RATIONAL circle quadrant, one
 * path mixing a spline, lines and an arc, and two stated by FIT POINTS alone, one
 * with end tangents. The generator checks each region's AREA against the shape it
 * meant to draw, so the oracle is not just ezdxf agreeing with whatever came out.
 *
 * ⚠ What it lacks: the reference application. Every byte here is ezdxf's, so a habit
 * of the reference application's own writer — the real records' reason for being — is
 * witnessed only where the root is. No real drawing to hand has an ellipse or a
 * spline edge — measured 2026-10-18 across every DXF and DWG in the private root.
 */
describe("DXF hatch import, against ezdxf, on an invented drawing", () => {
  const INVENTED = "fixtures/ezdxf-hatch-oracle.dxf";
  const want = (
    JSON.parse(readFileSync("fixtures/ezdxf-hatch-oracle.expected.json", "utf8")) as { hatches: Invented[] }
  ).hatches;
  const read = () => {
    let n = 0;
    return importDxf(readFileSync(INVENTED, "latin1"), () => `h${++n}`);
  };
  const mine = () =>
    read().entities.filter((e) => e.type === "hatch") as unknown as Array<{ patternName: string; loops: Pt[][] }>;

  /**
   * ⛔ **THE POPULATION, AND THE REPORT, FIRST.** Until 2026-10-18 this was a PIN:
   * hatch 5's ellipse edge contributed no points, its loop failed the area guard, and
   * four hatches came back where the file holds five.
   *
   * ⚠⚠ **And the pin's own report check was VACUOUS.** It asserted
   * `Object.keys(report.unsupported).length` was 0 — and `unsupported` is a `Map`,
   * whose `Object.keys` is ALWAYS empty. Measured on the old reader: the map held
   * `HATCH: 1`, so the drafter WAS told "Not imported: HATCH" — wrongly, as if Draft
   * had no hatches, but told. The silent half was the one nobody had a fixture for:
   * a boundary with enough OTHER edges closed over the gap and imported the wrong
   * region as a success. Hatch 9 is that case. `.size` below, which can fail.
   *
   * ⚠ Hatches 10 to 14 have SPLINE edges, which this reader refused until
   * 2026-10-18 — five more `HATCH` entries in `unsupported` — while the DWG reader
   * took the same edges along their control polygon.
   */
  it("imports all fourteen hatches, in order, and reports nothing lost", () => {
    const got = mine();
    expect(want).toHaveLength(14);
    expect(got).toHaveLength(14);
    expect(got.map((h) => h.loops.length)).toEqual(want.map((e) => e.loops.length));
    expect(got.map((h) => h.patternName)).toEqual(want.map((e) => e.pattern));
    const report = read();
    expect([report.unsupported.size, report.skipped, report.approximated]).toEqual([0, 0, 0]);
  });

  /**
   * ⚠ The fixture's own vacuity check: that it still holds the cases it claims, so a
   * regenerated fixture that lost one cannot pass for having covered it.
   */
  it("holds a full, a partial, a clockwise, a rotated and a mixed ellipse edge", () => {
    const ellipses = want.flatMap((h, i) => edgesOf(h).filter((e) => e.kind === "ellipse").map((e) => ({ i, e })));
    expect(new Set(ellipses.map((x) => x.i))).toEqual(new Set([4, 5, 6, 7, 8]));
    const ell = (pred: (e: Extract<RawEdge, { kind: "ellipse" }>) => boolean) =>
      ellipses.some((x) => x.e.kind === "ellipse" && pred(x.e));
    expect(ell((e) => Math.abs(e.end - e.start) >= 2 * Math.PI - 1e-9), "a full ellipse edge").toBe(true);
    expect(ell((e) => !e.ccw), "a clockwise ellipse edge").toBe(true);
    expect(ell((e) => e.ratio < 1 && e.major[1] !== 0), "a rotated one with ratio < 1").toBe(true);
    expect(new Set(edgesOf(want[8]!).map((e) => e.kind))).toEqual(new Set(["line", "arc", "ellipse"]));
  });

  /**
   * ⚠ The same for the SPLINE edges — and the PARAMETERS they vary, not just the
   * cases: a fixture whose every knot vector is symmetric cannot see a reader that
   * mirrors the knot domain, and one with no weights cannot see weights dropped.
   */
  it("holds a polynomial, a rational, a mixed and two fit-point spline edges, on lopsided knots", () => {
    type Spl = Extract<RawEdge, { kind: "spline" }>;
    const splines = want.flatMap((h, i) =>
      edgesOf(h).filter((e): e is Spl => e.kind === "spline").map((e) => ({ i, e })),
    );
    expect(new Set(splines.map((x) => x.i))).toEqual(new Set([9, 10, 11, 12, 13]));
    const net = splines.filter((x) => x.e.controls.length);
    expect(net.some((x) => !x.e.rational && x.e.degree === 3), "a non-rational cubic").toBe(true);
    expect(
      net.some((x) => x.e.rational && x.e.weights.length === x.e.controls.length && new Set(x.e.weights).size > 1),
      "a rational one with unequal weights",
    ).toBe(true);
    /** Knots that are not their own mirror image over the domain. */
    const lopsided = (e: Spl) => {
      const lo = e.knots[e.degree]!;
      const hi = e.knots[e.knots.length - 1 - e.degree]!;
      return e.knots.some((k, j) => Math.abs(lo + hi - k - e.knots[e.knots.length - 1 - j]!) > 1e-9);
    };
    expect(net.filter((x) => lopsided(x.e)).length, "lopsided knot vectors").toBeGreaterThanOrEqual(2);
    expect(new Set(edgesOf(want[11]!).map((e) => e.kind))).toEqual(new Set(["line", "arc", "spline"]));
    const fit = splines.filter((x) => !x.e.controls.length);
    expect(fit.map((x) => x.i)).toEqual([12, 13]);
    const zero = (v: [number, number]) => v[0] === 0 && v[1] === 0;
    expect(fit.map((x) => zero(x.e.startTangent) || zero(x.e.endTangent))).toEqual([true, false]);
    // ⚠ Unequal chords, or the uniform-parameter misreading would be the same curve.
    const chords = (e: Spl) => e.fitPoints.slice(1).map((p, j) => Math.hypot(p[0] - e.fitPoints[j]![0], p[1] - e.fitPoints[j]![1]));
    expect(Math.max(...chords(fit[0]!.e)) / Math.min(...chords(fit[0]!.e))).toBeGreaterThan(2);
  });

  /**
   * The bound against the INTENDED area: 3e-4 where an ellipse edge is the curve
   * (worst measured 1.34e-4), 1e-4 where a spline is (worst measured 4.7e-5, hatch
   * 14 — Draft's chords at `HATCH_TOL` on a span of about 1200 units).
   */
  const intendedBound = (w: Invented) => (edgesOf(w).some((e) => e.kind === "spline") ? 1e-4 : 3e-4);

  /**
   * ⛔ Each loop within the bound of the area intended — **and every misreading of a
   * spline edge at least TWENTY times the bound away from it**, so the fixture is
   * shown able to tell the curve from each wrong reading rather than assumed to.
   * The closest measured is the knot domain mirrored on hatch 12, 3.2e-3: 32 times
   * the bound, on a spline that is one edge of five.
   */
  const expectIntended = (w: Invented, loops: readonly (readonly Pt[])[]) => {
    const bound = intendedBound(w);
    for (const [k, intended] of Object.entries(w.intendedAreas!)) {
      expect(Math.abs(area(loops[Number(k)]!) - intended) / intended).toBeLessThan(bound);
    }
    for (const [name, wrong] of Object.entries(w.splineMisreadings ?? {})) {
      const intended = w.intendedAreas!["0"]!;
      expect(Math.abs(wrong - intended) / intended, name).toBeGreaterThan(20 * bound);
    }
  };

  want.forEach((w, i) => {
    /**
     * ⚠ 1e-4 against ezdxf where no edge is an ellipse or a spline — the original
     * bound, with the measured disagreement under 9e-5. **5e-4 on the curved hatches,
     * because there ezdxf is the noisier side**: its own loops, flattened at its 0.1,
     * sit up to 1.8e-4 from the analytic area (hatch 5) and 1.4e-4 (hatch 11, the
     * rational quadrant, which ezdxf approximates by cubic Béziers), where Draft's sit
     * within 1.4e-4 and 4.7e-5, and the two differ by up to 2.2e-4. The TIGHT bound
     * on those is the analytic one, in the next test.
     */
    const tol = hasCurve(w) ? 5e-4 : 1e-4;
    it(`hatch ${i + 1} (${w.loops.length} loop(s)) encloses ezdxf's area within ${tol}, loop for loop, and covers its region`, () => {
      const ez = w.loops.map((loop) => loop.map(([x, y]) => ({ x, y })));
      const got = mine()[i]!.loops;
      got.forEach((loop, k) => expect(Math.abs(area(loop) - area(ez[k]!)) / area(ez[k]!)).toBeLessThan(tol));
      expect(regionAgreement(got, ez)).toBeGreaterThan(0.998);
    });
  });

  /**
   * ⛔ **AGAINST THE SHAPE INTENDED, and with the MARGIN asserted.** The generator
   * computes each ellipse hatch's area from geometry — a polar integral for the two
   * elliptic segments, which never converts an angle to a parameter — so this is
   * not ezdxf's reading restated.
   *
   * ⚠ 3e-4, where the worst measured is 1.34e-4 (hatch 7: Draft's chords at
   * `HATCH_TOL` = 0.05 on an 800 × 400 ellipse).
   *
   * ⚠⚠ **The margin is the point of 7 and 8.** Hatch 5 alone could not tell an
   * ANGLE from a PARAMETER — they agree at 0° and 180° — so a reader taking DXF's
   * 50/51 as parameters passed it. Here the parameter misreading encloses an area
   * 41% off (hatch 8) and 181% off (hatch 7) — over a thousand times the bound: a
   * fixture that CAN tell the two readings apart, shown rather than assumed.
   */
  want.forEach((w, i) => {
    if (!w.intendedAreas) return;
    const bound = intendedBound(w);
    it(`hatch ${i + 1} encloses the area intended, within ${bound} — and the fixture can tell the readings apart`, () => {
      expectIntended(w, mine()[i]!.loops);
      if (w.angleAsParameterArea !== undefined) {
        const intended = w.intendedAreas!["0"]!;
        expect(Math.abs(w.angleAsParameterArea - intended) / intended).toBeGreaterThan(0.3);
      }
    });
  });

  /**
   * ⛔⛔ **THE DWG READER ON THE SAME NUMBERS.** `dwgHatchEntity` flattened its own
   * curved edges and IGNORED the clockwise flag — the defect this file was written
   * for, still live on the DWG route; measured on a real drawing read both ways,
   * every hatch with a clockwise arc edge came back wrong. Both readers now call
   * `hatchEdges.ts`.
   *
   * ⚠ `rawPaths` is each boundary as the FILE states it, in radians, clockwise
   * angles still complemented — which is what a §20.4.75 record holds, the DXF
   * being a dump of it. That those are the same numbers is the format's mapping;
   * no real DWG to hand has an ellipse edge, and the clockwise ARC half is checked
   * on a real one in `dwgImport.test.ts`.
   */
  want.forEach((w, i) => {
    const tol = hasCurve(w) ? 5e-4 : 1e-4;
    it(`the DWG route: hatch ${i + 1} encloses ezdxf's area within ${tol} and covers its region`, () => {
      let n = 0;
      const e = dwgHatchEntity(dwgHatchOf(w), "0", () => `d${++n}`) as unknown as { loops: Pt[][] } | null;
      expect(e).not.toBeNull();
      const ez = w.loops.map((loop) => loop.map(([x, y]) => ({ x, y })));
      expect(e!.loops).toHaveLength(ez.length);
      e!.loops.forEach((loop, k) => expect(Math.abs(area(loop) - area(ez[k]!)) / area(ez[k]!)).toBeLessThan(tol));
      expect(regionAgreement(e!.loops, ez)).toBeGreaterThan(0.998);
      if (w.intendedAreas) expectIntended(w, e!.loops);
    });
  });
});

/**
 * Ellipse and spline edges stated by hand, for the cases ezdxf will not write or
 * cannot witness, and the ones that must be REFUSED rather than read.
 */
describe("a hatch ellipse or spline edge, and a boundary edge Draft cannot read", () => {
  type Edge = (string | number)[];
  const hatchOf = (paths: Edge[][]) =>
    ["0", "SECTION", "2", "ENTITIES",
      "0", "HATCH", "8", "0", "2", "SOLID", "70", "1", "91", String(paths.length),
      ...paths.flatMap((edges) => ["92", "1", "93", String(edges.length), ...edges.flat()]),
      "0", "ENDSEC", "0", "EOF"].join("\n");
  const ellipse = (cx: number, cy: number, mx: number, my: number, ratio: number, a0: number, a1: number, ccw: 0 | 1): Edge =>
    ["72", "3", "10", cx, "20", cy, "11", mx, "21", my, "40", ratio, "50", a0, "51", a1, "73", ccw];
  const line = (x0: number, y0: number, x1: number, y1: number): Edge =>
    ["72", "1", "10", x0, "20", y0, "11", x1, "21", y1];
  const run = (text: string) => {
    let n = 0;
    const r = importDxf(text, () => `e${++n}`);
    return { r, hatches: r.entities.filter((x) => x.type === "hatch") as unknown as Array<{ loops: Pt[][] }> };
  };

  /**
   * ⚠ ONE edge and nothing else, both senses: a closed ellipse encloses π·a·b
   * whichever way round it is walked. 400 × 200, so the 0.05 chord tolerance is
   * under 1e-4 of the area.
   */
  it.each([1, 0] as const)("a single FULL ellipse edge (ccw = %i) encloses π·a·b", (ccw) => {
    const { hatches } = run(hatchOf([[ellipse(0, 0, 400, 0, 0.5, 0, 360, ccw)]]));
    expect(hatches).toHaveLength(1);
    expect(Math.abs(area(hatches[0]!.loops[0]!) - Math.PI * 400 * 200) / (Math.PI * 400 * 200)).toBeLessThan(1e-4);
  });

  /**
   * ⚠ A ratio ABOVE 1 is outside DXF's (0, 1] and means the axes are the other way
   * round — the ELLIPSE entity's reader takes it, and so does this. The UPPER half
   * of a 400 × 200 ellipse, stated on a vertical "major" axis of 200 with ratio 2:
   * (400, 0) is then at 270° from that axis and (−400, 0) at 90°. A turn the wrong
   * way puts the half BELOW the line, with the same area — so the sign of y is
   * what is asserted, beside the area.
   */
  it("a ratio above 1 is the same ellipse with its axes swapped", () => {
    const { hatches } = run(hatchOf([[ellipse(0, 0, 0, 200, 2, 270, 90, 1), line(-400, 0, 400, 0)]]));
    expect(hatches).toHaveLength(1);
    const loop = hatches[0]!.loops[0]!;
    expect(Math.abs(area(loop) - (Math.PI * 400 * 200) / 2) / ((Math.PI * 400 * 200) / 2)).toBeLessThan(1e-4);
    expect(Math.min(...loop.map((p) => p.y))).toBeGreaterThan(-1e-6);
    // ⚠ The apex within the chord tolerance, not exactly: the chords need not land on it.
    expect(Math.max(...loop.map((p) => p.y))).toBeGreaterThan(200 - 0.05);
    expect(Math.max(...loop.map((p) => p.y))).toBeLessThan(200 + 1e-9);
  });

  /** A spline edge in DXF groups, each control point followed by its weight when there are weights. */
  const splineEdge = (o: {
    degree: number;
    knots: number[];
    controls: [number, number][];
    weights?: number[];
    rational?: 0 | 1;
    knotCount?: number;
    fit?: [number, number][];
  }): Edge => [
    "72", "4", "94", o.degree, "73", o.rational ?? (o.weights ? 1 : 0), "74", 0,
    "95", o.knotCount ?? o.knots.length, "96", o.controls.length,
    ...o.knots.flatMap((k) => ["40", k]),
    ...o.controls.flatMap(([x, y], j) => ["10", x, "20", y, ...(o.weights?.[j] !== undefined ? ["42", o.weights[j]!] : [])]),
    "97", (o.fit ?? []).length,
    ...(o.fit ?? []).flatMap(([x, y]) => ["11", x, "21", y]),
  ];
  /**
   * Three sides of a square, 1000 on a side, and a cubic Bézier bulging LEFT for
   * the fourth: (0, 1000) → (0, 0) through controls at x = −300. In units of 10 the
   * bulge is x(t) = −90 t (1 − t), y(t) = 100 − 90t − 30t² + 20t³, so it adds
   * ∫ 90 t (1 − t)(90 + 60t − 60t²) dt = 1530 of those: 1,153,000 in all.
   * ⚠ The two misreadings are 1,000,000 (the chord) and 1,210,000 (the control
   * polygon). ⚠ At 1000, not 100: `HATCH_TOL` is ABSOLUTE, and at 100 on a side
   * the chords alone are 1.4e-4 of the area — measured.
   */
  const BULGE = {
    degree: 3,
    knots: [0, 0, 0, 0, 1, 1, 1, 1],
    controls: [[0, 1000], [-300, 700], [-300, 300], [0, 0]] as [number, number][],
  };
  const squareSides = [line(0, 0, 1000, 0), line(1000, 0, 1000, 1000), line(1000, 1000, 0, 1000)];
  const BULGED = 1_153_000;

  /**
   * ⛔⛔ **A SPLINE edge is read as its CURVE.** Before 2026-10-18 this boundary was
   * refused outright — "Not imported: HATCH (1)" — and before THAT it imported as a
   * plain SQUARE, the line edges' points closed with a chord where the spline was.
   *
   * ⚠⚠ **And the spline is the path's LAST edge, followed by what follows one in a
   * real file**: the path's `97` source count and its `330` handle, then the hatch's
   * style, pattern and a SEED POINT — `10/20` again. A walk that ran on to the next
   * `72` would take the seed point for a control point.
   */
  it("a boundary with a SPLINE edge encloses the curve's area — not the chord's, not the control polygon's", () => {
    const text = hatchOf([[...squareSides, splineEdge(BULGE)]]).replace(
      "0\nENDSEC",
      ["97", 1, "330", "1F", "75", 1, "76", 1, "98", 1, "10", 50, "20", 50, "0", "ENDSEC"].join("\n"),
    );
    const { r, hatches } = run(text);
    expect(hatches).toHaveLength(1);
    expect([r.unsupported.size, r.skipped]).toEqual([0, 0]);
    const a = area(hatches[0]!.loops[0]!);
    expect(Math.abs(a - BULGED) / BULGED).toBeLessThan(1e-4);
    // ⚠ The margin: each misreading is over four hundred times the bound away.
    expect(Math.abs(1_000_000 - BULGED) / BULGED).toBeGreaterThan(0.1);
    expect(Math.abs(1_210_000 - BULGED) / BULGED).toBeGreaterThan(0.04);
  });

  it("the DWG route reads the same spline segment to the same area", () => {
    let n = 0;
    const e = dwgHatchEntity({
      name: "SOLID", solidFill: true, associative: false, gradient: false, elevation: 0, style: 0, patternType: 1,
      angle: 0, scale: 1, definition: [],
      paths: [{
        flag: 0, polyline: [], closed: false,
        segments: [
          { kind: "line", a: [0, 0], b: [1000, 0] },
          { kind: "line", a: [1000, 0], b: [1000, 1000] },
          { kind: "line", a: [1000, 1000], b: [0, 1000] },
          { kind: "spline", ...BULGE, rational: false, periodic: false, weights: [], fitPoints: [], startTangent: [0, 0], endTangent: [0, 0] },
        ],
      }],
    }, "0", () => `d${++n}`) as unknown as { loops: Pt[][] } | null;
    expect(e).not.toBeNull();
    expect(Math.abs(area(e!.loops[0]!) - BULGED) / BULGED).toBeLessThan(1e-4);
  });

  /**
   * ⛔ **A spline edge describing no curve refuses the WHOLE hatch, counted as a
   * broken record** — the ellipse edge's rule. Never a chord across the gap, which
   * is the square of the test above: a region, filled, and wrong.
   */
  it.each([
    ["a knot count that disagrees with its 95", { ...BULGE, knotCount: 9 }],
    ["one knot short", { ...BULGE, knots: [0, 0, 0, 0, 1, 1, 1] }],
    ["knots that run backwards", { ...BULGE, knots: [0, 0, 0, 0, 1, 0.5, 1, 1] }],
    ["a ZERO weight", { ...BULGE, weights: [1, 0, 1, 1] }],
    ["a rational edge with no weights", { ...BULGE, rational: 1 as const }],
    ["fit points with one repeated", { ...BULGE, controls: [], knots: [], fit: [[0, 1000], [-200, 500], [-200, 500], [0, 0]] as [number, number][] }],
    ["neither control points nor fit points", { ...BULGE, controls: [], knots: [] }],
  ])("%s refuses the hatch as a broken record", (_, edge) => {
    const { r, hatches } = run(hatchOf([[...squareSides, splineEdge(edge)]]));
    expect(hatches).toHaveLength(0);
    expect([...r.skippedCauses]).toEqual([[DXF_SKIP_CAUSES.brokenRecord, 1]]);
    expect(r.unsupported.size).toBe(0);
  });

  it("the DWG route refuses a broken spline segment too", () => {
    let n = 0;
    const e = dwgHatchEntity({
      name: "SOLID", solidFill: true, associative: false, gradient: false, elevation: 0, style: 0, patternType: 1,
      angle: 0, scale: 1, definition: [],
      paths: [{
        flag: 0, polyline: [], closed: false,
        segments: [
          { kind: "line", a: [0, 0], b: [1000, 0] },
          { kind: "line", a: [1000, 0], b: [1000, 1000] },
          { kind: "line", a: [1000, 1000], b: [0, 1000] },
          {
            kind: "spline", ...BULGE, rational: true, periodic: false, weights: [1, 0, 1, 1],
            fitPoints: [], startTangent: [0, 0], endTangent: [0, 0],
          },
        ],
      }],
    }, "0", () => `d${++n}`);
    expect(e).toBeNull();
  });

  /**
   * ⚠ An edge of a kind NO format defines still refuses the whole hatch, counted
   * under `unsupported` as `HATCH` — the rule a spline edge was held to until it
   * could be read.
   */
  it("an edge of an undefined kind is refused and counted, never closed over the gap", () => {
    const { r, hatches } = run(hatchOf([[...squareSides, ["72", "5", "10", 0, "20", 1000, "11", 0, "21", 0]]]));
    expect(hatches).toHaveLength(0);
    expect([...r.unsupported]).toEqual([["HATCH", 1]]);
    expect(r.skipped).toBe(0);
  });

  /**
   * ⚠⚠ **A PERIODIC spline edge — unclamped knots, a wrapped control net — as a
   * closed island on its own.** ezdxf cannot witness this one: it starts the path at
   * `spline.point(0)` and approximates over the WHOLE knot vector, outside the
   * curve's domain, so on this net it encloses 1078.8 units² of nonsense. The
   * witness here is the textbook conversion of a uniform cubic B-spline span to
   * Bézier form, `(P₀ + 4P₁ + P₂)/6, (2P₁ + P₂)/3, (P₁ + 2P₂)/3, (P₁ + 4P₂ + P₃)/6`,
   * which never runs de Boor.
   */
  it("a periodic spline edge closes on itself and encloses its Bézier conversion's area", () => {
    const base: [number, number][] = [[0, 0], [1000, -200], [1600, 500], [1100, 1200], [200, 1100], [-400, 500]];
    const controls = [...base, ...base.slice(0, 3)];
    const knots = controls.map((_, j) => j).concat([controls.length, controls.length + 1, controls.length + 2, controls.length + 3]);
    const edge = [...splineEdge({ degree: 3, knots, controls })];
    edge[7] = 1; // 74: periodic
    const { hatches } = run(hatchOf([[edge]]));
    expect(hatches).toHaveLength(1);
    const loop = hatches[0]!.loops[0]!;
    const [first, last] = [loop[0]!, loop[loop.length - 1]!];
    expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(1e-9);

    const witness: Pt[] = [];
    for (let j = 0; j < base.length; j++) {
      const [p0, p1, p2, p3] = [0, 1, 2, 3].map((d) => base[(j + d) % base.length]!);
      const mix = (w: number[]) => ({
        x: w[0]! * p0![0] + w[1]! * p1![0] + w[2]! * p2![0] + w[3]! * p3![0],
        y: w[0]! * p0![1] + w[1]! * p1![1] + w[2]! * p2![1] + w[3]! * p3![1],
      });
      const b = [mix([1 / 6, 4 / 6, 1 / 6, 0]), mix([0, 2 / 3, 1 / 3, 0]), mix([0, 1 / 3, 2 / 3, 0]), mix([0, 1 / 6, 4 / 6, 1 / 6])];
      for (let k = 0; k < 2000; k++) {
        const t = k / 2000;
        const s = 1 - t;
        const c = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
        witness.push({ x: c.reduce((v, ck, m) => v + ck * b[m]!.x, 0), y: c.reduce((v, ck, m) => v + ck * b[m]!.y, 0) });
      }
    }
    expect(Math.abs(area(loop) - area(witness)) / area(witness)).toBeLessThan(1e-4);
    // ⚠ The margin: the wrapped control polygon, the old DWG reading, is far off.
    const polygon = base.map(([x, y]) => ({ x, y }));
    expect(Math.abs(area(polygon) - area(witness)) / area(witness)).toBeGreaterThan(0.1);
  });

  /**
   * ⚠ An ellipse edge that describes no ellipse — ratio 0 — is a BROKEN record, not
   * a type Draft lacks: counted under `brokenRecord`, and the hatch is not imported
   * with that side missing.
   */
  it("an ellipse edge with no minor axis is a broken record, counted", () => {
    const { r, hatches } = run(hatchOf([[ellipse(0, 0, 400, 0, 0, 0, 180, 1), line(-400, 0, 400, 0)]]));
    expect(hatches).toHaveLength(0);
    expect([...r.skippedCauses]).toEqual([[DXF_SKIP_CAUSES.brokenRecord, 1]]);
    expect(r.unsupported.size).toBe(0);
  });
});

/**
 * The rule stated on its own, so a failure above has something to read.
 *
 * ⚠ **The angles are complemented AND swapped**, not one or the other: DXF
 * writes a clockwise arc's `50`/`51` as `360 − end` and `360 − start`. And the
 * flattened run is then REVERSED, because the un-complemented arc sweeps from the
 * edge's end to its start — appending it forwards leaves the boundary crossing
 * itself at that edge, which closes and fills and looks almost right.
 */
describe("a clockwise hatch arc edge", () => {
  /**
   * ⚠ ONE edge and nothing else, so every point in the loop belongs to the arc.
   * The first version closed the quarter-turn with two line edges and then
   * asserted about the loop's extent — which the closing lines set, not the arc.
   */
  const hatchWithArc = (ccw: 0 | 1) =>
    ["0", "SECTION", "2", "ENTITIES",
      "0", "HATCH", "8", "0", "2", "SOLID", "70", "1", "91", "1",
      "92", "1", "93", "1",
      // A quarter-turn of radius 10 about the origin, stated 0°..90°.
      "72", "2", "10", "0", "20", "0", "40", "10", "50", "0", "51", "90", "73", String(ccw),
      "0", "ENDSEC", "0", "EOF"].join("\n");

  const loopOf = (ccw: 0 | 1) => {
    let n = 0;
    const e = importDxf(hatchWithArc(ccw), () => `e${++n}`).entities
      .filter((x) => x.type === "hatch") as unknown as Array<{ loops: Pt[][] }>;
    return e[0].loops[0];
  };

  it("sweeps 0°..90° when the flag says counter-clockwise", () => {
    const pts = loopOf(1);
    // Every point of a 0..90 arc of radius 10 is in the FIRST quadrant.
    expect(pts.every((p) => p.x >= -1e-9 && p.y >= -1e-9)).toBe(true);
    expect(pts[0]).toEqual({ x: expect.closeTo(10, 6), y: expect.closeTo(0, 6) });
    expect(pts[pts.length - 1]).toEqual({ x: expect.closeTo(0, 6), y: expect.closeTo(10, 6) });
  });

  /**
   * ⚠⚠ 0°..90° complemented is 270°..360° — the FOURTH quadrant, and nothing in
   * the file says so in those words. Reading the flag as a bare swap gives
   * 90°..0°, which sweeps 270° the long way round and puts ink in all four
   * quadrants. That is the shipped defect, in nine group codes.
   */
  it("sweeps 270°..360° when the flag says clockwise", () => {
    const pts = loopOf(0);
    expect(pts.every((p) => p.x >= -1e-9 && p.y <= 1e-9)).toBe(true);
    expect(Math.min(...pts.map((p) => p.y))).toBeCloseTo(-10, 6);
    /**
     * ⚠ And the run RUNS THE OTHER WAY. The traversal starts at the angle the
     * file states as the start (0°, measured clockwise) and ends at its end
     * (90° clockwise = −90°), which is the reverse of the complemented CCW
     * sweep — so the run has to be flipped before it joins the boundary.
     */
    expect(pts[0]).toEqual({ x: expect.closeTo(10, 6), y: expect.closeTo(0, 6) });
    expect(pts[pts.length - 1]).toEqual({ x: expect.closeTo(0, 6), y: expect.closeTo(-10, 6) });
  });
});
