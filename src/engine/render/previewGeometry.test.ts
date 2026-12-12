import { describe, expect, it } from "vitest";
import { GHOST_TOLERANCE, lookupContext, previewContext, previewPaths } from "./previewGeometry";
import { Drawing } from "../scene/drawing";
import { flatten, makeCircle, makeLine, type Entity } from "../scene/entity";
import { makeTable } from "../../commands/draw/tableCommands";
import { makeHatchFields } from "../scene/hatch";
import { pt } from "../geometry/vec";

/**
 * ⛔⛔ **A TABLE MOVED WITH NO PREVIEW AT ALL.** It was reported by dragging
 * one; measured, the ghost band held **0 px of ink against 1,328 px in an equal
 * control band**.
 *
 * ⚠⚠ **The cause is a contract collision, not a missing case.** `flatten`
 * answers *"what PATH does this draw"* and feeds TRIM, FILLET, JOIN, DIVIDE and
 * the hatch boundary walker — so it returns nothing for annotation, deliberately
 * and with a written reason per type. The transform ghost asked it a **different
 * question** — *what does this look like* — and got the answer to the first one.
 *
 * ⛔ **The cheap fix is wrong and is refused here**: a table that flattens to its
 * grid is a table TRIM can cut. These tests pin both halves — the ghost appears
 * AND the table stays untrimmable — because a fix that satisfies only the first
 * is the one somebody will reach for.
 */
const drawingWith = (e: Entity): { d: Drawing; ctx: ReturnType<typeof previewContext> } => {
  const d = new Drawing("d", "D");
  d.add(e);
  return { d, ctx: previewContext(d) };
};

const totalPoints = (paths: readonly (readonly unknown[])[]): number =>
  paths.reduce((n, p) => n + p.length, 0);

describe("⛔⛔ every entity that DRAWS something previews as something", () => {
  /** The reported case, and the one the 0-px measurement was taken on. */
  it("⛔ a table previews as its grid, where it previewed as nothing", () => {
    const table = { ...makeTable("T", pt(10, 20), 3, 3, "0") } as Entity;
    const { ctx } = drawingWith(table);
    const paths = previewPaths(table, 0.01, ctx);
    expect(
      paths.length,
      "a table still ghosts as nothing — this is the reported defect itself",
    ).toBeGreaterThan(0);
    expect(
      totalPoints(paths),
      "a table previews as a single degenerate path rather than a grid",
    ).toBeGreaterThan(4);
  });

  /**
   * ⚠ A hatch draws a pattern and has no path of its own. Its ghost is its
   * boundary, which is the thing a drafter is positioning.
   */
  it("⚠ a hatch previews as its boundary", () => {
    const hatch = {
      id: "h",
      layerId: "0",
      ...makeHatchFields(
        [],
        [[pt(0, 0), pt(4, 0), pt(4, 4), pt(0, 4)]],
        { patternName: "ANSI31" },
      ),
    } as unknown as Entity;
    const { ctx } = drawingWith(hatch);
    expect(previewPaths(hatch, 0.01, ctx).length).toBeGreaterThan(0);
  });

  /**
   * ⛔ **THE FALLBACK IS A REAL ANSWER.** Text has an extent and no stroked
   * path, and *where it will land* is the whole question a ghost answers — so a
   * frame says it exactly. This asserts the box is ACTUALLY an extent rather
   * than a degenerate point at the insertion.
   */
  it("⛔ text previews as its extent, not as a point", () => {
    const text = {
      id: "t",
      type: "text",
      layerId: "0",
      at: pt(5, 5),
      content: "DOOR SCHEDULE",
      height: 2,
      rotation: 0,
      styleId: "Standard",
    } as unknown as Entity;
    const { ctx } = drawingWith(text);
    const paths = previewPaths(text, 0.01, ctx);
    expect(paths.length, "text ghosts as nothing").toBeGreaterThan(0);
    const xs = paths.flat().map((p) => p.x);
    const ys = paths.flat().map((p) => p.y);
    expect(
      Math.max(...xs) - Math.min(...xs),
      "the text box has no width, so it is a point rather than an extent",
    ).toBeGreaterThan(0);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0);
  });
});

/**
 * ⛔⛔ **THE CONSTRAINT, WHICH MATTERS AS MUCH AS THE FIX.** The obvious way to
 * make a table ghost is to give `flatten` a table case — and that would make a
 * table something TRIM can cut, FILLET can round and the hatch walker can treat
 * as a boundary. Every one of those would be a worse defect than the missing
 * preview.
 */
describe("⛔⛔ and `flatten` is not widened — annotation stays un-operable", () => {
  it("⛔ a table still flattens to NOTHING", () => {
    const table = { ...makeTable("T", pt(0, 0), 2, 2, "0") } as Entity;
    expect(
      flatten(table, 0.01),
      "a table now has a flattened path, so TRIM, FILLET, JOIN and the hatch " +
        "boundary walker will all treat its grid as geometry to operate on",
    ).toEqual([]);
  });

  it("⛔ and so does a hatch, whose boundary belongs to other entities", () => {
    const hatch = {
      id: "h",
      layerId: "0",
      ...makeHatchFields([], [[pt(0, 0), pt(1, 0), pt(1, 1)]], { patternName: "ANSI31" }),
    } as unknown as Entity;
    expect(flatten(hatch, 0.01)).toEqual([]);
  });
});

describe("⚠ the path types are untouched, which is what makes this safe", () => {
  /**
   * ⚠⚠ **IDENTITY, not equality.** `flatten` is `WeakMap`-cached and returns a
   * frozen array; the preview returns that same array for any entity flatten can
   * answer for. So the common selection — lines, arcs, polylines — costs exactly
   * what it cost before and cannot have changed shape.
   */
  it("⚠ a line's preview IS its flattened path, the same object", () => {
    const line = makeLine("L", pt(0, 0), pt(10, 0), "0");
    const { ctx } = drawingWith(line);
    expect(previewPaths(line, 0.01, ctx)).toBe(flatten(line, 0.01));
  });

  /**
   * ⛔ A point and an xline draw no path ON PURPOSE — a point's symbol is a
   * rendering of a setting, and an xline is infinite and would ghost as whatever
   * the camera happened to be showing. Neither should gain a box.
   */
  it("⛔ a point and an xline still preview as nothing", () => {
    const point = { id: "p", type: "point", layerId: "0", at: pt(3, 3) } as unknown as Entity;
    const xline = {
      id: "x",
      type: "xline",
      layerId: "0",
      at: pt(0, 0),
      dir: pt(1, 1),
    } as unknown as Entity;
    const { ctx } = drawingWith(point);
    expect(previewPaths(point, 0.01, ctx), "a point gained a ghost box").toEqual([]);
    expect(
      previewPaths(xline, 0.01, ctx),
      "an xline ghosts as a box, which would be a lie about an infinite line",
    ).toEqual([]);
  });
});

/**
 * ⛔⛔ **ONE PREVIEW WAS TESSELLATING ITS TWO HALVES AT DIFFERENT DENSITIES, AND
 * THIS IS A DEFECT IN THE FIX ABOVE RATHER THAN IN THE CODE IT FIXED.**
 *
 * `previewPaths` takes a tolerance for the `flatten` half; `PlotContext.tolerance`
 * governs the `plotPrimitives` half. `previewContext` hardcoded `GHOST_TOLERANCE`,
 * so when INSERT and XATTACH asked for a coarser 0.05 — a block may be hundreds
 * of entities — they got **0.05 for the lines and 0.01 for the tables and
 * dimensions in the same ghost.**
 *
 * ⚠⚠ It survived because the test that fixed 0.05 in place measured a **CIRCLE**,
 * which is the flatten half. Nothing curved was reaching the other one, so the
 * assertion could not see the disagreement it was standing next to. The
 * grip-drag preview — which needs a zoom-dependent tolerance rather than a fixed
 * one — is what made the two visibly differ.
 */
describe("⛔⛔ the two halves of a preview share one tolerance", () => {
  it("⛔ previewContext carries the tolerance it is given, not a constant", () => {
    const d = new Drawing("d", "D");
    expect(
      previewContext(d, 0.05).tolerance,
      "the context ignored its tolerance, so the annotation half of every ghost " +
        "is tessellated at GHOST_TOLERANCE regardless of what the caller asked",
    ).toBe(0.05);
    expect(previewContext(d).tolerance, "the default moved").toBe(GHOST_TOLERANCE);
  });

  /**
   * ⚠⚠ **Measured through the ANNOTATION half**, which is the half the circle
   * test could not reach. A blockref holding a circle has no `flatten` of its
   * own, so it goes to `plotPrimitives` and is tessellated by the CONTEXT's
   * tolerance — and a coarser one must produce strictly fewer points.
   */
  it("⛔ and the annotation half actually follows it", () => {
    const d = new Drawing("d", "D");
    d.setBlock({
      id: "B1" as never,
      name: "ROUND",
      basePoint: pt(0, 0),
      entities: [makeCircle("C", pt(0, 0), 10, "0")],
    } as never);
    const ref = {
      id: "R",
      layerId: "0",
      type: "blockref",
      definitionId: "B1",
      at: pt(0, 0),
      rotation: 0,
      scale: { x: 1, y: 1 },
    } as unknown as Entity;

    const fine = previewPaths(ref, 0.001, previewContext(d, 0.001)).flat().length;
    const coarse = previewPaths(ref, 0.05, previewContext(d, 0.05)).flat().length;
    expect(fine, "the blockref reached no geometry at all").toBeGreaterThan(0);
    expect(
      coarse,
      "a coarser tolerance produced the same point count, so the context's " +
        "tolerance is not reaching plotPrimitives and this cannot detect the bug",
    ).toBeLessThan(fine);
  });
});

/**
 * ⚠⚠ **`lookupContext` is for a caller with a block lookup and NO `Drawing`** —
 * the block thumbnail and the version diff. It exists because `PlotContext`'s
 * nine required fields read as "it wants a drawing" and it does not: four are ink
 * the preview overrides, one is the tolerance, one is the lookup the caller
 * holds, and only three are style tables.
 *
 * ⛔ **The styles are DEFAULTS and that is a real limitation, asserted here so it
 * cannot be forgotten**: it is invisible on a 34 px thumbnail and wrong for
 * anything a drafter measures.
 */
describe("⚠⚠ a context from a lookup alone still previews annotation", () => {
  it("⛔ a table previews through lookupContext, with no drawing anywhere", () => {
    const table = { ...makeTable("T", pt(0, 0), 3, 3, "0") } as Entity;
    const paths = previewPaths(table, 0.01, lookupContext(() => undefined, 0.01));
    expect(
      paths.length,
      "a lookup-only context cannot preview a table, so the thumbnail and the " +
        "version diff are back to drawing nothing",
    ).toBeGreaterThan(0);
  });

  it("⚠ and it honours its own tolerance", () => {
    expect(lookupContext(() => undefined, 0.05).tolerance).toBe(0.05);
  });
});
