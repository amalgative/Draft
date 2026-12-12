import { afterEach, describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import { LANGUAGES, type LanguageTag } from "./locales";
import { resetLanguageSource, setLanguageSource } from "./t";
import {
  VISUAL_STYLE_LABELS,
  VISUAL_STYLES,
  parseVisualStyle,
  visualStyleLabel,
  type VisualStyle,
} from "../engine/render3d/visualStyle";
import {
  PRESET_LABELS,
  PRESET_VIEWS,
  parsePresetView,
  presetLabel,
  type PresetView,
} from "../engine/render3d/views";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **THE `*_LABELS` CLASS: a table in `engine/render3d` that is BOTH what a
 * drafter reads and what the parser matches on.**
 *
 * Found twice in one slice, which is what makes it a class rather than a bug:
 * `PRESET_LABELS` (`views.ts`) and `VISUAL_STYLE_LABELS` (`visualStyle.ts`).
 * Both were resolved by lower-casing the DISPLAY string and comparing it to
 * typed input, so translating either would have moved the parser under the
 * drafter — the English spelling stops working, and what does work depends on
 * the active language.
 *
 * ⚠ **Assume a new `*_LABELS` map in `engine/` is doing both jobs until someone
 * checks.** The split is cheap; finding it after a translation ships is not.
 *
 * ⚠⚠ **Ten keys the orphan guard cannot see, so they are checked here.**
 *
 * `presetLabel()` builds `view.preset.${v}`, so no literal key appears in
 * source and `view.preset.` had to join the orphan sweep's `TEMPLATED` list.
 * **Every entry on that list is a hole**, and this is the patch for this one —
 * the same bargain `entity.type.` made in `entityTypeName.test.ts`.
 *
 * ⚠ Enumerated from `PRESET_VIEWS` rather than a hand-written list, so an
 * eleventh preset fails here rather than rendering `view.preset.iso` to a
 * drafter.
 *
 * ## ⚠⚠ Why `PRESET_LABELS` still exists, and must NOT be translated
 *
 * It was BOTH display and identity. `parsePresetView` resolves typed input by
 * lower-casing those very strings, so *"sw isometric"* reaches the `sw` preset
 * **through the label**. Translating that table in place would have moved the
 * parser under the drafter: the English spelling would stop working in French,
 * and what did work would depend on the active language.
 *
 * That is `toLowerCase()` bridging display to identity — the same fault as a
 * translated command keyword, and it was sitting in `engine/`. The two roles
 * are separate now, and the cases below hold them apart **in every language**:
 * the canonical table parses, and the catalogue is what a drafter reads.
 */
describe("⚠⚠ every preset view has a display label, in every language", () => {
  const PRESETS = Object.keys(PRESET_VIEWS) as PresetView[];

  it("covers something, and the key set matches the presets exactly", () => {
    expect(PRESETS.length).toBeGreaterThan(5);
    const inCatalog = Object.keys(CATALOG).filter((k) => k.startsWith("view.preset."));
    expect(inCatalog.sort()).toEqual(PRESETS.map((v) => `view.preset.${v}`).sort());
  });

  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))("%s labels every preset", (tag) => {
    setLanguageSource(() => tag);
    const missing = PRESETS.filter((v) => {
      const name = presetLabel(v);
      // ⚠ An unresolved key renders as the key itself — the failure this
      // catches, and it is invisible without asking.
      return !name || name.startsWith("view.preset.");
    });
    expect(missing, `${tag} has no label for these`).toEqual([]);
  });

  /**
   * ⚠⚠ **THE POINT OF THE SPLIT** — and the spellings are WRITTEN OUT HERE.
   *
   * The first version of this asserted `parsePresetView(PRESET_LABELS[v]) === v`,
   * and it **passed with `PRESET_LABELS.sw` translated to "Isométrique SO"** —
   * because `parsePresetView` resolves by scanning that same table, so the test
   * fed the table its own value and watched it agree with itself. A teeth check
   * that passes is the finding: two instruments are not corroboration when one
   * of them is what you used to read the other.
   *
   * These literals are therefore the contract, independent of the table: **what
   * a drafter types must keep working in every language.**
   */
  const CANONICAL: Record<PresetView, string> = {
    top: "Top",
    bottom: "Bottom",
    front: "Front",
    back: "Back",
    left: "Left",
    right: "Right",
    sw: "SW Isometric",
    se: "SE Isometric",
    ne: "NE Isometric",
    nw: "NW Isometric",
  };

  it("the canonical spellings here match the parse table, or one of them moved", () => {
    expect(PRESET_LABELS).toEqual(CANONICAL);
  });

  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))(
    "⚠⚠ %s still parses the CANONICAL name, whatever the display says",
    (tag) => {
      setLanguageSource(() => tag);
      for (const v of PRESETS) {
        // The token — "sw" — and the canonical label — "SW Isometric" — both
        // written here rather than read back out of the table under test.
        expect(parsePresetView(v), `${tag}: the token ${v} stopped parsing`).toBe(v);
        expect(
          parsePresetView(CANONICAL[v]),
          `${tag}: the canonical label "${CANONICAL[v]}" stopped parsing`,
        ).toBe(v);
      }
    },
  );

  it("⚠ and the canonical table is NOT the display table — they may diverge", () => {
    setLanguageSource(() => "fr-FR");
    // ⚠ Not an assertion that French differs everywhere — "Top" may legitimately
    // stay "Top" in some language. It asserts the two are separately reachable,
    // which is what a caller has to be able to rely on.
    const anyDivergence = (Object.keys(PRESET_VIEWS) as PresetView[]).some(
      (v) => presetLabel(v) !== PRESET_LABELS[v],
    );
    expect(anyDivergence, "fr-FR renders every preset exactly as the parse table").toBe(true);
  });
});

describe("⚠⚠ every visual style has a display label, in every language", () => {
  /**
   * ⚠ The canonical spellings, WRITTEN OUT — for the reason the preset block
   * above records: asserting against the table under test is the table agreeing
   * with itself, and that version passed with the mutation in place.
   */
  const CANONICAL: Record<VisualStyle, string> = {
    wireframe: "Wireframe",
    hidden: "Hidden",
    shaded: "Shaded",
    shadedEdges: "Shaded with Edges",
    xray: "X-Ray",
  };

  it("covers something, and the key set matches the styles exactly", () => {
    expect(VISUAL_STYLES.length).toBeGreaterThan(3);
    expect(VISUAL_STYLE_LABELS).toEqual(CANONICAL);
    const inCatalog = Object.keys(CATALOG).filter((k) => k.startsWith("visualStyle.name."));
    expect(inCatalog.sort()).toEqual(VISUAL_STYLES.map((v) => `visualStyle.name.${v}`).sort());
  });

  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))("%s labels every style", (tag) => {
    setLanguageSource(() => tag);
    const missing = VISUAL_STYLES.filter((v) => {
      const name = visualStyleLabel(v);
      return !name || name.startsWith("visualStyle.name.");
    });
    expect(missing, `${tag} has no label for these`).toEqual([]);
  });

  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))(
    "⚠⚠ %s still parses the CANONICAL name, whatever the display says",
    (tag) => {
      setLanguageSource(() => tag);
      for (const v of VISUAL_STYLES) {
        expect(parseVisualStyle(CANONICAL[v]), `${tag}: "${CANONICAL[v]}" stopped parsing`).toBe(v);
      }
    },
  );
});
