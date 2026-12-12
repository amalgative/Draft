import { describe, expect, it } from "vitest";
import { defaultColumnSplit, LAYERS_FLOOR, STACK_FLOOR, STACK_SHARE } from "./columnSplit";
import { COMMAND_AREA_SHARE, shownCommandLines } from "../commandLineSize";

/**
 * The default layout's vertical sizes (fix/066-small-five): the right-hand
 * column's split between Layers and the Properties / History stack, and the
 * ceiling on the command line below the dock.
 *
 * ⚠ The DOCK heights are MEASURED, not derived: the real `App`, mounted headless
 * (no licence gate, a throwaway profile) at each window size with the shipped
 * settings, put the dock 181 px from the top and 127 px of command line and
 * status bar under it — so a 771 px window has a 463 px dock, 1080 has 772 and
 * 1440 has 1132. Before this branch all three split the column EVENLY (231/232,
 * 386/386, 566/566), and sixteen command lines — a real profile's value — left
 * the stack 124 px at 771.
 */

const DOCK = { "1436x771": 463, "1920x1080": 772, "2560x1440": 1132 } as const;

describe("⛔ the default column split at the three window sizes", () => {
  it("1436 × 771: the stack gets its 280 floor, Layers the rest", () => {
    expect(defaultColumnSplit(DOCK["1436x771"])).toEqual({ layers: 183, stack: 280 });
  });

  it("1920 × 1080: the stack takes its share", () => {
    expect(defaultColumnSplit(DOCK["1920x1080"])).toEqual({ layers: 347, stack: 425 });
  });

  it("2560 × 1440: the stack takes its share", () => {
    expect(defaultColumnSplit(DOCK["2560x1440"])).toEqual({ layers: 509, stack: 623 });
  });
});

describe("the rule, across every column height", () => {
  it("leaves dockview's even split where there is no room for BOTH floors", () => {
    expect(defaultColumnSplit(LAYERS_FLOOR + STACK_FLOOR - 1)).toBeNull();
    expect(defaultColumnSplit(0)).toBeNull();
    expect(defaultColumnSplit(Number.NaN)).toBeNull();
  });

  it("⚠ holds BOTH floors and sums to the column at every height from the threshold up", () => {
    for (let column = LAYERS_FLOOR + STACK_FLOOR; column <= 2400; column++) {
      const s = defaultColumnSplit(column)!;
      expect(s.layers + s.stack).toBe(column);
      expect(s.stack).toBeGreaterThanOrEqual(STACK_FLOOR);
      expect(s.layers).toBeGreaterThanOrEqual(LAYERS_FLOOR);
      // The share, wherever the floor is not what decided it.
      if (s.stack > STACK_FLOOR) expect(s.stack).toBe(Math.round(column * STACK_SHARE));
    }
  });

  it("exactly at the threshold, both floors meet", () => {
    expect(defaultColumnSplit(LAYERS_FLOOR + STACK_FLOOR)).toEqual({ layers: LAYERS_FLOOR, stack: STACK_FLOOR });
  });
});

describe("⛔ the command line's ceiling at the three window sizes", () => {
  const LINE_PX = 12 * 1.5; // the shipped font size × line height, as CommandLine computes it

  it("the shipped four lines are under it at every size", () => {
    for (const h of [771, 1080, 1440]) expect(shownCommandLines(4, h, LINE_PX)).toBe(4);
  });

  it("sixteen lines show nine on a 771 px window, fourteen at 1080, and all sixteen at 1440", () => {
    expect(shownCommandLines(16, 771, LINE_PX)).toBe(9);
    expect(shownCommandLines(16, 1080, LINE_PX)).toBe(14);
    expect(shownCommandLines(16, 1440, LINE_PX)).toBe(16);
  });

  it("⚠ the log and its input row together stay inside the share of the window", () => {
    for (let h = 400; h <= 2000; h += 7) {
      const shown = shownCommandLines(30, h, LINE_PX);
      expect((shown + 1) * LINE_PX).toBeLessThanOrEqual(h * COMMAND_AREA_SHARE);
    }
  });

  it("never fewer than one line, and an unknown window caps nothing", () => {
    expect(shownCommandLines(16, 50, LINE_PX)).toBe(1);
    expect(shownCommandLines(16, 0, LINE_PX)).toBe(16);
  });
});
