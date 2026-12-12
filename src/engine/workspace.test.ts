import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHROME,
  isUsableLayout,
  resolveChrome,
  resolveLayout,
  workspaceRefusal,
} from "./workspace";
import { shippedDefaults } from "../state/settingsPersistence";

/**
 * §11.7's workspaces — the resolution rules, headless.
 *
 * The layout itself is dockview's and is opaque here on purpose; what IS worth
 * testing is every rule about which one wins and what happens when one cannot be
 * read, because those are the paths a drafter meets on the day a build changes.
 */
describe("what counts as a usable layout", () => {
  it("takes an object and refuses everything else", () => {
    // Validating dockview's schema here would mean vendoring it, which is the
    // cross-language coupling A9 avoided. The shape check is the whole contract:
    // anything else resolves as ABSENT rather than throwing into a restore.
    expect(isUsableLayout({ grid: {} })).toBe(true);
    for (const bad of [null, undefined, 0, "", "layout", [], [1, 2]]) {
      expect(isUsableLayout(bad), String(bad)).toBe(false);
    }
  });
});

describe("which layout wins", () => {
  const drawing = { grid: "from-drawing" };
  const app = { grid: "from-app" };

  it("gives the DRAWING's layout precedence over the app default", () => {
    // The answer that makes a per-drawing layout worth having: a drafter who
    // arranged a four-up for a site model expects it back on that model, not the
    // flat-plan arrangement they last used elsewhere.
    expect(resolveLayout(drawing, app)).toBe(drawing);
  });

  it("falls back to the app default when the drawing has none", () => {
    expect(resolveLayout(undefined, app)).toBe(app);
    expect(resolveLayout(null, app)).toBe(app);
  });

  it("falls THROUGH an unreadable drawing layout rather than failing on it", () => {
    // A drawing written by a newer build costs a drafter their arrangement and
    // never their session — §13.1's forward-compatibility rule, applied to
    // something that is not geometry.
    expect(resolveLayout("corrupt", app)).toBe(app);
    expect(resolveLayout([], app)).toBe(app);
  });

  it("returns null when neither is usable, so the caller keeps its built-in", () => {
    expect(resolveLayout(undefined, undefined)).toBeNull();
    expect(resolveLayout("bad", "worse")).toBeNull();
  });
});

describe("chrome is MERGED, not replaced", () => {
  it("fills in a surface the saved workspace never heard of", () => {
    // The rule that lets §11 grow. A workspace saved before `ribbon` existed has
    // no opinion about it, and reading its silence as "off" would mean every
    // older workspace quietly turned off each surface added after it.
    const old = { menuBar: true, propertiesBar: false } as never;
    const merged = resolveChrome(old);
    expect(merged.menuBar).toBe(true);
    expect(merged.propertiesBar).toBe(false);
    expect(merged.ribbon).toBe(DEFAULT_CHROME.ribbon);
    expect(merged.activityBar).toBe(DEFAULT_CHROME.activityBar);
  });

  it("gives the defaults when there is nothing saved at all", () => {
    expect(resolveChrome(undefined)).toEqual(DEFAULT_CHROME);
  });

  it("shows the two surfaces that say what Draft can do", () => {
    // ⚠ REVERSED. These were both off, on the argument that §10 makes the
    // command line primary — which is true about precedence and was applied to
    // the wrong thing. Neither surface competes with the command line; they are
    // where a drafter looks when they do not yet know what to type. §11.3's own
    // first line had already said the ribbon is the default command surface.
    expect(DEFAULT_CHROME.ribbon).toBe(true);
    expect(DEFAULT_CHROME.menuBar).toBe(true);
    // TOOLBARS stay off, and it is not the same call: §11.6 never claimed them
    // as a default surface, and they repeat the ribbon in a strip with no tabs.
    expect(DEFAULT_CHROME.toolbars).toBe(false);
    expect(DEFAULT_CHROME.activityBar).toBe(true);
    expect(DEFAULT_CHROME.propertiesBar).toBe(true);
  });

  it("agrees with the SETTINGS STORE, which holds the same defaults twice", () => {
    // ⚠⚠ Two copies, and they cannot be one: `engine/` imports nothing from
    // `state/`, which is what lets a workspace be reasoned about headlessly.
    // So the copies are held together HERE, where a test may import both.
    //
    // The bug this closes is worse than a wrong default, because it is silent
    // and it only appears on the second door: a fresh launch reads the store and
    // shows the ribbon, and restoring a workspace saved before `ribbon` existed
    // reads `DEFAULT_CHROME` and hides it. A drafter reports "opening my
    // workspace turns the ribbon off", and neither file is wrong on its own.
    // `shippedDefaults()` rather than the live store: it is captured once at
    // module load, so this asserts what Draft SHIPS with and cannot be moved by
    // whatever another test in the run has set.
    const d = shippedDefaults();
    expect(DEFAULT_CHROME).toEqual({
      menuBar: d.showMenuBar,
      ribbon: d.showRibbon,
      toolbars: d.showToolbars,
      propertiesBar: d.showPropertiesBar,
      activityBar: d.showActivityBar,
    });
  });
});

describe("naming a workspace", () => {
  it("refuses an empty or over-long name", () => {
    expect(workspaceRefusal("", [])).toMatch(/needs a name/);
    expect(workspaceRefusal("   ", [])).toMatch(/needs a name/);
    expect(workspaceRefusal("x".repeat(41), [])).toMatch(/too long/);
  });

  it("refuses a duplicate CASE-INSENSITIVELY", () => {
    // Every other name lookup in the app is (§14's RENAME settled it for layers
    // and styles), and "Drafting" beside "drafting" is two workspaces a drafter
    // cannot tell apart in a list.
    expect(workspaceRefusal("Drafting", ["drafting"])).toMatch(/already exists/);
    expect(workspaceRefusal("Modelling", ["Drafting"])).toBeNull();
  });

  it("trims before judging, so a stray space is not a new workspace", () => {
    expect(workspaceRefusal("  Drafting  ", ["Drafting"])).toMatch(/already exists/);
  });
});

/**
 * ⚠⚠ **A layout with no panels in it, which cost a working 3D pane.**
 *
 * Found by driving on 2026-08-11: `3D` refused with `dockview: referencePanel
 * 'd1' does not exist`, and `settings.json`'s `lastLayout` held `panels: {}`.
 * Closing panels until none remain writes that, the next launch restores it, and
 * everything that docks relative to the drawing fails from then on — **with no
 * way to recover from inside the app**, because `WSRESET` does not exist yet.
 * The drafter's experience is "the 3D pane stopped working, permanently".
 */
describe("a layout with nothing in it is not a layout", () => {
  it("⚠⚠ refuses an empty panel set, so the app default is used instead", () => {
    expect(isUsableLayout({ grid: { root: {} }, panels: {} })).toBe(false);
    expect(resolveLayout({ grid: {}, panels: {} }, { grid: {}, panels: { d1: {} } })).toEqual({
      grid: {},
      panels: { d1: {} },
    });
  });

  it("⚠ still accepts a layout that HAS panels", () => {
    // The guard against fixing it by refusing everything, which would throw a
    // drafter's arrangement away on every launch.
    expect(isUsableLayout({ grid: { root: {} }, panels: { d1: {}, layers: {} } })).toBe(true);
  });

  it("⚠ and a layout that does not mention panels at all is left alone", () => {
    // The module's own rule: the layout is OPAQUE, and a dockview version that
    // names its panels differently must cost an arrangement, never a session.
    // Absent is not the same as empty.
    expect(isUsableLayout({ grid: { root: {} } })).toBe(true);
  });

  it("⚠ a non-object panels field is refused rather than trusted", () => {
    expect(isUsableLayout({ panels: null })).toBe(false);
    expect(isUsableLayout({ panels: 7 })).toBe(false);
  });
});
