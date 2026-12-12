import { describe, expect, it } from "vitest";
import { makeArc, makeCircle, makeLine, makePolyline, type Entity } from "../scene/entity";
import { pt, type Point } from "./vec";
import { trimEntity } from "./trim";

/**
 * §6.8's "no intersections" — the [OPEN] that was DECIDED IN CODE and never
 * written down, and whose two options were not alternatives.
 *
 * The section asked us to "decide between ignoring the click and deleting the
 * whole entity", recommending ignore. ⚠ **IGNORE IS WHAT THE CODE ALREADY DID,
 * and the other option was never on the table.** Deleting the whole entity needs
 * a click bounded by cuts at BOTH ends, and `bracket` skips any parameter at an
 * end — "endpoints are not cuts" — so the branch that would return it cannot be
 * reached. A bounded click SPLITS. The [OPEN] read as a choice between two
 * behaviours and was really a choice between one behaviour and one that the
 * kernel does not offer.
 *
 * ⚠ **And the built answer is BETTER than the recommendation**: it ignores AND
 * SAYS WHY. "Ignore" alone is a click that changes nothing and reports nothing,
 * which is the silent-failure shape this project has been bitten by repeatedly —
 * §6.9's No Trim adding nothing, a refused mutation reported as success.
 *
 * None of this was gated, so the behaviour could have been "simplified" away by
 * anyone reading the [OPEN] as still open. It is gated now.
 */

const ids = () => {
  let n = 0;
  return () => `new${n++}`;
};

/** Far away and not crossing anything, so it bounds nothing. */
const FAR: Entity[] = [makeLine("far", pt(500, 500), pt(600, 600), "0")];

describe("§6.8: a target with NO intersections is ignored, and says why", () => {
  // ⚠ Every curve type, because each has its own trim path and its own copy of
  // the message — `trim.ts` has three and `trimPolyline.ts` two. A gate over one
  // of them would say nothing about the others, which is the "second copy of a
  // rule" family this project keeps finding.
  const cases: [string, Entity, Point?][] = [
    ["a line", makeLine("l", pt(0, 0), pt(10, 0), "0")],
    ["an arc", makeArc("a", { center: pt(0, 0), radius: 5, startAngle: 0, endAngle: 2 }, "0")],
    ["a circle", makeCircle("c", pt(0, 0), 5, "0")],
    [
      "a polyline",
      makePolyline(
        "p",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0 },
          { x: 10, y: 10, bulge: 0 },
        ],
        false,
        "0",
      ),
    ],
  ];

  for (const [name, target] of cases) {
    it(`ignores ${name}, with a reason rather than in silence`, () => {
      const out = trimEntity(target, FAR, pt(5, 0), ids());
      expect(out.kind).toBe("none");
      if (out.kind !== "none") return;
      // The PROPERTY, not the spelling: a drafter must be told something about
      // intersections, so they know the pick landed and the geometry did not.
      expect(out.reason).toMatch(/intersection/i);
      expect(out.reason.length).toBeGreaterThan(10);
    });
  }

  it("ignores it with NO cutters at all, not merely with distant ones", () => {
    // The distant-cutter fixture above could pass on a code path that finds
    // cutters and rejects them. This one has nothing to find.
    const out = trimEntity(makeLine("l", pt(0, 0), pt(10, 0), "0"), [], pt(5, 0), ids());
    expect(out.kind).toBe("none");
  });
});

describe("§6.8: the other option was never on the table", () => {
  it("SPLITS rather than deleting when the click sits between two cutters", () => {
    // ⚠ The vacuity guard for everything above, and the heart of the correction
    // to §6.8. The section weighed "ignore the click" against "delete the whole
    // entity" as two readings of one case. Deleting is not what the kernel does
    // with a bounded click — it splits — and the delete branch could not be
    // reached at all (see the note in `trim.ts`). The [OPEN] was choosing
    // between one real option and one the code does not offer.
    const target = makeLine("l", pt(0, 0), pt(10, 0), "0");
    const cutters: Entity[] = [
      makeLine("c1", pt(3, -5), pt(3, 5), "0"),
      makeLine("c2", pt(7, -5), pt(7, 5), "0"),
    ];
    expect(trimEntity(target, cutters, pt(5, 0), ids()).kind).toBe("split");
  });

  it("MODIFIES when only one side of the click is bounded", () => {
    // The third outcome, so "none" above is not simply what every fixture gives.
    const target = makeLine("l", pt(0, 0), pt(10, 0), "0");
    const cutters: Entity[] = [makeLine("c", pt(4, -5), pt(4, 5), "0")];
    expect(trimEntity(target, cutters, pt(1, 0), ids()).kind).toBe("modified");
  });

  it("treats a cutter touching an ENDPOINT as no cut at all", () => {
    // ⚠ `bracket` skips any parameter at an end — "endpoints are not cuts" — and
    // that rule is what makes the delete branch unreachable, so it is worth a
    // test of its own rather than being an implementation detail nobody records.
    // A cutter through both ends bounds the whole line and still trims nothing.
    const target = makeLine("l", pt(0, 0), pt(10, 0), "0");
    const cutters: Entity[] = [
      makeLine("c1", pt(0, -5), pt(0, 5), "0"),
      makeLine("c2", pt(10, -5), pt(10, 5), "0"),
    ];
    expect(trimEntity(target, cutters, pt(5, 0), ids()).kind).toBe("none");
  });
});
