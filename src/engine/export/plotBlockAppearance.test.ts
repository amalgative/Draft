import { describe, expect, it } from "vitest";
import { plotSheet, POINTS_PER_INCH, type PlotSink } from "./plotSheet";
import { Drawing } from "../scene/drawing";
import { BY_BLOCK, DEFAULT_APPEARANCE, makeCircle, makeLine, type Entity } from "../scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../scene/block";
import { PAPER_SIZES } from "../scene/layout";
import { newLayer } from "../scene/layer";
import { pt } from "../geometry/vec";
import type { PlotPrimitive } from "./plotGeometry";

/**
 * §7.4 on PAPER: the layer-0 rule, ByBlock through a nested reference, a part
 * on a frozen layer, and a non-uniform scale — the plot half of
 * `blockRefPaint.test.ts`, because the screen and the sheet are two walks over
 * the same parts and this repository keeps finding them disagreeing.
 */

type Stroke = Extract<PlotPrimitive, { kind: "stroke" }>;

function plot(d: Drawing, layoutId: string): Stroke[] {
  const strokes: Stroke[] = [];
  const sink: PlotSink = {
    draw: (p) => {
      if (p.kind === "stroke") strokes.push(p);
    },
    pushClip: () => {},
    popClip: () => {},
  };
  plotSheet(d, d.layout(layoutId)!, sink, { pointsPerPaperUnit: POINTS_PER_INCH });
  return strokes;
}

/** A sheet holding `defs`, and one reference to `top` on RED. */
function sheet(defs: BlockDefinition[], top: string, over: Partial<Entity> = {}) {
  const d = new Drawing("d1", "D");
  d.addLayer({ ...newLayer("RED"), color: "#ff0000" });
  d.addLayer({ ...newLayer("OWN"), color: "#0000ff" });
  for (const def of defs) d.setBlock(def);
  const layout = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(layout.id);
  d.addManyTo(layout.id, [
    { id: d.nextId(), layerId: "RED", ...DEFAULT_APPEARANCE, ...makeBlockRefFields(top, pt(10, 10)), ...over } as Entity,
  ]);
  return { d, layoutId: layout.id };
}

/** The colour of the stroke whose points all sit at paper height `y`. */
const colourAtY = (strokes: Stroke[], y: number) =>
  strokes.filter((s) => s.points.every((p) => Math.abs(p.y - y) < 1e-9)).map((s) => s.color);

const threeParts: BlockDefinition = {
  id: "P",
  name: "P",
  basePoint: pt(0, 0),
  entities: [
    makeLine("zero", pt(0, 0), pt(5, 0), "0"),
    { ...makeLine("bb", pt(0, 1), pt(5, 1), "OWN"), color: BY_BLOCK } as Entity,
    makeLine("own", pt(0, 2), pt(5, 2), "OWN"),
  ],
};

describe("§7.4's layer-0 rule and ByBlock reach the paper", () => {
  it("⚠⚠ a layer-0 part plots in the REFERENCE's layer colour", () => {
    const { d, layoutId } = sheet([threeParts], "P");
    const s = plot(d, layoutId);
    expect(colourAtY(s, 10)).toEqual(["#ff0000"]);
    expect(colourAtY(s, 11)).toEqual(["#ff0000"]);
    // Non-vacuity: a part with its own layer keeps it.
    expect(colourAtY(s, 12)).toEqual(["#0000ff"]);
  });

  it("⚠⚠ NESTED: ByBlock takes the INNER reference's colour; layer 0 reaches the outer layer", () => {
    const outer: BlockDefinition = {
      id: "O",
      name: "O",
      basePoint: pt(0, 0),
      entities: [{ id: "n", layerId: "0", ...DEFAULT_APPEARANCE, color: "#ff00ff", ...makeBlockRefFields("P", pt(0, 0)) } as Entity],
    };
    const { d, layoutId } = sheet([threeParts, outer], "O");
    const s = plot(d, layoutId);
    expect(colourAtY(s, 10)).toEqual(["#ff0000"]);
    expect(colourAtY(s, 11)).toEqual(["#ff00ff"]);
    expect(colourAtY(s, 12)).toEqual(["#0000ff"]);
  });

  it("⚠ a part on a FROZEN layer is not plotted — the others are", () => {
    const { d, layoutId } = sheet([threeParts], "P");
    d.updateLayer("OWN", { frozen: true });
    const s = plot(d, layoutId);
    expect(colourAtY(s, 10)).toEqual(["#ff0000"]);
    expect(colourAtY(s, 12)).toEqual([]);
  });

  it("⚠ a layer-0 part still plots when layer 0 is OFF — it is on the reference's layer", () => {
    const { d, layoutId } = sheet([threeParts], "P");
    d.updateLayer("0", { on: false });
    expect(colourAtY(plot(d, layoutId), 10)).toEqual(["#ff0000"]);
  });
});

it("⚠ a text in a {x:2, y:1} reference plots with its STRETCH as a width factor", () => {
  // The screen folds `stretch` into the style (`effectiveTextStyle`); so must the
  // sheet, or the plot draws the label half as wide as the monitor.
  const label: BlockDefinition = {
    id: "T",
    name: "T",
    basePoint: pt(0, 0),
    entities: [{ id: "t", type: "text", layerId: "OWN", ...DEFAULT_APPEARANCE, at: pt(0, 0), content: "AB", height: 1, rotation: 0, styleId: "Standard", hAlign: "left", vAlign: "baseline" } as Entity],
  };
  const { d, layoutId } = sheet([label], "T", { scale: { x: 2, y: 1 } } as Partial<Entity>);
  const texts: Extract<PlotPrimitive, { kind: "text" }>[] = [];
  plotSheet(d, d.layout(layoutId)!, {
    draw: (p) => void (p.kind === "text" && texts.push(p)),
    pushClip: () => {},
    popClip: () => {},
  }, { pointsPerPaperUnit: POINTS_PER_INCH });
  expect(texts).toHaveLength(1);
  expect(texts[0].widthFactor).toBeCloseTo(2, 12);
  expect(texts[0].height).toBeCloseTo(1, 12);
});

it("⚠⚠ a circle in a {x:2, y:1} reference plots 2 : 1", () => {
  const circle: BlockDefinition = { id: "C", name: "C", basePoint: pt(0, 0), entities: [makeCircle("c", pt(0, 0), 1, "OWN")] };
  const { d, layoutId } = sheet([circle], "C", { scale: { x: 2, y: 1 } } as Partial<Entity>);
  const pts = plot(d, layoutId).flatMap((s) => s.points);
  const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
  const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
  // The old uniform decomposition plotted 4 × 4.
  expect(w).toBeCloseTo(4, 2);
  expect(h).toBeCloseTo(2, 2);
});
