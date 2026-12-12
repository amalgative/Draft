import { describe, expect, it } from "vitest";
import { importSvg } from "./svgImport";
import type { EntityId } from "../engine/scene/entity";

/**
 * ⚠⚠ **§13.2's FOURTH CHANNEL, AND THE NINE THINGS THIS READER USED TO DO
 * SILENTLY.**
 *
 * `overdrawn` exists because two independent readers needed it: the PDF reader
 * drew 6,615 clip boundaries as linework, and this one imported the contents of
 * `<mask>`, `<pattern>` and `<marker>` as visible geometry. **A mask is never
 * painted at all, and its content arrived on the sheet.**
 *
 * ⚠ The channel's test is **"would the source have painted this pixel"**, not
 * "did we parse the element" — which is why `<defs>` is not counted and an
 * ignored `clip-path` is.
 *
 * ## ⚠⚠ EVERY TEST BELOW HAS A CONTROL, AND THAT IS NOT DECORATION
 *
 * Each claim of the form "X is not imported" sits beside a fixture proving the
 * same reader DOES import the same shape without X. **An audit's fixtures feel
 * throwaway and are exactly where a false negative hides**: a rect that never
 * imported for an unrelated reason would make every one of these pass while
 * proving nothing.
 */

const W = (inner: string, attrs = `viewBox="0 0 100 100"`) => `<svg ${attrs}>${inner}</svg>`;

const load = (inner: string, attrs?: string) => {
  let n = 0;
  const r = importSvg(W(inner, attrs), () => `e${++n}` as EntityId);
  if (!r) throw new Error("importSvg returned null for well-formed markup");
  return r;
};

const RECT = `<rect x="10" y="10" width="20" height="20"/>`;
const LINE = `<line x1="0" y1="0" x2="1" y2="1"/>`;
const ys = (r: ReturnType<typeof load>) =>
  r.entities.flatMap((e) => (e as unknown as { vertices?: { y: number }[] }).vertices ?? []).map((v) => v.y);

describe("⚠⚠ definitions are not painted where they are written", () => {
  it("⚠ CONTROL — <defs> was always right, which is why the fix is three names", () => {
    const r = load(`<defs><rect x="0" y="0" width="9" height="9"/></defs>${LINE}`);
    expect(r.entities, "the defs rect arrived, so the mechanism is broken").toHaveLength(1);
  });

  for (const [name, markup] of [
    ["mask", `<mask id="m"><rect x="0" y="0" width="9" height="9"/></mask>`],
    ["pattern", `<pattern id="p"><rect x="0" y="0" width="9" height="9"/></pattern>`],
    ["marker", `<marker id="k"><path d="M0 0 L9 9"/></marker>`],
  ] as const) {
    it(`⚠⚠ a <${name}>'s contents do not arrive as linework`, () => {
      // A mask is never painted; a pattern tiles inside a fill; a marker repeats
      // at every vertex. None of the three appears once at its own coordinates.
      const r = load(`${markup}${LINE}`);
      expect(r.entities, `the <${name}> content was imported`).toHaveLength(1);
    });
  }

  it("⚠ CONTROL — the same rect DOES import outside a definition", () => {
    // Without this, the three tests above would pass if <rect> never imported.
    expect(load(`<rect x="0" y="0" width="9" height="9"/>${LINE}`).entities).toHaveLength(2);
  });
});

describe("⚠⚠ what is ignored is REPORTED, in the channel that names the direction", () => {
  it("⚠⚠ a clip that CAN be applied reports nothing — the count means fixed", () => {
    /**
     * ⚠ This test asserted the opposite until `svgClip.ts` landed: the rect
     * arrived whole and `overdrawn` held one `clip-path`. **A shrinking count
     * must mean fixed rather than stopped looking**, so what changed here is
     * the behaviour and not the reporting — the rect is now genuinely cut.
     */
    const r = load(
      `<clipPath id="c"><rect x="0" y="0" width="5" height="5"/></clipPath>` +
        `<rect x="10" y="10" width="20" height="20" clip-path="url(#c)"/>`,
    );
    expect(r.entities, "the rect lies wholly outside the clip").toHaveLength(0);
    expect([...r.overdrawn], "an applied clip is not a report").toEqual([]);
    expect([...r.unsupported]).toEqual([]);
  });

  it("⚠⚠ a clip that CANNOT be applied stays reported, named by the reason", () => {
    const missing = load(`<rect x="10" y="10" width="20" height="20" clip-path="url(#nope)"/>`);
    expect(missing.entities, "the element was dropped instead of reported").toHaveLength(1);
    expect([...missing.overdrawn]).toEqual([["clip-path (unresolved)", 1]]);

    const bbox = load(
      `<clipPath id="b" clipPathUnits="objectBoundingBox"><rect x="0" y="0" width=".5" height=".5"/></clipPath>` +
        `<rect x="10" y="10" width="20" height="20" clip-path="url(#b)"/>`,
    );
    expect(bbox.entities).toHaveLength(1);
    expect([...bbox.overdrawn]).toEqual([["clip-path (objectBoundingBox)", 1]]);
  });

  it("an ignored mask is overdrawn", () => {
    const r = load(`<mask id="m"><rect x="0" y="0" width="9" height="9"/></mask><line x1="0" y1="0" x2="1" y2="1" mask="url(#m)"/>`);
    expect([...r.overdrawn]).toEqual([["mask", 1]]);
  });

  it("⚠ counted where it is IGNORED, not where the definition sits", () => {
    // One unresolvable reference used by three elements is three elements drawn
    // too large. Counting definitions would have said "1" — the `text: 91`
    // error, which counts the record rather than the consequence.
    const r = load(`<rect x="1" y="1" width="2" height="2" clip-path="url(#gone)"/>`.repeat(3));
    expect(r.overdrawn.get("clip-path (unresolved)")).toBe(3);
  });

  it("⚠⚠ a marker is a LOSS, and a pattern is deliberately silent beside it", () => {
    /**
     * A marker is geometry — an arrowhead on a leader is linework a drafter
     * needs — and none of it arrives. A pattern is PAINT, and this reader
     * imports no paint at all: reporting a pattern fill while a flat `fill`
     * goes unmentioned would imply flat fills arrive.
     */
    const marked = load(`<marker id="k"><path d="M0 0 L9 9"/></marker><line x1="0" y1="0" x2="1" y2="1" marker-end="url(#k)"/>`);
    expect([...marked.unsupported]).toEqual([["marker", 1]]);

    const patterned = load(`<pattern id="p"><rect x="0" y="0" width="9" height="9"/></pattern><rect x="1" y="1" width="2" height="2" fill="url(#p)"/>`);
    expect([...patterned.unsupported], "paint is uniformly unreported").toEqual([]);
    expect([...patterned.overdrawn]).toEqual([]);
  });

  it("a clean file reports nothing in any channel", () => {
    const r = load(RECT);
    expect([...r.overdrawn]).toEqual([]);
    expect([...r.unsupported]).toEqual([]);
    expect([...r.skipped]).toEqual([]);
  });
});

describe("⚠⚠ placement — the two silent ones", () => {
  it("⚠⚠ a transform on the ROOT <svg> moves the drawing, as it does on a <g>", () => {
    /**
     * `walk` applies each CHILD's transform, so the root's own — legal in SVG 2
     * — reached nothing. The identical translate moved a drawing on a `<g>` and
     * did nothing on the root: **a placement error with no channel**, which is
     * the shape a drafter cannot see.
     */
    const grouped = load(`<g transform="translate(50 0)"><rect x="0" y="0" width="10" height="10"/></g>`);
    const rooted = importSvg(
      `<svg viewBox="0 0 100 100" transform="translate(50 0)"><rect x="0" y="0" width="10" height="10"/></svg>`,
      (() => {
        let n = 0;
        return () => `e${++n}` as EntityId;
      })(),
    )!;
    const xs = (r: { entities: unknown[] }) =>
      (r.entities as { vertices?: { x: number }[] }[]).flatMap((e) => e.vertices ?? []).map((v) => v.x);
    expect(xs(grouped), "the control did not move, so this test proves nothing").toContain(50);
    expect(xs(rooted), "the root's own transform was dropped").toEqual(xs(grouped));
  });

  it("⚠⚠ an SVG with no viewBox and no height lands ABOVE the axis", () => {
    /**
     * The fallback flipped about `y = 0` and put the whole drawing below it —
     * **the outcome `rootTransform`'s own comment calls wrong.** Prose
     * describing the failure the code beneath it performs.
     *
     * ⚠ The viewport is genuinely unknown, so the flip is taken about the
     * content's own extent, which is what a viewBox would have produced.
     */
    const none = importSvg(`<svg>${RECT}</svg>`, (() => {
      let n = 0;
      return () => `e${++n}` as EntityId;
    })())!;
    const got = (none.entities as { vertices?: { y: number }[] }[]).flatMap((e) => e.vertices ?? []).map((v) => v.y);
    expect(got.length, "nothing imported, so this proves nothing").toBeGreaterThan(0);
    expect(Math.min(...got), "the drawing is below the axis").toBe(0);

    // ⚠ CONTROL: with a viewBox the drawing keeps the viewBox's own placement,
    // so the fallback has not been applied to files that do not need it.
    expect(Math.min(...ys(load(RECT))), "the viewBox case moved").toBe(70);
  });

  it("⚠ a height without a viewBox still flips about the height", () => {
    const r = load(RECT, `width="100" height="100"`);
    expect(Math.min(...ys(r))).toBe(70);
  });
});

describe("⚠⚠ not painted by any viewer, therefore not imported", () => {
  it("⚠ CONTROL — the same rect imports when it is shown", () => {
    expect(load(RECT).entities).toHaveLength(1);
  });

  for (const [label, markup] of [
    ["display attribute", `<rect x="10" y="10" width="20" height="20" display="none"/>`],
    ["display in style", `<rect x="10" y="10" width="20" height="20" style="display:none"/>`],
    ["a hidden group", `<g display="none">${RECT}</g>`],
    ["visibility hidden", `<rect x="10" y="10" width="20" height="20" visibility="hidden"/>`],
    ["opacity zero", `<rect x="10" y="10" width="20" height="20" opacity="0"/>`],
  ] as const) {
    it(`${label} does not arrive`, () => {
      expect(load(markup).entities, "the file said not to show this").toHaveLength(0);
    });
  }

  it("⚠⚠ but a visible child of a hidden group DOES — visibility is overridable", () => {
    /**
     * The one that separates `visibility` from `display`. Treating them the same
     * would drop geometry the drawing shows, which is the opposite error and a
     * worse one.
     */
    const r = load(`<g visibility="hidden"><rect x="10" y="10" width="20" height="20" visibility="visible"/></g>`);
    expect(r.entities).toHaveLength(1);
  });

  it("nothing hidden is reported in any channel", () => {
    // ⚠ Not `overdrawn` — that is for what Draft DID draw — and not a loss,
    // because the drawing does not contain it. A count would fire on every
    // export with a hidden layer.
    const r = load(`<g display="none">${RECT}</g>`);
    expect([...r.overdrawn]).toEqual([]);
    expect([...r.unsupported]).toEqual([]);
  });
});

describe("⚠⚠ counters name losses, not elements", () => {
  it("a <text> with three tspans is ONE loss", () => {
    // It reported {text: 1, tspan: 3} — four losses for one string, which is the
    // same error as counting show-operators instead of strings.
    expect([...load(`<text x="1" y="1"><tspan>A</tspan><tspan>-</tspan><tspan>101</tspan></text>`).unsupported]).toEqual([
      ["text", 1],
    ]);
  });

  it("⚠ but a tspan OUTSIDE a text is still reported", () => {
    // The fix is not descending into <text>, not deleting `tspan` from the list.
    expect([...load(`<tspan>hello</tspan>`).unsupported]).toEqual([["tspan", 1]]);
  });

  it("⚠⚠ a <switch> paints ONE branch and is not reported as a loss", () => {
    /**
     * Both halves were wrong at once: every branch arrived as overlapping
     * geometry, AND `switch` was counted in `unsupported` beside content that
     * had in fact been imported.
     */
    const r = load(`<switch>${RECT}<rect x="50" y="50" width="20" height="20"/></switch>`);
    expect(r.entities, "both branches arrived").toHaveLength(1);
    expect([...r.unsupported], "a loss was reported for content that arrived").toEqual([]);
    expect(Math.min(...ys(r)), "the wrong branch was taken").toBe(70);
  });

  it("⚠ and a branch this reader cannot satisfy is passed over", () => {
    const r = load(
      `<switch><rect x="10" y="10" width="20" height="20" requiredExtensions="urn:x"/><rect x="50" y="50" width="20" height="20"/></switch>`,
    );
    expect(r.entities).toHaveLength(1);
    expect(Math.min(...ys(r)), "the unsatisfiable branch was drawn").toBe(30);
  });
});
