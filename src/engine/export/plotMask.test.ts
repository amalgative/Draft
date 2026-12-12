import { describe, expect, test } from "vitest";
import { plotPrimitives } from "./plotGeometry";
import { plotSheet } from "./plotSheet";
import { createDrawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { makeHatchFields } from "../scene/hatch";
import type { PlotPrimitive } from "./plotGeometry";

/**
 * §7.6a's WIPEOUT on its way to paper.
 *
 * ⚠ `dxfWipeoutOracle.test.ts` proves the geometry is right. What this covers is
 * the two things that make a mask a mask rather than a filled shape: it is
 * PAPER-coloured, and §13.1b's monochrome does not touch it.
 */

const SQUARE = [
  { x: 1, y: 1 },
  { x: 3, y: 1 },
  { x: 3, y: 3 },
  { x: 1, y: 3 },
];

function maskEntity(mask: boolean) {
  return {
    id: "m",
    layerId: "0",
    color: "#ff0000" as const,
    lineweight: 0.25,
    linetype: "Continuous",
    ...makeHatchFields([], [SQUARE], { patternName: "SOLID" }),
    ...(mask ? { mask: true as const } : {}),
  };
}

const CTX = { color: "#ff0000", lineweight: 0.25, linetype: "Continuous" };

describe("a masking hatch is paper, not ink", () => {
  test("it fills WHITE regardless of the entity's own colour", () => {
    // A stored colour is what §8.2's text mask deliberately refuses to have:
    // it would let a drafter set a mask matching the screen that plots as a
    // grey block, and the one thing a mask must never do is become visible.
    const out = plotPrimitives(maskEntity(true) as never, CTX as never);
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("fill");
    expect((out[0] as { color: string }).color).toBe("#ffffff");
  });

  test("⚠ an ordinary solid hatch still fills with its own ink", () => {
    const out = plotPrimitives(maskEntity(false) as never, CTX as never);
    expect((out[0] as { color: string }).color).toBe("#ff0000");
  });

  test("⚠⚠ MONOCHROME leaves a mask alone — otherwise it plots as a black bar", () => {
    /**
     * §13.1b turns every colour black on the way to the paper. That is right for
     * ink and catastrophic here: the region a wipeout exists to clean up would
     * come out as a solid black band across the drawing — worse than if the
     * wipeout had been dropped entirely. The same exemption §8.2's text mask has.
     */
    // ⚠ `createDrawing()` already has a sheet; `new Drawing()` has none.
    const d = createDrawing();
    const layout = d.layouts()[0];
    layout.space.put(maskEntity(true) as never);

    const fills: PlotPrimitive[] = [];
    plotSheet(
      d,
      layout,
      {
        draw: (p) => {
          if (p.kind === "fill") fills.push(p);
        },
        pushClip: () => {},
        popClip: () => {},
      },
      { ink: "mono" },
    );

    expect(fills).toHaveLength(1);
    expect((fills[0] as { color: string }).color).toBe("#ffffff");
  });

  test("⚠ and monochrome DOES blacken an ordinary fill, so the test above means something", () => {
    // The control. Without it, "the mask is white under monochrome" would also
    // be satisfied by a plot that had simply stopped applying monochrome.
    // ⚠ `createDrawing()` already has a sheet; `new Drawing()` has none.
    const d = createDrawing();
    const layout = d.layouts()[0];
    layout.space.put(maskEntity(false) as never);

    const fills: PlotPrimitive[] = [];
    plotSheet(
      d,
      layout,
      {
        draw: (p) => {
          if (p.kind === "fill") fills.push(p);
        },
        pushClip: () => {},
        popClip: () => {},
      },
      { ink: "mono" },
    );

    expect(fills).toHaveLength(1);
    expect((fills[0] as { color: string }).color).toBe("#000000");
  });

  test("⚠ a mask never draws a PATTERN, whatever its pattern name says", () => {
    // Hatching with the background colour would draw background-coloured lines
    // across the drawing — a different and worse thing than a mask.
    const patterned = { ...maskEntity(true), patternName: "ANSI31" };
    const out = plotPrimitives(patterned as never, CTX as never);
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("fill");
  });

  test("⚠ and the same name on an ordinary hatch DOES draw one", () => {
    // ⚠ A 20-unit square, not the 2-unit one above: ANSI31's spacing is 3.175
    // units, so the small square is crossed by exactly ONE line and "it drew a
    // pattern" and "it drew nothing but a fill" both come back as one primitive.
    // The control has to be able to tell them apart.
    const big = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    const patterned = {
      ...maskEntity(false),
      ...makeHatchFields([], [big], { patternName: "ANSI31" }),
    };
    const out = plotPrimitives(patterned as never, CTX as never);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((p) => p.kind === "stroke")).toBe(true);
  });

  test("⚠⚠ and a MASK over that same big region still draws no pattern", () => {
    // The pair that makes the two above mean something: same loops, same pattern
    // name, one bit different.
    const big = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    const masked = {
      ...maskEntity(true),
      ...makeHatchFields([], [big], { patternName: "ANSI31" }),
      mask: true as const,
    };
    const out = plotPrimitives(masked as never, CTX as never);
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("fill");
    expect((out[0] as { color: string }).color).toBe("#ffffff");
  });
});

describe("a mask covers what is under it, which needs the draw order", () => {
  test("⚠⚠ a wipeout brought to the front plots AFTER what it hides", () => {
    // The whole reason WIPEOUT could not be built before draw order existed.
    // ⚠ `createDrawing()` already has a sheet; `new Drawing()` has none.
    const d = createDrawing();
    const layout = d.layouts()[0];
    for (let i = 0; i < 60; i++) {
      layout.space.put(makeLine(`l${i}`, { x: 0, y: i * 0.01 }, { x: 5, y: i * 0.01 }, "0"));
    }
    layout.space.put({ ...maskEntity(true), order: 1 } as never);

    const seen: string[] = [];
    plotSheet(
      d,
      layout,
      {
        draw: (p) => seen.push(p.kind),
        pushClip: () => {},
        popClip: () => {},
      },
      {},
    );

    // The fill is LAST, so everything it covers was already on the paper.
    expect(seen[seen.length - 1]).toBe("fill");
    expect(seen.filter((k) => k === "stroke").length).toBe(60);
  });
});
