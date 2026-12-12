import { describe, expect, it } from "vitest";
import { collectRequests } from "./underlayPlot";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import { makeViewportFields, PAPER_SIZES } from "../engine/scene/layout";
import { newLayer } from "../engine/scene/layer";
import { pt } from "../engine/geometry/vec";

/**
 * Does the RECORDING walk ask for what the DRAWING walk asks for?
 *
 * ⚠⚠ **This was the last item that was an ARGUMENT rather than a measurement.**
 * The pre-pass learns which (underlay, scale) pairs a plot needs by running
 * `plotSheet` with a sink that draws nothing. That removes the drift two
 * separate enumerations would have — but it is not evidence that the recording
 * sink SEES what the drawing sink sees.
 *
 * ⚠ And the failure is silent and misattributes itself: a page the pre-pass
 * never prepared is an underlay missing from one sheet of a forty-sheet issue,
 * which reads as the drawing being wrong rather than the plot.
 */

const underlay = (id: string, layerId = "0", over: Record<string, unknown> = {}): Entity =>
  ({
    id,
    layerId,
    ...DEFAULT_APPEARANCE,
    type: "underlay",
    source: { path: "/plans/A-101.pdf", page: 3 },
    at: pt(0, 0),
    rotation: 0,
    scale: 1,
    size: { width: 40, height: 20 },
    fade: 0.5,
    ...over,
  }) as unknown as Entity;

/** A sheet with `scales.length` windows onto model space, each at its own scale. */
function sheet(scales: number[], layerId = "0", modelUnderlay = underlay("u1")) {
  const d = new Drawing("d1", "D");
  d.addLayer({ ...newLayer("NOPLOT"), plot: false });
  d.addMany([modelUnderlay]);
  const layout = d.addLayout("Sheet", PAPER_SIZES["ANSI-A"].size);
  layout.paper = { width: 8.5, height: 11 };
  d.addManyTo(
    layout.id,
    scales.map(
      (scale, i) =>
        ({
          id: d.nextId(),
          layerId,
          ...DEFAULT_APPEARANCE,
          ...makeViewportFields(pt(3, 2 + i * 3), 3, 2, { target: pt(0, 0), scale }),
        }) as Entity,
    ),
  );
  return { d, layout };
}

describe("the recording walk asks for what the drawing walk would draw", () => {
  it("finds the underlay a viewport shows, at that viewport's scale", () => {
    const { d, layout } = sheet([0.15]);
    const found = collectRequests(d, [layout]);
    expect(found).toHaveLength(1);
    expect(found[0].entity.id).toBe("u1");
    expect(found[0].lengthScale).toBeCloseTo(0.15, 9);
  });

  it("⚠⚠ finds ONE page TWICE when two viewports show it at different scales", () => {
    // The case the whole per-viewport ruling exists for, and the one a recorder
    // could plausibly miss by keying on the entity and stopping. Missing it
    // means the detail view silently reuses the key plan's soft raster.
    const found = collectRequests(d2(), [l2()]);
    expect(found).toHaveLength(2);
    expect(new Set(found.map((f) => f.lengthScale)).size).toBe(2);
    expect(new Set(found.map((f) => f.entity.id))).toEqual(new Set(["u1"]));
  });

  it("⚠ asks ONCE when two viewports show it at the SAME scale", () => {
    // The teeth for the test above: if the pair were keyed on the viewport
    // rather than on the scale, this would be two, and every sheet with a
    // repeated view would embed the same image twice.
    const { d, layout } = sheet([0.15, 0.15]);
    expect(collectRequests(d, [layout])).toHaveLength(1);
  });

  it("⚠⚠ STILL asks through a viewport on a non-plotting layer", () => {
    /**
     * ⚠⚠ **I wrote this test the other way round and it failed, and the FAILURE
     * was right.** I expected a NOPLOT viewport to suppress its contents, so
     * the recorder should ask for nothing.
     *
     * ⚠ Measured instead of assumed: `plotSheet` emits the model geometry
     * through that viewport and suppresses only the BORDER. That is the reference
     * application's behaviour and it is **the way every office hides a viewport
     * frame** — a non-plotting layer for the windows.
     *
     * ⚠⚠ **So "fixing" the recorder to match my expectation would have made
     * underlays vanish from every sheet drawn the standard way**, silently, and
     * it would have looked like the drawing being wrong rather than the plot.
     * The recorder agreeing with the drawing walk is the whole property; that it
     * agreed where I did not is the strongest evidence I have that running the
     * real walk was the right design.
     */
    const { d, layout } = sheet([0.15], "NOPLOT");
    const found = collectRequests(d, [layout]);
    expect(found).toHaveLength(1);
    expect(found[0].lengthScale).toBeCloseTo(0.15, 9);
  });

  it("⚠ a PAPER-SPACE underlay is found too, at the sheet's own scale", () => {
    // No viewport, no ambiguity, and no special case in the code — the same
    // call with a different number. This is the assertion that says so.
    const d = new Drawing("d2", "D");
    const layout = d.addLayout("Sheet", PAPER_SIZES["ANSI-A"].size);
    layout.paper = { width: 8.5, height: 11 };
    d.addManyTo(layout.id, [underlay("p1")]);
    const found = collectRequests(d, [layout]);
    expect(found).toHaveLength(1);
    expect(found[0].entity.id).toBe("p1");
    expect(found[0].lengthScale).toBeCloseTo(1, 9);
  });

  it("a drawing with no underlays asks for nothing", () => {
    const d = new Drawing("d3", "D");
    const layout = d.addLayout("Sheet", PAPER_SIZES["ANSI-A"].size);
    expect(collectRequests(d, [layout])).toEqual([]);
  });
});

/** Two windows onto the same model underlay, at 1:1 and at 1:20. */
let shared: ReturnType<typeof sheet> | null = null;
const both = () => (shared ??= sheet([1, 0.05]));
const d2 = () => both().d;
const l2 = () => both().layout;
