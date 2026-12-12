import { describe, expect, it } from "vitest";
import { editorPlacement, isEditableInPlace, EDITABLE_MIN_PX } from "./textEdit";
import { makeText, textLocalBox, type TextEntity } from "./entity";
import { defaultTextStyles, LINE_SPACING } from "./textStyle";
import { pt } from "../geometry/vec";
import type { CameraState } from "../viewport/camera";

/**
 * Where the in-place editor goes (spec.md §14 gap 11).
 *
 * The property that matters throughout: the editor must land where `drawText`
 * puts the GLYPHS, not where the entity's insertion point happens to be. Those
 * differ by up to a whole block, and the difference is exactly what alignment
 * means — so every alignment gets its own case, and the fixtures are
 * deliberately multi-line, because a single line makes "top", "middle" and
 * "bottom" nearly coincide.
 */

const style = () => defaultTextStyles()[0];

/** Zoomed and panned, so nothing can pass by ignoring the camera. */
const cam: CameraState = { scale: 4, offsetX: 100, offsetY: 300 };

const text = (over: Partial<TextEntity> = {}): TextEntity => ({
  ...makeText("t", pt(10, 20), "one\ntwo\nthree", 5, "0"),
  ...over,
});

const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("the font and line step come from the same rules the renderer uses", () => {
  it("sizes the font by height × scale, in DRAWING units", () => {
    // Text scales with the model, unlike lineweight — an editor with a fixed
    // font size would show the wrong size at every zoom but one.
    const p = editorPlacement(text(), style(), cam);
    near(p.fontPx, 20);
    near(p.lineHeightPx, 20 * LINE_SPACING);
  });

  it("follows the zoom", () => {
    const a = editorPlacement(text(), style(), cam);
    const b = editorPlacement(text(), style(), { ...cam, scale: 8 });
    near(b.fontPx, a.fontPx * 2);
    near(b.height, a.height * 2);
  });
});

describe("the anchor sits where the alignment says it does", () => {
  /** Where the anchor lands inside the box, as a fraction of its width. */
  const anchorFraction = (hAlign: TextEntity["hAlign"]) => {
    const p = editorPlacement(text({ hAlign }), style(), cam);
    return p.originX / p.width;
  };

  it("puts a LEFT-aligned box's anchor near its left edge", () => {
    expect(anchorFraction("left")).toBeLessThan(0.2);
  });

  it("puts a CENTRED box's anchor in the middle", () => {
    near(anchorFraction("center"), 0.5, 1e-9);
  });

  it("puts a RIGHT-aligned box's anchor near its right edge", () => {
    expect(anchorFraction("right")).toBeGreaterThan(0.8);
  });

  it("keeps the anchor on the same SCREEN point whatever the alignment", () => {
    // The box moves; the point it is pinned to does not. This is the property a
    // rotated editor depends on, since it turns about that point.
    for (const hAlign of ["left", "center", "right"] as const) {
      const p = editorPlacement(text({ hAlign }), style(), cam);
      near(p.left + p.originX, 100 + 10 * 4); // worldToScreen x of (10, 20)
    }
  });
});

describe("the vertical placement, which is where this goes wrong invisibly", () => {
  /** The first line's baseline, in screen pixels, as the placement implies it. */
  const baselineOf = (vAlign: TextEntity["vAlign"]) => {
    const p = editorPlacement(text({ vAlign }), style(), cam);
    // The box top is one ascent + one pad above the first baseline.
    return p.top + p.fontPx + p.fontPx * 0.25;
  };

  const anchorY = 300 - 20 * 4; // worldToScreen y of (10, 20)
  const block = 3 * 20 * LINE_SPACING;

  it("BASELINE puts the anchor on the first baseline", () => {
    near(baselineOf("baseline"), anchorY);
  });

  it("TOP hangs the block below the anchor", () => {
    near(baselineOf("top"), anchorY + 20);
    expect(baselineOf("top")).toBeGreaterThan(baselineOf("baseline"));
  });

  it("BOTTOM lifts the block above the anchor", () => {
    near(baselineOf("bottom"), anchorY - block + 20 * LINE_SPACING);
    expect(baselineOf("bottom")).toBeLessThan(baselineOf("baseline"));
  });

  it("MIDDLE straddles the anchor, halfway between top and bottom", () => {
    // The one that cannot be got right by accident: it depends on the LINE
    // COUNT, so a one-line fixture would not tell it from the others.
    //
    // Building this found the renderer had it WRONG. `drawText` used a form
    // that is right for one line and hangs a multi-line block entirely below
    // the anchor — three lines came out two whole lines low, LOWER than `top`,
    // and disagreeing with the pick box `textLocalBox` computes. It survived
    // because the only middle-aligned text in the app is dimension text, which
    // is always one line.
    near(baselineOf("middle"), anchorY + (20 - block + 20 * LINE_SPACING) / 2);
    // Genuinely between them, and equidistant.
    near(
      baselineOf("middle") - baselineOf("bottom"),
      baselineOf("top") - baselineOf("middle"),
    );
  });

  it("grows the box by a LINE for every line", () => {
    const one = editorPlacement(text({ content: "one" }), style(), cam);
    const three = editorPlacement(text(), style(), cam);
    near(three.height - one.height, 2 * 20 * LINE_SPACING);
  });
});

describe("the editor agrees with the PICK BOX", () => {
  /**
   * The cross-check that would have caught the renderer bug, and the reason it
   * is worth having: `textLocalBox` decides what a click selects and what the
   * R-tree indexes, `drawText` decides where the glyphs go, and this module
   * decides where the editor goes. Three places, one answer — and until now two
   * of them disagreed by two whole lines for multi-line middle-aligned text.
   */
  const boxTopScreen = (e: TextEntity) => {
    const b = textLocalBox(e);
    // Local box is world-space with Y UP; the screen top is its maxY.
    return 300 - (20 + b.maxY) * 4;
  };

  it("puts the editor over the pick box for every vertical alignment", () => {
    for (const vAlign of ["baseline", "top", "middle", "bottom"] as const) {
      const e = text({ vAlign });
      const p = editorPlacement(e, style(), cam);
      // Within a quarter-line — the pad, plus the difference between a font's
      // ascent and its em box, which neither side can know exactly.
      expect(Math.abs(p.top - boxTopScreen(e))).toBeLessThan(p.lineHeightPx * 0.75);
    }
  });

  it("CONTAINS the pick box horizontally, at every alignment", () => {
    // Containment rather than coincidence, because the editor is deliberately
    // wider — it needs room for the character about to be typed. What must hold
    // is that nothing a click would have selected falls outside the box now
    // covering it.
    for (const hAlign of ["left", "center", "right"] as const) {
      const e = text({ hAlign });
      const p = editorPlacement(e, style(), cam);
      const b = textLocalBox(e);
      expect(p.left).toBeLessThanOrEqual(100 + (10 + b.minX) * 4 + 1e-9);
      expect(p.left + p.width).toBeGreaterThanOrEqual(100 + (10 + b.maxX) * 4 - 1e-9);
    }
  });
});

describe("the width", () => {
  it("is the WRAP WIDTH when the text has one", () => {
    // The authored width is the answer — an editor that guessed here would wrap
    // at a different column from the drawing and show a different shape.
    //
    // 50 rather than 30 units on purpose: at 30 the guessed width happens to
    // land on the SAME number, because the floor for a short line is six ems.
    // A fixture where the right answer and the wrong one coincide cannot tell
    // them apart, and this one did not until a mutation survived.
    const p = editorPlacement(text({ wrapWidth: 50 }), style(), cam);
    near(p.width - p.fontPx * 0.5, 50 * 4);
    // And the guess for the same content is genuinely a different number.
    expect(editorPlacement(text(), style(), cam).width).not.toBeCloseTo(p.width, 3);
  });

  it("is generous when the text has none", () => {
    // Single-line text has no authored width, so the box must not wrap what the
    // entity does not wrap: it has to be WIDER than the longest line.
    const long = text({ content: "a much longer single line of text" });
    const p = editorPlacement(long, style(), cam);
    expect(p.width).toBeGreaterThan(33 * p.fontPx * 0.62);
  });

  it("is still clickable when the text is EMPTY", () => {
    // The state a freshly placed text starts in — a zero-width box cannot be
    // clicked into, and the caret would have nowhere to sit.
    const p = editorPlacement(text({ content: "" }), style(), cam);
    expect(p.width).toBeGreaterThan(p.fontPx * 3);
    expect(p.height).toBeGreaterThan(p.fontPx);
  });
});

describe("rotation", () => {
  it("is NEGATED into CSS degrees, because screen Y is flipped", () => {
    // The same correction `drawText` makes. Carried across unchanged, a text at
    // 30° would be edited in a box leaning 30° the other way.
    const p = editorPlacement(text({ rotation: Math.PI / 6 }), style(), cam);
    near(p.rotation, -30);
  });

  it("turns about the ANCHOR, not the box centre", () => {
    // The anchor is what the text is pinned to; pivoting about the centre would
    // slide the glyphs out from under the box at any angle.
    const p = editorPlacement(text({ rotation: 1 }), style(), cam);
    near(p.left + p.originX, 100 + 10 * 4);
    near(p.top + p.originY, 300 - 20 * 4);
  });
});

describe("when in-place editing is offered at all", () => {
  it("refuses text too small on screen to read what you are typing", () => {
    // The renderer hides text under two pixels; being able to RECOGNISE text is
    // not the same as being able to edit it, so the threshold here is higher.
    expect(isEditableInPlace(text({ height: 5 }), { ...cam, scale: 4 })).toBe(true);
    expect(isEditableInPlace(text({ height: 5 }), { ...cam, scale: 0.5 })).toBe(false);
    expect(EDITABLE_MIN_PX).toBeGreaterThan(2);
  });

  it("decides on the SCREEN size, not on the drawing height", () => {
    // A 0.5-unit label zoomed right in is perfectly editable; a 5000-unit title
    // zoomed right out is not. Height alone answers neither.
    expect(isEditableInPlace(text({ height: 0.5 }), { ...cam, scale: 100 })).toBe(true);
    expect(isEditableInPlace(text({ height: 5000 }), { ...cam, scale: 0.001 })).toBe(false);
  });
});
