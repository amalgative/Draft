import { describe, expect, it } from "vitest";
import { plotPrimitives, type PlotContext, type PlotPrimitive } from "./plotGeometry";
import { testPlotContext } from "./__fixtures__/plotContext";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type Entity } from "../scene/entity";
import { makeDimensionFields } from "../scene/dimension";
import { tiltAbout } from "../scene/solid";
import { DEFAULT_DIM_STYLE_ID, type DimStyle } from "../scene/dimStyle";
import { DEFAULT_TEXT_STYLE_ID } from "../scene/textStyle";
import { pt } from "../geometry/vec";

/**
 * The last of the screen-vs-plot audit (`docs/internal/TODO.md`).
 *
 * ⚠ **Written against `plotPrimitives` rather than a whole sheet**, because each
 * of these is one decision inside one `case` — and a test that plotted a sheet
 * would prove it about that sheet's arrangement rather than about the rule.
 */

const drawing = new Drawing("d1", "D");

const context = (over: Partial<PlotContext> = {}): PlotContext =>
  testPlotContext(drawing, over);

const dimension = (style: Partial<DimStyle>): Entity => {
  drawing.updateDimStyle(DEFAULT_DIM_STYLE_ID, {
    textStyleId: DEFAULT_TEXT_STYLE_ID,
    ...style,
  });
  return {
    id: "dim1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("linear", pt(0, 0), pt(100, 0), pt(50, 20)),
    styleId: DEFAULT_DIM_STYLE_ID,
  } as Entity;
};

const texts = (out: PlotPrimitive[]) => out.filter((p) => p.kind === "text");
const fills = (out: PlotPrimitive[]) => out.filter((p) => p.kind === "fill");
const strokes = (out: PlotPrimitive[]) => out.filter((p) => p.kind === "stroke");

describe("a dimension on paper matches the one on screen", () => {
  it("⚠ its TEXT inherits lineColor when the style names no text colour", () => {
    // Screen: `textColor ?? lineColor ?? entityColor`. The plot skipped the
    // middle one, so a style with a red line and no text colour drew red text
    // and plotted the entity's — the number no longer matching its dimension.
    const e = dimension({ lineColor: "#ff0000", textColor: null });
    const t = texts(plotPrimitives(e, context()));
    expect(t.length).toBeGreaterThan(0);
    expect(t[0]!.color).toBe("#ff0000");
  });

  it("⚠ and textColor still wins over both", () => {
    // The guard against "fixing" it by simply preferring lineColor.
    const e = dimension({ lineColor: "#ff0000", textColor: "#00ff00" });
    expect(texts(plotPrimitives(e, context()))[0]!.color).toBe("#00ff00");
  });

  it("⚠⚠ an OPEN arrowhead is stroked, not filled", () => {
    // It fell through to the closed case, so a drafter who chose open heads —
    // the convention for leaders, where a solid head buries the extension line —
    // saw hollow chevrons on screen and got solid triangles on paper.
    const open = plotPrimitives(dimension({ arrow: "open", arrowSize: 3 }), context());
    const closed = plotPrimitives(dimension({ arrow: "closed-filled", arrowSize: 3 }), context());
    expect(fills(closed).length, "a closed head should still be filled").toBeGreaterThan(0);
    expect(fills(open).length, "an open head was filled").toBe(0);
    // And the chevron is wing → apex → wing, so stroking it draws no chord
    // across the mouth: the apex is the MIDDLE point.
    const chevron = strokes(open).find((s) => s.points.length === 3);
    expect(chevron, "no stroked chevron was emitted").toBeDefined();
  });

  /**
   * ⛔⛔ **The reference application's closed filled head on paper: `size` long,
   * `size / 3` wide, the dimension line stopping at its base** — the screen's and the
   * writers' shape, from `arrowhead.ts`. Draft's paper head was `2 × size / 3`
   * wide, with the line running to the tip under it.
   */
  it("⛔ a closed filled head is 3 long and 1 wide for a size of 3, and the line stops at its base", () => {
    const out = plotPrimitives(dimension({ arrow: "closed-filled", arrowSize: 3 }), context());
    const heads = fills(out).map((f) => (f as { loops: { x: number; y: number }[][] }).loops[0]!);
    expect(heads).toHaveLength(2);
    for (const h of heads) {
      expect(h).toHaveLength(3);
      const [a, b, tip] = h as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
      expect(Math.abs(a.y - b.y)).toBeCloseTo(1, 12);
      expect(Math.abs((a.x + b.x) / 2 - tip.x)).toBeCloseTo(3, 12);
    }
    // The dimension line at y = 20 runs from base to base: 3 to 97.
    const onLine = strokes(out).filter((s) => s.points.every((p) => Math.abs(p.y - 20) < 1e-9));
    const xs = onLine.flatMap((s) => s.points.map((p) => p.x));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([3, 97]);
  });
});

describe("a solid's plan on paper", () => {
  // ⚠ `tilt` is a QUATERNION and absent means upright, so it is built with the
  // engine's own helper rather than a literal that would only look like one.
  const solid = (tilted: boolean): Entity =>
    ({
      id: "s1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      type: "solid",
      at: pt(0, 0),
      rotation: 0,
      ...(tilted ? { tilt: tiltAbout({ x: 1, y: 0, z: 0 }, 0.4) } : {}),
      primitive: { kind: "cylinder", radius: 10, height: 20 },
    }) as Entity;

  it("⚠⚠ a TILTED solid does not plot its upright footprint", () => {
    // `solidFootprint` was called directly and never consulted `e.tilt`, so a
    // tilted cylinder drew its true skewed plan on screen and plotted the
    // upright one — wrong shape and wrong extent.
    const upright = strokes(plotPrimitives(solid(false), context()));
    const tilted = strokes(plotPrimitives(solid(true), context()));
    expect(upright.length).toBeGreaterThan(0);
    expect(tilted.length).toBeGreaterThan(0);
    expect(JSON.stringify(tilted), "the tilt was ignored").not.toBe(JSON.stringify(upright));
  });

  it("⚠ and its curve follows the plot's tolerance, not a hard-coded one", () => {
    // Every other entity facets by `ctx.tolerance`; a solid used the default
    // 0.1 DRAWING units, so a small cylinder plotted a visible polygon beside
    // arcs that were smooth.
    const coarse = strokes(plotPrimitives(solid(false), context({ tolerance: 1 })));
    const fine = strokes(plotPrimitives(solid(false), context({ tolerance: 0.0001 })));
    const count = (ss: typeof coarse) => ss.reduce((n, s) => n + s.points.length, 0);
    expect(count(fine), "tolerance made no difference").toBeGreaterThan(count(coarse));
  });
});
