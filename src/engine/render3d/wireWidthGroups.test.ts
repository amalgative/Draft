import { describe, expect, it } from "vitest";
import { groupByWidth } from "./wireWidthGroups";
import { buildWireframe } from "./wireframe";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * ⛔ **§16.7's LINEWEIGHT in the 3D pane.**
 *
 * WebGL ignores `gl.lineWidth`, so an edge is one pixel whatever LWT says. Edges
 * become screen-space quads (`LineSegments2`) — and `LineMaterial.linewidth` is a
 * SINGLE UNIFORM, so the drawing splits into one batch per width.
 *
 * ⚠⚠ §16.7's note said the obstacle was "a real chunk of code and bundle". It is
 * not: `LineSegments2` and `LineMaterial` ship inside the three version already
 * installed. The obstacle is that lineweight varies per ENTITY and a material has
 * one width.
 */

const LAYER = "0";
/** Two lines, each with its own lineweight in mm, as a built wireframe. */
const wireOf = (weights: readonly number[]) => {
  const ents = weights.map((_, i) =>
    makeLine(String(i), pt(i * 10, 0), pt(i * 10 + 5, 0), LAYER),
  );
  const mm = new Map(ents.map((e, i) => [e.id, weights[i]]));
  return buildWireframe(ents, {
    tolerance: 0.01,
    colorOf: (e) => (e.id === "0" ? "#ff0000" : "#00ff00"),
    widthOf: (e) => mm.get(e.id) ?? 0,
  });
};

describe("⛔ groupByWidth splits a drawing by screen width", () => {
  it("⚠ nothing in, nothing out", () => {
    const empty = buildWireframe([], { tolerance: 0.01, colorOf: () => "#fff" });
    expect(groupByWidth(empty, true)).toEqual([]);
  });

  /**
   * ⛔⛔ **LWT OFF IS ONE BATCH, and that is the whole performance argument.**
   * With lineweight display off every segment is hairline, so the pane builds
   * exactly the geometry it built before this feature existed.
   */
  it("⛔⛔ LWT off collapses every weight into a single hairline batch", () => {
    const g = groupByWidth(wireOf([0.13, 2.0]), false);
    expect(g).toHaveLength(1);
    expect(g[0].widthPx).toBe(1);
    expect(g[0].segmentCount).toBe(2);
  });

  it("⛔ LWT on separates two different weights", () => {
    const g = groupByWidth(wireOf([0.13, 2.0]), true);
    expect(g).toHaveLength(2);
    expect(g.map((x) => x.segmentCount)).toEqual([1, 1]);
  });

  /** ⚠ Ascending, so the result is stable and the heaviest lines draw last. */
  it("⚠ batches come back thinnest first", () => {
    const g = groupByWidth(wireOf([2.0, 0.13]), true);
    expect(g.map((x) => x.widthPx)).toEqual([...g.map((x) => x.widthPx)].sort((a, b) => a - b));
  });

  /**
   * ⛔⛔ **THE ASSERTION A COUNT CANNOT MAKE.** Segment totals can sum perfectly
   * while every segment sits in the wrong batch — a partition cannot see its own
   * misclassification. So this checks WHICH segment landed where, by its position
   * and its colour, not how many did.
   */
  it("⛔⛔ each segment lands in its OWN batch, checked by content", () => {
    // Line "0" is red at x=0..5 and thin; line "1" is green at x=10..15 and thick.
    const g = groupByWidth(wireOf([0.13, 2.0]), true);
    const thin = g[0];
    const thick = g[g.length - 1];
    expect(thin.widthPx).toBeLessThan(thick.widthPx);

    expect([...thin.positions.slice(0, 3)], "the thin batch holds the wrong line").toEqual([
      0, 0, 0,
    ]);
    expect([...thick.positions.slice(0, 3)], "the thick batch holds the wrong line").toEqual([
      10, 0, 0,
    ]);
    // ⚠ Colour travels with the segment, so a batch that took the right geometry
    // and the wrong colours would still be wrong — and would look right in a
    // count.
    expect(thin.colors[0], "thin batch lost its red").toBeCloseTo(1, 6);
    expect(thin.colors[1]).toBeCloseTo(0, 6);
    expect(thick.colors[0], "thick batch lost its green").toBeCloseTo(0, 6);
    expect(thick.colors[1]).toBeCloseTo(1, 6);
  });

  /**
   * ⚠⚠ Keyed on the PIXEL width, not the millimetre one: everything at or under
   * the hairline floor converts to the same single pixel, and separate batches for
   * those would be extra draw calls producing identical output.
   */
  it("⚠ weights that render identically share one batch", () => {
    const g = groupByWidth(wireOf([0, 0.05]), true);
    expect(g, "0.00mm and 0.05mm both draw hairline and should not split").toHaveLength(1);
    expect(g[0].widthPx).toBe(1);
  });

  /** ⚠ Nothing is lost or duplicated — the weak half, kept alongside the strong one. */
  it("⚠ every segment survives exactly once", () => {
    const wire = wireOf([0.13, 2.0]);
    const total = groupByWidth(wire, true).reduce((n, x) => n + x.segmentCount, 0);
    expect(total).toBe(wire.segmentCount);
  });

  /**
   * ⚠ A caller that never passed `widthOf` gets hairline, not zero-width — the
   * behaviour every consumer of `buildWireframe` had before §16.7.
   */
  it("⚠ a wireframe built without widthOf is all hairline", () => {
    const w = buildWireframe([makeLine("a", pt(0, 0), pt(1, 0), LAYER)], {
      tolerance: 0.01,
      colorOf: () => "#fff",
    });
    const g = groupByWidth(w, true);
    expect(g).toHaveLength(1);
    expect(g[0].widthPx).toBe(1);
  });
});
