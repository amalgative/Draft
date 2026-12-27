import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import { ALL_SETTING_ACTIONS } from "../ui/settings/settingsSchema";

/**
 * ⚠⚠ **A COMPONENT THAT TRANSLATES MUST NOT RENDER A RAW `.label`.**
 *
 * Every i18n defect found by driving this app has been the same shape, and it
 * is never the catalogue:
 *
 * | surface | the key existed | the reader used |
 * |---|---|---|
 * | dock tabs | `panel.*` | `p.label` |
 * | menu bar, 48 items | `cmd.*.title` | `i.label` |
 * | settings search | `labelKey` | `r.label` |
 * | the colour swatch's `aria-label` | `labelKey` | `row.label` |
 * | the six settings ACTIONS | `labelKey` — **and nothing supplied it** | `action.label` |
 *
 * Each was found by a person looking at a screen, one surface at a time, after
 * the slice that added the keys was called done. **The catalogue being complete
 * says nothing about whether anything reads it**, and a per-surface test cannot
 * see the surface nobody has thought of yet.
 *
 * So this asks the general question instead: *in a file that imports the
 * translator, does any JSX render a `.label`, `.hint` or `.title` without
 * resolving its key?*
 *
 * ⚠ Scoped to files that IMPORT `t` — a component with no translator has no key
 * to have missed, and flagging it would just teach people to add an allowance.
 * The moment someone adds the import, this starts asking, which is the right
 * moment.
 *
 * ## ⚠ What it cannot see
 *
 * - **One line at a time.** A render split across lines from its guard reads as
 *   bare. None exist today; if one appears, widen the window rather than
 *   allowing the file.
 * - **`Key` anywhere on the line satisfies it.** `{x.label}` beside an unrelated
 *   `foo.titleKey` would pass. Precise enough for the shape that keeps
 *   happening, and cheap enough to actually hold.
 * - **Not whether the key is CORRECT** — `readsCatalog`/`shellText` do that.
 * - **Not non-JSX readers.** `labelOf()` in `menu.ts` is a function, not a
 *   render; `shellText.test.ts` holds that one.
 */
/**
 * ⚠ `aria-label=` takes its own alternative WITH the brace. The first version
 * wrote `(?:aria-label=|[>\s]\{)` and so demanded a word straight after the
 * `=` — it could not match `aria-label={row.label}`, **the very line that sent
 * a French drafter an English announcement.** Caught by the anti-vacuity case
 * below, not by the suite, because the file it walks was already fixed.
 */
const RAW_RENDER = /(?:aria-label=\{|[>\s]\{)\s*(\w+)\.(label|hint|title)\b/;

/**
 * ⚠⚠ **The version log's labels are CANONICAL BY RULING — 2026-08-21.**
 *
 * `entry.label` is written into the `.amdr` version log and crosses the
 * collaboration seam: two drafters in two languages must read the same history,
 * and a label translated at WRITE time would be frozen in whichever language
 * the author happened to be running. It is stored text, not display text — the
 * same argument that keeps `"centre"` in `settings.json`.
 *
 * ⚠ This is the one place the rule above is deliberately not applied, so it is
 * named here rather than silenced by a broader pattern.
 */
/**
 * ⚠⚠ **KEYED BY PATH AND LINE, not by file — upgraded 2026-08-28.**
 *
 * It was `["ui/panels/HistoryPanel.tsx"]`, which silenced the whole FILE: a
 * `{action.label}` added to it later would have been exempt without anybody
 * deciding that. `jsxTextChildren` had already learned this and pins its
 * entries to `path:line` with the text they excuse, so a line-pinned exemption
 * cannot rot into excusing whatever moved into the slot. Same shape here.
 *
 * ⚠ The upgrade was forced by a SECOND case arriving, which is the moment a
 * one-entry list stops being a note and becomes a mechanism.
 */
const CANONICAL_BY_RULING = new Map([
  // ⚠ 286 -> 327 on 2026-08-31: the Version Control toolbar was added above this
  // and pushed it down. A LINE-PINNED exemption is re-aimed whenever the file
  // moves, which is the cost of pinning a POSITION — and the point of it: the
  // pin cannot rot into excusing whatever slid into the old slot.
  ["ui/panels/HistoryPanel.tsx:327", "{entry.label}"],
  /**
   * ⚠⚠ **`m.label` is a version MARK's name — what the drafter typed when they
   * marked a version**, and `m.branch` beside it is a branch name. Both are the
   * drafter's own data, exactly like the filename case below: translating one
   * would rename their mark on screen, and the whole point of the list is that
   * the names match what VMARK and VRESTORE take.
   *
   * ⚠ This line appeared the moment `VersionGraphView.tsx` gained a `t()`
   * import on 2026-09-03 — **the same event as the two UpdatePanel lines
   * below.** The file had rendered it for weeks and this guard only looks at
   * files that already translate something. Twice now, so it is a pattern
   * rather than a coincidence: keying ONE string in a file pulls every render
   * in that file into range.
   */
  ["ui/version/VersionGraphView.tsx:175", "{m.label}"],
  /**
   * ⚠⚠ **`d.label` is `documentLabel(drawing)` — a FILENAME, or the drawing's
   * own name.** It is the drafter's data, not display text: translating it
   * would rename their file on screen. The panel lists which drawings are about
   * to be saved or lost, and the whole point of the list is that the names
   * match what is in the tab bar and on disk.
   *
   * ⚠ These two lines appeared the moment `UpdatePanel.tsx` gained a `t()`
   * import — the file had rendered them for weeks and **this guard only looks
   * at files that already translate something**. Migrating a string moves it
   * into range of guards that never saw it.
   *
   * ⚠⚠ **They were 236 and 255, then 247 and 266, then 278/297, then 283/302, then 287/306, and are
   * now 292 and 311** (2026-10-07: the panel gained its focus trap) —
   * moved first by U3's packaged-install work and again on 2026-08-29 when C7
   * split the panel at the document seam and the status view left for the
   * vendored module. The companion test below is what said so both times, in
   * the same run — which is the entire argument for pinning the TEXT beside the
   * line rather than the line alone.
   *
   * ⚠ **FIVE moves in a fortnight, three on 2026-08-29 alone as C7 reshaped this
   * file, and the pin has never once been wrong about WHICH render it
   * excuses.** Every move was caught in the same run that caused it. A line number is a count and counts rot; the
   * text beside it is what makes the rot self-correcting rather than silent.
   */
  ["updater/ui/UpdatePanel.tsx:292", "{d.label}"],
  ["updater/ui/UpdatePanel.tsx:311", "{d.label}"],
  // CSI MasterFormat specification titles and user-authored spec item names are
  // canonical document data stored inside `.amspec.json`, not UI chrome keys.
  ["bim/ui/AddSpecSectionsModal.tsx:385", "{p.title}"],
  ["bim/ui/AddSpecSectionsModal.tsx:401", "{previewPreset.title}"],
  ["bim/ui/BimQuickDialogs.tsx:287", "{it.title}"],
  ["ui/viewports/SpecWorkspaceViewport.tsx:1133", "{item.title}"],
  ["ui/viewports/SpecWorkspaceViewport.tsx:1392", "{o.label}"],
  ["ui/viewports/SpecWorkspaceViewport.tsx:1472", "{activeItem.title}"],
]);

/**
 * ⚠ Comments removed **without moving any line.** A block comment replaced by
 * `""` shortens the file, and every line number reported after it is wrong — the
 * `aria-label` defect was named as `SettingsPanel.tsx:121` when it sat on 202,
 * eighty-one lines adrift because this file's own doc block is long. A guard
 * that names the wrong line sends its reader to unrelated code and reads like a
 * false positive. Blank the comment, keep its newlines.
 */
const stripComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/^([ \t]*)\/\/.*$/gm, "$1");

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : /\.tsx$/.test(e.name) && !e.name.includes(".test.")
          ? [{ path: `${base}${e.name}`, text: readFileSync(new URL(e.name, dir), "utf8") as string }]
          : [],
  );

describe("⚠⚠ a translating component resolves its keys — every reader, not just the one we looked at", () => {
  const files = () =>
    walk(new URL("../", import.meta.url)).filter((f) => f.text.includes("i18n/t"));

  const offenders = () => {
    const out: string[] = [];
    for (const f of files()) {
      for (const [i, line] of stripComments(f.text).split("\n").entries()) {
        if (line.includes("Key")) continue;
        if (CANONICAL_BY_RULING.has(`${f.path}:${i + 1}`)) continue;
        if (RAW_RENDER.test(line)) out.push(`${f.path}:${i + 1} ${line.trim().slice(0, 80)}`);
      }
    }
    return out;
  };

  it("covers something, and the matcher really matches", () => {
    expect(files().length).toBeGreaterThan(8);
    expect(RAW_RENDER.test("        <span>{action.label}</span>")).toBe(true);
    expect(RAW_RENDER.test("            aria-label={row.label}")).toBe(true);
    expect(RAW_RENDER.test('        <span className="hint">{action.hint}</span>')).toBe(true);
    // ⚠ And it does NOT fire on the resolved form, or nothing could ever pass.
    const ok = "{row.labelKey ? t(row.labelKey) : row.label}";
    expect(RAW_RENDER.test(ok) && !ok.includes("Key")).toBe(false);
  });

  /**
   * ⚠⚠ **An exemption pinned to a LINE goes stale the moment the file moves.**
   * Then it excuses whatever slid into the slot while the render it was written
   * for goes unguarded — silently, and green. So each entry is asked to still
   * be the render it names. `jsxTextChildren` carries the same companion.
   */
  it("⛔ every canonical-by-ruling render is still exactly where it says it is", () => {
    const byPath = new Map(files().map((f) => [f.path, f.text]));
    for (const [entry, expected] of CANONICAL_BY_RULING) {
      const [path, line] = [entry.slice(0, entry.lastIndexOf(":")), entry.slice(entry.lastIndexOf(":") + 1)];
      const text = byPath.get(path);
      expect(text, `${path} is gone, or no longer translates — re-aim this exemption`).toBeDefined();
      expect(
        text!.split("\n")[Number(line) - 1] ?? "",
        `${entry} no longer holds the render it excuses`,
      ).toContain(expected);
    }
  });

  it("no JSX renders a label, hint or title without resolving its key", () => {
    expect(
      offenders(),
      "these render canonical English in every language — resolve the *Key beside them",
    ).toEqual([]);
  });

  /**
   * ⚠ And the other half of the settings-action defect, which the source check
   * above cannot see: the reader was already correct there, and **no action
   * supplied a key.** A guard on readers alone would have stayed green while
   * all six buttons rendered English.
   */
  /**
   * ⚠ Imported at the top, not `await import(...)`ed here. The dynamic form ran
   * in 40ms alone and timed out at 5s inside the full suite — a test that only
   * fails under load reads as flake and gets retried rather than believed.
   */
  it("⚠ and every settings ACTION supplies the key its reader now resolves", () => {
    const actions = ALL_SETTING_ACTIONS;
    expect(actions.length, "no actions found — re-anchor this case").toBeGreaterThan(4);
    expect(
      actions.filter((a) => !a.labelKey || !a.hintKey).map((a) => a.command),
      "these buttons have no key to resolve",
    ).toEqual([]);
  });
});

/**
 * ⚠⚠ **A DOCK PANEL THAT TRANSLATES MUST SUBSCRIBE TO THE LANGUAGE.**
 *
 * dockview mounts each panel into its own React root. `App.tsx` re-renders on a
 * language change — it reads `s.drafting.language` for the tab-retitle effect —
 * and everything in ITS tree follows: menu bar, ribbon, status bar. **A dock
 * panel is not in that tree**, so it keeps whatever text it last produced.
 *
 * Found by driving on 2026-08-21, and only by driving: `LANGUAGE en-US` turned
 * the menu bar English while the Layers panel beside it still read *Activé —
 * cliquez pour désactiver*. Correct keys, correct reader, correct catalogue.
 *
 * > It is the module-load freeze one level up: not a string resolved too early,
 * > but a COMPONENT that is never asked again. A test renders a panel once and
 * > sees the right language; only a live switch shows the staleness.
 *
 * ⚠ **What this cannot see:** whether the hook is called on a path that runs.
 * It checks the file calls it at all. A conditional early return above the call
 * would break the rules of hooks first, so React catches that one.
 */
describe("⚠⚠ a dock panel that translates re-renders when the language changes", () => {
  /**
   * ⚠⚠ **Derived from `App.tsx`'s `components` map, NOT from `ui/panels/`.**
   *
   * The first version of this guard walked `ui/panels/` — which is scoping a
   * check to a DIRECTORY, the exact mistake this file's other cases were
   * written to answer. Two dock-mounted components live outside that folder:
   * `DrawingView` (5 drafter-facing strings) and `SpaceTabs` (10). Neither
   * translates yet, so the directory version was green and would have STAYED
   * green through the slice that migrates them — the guard would have been
   * correct right up until the moment it mattered.
   *
   * ⚠ Reading the map is what makes "is this mounted by dockview?" answerable
   * at all. `ActivityBar` sits in `ui/panels/` and is NOT in the map: `App.tsx`
   * renders it directly in its own JSX, inside the tree that already
   * re-renders. Deriving the list drops it automatically, so it needs no
   * hand-written exception.
   */
  const dockMounted = (): string[] => {
    const app = readFileSync(new URL("../ui/App.tsx", import.meta.url), "utf8") as string;
    expect(app.length, "App.tsx moved — re-anchor this case").toBeGreaterThan(1000);
    const map = /const components = useMemo\(([\s\S]*?)\n    \[/.exec(app);
    expect(map, "App.tsx's dock `components` map has moved or changed shape").not.toBeNull();
    return [...new Set([...map![1].matchAll(/<([A-Z][A-Za-z0-9]*)/g)].map((m) => m[1]))];
  };

  const fileOf = (component: string): { path: string; text: string } | undefined =>
    walk(new URL("../ui/", import.meta.url))
      .map((f) => ({ ...f, path: `ui/${f.path}` }))
      .find((f) => new RegExp(`export (?:function|const) ${component}\\b`).test(f.text));

  it("⚠ reads a real map, and it holds the panels we know are in it", () => {
    const names = dockMounted();
    expect(names.length, "the components map came back empty — the regex missed").toBeGreaterThan(5);
    expect(names).toContain("LayersPanel");
    expect(names).toContain("HistoryPanel");
    // ⚠ And it EXCLUDES the one that only looks like a dock panel.
    expect(names, "ActivityBar is rendered by App directly, not by dockview").not.toContain("ActivityBar");
  });

  it("every dock-mounted component that translates calls useLanguage()", () => {
    const bare: string[] = [];
    for (const name of dockMounted()) {
      const f = fileOf(name);
      if (!f || !f.text.includes("i18n/t")) continue;
      if (!/useLanguage\s*\(/.test(stripComments(f.text))) bare.push(`${name} (${f.path})`);
    }
    expect(
      bare,
      "these keep their last render after a language switch — dockview mounts them outside App's tree",
    ).toEqual([]);
  });
});
