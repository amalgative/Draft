import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, describePrivate, realName } from "../testing/privateFixtures";

/**
 * §20.4.40's SPLINE, against the DXF twin — **the CURVE, not the sampling.**
 *
 * ⛔⛔ **THIS FILE EXISTS BECAUSE A COMPARISON LIED, AND THE LIE WAS MINE.**
 * Measuring DWG-vs-twin agreement on 2026-09-09 by an all-fields signature,
 * **every spline in both drawings came back unmatched** — 6,740 of them, 47% of
 * the real file. It read like the largest remaining gap in the importer.
 *
 * ⚠⚠ **It was the SAMPLING.** `points` is an adaptive polyline, and the DXF's
 * control points are a text round-trip differing from the DWG's binary doubles
 * at ~1e-16 — enough to move a subdivision and change the point COUNT. *Two
 * correct readers of one curve produce different samples of it.* The curves
 * themselves are **identical to 1e-9 on 1,753 of 1,753 and 6,740 of 6,740.**
 *
 * ⚠ So the assertion is on `nurbs` — degree, control points, knots — which is
 * what `SplineEntity` calls the curve: *"when `nurbs` is set, it IS the curve"*.
 * **A test that compared the samples would fail forever for no defect.**
 */

const CORPUS = corpusPath();
const PAIRS = [
  ["basement", `${CORPUS}basement.dwg`, `${CORPUS}basement_v1.dxf`],
  ["GUEST ROOM", realName(`${CORPUS}6200-004 GUEST ROOM.dwg`), realName(`${CORPUS}6200-004 GUEST ROOM.dxf`)],
] as const;
const has = (...f: string[]) => f.every((x) => existsSync(x));

let n = 0;
const id = () => `s${++n}` as EntityId;

function everywhere(r: unknown): Record<string, unknown>[] {
  const x = r as {
    entities?: unknown[];
    blocks?: { entities?: unknown[] }[];
    layouts?: { entities?: unknown[] }[];
  } | null;
  return [
    ...(x?.entities ?? []),
    ...(x?.blocks ?? []).flatMap((b) => b.entities ?? []),
    ...(x?.layouts ?? []).flatMap((l) => l.entities ?? []),
  ] as Record<string, unknown>[];
}

interface Nurbs {
  degree: number;
  controls: { x: number; y: number }[];
  knots: number[];
}
/** The CURVE to 1e-9 — degree, controls, knots. Deliberately NOT `points`. */
const curveOf = (e: Record<string, unknown>): string | null => {
  const u = e.nurbs as Nurbs | undefined;
  if (!u) return null;
  return [
    u.degree,
    u.controls.map((p) => `${p.x.toFixed(9)},${p.y.toFixed(9)}`).join(";"),
    u.knots.map((k) => k.toFixed(9)).join(","),
  ].join("|");
};

// ⚠⚠ **`describe.each([])` REGISTERS NOTHING, and vitest calls that an ERROR** —
// "No test suite found in file" — not a skip. These comparisons are backed by the
// real CAD corpus, which exists on the development machine and NOT on a CI runner, so the
// filter below is empty there and this file failed the gate the first time it ran
// on a push (2026-09-14). ⛔ The corpus being absent is a legitimate reason not to
// run; it is not a reason to fail. The guard below registers a visible SKIP so the
// difference between "did not run" and "broke" survives into the report.
const CASES = PAIRS.filter(([, d, x]) => has(d, x));
if (CASES.length === 0) {
  // ⚠ `describePrivate` declares exactly the placeholder this wrote by hand — one skipped test
  // titled `SKIPPED: <privateAbsence>`, the wording tools/testCensus.mjs tells from a lost test —
  // and never runs the empty body. With no CASES, at least one of these files is absent.
  describePrivate("⚠ the real CAD corpus is absent — these comparisons did not run", PAIRS.flatMap(([, d, x]) => [d, x]), () => {});
}

describe.each(CASES)(
  "⛔ %s — a DWG's splines and its DXF twin's are the SAME CURVES",
  (_label, dwgPath, dxfPath) => {
    let cache: { a: Record<string, unknown>[]; b: Record<string, unknown>[] } | undefined;
    const load = () =>
      (cache ??= {
        a: everywhere(importDwg(readFileSync(dwgPath) as Uint8Array, id)).filter(
          (e) => e.type === "spline",
        ),
        b: everywhere(importDxf(readFileSync(dxfPath, "utf8") as string, id)).filter(
          (e) => e.type === "spline",
        ),
      });

    it("⚠ the same NUMBER of splines arrive — the control", () => {
      const { a, b } = load();
      // Without this, a reader that dropped every spline would agree vacuously.
      expect(a.length, "no splines were read at all").toBeGreaterThan(100);
      expect(a.length).toBe(b.length);
    });

    it("⛔⛔ every curve matches to 1e-9 — degree, control points and knots", () => {
      const { a, b } = load();
      const bag = new Map<string, number>();
      for (const e of b) {
        const c = curveOf(e);
        if (c) bag.set(c, (bag.get(c) ?? 0) + 1);
      }
      let compared = 0;
      const missing: string[] = [];
      for (const e of a) {
        const c = curveOf(e);
        if (!c) continue;
        compared++;
        const k = bag.get(c) ?? 0;
        if (k > 0) bag.set(c, k - 1);
        else if (missing.length < 3) missing.push(c.slice(0, 90));
      }
      expect(compared, "no spline carried a nurbs, so nothing was compared").toBeGreaterThan(100);
      expect(missing, `curves the twin does not have: ${missing.join(" / ")}`).toEqual([]);
    });

    /**
     * ⛔⛔ **THE COMPATIBILITY POLYLINE, which this importer left EMPTY.**
     * `SplineEntity` says `points` is *"meaningless when `nurbs` is present"* and
     * that is exactly why nothing on screen was ever wrong — but `dxfImport`
     * fills it and says what for: *"kept ONLY so that a reader of an older Draft,
     * or anything not yet taught about `nurbs`, still has geometry rather than
     * nothing."* **A DWG saved to `.amdr` and opened by such a reader had
     * nothing at all**, on every spline of every DWG.
     */
    it("⛔⛔ and every spline carries the fallback polyline the DXF path fills", () => {
      const { a } = load();
      const withPts = a.filter((e) => (e.points as unknown[]).length >= 2).length;
      expect(
        withPts,
        "splines arrived with an empty `points` — an older reader sees nothing",
      ).toBe(a.length);
    });

    /**
     * ⚠⚠ **THE SAMPLES AGREE TO 1e-6 AND ARE NOT ASSERTED BIT-IDENTICAL** — and
     * the difference between those two statements is a test I wrote wrongly and
     * this file caught.
     *
     * ⛔ My first version asserted the samplings DIFFER, on the theory that the
     * DXF's text round-trip would move an adaptive subdivision. **It does not:
     * the point counts agree exactly.** What differs is the last two digits of a
     * coordinate — `0.04973159393566003` against `0.04973159393566` — which is
     * the text round-trip and nothing else. *The theory was plausible, stated as
     * fact, and refuted by its own assertion within the minute.*
     *
     * ⚠ So the tolerance is REAL rather than a shrug: 1e-6 on a drawing measured
     * in feet is a millionth of a foot, and the disagreement is at 1e-16.
     */
    it("⚠⚠ the two samplings agree to 1e-6 — the DXF is a TEXT round-trip", () => {
      const { a, b } = load();
      const byCurve = new Map<string, Record<string, unknown>[]>();
      for (const e of b) {
        const c = curveOf(e);
        if (!c) continue;
        const list = byCurve.get(c) ?? [];
        list.push(e);
        byCurve.set(c, list);
      }
      let pairs = 0;
      let worst = 0;
      for (const e of a) {
        const c = curveOf(e);
        if (!c) continue;
        const cand = byCurve.get(c);
        if (!cand?.length) continue;
        const t = cand.pop()!;
        pairs++;
        const pa = e.points as { x: number; y: number }[];
        const pb = t.points as { x: number; y: number }[];
        // ⚠ Counts first: comparing element-wise over different lengths would
        // silently compare nothing past the shorter one.
        expect(pa.length).toBe(pb.length);
        for (let i = 0; i < pa.length; i++) {
          worst = Math.max(worst, Math.abs(pa[i]!.x - pb[i]!.x), Math.abs(pa[i]!.y - pb[i]!.y));
        }
      }
      expect(pairs).toBeGreaterThan(100);
      expect(worst, `the samplings disagree by ${worst}`).toBeLessThan(1e-6);
      // ⚠⚠ NON-VACUITY, and it is the half that matters: if these ever became
      // bit-identical the note above is stale and should be re-read rather than
      // deleted. A tolerance nobody can fail is a tolerance nobody checks.
      expect(worst, "the samplings are now bit-identical — re-read the note above").toBeGreaterThan(
        0,
      );
    });

    /**
     * ⛔⛔ **THE "12 SPLINES THAT DISAGREE ON LINEWEIGHT" WERE THIS TEST, NOT
     * THE READER. Resolved 2026-09-10 and the residual is ZERO.**
     *
     * The note that stood here read: *"A NAMED RESIDUAL, measured 2026-09-09 and
     * not explained. On `basement` 12 of 1,753 splines matched by curve carry
     * lineweight `0` here and `0.18` in the twin."* It was honest, it was dated,
     * it was pinned rather than rounded away — and it was **an artefact of how
     * this case paired entities.**
     *
     * ⚠⚠ **It matched AS A SET.** `byCurve` collects the twin's splines by
     * geometry and the loop `pop()`s one per DWG spline. A real drawing repeats
     * curves — `basement` has **33 curve keys carrying 72 splines between them**
     * — so when four identical curves carry lineweights `{0, 0, 0.18, 0.18}`,
     * `pop()` pairs them in whatever order they were read and half the pairs
     * disagree by construction. **The 12 arrived as six symmetric pairs**: six
     * reading `dwg=0, twin=0.18` and six reading exactly the reverse. *A
     * disagreement that is symmetric is a pairing, not a defect* — a reader
     * losing a width would fail in one direction only.
     *
     * ⛔ **Measured the right way, the reader is exactly right: for all 1,714
     * curve keys the MULTISET of lineweights is identical on both sides. Zero
     * differ.** So every per-entity width in every repeated curve is carried.
     *
     * ⚠ *Match per entity by handle, never as a set* — the house rule, and
     * neither importer surfaces the file's handle on the entity, so the honest
     * available comparison is the multiset per curve rather than a pairing
     * invented here. **An arbitrary pairing is worse than no pairing**: it
     * produces a specific, plausible, dated number that reads as a finding.
     */
    it("⛔⛔ per-entity lineweight agrees EXACTLY, compared as multisets", () => {
      const { a, b } = load();
      const group = (list: Record<string, unknown>[]) => {
        const m = new Map<string, string[]>();
        for (const e of list) {
          const c = curveOf(e);
          if (!c) continue;
          const at = m.get(c) ?? [];
          at.push(JSON.stringify(e.lineweight));
          m.set(c, at);
        }
        return m;
      };
      const ga = group(a);
      const gb = group(b);
      const differ: string[] = [];
      let compared = 0;
      for (const [curve, mine] of ga) {
        const theirs = gb.get(curve);
        if (!theirs) continue;
        compared++;
        const x = [...mine].sort().join("|");
        const y = [...theirs].sort().join("|");
        if (x !== y) differ.push(`dwg=[${x}] dxf=[${y}]`);
      }
      expect(compared, "no curve was compared").toBeGreaterThan(100);
      expect(differ.slice(0, 8), "a curve carries different widths in the two formats").toEqual([]);

      /**
       * ⛔⛔ **NON-VACUITY, and it is the half that matters here.** If every
       * spline in the drawing carried one width, every multiset would match on a
       * reader that invented that width — and this case would pass on a
       * `lineweight` hardcoded to anything at all.
       */
      const widths = [...new Set([...ga.values()].flat())].sort();
      /**
       * ⚠⚠ **NAMED PER FILE, because only one of the two can prove anything
       * here.** `basement` carries four distinct widths and its multisets are
       * real evidence. **`GUEST ROOM` carries exactly one** — every spline in it
       * is `0.15` — so its multisets match on any reader that invents a single
       * width, and its half of this case is a REGRESSION guard rather than an
       * oracle. Written down rather than averaged into a pass: *a fixture that
       * cannot distinguish confirms whichever answer you propose.*
       */
      const EXPECTED: Record<string, string[]> = {
        basement: ['"ByLayer"', "0", "0.15", "0.18"],
        "GUEST ROOM": ["0.15"],
      };
      expect(widths, `${_label}'s spline widths changed — re-read what this case can prove`).toEqual(
        EXPECTED[_label],
      );
      /**
       * ⚠ And the repeats are what the old pairing tripped over, so their
       * presence is asserted rather than assumed: without them this case and the
       * broken one agree.
       */
      const repeated = [...ga.values()].filter((v) => v.length > 1).length;
      expect(repeated, "no curve repeats — the pairing bug this replaced is unreachable here").toBeGreaterThan(0);
    });
  },
  // ⚠ Both corpus drawings are loaded once per block and one of them is 6.8 MB;
  // the default 5 s is not a statement about correctness.
  60_000,
);
