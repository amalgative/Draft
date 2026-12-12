import { describe, expect, test } from "vitest";
import { plotSheet } from "./plotSheet";
import { createDrawing } from "../scene/drawing";
import { makeHatchFields } from "../scene/hatch";
import type { PlotPrimitive } from "./plotGeometry";

/**
 * ⛔⛔ **A hatch naming a pattern the DRAWING defines plots that pattern, not the
 * shipped one of the same name.**
 *
 * Found 2026-09-24 on the real `2007_libaray_plans_sections_hero.dwg`: its façade
 * hatch is `NET` at scale 50, and the drawing carries its own `NET` (lines
 * `0.125` apart). The screen asked the drawing and drew 576 lines; `plotSheet`
 * never handed `plotPrimitives` the drawing's pattern lookup, so the sheet fell
 * through to the SHIPPED `NET` (`3.175` apart) and drew 22. The engine side was
 * built and documented (`PlotContext.patternOf`) and `testPlotContext` supplied
 * it — which is why every plot test that used the fixture stayed green. This
 * goes through `plotSheet` itself, the wiring and not the ingredient.
 *
 * ⚠ `NET` is used ON PURPOSE: a name the shipped library also has. A name only
 * the drawing knows would fall to the unknown-name solid fill without the
 * lookup, which is a different failure and a louder one.
 */

const SQUARE = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

function plottedStrokes(withOwnNet: boolean, patternUnitScale = 1): PlotPrimitive[] {
  // ⚠ `createDrawing()` already has a sheet; `new Drawing()` has none.
  const d = createDrawing();
  d.patternUnitScale = patternUnitScale;
  if (withOwnNet) {
    d.setPatternDefinitions([
      {
        name: "NET",
        description: "",
        lines: [
          { angle: 0, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 1, dashes: [] },
          { angle: 90, origin: { x: 0, y: 0 }, deltaX: 0, deltaY: 1, dashes: [] },
        ],
      },
    ]);
  }
  const layout = d.layouts()[0];
  layout.space.put({
    id: "h",
    layerId: "0",
    color: "#ffff00",
    lineweight: 0.25,
    linetype: "Continuous",
    ...makeHatchFields([], [SQUARE], { patternName: "NET", patternScale: 1 }),
  } as never);
  const strokes: PlotPrimitive[] = [];
  plotSheet(d, layout, {
    draw: (p) => {
      if (p.kind === "stroke") strokes.push(p);
    },
    pushClip: () => {},
    popClip: () => {},
  });
  return strokes;
}

describe("⛔⛔ the sheet asks the drawing for its hatch patterns, as the screen does", () => {
  test("the drawing's own NET, 1 apart over a 10-square, plots its 9 + 9 interior lines", () => {
    // Lines at 1..9 each way; the two on the boundary may or may not survive
    // the clip, so the count is bracketed rather than pinned.
    const n = plottedStrokes(true).length;
    expect(n).toBeGreaterThanOrEqual(18);
    expect(n).toBeLessThanOrEqual(22);
  });

  test("⚠ the control: with no drawing pattern the shipped NET (3.175 apart) plots far fewer", () => {
    // Proves the case above can fail: the shipped spacing gives 3 + 3 here.
    expect(plottedStrokes(false).length).toBeLessThanOrEqual(8);
  });

  /**
   * ⛔ **The shipped table's unit multiplier travels too** — the second field the
   * sheet was not handed. An inch drawing scales the shipped (millimetre) `NET`
   * by 1/25.4, so its lines are 0.125 apart: ~79 each way over this square,
   * where ignoring the multiplier gives the 3 + 3 above.
   */
  test("⛔ and the shipped pattern is scaled into the drawing's units, as on screen", () => {
    expect(plottedStrokes(false, 1 / 25.4).length).toBeGreaterThan(150);
  });
});
