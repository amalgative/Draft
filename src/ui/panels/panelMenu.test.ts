import { describe, expect, it } from "vitest";
import { registry } from "../../commands/registry";
import { EDITABLE_SELECTOR, suppressesNativeMenu } from "../nativeContextMenu";
import { VISIBLE_PANELS } from "../../commands/panels";
import { PANEL_LEVEL_MENU } from "./panelLevelMenu";
import { DOCUMENT_TAB_MENU } from "../documentTabMenu";

/**
 * Right-click, after it was reported that right-clicking gave seemingly random
 * context menus offering only back, forward, stop and reload.
 *
 * ⚠ Two separate claims are checked here, and they fail for different reasons:
 * the webview's own menu is suppressed everywhere it should be, and the menus
 * that replace it name commands that exist.
 */

const SOURCES: Record<string, string> = import.meta.glob("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

const stripped = (t: string): string =>
  t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const CODE: Record<string, string> = Object.fromEntries(
  Object.entries(SOURCES)
    .filter(([p]) => !p.includes(".test."))
    .map(([p, t]) => [p, stripped(t)]),
);

const find = (re: RegExp): string => {
  const key = Object.keys(CODE).find((p) => re.test(p));
  expect(key, `${re} matched no source file`).toBeDefined();
  return CODE[key!];
};

describe("the webview's own menu never appears", () => {
  it("is suppressed for ordinary content", () => {
    // A canvas, a panel row, the status bar — anything that is not a text field.
    const notEditable = { closest: () => null };
    expect(suppressesNativeMenu(notEditable)).toBe(true);
    // A right-click with no target at all is still not an invitation to navigate.
    expect(suppressesNativeMenu(null)).toBe(true);
  });

  it("⚠⚠ is LEFT ALONE inside a text field, which is the whole exemption", () => {
    // In an editable field the native menu is Cut/Copy/Paste/Select All, and
    // Draft has no replacement for it. Suppressing it everywhere would have
    // fixed a nuisance by removing the only clipboard menu the command line has.
    const inAnInput = {
      closest: (sel: string) => (sel === EDITABLE_SELECTOR ? {} : null),
    };
    expect(suppressesNativeMenu(inAnInput)).toBe(false);
  });

  it("names all three editable shapes, not just `input`", () => {
    // A `<span>` inside a contenteditable is a target whose own tag says nothing
    // about whether text is being edited — hence `closest`, and hence all three.
    for (const shape of ["input", "textarea", "contenteditable"]) {
      expect(EDITABLE_SELECTOR).toContain(shape);
    }
  });

  it("⚠ is installed from the ENTRY POINT, before anything renders", () => {
    // From `main.tsx` rather than an App effect, so it covers the licence gate
    // and anything rendered instead of the shell. A right-click on the agreement
    // should not offer to navigate away from it either.
    const main = find(/main\.tsx$/);
    expect(main).toContain("installNativeContextMenuSuppressor()");
  });
});

describe("the panels that replace it", () => {
  /**
   * ⚠ **The list is DERIVED from the panel inventory**, not hand-kept beside it.
   * A tenth panel added to `VISIBLE_PANELS` arrives here automatically and has
   * to be either wired or excused in writing — which is the half that stops this
   * becoming a list somebody trims to make the test pass.
   */
  const NO_MENU: Record<string, string> = {
    properties:
      "every row IS an editable field, where the native Cut/Copy/Paste menu is " +
      "the right answer and `EDITABLE_SELECTOR` already exempts it",
    nodegraph: "not built — `stage: planned`, and the rail shows it disabled",
  };

  it("gives every §11.4 panel a right-click menu, or says why not", () => {
    const missing: string[] = [];
    for (const p of VISIBLE_PANELS) {
      if (NO_MENU[p.id]) continue;
      // ⚠ Matched on the FILENAME, not on a `panels/` prefix. This test lives
      // in that directory, so Vite normalises its siblings' glob keys to
      // `./LayersPanel.tsx` — a pattern anchored on the directory name matches
      // nothing and the loop silently skips every panel. Caught by the positive
      // control below, which is exactly what it is for.
      const body = Object.entries(CODE).find(([path]) =>
        new RegExp(`(^|/)${p.id}(Panel)?\\.tsx$`, "i").test(path),
      )?.[1];
      if (!body) continue;
      if (!/onContextMenu/.test(body)) missing.push(p.id);
    }
    expect(
      missing,
      "these panels fall through to the webview — which is what a drafter " +
        "reported as back/forward/stop/reload",
    ).toEqual([]);
  });

  it("⚠ the sweep can actually fail — a panel with no menu is detected", () => {
    // POSITIVE CONTROL. The loop above skips a panel whose file it cannot find,
    // so a rename would make it pass by looking at nothing. This proves the
    // `onContextMenu` test is what decides the result.
    const layers = find(/(^|\/)LayersPanel\.tsx$/);
    expect(layers).toMatch(/onContextMenu/);
    expect(
      stripped("const x = 1;"),
      "the detector matches anything at all",
    ).not.toMatch(/onContextMenu/);
  });

  /**
   * ⚠⚠ **The sweep above passes a panel whose BACKGROUND answers nothing.** It
   * asks whether `onContextMenu` appears in the file at all, and every panel has
   * one somewhere — on a row, or on the empty state. `BlocksPanel` had both and
   * still fell through: once a drawing HAS definitions the `.palette-empty`
   * branch is gone, so the space beside the rows had no menu, which is exactly
   * the gap `LayersPanel`'s own comment records finding.
   *
   * ⚠ Anchored on the ELEMENT, not the filename: the window between
   * `className="views-panel"` and the next `className=` is that div's own
   * attribute list, so a handler on a CHILD cannot satisfy it.
   */
  it("⚠⚠ the POPULATED panel background answers, not just a row or the empty state", () => {
    const bare: string[] = [];
    for (const [path, body] of Object.entries(CODE)) {
      if (!/Panel\.tsx$/.test(path)) continue;
      for (const m of body.matchAll(/className="views-panel"/g)) {
        const after = body.slice(m.index! + m[0].length);
        const next = after.search(/className=/);
        const ownAttributes = next === -1 ? after : after.slice(0, next);
        if (!/onContextMenu/.test(ownAttributes)) bare.push(path);
      }
    }
    expect(
      bare,
      "this panel's background falls through once it has content — the empty " +
        "state's menu is not a substitute, because it is gone by then",
    ).toEqual([]);
  });

  it("⚠ that sweep can fail — a bare container is detected", () => {
    // POSITIVE CONTROL, and it is the half the sweep above cannot supply: if the
    // class were renamed the loop would examine nothing and pass. This proves
    // the detector both finds the containers and rejects an unwired one.
    const found = Object.entries(CODE).filter(([p, b]) =>
      /Panel\.tsx$/.test(p) && /className="views-panel"/.test(b),
    );
    expect(found.length, "no panel uses views-panel any more — retarget this").toBeGreaterThan(2);
    const unwired = '<div className="views-panel">\n  <div className="views-row" onContextMenu={x}>';
    const after = unwired.slice(unwired.indexOf('className="views-panel"') + 23);
    expect(after.slice(0, after.search(/className=/))).not.toMatch(/onContextMenu/);
  });

  it("every command a panel menu names is real", () => {
    // §11.1: a menu item is a command id. An id that resolves to nothing is a
    // dead row, and `commandItem` renders it disabled rather than dropping it —
    // so without this it would be visibly broken rather than loudly broken.
    // ⚠ Swept over EVERY source rather than a directory, for the reason above —
    // and it costs nothing, because `commandItem` is the panel-menu helper and
    // nothing else calls it. A directory filter here was matching zero files.
    const ids = new Set<string>();
    for (const body of Object.values(CODE)) {
      for (const m of body.matchAll(/commandItem\(\s*session\s*,\s*"([^"]+)"/g)) {
        ids.add(m[1]);
      }
    }
    /**
     * ⚠⚠ **The TABLES too, or this sweep silently stopped covering them.** The
     * panel-level menus moved out of the call sites into `PANEL_LEVEL_MENU` on
     * 2026-08-20 so a panel's TAB and its BODY could not drift apart — and the
     * moment they did, this regex went from matching eleven ids to five without
     * a single test going red. The `> 5` control below is what caught it.
     *
     * The codebase's own rule, turned on itself: anchor a sweep on the CALL —
     * and re-check what the call still looks like after a refactor.
     */
    for (const entries of Object.values(PANEL_LEVEL_MENU)) {
      for (const e of entries) ids.add(e.id);
    }
    for (const e of DOCUMENT_TAB_MENU) ids.add(e.id);
    expect(ids.size, "the sweep found no panel menu items at all").toBeGreaterThan(5);
    const dead = [...ids].filter((id) => !registry.get(id));
    expect(dead, "panel menus name commands nothing registers").toEqual([]);
  });
});
