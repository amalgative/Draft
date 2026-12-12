import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { isColor, snapColorCommand } from "./snapColorCommand";
import { useSettingsStore } from "../../state/settingsStore";
import { registry } from "../registry";

/**
 * SNAPCOLOR — §2.5's marker colour, which had no setting at all until
 * 2026-08-20.
 *
 * ⚠⚠ **The interesting assertion here is the SWEEP, not the command.** The
 * marker is drawn from FOUR places across two panes, and a colour added to some
 * of them is worse than none: the drafter picks green, and the 2D marker turns
 * green while the 3D one and the extension lead-line stay amber. That reads as a
 * rendering bug rather than a half-done setting, and only in the states where
 * those particular things are on screen.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8") as string;

describe("the marker colour reaches EVERY place the marker is drawn", () => {
  it("leaves no direct --snap-marker read in either pane's draw path", () => {
    // ⚠ Anchored on the CALL, not on a name. A `cssVar("--snap-marker", …)`
    // surviving in a draw path is precisely the half-applied setting above.
    const panes = {
      "DrawingView.tsx": read("../../ui/DrawingView.tsx"),
      "View3D.tsx": read("../../ui/View3D.tsx"),
    };
    const offenders: string[] = [];
    for (const [name, src] of Object.entries(panes)) {
      for (const line of src.split("\n")) {
        // The single fallback inside each pane's own snap-colour resolver is the
        // one legitimate read, and it is the line that also names the setting.
        if (!line.includes('cssVar("--snap-marker"')) continue;
        if (line.includes("snapMarkerColor")) continue;
        if (line.trimStart().startsWith("*") || line.trimStart().startsWith("//")) continue;
        offenders.push(`${name}: ${line.trim()}`);
      }
    }
    expect(offenders, "these draw the snap marker without honouring SNAPCOLOR").toEqual([]);
  });
});

describe("⚠ empty means FOLLOW THE THEME, not black", () => {
  it("ships unset", () => {
    // Seeding today's amber would pin the marker to whatever the theme was the
    // first time this shipped, and survive a later light/dark switch.
    expect(useSettingsStore.getState().drafting.snapMarkerColor).toBe("");
  });

  it("is registered and reachable by the names a drafter would try", () => {
    for (const alias of ["snapcolor", "snapcolour", "osnapcolor"]) {
      expect(registry.resolve(alias)?.id, `${alias} resolves`).toBe(snapColorCommand.id);
    }
  });
});

describe("isColor refuses what CSS would silently swallow", () => {
  it("accepts real colours", () => {
    for (const c of ["#ffd24a", "#fff"]) expect(isColor(c), c).toBe(true);
  });

  it("⚠ refuses nonsense, which CSS would ignore without a word", () => {
    // An invalid colour does not throw in CSS — the declaration is dropped and
    // the marker simply keeps its old ink, with nothing said to anyone.
    for (const c of ["", "  ", "#gggggg", "not a colour"]) expect(isColor(c), c).toBe(false);
  });
});

/**
 * ⚠ **`OSNAPS` owns the whole concern now** — requested 2026-08-20: let it offer
 * the aperture and snapcolor options as well. Before this a typed user
 * needed three commands to set object snap up, and the status-bar menu listed
 * all three as rows, which is the same directory problem one level up.
 */
describe("OSNAPS offers the two VALUES beside the twelve switches", () => {
  /**
   * ⚠ `Color`, not `Colour` — decided 2026-08-20. The KEYWORDS a drafter types are
   * US in this app (`ellipse.ts`: `["Arc", "Center"]`), even though its prose is
   * British (*"New objects take their layer's colour"*). The two are different
   * populations and this one is the typed vocabulary.
   */
  it("prompts with Aperture and Color", async () => {
    const { osnapTypesCommand } = await import("./osnapTypesCommand");
    const src = readFileSync(
      new URL("./osnapTypesCommand.ts", import.meta.url),
      "utf8",
    ) as string;
    expect(osnapTypesCommand.id).toBe("settings.osnaps");
    // Anchored on the KEYWORD LIST the prompt actually offers, not on the word
    // appearing anywhere in the file — a comment mentioning aperture would
    // otherwise satisfy this.
    /**
     * ⚠ Anchored on the TAIL of the keyword array, not the whole expression.
     *
     * It has been re-anchored twice in one day — `TYPES` became `types()` when
     * the labels were translated, then became `SNAP_TIER_ORDER.map(keywordFor)`
     * when prompt keywords were pinned to canonical. Both were real changes and
     * neither touched what this test is about, which is that **Aperture and
     * Color are offered**. Matching the head of the array made it fail for
     * reasons it does not care about.
     */
    const kw = src.match(/keywords: \[[^\]]*?,\s*("All",[^\]]+)\]/);
    expect(kw, "the OSNAPS keyword list moved — re-anchor this").not.toBeNull();
    expect(kw![1]).toContain('"Aperture"');
    expect(kw![1]).toContain('"Color"');
  });
});
