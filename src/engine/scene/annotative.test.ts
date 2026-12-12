import { describe, expect, it } from "vitest";
import { annotationFactor, atScale, canBeAnnotative, isAnnotative } from "./annotative";
import { Drawing } from "./drawing";
import {
  entityBounds,
  makeLine,
  makeText,
  type Entity,
  type TextEntity,
} from "./entity";
import { makeHatchFields } from "./hatch";
import { makeDimensionFields } from "./dimension";
import { scaledDimStyle } from "./dimStyle";
import { pt } from "../geometry/vec";

/**
 * Annotative scaling (spec.md §8.8).
 *
 * The claim under all of it: an annotative entity's STORED size is its paper
 * size, so its model size is a function of the scale it is being seen at — and
 * the same entity is a different number of model units tall in two viewports at
 * once. Everything here is a consequence of that one sentence.
 */

const L = "0";
const label = (over: Partial<TextEntity> = {}): Entity => ({
  ...makeText("t", pt(10, 10), "ROOM 101", 2.5, L),
  annotative: true,
  ...over,
});

describe("what can be annotative", () => {
  it("is §8.8's four kinds and nothing else", () => {
    expect(canBeAnnotative(label())).toBe(true);
    // A wall does not change size because the sheet does.
    expect(canBeAnnotative(makeLine("l", pt(0, 0), pt(1, 0), L))).toBe(false);
  });

  it("ignores the flag on a kind that cannot honour it", () => {
    // Set by a hand-edited file or a future import. Reading the flag alone would
    // make it silently active on geometry, which is worse than ignoring it.
    const line = { ...makeLine("l", pt(0, 0), pt(1, 0), L), annotative: true } as Entity;
    expect(isAnnotative(line)).toBe(false);
  });

  it("treats an absent flag as no", () => {
    expect(isAnnotative(makeText("t", pt(0, 0), "x", 2.5, L))).toBe(false);
  });
});

describe("the multiplier", () => {
  it("is one over the scale, so 1:50 makes 2.5 paper units 125 model units", () => {
    expect(annotationFactor(1 / 50)).toBe(50);
    const at50 = atScale(label(), 1 / 50) as TextEntity;
    expect(at50.height).toBe(125);
  });

  it("leaves 1:1 and non-annotative entities exactly as they were", () => {
    const plain = makeText("t", pt(0, 0), "x", 2.5, L);
    expect(atScale(plain, 1 / 50)).toBe(plain);
    const one = label();
    expect(atScale(one, 1)).toBe(one);
  });

  it("refuses to make sense of a scale that cannot mean anything", () => {
    // A file can carry a zero or a negative scale; either would make every
    // annotative object infinite or inside-out.
    for (const bad of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(annotationFactor(bad)).toBe(1);
      expect((atScale(label(), bad) as TextEntity).height).toBe(2.5);
    }
  });

  it("moves NOTHING — only the size scales", () => {
    // §8.8's per-scale position is a different feature. A label's insertion
    // point is where the drafter put it.
    const at50 = atScale(label(), 1 / 50) as TextEntity;
    expect(at50.at).toEqual(pt(10, 10));
  });

  it("scales a HATCH's pattern spacing and not its boundary", () => {
    const hatch: Entity = {
      id: "h",
      layerId: L,
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      annotative: true,
      ...makeHatchFields([], [[pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]], {
        patternName: "ANSI31",
        patternScale: 2,
      }),
    };
    const at50 = atScale(hatch, 1 / 50);
    expect(at50).toMatchObject({ patternScale: 100 });
    // The boundary is model geometry: a hatch fills the room it was drawn in.
    expect(entityBounds(at50)).toEqual(entityBounds(hatch));
  });
});

describe("a dimension's sizes live in its STYLE", () => {
  it("is untouched by atScale, and scaled where the style is resolved", () => {
    const dim: Entity = {
      id: "d",
      layerId: L,
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      annotative: true,
      ...makeDimensionFields("linear", pt(0, 0), pt(10, 0), pt(5, 5), { styleId: "Standard" }),
    };
    expect(atScale(dim, 1 / 50)).toBe(dim);

    const drawing = new Drawing("d1", "Drawing1");
    const plain = drawing.dimStyleFor(dim as never, 1);
    const at50 = drawing.dimStyleFor(dim as never, 1 / 50);
    expect(at50.textHeight).toBeCloseTo(plain.textHeight * 50, 9);
    expect(at50.arrowSize).toBeCloseTo(plain.arrowSize * 50, 9);
  });

  it("scales LENGTHS only — not counts, and not plotted widths", () => {
    const drawing = new Drawing("d1", "Drawing1");
    // A style with an explicit lineweight and precision: the built-in Standard
    // leaves both at null, where "scaled" and "not scaled" are the same value
    // and the claim cannot be seen.
    const style = { ...drawing.dimStyle("Standard"), lineweight: 0.35, decimalPlaces: 2 };
    const scaled = scaledDimStyle(style, 50);
    expect(scaled.decimalPlaces).toBe(2);
    // §7.3 keeps a lineweight out of world space — it is a plotted width in
    // millimetres — so scaling it would be a silent corruption, not a resize.
    expect(scaled.lineweight).toBe(0.35);
    expect(scaled.textGap).toBeCloseTo(style.textGap * 50, 9);
  });

  it("returns the style untouched for a factor that is not one", () => {
    // `annotationFactor` never hands out a zero, so this guards the exported
    // function rather than the path through it: a style multiplied by zero is
    // every length gone, and it would look like a dimension that failed to draw.
    const drawing = new Drawing("d1", "Drawing1");
    const style = drawing.dimStyle("Standard");
    expect(scaledDimStyle(style, 0)).toBe(style);
    expect(scaledDimStyle(style, -3)).toBe(style);
    expect(scaledDimStyle(style, 1)).toBe(style);
  });
});

describe("the drawing's current scale", () => {
  it("resizes what is INDEXED, so a label can be clicked where it is drawn", () => {
    // The bug this exists to prevent: a 2.5 mm label at 1:50 draws 125 units
    // tall and would index as 2.5, so most of what a drafter can see would not
    // be clickable.
    const drawing = new Drawing("d1", "Drawing1");
    drawing.add(label());
    const small = entityBounds(drawing.displayed(drawing.get("t")!));

    drawing.annotationScale = 1 / 50;
    const large = entityBounds(drawing.displayed(drawing.get("t")!));
    expect(large.maxY - large.minY).toBeCloseTo((small.maxY - small.minY) * 50, 6);

    // And the pick agrees: a point high above the anchor is inside the big one.
    const high = pt(11, 10 + 40);
    expect(drawing.pick(high, 0.01)).toBeTruthy();
    drawing.annotationScale = 1;
    expect(drawing.pick(high, 0.01)).toBeNull();
  });

  it("STORES the paper size, whatever it is being seen at", () => {
    // The stored value is never rewritten — which is what lets one entity be
    // two sizes at once in two viewports.
    const drawing = new Drawing("d1", "Drawing1");
    drawing.add(label());
    drawing.annotationScale = 1 / 50;
    expect((drawing.get("t") as TextEntity).height).toBe(2.5);
  });

  it("shows one entity at two sizes at once, which is the whole feature", () => {
    const drawing = new Drawing("d1", "Drawing1");
    drawing.add(label());
    const e = drawing.get("t")!;
    expect((drawing.displayed(e, 1 / 50) as TextEntity).height).toBe(125);
    expect((drawing.displayed(e, 1 / 100) as TextEntity).height).toBe(250);
  });

  it("refuses a scale that is not a scale", () => {
    const drawing = new Drawing("d1", "Drawing1");
    drawing.annotationScale = 1 / 50;
    for (const bad of [0, -1, Number.NaN]) {
      drawing.annotationScale = bad;
      expect(drawing.annotationScale).toBe(1 / 50);
    }
  });
});
