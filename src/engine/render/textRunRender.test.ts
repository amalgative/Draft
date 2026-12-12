import { describe, expect, test } from "vitest";
import { drawText } from "./textRenderer";
import type { TextStyle } from "../scene/textStyle";
import type { TextEntity } from "../scene/entity";
import type { CameraState } from "../viewport/camera";

/**
 * ⚠⚠ **§8.2's RUNS, ON THE SCREEN.** The model says what a run IS; this says
 * what the renderer DRAWS.
 *
 * ⚠ The invariant that outranks every appearance question is asserted first and
 * everywhere: **the glyphs drawn, concatenated, are the text.** A segmented draw
 * can drop a segment or draw one twice, and neither shows up in a font
 * assertion — it shows up as a word missing from a title block.
 */

const CHAR = 7;

/** One recorded `fillText`, with the font that was in force when it ran. */
interface Drawn {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly font: string;
  readonly align: string;
}

function fakeCtx(): { ctx: CanvasRenderingContext2D; drawn: Drawn[]; rects: number[][] } {
  const drawn: Drawn[] = [];
  const rects: number[][] = [];
  const noop = (): void => {};
  const state = { font: "", textAlign: "left", fillStyle: "", textBaseline: "" };
  const stack: (typeof state)[] = [];
  const ctx = {
    get font() {
      return state.font;
    },
    set font(v: string) {
      state.font = v;
    },
    get textAlign() {
      return state.textAlign;
    },
    set textAlign(v: string) {
      state.textAlign = v;
    },
    fillStyle: "",
    textBaseline: "",
    save: () => void stack.push({ ...state }),
    restore: () => {
      const s = stack.pop();
      if (s) Object.assign(state, s);
    },
    setLineDash: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    transform: noop,
    // ⚠ Width proportional to length AND to the font's pixel size, so a height
    // factor actually changes a measurement — a mock that ignored the size would
    // make every alignment test pass regardless.
    measureText: (s: string) => {
      const px = Number(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1] ?? 10);
      return { width: s.length * CHAR * (px / 10) };
    },
    fillText: (text: string, x: number, y: number) =>
      void drawn.push({ text, x, y, font: state.font, align: state.textAlign }),
    fillRect: (x: number, y: number, w: number, h: number) => void rects.push([x, y, w, h]),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, drawn, rects };
}

const STYLE: TextStyle = {
  id: "s1",
  name: "Standard",
  font: "Arial",
  height: 0,
  widthFactor: 1,
  obliqueAngle: 0,
  bold: false,
  italic: false,
} as TextStyle;

const CAM = { x: 0, y: 0, scale: 4 } as unknown as CameraState;

const text = (over: Partial<TextEntity> = {}): TextEntity =>
  ({
    id: "t1",
    type: "text",
    layerId: "0",
    at: { x: 0, y: 0 },
    content: "NOT FOR CONSTRUCTION",
    height: 10,
    rotation: 0,
    styleId: "s1",
    hAlign: "left",
    vAlign: "baseline",
    ...over,
  }) as TextEntity;

const draw = (e: TextEntity): ReturnType<typeof fakeCtx> => {
  const h = fakeCtx();
  drawText(h.ctx, CAM, e, STYLE, "#fff", undefined);
  return h;
};

describe("⚠⚠ the glyphs drawn are the text — before anything about appearance", () => {
  test("a formatted line draws every character exactly once", () => {
    const e = text({ runs: [{ from: 0, to: 3, bold: true }] });
    const { drawn } = draw(e);
    expect(drawn.map((d) => d.text).join("")).toBe("NOT FOR CONSTRUCTION");
  });

  test("⚠ and so does a formatted MULTI-LINE one, line breaks aside", () => {
    const e = text({
      content: "AMALGATIVE\noffice\nLondon",
      runs: [
        { from: 0, to: 10, bold: true, font: "Century Gothic" },
        { from: 11, to: 17, heightFactor: 0.66667 },
      ],
    });
    const { drawn } = draw(e);
    expect(drawn.map((d) => d.text).join("")).toBe("AMALGATIVEofficeLondon");
  });

  test("⚠⚠ garbage runs cannot lose a character", () => {
    // A file can carry anything. The formatting may be nonsense; the drawing
    // may not be.
    const e = text({
      runs: [
        { from: -20, to: 400, bold: true },
        { from: 9, to: 2, italic: true },
      ] as TextEntity["runs"],
    });
    expect(draw(e).drawn.map((d) => d.text).join("")).toBe("NOT FOR CONSTRUCTION");
  });
});

describe("what the runs actually change", () => {
  test("⚠⚠ a bold run is drawn in a BOLD font and the rest is not", () => {
    const { drawn } = draw(text({ runs: [{ from: 0, to: 3, bold: true }] }));
    expect(drawn).toHaveLength(2);
    expect(drawn[0].text).toBe("NOT");
    expect(drawn[0].font, "the bold run was not drawn bold").toContain("700");
    expect(drawn[1].text).toBe(" FOR CONSTRUCTION");
    expect(drawn[1].font, "the unformatted remainder went bold too").toContain("400");
  });

  /**
   * ⛔⛔ Found on screen, 2026-09-29: a run naming a face the machine lacks fell
   * to the browser's default SERIF, because the run's bare family replaced the
   * style's whole stack. The style's stack is the fallback now.
   */
  test("⛔ a font run FALLS BACK to the style's stack, not to the browser's default", () => {
    const { drawn } = draw(text({ runs: [{ from: 0, to: 20, font: "Century Gothic" }] }));
    expect(drawn[0]?.font).toMatch(/"Century Gothic", Arial$/);
  });

  test("⚠ a font run changes the family, leaving weight and slant alone", () => {
    const { drawn } = draw(
      text({ runs: [{ from: 4, to: 7, font: "Haettenschweiler" }] }),
    );
    const seg = drawn.find((d) => d.text === "FOR");
    expect(seg, "the run's own segment was not drawn").toBeDefined();
    expect(seg?.font).toContain("Haettenschweiler");
    expect(seg?.font).toContain("400");
    expect(drawn.find((d) => d.text === "NOT ")?.font).toContain("Arial");
  });

  test("⚠⚠ a height factor changes the SIZE and keeps the BASELINE", () => {
    /**
     * ⚠ `\H0.66667x;` in a real title block means small text sitting ON the
     * line, not floating in the middle of it. A segment drawn at its own
     * baseline would step up or down mid-word.
     */
    const { drawn } = draw(text({ runs: [{ from: 4, to: 7, heightFactor: 0.5 }] }));
    const small = drawn.find((d) => d.text === "FOR");
    const normal = drawn.find((d) => d.text === "NOT ");
    const px = (f?: string): number => Number(/(\d+(?:\.\d+)?)px/.exec(f ?? "")?.[1] ?? 0);
    expect(px(small?.font)).toBeCloseTo(px(normal?.font) / 2, 6);
    expect(small?.y, "the smaller run left the baseline").toBe(normal?.y);
  });

  test("⚠ an unformatted text draws ONE call per line — the old path, untouched", () => {
    /**
     * ⚠⚠ **99.6% of the corpus's MTEXTs land here.** A text with no runs must draw the
     * pixels it drew before §8.2 existed, so the assertion is on the call COUNT
     * and on `textAlign` still doing the placement.
     */
    const { drawn } = draw(text({ content: "one\ntwo" }));
    expect(drawn).toHaveLength(2);
    expect(drawn.map((d) => d.x)).toEqual([0, 0]);
  });
});

describe("⚠⚠ alignment, which segmenting takes away and must give back", () => {
  test("a right-aligned formatted line ENDS at the anchor", () => {
    /**
     * ⚠ `textAlign` right-aligns whatever single string it is handed, so drawing
     * three segments with it would right-align each on the origin and stack them
     * on top of one another. The pen has to start at `-total` instead.
     */
    const { drawn } = draw(
      text({ content: "ab cd", hAlign: "right", runs: [{ from: 0, to: 2, bold: true }] }),
    );
    expect(drawn.every((d) => d.align === "left"), "still relying on textAlign").toBe(true);
    const total = 5 * CHAR * (CAM.scale * 10) / 10;
    expect(drawn[0].x).toBeCloseTo(-total, 6);
    // ⚠ And the last segment ends where the anchor is.
    const last = drawn[drawn.length - 1];
    expect(last.x + last.text.length * CHAR * CAM.scale).toBeCloseTo(0, 6);
  });

  test("⚠ a centred formatted line straddles the anchor", () => {
    const { drawn } = draw(
      text({ content: "ab cd", hAlign: "center", runs: [{ from: 0, to: 2, bold: true }] }),
    );
    const total = 5 * CHAR * CAM.scale;
    expect(drawn[0].x).toBeCloseTo(-total / 2, 6);
  });

  test("⚠⚠ segments advance left to right without a gap or an overlap", () => {
    // The other half of "the glyphs are the text": they must also be in the
    // right PLACES. A wrong advance draws them on top of each other, which no
    // string assertion can see.
    const { drawn } = draw(
      text({ content: "abcdef", runs: [{ from: 2, to: 4, bold: true }] }),
    );
    let expected = 0;
    for (const d of drawn) {
      expect(d.x).toBeCloseTo(expected, 6);
      expected += d.text.length * CHAR * CAM.scale;
    }
  });
});
