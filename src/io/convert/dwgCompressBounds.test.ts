import { expect, it } from "vitest";
import { compressDwgType2 } from "./dwgCompress";
import { decompressDwgType2 } from "./dwg";
import { describePrivate, extractPath, privateJson } from "../../testing/privateFixtures";
const samples = privateJson("dwg-container-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-container-real.json")];

/**
 * ⛔⛔ **THE BOUND TABLE — AND IT IS MOSTLY RED-BY-DESIGN.**
 *
 * `compressDwgType2` is **literal-only**: it emits no back references at all,
 * so it does not compress, it *frames*. The three properties a real type-2
 * encoder should have, measured against the six committed
 * `draft-fixtures/dwg-container-real.json` pairs on **2026-09-19**:
 *
 * | property | holds? |
 * |---|---|
 * | round trip is exact | ✅ 6 of 6 |
 * | output shorter than its plaintext | ⛔ **0 of 6** — we come out 0.5–0.9% *larger* |
 * | `ours / reference ≤ 1.05` | ⛔ **0 of 6** — the real spread is **1.112 … 2.125** |
 *
 * ⚠⚠ **So the two size clauses are PINNED INVERTED**: this file asserts the
 * known-wrong values, and **each failure message says that its own failure is
 * the good news.** Pinning it this way means the day the matcher lands the
 * suite goes red *here*, pointing at the assertion to rewrite, instead of the
 * table silently continuing to pass while describing a compressor that no
 * longer exists.
 *
 * ⚠ Do not "fix" these by loosening them. A literal-only encoder cannot
 * satisfy them; the fix is the matcher, which is held on a branch because it
 * still violates *"a back reference never points into the body of an earlier
 * match"*.
 */
describePrivate("⛔ literal-only encoder: what it does and does not bound", PRIVATE, () => {
  function bytesOf(b64: string): Uint8Array {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
    return out;
  }

  const FILES = samples as unknown as {
    name: string;
    systemPages: { label: string; payload: string; compressedSize: number }[];
  }[];
  const PAIRS = FILES.flatMap((f) =>
    f.systemPages.map((sp) => ({
      who: `${f.name} ${sp.label}`,
      plain: bytesOf(sp.payload),
      acad: sp.compressedSize,
    })),
  );

  it("⚠ the table covers all six committed pairs, or it is measuring less than it claims", () => {
    expect(PAIRS.map((p) => p.who)).toHaveLength(6);
  });

  it("✅ every round trip is exact — this one is a real invariant", () => {
    for (const p of PAIRS)
      expect(decompressDwgType2(compressDwgType2(p.plain), p.plain.length), p.who).toEqual(p.plain);
  });

  it("⛔ PINNED INVERTED: output is LARGER than its plaintext, on all six", () => {
    for (const p of PAIRS) {
      const ours = compressDwgType2(p.plain).length;
      expect(
        ours,
        `${p.who}: our output is no longer larger than its input. **If the matcher has landed, this failure is the good news** — replace this assertion with \`ours < p.plain.length\` and delete the inversion note in the docblock.`,
      ).toBeGreaterThan(p.plain.length);
      // ⚠ and the overhead is bounded even so: framing costs ~1 byte per 255.
      expect(ours / p.plain.length, `${p.who}: framing overhead grew past 1%`).toBeLessThan(1.01);
    }
  });

  it("⛔ PINNED INVERTED: ours / the reference application's is 1.11 … 2.13, not the ≤ 1.05 a real encoder would hit", () => {
    const worst = { who: "", ratio: 0 };
    for (const p of PAIRS) {
      const ratio = compressDwgType2(p.plain).length / p.acad;
      expect(
        ratio,
        `${p.who}: we now match the reference application's size. **If the matcher has landed, this failure is the good news** — tighten this to \`toBeLessThanOrEqual(1.05)\` and re-measure the table above.`,
      ).toBeGreaterThan(1.05);
      if (ratio > worst.ratio) Object.assign(worst, { who: p.who, ratio });
    }
    // ⚠ The ceiling is the measured worst case (basement/sectionMap, 2.022 →
    // template/sectionMap, 2.125) plus a hair. A regression that made us worse
    // than 2.2x would be a real defect and must not hide inside "it is red
    // anyway", which is the failure mode of every deliberately-failing test.
    expect(worst.ratio, `worst pair is now ${worst.who} at ${worst.ratio.toFixed(3)}`).toBeLessThan(
      2.2,
    );
  });
});
