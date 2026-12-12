import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, describePrivate, realName } from "../testing/privateFixtures";

/**
 * §20.4.86's MULTILEADER **note**, against the DXF twin.
 *
 * ⛔⛔ **116 LEADERS IMPORTED WITH NOTHING WRITTEN ON THEM** — an arrow pointing
 * at something and no words. The twin carries 122 of 163: `PEMKO 369-DP`,
 * `GLAZING TAPE`, `3/16" CAULKING`, `1"x1/4" FLAT BAR`.
 *
 * ⚠⚠ **The reader's own note said this needed the content block, and it did
 * not.** It read: *"No text. §20.4.86's content block sits past the leaders and
 * is not read yet."* True about the block — and R2007+ moves every string in an
 * object to the STRING STREAM at its far end, so the note is reachable without
 * walking the thing that contains it. **The cheaper route existed because of a
 * rule this file already knew and had written down elsewhere.**
 *
 * ⚠ Two further corrections came only from measuring, and both were wrong in my
 * own comments before the twin was asked. They are the last two cases here.
 */

const CORPUS = corpusPath();
const PAIRS = [
  ["basement", `${CORPUS}basement.dwg`, `${CORPUS}basement_v1.dxf`],
  ["GUEST ROOM", realName(`${CORPUS}6200-004 GUEST ROOM.dwg`), realName(`${CORPUS}6200-004 GUEST ROOM.dxf`)],
] as const;
const has = (...f: string[]) => f.every((x) => existsSync(x));

let n = 0;
const id = () => `m${++n}` as EntityId;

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

const P = (p: unknown): string => {
  const q = p as { x: number; y: number } | undefined;
  return q ? `${q.x.toFixed(3)},${q.y.toFixed(3)}` : "-";
};
const leaders = (es: Record<string, unknown>[]) =>
  es.filter((e) => e.type === "dimension" && e.dimType === "leader");
const textOf = (e: Record<string, unknown>) => String(e.textOverride ?? "");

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
  "⛔ %s — a leader's NOTE arrives",
  (_label, dwgPath, dxfPath) => {
    let cache: { a: Record<string, unknown>[]; b: Record<string, unknown>[] } | undefined;
    const load = () =>
      (cache ??= {
        a: leaders(everywhere(importDwg(readFileSync(dwgPath) as Uint8Array, id))),
        b: leaders(everywhere(importDxf(readFileSync(dxfPath, "utf8") as string, id))),
      });

    it("⚠ the same number of leaders arrive — the control", () => {
      const { a, b } = load();
      expect(a.length, "no leaders were read").toBeGreaterThan(0);
      expect(a.length).toBe(b.length);
    });

    /**
     * ⛔⛔ **PAIRED BY GEOMETRY, then compared on the words.** A count alone
     * would pass if every note came back as the same string.
     */
    it("⛔⛔ and each one says what the twin says it says", () => {
      const { a, b } = load();
      const bag = new Map<string, Record<string, unknown>[]>();
      for (const e of b) {
        const k = `${P(e.origin1)}|${P(e.origin2)}`;
        const list = bag.get(k) ?? [];
        list.push(e);
        bag.set(k, list);
      }
      let pairs = 0;
      const wrong: string[] = [];
      for (const e of a) {
        const cand = bag.get(`${P(e.origin1)}|${P(e.origin2)}`);
        if (!cand?.length) continue;
        const t = cand.pop()!;
        pairs++;
        if (textOf(e) !== textOf(t)) wrong.push(`${JSON.stringify(textOf(e))} vs ${JSON.stringify(textOf(t))}`);
      }
      expect(pairs, "no leader paired by geometry").toBe(a.length);
      /**
       * ⛔⛔ **THE PAIRING IS UNIQUE, asserted HERE TOO and not only in the
       * landing case below.** Both cases pop candidates off the same origin key,
       * and a guarantee that lives in a sibling `it()` is a guarantee that
       * disappears the day somebody deletes or reorders that sibling. **Each
       * case that relies on the key being unique states it.**
       */
      expect(bag.size, "two twin leaders share an origin key — the pairing is ambiguous").toBe(b.length);
      expect(wrong.slice(0, 5), `${wrong.length} notes differ`).toEqual([]);
    });

    /**
     * ⛔⛔ **THE COUNT OF WHAT IS MISSING, and it is what caught the first
     * mistake.** The note goes on the FIRST leader line of a record only — a
     * comment here once claimed *"every leader line carries the note"*, which
     * was reasoned rather than measured and would draw one annotation's words
     * twice, overlapping. 116 records make 127 lines, and exactly **11** of them
     * are the extra arms that must stay empty. *Attaching it to all of them gave
     * 2 empties where the twin has 11 — the absences told, not the presences.*
     */
    it("⛔⛔ the extra arms of a multi-arrow note stay EMPTY", () => {
      const { a, b } = load();
      expect(a.filter((e) => !textOf(e)).length).toBe(b.filter((e) => !textOf(e)).length);
    });

    /**
     * ⛔⛔ **THE LANDING — the shoulder the note sits on — was PARSED AND THROWN
     * AWAY.** `readDwgMLeader` has read `landing distance` off the wire since it
     * was written and discarded it, so the DXF twin carried it on **127 of 127**
     * leaders and this path on none. *The fourth producer-with-no-consumer in
     * this importer, and the cheapest: the value was already there.*
     */
    it("⛔⛔ the same leaders carry a landing as in the twin", () => {
      const { a, b } = load();
      const withLanding = (es: Record<string, unknown>[]) =>
        es.filter((e) => (e.overrides as { leaderLanding?: number } | undefined)?.leaderLanding !== undefined).length;
      const twin = withLanding(b);
      expect(twin, "the twin carries no landings — this proves nothing").toBeGreaterThan(0);
      expect(withLanding(a), "landings are not being read").toBe(twin);
    });

    /**
     * ⛔⛔ **AND THE VALUES — 126 of 127 to 1e-16, and ONE that genuinely
     * differs.**
     *
     * ⚠⚠ **The outlier is REAL and is named rather than absorbed.** Pairing is
     * unambiguous here — no two twin leaders share an origin pair — so this is
     * not a mismatched comparison: one leader's landing reads `0.54` further
     * than the twin's, and nothing yet explains it. Every other difference is
     * ≤ 4.4e-16, which is the DXF's text round-trip.
     *
     * ⚠ So the assertion counts OUTLIERS rather than taking a maximum. *A
     * tolerance wide enough to swallow 0.54 would swallow anything*, and the
     * floor is what makes a second outlier fail rather than join the first.
     *
     * ## ⛔⛔ THE PAIRING CLAIM ABOVE WAS UNCHECKED, AND IS NOW ASSERTED
     *
     * **2026-09-10.** *"Pairing is unambiguous here"* was the sentence the whole
     * finding rested on and nothing in this file tested it — while the sibling
     * `dwgSplineTwin.test.ts` was carrying a "12 splines disagree" residual that
     * turned out to be **exactly** an ambiguous pairing, six symmetric pairs
     * produced by `pop()`ing candidates that shared a key. *A guard's stated
     * limits are a claim*, and that one was worth a line of code.
     *
     * ⚠ Measured, and it holds: **127 leaders, 127 distinct origin keys, zero
     * duplicates**, in both files. Asserted below rather than believed, so a
     * corpus that ever produces a collision fails here instead of silently
     * turning this case into the spline one.
     *
     * ## ⚠⚠ AND WHAT THE OUTLIER IS NOT — four things ruled out, 2026-09-10
     *
     * The DXF side is **verified against the FILE rather than against Draft's
     * importer**: the record carries `40 1.020617055466573`, and the DWG path
     * reads `1.56017080800207`.
     *
     * - **Not a pairing artefact** — the keys are unique, above.
     * - **Not a multi-branch selection.** Eight of the file's 116 MULTILEADERs
     *   carry more than one leader line, so picking the wrong branch was the
     *   obvious mechanism. **This record has exactly one branch, one leader line
     *   and one landing.**
     * - **Not a value copied from a neighbouring field**: `1.56017…` appears
     *   nowhere in the record — not as the dogleg (`41 0.375`), the landing gap
     *   (`145 0.25`), the text height (`140 0.5`) or `43 4.5448…`.
     * - **Not a symmetric residual**, which is what would say "look at the
     *   matching": it is one leader differing in one direction.
     *
     * ## ⛔⛔ ATTRIBUTED 2026-09-10 — IT IS NOT A DRAFT DEFECT. THE TWO FILES
     * DISAGREE.
     *
     * The reader was instrumented at §20.4.48's leader loop and the record
     * dumped. **Alignment is proven rather than argued**: the `connection`
     * point read *immediately before* the landing comes back
     * `606.6098188737978, -838.8953337909976`, **byte-exact against the DXF's
     * `10`/`20`**, with `breaks = 0`, `lines = 1`, and the record parsing to
     * completion. So `bits.bd()` is reading the right eight bytes, and the DWG
     * genuinely stores `1.56017080800207`.
     *
     * ⚠⚠ **And the whole distribution agrees except that one number.** Landing
     * values over all 117 leader branches, each side:
     *
     * | | 1.0 | 4.0 | 12.0 | 6.0 | 0.6875 | 2.732364 | the outlier |
     * |---|---|---|---|---|---|---|---|
     * | DWG | 110 | 2 | 1 | 1 | 1 | 1 | **1.560171** |
     * | DXF | 110 | 2 | 1 | 1 | 1 | 1 | **1.020617** |
     *
     * ⛔ **`2.732364` is the control.** It is every bit as non-round as the
     * outlier and it is carried across the two files exactly — so this is not
     * the reference application rounding, normalising or recomputing landings
     * as a class. One leader, one field.
     *
     * ⚠⚠ **The second independent quantity, which is what makes this an
     * attribution rather than a fit:** these two files are already known to
     * disagree about stored content in a *different field family*. The DWG
     * carries `\pxqd;` paragraph codes on its MTEXT that its DXF twin does not
     * — 11 texts with unmodelled codes against 1 — which is why
     * `dwgMTextMarkup.test.ts` pins the two loss counters at 11 and 1 rather
     * than expecting them to agree. **The reference application's DXF export
     * demonstrably does not reproduce every stored value verbatim**, and a
     * landing distance is the same kind of casualty.
     *
     * ⚠ **What is NOT claimed:** why the reference application wrote a
     * different number, and whether a renderer should prefer a recomputed
     * landing to the stored one. Neither is answerable from here, and neither
     * changes the finding — *Draft reads what the DWG contains.*
     */
    it("⛔⛔ every landing but one matches the twin to 1e-9", () => {
      const { a, b } = load();
      const bag = new Map<string, Record<string, unknown>[]>();
      for (const e of b) {
        const k = `${P(e.origin1)}|${P(e.origin2)}`;
        const list = bag.get(k) ?? [];
        list.push(e);
        bag.set(k, list);
      }
      const landing = (e: Record<string, unknown>) =>
        (e.overrides as { leaderLanding?: number } | undefined)?.leaderLanding;
      let pairs = 0;
      let outliers = 0;
      const onlyOneSide: string[] = [];
      for (const e of a) {
        const cand = bag.get(`${P(e.origin1)}|${P(e.origin2)}`);
        if (!cand?.length) continue;
        const t = cand.pop()!;
        pairs++;
        const mine = landing(e);
        const theirs = landing(t);
        if (mine === undefined || theirs === undefined) {
          if (mine !== theirs) onlyOneSide.push(`${mine} vs ${theirs}`);
          continue;
        }
        if (Math.abs(mine - theirs) > 1e-9) outliers++;
      }
      expect(pairs).toBeGreaterThan(0);
      /**
       * ⛔⛔ **THE PAIRING IS UNIQUE, asserted rather than claimed.** Every twin
       * leader has its own origin key; if two ever shared one, `pop()` would
       * pair them arbitrarily and this case would manufacture outliers exactly
       * as the spline case did. **The count of KEYS must equal the count of
       * leaders.**
       */
      expect(bag.size, "two twin leaders share an origin key — the pairing is ambiguous").toBe(b.length);
      // ⚠ Present on one side only is a DIFFERENT failure from a wrong value,
      // and it must stay at zero: it would mean the count agreed by accident.
      expect(onlyOneSide, "a landing is present on one side only").toEqual([]);
      expect(outliers, `${outliers} landings differ by more than 1e-9`).toBeLessThanOrEqual(1);

      /**
       * ⛔⛔ **THE DISTRIBUTIONS, which say more than the count.** Every landing
       * value matches across the two files except the one — including
       * `2.732364`, which is as non-round as the outlier and is carried
       * exactly. **That control is what rules out "the reference application
       * recomputes landings".** Asserted as whole multisets so a second file
       * difference fails here naming both values, rather than joining the first
       * inside a count of "at most one".
       */
      const ms = (es: Record<string, unknown>[]) =>
        es
          .map(landing)
          .filter((v): v is number => v !== undefined)
          .map((v) => v.toFixed(6))
          .sort()
          .join("|");
      const mineAll = ms(a);
      const theirsAll = ms(b);
      if (mineAll !== theirsAll) {
        const d = (x: string, y: string) => x.split("|").filter((v, i) => v !== y.split("|")[i]);
        expect(
          { dwgOnly: d(mineAll, theirsAll).slice(0, 4), dxfOnly: d(theirsAll, mineAll).slice(0, 4) },
          "the landing distributions differ by more than the one known file difference",
        ).toEqual({ dwgOnly: ["1.560171"], dxfOnly: ["1.020617"] });
      }
    });

    /**
     * ⚠⚠ **A LANDING OF ZERO IS OMITTED, not written** — an override of `0` is a
     * shoulder of no length, and an absent field is *"this note does not
     * override the style"*. **They are different statements.**
     *
     * ⛔ **That branch is UNEXERCISED and this case says so rather than pretending
     * otherwise.** Every leader in both corpus drawings carries a landing, so
     * *"leaders without one carry no override"* is vacuously true here — an
     * earlier version of this test asserted it and passed over an empty set.
     * What is asserted instead is the FACT that makes it vacuous, so the day a
     * drawing with a zero landing arrives, this fails and asks for the real case.
     */
    it("⛔ every leader in this corpus HAS a landing — so the zero case is untested", () => {
      const { a, b } = load();
      const missing = (es: Record<string, unknown>[]) =>
        es.filter(
          (e) => (e.overrides as { leaderLanding?: number } | undefined)?.leaderLanding === undefined,
        ).length;
      expect(missing(a), "a leader without a landing exists now — test the zero case").toBe(0);
      expect(missing(b), "the twin has one — test the zero case").toBe(0);
    });

    /**
     * ⛔⛔ **MTEXT CODES ARE REDUCED, through the DXF path's own reducer.** The
     * string stream hands back MTEXT SOURCE: **32 of 127 notes carried an
     * `\\A1;` alignment code**, and the two readers disagreed on exactly those
     * until `plainFromMText` — whose own note says *"ONE reducer, not two"* —
     * was called here too.
     */
    it("⛔⛔ no note carries a raw MTEXT control code", () => {
      const { a } = load();
      const raw = a.map(textOf).filter((t) => /\\[A-Za-z]/.test(t));
      expect(raw.slice(0, 3), `${raw.length} notes still carry MTEXT source`).toEqual([]);
    });
  },
  60_000,
);
