import { MAX_SKETCH_VERTICES } from "../engine/geometry/sketchTrail";
import { setCustomPaperSizes, type CustomPaperSize } from "../engine/scene/layout";
import type { TitleblockPreset } from "../engine/scene/titleblockPreset";
import type { RenderPreset } from "../engine/render3d/renderPreset";
import { DEFAULT_DXF_VERSION, type DxfVersion } from "../engine/export/dxfVersion";
import type { BlockLibrary } from "../engine/scene/blockLibrary";
import { create } from "zustand";
import type { Isoplane } from "../engine/snap/isometric";
import { DEFAULT_PRECISION, DEFAULT_UNITS, type PrecisionDefaults, type UnitSettings } from "../engine/units/units";
import type { UnitSystemPref } from "../engine/units/unitSystem";
import type { GcodePostId } from "../engine/cam/postProcessors";
import { DEFAULT_CAM_TOOLS, type CamToolPreset } from "../engine/cam/toolLibrary";
import type { ThemeColors, ThemePreset } from "../theme/themes";
import { DEFAULT_SNAPS, type SnapSettings } from "../engine/snap/snap";
import { EMPTY_VISUAL_STYLE_BACKGROUNDS } from "../theme/viewportColors";
import type { ExternalEditorPreset } from "../engine/externalEditor";
import {
  DEFAULT_VISUAL_STYLE,
  type VisualStyle,
} from "../engine/render3d/visualStyle";
import {
  TRACKPAD_NAV_MODES,
  type TrackpadNavMode,
} from "../engine/render3d/trackpadNav";
export { TRACKPAD_NAV_MODES, type TrackpadNavMode };
import {
  DEFAULT_PERFORMANCE_MODE,
  type PerformanceMode,
} from "../engine/performanceMode";
import { applyLightingPreset, type LightingPresetId } from "../engine/render3d/lightingRig";
import { setAutoUpdateAssocViewsEnabled } from "../engine/render3d/assocViews";
import { DEFAULT_ARRANGEMENT, type VportArrangement } from "../engine/render3d/viewports";
import { DEFAULT_ZOOM_SPEED } from "../engine/viewport/zoomSpeed";
import type { Workspace } from "../engine/workspace";
import type { KeyBinding } from "../commands/keybindings";
import {
  DEFAULT_RIBBON_ORDER,
  NOTHING_COLLAPSED,
  NOTHING_HIDDEN,
  type CollapsedRibbon,
  type HiddenRibbon,
  type RibbonOrder,
} from "../ui/ribbonCustom";
import { CORNER3D_DEFAULT } from "../ui/corner3dSize";
import {
  DEFAULT_TOOLBAR_DOCK,
  DEFAULT_TOOLBAR_SHOWN,
  DEFAULT_TOOLBAR_FLOAT,
  DEFAULT_TOOLBAR_LINES,
  DEFAULT_TOOLBAR_ORDER,
  DEFAULT_TOOLBAR_ICON_SIZE,
  DEFAULT_TOOLBAR_EDGE_LINES,
  DEFAULT_TOOLBAR_PALETTE,
  type ToolbarId,
  type FloatAt,
  type ToolbarLines,
  type ToolbarSize,
  type ToolbarPlace,
} from "../ui/toolbarIds";
import {
  AUTO_RIBBON_LINES,
  type RibbonAlign,
  type RibbonDock,
  type RibbonIconSize,
  type RibbonLines,
} from "../ui/ribbonLayout";
import { DEFAULT_HOME } from "../engine/render3d/viewCube";
import type { PresetView } from "../engine/render3d/views";
import { systemLanguage, type LanguageTag } from "../i18n/localeMeta";
import {
  DEFAULT_POINT_SIZE,
  DEFAULT_POINT_STYLE,
  type PointSize,
  type PointStyle,
} from "../engine/render/entityRenderer";

/**
 * User settings. Deliberately small for now — this grows into the full
 * `settings.json` cascade (spec.md §11.1: shipped defaults, deep-merged with the
 * user's file, hot-reloaded). Everything here must stay plain serializable data.
 */
export interface ThemeSettings {
  /** Base palette. Customization is overrides on top, not a separate preset. */
  preset: ThemePreset;
  colors?: Partial<ThemeColors>;
  /** Interface size multiplier for chrome only — never the drawing area. */
  uiScale: number;
}

export interface DraftingSettings {
  /** Visual grid interval, world units. */
  gridSpacing: number;
  /** Every Nth grid line is a major line. */
  gridMajorEvery: number;
  /** Visual grid on/off in the 2D pane (F7). */
  gridVisible: boolean;
  /**
   * The 3D pane's grid, on its own switch (spec.md §2.3, §16.5).
   *
   * ⚠ **TWO SETTINGS, not one read by two panes**, and that was a request. The
   * panes are looked at for different reasons: the 2D one is a drawing surface
   * where the lattice measures, and the 3D one is a check on what the model is,
   * where a ground plane orients you and a lattice over a busy model is noise. A
   * drafter who turns the grid off to read a dense plan does not mean "and take
   * the ground away in 3D as well".
   *
   * ⚠ **It governs the 3D LATTICE and the ground; the AXES stay on `axesVisible`
   * for both.** The axes answer "where is the origin and which way is Z", which
   * is the one thing the 3D pane can say that the 2D one cannot — so it is worth
   * keeping when both lattices are off, which is exactly the argument
   * `axesVisible` already makes for itself.
   */
  grid3dVisible: boolean;
  /**
   * The frame's axis lines, independent of the lattice (spec.md §2.3).
   *
   * A separate toggle because the two answer different questions: the lattice
   * measures, the axes say where the current frame's origin is and which way it
   * faces — which is worth keeping on a dense drawing exactly when the lattice
   * is not.
   */
  axesVisible: boolean;
  /** Grid snap on/off (F9) — independent of grid visibility, per spec.md §2.3. */
  gridSnap: boolean;
  /** Grid snap interval, world units. Separate from the visual interval. */
  snapSpacing: number;
  /**
   * §2.3's ISOMETRIC drafting style: the lattice and the snap go onto three axes
   * at 30° rather than a square grid.
   *
   * ⚠ **Not a rotation and not a UCS.** A rotated grid is §16.3's frame, which
   * needs no setting at all; this is a different LATTICE, which is why §2.3 kept
   * it open after the rotated half was already built. And it is not §16.4's
   * "isometric view" either — the drawing stays flat and two-dimensional.
   */
  isometric: boolean;
  /** Which face of the cube is being drawn on (spec.md §2.3). F5 cycles it. */
  isoplane: Isoplane;
  /** Ortho constraint on/off (F8). */
  ortho: boolean;
  /** Polar tracking on/off (F10). Mutually exclusive with ortho. */
  polar: boolean;
  /** Object snap master toggle (F3). */
  osnap: boolean;
  /** Object Snap Tracking on/off (F11). */
  otrack: boolean;
  /** Dynamic Input cursor HUD on/off (F12). */
  dynamicInput: boolean;
  /**
   * §16.3's Dynamic UCS, on F6 — the conventional `UCSDETECT`.
   *
   * ⚠ **ON by default**, which is the conventional default and the right one: the
   * feature does nothing at all until a draw command is asking for a point AND
   * the cursor is over a solid's face, so a 2D drafter never meets it. A drafter
   * who does not want the plane moving under them has F6.
   */
  dynamicUcs: boolean;
  /** Polar tracking increment, degrees. */
  polarIncrement: number;
  /** Angular window, degrees, within which polar tracking engages. */
  polarThreshold: number;
  /** Per-type object snap toggles (spec.md §2.5). */
  snaps: SnapSettings;
  /** Object snap aperture radius, screen px. */
  aperturePx: number;
  /** Snap marker glyph size, screen px (5..28). */
  snapMarkerSizePx: number;
  /**
   * The colour of the snap MARKER and its aperture (spec.md §2.5).
   *
   * ⚠ An empty string means "whatever the theme says" — it is the absence of an
   * override, not black. `DrawingView` falls back to the `--snap-marker` CSS
   * variable, so a drafter who never touches this follows the theme through a
   * light/dark switch instead of being pinned to whatever it was that day.
   */
  snapMarkerColor: string;
  /**
   * The GRIP colours (spec.md §6.11): at rest, hot, and the ring around a
   * hovered one. `GRIPCOLOR` sets all three (its `Hot` and `Hover` keywords).
   *
   * ⚠ Empty means "whatever the theme says" — `--grip`, `--grip-hot` and
   * `--grip-hover` — exactly as `snapMarkerColor` defers to `--snap-marker`, and
   * for its reason: seeding today's blue would pin grips to it through a later
   * light/dark switch. ⚠ The theme tokens default to the preset's accent and
   * danger, so an untouched install looks as it did before these existed.
   */
  gripColor: string;
  gripHotColor: string;
  gripHoverColor: string;
  /** Selected object grip handle size, screen px (4..24). */
  gripSizePx: number;
  /** Whether resting selected grips are outlined ("hollow") or solid ("filled"). */
  gripStyle: "hollow" | "filled";
  /** Outline stroke width for grips, screen px (1..4). */
  gripLineWidthPx: number;
  /**
   * The MCP bridge's endpoint (`plan.md` Phase 6), or EMPTY for off.
   *
   * ⚠⚠ **One field, and empty means off by construction.** A toggle beside a URL
   * would be two places holding one fact — and where the fact is "may something
   * outside drive this drawing", the two disagreeing is the worst version of
   * that shape. Nothing dials anywhere until a drafter types an endpoint.
   */
  mcpBridgeUrl: string;
  /**
   * The folder Draft loads plugins from, or EMPTY.
   *
   * ⚠ **A path and nothing else.** Nothing about the plugins themselves is
   * stored — `BlockLibrary`'s rule for its reason: what persists is only what
   * Draft cannot rediscover. Read at startup and on PLUGINS, never watched; a
   * watcher over executable files would re-run whatever an editor's autosave
   * wrote mid-keystroke.
   */
  pluginFolder: string;
  /**
   * The language the app SPEAKS (`LANGUAGE`).
   *
   * ⚠⚠ **Not what a drafter TYPES.** Command names and aliases stay English in
   * every language — they are the app's API, and localising them is what forces
   * other CAD programs to carry an `_` escape so scripts keep working.
   *
   * ⚠ Defaults to `en-US` because the canonical catalogue is US (ruled
   * 2026-08-20); British is an overlay on top rather than a separate copy.
   */
  language: LanguageTag;
  /**
   * Underline misspelled words while editing text in place.
   *
   * ⚠⚠ **The checker is the SYSTEM's, not Draft's** — WebKitGTK draws the
   * squiggle and its own right-click menu carries the suggestions, so Draft
   * ships no dictionary and this switch only decides whether to ask for it.
   *
   * ⚠ **The switch is an ordinary preference and is NOT load-bearing.** Its
   * first justification was that a bundled English-only list would underline
   * every word of correct French — that list is not being shipped, and the
   * system dictionary follows the drafter's own language. **It survives because
   * some drafters do not want squiggles**, which is reason enough and is a
   * different reason; the old one would read as a constraint that no longer
   * exists.
   *
   * ⚠ It applies to the in-place text editor alone. Layer names, file names and
   * the command line are not prose and are never checked.
   */
  spellCheck: boolean;
  /** LWT — show true lineweights (spec.md §7.3). */
  showLineweights: boolean;
  /** PLINEGEN — run the dash pattern continuously across polyline vertices. */
  continuousPolylinePattern: boolean;
  /**
   * UCSICON — show the coordinate-system icon (spec.md §16.3).
   *
   * On by default and worth being on: §16.3's rule is that "a drafter must never
   * have to TEST which frame they are typing into", which only holds while
   * something on screen says.
   */
  ucsIcon: boolean;
  /**
   * Last text height used, the default at the TEXT height prompt — the
   * conventional TEXTSIZE. A text style with a fixed height wins over it.
   */
  textHeight: number;
  /** Active text style id for new text. */
  textStyle: string;
  /**
   * TEXT places SINGLE-LINE text by a point, rather than a wrapped box dragged
   * as a rectangle (spec.md §8.2, ruling of 2026-09-29).
   *
   * ⚠⚠ **A way of DRAWING, not a property of text — which is why it is the
   * machine's and not the drawing's.** §8.2's entity has no "single-line" flag:
   * single-line text is simply text with no wrap width, and a boxed text is the
   * same entity with one. So this decides which GESTURE the next TEXT asks for,
   * exactly as Ortho decides how the next point is constrained, and nothing
   * about a drawing sent to someone else depends on it.
   *
   * ⚠ Off by default: requested 2026-09-29 — the standard text tool should let
   * you draw a rectangle to create text in, with the option of single-line
   * text. The command line's `Single` / `Box` keywords and the properties
   * bar's toggle both write THIS, so the two surfaces cannot disagree.
   */
  textSingleLine: boolean;
  /** Active dimension style id for new dimensions (spec.md §8.3). */
  dimStyle: string;
  /**
   * Which DXF release EXPORT writes (spec.md §13.2).
   *
   * ⚠ A setting rather than a prompt on every save, because it is a property of
   * who a drafter exchanges files WITH — one office's plotter, one client's
   * ancient viewer — and not of the drawing. Asking each time would ask a
   * question whose answer never changes.
   */
  dxfVersion: DxfVersion;
  /**
   * The laser's KERF — the beam's width, in drawing units — that PROFILEOUT and
   * EXPORT's "Laser profiles" row offset cut outlines by (`docs/internal/CAM_SCOPE.md` S6).
   *
   * ⚠ Written by PROFILEOUT's `Kerf` prompt, whose default it is: the kerf is a
   * property of the MACHINE a drafter sends files to, so the last one given is
   * the right guess for the next. EXPORT's row has no prompt and uses it as it
   * stands, and every export SAYS the kerf it used — so a remembered number is
   * never applied silently.
   *
   * ⚠ **0 by default: no offset**, which is what the export did before S6. A
   * nonzero default would resize every part of a drafter who never asked.
   */
  camKerf: number;
  /**
   * What the right mouse button does on the canvas (spec.md §4.6). Defaults to
   * Enter, matching other CAD programs — a drafter ends a LINE without leaving
   * the mouse.
   */
  /**
   * How far one wheel notch zooms, as a 1–10 dial (`ZOOMSPEED`, spec.md §2.2).
   *
   * A SETTING because the right answer depends on the hardware in the drafter's
   * hand: a detented mouse and a free-spinning wheel deliver very different
   * numbers of events for the same movement, and the shipped constant suited one
   * of them. `zoomSpeed.ts` holds the dial and the arithmetic, and BOTH panes
   * read it — the 2D and 3D panes each used to carry their own copy.
   */
  zoomSpeed: number;
  /**
   * ⛔ **The precision a NEW drawing starts with**, per kind of drawing
   * (fix/106) — `PrecisionDefaults` in `units.ts`, which says why these decide
   * a drawing's precision when NEW makes it and nothing else. Decimal places for
   * a millimetre, centimetre or metre drawing; the smallest fraction (2 … 128)
   * for an architectural or fractional one; decimal places for an engineering
   * or decimal-inch one. UNITS NewDefaults and Settings › New drawings write
   * them.
   */
  precisionMillimeters: number;
  precisionCentimeters: number;
  precisionMeters: number;
  precisionInchFraction: number;
  precisionInchDecimals: number;
  /**
   * Where file dialogs start when nothing better is known (`spec.md` §13).
   *
   * ⚠ **A PROJECT folder, which is what a drafter actually has.** Work lives in
   * one place for weeks at a time, and a chooser that opens at `$HOME` every
   * session makes them walk the same tree every morning. Empty means "no opinion"
   * and the chooser falls back to home, which is what it did before this existed.
   */
  workingFolder: string;
  /**
   * Where templates live (`spec.md` §13).
   *
   * ⚠ **A SEPARATE folder from the working one, because a template outlives the
   * project.** An office's title block is used on every job; keeping it in
   * whichever project folder happens to be current would lose it the day that
   * job is archived.
   *
   * ⚠ **Empty means "the one beside `settings.json`"**, which is where the
   * shipped set is written — the same "empty is no opinion" that
   * `workingFolder` uses, and the reason the default is not written out here:
   * the config directory differs per platform and only the host knows it.
   * `resolveTemplatesFolder()` is the one place that answers.
   */
  templatesFolder: string;
  /** Folder of saved preset material files (.ammat.json / .json). MATERIALSFOLDER sets it. */
  materialsFolder: string;
  /**
   * Folders pinned to the chooser's sidebar.
   *
   * ⚠ **Paths, not names**, and stored with the settings so they survive a
   * restart — the whole value of a favourite is that it is still there tomorrow.
   * A path that has since been deleted is dropped when the chooser cannot list
   * it rather than removed from the file, because an external drive being
   * unplugged is not a reason to forget it.
   */
  favouriteFolders: string[];
  /**
   * The 3D pane's visual style (spec.md §16.7).
   *
   * §16.7 makes it current per pane AND per viewport, stored on named views and
   * layout viewports. Neither of those exists yet, so today there is one pane
   * and this is its style — kept here rather than inside `View3D` so `VS` can
   * report what is current and the status bar can show it.
   */
  visualStyle: VisualStyle;
  /**
   * How §16.18's four-up arranges its quadrants. A SETTING because projection
   * convention is regional — third angle is the US and conventional CAD default, first
   * angle is what a European drawing office reads without thinking — and a tool
   * that hardcoded one would be wrong for half its users about something they
   * look at all day.
   */
  vportArrangement: VportArrangement;
  /**
   * §11.5's menu bar. **SHOWN by default**, with `MENUBAR` to hide it.
   *
   * ⚠ It was hidden, on the argument that §10 makes the command line the primary
   * interface — and the argument is sound about *precedence* and was applied to
   * the wrong thing. A menu bar does not compete with the command line; it is
   * where you look when you do not yet know what to type, which is the state
   * every drafter is in on their first day and any day they reach for something
   * they use twice a year. **The default that suits someone who has read §11 is
   * not the default that suits someone opening Draft**, and shipping the second
   * costs a reader 24px of a surface they can turn off in one word.
   */
  showMenuBar: boolean;
  /**
   * §11.1's alias overrides — the conventional `.pgp`, as `alias` → command id.
   *
   * DATA, per `plan.md` §3.12, because a drafter who has typed `C` for COPY for
   * twenty years must be able to have it whatever Draft ships as a default.
   */
  aliasOverrides: Record<string, string>;
  /**
   * §11.1's OTHER half — `keybindings.json`, as the drafter's own entries only.
   *
   * The shipped defaults are NOT stored here: they live in `keybindings.ts` and
   * are merged under this at read time. Storing the merged result would freeze
   * a build's defaults into a drafter's settings file, so a shortcut added later
   * would never reach anyone who had ever opened the app.
   */
  keyOverrides: KeyBinding[];
  /**
   * §11.6's properties bar. Shown by default, unlike the menu bar — it is STATE
   * rather than a command surface, and a drafter who cannot see which layer they
   * are drawing on finds out by drawing on the wrong one.
   */
  showPropertiesBar: boolean;
  /**
   * §11.3's ribbon, §11.6's toolbars and §11.4's activity-bar rail.
   *
   * ⚠⚠ **The ribbon is ON by default now, and §11.3's own first line had said so
   * all along: "the ribbon is the DEFAULT command surface, and the menu bar
   * (§11.5) is the complete one."** The store shipped it off. Nothing was broken
   * and nothing failed — the spec sentence and the boolean were written months
   * apart and no test compared them, which is how a stated default ends up being
   * a stated default and nothing else.
   *
   * TOOLBARS stay off, and that is not the same call: §11.6 does not claim them
   * as a default surface, and they duplicate what the ribbon already shows in a
   * strip with no tabs to organise it. The RAIL stays on — 34px of width, and the
   * only thing making a closed panel reachable.
   */
  showRibbon: boolean;
  showToolbars: boolean;
  /**
   * fix/112's five toolbars, one per ribbon tab (`ui/toolbarIds.ts`): whether
   * each is on, which edge it docks to, and its Small / Medium / Large.
   * `showToolbars` above is the MASTER switch (`TOOLBAR 1/0`) — a toolbar shows
   * when both are on. ⚠ Three flat records rather than one record of objects:
   * Settings rows address a setting by a two-part path (`toolbarShown.draw`).
   */
  toolbarShown: Record<ToolbarId, boolean>;
  /** An edge, or `"float"` (fix/114) — over the drawing area, at `toolbarFloat`. */
  toolbarDock: Record<ToolbarId, ToolbarPlace>;
  /** fix/114: a floating toolbar's top-left, as fractions of the drawing area. */
  toolbarFloat: Record<ToolbarId, FloatAt>;
  /**
   * ⛔ fix/123: ONE icon size for all five toolbars — docked at any edge or
   * floating — Small … XX-Large (fix/121's five). It replaced fix/112's one per
   * toolbar, `toolbarSize`, migrated when settings are read.
   */
  toolbarIconSize: ToolbarSize;
  /**
   * ⛔ fix/123: each docked toolbar's NAME beside its grip (under it, docked to a
   * side) — one setting for all of them, off by default. The owner: *"on the
   * toolbar there should be a toggle to show the name of each toolbar next to
   * the grab bar"*.
   */
  toolbarShowNames: boolean;
  /**
   * ~~fix/113: each toolbar's buttons in 1–4 ROWS or COLUMNS, one per toolbar.~~
   * ⛔ fix/121: a floating PALETTE's rows (every member holds the palette's
   * count). Docked rows belong to the EDGE: `toolbarEdgeLines`.
   */
  toolbarLines: Record<ToolbarId, ToolbarLines>;
  /** ⛔ fix/121: ROWS docked top/bottom, COLUMNS left/right — one count per EDGE. */
  toolbarEdgeLines: Record<RibbonDock, ToolbarLines>;
  /** ⛔ fix/121: the floating palette each toolbar is in (`toolbarPalette`, toolbarIds.ts). */
  toolbarPalette: Record<ToolbarId, string>;
  /**
   * fix/113: the toolbars' order along their edges — one list, read per edge.
   * Toolbars on one edge share a BAND side by side and wrap to a new band only
   * when they do not fit (the stylesheet's `flex-wrap`), so the order is all
   * that is stored.
   */
  toolbarOrder: readonly ToolbarId[];
  showActivityBar: boolean;
  /**
   * ⛔ fix/124: WHERE the activity bar sits (spec.md §11.4). The owner: *"right or
   * left. for top or bottom it should be in the middle of the file menu bar or
   * status bar"* — Left / Right are the vertical strip on that side of the window,
   * Top / Bottom a row of buttons centred in the menu bar / status bar. Read
   * through `railPosition()` (ui/panels/railPlacement.ts), which turns a
   * hand-edited value it does not know back into Left.
   */
  activityBarPosition: "left" | "right" | "top" | "bottom";
  /**
   * ⛔ fix/125: the drafter's THEME — Dark, Light, OLED, or System (the desktop's
   * light / dark). Stored here, in the settings file, because the theme slice above
   * is the ENGINE's state and was never saved: App resolves this to a palette and
   * hands it to `setTheme`. Read through `themeChoice()` (theme/themeChoice.ts).
   */
  uiTheme: "dark" | "light" | "oled" | "system";
  /** Optional 2D model-space viewport background override (`""` = follow theme). */
  viewportBg2d: string;
  /** Optional 3D viewport background override (`""` = follow theme). */
  viewportBg3d: string;
  /** Optional Sheets (paper-space) surround backdrop override (`""` = follow theme). */
  sheetBackdropColor: string;
  /** Optional minor grid line color override (`""` = follow theme). */
  gridMinorColor: string;
  /** Optional major grid line color override (`""` = follow theme). */
  gridMajorColor: string;
  /** Optional X axis line color override (`""` = follow theme). */
  axisXColor: string;
  /** Optional Y axis line color override (`""` = follow theme). */
  axisYColor: string;
  /** Optional Z axis line color override (`""` = follow theme). */
  axisZColor: string;
  /** Optional X arrow / gizmo color override (`""` = follow theme). */
  triadXColor: string;
  /** Optional Y arrow / gizmo color override (`""` = follow theme). */
  triadYColor: string;
  /** Optional Z arrow / gizmo color override (`""` = follow theme). */
  triadZColor: string;
  /** Per-visual-style 3D background color overrides (`""` = follow 3D bg / theme). */
  visualStyleBackgrounds: Record<VisualStyle, string>;
  /** Preferred external code editor for `.graph.txt` live editing. */
  externalCodeEditor: ExternalEditorPreset;
  /** Custom executable/args template when `externalCodeEditor` is `"custom"`. */
  externalCodeEditorCustom: string;
  /**
   * How many lines of the command-line LOG are visible (spec.md §10.5).
   *
   * §10.5 asks for the docked command line to be "resizable, pushing the canvas
   * bounds", and this is what a resize writes: the height is stored in LINES
   * rather than pixels because that is the unit the thing is made of — a
   * drafter wants "show me six lines of history", and a pixel height would
   * quietly show five and a half of them if the font ever changed (§10.5 makes
   * font size configurable too).
   *
   * FOUR by default (ruled 2026-09-29): it was four until 2026-08-11, five
   * until this ruling, and four again now. A DRAG on the command line's edge
   * writes this same field, so the Settings row and the drag cannot disagree —
   * the latest of the two is what a drafter gets, and it persists.
   */
  commandLines: number;
  /**
   * How many autocomplete rows are visible before the list scrolls (§10.3).
   *
   * Also in rows rather than pixels, and for the same reason. NINE is the count
   * the old fixed 220px `maxHeight` allowed, so nothing moves on the day this
   * appears.
   */
  suggestionRows: number;
  /**
   * §10.4's saved macros: a name, and the run of typed inputs it replays.
   *
   * DATA rather than a file format, and stored beside the palettes for the same
   * reason §11.8 gives: it is a drafter's own arrangement of things the
   * application already does, so it belongs in settings and rides the §11.1
   * cascade — which means it persists, is hand-editable, and a macro added by a
   * later build reaches someone who has already used Draft.
   */
  macros: Record<string, string[]>;
  /**
   * §10.4's INPUT BUFFER, across sessions: "history is saved to the workspace
   * session and restored on reopen".
   *
   * ⚠ **The workspace session, which the bullet names — so SETTINGS, not the
   * `.amdr`.** History belongs to the person rather than to the drawing: a
   * drafter who reopens a file expects their own recent commands under Up, not
   * whatever was typed the last time anyone touched that file. Reading the clause
   * as "in the drawing" would also put one person's typing into a shared file.
   *
   * ⚠ **The INPUTS, not the transcript.** §10.4 calls them "two distinct
   * streams", and only one of them survives a restart usefully: restoring the
   * prompts and answers of a previous session would put a conversation on screen
   * that nothing in this session said. This is what Up/Down cycles and what a
   * MACRO is cut from.
   */
  commandHistory: string[];
  /**
   * §11.3's per-tool and per-panel hiding — "persisted to the user's settings",
   * as that section requires.
   *
   * Stored as what is HIDDEN rather than what is shown, so a command added in a
   * later build appears for everyone. The inverse would freeze one build's
   * ribbon into a drafter's settings the first time they hid anything.
   */
  hiddenRibbon: HiddenRibbon;
  /**
   * User-promoted categories (`groups`) and individual tools (`tools`) brought
   * forward from the ribbon overflow (`>>`).
   */
  ribbonOrder: RibbonOrder;
  /**
   * §11.3a's per-panel collapse — a separate key from `hiddenRibbon` on purpose.
   *
   * ⛔ A collapsed panel is still shown and still reachable. Folding this into
   * `HiddenRibbon` would make `visibleGroups` drop it and the "Show everything
   * hidden (N)" count include it, which would tell a drafter they had hidden
   * something they can still see.
   */
  collapsedRibbon: CollapsedRibbon;
  /**
   * §11.6c's collapsed PROPERTIES-BAR groups — requested 2026-09-11: a label
   * beside current layer, current text and current hatch in the bar, so everyone
   * knows what they are looking at, and the groups made collapsible.
   *
   * ⛔⛔ **A SEPARATE LIST FROM `collapsedRibbon`, and the reason is concrete
   * rather than tidy.** Both are `readonly string[]` of group keys, and both
   * surfaces have a group called **Hatch**. One shared list makes *"which
   * surface is this key for"* unanswerable, and the two would collide on the
   * first key they share. The HELPERS are reused — `isGroupCollapsed`,
   * `collapseGroup` are generic over the string — because only the names are
   * ribbon-shaped.
   */
  collapsedPropBar: CollapsedRibbon;
  /**
   * fix/109's PINNED properties-bar groups (2026-10-31): the groups whose row-1
   * toggle the drafter turned ON while nothing raised them, so their controls
   * stay on row 2 with nothing running or selected. `collapsedPropBar` is the
   * other half — a group turned OFF while something raised it
   * (`ui/propBarContext.ts`, `toggleGroup`). A preference, like its sibling.
   */
  pinnedPropBar: CollapsedRibbon;
  /**
   * The Materials panel's collapsed EDITOR SECTIONS (`colors`, `surface`,
   * `pbr`, `textures`) — added 2026-10-19 (fix/069) when the editor was
   * redesigned for the small top dock group.
   *
   * ⚠ The drafter's own UI state, so it lives HERE and never in the drawing: a
   * collapsed section is how this person likes the panel, not a fact about the
   * file. A third list rather than a shared one, for `collapsedPropBar`'s
   * reason — the keys of different surfaces must not collide.
   */
  collapsedMaterialSections: CollapsedRibbon;
  /**
   * The Sheet panel's collapsed SECTIONS (`viewports`, `layers`, `print`) —
   * added 2026-10-19 (fix/070), for the same ~160 px top dock group and on the
   * same terms as `collapsedMaterialSections` (`ui/panels/foldSection.tsx`).
   */
  collapsedSheetSections: CollapsedRibbon;
  /**
   * §11.6c's quick bar PIN — added 2026-10-07. Off (the default) the bar is
   * COLLAPSED: row 1 carries layer, text style, plot style and hatch pattern,
   * and row 2 carries only what the running command and the selection ask for
   * (`ui/propBarContext.ts`). On, row 2 carries every control, whatever is
   * running — the door that keeps a control with no context for it reachable.
   *
   * ⚠ A preference, not drawing state: it is how this drafter likes the bar,
   * and it persists across drawings for that reason.
   */
  propBarShowAll: boolean;
  /**
   * fix/111's properties-bar SIZE (2026-10-31): Small, Medium (the bar as it was)
   * or Large, scaling its controls, text and group buttons together. Set by the
   * bar's right-click menu, a drag of its inner edge, Settings and `PROPBARSIZE`,
   * all through `ui/barDrag.ts`'s `sizeBar`. The ribbon's own is `ribbonIconSize`.
   */
  propBarSize: "small" | "medium" | "large";
  /**
   * Where the ribbon is docked (spec.md §11.3).
   *
   * TOP by default, which is where every ribbon a drafter has used sits. The
   * side docks are for a wide screen with a tall drawing — the case the setting
   * exists for, and the one where 90px of height is the scarce thing.
   */
  ribbonDock: RibbonDock;
  /**
   * §11.6's properties bar: which edge it docks to.
   *
   * ⚠⚠ **`RibbonDock` deliberately, rather than a second four-member union.** The
   * type is named for the ribbon and the CONCEPT is "an edge a bar docks to" — the
   * ribbon simply asked first. A parallel `PropBarDock` would be the two-copies
   * defect with a fresh chance to disagree the first time anyone adds an edge, and
   * `isVertical` would need a twin that means the same thing.
   *
   * ⚠ TOP by default, where the bar already sat, so no window rearranges itself on
   * upgrade. ⚠ §11.6 called docking "a dockview arrangement"; it is not one — the
   * bar renders in one of four SLOTS in the shell exactly as the ribbon does, and
   * no dockview is involved. The note predicted the wrong mechanism.
   */
  propertiesBarDock: RibbonDock;
  /**
   * §11.3's icon size and alignment.
   *
   * Both default to what the ribbon already looked like, which is the only
   * acceptable default for a preference added to a surface people are using: a
   * setting that changes something the day it appears is indistinguishable from
   * a regression.
   */
  ribbonIconSize: RibbonIconSize;
  ribbonAlign: RibbonAlign;
  /**
   * How many lines the ribbon's buttons stack in, PER DOCK — columns down a side,
   * rows across the top or bottom (requested 2026-10-07: drag right or left to stack
   * additional icons, as some 3D modellers do). Set by dragging the strip's
   * inner edge, or by double-clicking it to fit every panel.
   *
   * ⚠ `0` is "the shipped default for this dock and size" (`effectiveLines`),
   * which is what every dock holds until a drafter drags it — so a profile that
   * never touched the handle follows the default if it moves, and the cascade
   * writes nothing for it.
   *
   * ⚠ Per dock rather than one number: the request was for the width to be kept per
   * SIDE, and a column count means nothing to a top dock, which counts rows.
   */
  ribbonLines: RibbonLines;
  /**
   * §11.3's whole-ribbon collapse ("minimize to tabs only"), PERSISTED.
   *
   * ⚠ It was a `useState` in `Ribbon.tsx` until 2026-10-07, so a drafter who
   * minimised the ribbon to get the height back had it reopen on every launch —
   * while §11.3a's per-PANEL collapse, the smaller gesture, already persisted.
   * The bigger arrangement forgetting itself and the smaller one remembering was
   * the wrong way round.
   */
  ribbonMinimized: boolean;
  /** Whether ribbon buttons display their text label below the icon. */
  ribbonShowLabels: boolean;
  /** Whether the ribbon shows every category tab rather than filtering to the active workflow mode. */
  showAllRibbonTabs: boolean;
  /** Whether the Activity Bar shows every panel icon rather than filtering to the active workflow mode. */
  showAllActivityPanels: boolean;
  /** Automatically adapt 2D/3D viewports and paper space when switching workspaces. */
  workspaceAutoViewport: boolean;
  /**
   * §16.5's ViewCube. **OFF by default since 2026-08-31** — the preset widget in
   * the same corner already answers "which way am I looking", by name, for the
   * same ten views. The reason is on the DEFAULT rather than here, because that
   * is the value a reader is checking when they come looking.
   */
  showViewCube: boolean;
  /** Which navigation controls appear in 3D viewports: view list, ViewCube gizmo, or both. */
  view3dNavMode: View3dNavMode;
  /**
   * §16.5's Home view — "bound to a user-settable view, defaulting to SW
   * isometric". One of §16.4's ten presets, because Home has to be somewhere a
   * drafter can also GET to by name; a saved camera would make Home the one view
   * with no other way back to it.
   */
  viewCubeHome: PresetView;
  /**
   * §16.5's corner 3D panel, in CSS pixels — the size a drafter dragged it to.
   *
   * ⚠ Two flat numbers rather than a nested `{ w, h }`, matching `commandLines`
   * and `suggestionRows`: the cascade's `deepDiff` writes only the keys that
   * differ from the shipped default, so two scalars record a width-only resize
   * as one line in the settings file instead of an object naming both.
   *
   * ⚠⚠ Written by the panel's own drag handle, which is the whole of its
   * interface — there is no row in the settings schema and no command, because
   * a row REQUIRES a command (`SettingRow.command` is not optional) and a
   * command is nine doors for a number whose only sensible gesture is dragging
   * the corner. `settable.test.ts` is satisfied because the handle writes the
   * literal key, which is what that gate actually asks for.
   */
  corner3dWidth: number;
  corner3dHeight: number;
  /**
   * §17.7's node-graph window: where it sits and how big it is.
   *
   * ⚠ ABSENT until a drafter has opened and moved one, so a settings file that
   * has never seen the node editor says nothing about it — and the default is
   * `DEFAULT_BOX` rather than a value baked in here, so the two cannot disagree.
   */
  graphWindow?: { x: number; y: number; width: number; height: number };
  /**
   * PUBLISH's window (added 2026-10-06): where it sits, and the list files it
   * has opened or saved, most recent first — its dropdown.
   *
   * ⚠ ABSENT until used, as `graphWindow` is, and for its reason: no row and
   * no command, because the window's own gestures are the whole interface.
   */
  publishWindow?: { x: number; y: number; width: number; height: number };
  publishLists?: string[];
  /**
   * §16.5's free orbit as a MODE, not only as a modifier.
   *
   * OFF by default, which §16.5 requires in as many words: "constrained orbit is
   * the default", because a model that ends up subtly rolled is how a drafter
   * gets lost.
   */
  orbitFree: boolean;
  /**
   * 3D trackpad wheel navigation mode: `"auto"` detects pixel-mode two-finger
   * swipes for orbit/pan while keeping notched mouse wheels as zoom.
   */
  trackpadNav3d: TrackpadNavMode;
  /**
   * §11.7's workspaces. `lastLayout` is AUTOMATIC — rearrange anything and it
   * comes back next launch, which is what makes the panels stable. Named
   * workspaces are EXPLICIT saves, switched by command. Conflating them means a
   * drafter who drags one panel has silently redefined "Drafting".
   */
  lastLayout: unknown;
  /**
   * The width, in px, the drafter DRAGGED each docked side panel to (spec.md §11.4,
   * added 2026-09-29). Keyed by dockview panel id; a panel absent here has never been
   * resized and opens at its floor (`minWidth` in `commands/panels.ts`).
   *
   * ⚠⚠ **Separate from `lastLayout`, and it has to be.** `dockview` lays out
   * PROPORTIONALLY (`ui/shell/sideWidths.ts` says why and what was measured), so the
   * pixel width inside a saved layout is whatever the last window size stretched it
   * to — it cannot tell "the drafter chose 520" from "the window got wider". This
   * holds only what a DRAG wrote, which is the one thing that is a choice.
   *
   * ⚠ Per PANEL rather than per column, so a panel closed and reopened later comes
   * back at the width it was given, not at whatever column it lands in.
   *
   * ⚠ USER-KEYED in `settingsPersistence.ts`: it defaults to `{}`, and the cascade
   * drops every key the defaults lack, so without that it would not survive a
   * restart — `settingsUserKeyed.test.ts` fails if it is removed from the list.
   */
  panelWidths: Record<string, number>;
  /**
   * Does the Sheet panel open BY ITSELF when a sheet tab is chosen (added
   * 2026-10-06)? True until the drafter closes it on a sheet; opening it again
   * by hand turns it back on. `ui/panels/sheetPanelAuto.ts` holds the rules.
   *
   * ⚠ APP-WIDE rather than per drawing: closing it says how this drafter
   * works, not something about one file — per drawing, it would pop up again on
   * every drawing they opened.
   */
  sheetPanelAuto: boolean;
  workspaces: Record<string, Workspace>;
  /**
   * ⚠⚠ **§11.8's `palettes` and `activePalette` were HERE until 2026-08-31.**
   * The tool palette is retired (as instructed) and its settings went with
   * it — a stored field nothing reads is the mirror of the defect
   * `settable.test.ts` hunts, and it would have kept every drafter's old palette
   * alive in a file with nothing left to spend it on.
   */
  /**
   * §7.5a's BLOCK LIBRARIES — a folder of drawings, each file a symbol.
   *
   * ⚠⚠ **The FOLDER is the library, and nothing is cached here.** Storing the
   * symbols would mean deciding when the cache is stale, and the honest answer
   * to "a drafter dropped a new door in the folder" is to read the folder when
   * the panel opens. What persists is only what Draft cannot rediscover: where
   * to look, what to call it, and which glyph to put in the activity bar.
   *
   * ⚠ A LIST rather than a map keyed by name, unlike `palettes` — the ORDER is
   * the drafter's, because it is the order the buttons appear in down the strip.
   */
  libraries: BlockLibrary[];
  /**
   * How long the 3D pane takes to swing to a restored named view, in
   * milliseconds (spec.md §16.4).
   *
   * A SETTING because §16.4 says so, and **zero is a legal value**: an
   * instantaneous jump between two 3D orientations costs a drafter their
   * bearings, which is why the default is not zero — but a drafter who has
   * decided otherwise should not have to sit through it.
   */
  viewTransitionMs: number;
  /**
   * §16.9's one-time warning before a subobject edit severs a solid's history.
   *
   * ON by default, and a SETTING because §16.9 asks for exactly that — "the user
   * is told this before it happens, once, with the option to suppress the
   * warning". The `Always` answer at the prompt is what suppresses it, and
   * `SEVERWARN` is what brings it back: a warning that could be switched off and
   * never on again is the one kind nobody can recover from.
   */
  warnOnSever: boolean;
  /**
   * `updates.md` §5.1 — *"[x] Check for updates automatically"*.
   *
   * ON by default, because §5's whole design is that the check is SILENT: "app
   * start, then every 4 h … nothing on screen if there is nothing". A default of
   * OFF would make the first thing a drafter ever learns about the updater be
   * that it had not been running.
   *
   * ⚠ **It governs the SILENT check only.** Help ▸ Check for Updates… asks
   * whatever this says — `updaterStore.runCheck`'s `explicit` flag skips the
   * interval and this switch together, because answering "you have that turned
   * off" to somebody who has just asked the question answers a different one.
   */
  autoUpdateCheck: boolean;
  /**
   * The drawings to reopen after an update restart — `updates.md` §5.
   *
   * ⚠⚠ **DATA, not a preference**, and it lives here for the reason
   * `commandHistory` does: this file is the one thing that already survives the
   * process ending, and adding a second store for one array would be a second
   * thing to keep working. It is written immediately before the restart and
   * CLEARED as soon as it has been used, so it is empty in every settings file
   * that is not mid-update.
   *
   * ⚠ **Cleared on use rather than on launch-success.** A path that no longer
   * opens must not be retried on every subsequent start — one failed reopen is a
   * message, and a permanent one is a fault the drafter cannot clear without
   * finding this file.
   */
  reopenAfterUpdate: string[];
  /**
   * §13.3's crash recovery — keep a RECOVERY COPY of every drawing with unsaved
   * changes (ruled 2026-09-23). `AUTOSAVE` flips it.
   *
   * ON by default: the copy never touches the drafter's file, costs one write
   * every few minutes of unsaved work, and the one time it matters is the time
   * nobody remembered to turn it on.
   */
  autosave: boolean;
  /**
   * Minutes of unsaved work before a recovery copy is written — the
   * conventional `SAVETIME`, and the same name here. Default 10, the owner's figure.
   *
   * ⚠ A number from a file a drafter can edit by hand, so the scheduler clamps
   * it at use (`autosaveInterval`) rather than trusting it.
   */
  autosaveMinutes: number;
  /**
   * §6.8's apparent-intersection trimming, resolved in §16.6 — whether TRIM and
   * EXTEND may cut against entities that are NOT coplanar with the target.
   *
   * OFF by default, and that is §16.6's own wording rather than a caution of
   * mine: "silently trimming against something that isn't there is worse than a
   * trim that doesn't happen." With it on, a wall line trims against a roof line
   * seen in plan and stays on the wall's plane.
   */
  trimAcrossPlanes: boolean;
  /**
   * §5.7's PDMODE and PDSIZE — the shape and size every POINT renders as.
   *
   * DRAWING-WIDE rather than per-entity, which is that section's own decision:
   * "changing either updates every point in the drawing immediately" — two
   * points at different sizes would be two symbols meaning the same thing.
   *
   * ⚠ **A PREFERENCE, though, unlike `ltscale`, which moved onto the drawing.**
   * The distinction is whether the value is expressed in the DRAWING's units: a
   * dash pattern is, so its multiplier belongs to the file; a point symbol is
   * sized on screen and is a matter of what a drafter likes to look at.
   */
  pointStyle: PointStyle;
  pointSize: PointSize;
  /**
   * §7.5's VISRETAIN — do the host's overrides of a referenced layer survive a
   * reload?
   *
   * ON by default, which is what §7.5 describes as the behaviour rather than as
   * an option: "the host may override the appearance of referenced layers …
   * without modifying the source file. On reload, new geometry is merged in but
   * the host's overrides survive." Off is the conventional `VISRETAIN 0`, for the case
   * where the referenced drawing is the authority on how its own layers look.
   *
   * A SETTING rather than drawing state, and the line is the one `annoAutoScale`
   * draws: it changes nothing about what the drawing contains, only what the
   * NEXT reload will do.
   */
  visretain: boolean;
  /**
   * Where the command line sits (spec.md §10.5).
   *
   * That section offers "pinned to the bottom (or top)" and a FLOATING form that
   * "overlays the canvas". Three positions, one field: they are mutually
   * exclusive, and two booleans would let a drafter ask for a floating command
   * line docked at the top.
   *
   * BOTTOM by default, which is where it has always been and where every CAD
   * puts it — a preference added to a surface people are using must not move it
   * on the day it appears.
   */
  commandLineDock: CommandLineDock;
  /**
   * How faded the FLOATING command line is while the drafter is drawing
   * (spec.md §10.5's "state-driven opacity").
   *
   * Only the low value is stored: §10.5's high state is "focused", and the
   * honest value for that is fully opaque. One number rather than two.
   *
   * A SETTING rather than a constant, because the right amount of fade depends
   * on the drawing under it — a dense site plan needs more than a sketch — and a
   * command line that faded to something a drafter could not read, with no way
   * back, is the trap `SEVERWARN` records.
   */
  commandLineOpacity: number;
  /**
   * §10.5's font controls. "Font family (monospace enforced for coordinate
   * alignment), size and line height are user-configurable."
   *
   * The family is a CSS font stack rather than one name, and the ENFORCEMENT is
   * that `monospace` is appended to whatever is chosen: a stack that falls
   * through to a proportional face would break the alignment the rule exists to
   * protect, and refusing an unknown family outright is not possible in a
   * browser — `document.fonts.check` cannot see a family the page has not asked
   * for yet.
   */
  commandLineFont: string;
  commandLineFontSize: number;
  commandLineLineHeight: number;
  /**
   * §5.15's SKETCH vertex budget — the most vertices ONE freehand stroke keeps.
   *
   * ⚠ Reaching it does not stop the pen: the increment doubles and every second
   * vertex is dropped, which is the chain that increment would have recorded
   * anyway. So this is a trade between fidelity and how editable the result is,
   * not a limit anybody is refused at.
   */
  sketchMaxVertices: number;
  /** Default Amalgative Server URL (HTTP or WebSocket origin) for auth, live share, and Draft Spaces. */
  collabServerUrl: string;
  /** Default local author / display name when no vouched server session is active. */
  collabDisplayName: string;
  /** Whether to automatically push compaction checkpoints when sharing inside a Draft Space. */
  collabAutoCheckpoint: boolean;
  /** Show live collaborator cursors and presence indicators while sharing a drawing. */
  collabShowCursors: boolean;
  /** Default Redline Plan Room join code linked to this project workspace. */
  linkedPlanroomCode: string;
  /** Default folder inside the linked Redline Plan Room (e.g. "Issued"). */
  linkedPlanroomFolder: string;
  /** Default Sequence room ID linked to this project workspace. */
  linkedSequenceRoomId: string;
  /** Default Sequence sheet ID inside the linked room. */
  linkedSequenceSheetId: string;
  /** Display 2D geometric & dimensional constraint badges on the canvas. */
  showConstraintBadges: boolean;
  /** Default 3D PBR lighting & IBL environment preset. */
  lightingPreset: LightingPresetId;
  /** Default drawing unit system: auto (Metric outside en-US), imperial, or metric. */
  defaultUnitSystem: UnitSystemPref;
  /** Automatically refresh associative base/section/detail views when 3D solids change. */
  autoUpdateAssocViews: boolean;
  /** User-defined custom paper stocks offered alongside built-in PAPER_SIZES. */
  customPaperSizes: CustomPaperSize[];
  /** Active CNC/laser G-code post-processor preset (`grbl` default). */
  camPost: GcodePostId;
  /** Reusable CNC/laser cutter tool presets shared across CAM commands. */
  camTools: CamToolPreset[];
  /** Firm/app default cut pochè style seeded into newly created BIM projects. */
  bimDefaultPoche: "none" | "solid" | "hatch";
  /** Saved office/user `.amtb` JSON titleblock presets. */
  titleblockPresets?: TitleblockPreset[];
  /** Saved Render Studio `.amren` look presets. */
  renderPresets?: RenderPreset[];
  /** Adaptive graphics/viewport budget for low-power vs workstation hardware. */
  performanceMode: PerformanceMode;
}

/** §10.5's three positions. */
export const COMMAND_LINE_DOCKS = ["bottom", "top", "floating"] as const;
export type CommandLineDock = (typeof COMMAND_LINE_DOCKS)[number];

/** Right-click / Settings options for the 3D viewport corner navigation control. */
export const VIEW3D_NAV_MODES = ["list", "cube", "both"] as const;
export type View3dNavMode = (typeof VIEW3D_NAV_MODES)[number];

interface SettingsStore {
  theme: ThemeSettings;
  drafting: DraftingSettings;
  /** Display and input units (spec.md §8.1). Storage stays unit-agnostic. */
  units: UnitSettings;
  setTheme: (t: Partial<ThemeSettings>) => void;
  setDrafting: (d: Partial<DraftingSettings>) => void;
  setUnits: (u: Partial<UnitSettings>) => void;
  /** Ortho and polar are mutually exclusive (spec.md §2.4). */
  toggleOrtho: () => void;
  togglePolar: () => void;
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  theme: { preset: "dark", uiScale: 1 },
  drafting: {
    gridSpacing: 1,
    gridMajorEvery: 10,
    gridVisible: true,
    grid3dVisible: true,
    axesVisible: true,
    gridSnap: false,
    snapSpacing: 0.5,
    // OFF by default: §2.3's grid is square unless a drafter asks for a
    // pictorial, and a lattice nobody asked for is the most visible possible
    // change to open the app with.
    isometric: false,
    isoplane: "left",
    ortho: false,
    dynamicUcs: true,
    polar: false,
    osnap: true,
    otrack: true,
    dynamicInput: true,
    polarIncrement: 15,
    polarThreshold: 5,
    snaps: { ...DEFAULT_SNAPS },
    aperturePx: 12,
    snapMarkerSizePx: 9,
    // ⚠ Empty, not "#ffd24a": the default is DEFERRING to the theme, and
    // seeding the theme's current value here would freeze it at that.
    snapMarkerColor: "",
    // ⚠ Empty for the same reason — see the fields.
    gripColor: "",
    gripHotColor: "",
    gripHoverColor: "",
    gripSizePx: 8,
    gripStyle: "hollow",
    gripLineWidthPx: 1.5,
    // ⚠ OFF. Never a default endpoint — see the field.
    mcpBridgeUrl: "",
    // ⚠ EMPTY. Draft never guesses: a default path would be wrong, or would
    // start reading somewhere the drafter never chose.
    pluginFolder: "",
    /**
     * ⚠⚠ The machine's language when we offer it, not a constant. Until
     * 2026-08-28 this was `DEFAULT_LANGUAGE` and nothing read the OS — which
     * left a French drafter facing an English licence gate with the chooser
     * behind it. See `systemLanguage`.
     */
    language: systemLanguage(),
    // ⚠ On by default: a drafter who does not want it turns it off, and one
    // who would want it will not find a switch they never went looking for.
    spellCheck: true,
    showLineweights: true,
    continuousPolylinePattern: false,
    ucsIcon: true,
    textHeight: 2.5,
    textStyle: "Standard",
    textSingleLine: false,
    dimStyle: "Standard",
    // §13.2: the wider release, and R12 is one DXFVERSION away.
    dxfVersion: DEFAULT_DXF_VERSION,
    camKerf: 0,
    zoomSpeed: DEFAULT_ZOOM_SPEED,
    // fix/106: metric as the owner asked; imperial what every new drawing already got.
    precisionMillimeters: DEFAULT_PRECISION.millimeters,
    precisionCentimeters: DEFAULT_PRECISION.centimeters,
    precisionMeters: DEFAULT_PRECISION.meters,
    precisionInchFraction: DEFAULT_PRECISION.inchFraction,
    precisionInchDecimals: DEFAULT_PRECISION.inchDecimals,
    workingFolder: "",
    templatesFolder: "",
    materialsFolder: "",
    favouriteFolders: [],
    visualStyle: DEFAULT_VISUAL_STYLE,
    vportArrangement: DEFAULT_ARRANGEMENT,
    showMenuBar: true,
    aliasOverrides: {},
    keyOverrides: [],
    showPropertiesBar: true,
    showRibbon: true,
    showToolbars: false,
    toolbarShown: DEFAULT_TOOLBAR_SHOWN,
    toolbarDock: DEFAULT_TOOLBAR_DOCK,
    toolbarIconSize: DEFAULT_TOOLBAR_ICON_SIZE,
    toolbarShowNames: false,
    toolbarLines: DEFAULT_TOOLBAR_LINES,
    toolbarEdgeLines: DEFAULT_TOOLBAR_EDGE_LINES,
    toolbarPalette: DEFAULT_TOOLBAR_PALETTE,
    toolbarFloat: DEFAULT_TOOLBAR_FLOAT,
    toolbarOrder: DEFAULT_TOOLBAR_ORDER,
    showActivityBar: true,
    activityBarPosition: "left",
    uiTheme: "dark",
    viewportBg2d: "",
    viewportBg3d: "",
    sheetBackdropColor: "",
    gridMinorColor: "",
    gridMajorColor: "",
    axisXColor: "",
    axisYColor: "",
    axisZColor: "",
    triadXColor: "",
    triadYColor: "",
    triadZColor: "",
    visualStyleBackgrounds: { ...EMPTY_VISUAL_STYLE_BACKGROUNDS },
    externalCodeEditor: "system",
    externalCodeEditorCustom: "",
    // ⚠ FOUR, by the ruling of 2026-09-29 — the owner asked for four lines at
    // start-up. It was five from 2026-08-11 ("a command that answers on two lines
    // and then prompts pushed its own question off the top at four"); that trade
    // is knowingly reversed, and CMDLINES, the Settings row and the drag strip all
    // still move it. A drafter who set or dragged a height keeps theirs: only the
    // DIFF from defaults is stored, so this reaches exactly the profiles that never
    // chose.
    commandLines: 4,
    suggestionRows: 9,
    macros: {},
    commandHistory: [],
    hiddenRibbon: NOTHING_HIDDEN,
    ribbonOrder: DEFAULT_RIBBON_ORDER,
    collapsedRibbon: NOTHING_COLLAPSED,
    collapsedPropBar: NOTHING_COLLAPSED,
    pinnedPropBar: NOTHING_COLLAPSED,
    collapsedMaterialSections: NOTHING_COLLAPSED,
    collapsedSheetSections: NOTHING_COLLAPSED,
    propBarShowAll: false,
    propBarSize: "medium",
    ribbonDock: "top",
    propertiesBarDock: "top",
    ribbonIconSize: "medium",
    ribbonAlign: "left",
    // ⚠ A COPY: the store's defaults are compared against by `deepDiff`, and a
    // shared object would be mutated by nothing today and by something one day.
    ribbonLines: { ...AUTO_RIBBON_LINES },
    // Open, as the ribbon has always opened.
    ribbonMinimized: false,
    ribbonShowLabels: true,
    showAllRibbonTabs: false,
    showAllActivityPanels: false,
    workspaceAutoViewport: true,
    // ⚠ OFF by default, by a ruling on 2026-08-31. The cube is not wrong —
    // it is DUPLICATED: the preset grid in the same corner of the same pane
    // offers the identical ten views (the six faces and four upper corners that
    // `presetOf` names), one click each, and it is the one that also teaches the
    // typed name. Two controls for ten views is what made the pane feel busy.
    //
    // ⚠⚠ This is a DEFAULT, not a removal — §16.5's cube is built and VIEWCUBE
    // still turns it on. And a default only reaches a FRESH profile: anyone who
    // already has a persisted `drafting` keeps the cube until they toggle it,
    // which is the intended behaviour and the reason this is not a migration.
    showViewCube: false,
    view3dNavMode: "list",
    viewCubeHome: DEFAULT_HOME,
    // The size the panel shipped at before it could be dragged, kept as the
    // default so an existing profile opens exactly where it left off.
    corner3dWidth: CORNER3D_DEFAULT.width,
    corner3dHeight: CORNER3D_DEFAULT.height,
    orbitFree: false,
    trackpadNav3d: "auto",
    lastLayout: null,
    panelWidths: {},
    // The Sheet panel opens by itself on a sheet until a drafter closes it there.
    sheetPanelAuto: true,
    workspaces: {},
    // ⚠ EMPTY, not seeded. Draft has no symbols to ship and no idea where a
    // drafter keeps theirs; a default pointing at a folder that does not exist
    // would put a broken button in the strip on first run.
    libraries: [],
    viewTransitionMs: 300,
    warnOnSever: true,
    autoUpdateCheck: true,
    reopenAfterUpdate: [],
    autosave: true,
    autosaveMinutes: 10,
    trimAcrossPlanes: false,
    pointStyle: DEFAULT_POINT_STYLE,
    pointSize: { ...DEFAULT_POINT_SIZE },
    visretain: true,
    commandLineDock: "bottom",
    // Readable but plainly faded. Anything under about a third disappears on a
    // dark background, which is the state a drafter cannot recover from without
    // knowing the command.
    commandLineOpacity: 0.55,
    // Exactly what was hardcoded before these existed, so nothing moves on the
    // day they appear — the same rule `commandLines` and `suggestionRows` follow.
    commandLineFont: "ui-monospace, SFMono-Regular, Menlo",
    commandLineFontSize: 12,
    commandLineLineHeight: 1.5,
    // Exactly the constant SKETCH shipped with hours earlier, so nothing moves
    // on the day the setting appears — the rule `commandLineFont` follows.
    sketchMaxVertices: MAX_SKETCH_VERTICES,
    collabServerUrl: "",
    collabDisplayName: "",
    collabAutoCheckpoint: false,
    collabShowCursors: true,
    linkedPlanroomCode: "",
    linkedPlanroomFolder: "Issued",
    linkedSequenceRoomId: "",
    linkedSequenceSheetId: "",
    showConstraintBadges: true,
    lightingPreset: "draft",
    defaultUnitSystem: "auto",
    autoUpdateAssocViews: true,
    customPaperSizes: [],
    camPost: "grbl",
    camTools: DEFAULT_CAM_TOOLS.map((t) => ({ ...t })),
    bimDefaultPoche: "solid",
    titleblockPresets: [],
    renderPresets: [],
    performanceMode: DEFAULT_PERFORMANCE_MODE,
  },
  units: { ...DEFAULT_UNITS },
  setTheme: (t) => set((s) => ({ theme: { ...s.theme, ...t } })),
  setDrafting: (d) => set((s) => ({ drafting: withToolbarRules(s.drafting, { ...s.drafting, ...d }, d) })),
  setUnits: (u) => set((s) => ({ units: { ...s.units, ...u } })),
  toggleOrtho: () =>
    set((s) => ({
      drafting: { ...s.drafting, ortho: !s.drafting.ortho, polar: false },
    })),
  togglePolar: () =>
    set((s) => ({
      drafting: { ...s.drafting, polar: !s.drafting.polar, ortho: false },
    })),
}));

useSettingsStore.subscribe((state, prev) => {
  if (state.drafting.customPaperSizes !== prev.drafting.customPaperSizes) {
    setCustomPaperSizes(state.drafting.customPaperSizes);
  }
  if (state.drafting.lightingPreset !== prev.drafting.lightingPreset) {
    applyLightingPreset(state.drafting.lightingPreset);
  }
  if (state.drafting.autoUpdateAssocViews !== prev.drafting.autoUpdateAssocViews) {
    setAutoUpdateAssocViewsEnabled(state.drafting.autoUpdateAssocViews);
  }
});

/** fix/106: the drafter's precision defaults for a new drawing, as `withPrecisionDefaults` takes them. */
export function precisionDefaults(d: DraftingSettings = useSettingsStore.getState().drafting): PrecisionDefaults {
  return {
    millimeters: d.precisionMillimeters,
    centimeters: d.precisionCentimeters,
    meters: d.precisionMeters,
    inchFraction: d.precisionInchFraction,
    inchDecimals: d.precisionInchDecimals,
  };
}

/**
 * ⛔⛔ fix/112's toolbar rules, applied on EVERY write, whichever door made it
 * (a Settings row writes `toolbarShown` or `showToolbars` alone; so does the
 * loader). `showToolbars` is the MASTER switch (`TOOLBAR 1/0`) and a toolbar
 * shows when both it and its own switch are on, so:
 *
 *   · turning ONE toolbar on turns the master on — a toggle that lit with
 *     nothing appearing would read as broken;
 *   · turning the LAST one off turns the master off, so `TOOLBAR 1` means
 *     something again;
 *   · the master turned on with no toolbar chosen shows Draw and Modify — the
 *     two the old single switch showed. ⚠ That last rule IS the migration: a
 *     profile saved with `TOOLBAR 1` before fix/112 loads `showToolbars: true`
 *     and no `toolbarShown`, and opens with the same two strips in the same place.
 */
function withToolbarRules(
  prev: DraftingSettings,
  nextIn: DraftingSettings,
  patch: Partial<DraftingSettings>,
): DraftingSettings {
  let next = nextIn;
  // ⚠ fix/113: docked to another edge from a MENU or SETTINGS (no order given) —
  //   the toolbar goes to the END of that edge, as the docking door promises.
  if (patch.toolbarDock && !patch.toolbarOrder) {
    const moved = (Object.keys(patch.toolbarDock) as ToolbarId[]).filter(
      (k) => patch.toolbarDock![k] !== prev.toolbarDock?.[k],
    );
    if (moved.length) {
      const order = (next.toolbarOrder ?? DEFAULT_TOOLBAR_ORDER).filter((k) => !moved.includes(k));
      next = { ...next, toolbarOrder: [...order, ...moved] };
    }
  }
  if (patch.view3dNavMode !== undefined && patch.view3dNavMode !== prev.view3dNavMode && patch.showViewCube === undefined) {
    next = { ...next, showViewCube: patch.view3dNavMode !== "list" };
  } else if (patch.showViewCube !== undefined && patch.showViewCube !== prev.showViewCube && patch.view3dNavMode === undefined) {
    next = {
      ...next,
      view3dNavMode: patch.showViewCube ? (prev.view3dNavMode === "cube" ? "cube" : "both") : "list",
    };
  } else if (patch.showViewCube === true && next.view3dNavMode === "list" && prev.view3dNavMode === "list") {
    next = { ...next, view3dNavMode: "both" };
  }
  const shown = next.toolbarShown ?? DEFAULT_TOOLBAR_SHOWN;
  const any = Object.values(shown).some(Boolean);
  if (patch.toolbarShown) {
    const turnedOn = (Object.keys(shown) as ToolbarId[]).some((k) => shown[k] && !prev.toolbarShown?.[k]);
    if (turnedOn) return { ...next, showToolbars: true };
    if (!any && patch.showToolbars === undefined) return { ...next, showToolbars: false };
  }
  if (patch.showToolbars === true && !prev.showToolbars && !any) {
    return { ...next, toolbarShown: { ...shown, draw: true, modify: true } };
  }
  return next;
}
