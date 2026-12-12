import { describe, expect, it } from "vitest";
import { makeText, type TextEntity } from "./entity";
import { defaultTextStyles, effectiveTextStyle, type TextStyle } from "./textStyle";
import {
  VARIES,
  boxPlacement,
  fontChoices,
  fontSource,
  heightSource,
  markOn,
  markSource,
  shared,
  textFont,
  textOblique,
  textWidthFactor,
  withFont,
  withMarkOn,
  withOblique,
  withWidthFactor,
} from "./textProps";

/**
 * The properties bar's TEXT model (spec.md §8.2, §11.6b, 2026-09-29) — the
 * half with nothing that draws, so every rule is an assertion rather than a
 * click. The bar's own rendering is `ui/propertiesBarText.test.tsx`.
 */

const STANDARD: TextStyle = defaultTextStyles()[0]!;
const BOLD_STYLE: TextStyle = { ...STANDARD, id: "B", name: "B", bold: true };
const WIDE: TextStyle = { ...STANDARD, id: "W", name: "W", widthFactor: 0.8, obliqueAngle: 15 };

const note = (content = "GENERAL NOTE", extra: Partial<TextEntity> = {}): TextEntity => ({
  ...makeText("t1", { x: 0, y: 0 }, content, 2.5, "0"),
  ...extra,
});

describe("⛔ FONT is a whole-entity run over the style's", () => {
  it("an untouched text inherits its style's FIRST family", () => {
    expect(textFont(note(), STANDARD)).toBe("Helvetica Neue");
    expect(fontSource(note())).toBe("style");
  });

  it("⛔ setting a font writes ONE run over the whole string, and nothing on the entity", () => {
    const e = withFont(note(), "Century Gothic", STANDARD);
    expect(e.runs).toEqual([{ from: 0, to: 12, font: "Century Gothic" }]);
    expect(textFont(e, STANDARD)).toBe("Century Gothic");
    expect(fontSource(e)).toBe("entity");
    expect(Object.keys(e)).not.toContain("font");
  });

  /**
   * ⛔⛔ §8.3's re-attach rule on a text: an override equal to its style is a
   * copy that has stopped following, and the next STYLE edit would miss it.
   */
  it("⛔ choosing the STYLE's own family RE-ATTACHES — the run key is removed, not stored equal", () => {
    const set = withFont(note(), "Arial", STANDARD);
    const back = withFont(set, "helvetica neue", STANDARD);
    expect(back.runs, "an override equal to its style must not survive").toBeUndefined();
    expect(fontSource(back)).toBe("style");
    expect(withFont(set, undefined, STANDARD).runs).toBeUndefined();
  });

  it("⛔ changing the font KEEPS an imported partial bold", () => {
    const imported = note("NOTE HERE", { runs: [{ from: 0, to: 4, bold: true }] });
    const e = withFont(imported, "Arial", STANDARD);
    expect(textFont(e, STANDARD)).toBe("Arial");
    expect(e.runs?.[0]).toEqual({ from: 0, to: 4, font: "Arial", bold: true });
    // and re-attaching the font keeps the bold too
    expect(withFont(e, undefined, STANDARD).runs).toEqual([{ from: 0, to: 4, bold: true }]);
  });

  it("a text whose runs name TWO fonts reads as VARIES", () => {
    const e = note("AB", { runs: [{ from: 0, to: 1, font: "Arial" }] });
    expect(textFont(e, STANDARD)).toBe(VARIES);
    expect(fontSource(e)).toBe(VARIES);
  });

  it("⚠ quotes are stripped — a quoted family never matches fontconfig", () => {
    expect(withFont(note(), '"Arial"', STANDARD).runs?.[0]?.font).toBe("Arial");
  });
});

describe("⛔ B / I / U read the STYLE as well as the runs", () => {
  it("⛔ a text in a BOLD STYLE is bold with no runs at all", () => {
    expect(markOn(note(), "bold", BOLD_STYLE)).toBe(true);
    expect(markSource(note(), "bold")).toBe("style");
  });

  it("⛔ turning bold OFF on a bold-style text is an override; ON again re-attaches", () => {
    const off = withMarkOn(note(), "bold", false, BOLD_STYLE);
    expect(off.runs).toEqual([{ from: 0, to: 12, bold: false }]);
    expect(markOn(off, "bold", BOLD_STYLE)).toBe(false);
    const on = withMarkOn(off, "bold", true, BOLD_STYLE);
    expect(on.runs, "equal to the style — the run must go").toBeUndefined();
  });

  it("⛔ partly-marked reads as OFF", () => {
    expect(markOn(note("NOTE HERE", { runs: [{ from: 0, to: 4, italic: true }] }), "italic", STANDARD)).toBe(false);
  });
});

describe("⛔ width factor and oblique — absolute on the bar, relative on the entity", () => {
  it("an untouched text draws at its style's", () => {
    expect(textWidthFactor(note(), WIDE)).toBe(0.8);
    expect(textOblique(note(), WIDE)).toBe(15);
  });

  it("⛔ an absolute width becomes a STRETCH relative to the style", () => {
    const e = withWidthFactor(note(), 1.2, WIDE);
    expect(e.stretch).toBeCloseTo(1.5, 12);
    expect(textWidthFactor(e, WIDE)).toBe(1.2);
    expect(effectiveTextStyle(WIDE, e).widthFactor).toBeCloseTo(1.2, 12);
  });

  /**
   * ⛔⛔ `lean` is divided by the width in the composition, so a width change
   * that left it alone would silently re-slant the text.
   */
  it("⛔ changing the width HOLDS the drawn oblique", () => {
    const leaning = withOblique(note(), 25, WIDE);
    expect(textOblique(leaning, WIDE)).toBe(25);
    const wider = withWidthFactor(leaning, 1.6, WIDE);
    expect(textWidthFactor(wider, WIDE)).toBe(1.6);
    expect(textOblique(wider, WIDE), "the width change moved the slant").toBe(25);
  });

  it("⛔ the style's own values RE-ATTACH — no stretch, no lean", () => {
    const e = withOblique(withWidthFactor(note(), 1.2, WIDE), 30, WIDE);
    const back = withOblique(withWidthFactor(e, 0.8, WIDE), 15, WIDE);
    expect(back.stretch).toBeUndefined();
    expect(back.lean).toBeUndefined();
  });

  it("⚠ a non-positive width is refused, not stored", () => {
    expect(withWidthFactor(note(), 0, WIDE)).toEqual(note());
  });
});

describe("height's source", () => {
  it("⚠ a VARIABLE-height style has nothing to inherit — the height is the text's own", () => {
    expect(heightSource(note(), STANDARD)).toBe("own");
  });

  it("a fixed-height style: equal is inherited, different is overridden", () => {
    const fixed = { ...STANDARD, height: 2.5 };
    expect(heightSource(note(), fixed)).toBe("style");
    expect(heightSource({ ...note(), height: 5 }, fixed)).toBe("entity");
  });
});

describe("the selection", () => {
  it("⛔ one value, VARIES, or undefined for NOTHING — which is not a disagreement", () => {
    expect(shared([1, 1], (n) => n)).toBe(1);
    expect(shared([1, 2], (n) => n)).toBe(VARIES);
    expect(shared([], (n: number) => n)).toBeUndefined();
  });

  it("⛔ two texts in different fonts read VARIES", () => {
    const a = withFont(note(), "Arial", STANDARD);
    const b = withFont(note(), "Verdana", STANDARD);
    expect(shared([a, b], (e) => textFont(e, STANDARD))).toBe(VARIES);
  });
});

describe("⛔ the offered fonts", () => {
  it("⛔ FOLDS IN the selection's own font, and dedupes case-insensitively", () => {
    const got = fontChoices([STANDARD], [], ["Swis721 LtEx BT", "arial"]);
    expect(got).toContain("Swis721 LtEx BT");
    expect(got.filter((f) => f.toLowerCase() === "arial")).toHaveLength(1);
    expect(got, "the style's first family is offered").toContain("Helvetica Neue");
  });

  /** ⚠⚠ macOS, Windows and the browser list NOTHING — the control must still offer. */
  it("⚠⚠ is not empty when the machine lists no fonts", () => {
    expect(fontChoices([], [], []).length).toBeGreaterThan(5);
  });
});

describe("⛔ the TEXT tool's box", () => {
  it("⛔ width is the wrap width; a baseline anchor becomes TOP", () => {
    const p = boxPlacement({ x: 10, y: 20 }, { x: 40, y: 5 }, "left", "baseline");
    expect(p).toEqual({ at: { x: 10, y: 20 }, width: 30, hAlign: "left", vAlign: "top" });
  });

  it("the current justification chooses the edge", () => {
    expect(boxPlacement({ x: 40, y: 5 }, { x: 10, y: 20 }, "center", "middle").at).toEqual({ x: 25, y: 12.5 });
    expect(boxPlacement({ x: 40, y: 5 }, { x: 10, y: 20 }, "right", "bottom").at).toEqual({ x: 40, y: 5 });
  });
});
