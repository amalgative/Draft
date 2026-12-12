import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SNAPS, snapLabel, type SnapKind } from "./snap";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import { SNAP_CATALOG, SNAP_ENGINE_ORDER, SNAP_TIER_ORDER } from "./snapCatalog";
import { STATUS_WIDGET_MENU } from "../../ui/statusWidgetMenu";

/**
 * ⚠⚠ **There were TWO lists of snap names and they had drifted.** `OSNAPS`
 * called `center` **"Center"**; Settings called it **"Centre"**. The OSNAPS
 * label is the KEYWORD a drafter types, so the panel was teaching a spelling the
 * prompt would not accept — and nothing was broken enough for anyone to notice.
 *
 * ⚠ The same duplication had already cost something bigger: the settings panel
 * was missing `apparent` and `extension` entirely until 2026-08-20. The status
 * bar's inline toggles would have been a THIRD copy, which is what prompted the
 * catalog.
 */
describe("⚠⚠ ONE catalog, covering every snap the engine has", () => {
  const kinds = Object.keys(DEFAULT_SNAPS) as SnapKind[];

  it("names every kind", () => {
    const missing = kinds.filter((k) => !SNAP_CATALOG[k]);
    expect(missing, "these snap kinds have no entry in the catalog").toEqual([]);
  });

  it("names nothing the engine does not have", () => {
    const strays = (Object.keys(SNAP_CATALOG) as SnapKind[]).filter((k) => !kinds.includes(k));
    expect(strays).toEqual([]);
  });

  it.each(["SNAP_TIER_ORDER", "SNAP_ENGINE_ORDER"] as const)("%s is a permutation of them", (n) => {
    // ⚠ An order that DROPPED one would hide that kind from whichever surface
    // reads it, which is exactly how `apparent` and `extension` went missing.
    const order = n === "SNAP_TIER_ORDER" ? SNAP_TIER_ORDER : SNAP_ENGINE_ORDER;
    expect([...order].sort()).toEqual([...kinds].sort());
  });

  it("⚠⚠ spells Center the way the app's KEYWORDS do, not the way its prose does", () => {
    /**
     * ⚠ **This assertion was `"Centre"` for about an hour and it was wrong.**
     * The two lists disagreed (`OSNAPS` said `Center`, Settings said `Centre`)
     * and I unified them on the British spelling "because the rest of the app
     * uses British" — having sampled PROSE and not KEYWORDS.
     *
     * The keywords a drafter TYPES are US: `ellipse.ts` prompts with
     * `["Arc", "Center"]`, `dimCommands.ts` with `["Above", "Centered"]`. This
     * label is a keyword, so it follows those.
     *
     * ⚠ The lesson is not about spelling. **"The rest of the app" is not one
     * population** — prose and typed vocabulary are different, and a convention
     * sampled from the wrong one is confidently wrong.
     */
    expect(SNAP_CATALOG.center.label).toBe("Center");
  });

  it("⚠ every label is a KEYWORD, so none may carry a spelling the prompt refuses", () => {
    // A guard on the class rather than on `center` alone: the labels reach
    // `OSNAPS`'s keyword list verbatim, so a British form added to any of them
    // would be offered and then not accepted.
    const british = Object.values(SNAP_CATALOG)
      .map((v) => v.label)
      .filter((l) => /centre|colour|ised\b/i.test(l));
    expect(british, "these labels are typed as keywords and must use the US forms").toEqual([]);
  });

  it("gives every hint something the label does not already say", () => {
    const lazy = (Object.entries(SNAP_CATALOG) as [SnapKind, { label: string; hint: string }][])
      .filter(([, v]) => v.hint.toLowerCase() === `snap to the ${v.label.toLowerCase()} of an object.`)
      .map(([k]) => k);
    expect(lazy).toEqual([]);
  });
});

describe("the status bar's OSNAP menu", () => {
  it("lists the per-type toggles inline", () => {
    expect(STATUS_WIDGET_MENU.OSNAP.snapTypes).toBe(true);
  });

  it("⚠ keeps OSNAPS, ABOVE the twelve, as the way in for typed users", () => {
    // Decided 2026-08-20. It is the typeable route (§11.1), the only one-action
    // way to All/None, and now the only route to Aperture and Colour as well —
    // which is why it leads rather than trails.
    expect(STATUS_WIDGET_MENU.OSNAP.leadExtras).toEqual(["settings.osnaps"]);
  });

  it("⚠⚠ does NOT list APERTURE or SNAPCOLOR — they live inside OSNAPS now", () => {
    // The menu had become a directory of the three commands touching object
    // snap, which is the shape the right-click ruling replaced everywhere else.
    const all = [
      ...(STATUS_WIDGET_MENU.OSNAP.leadExtras ?? []),
      ...(STATUS_WIDGET_MENU.OSNAP.extras ?? []),
    ];
    expect(all).not.toContain("settings.aperture");
    expect(all).not.toContain("settings.snapcolor");
  });

  it("⚠ is the ONLY widget with inline sub-toggles, and the others are not oversights", () => {
    // SNAP/GRID/POLAR are one boolean each; their detail is a VALUE and prompts.
    const withToggles = Object.entries(STATUS_WIDGET_MENU)
      .filter(([, v]) => v.snapTypes)
      .map(([k]) => k);
    expect(withToggles).toEqual(["OSNAP"]);
  });
});

/**
 * ⚠⚠ **AND THERE WAS A THIRD LIST, which this file's own header did not know.**
 *
 * The header above says *"there were TWO lists"* and names the pair it merged.
 * `snapLabel` in `snap.ts` was a third, in a different file under a different
 * name, and it survived the consolidation untouched — **feeding the canvas
 * marker**, which is the amber word beside the cursor on every point a drafter
 * picks, and the Shift+right-click override menu.
 *
 * It had drifted too, in ENGLISH: *"Apparent Intersection"* against the
 * catalogue's *"Apparent intersection"*.
 *
 * ⚠ **A fix named for the lists it merged reads as complete.** Found on
 * 2026-08-21 by running the app in French and hovering an endpoint — the
 * settings panel said *Extrémité* and the marker said *Endpoint*.
 *
 * ⚠ What this CANNOT see: a fourth copy that is never rendered through
 * `snapLabel` at all. It checks that these two agree, not that no other table
 * exists — for that, the question is still *what does this file RENDER?*
 */
describe("⚠⚠ the canvas marker reads the SAME source as the settings panel", () => {
  const kinds = SNAP_ENGINE_ORDER;

  afterEach(resetLanguageSource);

  it("covers something, so this cannot pass vacuously", () => {
    expect(kinds.length).toBeGreaterThan(10);
  });

  it("agrees with the catalogue in the canonical language", () => {
    const differ = kinds.filter((k) => snapLabel(k) !== SNAP_CATALOG[k].label);
    expect(differ, "the marker and the panel are two copies again").toEqual([]);
  });

  /**
   * ⚠⚠ **The half that actually catches a re-introduced literal table.** A
   * hardcoded English table agrees with the catalogue in English and stops
   * agreeing the moment the language changes — which is exactly how this one
   * hid: nothing in English looked wrong.
   */
  it("⚠⚠ and STILL agrees once the language changes", () => {
    setLanguageSource(() => "fr-FR");
    const differ = kinds.filter((k) => snapLabel(k) !== SNAP_CATALOG[k].label);
    expect(differ, "snapLabel has stopped resolving through the catalogue").toEqual([]);
    // …and it really is translated, so the comparison is not two fallbacks.
    expect(snapLabel("endpoint")).toBe("Extrémité");
  });
});
