import { describe, expect, it } from "vitest";
import { plotSheet, type PlotSink } from "./plotSheet";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../scene/entity";
import { makeViewportFields, PAPER_SIZES } from "../scene/layout";
import { newLayer } from "../scene/layer";
import { pt } from "../geometry/vec";
import type { PlotPrimitive } from "./plotGeometry";

/**
 * §9's window frame on PAPER — an object that obeys its layer (decided
 * 2026-08-12).
 *
 * ⚠⚠ **`plotPrimitives` returned nothing for a viewport until then**, under a
 * comment calling the frame "a screen aid, not part of the plot". That is a
 * defensible position, it was taken in code rather than decided, and it is not
 * the conventional one — where a viewport is an object on a layer whose border plots when
 * that layer plots, and **the way every office suppresses it is a non-plotting
 * layer**. The old behaviour therefore removed the control in BOTH directions:
 * a drafter who wanted the border could not have one, and a drafter who moved
 * the windows to a no-plot layer to hide it found nothing had changed, which
 * reads as the layer flag being broken rather than as a deliberate design.
 *
 * ⚠ Found by RENDERING a viewport sheet, not by reading the code — the plot
 * preview and the PDF agreed with each other throughout, because both come off
 * this one walk. Only the editing surface disagreed, and it strokes the frame
 * in the default stroke colour, so it looks exactly like drawing content.
 */

function collecting(): { sink: PlotSink; strokes: Extract<PlotPrimitive, { kind: "stroke" }>[] } {
  const strokes: Extract<PlotPrimitive, { kind: "stroke" }>[] = [];
  return {
    strokes,
    sink: {
      draw: (p) => {
        if (p.kind === "stroke") strokes.push(p);
      },
      pushClip: () => {},
      popClip: () => {},
    },
  };
}

/**
 * A sheet with one 3 × 2 in window centred at (3, 8), over a model line.
 *
 * The window's corners are therefore x 1.5..4.5 and y 7..9 — deliberately not
 * symmetric about anything on the page, so a frame drawn from the wrong
 * rectangle cannot coincide with the right one.
 */
function sheet(layerId: string) {
  const d = new Drawing("d1", "D");
  d.addLayer({ ...newLayer("NOPLOT"), plot: false });
  d.addMany([makeLine(d.nextId(), pt(-6, 0), pt(6, 0), "0")]);
  const layout = d.addLayout("Sheet", PAPER_SIZES["ANSI-A"].size);
  layout.paper = { width: 8.5, height: 11 };
  const vp: Entity = {
    id: d.nextId(),
    layerId,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(3, 8), 3, 2, { target: pt(0, 0), scale: 0.15 }),
  };
  d.addManyTo(layout.id, [vp]);
  return { d, layout };
}

/** The stroke whose points are the window's four corners, if one was emitted. */
function frameOf(strokes: Extract<PlotPrimitive, { kind: "stroke" }>[]) {
  return strokes.find((s) => {
    const xs = s.points.map((p) => p.x);
    const ys = s.points.map((p) => p.y);
    return (
      Math.abs(Math.min(...xs) - 1.5) < 1e-9 &&
      Math.abs(Math.max(...xs) - 4.5) < 1e-9 &&
      Math.abs(Math.min(...ys) - 7) < 1e-9 &&
      Math.abs(Math.max(...ys) - 9) < 1e-9
    );
  });
}

describe("a viewport's border is linework that obeys its layer", () => {
  it("plots the window frame when the layer plots", () => {
    const { d, layout } = sheet("0");
    const { sink, strokes } = collecting();
    plotSheet(d, layout, sink, {});
    expect(frameOf(strokes), "no stroke covers the window's rectangle").toBeDefined();
  });

  it("⚠ CLOSES it — a rectangle missing its fourth side still looks like a border", () => {
    // `viewportLoop` hands back the CORNERS, not a closed ring, and a stroke is
    // a polyline. An open loop drops one whole side of the frame, which on a
    // rectangle is invisible next to the three that drew and is exactly the
    // kind of thing nobody checks after seeing a border appear.
    const { d, layout } = sheet("0");
    const { sink, strokes } = collecting();
    plotSheet(d, layout, sink, {});
    const frame = frameOf(strokes)!;
    expect(frame.points.length, "a closed rectangle is five points").toBe(5);
    expect(frame.points[0]).toEqual(frame.points[frame.points.length - 1]);
  });

  it("⚠⚠ plots NO border from a non-plotting layer — the office's own control", () => {
    const { d, layout } = sheet("NOPLOT");
    const { sink, strokes } = collecting();
    plotSheet(d, layout, sink, {});
    expect(frameOf(strokes), "the frame plotted from a no-plot layer").toBeUndefined();
  });

  it("⚠⚠ but the window still SHOWS its model geometry from a non-plotting layer", () => {
    // The layer flag governs the viewport OBJECT's own ink, not what the window
    // looks at. Suppressing the contents as well would make a non-plotting
    // layer erase the drawing — the opposite of what a drafter reaches for it
    // to do, and a way to lose a whole plan without a warning.
    const { d, layout } = sheet("NOPLOT");
    const { sink, strokes } = collecting();
    plotSheet(d, layout, sink, {});
    const inside = strokes.filter(
      (s) => s !== frameOf(strokes) && s.points.some((p) => p.x > 1.5 && p.x < 4.5),
    );
    expect(inside.length, "the model line vanished with the border").toBeGreaterThan(0);
  });
});
