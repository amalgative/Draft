import { describe, expect, it } from "vitest";
import { deserialize, serialize } from "./amdr";
import { Drawing } from "../engine/scene/drawing";
import { BY_LAYER } from "../engine/scene/entity";
import { DEFAULT_CURRENT_HATCH } from "../engine/scene/hatch";
import {
  DEFAULT_CURRENT_DIM_STYLE,
  DEFAULT_CURRENT_TEXT_STYLE,
  type CurrentTextStyle,
} from "../engine/scene/currentText";

/**
 * ⛔⛔ **FIVE DOCBLOCKS SAID "IT BELONGS IN THE FILE" AND THE WRITER IGNORED
 * EVERY ONE OF THEM.**
 *
 * `currentElevation`, `currentThickness`, `currentColor`, `currentLinetype` and
 * `currentLineweight` are documented on `Drawing` as *"drawing state… it belongs
 * in the file"*, and none was serialised until 2026-09-10 — **a drafter's
 * current elevation, thickness and colour did not survive a save.** `currentHatch`
 * is new and joins them.
 *
 * ## ⚠⚠ WHY THIS FILE DOES NOT COMPARE A DRAWING TO ITSELF
 *
 * `amdrRoundTrip.test.ts` asserts `differences(before, saveAndReopen(before))`,
 * which is drawing against drawing. ⛔ **If the writer drops a field it is absent
 * from BOTH sides and that passes.** Every case here asserts a LITERAL value
 * fixed before the save, so a dropped field has something to fail against.
 *
 * ## ⚠ AND IT GOES THROUGH `adoptFrom`, NOT `deserialize` ALONE
 *
 * `fileCommands` deserializes and then `adoptFrom`s, and **`adoptFrom` copied
 * none of these six** — so a reader that parsed them correctly would still have
 * had them thrown away one call later. *A field read and never applied*, which
 * is how the author tag was lost on OPEN.
 */
const NON_DEFAULT = {
  elevation: 12.5,
  thickness: 3,
  color: "#ff0000",
  linetype: "Dashed",
  lineweight: 0.35,
  plotStyle: "Faint",
  hatch: { patternName: "ANSI37", patternScale: 2.5, islandMode: "outer" as const },
};

const withState = (): Drawing => {
  const d = new Drawing("d", "D");
  d.currentElevation = NON_DEFAULT.elevation;
  d.currentThickness = NON_DEFAULT.thickness;
  d.currentColor = NON_DEFAULT.color;
  d.currentLinetype = NON_DEFAULT.linetype;
  d.currentLineweight = NON_DEFAULT.lineweight;
  d.currentPlotStyle = NON_DEFAULT.plotStyle;
  d.currentHatch = NON_DEFAULT.hatch;
  return d;
};

/** Save and reopen exactly as OPEN does — through `adoptFrom`, not around it. */
const saveAndReopen = (d: Drawing): Drawing => {
  const loaded = deserialize(JSON.parse(JSON.stringify(serialize(d))) as unknown, "reopened");
  const live = new Drawing("reopened", "D");
  live.adoptFrom(loaded.drawing);
  return live;
};

describe("⛔ the current-* family survives a save", () => {
  it("⛔⛔ every field comes back, asserted against LITERALS taken before the save", () => {
    const after = saveAndReopen(withState());
    expect(after.currentElevation).toBe(12.5);
    expect(after.currentThickness).toBe(3);
    expect(after.currentColor).toBe("#ff0000");
    expect(after.currentLinetype).toBe("Dashed");
    expect(after.currentLineweight).toBe(0.35);
    expect(after.currentPlotStyle).toBe("Faint");
    expect(after.currentHatch).toEqual({
      patternName: "ANSI37",
      patternScale: 2.5,
      islandMode: "outer",
    });
  });

  /**
   * ⛔⛔ **`"ByLayer"` IS THE DEFAULT AND IT IS A STRING.** `Inherited<number>`
   * makes `currentLineweight` a `number | "ByLayer" | "ByBlock"`, so a schema of
   * `z.number()` would have rejected the field's own default. Colour and
   * linetype are unaffected — `"ByLayer"` is a legal string — **so two of the
   * three look identical and only one is a problem.**
   */
  it("⛔⛔ a ByLayer lineweight survives, and so does ByBlock", () => {
    for (const v of [BY_LAYER, "ByBlock"] as const) {
      const d = new Drawing("d", "D");
      d.currentLineweight = v;
      // ⚠ Forced non-default elsewhere so the document is written at all.
      d.currentElevation = 1;
      expect(saveAndReopen(d).currentLineweight, v).toBe(v);
    }
  });

  /**
   * ⚠⚠ **The promise this had to keep.** `drawing.ts` has always said *"ByLayer
   * is the default, so a drawing that never touches them is unchanged in every
   * file it writes"* — so each field is written only when it DIFFERS. Writing
   * them unconditionally would have falsified a sentence already there.
   */
  it("⚠⚠ an untouched drawing writes NONE of them", () => {
    const dto = serialize(new Drawing("d", "D")) as unknown as Record<string, unknown>;
    for (const k of [
      "currentElevation",
      "currentThickness",
      "currentColor",
      "currentLinetype",
      "currentLineweight",
      "currentPlotStyle",
      "currentHatch",
    ]) {
      expect(k in dto, `${k} was written for a drawing that never touched it`).toBe(false);
    }
  });

  it("⚠ and a touched one writes exactly what changed", () => {
    const d = new Drawing("d", "D");
    d.currentElevation = 4;
    const dto = serialize(d) as unknown as Record<string, unknown>;
    expect(dto.currentElevation).toBe(4);
    expect("currentThickness" in dto, "an untouched sibling must stay absent").toBe(false);
  });

  /**
   * ⛔ **A file written before these existed — which is every `.amdr` and every
   * shipped `.amdt` on disk today.** Absent must read as the default, not as a
   * refusal and not as zero-where-ByLayer-was-meant.
   */
  it("⛔ a document with none of them loads on the shipped defaults", () => {
    const dto = JSON.parse(JSON.stringify(serialize(new Drawing("d", "D")))) as Record<string, unknown>;
    const live = new Drawing("x", "D");
    live.adoptFrom(deserialize(dto, "old").drawing);
    expect(live.currentElevation).toBe(0);
    expect(live.currentColor).toBe(BY_LAYER);
    expect(live.currentLineweight).toBe(BY_LAYER);
    expect(live.currentPlotStyle).toBe(BY_LAYER);
    expect(live.currentHatch).toEqual(DEFAULT_CURRENT_HATCH);
  });

  /**
   * ⚠ §13.1 — one bad field costs that field, never the drawing. A malformed
   * value reads as absent and the default applies, exactly as `author` does.
   */
  it("⚠ a malformed value costs that field and not the file", () => {
    const dto = JSON.parse(JSON.stringify(serialize(withState()))) as Record<string, unknown>;
    dto.currentLineweight = { nonsense: true };
    dto.currentElevation = "not a number";
    const loaded = deserialize(dto, "damaged");
    expect(loaded.drawing.currentLineweight, "fell back to the default").toBe(BY_LAYER);
    expect(loaded.drawing.currentElevation).toBe(0);
    expect(loaded.drawing.currentColor, "its siblings are untouched").toBe("#ff0000");
  });

  /**
   * ⚠ An island mode this build does not know — a newer file — keeps the other
   * two rather than dropping the whole hatch default.
   */
  it("⚠ an unknown island mode costs only the mode", () => {
    const dto = JSON.parse(JSON.stringify(serialize(withState()))) as Record<string, unknown>;
    (dto.currentHatch as Record<string, unknown>).islandMode = "wibble";
    const loaded = deserialize(dto, "newer");
    expect(loaded.drawing.currentHatch).toEqual({
      patternName: "ANSI37",
      patternScale: 2.5,
      islandMode: DEFAULT_CURRENT_HATCH.islandMode,
    });
  });

  /**
   * ⛔⛔ **THE HALF THAT WOULD HAVE BEEN MISSED.** `deserialize` alone is not the
   * app's path: `fileCommands` adopts into a drawing that already exists, and
   * `adoptFrom` copied none of these. Asserted against a receiving drawing whose
   * own values DIFFER, so an `adoptFrom` that did nothing would leave them and
   * fail here.
   */
  it("⛔⛔ adoptFrom carries them onto a drawing that already had its own", () => {
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(withState()))) as unknown, "src");
    const live = new Drawing("target", "D");
    live.currentElevation = 99;
    live.currentColor = "#00ff00";
    live.currentHatch = { patternName: "ANSI31", patternScale: 9, islandMode: "ignore" };
    live.adoptFrom(loaded.drawing);
    expect(live.currentElevation, "the target's own value survived adoption").toBe(12.5);
    expect(live.currentColor).toBe("#ff0000");
    expect(live.currentHatch.patternScale).toBe(2.5);
  });
});

describe("⚠⚠ `currentTextStyle` and `currentDimStyle` — the sixth and seventh", () => {
  /**
   * ⛔ **The reference is taken BEFORE the save, and that is the whole point.**
   *
   * A round trip compared to itself cannot see a field the WRITER drops: save
   * loses it, load never sets it, and both sides agree on the default. The only
   * comparison that catches that is against a value captured before serialize
   * ever ran — which is how the five fields this file exists for were found.
   *
   * ⚠ These two were in memory and adopted correctly for an hour before anything
   * wrote them. `adoptFromCoverage` could not see it either, because `adoptFrom`
   * copies between live objects and never touches the wire.
   */
  const NON_DEFAULT: CurrentTextStyle = {
    styleId: "TITLE",
    height: 3.5,
    hAlign: "center",
    vAlign: "middle",
    bold: true,
    italic: false,
    underline: true,
  };

  it("⛔ survives save and load, against a reference taken beforehand", () => {
    const d = new Drawing("d", "D");
    d.currentTextStyle = NON_DEFAULT;
    d.currentDimStyle = { styleId: "ARCH" };
    const before = { text: d.currentTextStyle, dim: d.currentDimStyle };

    const dto = JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;
    const after = deserialize(dto, "d").drawing;

    expect(after.currentTextStyle, "every field, not just the ones I remembered")
      .toEqual(before.text);
    expect(after.currentDimStyle).toEqual(before.dim);
  });

  it("⚠ an untouched drawing writes neither", () => {
    const dto = serialize(new Drawing("d", "D")) as unknown as Record<string, unknown>;
    expect("currentTextStyle" in dto).toBe(false);
    expect("currentDimStyle" in dto).toBe(false);
  });

  it("⛔ a file written before they existed loads on the defaults", () => {
    // Every .amdr and .amdt on disk today. Absent must read as the default.
    const dto = JSON.parse(JSON.stringify(serialize(new Drawing("d", "D")))) as Record<string, unknown>;
    const live = new Drawing("x", "D");
    live.adoptFrom(deserialize(dto, "old").drawing);
    expect(live.currentTextStyle).toEqual(DEFAULT_CURRENT_TEXT_STYLE);
    expect(live.currentDimStyle).toEqual(DEFAULT_CURRENT_DIM_STYLE);
  });

  it("⚠ §13.1 — an alignment this build does not know costs that field only", () => {
    const d = new Drawing("d", "D");
    d.currentTextStyle = NON_DEFAULT;
    const dto = JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;
    (dto.currentTextStyle as Record<string, unknown>).hAlign = "wibble";
    const after = deserialize(dto, "d").drawing;
    expect(after.currentTextStyle.hAlign, "the unknown one takes the default")
      .toBe(DEFAULT_CURRENT_TEXT_STYLE.hAlign);
    expect(after.currentTextStyle.height, "its siblings are untouched").toBe(3.5);
    expect(after.currentTextStyle.underline).toBe(true);
  });

  it("⚠ and `adoptFrom` carries them, which is the seam that has dropped things", () => {
    const src = new Drawing("s", "D");
    src.currentTextStyle = NON_DEFAULT;
    src.currentDimStyle = { styleId: "ARCH" };
    const live = new Drawing("x", "D");
    live.adoptFrom(src);
    expect(live.currentTextStyle).toEqual(NON_DEFAULT);
    expect(live.currentDimStyle).toEqual({ styleId: "ARCH" });
  });
});

/**
 * ⛔⛔ fix/109 (2026-10-31): what the properties bar now sets with nothing
 * selected — the next text's font, width factor and oblique, and the next
 * dimension's overrides. A field the writer dropped would vanish from both sides
 * of a round trip compared to itself, so the reference is LITERALS.
 */
describe("⛔ fix/109 — the bar's current text and dimension settings survive a save", () => {
  it("⛔ font, width, oblique and the dimension overrides come back", () => {
    const d = new Drawing("d", "D");
    d.currentTextStyle = { ...DEFAULT_CURRENT_TEXT_STYLE, font: "Courier New", widthFactor: 0.8, oblique: 15 };
    d.currentDimStyle = { styleId: "Standard", overrides: { textHeight: 5, footInchForm: "inches" } };
    const after = saveAndReopen(d);
    expect(after.currentTextStyle).toEqual({
      ...DEFAULT_CURRENT_TEXT_STYLE,
      font: "Courier New",
      widthFactor: 0.8,
      oblique: 15,
    });
    expect(after.currentDimStyle).toEqual({
      styleId: "Standard",
      overrides: { textHeight: 5, footInchForm: "inches" },
    });
  });

  it("⚠ overrides alone make the dimension style non-default, so they are written", () => {
    const d = new Drawing("d", "D");
    d.currentDimStyle = { ...DEFAULT_CURRENT_DIM_STYLE, overrides: { textHeight: 5 } };
    expect(saveAndReopen(d).currentDimStyle.overrides).toEqual({ textHeight: 5 });
  });

  it("⚠ a bad width costs that field only", () => {
    const d = new Drawing("d", "D");
    d.currentTextStyle = { ...DEFAULT_CURRENT_TEXT_STYLE, font: "Courier New", widthFactor: 0.8 };
    const dto = JSON.parse(JSON.stringify(serialize(d))) as { currentTextStyle: Record<string, unknown> };
    dto.currentTextStyle.widthFactor = -2;
    const back = deserialize(dto as unknown, "bad").drawing.currentTextStyle;
    expect(back.widthFactor).toBeUndefined();
    expect(back.font).toBe("Courier New");
  });
});
