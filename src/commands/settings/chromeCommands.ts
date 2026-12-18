import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { CommandDef } from "../types";
import { useSettingsStore, type DraftingSettings } from "../../state/settingsStore";
import { onOffPrompt } from "../format";
import type { ToolbarId } from "../../ui/toolbarIds";

/**
 * RIBBON, TOOLBAR and ACTIVITYBAR — show or hide §11's chrome.
 *
 * One factory rather than three near-identical commands, for the reason the
 * drafting toggles give: three copies of "read it, flip it, say so" is three
 * places for them to disagree about what ON means.
 *
 * **Every one of them is a command because §11.1's first line requires it.** A
 * surface that can be hidden by clicking and shown by nothing is a surface that
 * gets hidden once — which is the same reason `MENUBAR` and `PROPBAR` exist.
 *
 * ⚠ **That argument was only half applied, and a drafter found the other half.**
 * The commands existed, so the chrome was not *unreachable* — but nothing on
 * screen said so. Hide the menu bar and the ribbon together and the two surfaces
 * that advertise what Draft can do are both gone, with the way back knowable
 * only by having read §11. That is the trap §11.3 already refuses one level
 * down: "every right-click menu carries the way BACK, and that is not
 * politeness". `CHROME_SURFACES` is what the status bar's settings menu (§10.5)
 * renders, so the escape is visible from the one strip that can never be hidden.
 */

/** A shell surface that can hide itself, and the setting that says whether it is. */
export interface ChromeSurface {
  readonly key: keyof DraftingSettings;
  /** ⚠ Canonical, and the fallback. `labelKey` beside it is what RENDERS. */
  readonly label: string;
  readonly labelKey: StringKey;
  /** The command that does the same thing when typed — named in the tooltip. */
  readonly alias: string;
}

/**
 * The five surfaces of the shell a drafter can hide.
 *
 * The ViewCube is NOT here, deliberately: it is chrome inside the 3D pane rather
 * than chrome of the shell, and offering it from the status bar would mean
 * offering it when no 3D pane is open. `VIEWCUBE` and §16.5 own it.
 */
export const CHROME_SURFACES: readonly ChromeSurface[] = [
  { key: "showMenuBar", label: "Menu bar", labelKey: "subject.menuBar", alias: "MENUBAR" },
  { key: "showRibbon", label: "Ribbon", labelKey: "subject.ribbon", alias: "RIBBON" },
  { key: "showToolbars", label: "Toolbars", labelKey: "subject.toolbars", alias: "TOOLBAR" },
  { key: "showPropertiesBar", label: "Properties bar", labelKey: "subject.propertiesBar", alias: "PROPBAR" },
  { key: "showActivityBar", label: "Activity bar", labelKey: "subject.activityBar", alias: "ACTIVITYBAR" },
];

/**
 * Flip one, and report what it became.
 *
 * The shared entry point `flipToggle` is for §2's drafting aids, and it exists
 * for the same reason: the menu and the command must not become two
 * implementations of "show it" (§11.1). A menu ITEM flips rather than prompting,
 * because a checkbox that opened a question would be a checkbox that does not
 * know its own state.
 */
export function flipChrome(key: keyof DraftingSettings): boolean {
  const next = !useSettingsStore.getState().drafting[key];
  useSettingsStore.getState().setDrafting({ [key]: next } as Partial<DraftingSettings>);
  return next;
}

/**
 * Every field this factory writes, recorded AS IT IS CALLED.
 *
 * `settable.test.ts` needs to know, and it cannot see it: the write below is
 * `{ [key]: next }`, a computed key, which no search for `field:` can find.
 * That is the exact trap `docs/internal/STATUS.md` names — "remember the computed-key writers
 * (`chromeCommands`'s factory) … which a naive `field:` grep misses".
 *
 * Recorded by the factory rather than listed by hand beside it, because a
 * hand-kept list is the thing that drifts: add a fifth `chromeToggle` and its
 * key is covered without anyone remembering to say so.
 */
const CHROME_TOGGLE_KEYS: (keyof DraftingSettings)[] = [];
export const chromeToggleKeys = (): readonly (keyof DraftingSettings)[] => CHROME_TOGGLE_KEYS;

function chromeToggle(
  id: string,
  title: string,
  aliases: string[],
  key: keyof DraftingSettings,
  /**
   * ⚠⚠ A KEY, not the text. `chromeToggle(…)` is called at MODULE LOAD, so a
   * `t(…)` passed here would resolve once at import and the language toggle
   * would silently do nothing — the `SETTINGS_TREE` trap, which this repo has
   * met at module scope and again inside a `useState` cache. It resolves in
   * `run()` below, per invocation.
   */
  subjectKey: StringKey,
): CommandDef {
  CHROME_TOGGLE_KEYS.push(key);
  return {
    id,
    title,
    aliases,
    async run(ctx) {
      const current = Boolean(useSettingsStore.getState().drafting[key]);
      const res = await ctx.getValue({
        prompt: onOffPrompt(t(subjectKey), current, t("onoff.action.show"), t("onoff.action.hide")),
        keywords: ["ON", "OFf"],
        defaultValue: current ? 0 : 1,
      });
      if (res.kind === "cancelled") return;
      const next = res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
      useSettingsStore.getState().setDrafting({ [key]: next } as Partial<DraftingSettings>);
      ctx.echo(t(next ? "chrome.echo.shown" : "chrome.echo.hidden", { subject: t(subjectKey) }));
    },
  };
}

export const ribbonCommand = chromeToggle(
  "settings.ribbon",
  "Ribbon",
  ["ribbon", "ribbonstate"],
  "showRibbon",
  "subject.ribbon",
);

/**
 * ⛔⛔ **TOOLBAR — fix/112 (2026-10-31): the master switch AND each toolbar.**
 * `TOOLBAR 1` / `0` (and ON / OFf) still turn the toolbars on and off together —
 * the master `showToolbars`, the same field as before. Name one instead —
 * `TOOLBAR Annotate`, then ON or OFf — to turn that toolbar on or off by itself,
 * through `setToolbarShown`, the write the Window menu, the right-click menus
 * and Settings share.
 *
 * ⚠ Registered as a chrome toggle (`CHROME_TOGGLE_KEYS`) so the surfaces that
 * list them still find it; ⚠ literal keyword arrays, which `promptKeywords.ts`
 * reads.
 */
CHROME_TOGGLE_KEYS.push("showToolbars");
export const toolbarCommand: CommandDef = {
  id: "settings.toolbar",
  title: "Toolbars",
  aliases: ["toolbar", "toolbars"],
  async run(ctx) {
    const current = useSettingsStore.getState().drafting.showToolbars;
    const res = await ctx.getValue({
      prompt: onOffPrompt(t("subject.toolbars"), current, t("onoff.action.show"), t("onoff.action.hide")),
      keywords: ["ON", "OFf", "Draw", "Modify", "Annotate", "Structure", "Model", "Surfaces", "Parametric", "Output", "Visualize"],
      defaultValue: current ? 0 : 1,
    });
    if (res.kind === "cancelled") return;
    const one = res.kind === "keyword" ? TOOLBAR_KEYWORD[res.keyword] : undefined;
    if (one) {
      const d = useSettingsStore.getState().drafting;
      const on = d.showToolbars && d.toolbarShown[one] === true;
      const name = t(TOOLBAR_NAME[one]);
      const r = await ctx.getValue({
        prompt: onOffPrompt(name, on, t("onoff.action.show"), t("onoff.action.hide")),
        keywords: ["ON", "OFf"],
        defaultValue: on ? 0 : 1,
      });
      if (r.kind === "cancelled") return;
      const next = r.kind === "keyword" ? r.keyword === "ON" : r.value !== 0;
      const st = useSettingsStore.getState();
      // ⚠ `setDrafting` turns the master on with any toolbar (settingsStore.ts).
      st.setDrafting({ toolbarShown: { ...st.drafting.toolbarShown, [one]: next } });
      ctx.echo(t(next ? "chrome.echo.shown" : "chrome.echo.hidden", { subject: name }));
      return;
    }
    const next = res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
    useSettingsStore.getState().setDrafting({ showToolbars: next });
    ctx.echo(t(next ? "chrome.echo.shown" : "chrome.echo.hidden", { subject: t("subject.toolbars") }));
  },
};

/** TOOLBAR's keywords for one toolbar — canonical, whatever the language. */
const TOOLBAR_KEYWORD: Readonly<Record<string, ToolbarId>> = {
  Draw: "draw",
  Modify: "modify",
  Annotate: "annotate",
  Structure: "structure",
  Model: "model",
  Surfaces: "surfaces",
  Parametric: "parametric",
  Output: "output",
  Visualize: "visualize",
  CAM: "cam",
  BIM: "bim",
};
const TOOLBAR_NAME: Readonly<Record<ToolbarId, StringKey>> = {
  draw: "toolbar.name.draw",
  modify: "toolbar.name.modify",
  annotate: "toolbar.name.annotate",
  structure: "toolbar.name.structure",
  model: "toolbar.name.model",
  surfaces: "toolbar.name.surfaces",
  parametric: "toolbar.name.parametric",
  output: "toolbar.name.output",
  visualize: "toolbar.name.visualize",
  cam: "toolbar.name.cam",
  bim: "toolbar.name.bim",
};

/**
 * ⛔ fix/124: `ACTIVITYBAR` — on / off as before, and now WHERE: Left, Right, Top
 * (centred in the menu bar) or Bottom (centred in the status bar), the owner's four
 * places. Picking a place also shows the rail: a position nobody can see is not
 * one a drafter asked for. Writes the one setting the rail's menu and Settings
 * write (`activityBarPosition`).
 */
CHROME_TOGGLE_KEYS.push("showActivityBar");
const RAIL_KEYWORD: Readonly<Record<string, DraftingSettings["activityBarPosition"]>> = {
  Left: "left",
  Right: "right",
  Top: "top",
  Bottom: "bottom",
};
const RAIL_PLACE: Readonly<Record<DraftingSettings["activityBarPosition"], StringKey>> = {
  left: "activityBar.place.left",
  right: "activityBar.place.right",
  top: "activityBar.place.top",
  bottom: "activityBar.place.bottom",
};
export const activityBarCommand: CommandDef = {
  id: "settings.activitybar",
  title: "Activity Bar",
  aliases: ["activitybar", "actbar"],
  async run(ctx) {
    const current = useSettingsStore.getState().drafting.showActivityBar;
    const res = await ctx.getValue({
      prompt: onOffPrompt(t("subject.activityBar"), current, t("onoff.action.show"), t("onoff.action.hide")),
      keywords: ["ON", "OFf", ...Object.keys(RAIL_KEYWORD)],
      defaultValue: current ? 0 : 1,
    });
    if (res.kind === "cancelled") return;
    const place = res.kind === "keyword" ? RAIL_KEYWORD[res.keyword] : undefined;
    if (place) {
      useSettingsStore.getState().setDrafting({ activityBarPosition: place, showActivityBar: true });
      ctx.echo(t("activityBar.echo.position", { place: t(RAIL_PLACE[place]) }));
      return;
    }
    const next = res.kind === "keyword" ? res.keyword === "ON" : res.value !== 0;
    useSettingsStore.getState().setDrafting({ showActivityBar: next });
    ctx.echo(t(next ? "chrome.echo.shown" : "chrome.echo.hidden", { subject: t("subject.activityBar") }));
  },
};

/**
 * §16.5: "It can be hidden."
 *
 * Through the same factory as §11's surfaces, because it is the same kind of
 * thing — a piece of chrome a drafter may not want — even though it lives inside
 * the 3D pane rather than in the shell.
 */
export const viewCubeCommand = chromeToggle(
  "settings.viewcube",
  "ViewCube",
  ["viewcube", "navvcube"],
  "showViewCube",
  "subject.viewCube",
);
