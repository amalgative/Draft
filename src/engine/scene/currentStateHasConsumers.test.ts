import { describe, expect, it } from "vitest";

/**
 * ⛔⛔ **EVERY `current*` FIELD ON `Drawing` MUST BE READ BY SOMETHING THAT MAKES
 * GEOMETRY.**
 *
 * On 2026-09-11 `currentTextStyle` was added in `currentHatch`'s exact shape —
 * typed, defaulted, adopted by `adoptFrom`, serialised, round-trip guarded — and
 * **nothing read it.** The status bar could set bold and the next `TEXT` would
 * not be bold. Every gate this repository already had said green, because each
 * one asks whether the field TRAVELS and none asks whether it ARRIVES.
 *
 * ⚠⚠ **That is this project's most-repeated defect**, not a one-off: a renderer
 * nothing called, a Rust command with no caller, a `setConstraints` that
 * typechecks and does nothing, `dimCommands.ts:213`'s own note about a function
 * that *"was undoable, and had ZERO CALLERS"*. The shape is always the same —
 * the producer is complete and correct and no consumer exists.
 *
 * ⚠ Source text rather than behaviour, deliberately. A behavioural test needs a
 * command harness per field and would be written once per field; this is one
 * question asked of all of them, and a new `currentX` is enrolled by existing.
 * It cannot prove the consumer is CORRECT — only that one exists, which is the
 * thing that was missing.
 */
/**
 * ⚠⚠ **"No tests" is not a green, and it renders almost identically to one.**
 *
 * The first version of this file matched `import.meta.glob` keys against
 * `/scene/drawing.ts`. The keys are relative to THIS file — `"./drawing.ts"` —
 * so the match found nothing, the destructure threw while the module was being
 * evaluated, and vitest reported **`Tests  no tests`** with the suite otherwise
 * looking ordinary.
 *
 * ⛔ **The vacuity check below would have caught it, and could not: it is inside
 * the module that never finished loading.** A check cannot defend the load of
 * its own file. The only defence is reading the count — a suite that reports no
 * tests has told you nothing, and has told you so quietly.
 */
const SOURCES = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/**
 * Files that merely STORE or CARRY the value, so a read there proves nothing.
 *
 * ⚠ Matched on the BASENAME. `import.meta.glob` keys are relative to this file —
 * `"./drawing.ts"`, not `"../../engine/scene/drawing.ts"` — and my first version
 * matched on `/scene/drawing.ts`, found nothing, and threw before a single
 * assertion ran. The vacuity check below is what would have caught it had the
 * file collected at all.
 */
const base = (f: string): string => f.slice(f.lastIndexOf("/") + 1);
const PLUMBING = /^(drawing|amdr|currentText|hatch|adoptFrom)[A-Za-z]*\.tsx?$/;

describe("current* drawing state has a consumer", () => {
  const drawing = Object.entries(SOURCES).find(([f]) => base(f) === "drawing.ts")![1];

  /** `get currentFoo()` on `Drawing` — the fields a status bar can set. */
  const fields = [...drawing.matchAll(/^\s{2}get (current[A-Z]\w*)\(/gm)].map((m) => m[1]);

  it("⚠ the sweep found the fields at all — vacuity first", () => {
    // A regex that matched nothing would make every assertion below pass.
    expect(fields.length, "get currentX() accessors on Drawing").toBeGreaterThan(4);
    expect(fields).toContain("currentHatch");
    expect(fields).toContain("currentTextStyle");
  });

  /**
   * ⛔ **EMPTY, AND IT GOT THAT WAY BY FAILING.**
   *
   * `currentDimStyle` was exempted here for one commit, with its reason, its
   * owner and a date — and the entry asserted the gap was **still absent**, so
   * the moment `dimCommands.ts` gained its consumer this test went red and told
   * whoever ran it that the exemption had outlived its reason. That is the
   * exemption working rather than breaking.
   *
   * ⚠ **Keep the shape if another is ever needed.** An exemption that merely
   * skips a case is invisible the day it stops being true; one that asserts the
   * absence it documents cannot be.
   */
  const EXEMPT = new Map<string, string>();

  for (const field of fields) {
    it(`${field} is read where geometry is made`, () => {
      const readers = Object.entries(SOURCES)
        .filter(([f]) => !PLUMBING.test(base(f)) && !f.includes(".test."))
        .filter(([, src]) => src.includes(`.${field}`))
        .map(([f]) => f);
      if (EXEMPT.has(field)) {
        // ⚠ Asserted as still-absent, so the exemption cannot outlive the gap:
        // once somebody wires it this test fails and the entry must come out.
        expect(readers, `${field} is exempt (${EXEMPT.get(field)}) — is it still?`)
          .toHaveLength(0);
        return;
      }
      expect(readers.length, `${field} is stored and nothing reads it`).toBeGreaterThan(0);
    });
  }
});
