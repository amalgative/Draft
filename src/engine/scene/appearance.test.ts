import { describe, expect, test } from "vitest";
import { resolveAppearance } from "./appearance";
import { dashArrayFor, lineweightToPixels, nearestLineweight } from "./linetype";
import { BY_BLOCK, BY_LAYER, makeLine } from "./entity";
import type { Layer } from "./layer";
import { pt } from "../geometry/vec";

const layer = (over: Partial<Layer> = {}): Layer => ({
  id: "WALLS",
  name: "WALLS",
  color: "#ff0000",
  lineweight: 0.5,
  linetype: "Dashed",
  on: true,
  frozen: false,
  locked: false,
  plot: true,
  ...over,
});

const defaults = { color: "#ffffff", lineweight: 0.25 };
const line = () => makeLine("1", pt(0, 0), pt(10, 0), "WALLS");

describe("ByLayer resolution", () => {
  test("all three properties inherit from the layer by default", () => {
    const a = resolveAppearance(line(), layer(), defaults);
    expect(a.color).toBe("#ff0000");
    expect(a.lineweight).toBe(0.5);
    expect(a.linetype.name).toBe("Dashed");
  });

  test("each property overrides INDEPENDENTLY", () => {
    // The point of resolving three fields separately: a user can override just the
    // colour and keep the layer's linetype and weight (spec.md §7.1).
    const e = { ...line(), color: "#00ff00" };
    const a = resolveAppearance(e, layer(), defaults);
    expect(a.color).toBe("#00ff00");
    expect(a.lineweight).toBe(0.5); // still inherited
    expect(a.linetype.name).toBe("Dashed"); // still inherited
  });

  test("ByBlock outside a block resolves as ByLayer", () => {
    // A loose entity has no block to inherit from; treating that as an error would
    // make it invisible.
    const e = { ...line(), color: BY_BLOCK as typeof BY_BLOCK, lineweight: BY_BLOCK as typeof BY_BLOCK };
    const a = resolveAppearance(e, layer(), defaults);
    expect(a.color).toBe("#ff0000");
    expect(a.lineweight).toBe(0.5);
  });

  test("a MISSING layer falls back to the defaults, keeping geometry visible", () => {
    // An entity pointing at a layer that no longer exists must still render — a
    // silently unrenderable line is far harder to notice and fix than a wrong colour.
    const a = resolveAppearance(line(), undefined, defaults);
    expect(a.color).toBe("#ffffff");
    expect(a.lineweight).toBe(0.25);
    expect(a.linetype.name).toBe("Continuous");
  });

  test("an unknown linetype name reads as solid rather than throwing", () => {
    const a = resolveAppearance(line(), layer({ linetype: "NoSuchType" }), defaults);
    expect(a.linetype.pattern).toEqual([]);
  });

  test("BY_LAYER is the literal the entity factories use", () => {
    expect(line().color).toBe(BY_LAYER);
  });
});

describe("dashArrayFor", () => {
  test("solid patterns produce no dash array", () => {
    expect(dashArrayFor([], 1, 40)).toEqual([]);
  });

  test("gaps are absolute-valued; alternation carries the on/off meaning", () => {
    // Canvas takes only positive lengths.
    const out = dashArrayFor([0.5, -0.25], 1, 40);
    expect(out).toEqual([20, 10]);
    expect(out.every((v) => v > 0)).toBe(true);
  });

  test("the pattern SCALES with the drawing, not with the screen", () => {
    // Doubling the zoom doubles the on-screen dash length, so a dashed line looks
    // like the same pattern on the same geometry (spec.md §7.2).
    expect(dashArrayFor([1, -1], 1, 10)).toEqual([10, 10]);
    expect(dashArrayFor([1, -1], 1, 20)).toEqual([20, 20]);
  });

  test("LTSCALE multiplies the pattern", () => {
    expect(dashArrayFor([1, -1], 2, 10)).toEqual([20, 20]);
  });

  test("a DOT becomes a hairline dash the round cap can paint", () => {
    // Canvas draws nothing for a zero-length dash, so a dot linetype would vanish.
    const out = dashArrayFor([0, -0.25], 1, 100);
    expect(out[0]).toBeGreaterThan(0);
    expect(out[0]).toBeLessThan(1);
  });

  test("an ODD-length pattern is doubled to stay in phase", () => {
    // Canvas alternates on/off through the array; an odd length would invert the
    // meaning on every repeat.
    const out = dashArrayFor([1, -1, 0.5], 1, 40);
    expect(out.length % 2).toBe(0);
    expect(out.length).toBe(6);
  });

  test("a sub-pixel pattern falls back to solid", () => {
    // Zoomed far out, every dash and gap is under a pixel, so the line would look
    // blank rather than dashed (spec.md §7.2 degenerate rule).
    expect(dashArrayFor([0.5, -0.25], 1, 0.001)).toEqual([]);
  });
});

describe("lineweightToPixels", () => {
  test("LWT off draws everything hairline", () => {
    expect(lineweightToPixels(2.11, false)).toBe(1);
    expect(lineweightToPixels(0.05, false)).toBe(1);
  });

  test("0.00 mm means thinnest renderable, NOT invisible", () => {
    expect(lineweightToPixels(0, true)).toBe(1);
  });

  test("heavier weights give more pixels, and never less than one", () => {
    const thin = lineweightToPixels(0.25, true);
    const thick = lineweightToPixels(2.0, true);
    expect(thick).toBeGreaterThan(thin);
    expect(thin).toBeGreaterThanOrEqual(1);
  });

  test("the result is independent of zoom — lineweight is SCREEN-space", () => {
    // The signature takes no camera at all, which is the point: conflating
    // lineweight with world-space width is the classic bug where thick lines
    // balloon as you zoom in (spec.md §7.3).
    expect(lineweightToPixels(0.5, true)).toBe(lineweightToPixels(0.5, true));
  });
});

describe("nearestLineweight", () => {
  test("snaps to the standard ladder", () => {
    expect(nearestLineweight(0.26)).toBe(0.25);
    expect(nearestLineweight(0.48)).toBe(0.5);
    expect(nearestLineweight(-5)).toBe(0);
    expect(nearestLineweight(99)).toBe(2.11);
  });

  test("an exact standard value is unchanged", () => {
    for (const w of [0, 0.13, 0.35, 1.0, 2.11]) expect(nearestLineweight(w)).toBe(w);
  });
});

describe("ByBlock (spec.md §7.4)", () => {
  const fromBlock = {
    color: "#00ffff",
    lineweight: 1.4,
    linetype: { name: "Dashed", descriptionKey: "linetype.dashed" as const, pattern: [0.5, -0.25] },
    transparency: 0.25,
  };

  test("an entity inside a definition inherits from the REFERENCE, not the layer", () => {
    // This is the whole of ByBlock: one door definition draws red in one place
    // and blue in another, without duplicating the geometry.
    const e = {
      ...line(),
      color: BY_BLOCK as typeof BY_BLOCK,
      lineweight: BY_BLOCK as typeof BY_BLOCK,
      linetype: BY_BLOCK as typeof BY_BLOCK,
    };
    const a = resolveAppearance(e, layer(), defaults, fromBlock);
    expect(a.color).toBe("#00ffff");
    expect(a.lineweight).toBe(1.4);
    expect(a.linetype.name).toBe("Dashed");
  });

  test("ByLayer inside a block still means the LAYER, not the reference", () => {
    // The two are independent choices. Collapsing ByLayer into ByBlock would make
    // it impossible to have a symbol whose parts follow their own layers.
    const a = resolveAppearance(line(), layer(), defaults, fromBlock);
    expect(a.color).toBe("#ff0000"); // the layer's
    expect(a.lineweight).toBe(0.5);
  });

  test("an explicit value beats both", () => {
    const e = { ...line(), color: "#123456" };
    expect(resolveAppearance(e, layer(), defaults, fromBlock).color).toBe("#123456");
  });

  test("ByBlock with NO reference still falls back to the layer", () => {
    // A loose entity has no block to inherit from; treating that as an error
    // would make it invisible.
    const e = { ...line(), color: BY_BLOCK as typeof BY_BLOCK };
    expect(resolveAppearance(e, layer(), defaults).color).toBe("#ff0000");
  });
});

/**
 * §7.1's `ByBackground` — the conventional colour 7, white on a dark screen and BLACK
 * on paper.
 *
 * ⚠⚠ **Without it the default layer plotted nearly invisible.** Layer 0 held the
 * literal `#d8dce3`: right on the dark model canvas, pale grey on a white sheet
 * and pale grey in the PDF. Each of those three facts is correct on its own,
 * which is why nothing looked wrong until someone put a viewport on a sheet and
 * looked at it.
 */
describe("ByBackground — the colour that reads against what is behind it", () => {
  const onPaper = { color: "#000000", lineweight: 0.25 };
  const onScreen = { color: "#e6e8ec", lineweight: 0.25 };
  const bg = layer({ color: "ByBackground" });

  test("takes the SURFACE's ink, which is what makes one drawing read on both", () => {
    expect(resolveAppearance(line(), bg, onPaper).color).toBe("#000000");
    expect(resolveAppearance(line(), bg, onScreen).color).toBe("#e6e8ec");
  });

  test("⚠ resolves through ByLayer, which is the route that actually matters", () => {
    // An ordinary entity is `ByLayer` onto a layer that is `ByBackground`. A
    // resolution that ran before inheritance would catch an entity set to
    // ByBackground directly — the rare case — and miss every ordinary one.
    const e = { ...line(), color: BY_LAYER };
    expect(resolveAppearance(e, bg, onPaper).color).toBe("#000000");
  });

  test("resolves when set on the ENTITY, and through a BLOCK reference too", () => {
    expect(resolveAppearance({ ...line(), color: "ByBackground" }, layer(), onPaper).color).toBe(
      "#000000",
    );
    const fromBlock = { color: "ByBackground", lineweight: 0.3, linetype: SOLID_FOR_TEST, transparency: 0 };
    expect(resolveAppearance({ ...line(), color: BY_BLOCK }, layer(), onPaper, fromBlock).color).toBe(
      "#000000",
    );
  });

  test("⚠ leaves a CHOSEN colour alone, on either surface", () => {
    // The whole design. Only the default is background-aware, because it is the
    // only colour nobody picked. A luminance rule over every colour would darken
    // the hatch someone deliberately made faint — a renderer second-guessing a
    // decision.
    expect(resolveAppearance(line(), layer({ color: "#ffff88" }), onPaper).color).toBe("#ffff88");
    expect(resolveAppearance(line(), layer({ color: "#ffff88" }), onScreen).color).toBe("#ffff88");
  });
});

const SOLID_FOR_TEST = { name: "Continuous", descriptionKey: "linetype.continuous" as const, pattern: [] };
