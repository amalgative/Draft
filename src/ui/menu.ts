import { registry } from "../commands/registry";
import { TOOLBAR_IDS, type ToolbarId } from "./toolbarIds";
import { chordFor, formatChord } from "../commands/keybindings";
import { activeBindings, isMacPlatform } from "../commands/settings/keybindCommand";
import { COMMAND_CATEGORIES } from "../commands/categories";
import { COMMAND_GROUPS } from "../commands/groups";
import { VISIBLE_PANELS, WINDOW_NOT_PANEL, isPanelBadged } from "../commands/panels";
import { canonicalAlias, shorthandAlias } from "../commands/aliases";
import { commandTitle } from "../commands/commandTitle";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { commandGroupTitleKey, panelLabelCanonical, panelLabelKey } from "./shellText";
import { draftHost } from "../licensing/draftHost";
import { reportItems, type ReportItem } from "../licensing/core/host";
import type { Eula } from "../licensing/core/types";

/**
 * The menu bar's structure (spec.md §11.5).
 *
 * **Data, not markup**, and headless — no React here at all, so the whole shape
 * of the menu is testable without a DOM. That is the same reason `properties.ts`
 * moved into the engine during Phase C's audit: a structure a test cannot read
 * is one that drifts.
 *
 * **Every item is a COMMAND ID, never a callback.** This is the load-bearing rule
 * of §11.5 and the whole reason Phase C started with an audit: an item that
 * called a function directly would be an executable action outside the registry —
 * untypeable, unbindable, and invisible to anything driving Draft. The type makes
 * it impossible to write one.
 */

export interface MenuItem {
  /** A registry command id. Absent on a header or a submenu parent. */
  readonly command?: string;
  /** Shown instead of the command's own title, where the menu wants shorter. */
  readonly label?: string;
  /**
   * The catalogue key for `label`, resolved at RENDER by `labelOf`.
   *
   * ⚠⚠ **The tree is built ONCE and cached**, in `MenuBar`'s
   * `useState(() => menuBar())`, rebuilt only on `layout:changed`. So a `t(...)`
   * called while BUILDING an item is frozen for the life of the mount and the
   * language toggle silently does nothing — the `SETTINGS_TREE` defect wearing
   * a different hat: not module load, but a mount-time cache.
   *
   * ⚠ `labelOf` is called on every render (`MenuBar` lines 121 and 142), so the
   * key resolves there and the cached tree can stay canonical.
   */
  readonly labelKey?: StringKey;
  /**
   * Marked "(preview)" at render — a §11.4 panel whose stage is badged on this
   * channel (DRIVE ND1). ⚠ A flag rather than a resolved string, for `labelKey`'s
   * reason: the tree is cached, and the mark is in the drafter's language.
   */
  readonly preview?: boolean;
  readonly separatorBefore?: boolean;
  /** A non-clickable section heading (`menu-header`). */
  readonly header?: boolean;
  /** Nested items — renders as a submenu that flies out on hover. */
  readonly children?: readonly MenuItem[];
  /**
   * ⛔ fix/112: a TOOLBAR's on/off row (Window ▸ Toolbars) — a toggle with its
   * tick, not a command: it flips that toolbar through `setToolbarShown`, the
   * write the right-click menus, Settings and `TOOLBAR` share. The native menu
   * echoes it back as `toolbar:<id>`.
   */
  readonly toolbar?: ToolbarId;
  readonly chromeToggle?: "showRibbon";
}

export interface Menu {
  readonly title: string;
  readonly items: readonly MenuItem[];
}

const item = (
  command: string,
  label?: string,
  separatorBefore?: boolean,
  labelKey?: StringKey,
): MenuItem => ({
  command,
  ...(label ? { label } : {}),
  ...(separatorBefore ? { separatorBefore } : {}),
  ...(labelKey ? { labelKey } : {}),
});

/**
 * ⚠ `label` stays the canonical title even when a key is given, for the same
 * reason every other item here keeps one: `hiddenRibbon` persists
 * `groupKey(category, title)`, so the group's title is an identity and the key
 * is the display name beside it. `labelOf` prefers the key on every render.
 */
const header = (label: string, labelKey?: StringKey): MenuItem => ({
  label,
  header: true,
  ...(labelKey ? { labelKey } : {}),
});

/**
 * Help's ways of REPORTING something, in the order the vendored licence module gives them
 * (`core/host.ts` `reportItems`): Report an Issue…, Request a Feature…, and — only when the
 * compiled-in document names a public repository — Open an Issue on GitHub… (ruled 2026-10-13).
 *
 * ⚠⚠ **The decision is the module's, so the menu and About cannot disagree.** About renders its
 * GitHub button when `eula.publicRepo` is set, and `reportItems` offers `github-issue` on exactly
 * that test. A beta agreement carries no `publicRepo` (Draft's never did), so a beta build's Help
 * menu is the two emails it always had. A second, Draft-side test here — `isOpenLicence`, say —
 * would be a place for the menu and the About box to come apart.
 *
 * ⚠ The switch is a `Record` over the module's `ReportItem`, so a fourth item upstream fails
 * `tsc` here rather than vanishing from the menu.
 * ⚠ Exported so a test can lay out a BETA record's menu; nothing else calls it.
 */
const REPORT_MENU_ITEM: Record<ReportItem, (first: boolean) => MenuItem> = {
  "mail-issue": (first) => item("help.report", "Report an Issue…", first, "menuItem.help.report"),
  "mail-feature": (first) => item("help.feature", "Request a Feature…", first, "menuItem.help.feature"),
  "github-issue": (first) => item("help.github", "Open an Issue on GitHub…", first, "menuItem.help.github"),
};

export function reportMenuItems(eula: Eula): MenuItem[] {
  return reportItems(eula).map((r, i) => REPORT_MENU_ITEM[r](i === 0));
}

/**
 * The AUTHORED menus — the ones about the application rather than the drawing.
 *
 * §11.5 draws that line and it is why the menu bar is built in two halves: File,
 * Edit, View, Tools, Automate and Window have no registry CATEGORY to come from,
 * and inventing one for them would put "Save" in a menu generated from a
 * namespace. The command menus between them are generated (below), so they
 * cannot disagree with the ribbon about what Draft can draw.
 */
function authoredMenus(): Menu[] {
  return [
    {
      title: "File",
      items: [
        /**
         * ⚠⚠ **New was BUILT, with its own window, and was not in this menu.**
         * `NEW` asks for a template, units, an author tag, a first version and a
         * starting branch — and the only way to reach any of it was to know the
         * word "NEW". This project's second defect class exactly: *the check is
         * not "is it built" but "can it be reached without knowing its command
         * name"*, and a File menu missing New is the most conventional entry in
         * any application being absent from the one place a drafter looks.
         * ⚠ What stops the next one is `menu.test.ts`'s *"the File menu is the
         * door to every file command"* block — it lists every file command or
         * names it deliberately absent, refuses an exception list naming
         * commands that are gone, and asserts NEW is the FIRST entry. ⚠⚠ This
         * line used to say `fileMenuReach`, **a name no test has ever had**, so
         * a reader checking the guard existed would have grepped, found
         * nothing, and concluded it did not.
         */
        item("file.new", "New…", false, "menuItem.file.new"),
        item("file.template", "New From Template…", false, "menuItem.file.template"),
        // ⚠ Beside New because it IS one — a new document of the second kind
        // (*System Definition Spec* §2). No title override: it takes
        // `cmd.file.newSystem.title`, one sentence for one command.
        item("file.newSystem"),
        item("file.newBim"),
        item("file.open", undefined, true),
        item("file.save", undefined, true),
        item("file.saveAs"),
        // The other half of TEMPLATE: a drafter who has set an office's layers,
        // dimension styles and title block up needs to be able to KEEP it, and
        // SAVETEMPLATE was reachable only by typing for the same reason NEW was.
        item("file.saveTemplate", "Save as Template…", false, "menuItem.file.saveTemplate"),
        // ⚠ What a system definition IS, and its four editable fields — the
        // only door to §2.2's `meta`, so it must be findable without its name.
        item("file.systemProps"),
        // ⚠ The way OUT of the unsaved-close refusal, so it has to be findable
        // by somebody who just met that refusal. `closeGuard` names CLOSE by
        // name, and a command named in a refusal but reachable only by typing
        // is half an answer. Beside Save because the message offers both.
        item("file.close", "Close", true, "menuItem.file.close"),
        // ⚠ The tab's right-click menu is where these were BUILT, and a command
        // reachable only from a context menu is reachable only by somebody who
        // already guessed it was there — the same gap `SAVETEMPLATE` and `NEW`
        // had. §11.1's rule is that the menu is the DISCOVERABLE door.
        item("file.closeOthers", "Close Others", false, "menuItem.file.closeOthers"),
        item("file.closeAll", "Close All", false, "menuItem.file.closeAll"),
        // ⚠ Named in the WINDOW-close refusal, so it has to be findable by
        // somebody who just met it — and a refused window with no reachable
        // way out leaves a drafter unable to shut the program down at all.
        item("file.quit", "Quit", false, "menuItem.file.quit"),
        // Where the drawing IS, rather than what happens to it. Both refuse an
        // unsaved drawing by name, so they are honest when they cannot answer.
        item("file.copyPath", "Copy Full Path", false, "menuItem.file.copyPath"),
        item("file.reveal", "Show in Folder", false, "menuItem.file.reveal"),
        // ONE import and ONE export, each asking which format (§13.2). Four
        // entries here became eight the moment `.3dm` and the mesh formats
        // landed, and a File menu that is mostly file formats is one nobody
        // scans.
        item("file.import", "Import…", true, "menuItem.file.import"),
        // ⚠ Directly under IMPORT, because the difference is the whole entry:
        // IMPORT opens the file in a new tab, this merges it into the drawing
        // on screen (added 2026-10-03). Apart, a drafter would not know to ask.
        // ⚠ Not a format entry — the rule above still holds: it asks which
        // format exactly as IMPORT does. It is a different ACT on the same files.
        item("file.importInto", "Import into Drawing…", false, "menuItem.file.importInto"),
        item("file.siteImport"),
        item("file.export", "Export…", false, "menuItem.file.export"),
        item("file.webPresent"),
        /**
         * ⚠ Beside Export because it IS one — the drafter is sending the drawing
         * somewhere — and **the thing that separates them is the only reason it
         * needs its own entry**: Export writes one file and PACKAGE writes the
         * drawing WITH the files it depends on, which is the case Export
         * silently loses.
         *
         * ⚠⚠ No title override, so it takes `cmd.file.package.title`. A
         * `menuItem.*` key here would be a SECOND sentence for one command,
         * free to drift from the first.
         */
        item("file.package"),
        item("file.audit", undefined, true),
        item("file.recover"),
        item("layout.plot", "Plot…", true, "menuItem.layout.plot"),
        item("layout.plotPreview", "Plot Preview…", false, "menuItem.layout.plotPreview"),
        // ⚠ Beside PLOT, because it IS plotting — many sheets, from one drawing
        // or several, under a saved list (added 2026-10-06).
        item("layout.publish", "Publish…", false, "menuItem.layout.publish"),
        /**
         * §18's nine, under ONE submenu — asked for directly, and right.
         *
         * ⚠ **Nine of the File menu's twenty-odd entries were version control**,
         * which made a menu a drafter opens to Save or Export mostly about a
         * feature many of them never touch. The same argument the settings block
         * below already records: a menu nobody scans is not a surface.
         *
         * ⚠ **The GROUPING inside is kept exactly as it was**, because it was
         * reasoned: the four versioning items first, since a version is a thing
         * you do to the DOCUMENT; branches next, being a thing you do to its
         * HISTORY, which a drafter reaches for after understanding a version;
         * sharing last, because it is what the branches and the merge are FOR.
         * Only the depth changed.
         *
         * ⚠ **Every item stays reachable by TYPING** (§11.1) — these are registry
         * commands and a submenu changes nothing about that. The menu is the
         * door for someone who does not yet know the name.
         */
        {
          label: "Version Control",
          labelKey: "menuItem.versionControl",
          separatorBefore: true,
          children: [
            item("version.mark", "Name a Version…", false, "menuItem.version.mark"),
            item("version.list", "Versions", false, "menuItem.version.list"),
            item("version.diff", "Compare Versions…", false, "menuItem.version.diff"),
            item("version.restore", "Restore a Version…", false, "menuItem.version.restore"),
            item("file.openVersion", "Open at a Version…", false, "menuItem.file.openVersion"),
            item("version.branch", "New Branch…", true, "menuItem.version.branch"),
            item("version.branches", "Branches", false, "menuItem.version.branches"),
            item("version.checkout", "Switch Branch…", false, "menuItem.version.checkout"),
            item("version.merge", "Merge a Branch…", false, "menuItem.version.merge"),
            item("version.share", "Share This Drawing…", true, "menuItem.version.share"),
            item("version.unshare", "Stop Sharing", false, "menuItem.version.unshare"),
            item("version.draftspace", "Draft Space…", true, "menuItem.version.draftspace"),
            item("version.auth", "Server Sign In…", false, "menuItem.version.auth"),
          ],
        },
        /**
         * ONE ITEM, not a submenu — asked for directly, and right.
         *
         * This was thirty-odd entries: every settings command listed one at a
         * time, with "All Settings…" at the top of them. Two surfaces for one
         * thing, and the longer one was a menu nobody scans. §11.1's panel is
         * the settings surface now, so this is the door to it.
         *
         * ⚠ **The five TABLE editors moved INTO the panel rather than being
         * dropped** — ALIAS, KEYBIND, RIBBONTOOLS, WORKSPACE and TP. They are
         * not values and cannot be rows, but losing them here would have left
         * them reachable only by typing, which is the trap this project keeps
         * meeting. They are buttons under Customise.
         */
        item("settings.settings", "Settings…", true, "menuItem.settings.settings"),
      ],
    },
    {
      title: "Edit",
      items: [item("edit.undo"), item("edit.redo")],
    },
    {
      title: "View",
      items: [
        item("view.zoom"),
        item("view.zoomExtents"),
        item("view.pan"),
        item("view.regen", undefined, true),
        item("view.preset", "Named Views…", true, "menuItem.view.preset"),
        item("view.orbit", "Orbit…", false, "menuItem.view.orbit"),
        item("view.plan"),
        item("view.pane3d", "3D Pane", true, "menuItem.view.pane3d"),
        item("view.visualStyle", "Visual Style…", false, "menuItem.view.visualStyle"),
        item("view.lighting", "3D Lighting…", false, "menuItem.view.lighting"),
        item("view.sectionBox"),
        item("view.modelDiff"),
        item("view.render", "Render…", false, "menuItem.view.render"),
        item("view.vports", "Viewports…", false, "menuItem.view.vports"),
      ],
    },
    {
      // What belongs to the DRAWING. The application's own settings moved to
      // File ▸ Settings, so neither menu is a second place to find the other's —
      // which is the duplication rule Phase C's audit spent its time on.
      title: "Tools",
      items: [
        item("view.ucs", "UCS…", false, "menuItem.view.ucs"),
        item("view.ucsicon", "UCS Icon", false, "menuItem.view.ucsicon"),
        item("settings.elev", "Elevation…", true, "menuItem.settings.elev"),
        item("settings.units", "Units…", false, "menuItem.settings.units"),
        item("annotate.cannoscale", "Annotation Scale…", false, "menuItem.annotate.cannoscale"),
        item("draw.style", "Text Style…", true, "menuItem.draw.style"),
        item("annotate.dimstyle", "Dimension Style…", false, "menuItem.annotate.dimstyle"),
        item("annotate.hpgaptol", "Hatch Gap Tolerance…", false, "menuItem.annotate.hpgaptol"),
        item("annotate.hpxline", "Hatch Construction Lines…", false, "menuItem.annotate.hpxline"),
        item("annotate.spell", undefined, true),
        item("annotate.tolerance"),
        item("block.designcenter"),
      ],
    },
    {
      /**
       * GENERATED from §11.4's inventory, like the command menus and for the
       * same reason. It was one hand-written entry naming no panel at all —
       * while `panels.ts` said in its own comment that the rail and this menu
       * "read the same array". They did not, and a comment that says two
       * surfaces agree is worth nothing next to a menu built from the table.
       *
       * A panel that is not built still gets a row, greyed by its own
       * availability predicate. §11.4 shows the stubs rather than hiding them,
       * so the inventory reads as a roadmap; hiding them here would have made
       * the rail and the menu disagree again in the other direction.
       */
      title: "Window",
      items: [
        // ⛔ fix/112: one row per toolbar, each a toggle — placed at the top of
        // Window so toolbar visibility toggles are immediately reachable.
        {
          label: "Toolbars",
          labelKey: "menuItem.toolbars",
          children: TOOLBAR_IDS.map((id) => ({
            toolbar: id,
            label: TOOLBAR_CANONICAL[id],
            labelKey: `toolbar.name.${id}` as StringKey,
          })),
        },
        {
          chromeToggle: "showRibbon",
          label: "Ribbon",
          labelKey: "interface.showRibbon.label",
        },
        { header: true, label: "Panels", labelKey: "menu.window.panelsHeader", separatorBefore: true },
        ...VISIBLE_PANELS.filter((p) => !WINDOW_NOT_PANEL.has(p.id) && p.group !== "workspace").map((p) => ({
          ...item(`panel.${p.id}`, panelLabelCanonical(p), false, panelLabelKey(p.id) as StringKey),
          ...(isPanelBadged(p) ? { preview: true } : {}),
        })),
        // §17.7's node editor as a floating window. ⚠ It is HERE rather than
        // only on the corner button's right-click menu, where it could not be
        // found: a window a drafter has to know to right-click for is a
        // window most of them will never see. The corner row stays — it is the
        // fast path from the pane it belongs to — and both ask `NODEWINDOW`.
        item("graph.nodeWindow", "Node Graph Window", true, "menuItem.graph.nodeWindow"),
        { header: true, label: "Workspaces", labelKey: "menu.window.workspacesHeader", separatorBefore: true },
        ...VISIBLE_PANELS.filter((p) => !WINDOW_NOT_PANEL.has(p.id) && p.group === "workspace").map((p) => ({
          ...item(`panel.${p.id}`, panelLabelCanonical(p), false, panelLabelKey(p.id) as StringKey),
          ...(isPanelBadged(p) ? { preview: true } : {}),
        })),
        item("view.vports", "Viewports…", true, "menuItem.view.vports"),
        item("view.workspacemode", "Workflow Mode…", true, "menuItem.view.workspacemode"),
        item("settings.workspace", "Workspaces…", false, "menuItem.settings.workspace"),
        item("settings.wsreset", "Reset Workspace", false, "menuItem.settings.wsreset"),
      ],
    },
    {
      /**
       * ⚠ Draft had NO Help menu until 2026-08-18, and the licence gate is why
       * one exists now: an agreement a drafter accepted and cannot re-read is
       * a worse arrangement than no agreement, and the acknowledgements below
       * it are a LICENCE OBLIGATION rather than a courtesy.
       */
      title: "Help",
      items: [
        // ⚠ No label override, so it takes `cmd.help.reference.title` — and
        // FIRST, above the documentation link: the generated reference is the
        // one Help item that answers a question without leaving Draft.
        item("help.reference"),
        item("help.docs", "Documentation…", false, "menuItem.help.docs"),
        // `updates.md` §5.1, and FIRST-of-its-own-group rather than buried by
        // the three mail links below: it is the only Help item that acts on the
        // installation rather than opening a document or a browser.
        item("help.updates", "Check for Updates…", true, "menuItem.help.updates"),
        item("help.eula", "License…", true, "menuItem.help.eula"),
        item("help.acknowledgements", "Acknowledgements…", false, "menuItem.help.acknowledgements"),
        // ⚠ The report group is LAID OUT BY THE LICENCE MODULE (`reportItems`): the two
        // emails first, then Open an Issue on GitHub… only for a product with a public
        // repository — the same test About's button passes. See `reportMenuItems`.
        ...reportMenuItems(draftHost.eula),
        item("help.support", "Support Development…", true, "menuItem.help.support"),
        item("help.about", undefined, true),
      ],
    },
  ];
}

/**
 * The whole menu bar: authored app menus, with the GENERATED command menus in
 * the middle.
 *
 * Generated menus are dropped when empty rather than shown as an empty list. All
 * five categories have commands today, so that filter is unreachable and a
 * mutation pass says so — it is kept because a category is a fixed list and a
 * build that ever lacks one must not render a menu that opens onto nothing.
 *
 * **Items whose command is not registered are dropped, not rendered dead.** Some
 * of the authored ids above name commands that do not exist yet (a script
 * runner, a help reference); §11.5 wants the menu to show what Draft can do, and
 * an item that cannot run is worse than an absent one. `missingCommands` reports
 * them so the gap is visible rather than silent.
 */
export function menuBar(): Menu[] {
  const authored = authoredMenus();

  // Head and tail of the authored menus, with COMMANDS between them, so a
  // drafter reads File / Edit / the drawing's own vocabulary / the application's.
  const head = authored.slice(0, 2);
  const tail = authored.slice(2);
  return [...head, commandsMenu(), ...tail].map(live).filter((m) => m.items.length > 0);
}

/**
 * The one menu holding everything that draws or edits the drawing.
 *
 * **One top-level menu rather than five**, which is a change from the first
 * build and the right one: Draw, Modify, Annotate, Structure and Model as
 * siblings of File and View made a bar of ten titles, and a menu bar a drafter
 * has to read twice is one they stop using. Each is a SUBMENU now, and the bar
 * is File · Edit · Commands · View · Tools · Window.
 *
 * **It is still generated from the same schema the ribbon will read.** The
 * consolidation is a rendering decision — one level deeper — and changes nothing
 * about where a command's category comes from.
 */
function commandsMenu(): Menu {
  const items: MenuItem[] = COMMAND_CATEGORIES.map((category) => {
    const children: MenuItem[] = [];
    for (const g of COMMAND_GROUPS[category]) {
      const live = g.commands.filter((id) => registry.get(id) !== undefined);
      if (!live.length) continue;
      if (category === "BIM") {
        children.push({
          label: g.title,
          labelKey: commandGroupTitleKey(category, g.title) as StringKey,
          children: live.map((id) => item(id)),
        });
        continue;
      }
      // The heading is what makes a twenty-two item menu scannable, and it is
      // why the group table exists at all (see `groups.ts`).
      children.push(
        header(g.title, commandGroupTitleKey(category, g.title) as StringKey),
      );
      for (const id of live) children.push(item(id));
    }
    // ⚠ The ribbon tab and this submenu are ONE schema, so both follow the key.
    return { label: category, labelKey: `category.${category}` as StringKey, children };
  }).filter((m) => (m.children?.length ?? 0) > 0);

  return { title: "Commands", items };
}

/** The toolbars' names in the canonical language — the menu tree's identity; `labelKey` displays. */
const TOOLBAR_CANONICAL: Readonly<Record<ToolbarId, string>> = {
  draw: "Draw toolbar",
  modify: "Modify toolbar",
  annotate: "Annotate toolbar",
  structure: "Structure toolbar",
  model: "Model toolbar",
  surfaces: "Surfaces toolbar",
  parametric: "Parametric toolbar",
  output: "Output toolbar",
  visualize: "Visualize toolbar",
  cam: "CAM toolbar",
  bim: "BIM toolbar",
};

/** Drop items naming a command that is not registered, recursively. */
function live(m: Menu): Menu {
  return { ...m, items: liveItems(m.items) };
}

// Dropping unregistered ids is a RUNTIME GUARD, and the test asserting
// `missingCommands()` is empty is the filter that keeps it unreachable. Both are
// kept deliberately: the test catches a typo at build time, and this catches a
// command a §12 plugin deregisters at run time, which no test can see.
function liveItems(items: readonly MenuItem[]): MenuItem[] {
  return items
    .map((i) => (i.children ? { ...i, children: liveItems(i.children) } : i))
    .filter((i) => {
      if (i.header || i.toolbar || i.chromeToggle) return true;
      if (i.children) return i.children.some((c) => !c.header);
      return i.command !== undefined && registry.get(i.command) !== undefined;
    });
}

/** The label an item shows: its override, else the command's own title. */
export function labelOf(i: MenuItem): string {
  const label = baseLabelOf(i);
  return i.preview ? t("shell.panel.preview", { label }) : label;
}

function baseLabelOf(i: MenuItem): string {
  // ⚠ The KEY first: `label` is the canonical fallback beside it, kept so an
  // unmigrated item still renders and so the tree stays readable by a test.
  if (i.labelKey) return t(i.labelKey);
  if (i.label) return i.label;
  const def = i.command ? registry.get(i.command) : undefined;
  return (def && commandTitle(def)) ?? i.command ?? "";
}

/**
 * The command's canonical alias, shown beside its label.
 *
 * §11.5 says an in-window menu is rendered rather than native precisely so it can
 * show this — `Draw ▸ Circle    C` teaches the command line, which a native menu
 * cannot do. It is NOT the keybinding, which `keyOf` now supplies separately:
 * the two are different promises, and a menu that ran them together would teach
 * a chord that does not exist.
 */
export function aliasOf(i: MenuItem): string {
  if (!i.command) return "";
  const def = registry.get(i.command);
  return def ? canonicalAlias(def, registry.aliasOverrides()).toUpperCase() : "";
}

/**
 * The SHORTHAND, where a command has one — `C` for CIRCLE, `EXT` for EXTRUDE.
 *
 * §15's own alias tables are keyed on these rather than on the canonical name,
 * and §11.5's own example is `Draw ▸ Circle    C`. Showing only the canonical
 * name, which the first build did, teaches the half a drafter is least likely to
 * type: the whole point of a two-letter alias is that it is what the hand
 * learns.
 *
 * **256 of the 442 commands this menu names have one**, out of 289 in the whole
 * registry of 549 — the shorthands re-measured 2026-12-31, across all commands
 * below, with `shorthandAlias(def, registry.aliasOverrides()) !== ""`.
 *
 * ⚠ 2026-12-14 (Track 2): `SURFREBUILD` (`srebuild`), `SURFEXTRACTISO` (`sextractiso`),
 * `SURFUNTRIM` (`suntrim`), and `SURFBLEND` (`sblend`) joined Model:
 * 372 → 376, 166 → 170 / 290 → 294, 189 → 193.
 *
 * ⚠ 2026-12-14 (Track 1): `AUTOCONSTRAIN` (`aconstrain`) joined Modify ▸ Constraints:
 * 371 → 372, 165 → 166 / 289 → 290, 188 → 189.
 *
 * ⚠ 2026-12-14 (Option 3): 11 1-click 2D constraint commands joined Modify ▸ Constraints
 * (`gccoincident`..`dcangle`): 360 → 371, 155 → 165 / 278 → 289, 178 → 188.
 *
 * ⚠ 2026-12-14 (Option 2): `SURFSPLIT` (`ssplit`), `SURFNETWORK` (`snetwork`/`gordon`),
 * and `SURFCVEDIT` (`scvedit`) joined Model: 357 → 360, 152 → 155 / 275 → 278, 175 → 178.
 *
 * ⚠ 2026-12-14 (Phase 4): `SURFINTERSECT` (`sintersect`) and `SURFTRIM` (`strim`) joined Model ▸ Edit:
 * 355 → 357, 150 → 152 / 273 → 275, and 173 → 175.
 *
 * ⚠ 2026-12-13 (Phase 3): 8 NURBS surface commands joined Model (`surfextrude`..`surfsculpt`):
 * 347 → 355, 143 → 150 / 265 → 273, and 166 → 173 (7 have shorthands; `thicken` has none).
 *
 * ⚠ 2026-12-13 (Phase 2): GEOCONSTRAINT (`gc`) and DIMCONSTRAINT (`dc`) joined
 * Modify ▸ Edit: 345 → 347, 141 → 143 / 263 → 265, and 164 → 166.
 *
 * ⚠ 2026-10-31 (fix/125): THEME (`settings.theme`) joined the registry, in no
 * menu (Settings ▸ Interface ▸ Theme is its other door): 344 → 345. Its one
 * alias is `theme`, its own name and no shorthand, so 141 / 263 and 164 did not move.
 *
 * ⚠ 2026-10-31 (fix/111): PROPBARSIZE (`settings.propbarsize`) joined the
 * registry, in no menu (a Settings row and the bar's own right-click menu are its
 * doors, as PROPBARDOCK's are): 343 → 344. Its alias `pbsize` is shorter than
 * the generated name, so it is a shorthand: 163 → 164; 141 / 263 did not move.
 *
 * ⚠ 2026-10-13: Help ▸ Open an Issue on GitHub… (`help.github`) joined the
 * Help menu after Request a Feature…: 262 / 342 → 263 / 343, re-measured
 * through `menuBar()`. Its one alias is `github`, its own name and no
 * shorthand, so 141 and 163 did not move. (Report an Issue…'s is `bug`, a word;
 * no word shorter than GITHUB names GitHub.)
 *
 * ⚠ 2026-10-07: CPLOTSTYLE (`style.cplotstyle`) joined Structure ▸ Appearance
 * beside CELWEIGHT: 261 / 341 → 262 / 342. Its one alias is `cplotstyle`, its
 * own name and no shorthand, so 141 and 163 did not move.
 *
 * ⚠ 2026-10-06: PUBLISH (`layout.publish`) joined the File menu beside PLOT:
 * 260 / 340 → 261 / 341. Its one alias is `publish`, its own name and no
 * shorthand; PLOT gave that alias up and kept `plot` and `print`, neither a
 * shorthand, so 141 and 163 did not move.
 *
 * ⚠ 2026-10-06: paper space's Sheet panel joined the Window menu as
 * `panel.sheet`: 259 / 339 → 260 / 340. Its one alias is the generated
 * `sheetpanel`, which is no shorthand, so 141 and 163 did not move.
 *
 * ⚠ 2026-10-03, at the MERGE of `main` into `feat/066-solid-chamfer`: each side
 * measured 257 / 337 → 258 / 338 from the same base, and the identical edits
 * merged SILENTLY to 258 / 338 — wrong by one in both. Re-derived from the
 * menu walk and the registry: 259 / 339. The shorthands come only from
 * CHAMFERSOLID, so 141 and 163 are its figures.
 *
 * ⚠ 2026-10-03: §16.13's CHAMFERSOLID (`draw3d.chamfer`) joined Model's Edit
 * group beside Fillet Solid: 257 / 337 → 258 / 338 on its branch. Its aliases
 * are `chamfersolid` and `chamfer3d`, and `chamfer3d` is shorter than the
 * generated name, so it counts as a shorthand: 140 → 141 and 162 → 163.
 *
 * ⚠ 2026-10-02: *System Definition Spec* §3.3/§6's FLEX, NAMEDCONFIG and
 * FLEXTEST joined the Model menu's System group, and the Parameters panel's
 * `panel.parameters` the Window menu: 252 / 332 → 256 / 336. Their aliases are
 * their own names (and the generated `parameterspanel`), none a shorthand, so
 * 140 and 162 did not move. Then §8's PARAM joined the same group:
 * 256 / 336 → 257 / 337; its only alias is `param`, not a shorthand.
 *
 * ⚠ 2026-10-03: IMPORT INTO DRAWING (`file.importInto`) joined the File menu
 * under Import: 257 / 337 → 258 / 338. Its only alias is `importinto`, not a
 * shorthand, so 140 and 162 did not move.
 *
 * ⚠ 2026-10-02, at the MERGE of BOTH: the materials pair and the `.amsys` pair
 * each measured 248 / 328 → 250 / 330 on its own branch, from the same base.
 * The merged tree is 252 / 332. The shorthands come only from materials (the
 * panel's `materials`), so 140 and 162 are its figures; `.amsys` adds none.
 *
 * ⚠ 2026-10-02: the `.amsys` document kind's NEWSYSTEM and SYSPROPS joined the
 * File menu: 248 / 328 → 250 / 330. Their aliases are their own names (and
 * `systemprops`), none a shorthand, so 139 and 161 did not move.
 *
 * ⚠ 2026-09-23: §17.6's COMPPARAM joined the Blocks group, so the menu names it
 * and the registry holds it: 244 → 245 and 321 → 322. Its only alias is its own
 * name, which is not a shorthand, so 139 and 161 did not move — and
 * `docsAgree.test.ts` passed those two while failing the other two.
 *
 * ⚠ 2026-09-23, at the MERGE: CAM's PROFILECHECK landed on `main` first, in
 * Modify's CAM group, alias `profilecheck` and no shorthand. Each branch
 * measured 245 / 322 correctly on its own; the merged tree is 246 / 323.
 * Then PROFILEOUT (CAM S2+S3, alias `profileout`, no shorthand) merged after
 * COMPPARAM: 247 / 324, and again 139 and 161 did not move.
 *
 * ⚠ 2026-09-23: §13.3's AUTOSAVE and SAVETIME joined the registry, 324 → 326.
 * They are settings, reached from Settings ▸ Drawing ▸ Recovery rather than a
 * menu, so 247 did not move; their only aliases are their own names, so 139
 * and 161 did not either.
 *
 * ⚠ 2026-09-29: §6.11's GRIPCOLOR joined the registry, 327 → 328 — grip
 * colours became their own setting. A settings command, reached from Settings ▸
 * Drawing ▸ Appearance rather than a menu, so 248 did not move; its aliases are
 * `gripcolor` and `gripcolour`, neither a shorthand, so 139 and 161 did not
 * either. All four re-measured by `docsAgree.test.ts`, which moved only the one.
 *
 * ⚠ 2026-10-02, at the MERGE onto 0.6.6: `docs/internal/MATERIALS_SCOPE.md` §9 added two,
 * and the menu names both — `panel.materials` in Window and MATERIALASSIGN in
 * Model: 248 → 250 and 328 → 330. The panel's `materials` alias is shorter than
 * its generated `materialspanel`, so it counts as a shorthand: 139 → 140 and
 * 161 → 162. (The branch measured 327 → 329 on 2026-09-24, before GRIPCOLOR.)
 *
 * ⚠ 2026-09-23: CAM's PROFILESVG joined Modify's CAM group beside PROFILEOUT:
 * 247 / 326 → 248 / 327. Its only alias is `profilesvg`, not a shorthand, so 139
 * and 161 did not move.
 *
 * ⚠ 2026-09-17: TWO separate moves, and they are the MIRROR of each other —
 * which is the argument for re-measuring all four every time rather than bumping
 * the one a guard names.
 *
 * - §5.9's HPXLINE joined the Format menu: 243 → 244. It has **no** shorthand, so
 *   the two shorthand figures did not move. The obvious guess was that they would.
 * - §11.6's PROPBARDOCK is a SETTINGS command, so it is in no menu and 244 stayed
 *   put — but `pbdock` **is** a shorthand, so 158 → 159 and 318 → 318. The obvious
 *   guess here was the opposite one, and it was wrong the other way.
 *
 * ⚠ The date moved because TWO of the four did: §7.3's assistant panel added a
 * generated `panel.assistant`, which the Window menu names and which has no
 * shorthand. **A date beside four figures is a claim about all four**, so
 * bumping the two that changed and leaving 2026-09-06 above them would have
 * said the other two were checked when they were not.
 *
 * ⚠⚠ **And it happened again on 2026-09-10, for the same reason**: §17.7's node
 * graph gained a dock, so `panel.nodegraph` is generated, the Window menu names
 * it, and it has no shorthand either. **The two that did NOT move were not
 * assumed — `docsAgree.test.ts` guards all four independently and passed them
 * while failing the other two**, which is a stronger check than re-measuring by
 * hand and the reason the date can move honestly.
 *
 * ⚠ It said *"85 of 119"* for weeks, and the repair had to start by deciding
 * WHICH question that sentence was asking: a peer reading it recorded the
 * correction as *"201 of 258"* — the menu's commands out of the registry's,
 * which is a third question again and answers "how much of the registry is in
 * this menu". Three plausible readings of six words is why both figures are
 * spelled out here with the expression that produces them.
 *
 * **The SHORTEST is the one shown.** Several commands carry three or four
 * aliases — `rotate3d` answers to `3drotate` and `3r` as well — and the shortest
 * is the one §15 tabulates and the only one worth the column width.
 */
export function shorthandOf(i: MenuItem): string {
  if (!i.command) return "";
  const def = registry.get(i.command);
  return def ? shorthandAlias(def, registry.aliasOverrides()).toUpperCase() : "";
}

/**
 * Authored ids naming commands that do not exist.
 *
 * RECURSIVE, because the authored menus now nest — File ▸ Settings is a submenu,
 * and an id typed wrong inside it would otherwise just make the row vanish. This
 * is the build-time filter that keeps `liveItems` unreachable; a typo fails a
 * test with its own id in the message rather than being quietly dropped.
 */
export function missingCommands(): string[] {
  const walk = (items: readonly MenuItem[]): string[] =>
    items.flatMap((i) => (i.children ? walk(i.children) : i.command ? [i.command] : []));
  return authoredMenus()
    .flatMap((m) => walk(m.items))
    .filter((id) => registry.get(id) === undefined);
}

/**
 * The KEY CHORD a command answers to, formatted for this platform — or "".
 *
 * The column §11.5 always wanted and could not have: until §11.1's cascade
 * landed there was no binding table to read, so the menu showed aliases alone
 * and said so in a comment. Now `⌘S` sits beside SAVE, and it MOVES when a
 * drafter rebinds it, because this reads the same merged table the key handler
 * does rather than a second list that would drift from it.
 *
 * **Conditional bindings are not shown** (`chordFor` skips anything with a
 * `when`). `Delete` beside Erase would be a promise that fails whenever nothing
 * is selected, which is most of the time.
 */
export function keyOf(i: MenuItem): string {
  if (!i.command) return "";
  const chord = chordFor(activeBindings(), i.command);
  return chord ? formatChord(chord, isMacPlatform()) : "";
}
