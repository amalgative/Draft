import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { corpusPath, describePrivate, extractPath, JOB, realName, runUnless } from "../src/testing/privateFixtures";

/**
 * Extract closed loops from REAL drawings, for the geometry kernel's T7 oracle.
 *
 * ⚠⚠ **T7's area booleans have never seen geometry a person drew.** Every area
 * fixture in that repository is hand-written or generated from the reference
 * kernel — and a day
 * of cross-checking landed almost entirely on FIXTURES rather than on code, so a
 * tier whose evidence is entirely of its author's own invention is the largest
 * remaining gap.
 *
 * ⚠ Stratified by EDGE-LENGTH RATIO within a loop and by ASPECT, never by size
 * and never by stride. Those are the axes where a real population varies and a
 * hand-written one does not — and a stride through a uniform population returns
 * a uniform sample however long it is.
 *
 * ⚠ Identifying values kept UNROUNDED. Rounding is what turned seventeen knot
 * domains into thirteen, and it collapses exactly the near-equal cases a
 * tolerance bug lives in.
 *
 * `EXTRACT_LOOPS=1 npx vitest run tools/extractRealLoops.test.ts`
 */
declare const process: { env: Record<string, string | undefined> };

/** The three real DXFs, under the private root's `CAD/` — see `src/testing/privateRoot.ts`. */
const FILES = ["basement_v1.dxf", "Amalagtive_template.dxf", `${JOB}.dxf`];

type V = [number, number, number]; // x, y, bulge
type Loop = { closed: boolean; v: V[] };

function pairs(text: string): [number, string][] {
  const t = text.replace(/\r\n/g, "\n").split("\n");
  const out: [number, string][] = [];
  for (let i = 0; i + 1 < t.length; i += 2) {
    const c = t[i]!.trim();
    if (/^-?\d+$/.test(c)) out.push([Number(c), t[i + 1]!]);
  }
  return out;
}

/** Closed LWPOLYLINEs, and HATCH boundary paths — the two sources of a real loop. */
/**
 * ⚠⚠ **A BOUNDARY PATH IS ONE OF TWO COMPLETELY DIFFERENT THINGS**, and reading
 * both as a vertex list is what this function did until 2026-09-05.
 *
 * Group 92 bit 2 decides it. A POLYLINE path is a vertex list and group 93 is a
 * VERTEX count, so taking each 10/20 is right. An EDGE path is a list of EDGES
 * and group 93 is an EDGE count — and an edge's 10/20 means whatever its own
 * group 72 says it means. For an ARC edge (72 = 2) it is the CENTRE.
 *
 * So the old reader put an arc's centre into the boundary as though it were a
 * vertex, and dropped the arc. Measured against ezdxf on the four real hatch
 * records in `draft-fixtures/dxf-hatch-real.dxf`: two loops came out 6.53% and 7.13%
 * small, and **nothing caught it** — `strayVertex` looks for an edge dwarfing
 * the median by 50x, and a fillet's centre sits beside the corner it rounds. The
 * loop closes, is simple, has a plausible area and passes all four of T7's
 * invariants. Only comparing against an independent implementation of the SAME
 * drawing finds this class, which is the second time this corpus has taught it.
 *
 * ⚠ 85 of the 232 boundary paths in the three drawings are edge paths carrying
 * at least one arc, so this was not an edge case.
 */
const TAU = Math.PI * 2;
const RADIANS = Math.PI / 180;

/**
 * The vertices ONE edge contributes, in the bulge form group 42 already uses.
 *
 * ⚠⚠ **The angle convention is taken from `src/io/dxfImport.ts`, not re-derived
 * from the specification**, because that reader is validated against ezdxf to
 * 0.00% on every loop of the fixture and this one is not. Re-deriving it is how
 * the importer got it wrong the first time: **a CLOCKWISE arc edge states
 * COMPLEMENTARY angles** — DXF writes each as `360 − angle` AND swaps the pair,
 * so undoing the swap alone turns a 4.8° arc into the 355.2° one going the other
 * way. The traversed sweep is `(a1 − a0) mod 2π` in BOTH directions; only the
 * start angle and the sign differ.
 */
function arcVertices(g: Record<number, number>): V[] {
  const cx = g[10] ?? 0, cy = g[20] ?? 0, r = g[40] ?? 0;
  const a0 = (g[50] ?? 0) * RADIANS, a1 = (g[51] ?? 0) * RADIANS;
  const ccw = (g[73] ?? 1) !== 0;
  const dir = ccw ? 1 : -1;
  const start = ccw ? a0 : TAU - a0;
  const at = (ang: number): [number, number] => [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];

  let sweep = ((a1 - a0) % TAU + TAU) % TAU;
  // A start and end angle that agree mean the whole circle, not a zero arc.
  if (sweep < 1e-12) sweep = TAU;

  /**
   * ⚠ **A FULL CIRCLE IS THE ONE CASE THAT MUST BECOME TWO VERTICES**, and it is
   * not a choice. Bulge is `tan(θ/4)`, which is infinite at 360° — no single
   * bulge can express a closed circle. Two semicircles of bulge ±1 is what DXF
   * ITSELF writes for a circular LWPOLYLINE, so this is the format's own
   * convention rather than a midpoint of our invention. **5 of the 274 arc edges
   * across the three drawings are full circles** (ezdxf 1.4.4, agreeing with this
   * reader on the count of arc edges exactly).
   */
  if (sweep >= TAU - 1e-12) {
    return [
      [...at(start), dir] as V,
      [...at(start + dir * Math.PI), dir] as V,
    ];
  }

  /**
   * ⚠⚠ **EVERYTHING ELSE IS ONE BULGE, INCLUDING AN ARC PAST 180° WHERE |b| > 1.**
   * Splitting such an arc at a midpoint was considered and refused: the corpus's
   * job is to BE the drawing, and an invented vertex is indistinguishable from a
   * real one to every later reader.
   *
   * ⚠⚠ **In THIS corpus that rule fires zero times, and the measurement that
   * said otherwise was wrong.** A first pass reported 117 of 274 arc edges past
   * 180° and concluded `notCovered`'s "no reflex bulges" claim was refuted. That
   * probe computed the sweep as `(a1 − a0)` for a CCW edge and `(a0 − a1)` for a
   * CW one — **the complement trap this very file warns about two comments
   * above**, applied by the person writing the warning. The traversed sweep is
   * `(a1 − a0) mod 2π` in both directions. Corrected count, confirmed by ezdxf
   * 1.4.4 reading the same files: **0 arc edges sweep strictly between 180° and
   * 360°**, the largest non-circular sweep in all three drawings is exactly 90°,
   * and the 5 that reach 360° are the full circles handled above.
   *
   * So `notCovered`'s claim STANDS, and is now on firmer ground than when it was
   * written: it cited 1,107 bulge records, and the fixed reader sees 1,287
   * genuine ones — 327 from HATCH, 960 from LWPOLYLINE — with |b| > 1 in none of
   * them. The branch below is a guard for a file we have not been handed.
   */
  return [[...at(start), dir * Math.tan(sweep / 4)] as V];
}

function extract(text: string): { polylines: Loop[]; hatches: Loop[][]; unrepresentable: number } {
  const pr = pairs(text);
  const polylines: Loop[] = [];
  const hatches: Loop[][] = [];
  let mode: "poly" | "hatch" | null = null;
  let poly: Loop | null = null;
  let hatch: Loop[] | null = null;
  let loop: Loop | null = null;
  /** Vertices (polyline path) or EDGES (edge path) this path declares. */
  let want = -1;
  /** Group 92 bit 2: this path is a vertex list rather than a list of edges. */
  let isPolylinePath = true;
  /** The edge being accumulated on an edge path, and its group-72 kind. */
  let edge: Record<number, number> | null = null;
  let edgeKind = 0;
  /** Edges taken so far, which is what `want` bounds on an edge path. */
  let taken = 0;
  /**
   * ⚠ A loop containing an edge kind this reader cannot express. DROPPED and
   * counted rather than emitted, because a boundary MIXING lines with an
   * ellipse edge still closes and still looks like a hatch — `dxfImport.ts`
   * names that partial case as the worse one and does not report it. There are
   * 0 in the three drawings (1173 edges, all lines and circular arcs), so this
   * is a guard against a file we have not been handed rather than a live path.
   */
  let poisoned = false;
  let unrepresentable = 0;

  const flushEdge = () => {
    if (!edge || !loop) { edge = null; return; }
    if (taken < want || want < 0) {
      if (edgeKind === 1) loop.v.push([edge[10] ?? 0, edge[20] ?? 0, 0]);
      else if (edgeKind === 2) loop.v.push(...arcVertices(edge));
      else poisoned = true;
      taken++;
    }
    edge = null;
  };
  const flushPoly = () => { if (poly && poly.closed && poly.v.length >= 3) polylines.push(poly); poly = null; };
  const endLoop = () => {
    flushEdge();
    if (loop && poisoned) unrepresentable++;
    else if (loop && loop.v.length >= 3) hatch?.push(loop);
    loop = null; poisoned = false; taken = 0;
  };
  const flushHatch = () => {
    endLoop();
    if (hatch && hatch.length) hatches.push(hatch);
    hatch = null;
  };

  for (const [c, raw] of pr) {
    const v = raw.trim();
    if (c === 0) {
      flushPoly(); flushHatch();
      mode = v === "LWPOLYLINE" ? "poly" : v === "HATCH" ? "hatch" : null;
      if (mode === "poly") poly = { closed: false, v: [] };
      if (mode === "hatch") { hatch = []; loop = null; }
      continue;
    }
    if (mode === "poly" && poly) {
      if (c === 70) poly.closed = (Number(v) & 1) === 1;
      else if (c === 10) poly.v.push([Number(v), NaN, 0]);
      else if (c === 20 && poly.v.length) poly.v[poly.v.length - 1]![1] = Number(v);
      else if (c === 42 && poly.v.length) poly.v[poly.v.length - 1]![2] = Number(v);
    } else if (mode === "hatch" && hatch) {
      /**
       * ⚠⚠ **A HATCH carries 10/20 pairs that are NOT boundary vertices**, and
       * collecting every one of them put a stray point on 15 of 78 loops — the
       * SEED POINT, the same coordinate `(-768.000, 32.187)` appended to
       * unrelated paths, 800 to 1000 units from geometry spanning 3.
       *
       * The real sequence is:
       *
       *     10 20            elevation, BEFORE 91
       *     91=n             path count
       *     92 93=k          a path, and its EDGE COUNT
       *     (72 10 20) x k   the edges
       *     97=0             source boundary objects
       *     ... 98=1 10 20   the SEED POINT, after every path
       *
       * So a reader that does not honour group 93 walks out of the boundary
       * data and into the seed points. `want` is that count, and vertices stop
       * being taken once it is reached.
       *
       * ⚠ Found by the geometry-kernel session reading the JSON, not by any
       * check of mine. Had they run their invariants first, `A ∪ A = A` would
       * have failed on 19% of the corpus and looked like a defect in their
       * booleans — a loop with one wild vertex is exactly what a boolean can
       * genuinely get wrong, so the subject and the instrument were both
       * plausible suspects.
       */
      if (c === 92) {
        endLoop();
        loop = { closed: true, v: [] };
        want = -1;
        // Bit 2 is what separates a vertex list from a list of edges, and it is
        // the whole reason this branch has two shapes below.
        isPolylinePath = (Number(v) & 2) !== 0;
      } else if (c === 93 && loop) want = Number(v);
      else if (c === 97 || c === 98) { endLoop(); want = -1; }
      else if (isPolylinePath) {
        // A vertex list, exactly as before: 10/20 with an optional 42 bulge.
        if (c === 10 && loop && (want < 0 || loop.v.length < want)) loop.v.push([Number(v), NaN, 0]);
        else if (c === 20 && loop?.v.length && Number.isNaN(loop.v[loop.v.length - 1]![1])) {
          loop.v[loop.v.length - 1]![1] = Number(v);
        } else if (c === 42 && loop?.v.length) loop.v[loop.v.length - 1]![2] = Number(v);
      } else if (loop) {
        // An EDGE list. `72` opens each edge; everything until the next `72`
        // belongs to it. First occurrence of a code wins, matching
        // `dxfImport.ts` — a repeated group on one edge is a malformed file and
        // taking the first is the reader's existing answer to it.
        if (c === 72) { flushEdge(); edge = {}; edgeKind = Number(v); }
        else if (edge && edge[c] === undefined) edge[c] = Number(v);
      }
    }
  }
  flushPoly(); flushHatch();
  return { polylines, hatches, unrepresentable };
}

const dist = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * ⚠⚠ **A loop whose longest edge dwarfs its median is worth a second look every
 * time.** Not impossible — a long thin room is legitimate — but it is the exact
 * signature of a vertex that does not belong, and it is what nobody had a check
 * for when the seed point got appended to 15 loops.
 *
 * Reported by name rather than filtered silently: a corpus that quietly drops
 * what it cannot explain is how a fixture set stops describing its own contents.
 */
function strayVertex(l: Loop): { longest: number; median: number; times: number } | null {
  const n = l.v.length;
  if (n < 4) return null;
  const eds: number[] = [];
  for (let i = 0; i < n; i++) eds.push(dist(l.v[i]!, l.v[(i + 1) % n]!));
  const nz = eds.filter((e) => e > 0).sort((a, b) => a - b);
  if (nz.length < 3) return null;
  const median = nz[Math.floor(nz.length / 2)]!;
  const longest = nz[nz.length - 1]!;
  return longest > median * 50 ? { longest, median, times: longest / median } : null;
}

/** The two axes, unrounded. */
function axes(l: Loop) {
  const n = l.v.length;
  const eds: number[] = [];
  for (let i = 0; i < n; i++) eds.push(dist(l.v[i]!, l.v[(i + 1) % n]!));
  const nz = eds.filter((e) => e > 0);
  const xs = l.v.map((p) => p[0]);
  const ys = l.v.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  return {
    ratio: nz.length ? Math.max(...nz) / Math.min(...nz) : Infinity,
    aspect: w > 0 && h > 0 ? Math.max(w, h) / Math.min(w, h) : Infinity,
    zeroEdges: eds.length - nz.length,
    bulged: l.v.some((p) => Math.abs(p[2]) > 0),
    reflex: l.v.some((p) => Math.abs(p[2]) > 1),
  };
}

/** ⚠ Stratify: buckets by log10 of the axis, one from each, extremes always. */
function stratify<T>(items: T[], key: (t: T) => number, per = 2): T[] {
  const buckets = new Map<number, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!Number.isFinite(k)) continue;
    const b = Math.floor(Math.log10(Math.max(k, 1e-12)) * 2);
    (buckets.get(b) ?? buckets.set(b, []).get(b)!).push(it);
  }
  const out: T[] = [];
  for (const [, group] of [...buckets].sort((a, b) => a[0] - b[0])) {
    group.sort((a, b) => key(a) - key(b));
    out.push(group[0]!);
    if (group.length > 1 && per > 1) out.push(group[group.length - 1]!);
  }
  return out;
}

runUnless(process.env.EXTRACT_LOOPS !== "1" && "an extractor, run on request: set EXTRACT_LOOPS=1").it("extracts stratified real loops", () => {
  const allPoly: { loop: Loop; src: string }[] = [];
  const allHatch: { paths: Loop[]; src: string }[] = [];
  let polyTotal = 0;
  let hatchTotal = 0;

  for (const f of FILES) {
    const p = corpusPath(f);
    if (!existsSync(p)) continue;
    const { polylines, hatches } = extract(readFileSync(p, "utf8") as string);
    polyTotal += polylines.length;
    hatchTotal += hatches.length;
    for (const l of polylines) if (l.v.every((q) => Number.isFinite(q[1]))) allPoly.push({ loop: l, src: realName(f) });
    for (const h of hatches) if (h.every((l) => l.v.every((q) => Number.isFinite(q[1])))) allHatch.push({ paths: h, src: realName(f) });
  }

  // ⚠ PRIORITY 1: hatches with HOLES — the shape T7 was built for and has never
  // been handed. Only one of the three drawings contains any.
  const withHoles = allHatch.filter((h) => h.paths.length > 1);
  const holePick = [...withHoles].sort((a, b) => b.paths.length - a.paths.length).slice(0, 12);
  const plainPick = stratify(allHatch.filter((h) => h.paths.length === 1), (h) => axes(h.paths[0]!).ratio);

  // ⚠ PRIORITY 2: closed polylines with ARCS, reflex first.
  const bulged = allPoly.filter((p) => axes(p.loop).bulged);
  const reflex = bulged.filter((p) => axes(p.loop).reflex);
  const polyPick = [
    ...reflex,
    ...stratify(bulged, (p) => axes(p.loop).ratio),
    ...stratify(allPoly, (p) => axes(p.loop).aspect),
  ];
  const seen = new Set<Loop>();
  const polyUnique = polyPick.filter((p) => !seen.has(p.loop) && seen.add(p.loop));

  const flat = (l: Loop) => l.v.flat();
  /** The inverse of `flat`, so the detector reads what was actually written. */
  const chunk = (xs: number[]): V[] =>
    Array.from({ length: xs.length / 3 }, (_, i) => [xs[i * 3]!, xs[i * 3 + 1]!, xs[i * 3 + 2]!] as V);
  const doc = {
    source: `${FILES.join(", ")} — LWPOLYLINE (10/20/42) and HATCH boundary paths (92/10/20/42)`,
    ofTotal: { closedPolylines: polyTotal, hatches: hatchTotal },
    sampling:
      "hatches: all with holes, deepest first; single-loop stratified by edge-length ratio. " +
      "polylines: every reflex-bulge loop, then stratified by edge-length ratio within the loop, then by aspect. " +
      "Never by stride. Identifying values unrounded.",
    notCovered:
      "THREE axes are absent from real drawings entirely, each measured rather than assumed. " +
      "(1) rational splines: 0 of 10,194. (2) degree != 3: 0 of 10,194. " +
      "(3) REFLEX bulges |b|>1: 0 of 1,107 genuine bulge records across LWPOLYLINE and HATCH. " +
      "All three need synthetic fixtures and always will — see gen-bulge-sweep.dxf and " +
      "gen-rational-splines.dxf, which exist for exactly this reason.",
    aWarningAboutGroup42:
      "counting group-42 records file-wide gives 12,477 with 691 above 1, and every one of those " +
      "691 is in INSERT, DIMENSION or MLEADER context data where 42 is NOT a bulge. In SPLINE it " +
      "is the knot tolerance. Only LWPOLYLINE and HATCH carry bulges. An entity-blind scan of this " +
      "file reports reflex arcs that do not exist.",
    hatchesWithHoles: holePick.map((h) => ({
      src: h.src,
      loops: h.paths.length,
      paths: h.paths.map((l) => ({ closed: true, v: flat(l) })),
    })),
    hatchesPlain: plainPick.map((h) => ({ src: h.src, closed: true, v: flat(h.paths[0]!) })),
    polylines: polyUnique.map((p) => {
      const a = axes(p.loop);
      return {
        src: p.src,
        edgeLengthRatio: a.ratio,
        aspect: a.aspect,
        zeroLengthEdges: a.zeroEdges,
        hasReflexBulge: a.reflex,
        closed: true,
        v: flat(p.loop),
      };
    }),
  };
  /**
   * ⚠⚠ **Every loop checked for a stray vertex BEFORE writing, and reported by
   * name.** This is the check that did not exist when the seed point reached
   * 15 of 78 loops — and the corpus went out with a plausible-looking defect
   * that would have failed the consumer's invariants and looked like theirs.
   */
  const suspicious: string[] = [];
  const check = (label: string, l: Loop) => {
    const s = strayVertex(l);
    if (s) suspicious.push(`${label}: longest edge ${s.longest.toFixed(3)} vs median ${s.median.toFixed(3)} (${s.times.toFixed(0)}x)`);
  };
  doc.hatchesWithHoles.forEach((h, i) =>
    h.paths.forEach((pth, j) => check(`hatchWithHoles[${i}].path[${j}]`, { closed: true, v: chunk(pth.v) })),
  );
  doc.hatchesPlain.forEach((h, i) => check(`hatchPlain[${i}]`, { closed: true, v: chunk(h.v) }));
  doc.polylines.forEach((p, i) => check(`polyline[${i}]`, { closed: true, v: chunk(p.v) }));

  (doc as { suspiciousLoops?: string[] }).suspiciousLoops = suspicious;
  if (suspicious.length) {
    console.log(`⚠ ${suspicious.length} loop(s) with a suspicious longest edge:`);
    for (const s of suspicious) console.log(`    ${s}`);
  } else {
    console.log("no loop has a longest edge above 50x its median");
  }

  writeFileSync(corpusPath("gen-real-loops.json"), `${JSON.stringify(doc, null, 1)}\n`);
  console.log(
    `hatches with holes ${holePick.length}, plain ${plainPick.length}, polylines ${polyUnique.length}`,
  );
});

/**
 * ⚠⚠ **THE GATE FOR THE ARC FIX ABOVE, AND IT IS EZDXF RATHER THAN OURSELVES.**
 *
 * The extractor read an arc edge's centre as a boundary vertex for as long as it
 * existed, and no self-consistent check could have found it: the wrong loop is a
 * valid closed simple polygon with a plausible area, so `strayVertex` passes it
 * and so do all four of T7's invariants. It took `A ∪ A = A` being true of the
 * wrong A. **Only an independent implementation of the same drawing catches this
 * class**, which is why this test compares against
 * `draft-fixtures/dxf-hatch-real.expected.json` — loops computed by **ezdxf 1.4.4**
 * reading the original drawings, checked in by `dxfHatchOracle.test.ts`.
 *
 * ⚠ It runs in the ordinary suite, unlike the extraction above, which is behind
 * `EXTRACT_LOOPS=1`. A gate that only fires when someone regenerates the corpus
 * is not a gate — the corpus is regenerated rarely and the reader is edited by
 * whoever is passing through.
 *
 * ⚠ Compared by AREA, never by vertex count. Both sides answer a different
 * question there: ezdxf flattens to a chord tolerance and this reader keeps the
 * arc exactly, so 19 bulge vertices and 26 chord points describe the same
 * boundary. Comparing the counts is the mistake that made this look like an
 * unresolvable instrument disagreement for as long as it did.
 */
const bulgeArea = (v: V[]): number => {
  let a = 0;
  for (let i = 0; i < v.length; i++) {
    const p = v[i]!, q = v[(i + 1) % v.length]!;
    a += p[0] * q[1] - q[0] * p[1];
    // The circular segment the bulge adds to (or takes from) the chord. Exact,
    // so the comparison carries no tolerance of our own choosing: theta = 4 atan b,
    // and a segment on a chord of length c is R^2/2 (theta - sin theta).
    const b = p[2];
    if (b) {
      const theta = 4 * Math.atan(b);
      const c = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const R = c / (2 * Math.sin(Math.abs(theta) / 2));
      a += Math.sign(theta) * R * R * (Math.abs(theta) - Math.sin(Math.abs(theta)));
    }
  }
  return Math.abs(a / 2);
};

const polyArea = (v: [number, number][]): number => {
  let a = 0;
  for (let i = 0; i < v.length; i++) {
    const p = v[i]!, q = v[(i + 1) % v.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a / 2);
};

const FIXTURE = extractPath("dxf-hatch-real.dxf");
const EXPECTED = extractPath("dxf-hatch-real.expected.json");

// ⚠ `describePrivate` does not run this body without the private root — see `src/testing/privateFixtures.ts`.
describePrivate("hatch boundary extraction, against ezdxf", [FIXTURE, EXPECTED], () => {
  type Expected = { handle: string; pattern: string; loops: [number, number][][] };
  const expected: Expected[] = JSON.parse(readFileSync(EXPECTED, "utf8") as string);
  const got = extract(readFileSync(FIXTURE, "latin1") as string).hatches;

  it("finds the same four hatches, each with the same number of loops", () => {
    expect(got.length).toBe(expected.length);
    expect(got.map((h) => h.length)).toEqual(expected.map((e) => e.loops.length));
  });

  // ⚠ 1e-4 RELATIVE. ezdxf's own loops are flattened, so its areas are a few
  // parts per million under the true arc area; the tolerance has to clear that
  // and nothing more. The defect this gates was 6.53% and 7.13%.
  expected.forEach((want, i) => {
    want.loops.forEach((refLoop, k) => {
      it(`hatch ${i} loop ${k} (${want.pattern}) encloses the region ezdxf computed`, () => {
        const mine = bulgeArea(got[i]![k]!.v);
        const theirs = polyArea(refLoop);
        expect(Math.abs(mine - theirs) / theirs).toBeLessThan(1e-4);
      });
    });
  });

  it("keeps arcs as arcs rather than straightening them", () => {
    /**
     * ⚠ Asserted on the EDGE-PATH hatches by index, not across every loop.
     *
     * The first version of this test counted bulges over `got.flat()` and it
     * SURVIVED the mutant that restores the whole defect — hatch 0 is a polyline
     * path whose bulges come from group 42 and are untouched by any of this, so
     * a file-wide count is answered by the one hatch that was never broken. It
     * looked like a test of the fix and was a test of something else.
     *
     * Hatches 1 and 2 are the edge paths, two arc edges each.
     */
    for (const i of [1, 2]) {
      const bulges = got[i]![0]!.v.map((p) => p[2]).filter((b) => b !== 0);
      expect(bulges.length).toBe(2);
    }
  });

  it("emits no vertex the drawing does not contain, for an arc under 360 degrees", () => {
    // ⚠ Guards the decision NOT to split arcs past 180 degrees at a midpoint.
    // 19 declared edges must yield 19 vertices; a split would silently make 21.
    expect(got[1]!.length).toBe(1);
    expect(got[1]![0]!.v.length).toBe(19);
  });
});
