import { describe, expect, it } from "vitest";
import { importSvg } from "./svgImport";
import type { Entity, EntityId } from "../engine/scene/entity";

/**
 * ⚠⚠ **SVG's SECOND LOSS CHANNEL, AND THE SILENT DEFECT THAT MADE IT NECESSARY.**
 *
 * §13.2 gives an importer three channels — `unsupported` for what Draft cannot
 * represent, `skipped` for a record that is broken, `approximated` for usable
 * geometry with a caveat — and until 2026-09-05 this importer had only the first
 * and the third. Everything that belonged in the middle fell out of the file: a
 * `<rect width="abc">`, a `<circle r="-3">`, a one-point `<polyline>` all
 * produced no entity and no report, and the import announced success.
 *
 * ## ⚠ The worst of it was not a drop at all
 *
 * `parseTransform` collected its arguments by matching NUMBERS across the whole
 * list, so a non-numeric token was not matched and every later argument **shifted
 * one position left**. `translate(bogus,3)` produced output byte-identical to
 * `translate(3,0)` — a y-translation silently became an x-translation. Nothing
 * was lost, so there was no absence to notice; the drawing was simply in the
 * wrong place and looked entirely correct. That is worse than an unreported drop,
 * and it is why the first test below compares two whole imports rather than
 * checking a count.
 *
 * ⚠ **Counting arguments does not fix it**, which is the trap in the obvious
 * repair: `translate(5)` is legal SVG meaning `translate(5,0)`, so a length check
 * cannot tell one legal argument from two with one broken. The fix is to
 * tokenise and reject — which is what `svgPath.ts` already did, so the shape was
 * borrowed from a sibling rather than invented.
 *
 * ## ⚠⚠ What these tests must NOT do
 *
 * Fire on a well-formed file. §13.2 says a warning a drafter learns to ignore is
 * worse than none, so the last test here imports well-formed markup and asserts
 * the channel stays EMPTY. Measured across the 83 real SVGs on this machine, the
 * new channel reports nothing at all and the entity count is unchanged at 2189.
 */

const W = (inner: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`;

const load = (inner: string) => {
  let n = 0;
  const r = importSvg(W(inner), () => `e${++n}` as EntityId);
  if (!r) throw new Error("importSvg returned null for well-formed markup");
  return r;
};

const line = (e: Entity | undefined) => e as Extract<Entity, { type: "line" }> | undefined;
const LINE = `<line x1="0" y1="0" x2="10" y2="0"/>`;

describe("a malformed transform argument", () => {
  it("⚠ no longer shifts the remaining arguments onto the wrong axis", () => {
    // THE REGRESSION TEST FOR THE DEFECT. Before the fix these two were
    // identical, because `bogus` vanished and `3` slid into its place.
    const bad = line(load(`<g transform="translate(bogus,3)">${LINE}</g>`).entities[0])!;
    const shifted = line(load(`<g transform="translate(3,0)">${LINE}</g>`).entities[0])!;
    expect(bad.a.x).not.toBe(shifted.a.x);
    // The malformed function is discarded entirely, so the geometry lands where
    // it would with no transform at all — wrong, but honestly wrong and reported.
    const none = line(load(LINE).entities[0])!;
    expect(bad.a).toEqual(none.a);
    expect(bad.b).toEqual(none.b);
  });

  it("reports it as SKIPPED — broken — rather than unsupported", () => {
    const r = load(`<g transform="translate(bogus,3)">${LINE}</g>`);
    expect([...r.skipped]).toEqual([["transform translate()", 1]]);
    expect([...r.unsupported]).toEqual([]);
  });

  it("⚠ still honours translate(5), which is LEGAL SVG meaning translate(5,0)", () => {
    // The trap in the obvious fix. A count-based guard would reject this.
    const r = load(`<g transform="translate(5)">${LINE}</g>`);
    expect(line(r.entities[0])!.a.x).toBe(5);
    expect([...r.skipped]).toEqual([]);
  });

  it("reports an UNKNOWN transform function as unsupported, not broken", () => {
    // The file is well formed; it names something this reader does not do. That
    // is a different fact from a malformed argument and gets the other channel.
    const r = load(`<g transform="wobble(2)">${LINE}</g>`);
    expect([...r.unsupported]).toEqual([["transform wobble()", 1]]);
    expect([...r.skipped]).toEqual([]);
  });
});

describe("a broken shape record is skipped and counted", () => {
  const cases: [string, string, string][] = [
    ["rect with a non-numeric width", `<rect x="0" y="0" width="abc" height="10"/>`, "rect"],
    ["rect with a negative width", `<rect x="0" y="0" width="-10" height="10"/>`, "rect"],
    ["circle with a negative radius", `<circle cx="5" cy="5" r="-3"/>`, "circle"],
    ["ellipse with a negative radius", `<ellipse cx="5" cy="5" rx="-4" ry="2"/>`, "ellipse"],
    ["polyline with an odd coordinate count", `<polyline points="0,0 10,10 20"/>`, "polyline"],
    ["polyline with a non-numeric token", `<polyline points="0,0 10,bogus"/>`, "polyline"],
    ["polygon with one point", `<polygon points="5,5"/>`, "polygon"],
    /**
     * ⚠⚠ **THIS ROW EXISTS BECAUSE A MUTANT SURVIVED.** The row above it —
     * `points="0,0 10,bogus"` — looked like a test of the tokeniser and is not:
     * dropping `bogus` leaves THREE numbers, and the odd-count check catches it
     * without the tokeniser doing anything. Restoring the old number-matching
     * reader left that test green.
     *
     * Here dropping both bad tokens leaves FOUR numbers — an even, plausible
     * list — so the parity check passes it and only a reader that REJECTS a
     * non-numeric token can tell. Without it this imports as a clean two-point
     * polyline and reports nothing.
     */
    ["polyline whose bad tokens leave an EVEN count", `<polyline points="0,0 10,10 bad,bad"/>`, "polyline"],
  ];

  for (const [label, markup, key] of cases) {
    it(label, () => {
      const r = load(markup);
      expect(r.entities).toEqual([]);
      expect(r.skipped.get(key)).toBe(1);
      // ⚠ NOT `unsupported`. Draft can draw a rectangle perfectly well; saying
      // otherwise would be a false statement about Draft rather than the file.
      expect([...r.unsupported]).toEqual([]);
    });
  }
});

describe("⚠ what is legal-but-empty stays SILENT", () => {
  // Each of these draws nothing and is entirely well formed. A channel that
  // fired on them would fire on real files, which is the failure §13.2 names.
  const quiet: [string, string][] = [
    ["a zero-width rect", `<rect x="0" y="0" width="0" height="10"/>`],
    ["a zero-radius circle", `<circle cx="5" cy="5" r="0"/>`],
    ["a circle with no radius at all", `<circle cx="5" cy="5"/>`],
    ["an empty path", `<path d=""/>`],
    ["a path with no d attribute", `<path/>`],
    ["a non-rendering defs block", `<defs><rect width="5" height="5"/></defs>`],
    ["a title", `<title>a drawing</title>`],
  ];
  for (const [label, markup] of quiet) {
    it(label, () => {
      const r = load(markup);
      expect([...r.skipped]).toEqual([]);
      expect([...r.unsupported]).toEqual([]);
    });
  }
});

describe("⚠⚠ a zero-length line is KEPT", () => {
  it("because with a round linecap it draws a visible dot", () => {
    /**
     * ⚠ The first version of this change DROPPED it, carrying `dxfImport.ts`'s
     * rule that a degenerate entity is "an object a drafter can select and never
     * see". The rule is right about a DXF hatch and wrong about an SVG line: a
     * zero-length line with `stroke-linecap="round"` puts a dot on the page.
     *
     * Two of `svgImport.test.ts`'s own tests caught it, because they use exactly
     * this shape as a point probe. Pinned here so the sibling rule is not
     * imported a second time.
     */
    const r = load(`<line x1="50" y1="50" x2="50" y2="50"/>`);
    expect(r.entities).toHaveLength(1);
    expect([...r.skipped]).toEqual([]);
  });
});

describe("an element that would have drawn something", () => {
  it("is counted as unsupported", () => {
    expect([...load(`<tspan>hello</tspan>`).unsupported]).toEqual([["tspan", 1]]);
  });

  it("⚠ but a non-rendering element is NOT — a curated list, never a blanket count", () => {
    // Measured across 83 real SVGs: a blanket count of the default branch would
    // fire on very nearly every file, for elements that draw nothing.
    for (const el of ["style", "script", "metadata", "linearGradient", "filter"]) {
      expect([...load(`<${el}/>`).unsupported]).toEqual([]);
    }
  });
});

describe("the three channels stay distinct", () => {
  it("a file can report all three at once, each in its own channel", () => {
    const r = load(
      `<text x="0" y="0">t</text>` + // unsupported: decided, see §13.2
        `<circle cx="0" cy="0" r="-1"/>` + // skipped: broken
        `<path d="M0 0 A 10 5 0 0 1 10 10"/>`, // approximated: true elliptical arc
    );
    expect([...r.unsupported]).toEqual([["text", 1]]);
    expect([...r.skipped]).toEqual([["circle", 1]]);
    expect(r.approximated).toBe(1);
  });

  it("⚠ a cubic bézier is PRESERVED and reports no approximation", () => {
    // The public comment on `approximated` claimed every bézier was resampled.
    // That stopped being true on 2026-09-03 and the comment did not follow.
    expect(load(`<path d="M0 0 C 10 0 10 10 0 10"/>`).approximated).toBe(0);
  });
});

/**
 * ⚠⚠ **THE CASE WHERE "IT DREW NOTHING" IS AMBIGUOUS, AND WHY IT NEEDED A
 * CHANGE IN `svgPath.ts` RATHER THAN HERE.**
 *
 * `d="M 10 10"` is a legal lone move that draws nothing. `d="M 0 0 L totally
 * bogus Z"` is broken and also draws nothing. **Both return one subpath with
 * zero segments**, so no inspection of `parsePath`'s result can separate them —
 * which is why this branch reported neither for as long as it existed, and a
 * broken path imported as a clean success.
 *
 * The one fact that separates them is whether the scanner consumed the whole
 * string, and only the scanner knows it. `parsePath` reports it through a
 * callback now, matching `parseTransform`'s shape in the sibling file.
 *
 * ⚠ Verified against the 83 real SVGs on this machine BEFORE the change landed:
 * 166 `d` attributes and the signal fires on none of them.
 */
describe("a path whose data goes bad part way through", () => {
  it("⚠ is reported, where a legal path that draws nothing is NOT", () => {
    // The pair that makes the point. Same shape of result, opposite verdicts.
    expect([...load(`<path d="M 0 0 L totally bogus Z"/>`).skipped]).toEqual([["path", 1]]);
    expect([...load(`<path d="M 10 10"/>`).skipped]).toEqual([]);
  });

  it("keeps the geometry BEFORE the bad token, and still reports", () => {
    // `parsePath`'s standing rule: a path with one malformed command still has
    // the drawing before it. Reporting is not a reason to throw that away.
    const r = load(`<path d="M 0 0 L 10 10 @@@"/>`);
    expect(r.entities).toHaveLength(1);
    expect(r.skipped.get("path")).toBe(1);
  });

  it("reports a command that ran out of arguments", () => {
    expect(load(`<path d="M 0 0 L 10"/>`).skipped.get("path")).toBe(1);
  });

  it("reports an unknown command letter", () => {
    expect(load(`<path d="M 0 0 W 5 5"/>`).skipped.get("path")).toBe(1);
  });

  it("⚠ stays silent on the legal forms, including the ones that draw nothing", () => {
    for (const d of [
      "M 10 10", // a lone move
      "M 10 10 Z", // move and close
      "M 0 0 L 10 10", // ordinary
      "M0 0a1 1 0 011 1", // ⚠ glued arc flags — seven values in what looks like five
      "M 0 0 L 10 10   ", // trailing whitespace
    ]) {
      expect([...load(`<path d="${d}"/>`).skipped]).toEqual([]);
    }
  });
});
