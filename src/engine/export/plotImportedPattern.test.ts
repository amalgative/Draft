import { describe, expect, it } from "vitest";
import { plotPrimitives, type PlotPrimitive } from "./plotGeometry";
import { testPlotContext } from "./__fixtures__/plotContext";
import { Drawing } from "../scene/drawing";
import { makeHatchFields } from "../scene/hatch";
import type { DrawingPattern } from "../hatch/pattern";

/**
 * ⛔⛔ **THE WIRING, END TO END, ON A SURFACE THAT RETURNS DATA.**
 *
 * The `.pat` parser landed. The per-drawing table landed, round-tripped through
 * `.amdr`, and survived `adoptFrom`. **And nothing read the table at render**,
 * so an imported pattern was parsed correctly, stored correctly, reloaded
 * correctly — and still drawn as a solid black blob, with every test green.
 * Testing the ingredients is not testing the wiring.
 *
 * ⚠⚠ **This is the only hatch surface a test in this repo can actually reach.**
 * There is no jsdom and no canvas, so `drawHatch` cannot be exercised at all;
 * the DXF writer emits text, and `plotPrimitives` returns PRIMITIVES. So the
 * plot path is where the wiring is proved, and the screen path is wired the same
 * way and verified by nothing here — which is worth knowing rather than
 * assuming symmetrical coverage.
 */
const SQUARE = [
  { x: 0, y: 0 },
  { x: 40, y: 0 },
  { x: 40, y: 40 },
  { x: 0, y: 40 },
];

const AR_B816: DrawingPattern = {
  name: "AR-B816",
  description: "8x16 block elevation",
  lines: [
    { angle: 0, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 8, dashes: [] },
    { angle: 90, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 16, dashes: [] },
  ],
};

const hatchOf = (d: Drawing, patternName: string) => {
  const e = {
    id: "h1",
    layerId: d.activeLayer,
    ...makeHatchFields([], [SQUARE], { patternName }),
  };
  return e as Parameters<typeof plotPrimitives>[0];
};

const kinds = (out: PlotPrimitive[]) => [...new Set(out.map((p) => p.kind))].sort();

describe("⛔⛔ a pattern the DRAWING defines plots as lines, not a solid blob", () => {
  it("⛔ strokes, not a fill", () => {
    const d = new Drawing("d1", "D");
    d.setPatternDefinitions([AR_B816]);
    const out = plotPrimitives(hatchOf(d, "AR-B816"), testPlotContext(d));
    expect(
      kinds(out),
      "an imported pattern still plots as a solid fill — the drawing's own " +
        "definitions are not being consulted at this surface",
    ).toEqual(["stroke"]);
    expect(out.length, "too few strokes to be a two-family pattern").toBeGreaterThan(4);
  });

  /**
   * ⛔ **THE CONTROL, and without it the test above proves nothing.** Remove the
   * definition and the identical hatch must fall back to the solid fill — which
   * is the behaviour that was there before, and the behaviour a genuinely
   * unknown name must still get.
   */
  it("⛔ control: the same hatch with the definition REMOVED fills solid", () => {
    const d = new Drawing("d1", "D");
    expect(d.patternDefinitions(), "the control drawing is not actually empty").toEqual([]);
    const out = plotPrimitives(hatchOf(d, "AR-B816"), testPlotContext(d));
    expect(
      kinds(out),
      "an unknown pattern no longer fills solid — a blank region reads as 'no " +
        "hatch here', which is a different drawing",
    ).toEqual(["fill"]);
  });

  /**
   * ⚠ And a shipped pattern must be untouched by all of this: the library route
   * is what 100% of existing drawings use.
   */
  it("⚠ a SHIPPED pattern still plots from the library", () => {
    const d = new Drawing("d1", "D");
    const out = plotPrimitives(hatchOf(d, "ANSI31"), testPlotContext(d));
    expect(kinds(out)).toEqual(["stroke"]);
  });

  /**
   * ⛔ The drawing's copy wins over a shipped name of the same spelling — the
   * ruling, asserted where it has an observable consequence rather than only in
   * the resolver's own unit test.
   */
  it("⛔ a drawing-defined ANSI31 overrides the shipped one, visibly", () => {
    const d = new Drawing("d1", "D");
    const shipped = plotPrimitives(hatchOf(d, "ANSI31"), testPlotContext(d)).length;
    d.setPatternDefinitions([
      {
        name: "ANSI31",
        description: "theirs",
        // One family at a spacing far coarser than the shipped 3.175, so the
        // stroke COUNT differs and the override is observable rather than asserted.
        lines: [{ angle: 0, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 20, dashes: [] }],
      },
    ]);
    const overridden = plotPrimitives(hatchOf(d, "ANSI31"), testPlotContext(d)).length;
    expect(
      overridden,
      "the shipped ANSI31 won over the drawing's own copy, or the two fixtures " +
        "happen to produce the same number of strokes and this proves nothing",
    ).toBeLessThan(shipped);
    expect(overridden, "the override plotted nothing at all").toBeGreaterThan(0);
  });
});
