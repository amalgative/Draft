import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { draftSentenceFor } from "./bsplineRefusalMap";
import type { BSpline } from "./bspline";

/**
 * ⚠⚠ **The mapping must be COMPLETE, and completeness is checked against the
 * KERNEL'S OWN SOURCE rather than against a list written beside it.**
 *
 * A list of keys maintained by hand next to the mapping would agree with the
 * mapping by construction and say nothing — that is a round trip compared with
 * itself. This reads `nurbsCurve`'s source out of `node_modules` and extracts
 * every key it can actually emit.
 *
 * ⚠ So the day the kernel adds a refusal, this fails HERE rather than putting
 * `geometry.refuse.somethingNew` in front of a drafter. Nothing in the kernel
 * can know that Draft renders its keys as sentences; this gate is the only place
 * that knowledge lives.
 */
const SOURCE = "node_modules/@amalgative/geometry-kernel/src/nurbs/curve.ts";

/** Every `geometry.refuse.*` key `nurbsCurve` emits, read from the kernel. */
function keysInKernel(): string[] {
  const src = readFileSync(SOURCE, "utf8") as string;
  /**
   * ⚠ Comments stripped first. A key named in prose — "unlike
   * `geometry.refuse.emptyDomain`, this…" — is not a key the function EMITS, and
   * counting it would demand a Draft sentence for a refusal that cannot happen.
   * Six instruments in this project have been caught scanning comments.
   */
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  return [...new Set([...code.matchAll(/refuse\(\s*"(geometry\.refuse\.[a-zA-Z]+)"/g)].map((m) => m[1]!))];
}

const spline = (): BSpline =>
  ({
    degree: 3,
    controls: [
      { x: 0, y: 0 },
      { x: 1, y: 2 },
      { x: 3, y: 2 },
      { x: 4, y: 0 },
    ],
    knots: [0, 0, 0, 0, 1, 1, 1, 1],
  }) as BSpline;

describe("§5.3 every kernel curve refusal has a Draft sentence", () => {
  it("⚠ the sweep is reading the kernel — an empty extraction would pass vacuously", () => {
    const keys = keysInKernel();
    expect(keys.length).toBeGreaterThan(8);
    // And one that certainly exists, so a broken regex cannot report success.
    expect(keys).toContain("geometry.refuse.knotsNotNonDecreasing");
  });

  it("⚠⚠ no key reaches a drafter without a sentence", () => {
    const missing = keysInKernel().filter((k) => draftSentenceFor(k, spline()) === null);
    expect(
      missing,
      "the geometry kernel can emit these and Draft has no wording for them, so a " +
        "drafter would see the raw key. Add each to `bsplineRefusalMap.ts`. ⚠ A new " +
        "refusal in the kernel is a breaking change for Draft's UI even when no " +
        "behaviour moves, and this is the only place that fact is recorded.",
    ).toEqual([]);
  });

  it("⚠ an unknown key returns NULL rather than itself", () => {
    // Returning the key would render as a message and look deliberate. The
    // caller has to decide what to do about not having one.
    expect(draftSentenceFor("geometry.refuse.notARealKey", spline())).toBeNull();
    expect(draftSentenceFor("", spline())).toBeNull();
  });

  it("the numbered sentences carry the SPLINE's figures, not the kernel's", () => {
    const s = { ...spline(), degree: 5 } as BSpline;
    expect(draftSentenceFor("geometry.refuse.tooFewControlPoints", s)).toContain("degree-5");
    expect(draftSentenceFor("geometry.refuse.knotCountMismatch", s)).toContain("found 8");
  });

  it("⚠ both degree failures say the same thing, as Draft always has", () => {
    const s = spline();
    expect(draftSentenceFor("geometry.refuse.degreeBelowOne", s)).toBe("degree must be 1 or more");
    expect(draftSentenceFor("geometry.refuse.degreeNotAnInteger", s)).toBe("degree must be 1 or more");
  });
});
