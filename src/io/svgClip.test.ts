import { describe, expect, it } from "vitest";
import { importSvg } from "./svgImport";
import { SVG_CLIP_UNSUPPORTED } from "./svgClip";
import type { EntityId, Entity } from "../engine/scene/entity";

/**
 * ⚠⚠ **REAL CLIPPING — the last of the nine, and the only one that was work.**
 *
 * Until this landed, a `clip-path` was counted in `overdrawn` and otherwise
 * ignored: the element arrived whole and Draft drew what the drawing does not
 * show. **The count going down had to mean FIXED, never STOPPED LOOKING**, so
 * every reason a clip cannot be applied still reports — under a key that names
 * the reason rather than under the general one.
 *
 * ## ⚠ Controls, because "X is not imported" is the easy thing to fake
 *
 * Every assertion that geometry was CUT sits beside the same geometry imported
 * without a clip. A shape that failed to import for an unrelated reason would
 * otherwise make every one of these pass while proving nothing — which is how
 * five people were caught today, twice on this seam.
 */

const W = (inner: string) => `<svg viewBox="0 0 100 100">${inner}</svg>`;

const load = (inner: string) => {
  let n = 0;
  const r = importSvg(W(inner), () => `e${++n}` as EntityId);
  if (!r) throw new Error("importSvg returned null for well-formed markup");
  return r;
};

/** The clip that keeps the LEFT half of the sheet: SVG x 0–50. */
const LEFT = `<clipPath id="c"><rect x="0" y="0" width="50" height="100"/></clipPath>`;

const pointsOf = (e: Entity): { x: number; y: number }[] => {
  const any = e as unknown as { vertices?: { x: number; y: number }[]; a?: { x: number; y: number }; b?: { x: number; y: number } };
  if (any.vertices) return any.vertices;
  if (any.a && any.b) return [any.a, any.b];
  return [];
};
const xs = (r: { entities: Entity[] }) => r.entities.flatMap(pointsOf).map((p) => p.x);

/** The surviving runs PER ENTITY — two runs means the clip cut a hole. */
const perEntityX = (r: { entities: Entity[] }): number[][] =>
  r.entities.map((e) => pointsOf(e).map((q) => Number(q.x.toFixed(6))));

describe("⚠⚠ a clip-path is applied, not reported", () => {
  it("⚠ CONTROL — the same line unclipped reaches x = 90", () => {
    const r = load(`<line x1="10" y1="10" x2="90" y2="10"/>`);
    expect(Math.max(...xs(r))).toBeCloseTo(90, 9);
  });

  it("⚠⚠ a line crossing the boundary is CUT at it", () => {
    const r = load(`${LEFT}<line x1="10" y1="10" x2="90" y2="10" clip-path="url(#c)"/>`);
    expect(r.entities, "the line was dropped rather than cut").toHaveLength(1);
    expect(Math.min(...xs(r)), "the inside end moved").toBeCloseTo(10, 9);
    expect(Math.max(...xs(r)), "the cut is not at the boundary").toBeCloseTo(50, 9);
    expect([...r.overdrawn], "an applied clip reported itself").toEqual([]);
  });

  it("a line wholly inside is untouched, and stays a LINE", () => {
    // ⚠ Not merely "the same points": an entity that survives a clip whole must
    // not be downgraded to a polyline, or every clipped drawing loses its
    // entity identity for nothing.
    const r = load(`${LEFT}<line x1="10" y1="10" x2="40" y2="10" clip-path="url(#c)"/>`);
    expect(r.entities).toHaveLength(1);
    expect(r.entities[0]!.type).toBe("line");
    expect(xs(r)).toEqual([10, 40]);
  });

  it("a line wholly outside does not arrive", () => {
    const r = load(`${LEFT}<line x1="60" y1="60" x2="90" y2="90" clip-path="url(#c)"/>`);
    expect(r.entities).toHaveLength(0);
  });

  it("⚠⚠ a shape that leaves and RE-ENTERS becomes two pieces, not one", () => {
    /**
     * The case a naive "keep the inside vertices" implementation gets wrong: it
     * joins the two surviving runs and draws a chord straight across the hole
     * the clip just made. ⚠ The clip here is the MIDDLE band, so the line
     * crosses it once and the two ends are what survive.
     */
    const r = load(
      `<clipPath id="ends"><rect x="0" y="0" width="20" height="100"/><rect x="80" y="0" width="20" height="100"/></clipPath>` +
        `<line x1="0" y1="50" x2="100" y2="50" clip-path="url(#ends)"/>`,
    );
    expect(r.entities, "the two surviving runs were joined into one").toHaveLength(2);
    const ends = r.entities.map((e) => pointsOf(e).map((p) => Math.round(p.x)));
    expect(ends).toEqual([
      [0, 20],
      [80, 100],
    ]);
  });

  it("⚠⚠ nesting INTERSECTS — a clipped group holding a clipped child", () => {
    /**
     * §7.5b's underlay does this one level up and SVG does it here. Applying the
     * regions in turn is the intersection, with no polygon boolean anywhere.
     */
    const r = load(
      `${LEFT}<clipPath id="d"><rect x="0" y="0" width="100" height="25"/></clipPath>` +
        `<g clip-path="url(#c)"><line x1="10" y1="10" x2="90" y2="10" clip-path="url(#d)"/></g>`,
    );
    expect(r.entities).toHaveLength(1);
    // x from the outer clip, and the line survives at all only because y = 10
    // is inside the inner one.
    expect(Math.max(...xs(r))).toBeCloseTo(50, 9);

    // ⚠ CONTROL: move the line out of the INNER clip and nothing survives, so
    // the assertion above is testing both regions rather than only the outer.
    const outside = load(
      `${LEFT}<clipPath id="d"><rect x="0" y="0" width="100" height="25"/></clipPath>` +
        `<g clip-path="url(#c)"><line x1="10" y1="60" x2="90" y2="60" clip-path="url(#d)"/></g>`,
    );
    expect(outside.entities, "the inner clip was not applied").toHaveLength(0);
  });

  it("⚠ the clipPath's OWN transform moves the boundary", () => {
    const r = load(
      `<clipPath id="t" transform="translate(50 0)"><rect x="0" y="0" width="50" height="100"/></clipPath>` +
        `<line x1="10" y1="10" x2="90" y2="10" clip-path="url(#t)"/>`,
    );
    expect(Math.min(...xs(r)), "the boundary did not move with the clipPath").toBeCloseTo(50, 9);
    expect(Math.max(...xs(r))).toBeCloseTo(90, 9);
  });

  it("⚠⚠ a FORWARD reference resolves — the clipPath may come after its use", () => {
    /**
     * SVG allows it, and resolving during the walk instead would apply a clip or
     * not **depending on document order** — a difference nobody would think to
     * test and which no drafter could explain.
     */
    const r = load(`<line x1="10" y1="10" x2="90" y2="10" clip-path="url(#c)"/>${LEFT}`);
    expect(r.entities).toHaveLength(1);
    expect(Math.max(...xs(r))).toBeCloseTo(50, 9);
  });
});

describe("⚠⚠ curves: exact when they survive whole, approximated when cut", () => {
  it("a circle wholly inside stays a CIRCLE", () => {
    const r = load(`${LEFT}<circle cx="25" cy="25" r="10" clip-path="url(#c)"/>`);
    expect(r.entities).toHaveLength(1);
    expect(r.entities[0]!.type, "an untouched circle was flattened").toBe("circle");
    expect(r.approximated).toBe(0);
  });

  it("⚠⚠ a circle that straddles is flattened, and SAYS so", () => {
    /**
     * ⚠ The trade, stated: leaving it whole would be `overdrawn` — the defect
     * this work removes — and dropping it would be a loss the file never asked
     * for. §13.2's third channel is exactly what the middle answer is for.
     */
    const r = load(`${LEFT}<circle cx="50" cy="25" r="20" clip-path="url(#c)"/>`);
    expect(r.entities.length).toBeGreaterThan(0);
    expect(r.entities.every((e) => e.type === "polyline"), "it stayed a circle").toBe(true);
    expect(r.approximated, "a flattened curve was not reported").toBeGreaterThan(0);
    expect(Math.max(...xs(r)), "the cut is not at the boundary").toBeLessThanOrEqual(50 + 1e-6);

    // ⚠ CONTROL: unclipped, the same circle reaches x = 70 and is exact.
    const whole = load(`<circle cx="50" cy="25" r="20"/>`);
    expect(whole.entities[0]!.type).toBe("circle");
    expect(whole.approximated).toBe(0);
  });

  it("a circle wholly outside does not arrive", () => {
    const r = load(`${LEFT}<circle cx="80" cy="25" r="10" clip-path="url(#c)"/>`);
    expect(r.entities).toHaveLength(0);
  });
});

describe("⚠⚠ what cannot be applied is still reported, by REASON", () => {
  it("the reason keys are pinned — they are `overdrawn` keys and the vocabulary is shared", () => {
    expect(Object.values(SVG_CLIP_UNSUPPORTED)).toEqual([
      "clip-path (unresolved)",
      "clip-path (objectBoundingBox)",
      "clip-path (shape)",
      "clip-path (clip-rule)",
    ]);
  });

  it("an unresolvable reference keeps the element and names itself", () => {
    const r = load(`<rect x="10" y="10" width="20" height="20" clip-path="url(#nope)"/>`);
    expect(r.entities, "dropping it would lose geometry the drawing shows").toHaveLength(1);
    expect([...r.overdrawn]).toEqual([[SVG_CLIP_UNSUPPORTED.missing, 1]]);
  });

  it("⚠ `objectBoundingBox` is reported rather than guessed at", () => {
    /**
     * It scales the clip to the element's own bounds, which this reader does not
     * compute. **Guessing would place a boundary confidently in the wrong
     * place**, which is worse than not clipping — the drafter would have no
     * reason to doubt it.
     */
    const r = load(
      `<clipPath id="b" clipPathUnits="objectBoundingBox"><rect x="0" y="0" width=".5" height=".5"/></clipPath>` +
        `<rect x="10" y="10" width="20" height="20" clip-path="url(#b)"/>`,
    );
    expect(r.entities).toHaveLength(1);
    expect([...r.overdrawn]).toEqual([[SVG_CLIP_UNSUPPORTED.units, 1]]);
  });

  /**
   * ⛔⛔ **THE EVEN-ODD HOLE IS CUT — it used to be filled in silently.**
   *
   * The region was the UNION of every loop, so a frame came out solid and a line
   * across the window survived whole. The crossings were already being computed;
   * only the rule deciding which side is inside was missing.
   */
  it("⛔⛔ an even-odd frame cuts its hole, in TWO pieces", () => {
    const frame =
      `<clipPath id="w" clipPathUnits="userSpaceOnUse">` +
      `<path d="M 10,10 H 90 V 70 H 10 Z M 30,30 H 70 V 50 H 30 Z" clip-rule="evenodd"/></clipPath>`;
    const r = load(`${frame}<line x1="0" y1="40" x2="200" y2="40" clip-path="url(#w)"/>`);
    expect(perEntityX(r)).toEqual([[10, 30], [70, 90]]);
    expect([...r.overdrawn], "applied, so there is nothing to report").toEqual([]);
  });

  /**
   * ⛔⛔ **THE CASE THAT SEPARATES THE TWO RULES, and nobody would think to write
   * it.**
   *
   * The SVG default is `nonzero`, NOT even-odd, and with both loops wound the
   * SAME way the rules DISAGREE: nonzero sums to 2 and the middle is solid,
   * even-odd crosses twice and the middle is a hole.
   *
   * ⚠ **A test that only separated "union" from "anything else" could not see
   * the two rules swapped**, because the union answer and the nonzero answer are
   * identical here. This is what catches an implementation that applied even-odd
   * to everything — which would have fixed the specimen and broken the default.
   */
  it("⛔⛔ nonzero is the DEFAULT, and keeps a same-wound middle SOLID", () => {
    const same =
      `<clipPath id="v" clipPathUnits="userSpaceOnUse">` +
      `<path d="M 10,10 H 90 V 70 H 10 Z M 30,30 H 70 V 50 H 30 Z"/></clipPath>`;
    const r = load(`${same}<line x1="0" y1="40" x2="200" y2="40" clip-path="url(#v)"/>`);
    expect(perEntityX(r), "no rule given, so nonzero: winding 2, no hole").toEqual([
      [10, 30, 70, 90],
    ]);
  });

  /**
   * ⚠ Where the two rules AGREE they must both cut — so the nonzero path is
   * exercised producing a HOLE as well as producing a solid. Reversing the inner
   * loop makes the windings cancel.
   */
  it("⚠ nonzero cuts the hole when the inner loop winds the other way", () => {
    const opp =
      `<clipPath id="u" clipPathUnits="userSpaceOnUse">` +
      `<path d="M 10,10 H 90 V 70 H 10 Z M 30,50 H 70 V 30 H 30 Z"/></clipPath>`;
    const r = load(`${opp}<line x1="0" y1="40" x2="200" y2="40" clip-path="url(#u)"/>`);
    expect(perEntityX(r)).toEqual([[10, 30], [70, 90]]);
  });

  /**
   * ⚠⚠ `clip-rule` is a PER-SHAPE INHERITABLE property, not an attribute of
   * `<clipPath>` — so it is read from the child, from the clip path it inherits
   * from, and from `style=` as loudly as from the attribute.
   */
  it("⚠ the rule is read from style=, and inherited from the clipPath", () => {
    const d = `d="M 10,10 H 90 V 70 H 10 Z M 30,30 H 70 V 50 H 30 Z"`;
    const styled = `<clipPath id="w" clipPathUnits="userSpaceOnUse"><path ${d} style="clip-rule:evenodd"/></clipPath>`;
    expect(perEntityX(load(`${styled}<line x1="0" y1="40" x2="200" y2="40" clip-path="url(#w)"/>`))).toEqual(
      [[10, 30], [70, 90]],
    );

    const inherited = `<clipPath id="h" clipPathUnits="userSpaceOnUse" clip-rule="evenodd"><path ${d}/></clipPath>`;
    expect(
      perEntityX(load(`${inherited}<line x1="0" y1="40" x2="200" y2="40" clip-path="url(#h)"/>`)),
      "stated on the clipPath and inherited by the child",
    ).toEqual([[10, 30], [70, 90]]);
  });

  /**
   * ⛔ **The honesty survives the fix.** A rule this reader does not know falls
   * back to `nonzero` — the SVG default, and the likeliest right answer — and
   * SAYS so, rather than letting a confident wrong boundary through in silence.
   */
  it("⛔ a clip-rule this reader does not know is reported, not guessed", () => {
    const odd =
      `<clipPath id="q" clipPathUnits="userSpaceOnUse">` +
      `<path d="M 10,10 H 90 V 70 H 10 Z M 30,30 H 70 V 50 H 30 Z" clip-rule="wibble"/></clipPath>`;
    const r = load(`${odd}<line x1="0" y1="40" x2="200" y2="40" clip-path="url(#q)"/>`);
    expect([...r.overdrawn]).toEqual([[SVG_CLIP_UNSUPPORTED.rule, 1]]);
    expect(perEntityX(r), "and it fell back to nonzero rather than refusing").toEqual([
      [10, 30, 70, 90],
    ]);
  });

  it("⚠ an EMPTY clipPath clips everything away and is not an error", () => {
    // Per SVG, and it must not be told apart from a failure by the loop count —
    // a clipPath whose shapes were all refused is a failure and this is not.
    const r = load(`<clipPath id="empty"></clipPath><rect x="10" y="10" width="20" height="20" clip-path="url(#empty)"/>`);
    expect(r.entities).toHaveLength(0);
    expect([...r.overdrawn]).toEqual([]);
  });
});

