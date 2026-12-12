import { describe, expect, it } from "vitest";
import { makeSpline, type SplineEntity } from "./entity";
import { displayFields, editableFields } from "./properties";

/**
 * A drafter can SEE that their curve is the one Draft imported exactly.
 *
 * ⚠⚠ **They could not.** The panel offered nothing for a spline, so an
 * imported 3DM curve — degree, control net, knots and weights held exactly —
 * and a fit-point spline somebody sketched were **indistinguishable in the
 * interface**. The whole value of reading the file exactly was a thing the
 * person we did it for could not see.
 *
 * ⚠ **The panel's standing decision survives and is SCOPED, not overturned:**
 * *"its geometry is a list of points, and a row of numbers is the wrong shape
 * for it"* is still true and there are still no geometry rows. **Degree and
 * control count are IDENTITY.** A rule given an exception without saying so is a
 * rule the next reader deletes.
 *
 * ⚠⚠ **Read-only by construction.** A `ReadingField` has no `set`, so there is
 * nothing an editing path could call by mistake — and `editableFields` returns
 * `Exclude<Field, ReadingField>`, so the PROPERTIES command cannot offer a
 * keyword for a row it could not then change. Both are asserted below, because
 * "it happens not to be editable today" and "it cannot be" are different claims.
 */

const fit = (): SplineEntity =>
  makeSpline(
    "s",
    {
      points: [
        { x: 0, y: 0 },
        { x: 5, y: 1 },
        { x: 10, y: 2 },
      ],
      closed: false,
    },
    "0",
  );

/** A quarter circle as a rational quadratic — what an imported 3DM arc is. */
const imported = (): SplineEntity =>
  makeSpline(
    "s",
    {
      points: [
        { x: 10, y: 0 },
        { x: 7.07, y: 7.07 },
        { x: 0, y: 10 },
      ],
      closed: false,
    },
    "0",
    {
      degree: 2,
      controls: [
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      knots: [0, 0, 0, 1, 1, 1],
      weights: [1, Math.SQRT1_2, 1],
    },
  );

/** A control-vertex curve with no weights — polynomial, not a conic. */
const unweighted = (): SplineEntity => {
  const e = imported();
  const { weights: _dropped, ...rest } = e.nurbs!;
  return { ...e, nurbs: rest };
};

const values = (e: SplineEntity): string[] =>
  displayFields(e).map((f) => (f.kind === "reading" ? f.get(e) : `EDITABLE:${f.label}`));

describe("⚠⚠ a drafter can tell the two kinds of spline apart", () => {
  it("a sketched curve says it is made of FIT POINTS", () => {
    expect(values(fit())).toEqual(["Fit points"]);
  });

  it("an imported one says control vertices, and how many, and at what degree", () => {
    // ⚠ The three facts together. Degree alone would not distinguish it — a fit
    // spline has a degree too — and a control count alone says nothing about
    // whether the curve is the one the file held.
    expect(values(imported())).toEqual(["Control vertices, weighted", "2", "3"]);
  });

  it("⚠⚠ 'weighted' appears only when it is TRUE, and never as a question", () => {
    // The word is a QUALIFIER, not a row. A `Rational: No` line would ask a
    // drafter to interpret a term in order to learn nothing — the answer is no
    // almost always and yes only on imported conics. An absent word is not a
    // question, and this is the assertion that keeps it absent.
    expect(values(unweighted())[0]).toBe("Control vertices");
    expect(values(unweighted())[0]).not.toContain("weighted");
  });
});

describe("⚠⚠ and cannot type into any of them", () => {
  it("every row a spline offers is a READING", () => {
    for (const e of [fit(), imported(), unweighted()]) {
      expect(displayFields(e).every((f) => f.kind === "reading")).toBe(true);
    }
  });

  it("⚠⚠ the PROPERTIES command is offered NONE of them", () => {
    // Not "the command declines to edit them" — it never sees them.
    // `editableFields` returns `Exclude<Field, ReadingField>`, so a keyword for
    // a row with no `set` cannot reach the command line. An editable degree
    // would be `ChangeDegree`, which nobody has built.
    //
    // ⚠⚠ **The stronger assertion cannot be written, and that is the finding.**
    // `.filter((f) => f.kind === "reading")` does not compile here — *"this
    // comparison appears to be unintentional because '"number" | "text" |
    // "toggle" | "choice"' and '"reading"' have no overlap"*. **The type refuses
    // the question**, so what is left to check at runtime is only that the list
    // is the empty one the type already guarantees.
    for (const e of [fit(), imported(), unweighted()]) {
      expect(editableFields(e)).toEqual([]);
    }
  });

  it("⚠ the geometry decision still holds — no row edits a point", () => {
    // The scope, asserted. If someone later adds an editable row here, this
    // fails and they have to say why the standing reason no longer applies
    // rather than quietly leaving a comment that contradicts the code.
    expect(editableFields(imported())).toEqual([]);
  });
});
