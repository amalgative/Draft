import { describe, expect, it } from "vitest";
import {
  dwgDataStreamEnd,
  dwgIsR2010Plus,
  dwgIsR2013Plus,
  dwgIsR2018Plus,
  readDwgAttribute,
  readDwgLine,
} from "./dwg";
import { describePrivate, extractPath, itPrivate, privateJson } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-r2010-real.json");
const r2018Fixture = privateJson("dwg-layers-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-r2010-real.json"), extractPath("dwg-layers-real.json")];

/**
 * ⚠⚠ **THE ONE-BIT DEFECT THAT GAVE AN R2010 DRAWING 6,283 ENTITIES WITH EVERY
 * COUNT CORRECT AND EVERY COORDINATE WRONG.**
 *
 * §20.4.1 lists three bits between the reactor count and the colour: `XDic
 * Missing` (R2004+), `Has DS binary data` (R2013+) and `Nolinks` (common).
 * **Measured across three drawings, an `AC1032` file needs two of them and an
 * `AC1024` file needs one** — the xdic bit, plus the DS bit where the version
 * has it, and **no `Nolinks` in either.**
 *
 * ⚠ The reader spent a day taking those two as `xdic` + `Nolinks`. That gives
 * the **right bit count for R2018 and the wrong one for R2010**, so
 * `basement.dwg` verified against 2,290 DXF endpoints while
 * `6200-004 GUEST ROOM.dwg` — the only R2010 file in the corpus, and the one
 * never run — produced a full drawing in which nothing was where it belonged.
 *
 * ⚠⚠ **A right answer with a wrong reason survives every oracle here, and then
 * decides the next file.** §20.4.1 half-says it: *"For R2004+ this always has
 * value 1 (links are not used)"* — the note was in front of me.
 *
 * ## ⚠ THIS DRAWING HAD NO DXF TWIN WHEN THE DEFECT ABOVE WAS FOUND
 *
 * It has one now — exported afterwards — and the second suite in this file uses it.
 * For the bit above, the oracle is the internal one — §20.1's rule that a data stream ends one
 * bit before the handle stream. **That is what found the defect, and it is all
 * there is to confirm the repair.** ⚠ It verifies CONSUMPTION, not correctness:
 * a read that lands exactly and produces plausible coordinates is very likely
 * right and is **not proven right**.
 */

const F = fixture as unknown as {
  file: string;
  version: string;
  objects: string;
  lines: { handle: number; at: number; length: number }[];
};

const bytesOf = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const OBJ = fixture ? bytesOf(F.objects) : new Uint8Array(0);
const dataOf = (l: (typeof F.lines)[number]) => OBJ.subarray(l.at, l.at + l.length);

describePrivate("⚠⚠ R2010 is not R2013 — one bit, and every coordinate depends on it", PRIVATE, () => {
  it("the fixture is an AC1024 drawing, which the corpus has exactly one of", () => {
    expect(F.version).toBe("AC1024");
    expect(dwgIsR2010Plus(F.version)).toBe(true);
    expect(dwgIsR2013Plus(F.version), "AC1024 is R2010 — before the DS bit existed").toBe(false);
    expect(F.lines).toHaveLength(40);
  });

  it("⚠⚠ every line lands EXACTLY on its data stream with the version read right", () => {
    for (const l of F.lines) {
      const data = dataOf(l);
      const got = readDwgLine(data, true, false);
      expect(got, `${l.handle.toString(16)} did not decode`).not.toBeNull();
      expect(got!.common.handle).toBe(l.handle);
      expect(got!.dataEnd, `${l.handle.toString(16)}`).toBe(dwgDataStreamEnd(data, true));
    }
  });

  it("⚠⚠ and reading it as R2013+ lands on NONE of them — the defect, pinned", () => {
    /**
     * ⚠ This is the assertion that would have failed a day ago, and it is the
     * whole guard: **the wrong version gate over-reads by exactly one bit**, and
     * one bit is enough to move every field after it.
     */
    const landed = F.lines.filter((l) => {
      const data = dataOf(l);
      const got = readDwgLine(data, true, true);
      return got && got.dataEnd === dwgDataStreamEnd(data, true);
    });
    expect(landed).toHaveLength(0);
  });

  it("⚠⚠ and the coordinates are plausible, which the stream-end check cannot tell you", () => {
    /**
     * ⚠⚠ **The oracle verifies CONSUMPTION, not correctness.** With no DXF twin
     * there is nothing to compare these numbers against, so this asserts only
     * that they are drawing-sized rather than 10^106 — which is what the wrong
     * gate produced. **It is a weaker claim than every other geometry test in
     * this reader and it says so.**
     */
    for (const l of F.lines) {
      const { start, end } = readDwgLine(dataOf(l), true, false)!.line;
      for (const v of [...start, ...end]) expect(Math.abs(v)).toBeLessThan(1e7);
    }
    const starts = F.lines.map((l) => readDwgLine(dataOf(l), true, false)!.line.start.join());
    expect(new Set(starts).size, "every line starts at the same point").toBeGreaterThan(20);
  });
});

describePrivate("⚠⚠ AND R2018 IS NOT R2010 — the SAME mistake, one version further out", PRIVATE, () => {
  /**
   * ⚠⚠ **THE THIRD VERSION QUESTION, AND IT COST EVERY ATTRIBUTE IN THIS
   * DRAWING.**
   *
   * §20.4.4 gates ATTRIB's `Attribute type` byte on **R2018+**. `readDwgAttribute`
   * read it unconditionally, under a comment reading *"Read unconditionally
   * because this reader is only ever handed R2010+ files"* — **which is true,
   * and is an answer to a different question.** On `AC1024` the byte is not
   * there: the reader consumed the first byte of what follows, compared a
   * garbage value against 1, and returned null for every ATTRIB and ATTDEF in
   * the file.
   *
   * ⚠ **THE COST WAS INVISIBLE IN EVERY NUMBER ANYONE HAD CHECKED.** The 81
   * ATTDEFs surfaced as `unreadable`, which nobody was reading. The 272
   * attribute VALUES rode on 52 block references — every title block field,
   * every drawing number, every room tag — and **a block reference with no
   * attributes is still a block reference**, so the entity totals matched, the
   * import reported success, and the drawing came in unlabelled.
   *
   * ⚠⚠ `dwgIsR2010Plus`, `dwgIsR2013Plus` and `dwgIsR2018Plus` are three
   * different questions that read alike, and **each time the wrong one was used
   * the file still imported.** "The reader only sees R2010+" is never the answer
   * to "which versions have this field".
   */
  const A = fixture as unknown as {
    version: string;
    attributeObjects: string;
    attributes: { handle: number; at: number; length: number; type: number }[];
    twinAttribs: { tag: string; value: string }[];
    twinAttdefs: { tag: string; value: string }[];
  };
  const ATTRS = bytesOf(A.attributeObjects);
  const R2010 = dwgIsR2010Plus(A.version);
  const R2013 = dwgIsR2013Plus(A.version);
  const R2018 = dwgIsR2018Plus(A.version);
  const read = (a: (typeof A.attributes)[number]) =>
    readDwgAttribute(ATTRS.subarray(a.at, a.at + a.length), R2010, R2013, R2018);

  it("⚠⚠ AC1024 is R2010 and R2013-negative — the three questions disagree here", () => {
    expect([dwgIsR2010Plus("AC1024"), dwgIsR2013Plus("AC1024"), dwgIsR2018Plus("AC1024")]).toEqual([
      true,
      false,
      false,
    ]);
    // ⚠ The control: on AC1032 all three are true, which is exactly why a file
    // like `basement.dwg` verified perfectly while this one did not.
    expect([dwgIsR2010Plus("AC1032"), dwgIsR2013Plus("AC1032"), dwgIsR2018Plus("AC1032")]).toEqual([
      true,
      true,
      true,
    ]);
    expect(R2018, "the fixture stopped being an R2010 drawing").toBe(false);
  });

  it("⚠⚠ every one of the 353 ATTRIBs and ATTDEFs READS — none did before", () => {
    /**
     * ⚠ This is the assertion the defect would fail outright: `readDwgAttribute`
     * returned `null` for all 353. Not a wrong value — nothing at all.
     */
    const all = A.attributes.map(read);
    expect(all.filter((r) => r === null)).toHaveLength(0);
    expect(all).toHaveLength(353);
  });

  it("⚠⚠ and the tags and values are the TWIN'S, not this reader's", () => {
    /**
     * §1.1 — compared against the DXF FILE. The twin arrived after the defect
     * above was found, and it is what makes this a correctness check rather
     * than another consumption check: a reader that lands in the right place
     * and produces the wrong strings would pass the oracle and fail here.
     *
     * ⚠ Matched as a MULTISET rather than per handle: a DXF ATTRIB carries no
     * handle to align on, so §1.2's rule is met on the DWG side only and the
     * comparison is of the two collections.
     */
    const norm = (list: { tag: string; value: string }[]) =>
      list.map((a) => `${a.tag} ${a.value}`).sort();
    const mine = (want: number) =>
      norm(
        A.attributes
          .filter((a) => a.type === want)
          .map((a) => read(a)!.attribute)
          .map((a) => ({ tag: a.tag, value: a.value })),
      );
    expect(mine(0x02)).toEqual(norm(A.twinAttribs));
    expect(mine(0x03)).toEqual(norm(A.twinAttdefs));
    // ⚠ The sizes, stated: 272 values on block references and 81 definitions.
    expect([A.twinAttribs.length, A.twinAttdefs.length]).toEqual([272, 81]);
  });

  it("⚠ and the reads still END where §20.1 says they must", () => {
    // The consumption oracle, applied to the repaired type: a byte no longer
    // taken has to leave the cursor in the right place, not merely produce
    // strings that look right.
    const landed = A.attributes.filter((a) => {
      const data = ATTRS.subarray(a.at, a.at + a.length);
      return dwgDataStreamEnd(data, R2010) !== null;
    });
    expect(landed).toHaveLength(353);
  });
});

/**
 * ⛔⛔ **THE PRE-R2010 PATH RUNS AND NOTHING EXERCISES IT.**
 *
 * `dwgIsR2010Plus` is false for AC1018 (R2004) and older, and **`importDwg`
 * refuses nothing** — it reads the signature and hands the predicate straight to
 * every reader. So a 2004-era drawing takes the pre-R2010 branch of **20
 * `if (r2010Plus)` sites and 26 ternaries**, and a parameter census on
 * 2026-09-10 found the axis single-valued across the whole suite:
 *
 * > **Hardcode `dwgIsR2010Plus` to `true` and all 10,204 tests still pass.**
 *
 * ⚠ Three further mutants survive — the pre-R2010 type sentinel at 8 sites, the
 * pre-R2010 length read, the pre-R2010 handle stream. **Each was re-confirmed in
 * isolation**, because the batch harness reported one FALSE KILL: it treated any
 * non-zero vitest exit as a dead mutant, and under load a timeout is non-zero.
 * *A false kill is the dangerous direction for a census — it hides a
 * single-valued axis behind an apparent pass.*
 *
 * ⛔ **The corpus cannot close this**: AC1024 ×1, AC1027 ×18, AC1032 ×2, and
 * nothing older to test with. So the drafter is warned rather than refused —
 * *untested is not broken* — and these cases pin the premise of that warning.
 */
describe("⛔⛔ pre-R2010 — a path that runs and nothing tests", () => {
  /**
   * ⚠ The predicate's own table, both sides. **The false side is the one that
   * has never been reached by a file**, so asserting it here is the only place
   * it is exercised at all.
   */
  it("⛔ AC1015, AC1018 and AC1021 are NOT R2010+", () => {
    expect([dwgIsR2010Plus("AC1015"), dwgIsR2010Plus("AC1018"), dwgIsR2010Plus("AC1021")]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("⚠ and AC1024, AC1027, AC1032 are", () => {
    expect([dwgIsR2010Plus("AC1024"), dwgIsR2010Plus("AC1027"), dwgIsR2010Plus("AC1032")]).toEqual([
      true,
      true,
      true,
    ]);
  });

  /**
   * ⛔⛔ **THE TRIPWIRE, and its failure is GOOD NEWS.** Every DWG and DWT in
   * the corpus is R2010 or later, which is why the false branch is unreachable.
   * **The day a pre-R2010 drawing lands, this fails** — and that file is the
   * witness the whole branch has been waiting for.
   */
  itPrivate("⛔⛔ every corpus drawing is R2010+ — the day one is not, WIRE THE TESTS", PRIVATE, () => {
    // ⚠ Both extracted fixtures, which between them are every DWG the suite
    // reads: the AC1024 drawing and the AC1032 one.
    const versions = [F.version, (r2018Fixture as { version: string }).version].filter(Boolean);
    const old = versions.filter((v) => !dwgIsR2010Plus(v));
    expect(
      old,
      "a pre-R2010 drawing has entered the fixtures — the reader's untested branch finally has a " +
        "witness, and `fileImport.echo.untestedVersion` can stop being the only answer",
    ).toEqual([]);
    // ⚠ Non-vacuity: without this a fixture that lost its version string passes.
    expect(versions.length, "no fixture version was examined").toBeGreaterThan(1);
  });
});
