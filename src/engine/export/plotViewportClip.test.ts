import { describe, expect, test } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../scene/entity";
import { makeViewportFields, PAPER_SIZES, viewportLoop } from "../scene/layout";
import { newLayer } from "../scene/layer";
import { pt } from "../geometry/vec";
import { plotSheet, type PlotSink } from "./plotSheet";
import type { PlotPrimitive } from "./plotGeometry";
import type { Point } from "../geometry/vec";
import { PdfSink } from "./plotPdf";

/**
 * ⚠⚠ **DOES A PLOTTED SHEET CLIP ITS VIEWPORT?**
 *
 * An acceptance pass measured a 24×36 sheet's page stream and reported **zero
 * `W n` clip operators**, with 70% of path coordinates off-page. This answers
 * the question in two halves rather than by parsing a PDF: **does `plotSheet`
 * ASK for a clip, and does `PdfSink` EMIT one when asked.**
 *
 * ⚠ Parsing the saved bytes was the first approach and it measured nothing —
 * pdf-lib's content stream is not readable text in the file, so a search for
 * operators found none whether they were there or not. **A search that cannot
 * see its subject returns zero for the wrong reason**, which is exactly the
 * shape of the report this file exists to check.
 */
function sheeted() {
  const d = new Drawing("d1", "D");
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  return { d, layout };
}

/** A sheet with a small window onto model geometry far larger than it. */
function overflowing() {
  const { d, layout } = sheeted();
  d.setActiveSpace("model");
  // ⚠ 4800 units across, seen through a window 8 paper-inches wide at 1:48 —
  // a hundred inches of paper trying to fit into eight.
  d.add(makeLine(d.nextId(), pt(-2400, -2400), pt(2400, 2400), d.activeLayer));
  d.setActiveSpace(layout.id);
  const v: ViewportEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(10, 8), 8, 6, { target: pt(0, 0), scale: 1 / 48 }),
  };
  d.add(v);
  // Paper-space content OUTSIDE the window, as a title block is.
  d.add(makeLine(d.nextId(), pt(28, 2), pt(34, 2), d.activeLayer));
  return { d, layout, v };
}

/** A sink that records the calls rather than drawing anything. */
function recording() {
  const clips: (readonly { x: number; y: number }[])[] = [];
  let pops = 0;
  let drawn = 0;
  const sink: PlotSink = {
    draw: () => {
      drawn++;
    },
    pushClip: (loop) => {
      clips.push(loop.map((p) => ({ x: p.x, y: p.y })));
    },
    popClip: () => {
      pops++;
    },
  };
  return { sink, clips, count: () => ({ pops, drawn }) };
}

describe("⚠⚠ plotSheet ASKS for a clip", () => {
  test("a sheet with a viewport pushes one, with the window's own loop", () => {
    const { d, layout, v } = overflowing();
    const r = recording();
    plotSheet(d, layout, r.sink, {});
    expect(r.count().drawn, "nothing was drawn — the walk did not run").toBeGreaterThan(0);
    expect(r.clips.length, "no clip was pushed for the viewport").toBe(1);
    // ⚠ The window's OWN loop, not a page rectangle: `viewportLoop` is the same
    // accessor the screen clips through, so the sheet and the monitor cannot
    // show different shapes.
    expect(r.clips[0]).toEqual(viewportLoop(v).map((p) => ({ x: p.x, y: p.y })));
  });

  test("⚠ every push is paired with a pop", () => {
    const { d, layout } = overflowing();
    const r = recording();
    plotSheet(d, layout, r.sink, {});
    expect(r.count().pops).toBe(r.clips.length);
  });

  test("⚠ a sheet with NO viewport pushes none", () => {
    const { d, layout } = sheeted();
    d.setActiveSpace(layout.id);
    d.add(makeLine(d.nextId(), pt(2, 2), pt(30, 20), d.activeLayer));
    const r = recording();
    plotSheet(d, layout, r.sink, {});
    expect(r.clips.length).toBe(0);
    expect(r.count().drawn).toBeGreaterThan(0);
  });
});

/**
 * ⚠⚠ **PAPER OR MODEL, BY PROVENANCE — NOT BY GEOMETRY.**
 *
 * An acceptance pass measured 47 of 99 on-page ink points outside the viewport
 * rectangle and **threw the number away**, because a title block, a watermark
 * and a scale bar are paper-space content that is SUPPOSED to be outside it and
 * their measure could not tell legitimate content from spill. **That was the
 * right call and this is the instrument it lacked.**
 *
 * ⚠ `plotSheet` emits paper-space entities with no clip on the stack and each
 * viewport's model geometry between a `pushClip` and its `popClip`. **So the
 * sink's own protocol carries the provenance**, and nothing has to guess from
 * where a point landed.
 */
function partitioned() {
  const clips: (readonly Point[])[] = [];
  const paper: PlotPrimitive[] = [];
  const model: { primitive: PlotPrimitive; loop: readonly Point[] }[] = [];
  const stack: (readonly Point[])[] = [];
  const sink: PlotSink = {
    draw: (p) => {
      const top = stack[stack.length - 1];
      if (top) model.push({ primitive: p, loop: top });
      else paper.push(p);
    },
    pushClip: (loop) => {
      clips.push(loop);
      stack.push(loop);
    },
    popClip: () => {
      stack.pop();
    },
  };
  return { sink, paper, model, clips };
}

/** Every point a primitive puts on the paper. */
function pointsOf(p: PlotPrimitive): readonly Point[] {
  if (p.kind === "stroke") return p.points;
  // ⚠ A FILL carries LOOPS, not points — the first is the outer boundary and
  // the rest are holes. `tsc` caught this; a cast would have silently measured
  // `undefined` and reported every fill as inside every window.
  if (p.kind === "fill") return p.loops.flat();
  if (p.kind === "text") return [p.at];
  return [];
}

const inside = (p: Point, loop: readonly Point[]): boolean => {
  const xs = loop.map((c) => c.x);
  const ys = loop.map((c) => c.y);
  // ⚠ The window's bounding box, not the loop itself: a §9 CLIPPED viewport's
  // loop is a polygon, and this file is asking whether the clip contains the
  // ink at all — a box is the weaker question and the one that cannot produce
  // a false alarm.
  const eps = 1e-6;
  return (
    p.x >= Math.min(...xs) - eps &&
    p.x <= Math.max(...xs) + eps &&
    p.y >= Math.min(...ys) - eps &&
    p.y <= Math.max(...ys) + eps
  );
};

describe("⚠⚠ model geometry cannot land outside its window", () => {
  test("the partition separates the two populations at all", () => {
    const { d, layout } = overflowing();
    const p = partitioned();
    plotSheet(d, layout, p.sink, {});
    // ⚠ A vacuity guard: a partition with an empty side proves nothing, and
    // BOTH sides must be populated for the assertion below to mean anything.
    expect(p.paper.length, "no paper-space ink — the title block case is untested").toBeGreaterThan(
      0,
    );
    expect(p.model.length, "no model ink — the spill case is untested").toBeGreaterThan(0);
  });

  /**
   * ⚠⚠ **THE GATE — AND MY FIRST VERSION OF IT ASSERTED SOMETHING FALSE.**
   *
   * I wrote *"every model primitive lands inside its window"* and it failed:
   * the model line reaches (-40, -42) and (60, 58) in paper units, far outside
   * an eight-inch window on a 36×24 sheet. **That is not a defect — it is the
   * design.** `plotSheet` emits the model's full geometry and relies on the
   * clip to crop it, which is what a PDF clip is FOR.
   *
   * ⚠⚠ **So the guarantee is not about where the ink is. It is that no model
   * ink is ever emitted with nothing clipping it.** A primitive outside the
   * window under a clip is invisible; the same primitive with an empty clip
   * stack prints over the title block. **That is the difference the acceptance
   * session was worried about, stated where it actually lives.**
   *
   * ⚠ And it explains their 70.4% off-page directly: the coordinates ARE off
   * the page, by design, and the clip is what makes that harmless.
   */
  test("⚠⚠ every MODEL primitive is emitted under its window's clip", () => {
    const { d, layout, v } = overflowing();
    const p = partitioned();
    plotSheet(d, layout, p.sink, {});
    const want = viewportLoop(v).map((c) => ({ x: c.x, y: c.y }));
    for (const { loop } of p.model) {
      expect(loop.map((c) => ({ x: c.x, y: c.y }))).toEqual(want);
    }
    // ⚠ The vacuity half: with no model primitives the loop above is empty and
    // every clip in the world would satisfy it.
    expect(p.model.length).toBeGreaterThan(0);
  });

  /**
   * ⚠ **The overshoot is REAL and is left alone deliberately**, pinned so the
   * next reader does not "fix" it. Model ink outside the window is what the
   * clip exists to crop, and trimming it in the walk would be a second answer
   * to a question the format already answers.
   */
  test("⚠ model ink DOES reach outside the window — that is why the clip is required", () => {
    const { d, layout } = overflowing();
    const p = partitioned();
    plotSheet(d, layout, p.sink, {});
    const outside = p.model.flatMap(({ primitive, loop }) =>
      pointsOf(primitive).filter((q) => !inside(q, loop)),
    );
    expect(outside.length, "the fixture no longer overshoots — it tests nothing").toBeGreaterThan(
      0,
    );
  });

  test("⚠ and the paper-space line OUTSIDE the window is untouched by that", () => {
    const { d, layout } = overflowing();
    const p = partitioned();
    plotSheet(d, layout, p.sink, {});
    const loop = p.clips[0]!;
    const away = p.paper.flatMap(pointsOf).filter((q) => !inside(q, loop));
    // ⚠ The title-block case: paper ink outside the window is legitimate, and a
    // measure that counted it as spill would have condemned every sheet.
    expect(away.length, "the fixture has no paper ink outside the window to test with").toBeGreaterThan(
      0,
    );
  });
});

/**
 * ⚠⚠ **THE TWO WAYS `pushClip` COULD BE A NO-OP, ASKED OF THE CODE RATHER THAN
 * OF ONE SHEET.**
 *
 * `PdfSink.pushClip` pushes a graphics state and NO clip when it is handed
 * fewer than three corners — that is the branch which, reached, would emit a
 * viewport's model geometry with nothing cropping it, over the title block.
 * **The question is whether `plotSheet` can ever hand it such a loop.**
 *
 * ⚠ I could not answer that from the acceptance session's sheet and said so.
 * **This answers it for EVERY sheet instead**, which is the stronger form and
 * did not need their file.
 */
describe("⚠⚠ the no-clip branch is unreachable from a real viewport", () => {
  const fields = (over: Record<string, unknown> = {}) => ({
    ...makeViewportFields(pt(10, 8), 8, 6, { target: pt(0, 0), scale: 1 / 48 }),
    ...over,
  });

  test("⚠⚠ viewportLoop NEVER yields fewer than three corners", () => {
    for (const [name, v] of [
      ["plain", fields()],
      ["no boundary", fields({ boundary: undefined })],
      ["empty boundary", fields({ boundary: [] })],
      // ⚠ A boundary with one or two points is DEGENERATE and falls back to the
      // rectangle rather than being used — `viewportLoop` requires three.
      ["one-point boundary", fields({ boundary: [pt(1, 1)] })],
      ["two-point boundary", fields({ boundary: [pt(1, 1), pt(2, 2)] })],
      // ⚠ A zero-size window still has four corners; they coincide, so the clip
      // encloses nothing and the window shows nothing. That is the SAFE
      // direction — a viewport that shows nothing, not ink with no clip.
      ["zero width", fields({ ...makeViewportFields(pt(10, 8), 0, 6, { target: pt(0, 0), scale: 1 }) })],
      ["zero height", fields({ ...makeViewportFields(pt(10, 8), 8, 0, { target: pt(0, 0), scale: 1 }) })],
    ] as const) {
      expect(viewportLoop(v as never).length, name).toBeGreaterThanOrEqual(3);
    }
  });

  /**
   * ⚠ The other candidate: an invisible viewport. `plotSheet` skips it whole —
   * the window AND its model geometry — so there is nothing to clip rather than
   * something unclipped.
   */
  test("⚠ a viewport on an invisible layer plots NOTHING, clipped or not", () => {
    // ⚠ Built ON the hidden layer rather than moved onto it: `Drawing` has no
    // `update`, and a fixture that reached for one would be testing my memory
    // of the API rather than the walk.
    const { d, layout } = sheeted();
    const hidden = newLayer("HIDDEN");
    d.addLayer(hidden);
    d.updateLayer(hidden.id, { on: false });
    d.setActiveSpace("model");
    d.add(makeLine(d.nextId(), pt(-2400, -2400), pt(2400, 2400), d.activeLayer));
    d.setActiveSpace(layout.id);
    d.add({
      id: d.nextId(),
      layerId: hidden.id,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(10, 8), 8, 6, { target: pt(0, 0), scale: 1 / 48 }),
    } as ViewportEntity);
    d.add(makeLine(d.nextId(), pt(28, 2), pt(34, 2), d.activeLayer));
    const p = partitioned();
    plotSheet(d, layout, p.sink, {});
    expect(p.clips.length, "an invisible viewport still pushed a clip").toBe(0);
    expect(p.model.length, "an invisible viewport still plotted its model").toBe(0);
    // ⚠ The vacuity half: the sheet's own paper ink is still there, so the walk
    // ran and this is not a test of an empty drawing.
    expect(p.paper.length).toBeGreaterThan(0);
  });
});

describe("⚠⚠ PdfSink EMITS one when asked", () => {
  /** The operators pdf-lib was handed, as their own class names. */
  async function operatorsFor(loop: readonly { x: number; y: number }[]) {
    const doc = await PDFDocument.create();
    const page = doc.addPage([36 * 72, 24 * 72]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const seen: string[] = [];
    const real = page.pushOperators.bind(page);
    page.pushOperators = (...ops: unknown[]) => {
      for (const o of ops) seen.push(String(o).trim());
      return real(...(ops as Parameters<typeof real>));
    };
    // ⚠ `PdfSink(page, faceFor, unit)` — the page, not the document. Passing the
    // document failed with `this.page.getHeight is not a function`, which is a
    // harness error wearing the shape of a subject failure.
    new PdfSink(page, () => font, 72).pushClip(loop);
    return seen;
  }

  test("⚠⚠ a real loop becomes a CLIP, and the path is discarded rather than stroked", async () => {
    const ops = await operatorsFor([
      { x: 1, y: 1 },
      { x: 5, y: 1 },
      { x: 5, y: 4 },
      { x: 1, y: 4 },
    ]);
    /**
     * ⚠⚠ **`W` then `n`, as their OWN TOKENS.** This is the assertion the
     * acceptance report needed and could not make from the saved file: pdf-lib
     * emits each operator separately, so the literal two-character string
     * `"W n"` never appears anywhere — **the search that returned zero could
     * not have returned anything else.**
     */
    const text = ops.join("\n");
    expect(text, "no clip operator").toMatch(/(^|\n)W(\n|$)/);
    expect(text, "the clip path is never discarded — it would also be stroked").toMatch(
      /(^|\n)W\nn(\n|$)/,
    );
    // ⚠ And the loop really is the one handed in: four corners, closed.
    expect(text).toMatch(/(^|\n)q(\n|$)/);
    // ⚠ `String(op)` is the whole line — "5 1 l", not "l". Counted by suffix.
    expect(ops.filter((o) => /\sl$/.test(o)).length, "a four-corner loop draws three lines").toBe(
      3,
    );
    /**
     * ⚠⚠ **THE PATH MUST START, and this case was ADDED after a mutant
     * survived.** Deleting the `moveTo` left `q l l l h W n` — three lines with
     * no current point, which is a malformed clip path — and every assertion
     * above still held: the `W`, the `n`, the `q` and the three `l`s were all
     * still there. **A sequence checked for its members is not checked for
     * being a sequence.**
     */
    expect(ops.filter((o) => /\sm$/.test(o)).length, "the clip path never starts").toBe(1);
    expect(ops[0], "the state must be pushed first").toBe("q");
    expect(ops[1], "the first path operator must be the moveTo").toMatch(/\sm$/);
  });

  /**
   * ⚠ A degenerate loop still pushes a graphics state, because `plotSheet`
   * pairs every push with a pop and a sink that skipped one would unbalance the
   * stack for everything after it.
   */
  test("⚠ a degenerate loop pushes state but no clip", async () => {
    const ops = await operatorsFor([{ x: 1, y: 1 }, { x: 2, y: 2 }]);
    expect(ops.length).toBe(1);
  });
});
