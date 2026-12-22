import type { PanelIconId } from "../ui/icons";
import type { WorkspaceModeId } from "../engine/workspaceModes";
import { VERSION } from "../version";
import {
  badged as stageBadged,
  visible as stageVisible,
  enabled as stageEnabled,
  type Stage,
} from "../licensing/core/stage.ts";

/**
 * The panel inventory (spec.md §11.4) — ONE table, read by the activity bar's
 * rail, by the Window menu, and by the commands that open them.
 *
 * §11.4 requires exactly that: "The rail is the fast way and the menu is the
 * discoverable way, and they list the same panels in the same order because they
 * read the same array. Two hand-maintained lists is how a panel ends up in one
 * and not the other." **For a build it was not true**: the Window menu held one
 * hand-written entry and named no panel at all, while this file's own comment
 * said it was read by both.
 *
 * **It lives beside the commands rather than in `ui/`** because opening a panel
 * IS a command now (§11.1) and this is the table those commands are generated
 * from — the same shape `draftingToggleCommands` takes. The icon id is a
 * type-only import, so nothing here depends on the UI at runtime.
 *
 * ⚠⚠ **`stage` replaced `enabled: boolean` on 2026-08-18.** The old rule — a
 * stub is shown DISABLED rather than hidden, so the inventory reads as a
 * roadmap — is a discipline aimed at developers, and for them it stays: a dev
 * build still lists every panel §11.4 names. But a beta tester is a stranger,
 * and a rail of greyed icons is what a product looks like when it is not ready.
 *
 *   shipped  — everywhere        planned  — dev only, disabled, reason intact
 *   preview  — dev + beta        internal — dev only
 *
 * ⚠ `panelCommands` reads this too, so a hidden panel's COMMAND is never
 * registered. A panel absent from the rail but still typeable would be hidden
 * in name only.
 */
export interface ActivityPanelDef {
  /** The dockview panel id, and the icon key. */
  readonly id: string;
  readonly icon: PanelIconId;
  /**
   * ⚠⚠ **There is no `label` and no `purpose` here, and there were.**
   *
   * Both were English strings on this table, and both were only ever a FALLBACK
   * inside `panelLabel`/`panelPurpose` for a catalogue key that
   * `shellText.test.ts` proves always exists — **so neither branch could run.**
   * Ten panels carried twenty unreachable strings, and the drafter-facing census
   * counted them, so every new panel pushed a ceiling that exists to fall.
   *
   * The strings live in the catalogue under `panel.<id>.label` and
   * `panel.<id>.purpose`, which is where the French ones already were. **Nothing
   * a drafter reads changed.**
   */
  readonly stage: Stage;
  /** Why it is not available. Required for anything not `shipped`. */
  readonly reason?: string;
  /**
   * The width below which this panel cannot show what it shows, in px, applied
   * as dockview's `minimumWidth`.
   *
   * ⚠⚠ **IT LIVES ON THE INVENTORY BECAUSE A PANEL IS CREATED IN TWO PLACES** —
   * `buildDefaultLayout` and the activity-rail toggle — and a floor set beside
   * only one of them would be missing from every panel a drafter had closed and
   * reopened. **That is the harder half to notice**: correct on first run, wrong
   * ever after.
   *
   * ⚠⚠ **It is ALSO the width a panel OPENS at** (decided 2026-09-29, spec.md
   * §11.4): a side panel the drafter has never resized opens at this floor, and
   * one they HAVE resized opens at their width (`drafting.panelWidths`,
   * `ui/shell/sideWidths.ts`). So every docked side panel carries one now —
   * `layers` and `nodegraph` for the reasons at their entries, the rest measured
   * on screen on 2026-09-29 (see `LIST_PANEL_FLOOR` and `properties`).
   */
  readonly minWidth?: number;
  /**
   * Aliases BESIDE the generated `<id>panel` one — the word a drafter from
   * another CAD already types for this panel.
   *
   * ⚠ Rare on purpose: `panelCommands` explains why the generated alias is long
   * (`LAYERS` would be a second thing called almost `LAYER`). An entry belongs
   * here only when no command owns the shorter word and the drafter's habit
   * does. `materials` is the first: there is no `MATERIAL` command, and
   * `MATERIALS` is what opens a materials browser elsewhere.
   */
  readonly aliases?: readonly string[];
  /**
   * Optional workspace modes where this panel appears on the Activity Bar.
   * When omitted, the panel is shown across all workflow modes. Users can also
   * toggle `Show all panels` from the Activity Bar context menu.
   */
  readonly workspaceModes?: readonly WorkspaceModeId[];
  /**
   * Section grouping in the Window menu: general drawing panels vs
   * discipline/workspace panels. Defaults to `"panel"`.
   */
  readonly group?: "panel" | "workspace";
}

/**
 * The floor for a LIST panel — History, Block libraries, Blocks, Xrefs,
 * Underlays, Views, Selection filter, Assistant (decided 2026-09-29).
 *
 * ⛔ **Measured, not chosen by eye**: in the built app at 1440x900 each of these
 * was dragged down from 520 px in 8 px steps with a probe counting any element
 * that ran past the panel's right edge. **None clipped at 240**, and the first
 * clip anywhere was at 183 (Xrefs' footer hint). Their rows are one flexible
 * name plus a count or a glyph, so below ~240 the NAME column is what pays, and
 * a name cut to a few letters is a list nobody can read.
 *
 * ⚠ One thing at 240 does ellipsise and is not a defect: Block libraries'
 * single-line footer hint truncates below ~440 by design (`text-overflow`), and
 * no floor a side panel could afford keeps it whole.
 *
 * ⚠ The TAB STRIP is not what this protects. Several panels tabbed together
 * overflow their strip at any width a drafter would give up; dockview's `⌄ N`
 * chevron is the answer to that, not a wider column.
 */
export const LIST_PANEL_FLOOR = 240;

export const ACTIVITY_PANELS: ActivityPanelDef[] = [
  {
    id: "properties",
    icon: "properties",
    stage: "shipped",
    /**
     * ⛔ **280, measured 2026-09-29.** Properties is a grid of a FIXED 90 px label
     * column (`PropertiesPanel.tsx`, `gridTemplateColumns: "90px 1fr"`) and a
     * flexible value column, so every pixel lost comes out of the VALUES. Dragged
     * down with a line, a circle, two objects and a dimension selected, the
     * first control ran past the edge at **183** (the `ByLayer` linetype and
     * lineweight dropdowns). 280 leaves the value column ~160 px — a twelve-digit
     * coordinate, `Continuous`, a dimension style name — rather than the ~75 px
     * it has at the clipping point, where a coordinate scrolls inside its box.
     *
     * ⚠ **It does not narrow the default column.** Properties shares its column
     * with Layers (432), and a column cannot be narrower than its widest floor;
     * it governs when Properties stands alone.
     *
     * ⚠ Long labels (`Background mask`, `Baseline spacing`) WRAP at every width
     * — the label column is fixed — so no floor changes them.
     */
    minWidth: 280,
  },
  {
    id: "layers",
    icon: "layers",
    stage: "shipped",
    /**
     * ⛔ **WHAT 432 PROTECTS**, so it can be re-checked rather than trusted:
     * `Name` is the only flexible column and absorbs every loss as the panel
     * narrows. **Measured in the built app at the floor: `Name` ~102 px**, or
     * ~72 on a sheet where `VP` is present too.
     *
     * ⚠⚠ **IT SAID 400, AND THAT NUMBER WAS ARITHMETIC PERFORMED ON A DEFECT.**
     * The derivation spent `Type` at 58 px because the linetype swatch was
     * rendering 15 px wide — `.uisel-label svg` was crushing it, silently, and
     * the column had been sized to the crushed thing. **I measured the defect and
     * sized the panel to it**, in the same day, and the fix that restored the
     * swatch to 46 px left `Name` at ~71 px — below the bar this floor exists to
     * clear.
     *
     * ⛔ **So 432 is the original derivation corrected, not a second trade.** The
     * cost on first run moves from ~160 px of drawing area to ~192; the first
     * was accepted explicitly, and the second was reported.
     *
     * ⚠ `State`'s 96 px holds four glyphs and may well be trimmable, which would
     * give some of this back. **Nobody has measured it**, so it is an item rather
     * than an option — and shrinking someone else's column on a guess is how the
     * first wrong number got here.
     */
    minWidth: 432,
  },
  {
    id: "history",
    icon: "version-control",
    stage: "shipped",
    minWidth: LIST_PANEL_FLOOR,
  },
  /**
   * ⚠⚠ **This slot was §11.8's TOOL PALETTE until 2026-08-31** (by
   * instruction). The palette is retired, not hidden: its panel, its
   * `TOOLPALETTE` command, its named palettes and its settings are gone, and
   * §11.8 records why. A panel removed from this list has no door left — no
   * icon, no menu row, no command — so leaving the command behind would have
   * made it untypeable-in-practice while still counting as shipped.
   */
  {
    id: "libraries",
    icon: "block-library",
    stage: "shipped",
    minWidth: LIST_PANEL_FLOOR,
    workspaceModes: ["drafting", "modeling3d", "bim", "cam", "sheets"],
  },
  {
    id: "blocks",
    icon: "sets",
    stage: "shipped",
    minWidth: LIST_PANEL_FLOOR,
    workspaceModes: ["drafting", "modeling3d", "bim", "cam", "sheets"],
  },
  {
    id: "xrefs",
    icon: "links",
    stage: "shipped",
    minWidth: LIST_PANEL_FLOOR,
    workspaceModes: ["drafting", "modeling3d", "bim", "cam", "sheets"],
  },
  {
    id: "underlays",
    icon: "files",
    stage: "shipped",
    minWidth: LIST_PANEL_FLOOR,
    workspaceModes: ["drafting", "modeling3d", "bim", "cam", "sheets"],
  },
  {
    id: "views",
    icon: "pages",
    stage: "shipped",
    minWidth: LIST_PANEL_FLOOR,
    workspaceModes: ["drafting", "modeling3d", "bim", "sheets", "render"],
  },
  {
    id: "materials",
    icon: "materials",
    stage: "shipped",
    aliases: ["materials"],
    minWidth: 280,
    workspaceModes: ["modeling3d", "bim", "render"],
  },
  {
    id: "parameters",
    icon: "parameters",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["drafting", "modeling3d"],
  },
  {
    id: "nodegraph",
    icon: "nodegraph",
    stage: "shipped",
    minWidth: 700,
    workspaceModes: ["drafting", "modeling3d"],
  },
  {
    id: "filter",
    icon: "search",
    stage: "shipped",
    minWidth: LIST_PANEL_FLOOR,
    workspaceModes: ["drafting", "modeling3d", "bim", "cam", "sheets"],
  },
  {
    /**
     * §7.3's assistant.
     *
     * ⚠⚠ **`preview`, not `shipped`, and the distinction is the drafter's
     * rather than ours.** `stage.ts` defines `preview` as *"built enough to
     * try"* — which is exactly true here: the mechanism ships and works from
     * the command line, and the only provider that can be ASKED needs the
     * drafter to install a local model first. **A beta tester should meet it; a
     * release build should not offer a panel whose one working provider is
     * something they have never heard of.**
     *
     * ⚠ The SPARKLE, which `icons.tsx` has held unused for exactly this since
     * the node graph gave it up — *"a sparkle on a rail reads as an assistant"*,
     * and now there is one.
     */
    id: "assistant",
    icon: "ai",
    stage: "shipped",
    minWidth: LIST_PANEL_FLOOR,
  },
  {
    id: "collab",
    icon: "collaboration",
    stage: "shipped",
    minWidth: 260,
    aliases: ["collab"],
  },
  {
    id: "sheet",
    icon: "sheet",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["drafting", "sheets", "bim"],
    group: "workspace",
  },
  {
    id: "bim",
    icon: "bim",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["bim", "sheets"],
    group: "workspace",
  },
  {
    id: "cam",
    icon: "cam",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["cam"],
    group: "workspace",
  },
  {
    id: "render",
    icon: "render",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["render", "modeling3d"],
    group: "workspace",
  },
  {
    id: "coordination",
    icon: "coordination",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["coordination", "bim"],
    group: "workspace",
  },
  {
    id: "millwork",
    icon: "millwork",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["millwork", "cam"],
    group: "workspace",
  },
  {
    id: "site",
    icon: "site",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["site", "bim"],
    group: "workspace",
  },
  {
    id: "mep",
    icon: "mep",
    stage: "shipped",
    minWidth: 280,
    workspaceModes: ["mep", "bim"],
    group: "workspace",
  },
  {
    id: "specs",
    icon: "forms",
    stage: "shipped",
    minWidth: 300,
    workspaceModes: ["specs", "bim", "sheets"],
    group: "workspace",
  },
];


/** Is this panel shown at all in this build? Resolved against `VERSION.channel`. */
export function isPanelVisible(p: ActivityPanelDef): boolean {
  return stageVisible(p.stage, VERSION.channel);
}

/** Shown AND openable. A `planned` panel is listed in dev but never opens. */
export function isPanelEnabled(p: ActivityPanelDef): boolean {
  return stageEnabled(p.stage, VERSION.channel);
}

/**
 * MARKED as a preview wherever it is listed — `stage.ts`'s `badged()`.
 *
 * ⛔ **`badged()` had no caller until DRIVE ND1**, so Parameters and the Assistant —
 * both `preview`, and Parameters' own entry above says a beta tester should meet it
 * "marked as a preview" — read on the rail, the tab and the Window menu exactly as a
 * finished panel does. Every surface that LISTS a panel by name asks this, through
 * `panelShownLabel` (`ui/shellText.ts`).
 */
export function isPanelBadged(p: ActivityPanelDef): boolean {
  return stageBadged(p.stage, VERSION.channel);
}

/**
 * WHY a panel is unavailable, as a catalogue key — because `enabled()` is false
 * for three different reasons and only one of them is "not built".
 *
 * ⚠⚠ **Both refusals used to hardcode *"not built yet"*.** `enabled()` is
 * `visible && (shipped || preview)`, so it is false for `planned` (genuinely not
 * built), for `preview` — which `stage.ts` defines as **"Built enough to try"** —
 * and for `internal`, which is also built. Telling a drafter that something
 * built is *not built* is the failure that cost this project the most on
 * 2026-09-01, twice, in `UCS`'s own refusals.
 *
 * ⚠ **It could not lie yet, and that is why it was worth fixing now.** Today the
 * only non-`shipped` panel is the node graph at `planned`, and on the `beta`
 * channel `visible()` filters it out before a command is ever made — so the
 * sentence was unreachable in this build and TRUE in a dev one. The first panel
 * staged `preview` would have made it wrong in a release build, silently,
 * because nothing compares a refusal against the thing it describes.
 *
 * ⚠ The per-panel `reason` field would be the ideal source, and it is NOT used:
 * it is unkeyed English (`reason: "not built yet"`), and `Staged` lives in
 * `licensing/core/stage.ts`, which is VENDORED and must not be edited here.
 * Keying the reason properly is a change to `amalgative-support` and all three
 * apps. The stage is what this app can map, so the stage is what it maps.
 *
 * ⚠ **Returns whole keys, not a suffix to interpolate.** A template literal at
 * the call site would put these four keys behind `TEMPLATED` in
 * `i18n.test.ts`'s orphan sweep, and that file says in writing that **every
 * entry on that list is a hole in the guard**. Spelling them out here keeps all
 * four literally in source, so the sweep still sees them, and keeps the two
 * consumers reading ONE mapping rather than each deciding for itself.
 */
export function panelUnavailableKey(p: ActivityPanelDef): {
  readonly command: "panelCmd.refuse.notBuilt" | "panelCmd.refuse.notInThisBuild";
  readonly rail: "shell.panel.notBuilt" | "shell.panel.notInThisBuild";
} {
  return p.stage === "planned"
    ? { command: "panelCmd.refuse.notBuilt", rail: "shell.panel.notBuilt" }
    : { command: "panelCmd.refuse.notInThisBuild", rail: "shell.panel.notInThisBuild" };
}

/**
 * The panels this build shows.
 *
 * ⚠ Read by the rail, the Window menu AND `panelCommands`, so a panel hidden
 * here has no door left: no icon, no menu row, and no command to type.
 */
export const VISIBLE_PANELS: readonly ActivityPanelDef[] = ACTIVITY_PANELS.filter(isPanelVisible);

/**
 * Filter `VISIBLE_PANELS` to the active workspace mode unless `showAll` is enabled.
 * Note that `panelCommands` and the Window menu keep all `VISIBLE_PANELS` reachable.
 */
export function panelsForMode(
  modeId: WorkspaceModeId,
  showAll: boolean,
): readonly ActivityPanelDef[] {
  if (showAll) return VISIBLE_PANELS;
  return VISIBLE_PANELS.filter((p) => !p.workspaceModes || p.workspaceModes.includes(modeId));
}

/**
 * Panels whose door is a WINDOW command rather than a `panel.*` dock command.
 *
 * ⚠⚠ **EMPTY since 2026-09-10, and kept anyway.** The node graph was its only
 * member and the case that justified it: §17.7's editor was a floating window
 * with no dock, so the rail, the Window menu and the palette all had to ask
 * `NODEWINDOW`. **It docks now** — by ruling, beside the window rather than
 * instead of it — so nothing is an exception today.
 *
 * ⛔ **The distinction it encodes is still real: a rail entry and a `panel.*`
 * command are not the same thing.** What it cost to learn is worth keeping —
 * before this was shared, each surface held its own copy of the fact, and the
 * Window menu's copy was a generated `panel.nodegraph` row sitting directly
 * above the explicit `graph.nodeWindow` one, so the menu offered the same window
 * twice, once by a name no command answered to. Deleting the mechanism would
 * make the next window-shaped rail entry re-derive all of that.
 *
 * Anything added here needs a door in `menu.ts` and a case in `panelCommandId`,
 * or it becomes a rail icon that does nothing.
 */
export const WINDOW_NOT_PANEL: ReadonlySet<string> = new Set();

/**
 * The command a rail icon or menu row for `id` should run.
 *
 * ⚠ It had a case for `nodegraph` until 2026-09-10, when the graph gained a dock
 * of its own and stopped being the exception. **The indirection stays** — see
 * `WINDOW_NOT_PANEL` — because the distinction it encodes is real and the next
 * window-shaped rail entry will need it.
 */
export const panelCommandId = (id: string): string => `panel.${id}`;


/**
 * The minimum width a panel needs, or `undefined` if it has none.
 *
 * ⚠ A lookup rather than a literal at each call site, because the two places a
 * panel is created must agree and nothing would notice if they stopped.
 */
export const panelMinWidth = (id: string): number | undefined =>
  ACTIVITY_PANELS.find((p) => p.id === id)?.minWidth ??
  // §7.5a's per-library panels are not in the inventory (a library is the
  // drafter's, not a fixed row), and each is a Block libraries list.
  (id.startsWith("library:") ? LIST_PANEL_FLOOR : undefined);