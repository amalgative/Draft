import { POINT_STYLES } from "../../engine/render/entityRenderer";
import { TOOLBAR_SIZES } from "../toolbarIds";
import { VISUAL_STYLES } from "../../engine/render3d/visualStyle";
import { PERFORMANCE_MODES } from "../../engine/performanceMode";
import { LIGHTING_PRESET_IDS } from "../../engine/render3d/lightingRig";
import { VPORT_ARRANGEMENTS } from "../../engine/render3d/viewports";
import { RIBBON_ALIGNMENTS, RIBBON_DOCKS, RIBBON_ICON_SIZES } from "../ribbonLayout";
import { ACTIVITY_BAR_POSITIONS } from "../panels/railPlacement";
import { THEME_CHOICES } from "../../theme/themeChoice";
import { ZOOM_SPEED_MAX, ZOOM_SPEED_MIN } from "../../engine/viewport/zoomSpeed";
import { INCH_FRACTIONS } from "../../engine/units/units";
import { PRESET_VIEWS } from "../../engine/render3d/views";
import { MAX_COMMAND_LINES, MAX_SUGGESTION_ROWS } from "../CommandLine";
import { COMMAND_LINE_DOCKS, TRACKPAD_NAV_MODES, VIEW3D_NAV_MODES } from "../../state/settingsStore";
import {
  MAX_COMMAND_FONT_PX,
  MAX_COMMAND_LINE_HEIGHT,
  MIN_COMMAND_FONT_PX,
  MIN_COMMAND_LINE_HEIGHT,
  MIN_COMMAND_OPACITY,
} from "../../commands/settings/commandLineCommands";

/**
 * What the Settings surface shows, as a TABLE (spec.md §11.1).
 *
 * **Generated rather than hand-written, which is the one place this departs
 * from the editor's panel it is modelled on.** That file is 1,400 lines of JSX
 * with every control written out; Draft is table-driven everywhere else —
 * `DRAFTING_TOGGLES`, `CHROME_SURFACES`, `ACTIVITY_PANELS`, `COMMAND_GROUPS`,
 * `UNBUILT` — and the reason is the same each time: a table can be CHECKED. A
 * test asserts every row below names a command that exists, which is how §11.1's
 * first rule survives a settings panel at all.
 *
 * **Every row carries the COMMAND that does the same thing**, and that is not
 * decoration — it is the whole argument for this surface being allowed to exist.
 * §0.1 strikes "command-line-only settings dialogs … no dual command-line/dialog
 * forms", and what it strikes is the conventional `DDOSNAP`-versus-`-OSNAP` split: two
 * IMPLEMENTATIONS of one concern that can disagree. This panel is not that. It
 * reads and writes the same store the commands write, so it is a VIEW of one
 * surface rather than a second one — the arrangement §11.4 already settled for
 * the Layers, Views and Blocks panels ("it calls the same function VIEW Restore
 * calls"). Showing the command beside each control is what keeps that visible.
 *
 * ⚠ **This does NOT settle `DS`.** §15's row asks for a *drafting-settings*
 * command, and §0.1 strikes the bundled grid/snap/polar/osnap dialog it names in
 * other CAD programs. That decision is still open and still the owner's; what changed
 * is that one of its two answers — "a directory of the per-concern commands" —
 * now has somewhere obvious to point.
 */

import type { SnapKind } from "../../engine/snap/snap";
import { SNAP_CATALOG, SNAP_ENGINE_ORDER } from "../../engine/snap/snapCatalog";
import { OFFERED_LANGUAGES } from "../../i18n/localeMeta";
import { UNIT_SYSTEM_PREFS } from "../../engine/units/unitSystem";
import { languageLabel } from "../languageLabel";
import {
  MAX_SKETCH_VERTICES_SETTING,
  MIN_SKETCH_VERTICES_SETTING,
} from "../../engine/geometry/sketchTrail";
import type { StringKey } from "../../i18n/catalog";
import { AUTOSAVE_MAX_MINUTES, AUTOSAVE_MIN_MINUTES } from "../../recovery/autosave";
import { GCODE_POST_IDS, POST_PROCESSORS } from "../../engine/cam/postProcessors";
import { EXTERNAL_EDITOR_PRESETS } from "../../engine/externalEditor";

export type SettingControl =
  | { readonly kind: "toggle" }
  | { readonly kind: "number"; readonly min: number; readonly max: number; readonly step?: number }
  | {
      readonly kind: "choice";
      readonly options: readonly string[];
      /**
       * Display text per option, when `pretty()` cannot derive it.
       *
       * ⚠⚠ **Added because the language tags rendered as "En US" and "En Gb".**
       * `pretty()` title-cases the stored VALUE, which is right for
       * `left`/`top`/`right` and wrong for anything whose value is an
       * identifier. The value must stay the tag — it is what is persisted — so
       * the label has to be carried separately rather than by making the value
       * prettier.
       *
       * ⚠ Found by looking at the control, not by any test: the row rendered,
       * the value round-tripped, and the only thing wrong was the word.
       */
      readonly labels?: readonly string[];
      /**
       * ⚠⚠⚠ **THE SAME THING AS `labels`, KEYED — and this is the field almost
       * every choice should use.**
       *
       * `labels` holds finished text, which is only safe when the text is the
       * same in every language: the one caller is the language chooser, whose
       * ENDONYMS are *Français* wherever you read them. **Anything else frozen
       * into this module-level table would render in the language the app
       * BOOTED in**, which is the fault `useLanguage()` exists to prevent.
       *
       * ⚠ So a key, resolved at RENDER by `SettingsPanel`, exactly as
       * `labelKey` and `hintKey` are.
       *
       * ⚠⚠ **Without one of the two, a choice renders `pretty(value)` — the
       * STORED TOKEN, title-cased.** That gave `ShadedEdges` and `Xray` in the
       * visual-style list and `Sw`/`Se`/`Ne`/`Nw` in the ViewCube's, **which are
       * wrong in English too**: the label tables beside those unions say
       * *"Shaded with Edges"* and *"SW Isometric"*. Read off a French screen on
       * 2026-08-28; `noPrettyChoice.test.ts` now refuses a choice without either.
       *
       * ⛔ **The option VALUE stays the token.** It is persisted in
       * `settings.json` and it is what the matching command's `keywords` parse —
       * `RIBBONDOCK` really does take `Top`. Same split, and the same reason, as
       * `snap.center.label`: a prompt keyword is typed input and never
       * translates, while the panel shows this.
       */
      readonly optionKeys?: readonly StringKey[];
      /**
       * Show the options SIDE BY SIDE (`common/Segmented`) rather than in a
       * dropdown — for a short set whose point is to show the drafter what the
       * choices are. ⚠ Only for a handful of short words: the row has one line.
       *
       * ⚠ Added 2026-10-07 for the ribbon's dock, icon size and alignment,
       * which had shipped in 0.6.5 behind dropdowns and a typed command, and
       * which the drafter who asked for them did not know existed.
       */
      readonly segmented?: boolean;
      /**
       * The stored value is a NUMBER, its options its digits (fix/106's
       * smallest fraction, `16`). The control writes `Number(v)` — a string
       * written into a numeric field is a shape the store would then reject.
       */
      readonly numeric?: boolean;
    }
  /**
   * Free text, for the one field whose values cannot be listed: §10.5's font
   * FAMILY. A `choice` would have to ship a list of fonts the machine may not
   * have, and a machine-specific list is not something a settings schema can
   * know — `document.fonts.check` cannot see a family the page has not used yet.
   */
  | { readonly kind: "text" }
  /**
   * A colour, with an EMPTY value meaning "follow the theme".
   *
   * ⚠ Its own kind rather than `text`, because the control has to be a swatch —
   * a drafter picking a marker color is matching it against their drawing by
   * eye, and a hex field asks them to do that arithmetically. The empty case
   * needs a way back, so the control carries a Reset beside it.
   *
   * ⚠ `themeVar` is the token the swatch SHOWS while the value is empty. It was
   * `--snap-marker` hard-coded in the panel while that was the only colour row;
   * the grip rows would have shown amber for a blue grip.
   */
  | { readonly kind: "color"; readonly themeVar: string; readonly themeFallback: string };

export interface SettingRow {
  /**
   * The `DraftingSettings` key, dotted for the two nested ones (`snaps.endpoint`,
   * `pointSize.mode`). One path syntax rather than a special case per shape.
   */
  readonly key: string;
  readonly label: string;
  /** What it does and which section specifies it. Shown under the control. */
  readonly hint: string;
  /**
   * Catalogue keys, when this row's text is translated.
   *
   * ⚠⚠ **`label`/`hint` above are evaluated when this MODULE LOADS**, so a
   * translated string put there is frozen at import and the language toggle
   * appears to do nothing. Driven and seen: the language switched, the command
   * echoed British, and these rows kept saying "Center".
   *
   * ⚠ The plain `label`/`hint` stay as the fallback for the ~200 rows not yet
   * migrated, and as what `search` matches on. A row with keys resolves them at
   * RENDER time in `Row`.
   */
  readonly labelKey?: StringKey;
  readonly hintKey?: StringKey;
  /**
   * Which store slice this row reads and writes. Absent means `drafting`.
   *
   * ⚠⚠ **`drafting` is an application PREFERENCE and `units` is a property of
   * the DRAWING**, measured rather than assumed: `amdr.ts` serialises `units`
   * into every file and does not serialise `drafting` at all. **So a drafter who
   * sets precision here, opens a new drawing and finds it gone has not met a bug
   * — they have met a per-document setting in a panel where ~200 rows are not.**
   * That is why the units hints say so in the drafter's own words.
   *
   * ⚠ Optional, so every existing row is untouched by its arrival. *A new field
   * that changes nothing by omission* is the only kind that can be added to a
   * table this size without reading all of it.
   */
  readonly slice?: "drafting" | "units";
  /** The alias a drafter would type for the same change (§11.1). */
  readonly command: string;
  readonly control: SettingControl;
  /**
   * An object-snap kind to draw beside the hint (`SnapDiagram`).
   *
   * ⚠ Optional and used by one sub-section. It is a `SnapKind` rather than SVG
   * markup so the schema stays data — the picture belongs with the glyph
   * alphabet in `snapMarker.ts`, not in a settings table.
   */
  readonly diagram?: SnapKind;
  /**
   * **Why this row does nothing in the browser version**, when that is so.
   *
   * ⚠ Present on ONE row — the MCP bridge endpoint, off on the web by the
   * ruling of 2026-09-23 (`bridge/availability.ts`). The panel shows this
   * sentence in place of the hint and disables the control, because a field
   * that accepts an endpoint the build will never dial is a switch that reports
   * success. Optional, so the other ~200 rows are untouched by its arrival.
   */
  readonly webRefusalKey?: StringKey;
}

/**
 * A row that RUNS a command instead of editing a value.
 *
 * Some settings are not values: §11.1's alias map, its keybinding list, §11.3's
 * hidden-tool set, §11.7's saved workspaces and §11.8's palettes are TABLES, and
 * a table needs an editor rather than a control. `settable.test.ts` records
 * exactly these as data-not-a-setting.
 *
 * They belong here anyway — a drafter looking for "how do I change a keyboard
 * shortcut" opens Settings, and finding nothing there teaches them the surface
 * is incomplete. So the panel carries the DOOR to each: a button that closes the
 * modal and runs the command, which is where the editing has always happened.
 */
export interface SettingAction {
  readonly label: string;
  readonly hint: string;
  /**
   * Catalogue keys, same shape and same reason as `SettingRow`'s.
   *
   * ⚠⚠ **These exist BEFORE any group with actions is migrated, deliberately.**
   * The migration ratchet had already certified one group while its tabs and
   * note rendered English, because it only walked rows. Actions are the next
   * surface with the same shape — a `label` and a `hint` that render, on a
   * button — and the first group to have them (`Interface`) is not migrated
   * yet. Adding the keys and the check now is what stops that slice inheriting
   * the bug this one just paid for.
   */
  readonly labelKey?: StringKey;
  readonly hintKey?: StringKey;
  /** The command it runs. Checked by the schema test, like every other. */
  readonly command: string;
}

/** The three field widths a settings section may take — see `SettingSub.fieldWidth`. */
export type FieldWidth = "m" | "l" | "xl";

export interface SettingSub {
  /**
   * ⚠⚠ **IDENTITY, not a label — it must never be translated.**
   *
   * `SettingsPanel` holds the selected sub in state as this string and finds it
   * back with `subs.find(s => s.sub === sub)`. Translating it in place would
   * make the panel lose its own selection the moment the language changed, in
   * exactly the way `snap.*.label` made a British prompt refuse `Center`: one
   * string doing double duty as the thing matched on AND the thing shown.
   *
   * ⚠ The display name is `subKey`. Same split, same reason.
   */
  readonly sub: string;
  readonly rows: readonly SettingRow[];
  /** Buttons rather than controls — see `SettingAction`. */
  readonly actions?: readonly SettingAction[];
  /** Shown above the rows — for a concern whose real surface is elsewhere. */
  readonly note?: string;
  /** ⚠ The TRANSLATED sub-tab name. `sub` above stays canonical identity. */
  readonly subKey?: StringKey;
  /**
   * ⚠ The TRANSLATED note.
   *
   * A `note` renders as `<p class="hint">` above the rows — it is prose a
   * drafter reads, and it was invisible to the migration ratchet for a day
   * because that guard only ever looked at ROWS. See `i18n.test.ts`.
   */
  readonly noteKey?: StringKey;
  /**
   * Render a bespoke panel instead of rows.
   *
   * ⚠ **A NAME, never a component** — the same escape hatch Manage's
   * `settingsTree.ts` uses, and for the same reason: this file is data that a
   * test can read, and a React component in it would make the schema
   * unreadable to anything but React. `SettingsPanel` maps the name.
   *
   * ⚠ Added for the licence section, which is not a list of settings: it shows
   * what was accepted and when, and how long this build has left. Every row in
   * this file names a command that changes a value; none of that does.
   */
  readonly surface?: "license" | "updates" | "paperSizes" | "languagePacks" | "camTools" | "viewportColors" | "dimStyles";
  /**
   * ⛔ **The ONE width every field of this sub is drawn at** — number, text and
   * dropdown alike (`.settings-w-m`/`-l`/`-xl` on the section, 160, 220 and
   * 320px). The owner's requests of 2026-10-30: in a `.frow` a field SHRANK
   * against its hint, so one page drew five fields at five widths.
   *
   * ⚠ **Per section, not one for the window**: the longest option anywhere is
   * a language's own name (*Português (Brasil) — versão preliminar*), and the
   * width that holds it would make every one-digit number field in Settings
   * twice as wide as its neighbours need. Each sub takes the smallest width
   * that holds its longest option in EVERY language — `settingsFieldWidths.test.ts`
   * holds that, and requires the field on every sub that has a field.
   *
   * ⚠ Not fields, and out of scope: toggles (their own size), the ribbon's
   * segmented rows, the colour swatches, and the action buttons.
   */
  readonly fieldWidth?: FieldWidth;
}

export interface SettingGroup {
  /**
   * ⚠⚠ **IDENTITY, not a label — it must never be translated.**
   *
   * It travels over the bus: `DS` emits `settings:open { group: "Drafting" }`
   * (`settingsCommand.ts`) and the panel matches `g.group === openGroup.group`.
   * A translated group name would leave `DS` opening the first tab instead of
   * Drafting, in whatever language the drafter chose — silently, because the
   * panel falls back to `SETTINGS_TREE[0]` rather than failing.
   *
   * ⚠ The display name is `groupKey`. Same split as `sub`, same reason.
   */
  readonly group: string;
  readonly subs: readonly SettingSub[];
  /** ⚠ The TRANSLATED group-tab name. `group` above stays canonical identity. */
  readonly groupKey?: StringKey;
}

const toggle = { kind: "toggle" } as const;
const num = (min: number, max: number, step?: number): SettingControl => ({
  kind: "number",
  min,
  max,
  ...(step === undefined ? {} : { step }),
});


/**
 * A choice whose options are NAMED by the catalogue. ⚠ Prefer this: the bare
 * `choice` above falls back to title-casing the stored token. See `optionKeys`.
 */
const choiceKeyed = (
  options: readonly string[],
  optionKeys: readonly StringKey[],
): SettingControl => ({ kind: "choice", options, optionKeys });
/** `choiceKeyed`, laid out as a segmented row rather than a dropdown. */
const segmentedKeyed = (
  options: readonly string[],
  optionKeys: readonly StringKey[],
): SettingControl => ({ kind: "choice", options, optionKeys, segmented: true });
const text = { kind: "text" } as const;
/**
 * fix/114: where a TOOLBAR can be — the four edges, or FLOATING over the drawing.
 * A dropdown rather than a segmented row: five do not fit one (§11.6).
 */
const TOOLBAR_PLACES: readonly string[] = [...RIBBON_DOCKS, "float"];
const TOOLBAR_PLACE_KEYS: readonly StringKey[] = [
  "interface.dock.top",
  "interface.dock.bottom",
  "interface.dock.left",
  "interface.dock.right",
  "interface.dock.float",
];

/** §2.5's ten types, in the order `OSNAPS` lists them. */
/**
 * The per-type snap rows, in the engine's own tier order.
 *
 * ⚠⚠ **`apparent` and `extension` were MISSING here until 2026-08-20**, and the
 * panel had shipped calling itself *"the per-type toggles"* while showing ten of
 * twelve. They were never unreachable — `OSNAPS` toggles all twelve — so this
 * was two VIEWS of one store disagreeing, which is the precise failure §0.1
 * worries about, arriving in the architecture chosen to prevent it.
 *
 * ⚠ `OSNAPS` has carried a load-time completeness check since it was written;
 * this table had none, so only the guarded copy stayed honest.
 * `settingsSchema.test.ts` now asserts it, which beats a `console.warn` nobody
 * reads: a missing kind FAILS rather than logs.
 */
const SNAP_TYPES = SNAP_ENGINE_ORDER.map(
  (kind) => [kind, SNAP_CATALOG[kind].label, SNAP_CATALOG[kind].hint] as const,
);

export const SETTINGS_TREE: readonly SettingGroup[] = [
  {
    group: "Drafting",
    groupKey: "settings.group.drafting",
    subs: [
      {
        sub: "Grid & Snap",
        subKey: "settings.sub.gridAndSnap",
        fieldWidth: "m",
        rows: [
          { key: "gridVisible", label: "Show the grid", hint: "The visual grid lattice. F7.", labelKey: "drafting.gridVisible.label", hintKey: "drafting.gridVisible.hint", command: "GRID", control: toggle },
          { key: "grid3dVisible", label: "Show the 3D pane's grid", hint: "Its own switch: the 2D lattice measures a drawing, the 3D one is a ground plane.", labelKey: "drafting.grid3dVisible.label", hintKey: "drafting.grid3dVisible.hint", command: "GRID3D", control: toggle },
          { key: "axesVisible", label: "Show the axis lines", hint: "The current UCS's axes, independent of the lattice, and shared by both panes.", labelKey: "drafting.axesVisible.label", hintKey: "drafting.axesVisible.hint", command: "AXES", control: toggle },
          { key: "gridSpacing", label: "Grid interval", hint: "World units between grid lines.", labelKey: "drafting.gridSpacing.label", hintKey: "drafting.gridSpacing.hint", command: "GRIDUNIT", control: num(0.0001, 1e6) },
          { key: "gridMajorEvery", label: "Major line every", hint: "Every Nth grid line is drawn heavier.", labelKey: "drafting.gridMajorEvery.label", hintKey: "drafting.gridMajorEvery.hint", command: "GRIDUNIT", control: num(1, 1000, 1) },
          { key: "gridSnap", label: "Snap to the grid", hint: "Independent of whether the grid is visible. F9.", labelKey: "drafting.gridSnap.label", hintKey: "drafting.gridSnap.hint", command: "SNAP", control: toggle },
          { key: "snapSpacing", label: "Snap interval", hint: "Separate from the visual interval, deliberately.", labelKey: "drafting.snapSpacing.label", hintKey: "drafting.snapSpacing.hint", command: "SNAPUNIT", control: num(0.0001, 1e6) },
          /**
           * §2.3's ISOMETRIC mode and its plane. ⚠ Neither had a row, and the
           * mode had no status-bar button either — so the most visible drafting
           * setting in the application was the one with no surface but a
           * function key and a prompting command. It persists across restarts,
           * which is what turned a stray F5 into "the grid is unreadable again".
           */
          { key: "isometric", label: "Isometric drafting", hint: "A triangular lattice, its snap, and Ortho on the isoplane's axes. F5 cycles.", labelKey: "drafting.isometric.label", hintKey: "drafting.isometric.hint", command: "ISOMODE", control: toggle },
          { key: "isoplane", label: "Isoplane", hint: "Which face of the isometric cube you are drawing on. Only meaningful while isometric drafting is on.", labelKey: "drafting.isoplane.label", hintKey: "drafting.isoplane.hint", command: "ISOPLANE", /* ⚠ Three MORE keys that already existed, with `isoplaneName()` beside them —
             the FOURTH display helper found unused today. This row was written by
             hand rather than through `choice()`, which is why it was not in the
             first count of nine; the guard found it. */
          control: choiceKeyed(["left", "top", "right"], [
            "isoplane.name.left",
            "isoplane.name.top",
            "isoplane.name.right",
          ]) },
        ],
      },
      {
        sub: "Ortho & Polar",
        subKey: "settings.sub.orthoAndPolar",
        fieldWidth: "m",
        rows: [
          { key: "ortho", label: "Ortho", hint: "Constrain to the axes. F8. Mutually exclusive with polar.", labelKey: "drafting.ortho.label", hintKey: "drafting.ortho.hint", command: "ORTHO", control: toggle },
          { key: "polar", label: "Polar tracking", hint: "Constrain to increments of the angle below. F10.", labelKey: "drafting.polar.label", hintKey: "drafting.polar.hint", command: "POLAR", control: toggle },
          { key: "polarIncrement", label: "Polar increment", hint: "Degrees between tracking directions.", labelKey: "drafting.polarIncrement.label", hintKey: "drafting.polarIncrement.hint", command: "POLARANG", control: num(0.1, 180) },
          { key: "polarThreshold", label: "Tracking window", hint: "How near a direction the cursor must be, in degrees, before polar engages.", labelKey: "drafting.polarThreshold.label", hintKey: "drafting.polarThreshold.hint", command: "POLARANG", control: num(0.1, 45) },
        ],
      },
      {
        sub: "Object snap",
        subKey: "settings.sub.objectSnap",
        fieldWidth: "m",
        note:
          "The per-type toggles. The master switch is F3; a type turned off " +
          "here can still be forced for one pick by the Shift+right-click override.",
        noteKey: "settings.note.objectSnap",
        rows: [
          { key: "osnap", label: "Object snap", hint: "The master toggle. F3.", labelKey: "drafting.osnap.label", hintKey: "drafting.osnap.hint", command: "OSNAP", control: toggle },
          { key: "otrack", label: "Object snap tracking", hint: "Track alignment rays off acquired object snap points. F11.", labelKey: "drafting.otrack.label", hintKey: "drafting.otrack.hint", command: "OTRACK", control: toggle },
          { key: "dynamicUcs", label: "Dynamic UCS", hint: "Hovering a solid's face lends its plane while a command asks for a point. F6.", labelKey: "drafting.dynucs.label", hintKey: "drafting.dynucs.hint", command: "DYNUCS", control: toggle },
          { key: "dynamicInput", label: "Dynamic input", hint: "Show a live distance and angle readout beside the cursor while picking. F12.", labelKey: "drafting.dyninput.label", hintKey: "drafting.dyninput.hint", command: "DYNINPUT", control: toggle },
          ...SNAP_TYPES.map(([key, label, hint]) => ({
            key: `snaps.${key}`,
            label,
            // ⚠ The KEYS are what actually render; `label`/`hint` beside them
            // are the import-time fallback and what search matches.
            labelKey: `snap.${key}.label` as StringKey,
            hintKey: `snap.${key}.hint` as StringKey,
            /**
             * ⚠⚠ **Written, not GENERATED.** These read
             * `Snap to the ${label.toLowerCase()} of an object.` until
             * 2026-08-20 — twelve rows, twelve sentences that restated the
             * label and taught nothing. *"Snap to the node of an object"* is
             * the clearest case: it is the row a drafter reads precisely
             * BECAUSE they do not know what a node is.
             *
             * ⚠ The generated form also survived an earlier sweep for §
             * references, because there was no literal string in the file to
             * grep — the hazard of building prose out of data.
             */
            hint,
            /** The picture, keyed by the same snap kind. */
            diagram: key,
            command: "OSNAPS",
            control: toggle,
          })),
          { key: "aperturePx", label: "Aperture", hint: "Snap search radius in screen pixels.", labelKey: "drafting.aperturePx.label", hintKey: "drafting.aperturePx.hint", command: "APERTURE", control: num(1, 100, 1) },
          {
            key: "snapMarkerColor",
            label: "Marker color",
            hint: "The snap marker and its aperture. Left unset it follows the theme.",
            labelKey: "settings.markerColor.label",
            hintKey: "settings.markerColor.hint",
            command: "SNAPCOLOR",
            control: { kind: "color", themeVar: "--snap-marker", themeFallback: "#ffd24a" },
          },
          {
            key: "snapMarkerSizePx",
            label: "Snap marker size",
            hint: "Size of the object-snap glyph in screen pixels.",
            labelKey: "drafting.snapMarkerSizePx.label",
            hintKey: "drafting.snapMarkerSizePx.hint",
            command: "SNAPSIZE",
            control: num(5, 28, 1),
          },
        ],
      },
      {
        /**
         * §5.15's freehand. One row, and it is here rather than under Drawing
         * because it governs how a stroke is RECORDED, not how anything looks.
         */
        sub: "Freehand",
        subKey: "settings.sub.freehand",
        fieldWidth: "m",
        rows: [
          { key: "sketchMaxVertices", label: "Sketch vertex limit", hint: "The most vertices one SKETCH stroke keeps. Reaching it doubles the record increment rather than stopping the pen, so a higher number is a finer line that is harder to grip-edit.", labelKey: "drafting.sketchMaxVertices.label", hintKey: "drafting.sketchMaxVertices.hint", command: "SKETCHMAX", control: num(MIN_SKETCH_VERTICES_SETTING, MAX_SKETCH_VERTICES_SETTING, 50) },
        ],
      },
    ],
  },
  {
    group: "Drawing",
    groupKey: "settings.group.drawing",
    subs: [
      {
        sub: "Appearance",
        subKey: "settings.sub.appearance",
        fieldWidth: "m",
        rows: [
          { key: "showLineweights", label: "Show lineweights", hint: "Off draws everything hairline for crisp drafting.", labelKey: "drawing.showLineweights.label", hintKey: "drawing.showLineweights.hint", command: "LWDISPLAY", control: toggle },
          { key: "continuousPolylinePattern", label: "Continuous polyline pattern", hint: "PLINEGEN — run the dash pattern across vertices rather than restarting.", labelKey: "drawing.continuousPolylinePattern.label", hintKey: "drawing.continuousPolylinePattern.hint", command: "PLINEGEN", control: toggle },
          { key: "ucsIcon", label: "Show the UCS icon", hint: "A drafter must never have to TEST which frame they are typing into.", labelKey: "drawing.ucsIcon.label", hintKey: "drawing.ucsIcon.hint", command: "UCSICON", control: toggle },
          /**
           * ⚠ The three GRIP colours (§6.11). Their own settings since 2026-09-28 —
           * before that a grip was painted in the ACCENT and could not be moved
           * without moving every accent-coloured control. Empty follows the theme.
           */
          { key: "gripColor", label: "Grip color", hint: "The grab points on a selected object. Left unset it follows the theme.", labelKey: "settings.gripColor.label", hintKey: "settings.gripColor.hint", command: "GRIPCOLOR", control: { kind: "color", themeVar: "--grip", themeFallback: "#f59e0b" } },
          { key: "gripHotColor", label: "Hot grip color", hint: "The grip a click has made active. Left unset it follows the theme.", labelKey: "settings.gripHotColor.label", hintKey: "settings.gripHotColor.hint", command: "GRIPCOLOR", control: { kind: "color", themeVar: "--grip-hot", themeFallback: "#ff5c5c" } },
          { key: "gripHoverColor", label: "Grip hover outline", hint: "The ring around the grip under the cursor. Left unset it follows the theme.", labelKey: "settings.gripHoverColor.label", hintKey: "settings.gripHoverColor.hint", command: "GRIPCOLOR", control: { kind: "color", themeVar: "--grip-hover", themeFallback: "#ff5c5c" } },
          { key: "gripSizePx", label: "Grip size", hint: "Size of selected object grab points in screen pixels.", labelKey: "settings.gripSizePx.label", hintKey: "settings.gripSizePx.hint", command: "GRIPSIZE", control: num(4, 24, 1) },
          { key: "gripStyle", label: "Grip style", hint: "Draw selected object grab points as hollow outlines or filled shapes.", labelKey: "settings.gripStyle.label", hintKey: "settings.gripStyle.hint", command: "GRIPSTYLE", control: segmentedKeyed(["hollow", "filled"], ["settings.gripStyle.opt.hollow", "settings.gripStyle.opt.filled"]) },
          { key: "gripLineWidthPx", label: "Grip line width", hint: "Stroke thickness of grip outlines in screen pixels.", labelKey: "settings.gripLineWidthPx.label", hintKey: "settings.gripLineWidthPx.hint", command: "GRIPWIDTH", control: num(1, 4, 0.5) },
          { key: "showConstraintBadges", label: "Show 2D constraint badges", hint: "Display geometric and parametric dimensional constraint badges directly on 2D geometry.", labelKey: "settings.showConstraintBadges.label", hintKey: "settings.showConstraintBadges.hint", command: "CONSTRAINTBAR", control: toggle },
        ],
      },
      {
        /**
         * ⚠⚠ **TWO precision controls, and that is deliberate rather than
         * untidy.** Other CAD programs have ONE, which silently means decimal
         * PLACES in one format and a fraction DENOMINATOR in another — so
         * switching format reinterprets the stored number and *precision 4
         * becomes 1/4" instead of four places*. Draft carries two fields to
         * prevent exactly that (`units.ts`, and `unitsCommand` branches on the
         * format to pick one).
         *
         * ⚠⚠ **The argument lives HERE as well as in `units.ts`, because THIS
         * is where it would be undone.** A future tidy sees two spinners that
         * are never both relevant and merges them into one labelled
         * "Precision"; one control looks tidier than two and reads as an
         * improvement. **The code comment stops that developer; the hint on
         * `fractionDenominator` stops a drafter EXPECTING one control.**
         *
         * ⚠ Angle precision is here too. A panel offering length precision and
         * not angle precision reads as Draft being unable to set the second —
         * and `angleDecimalPlaces` has been a separate field all along.
         */
        sub: "Precision",
        subKey: "settings.sub.precision",
        fieldWidth: "m",
        rows: [
          { key: "baseUnit", slice: "units", label: "Insertion base unit", hint: "Unit assumed when inserting scaled blocks into this drawing. Stored with the drawing, not with your preferences.", labelKey: "drawing.baseUnit.label", hintKey: "drawing.baseUnit.hint", command: "UNITS", control: choiceKeyed(["unitless", "inches", "feet", "millimeters", "centimeters", "meters"], [
            "units.base.unitless",
            "units.base.inches",
            "units.base.feet",
            "units.base.millimeters",
            "units.base.centimeters",
            "units.base.meters",
          ]) },
          { key: "lengthType", slice: "units", label: "Length format", hint: "How lengths read and are entered in this drawing. Stored with the drawing, not with your preferences.", labelKey: "drawing.lengthType.label", hintKey: "drawing.lengthType.hint", command: "UNITS", control: choiceKeyed(["architectural", "decimal", "engineering", "fractional", "scientific"], [
            "units.format.architectural",
            "units.format.decimal",
            "units.format.engineering",
            "units.format.fractional",
            "units.format.scientific",
          ]) },
          { key: "decimalPlaces", slice: "units", label: "Decimal places", hint: "Digits after the point, for decimal, engineering and scientific formats. Stored with the drawing, not with your preferences.", labelKey: "drawing.decimalPlaces.label", hintKey: "drawing.decimalPlaces.hint", command: "UNITS", control: num(0, 8, 1) },
          { key: "fractionDenominator", slice: "units", label: "Smallest fraction", hint: "The finest fraction shown, for architectural and fractional formats. A separate setting from decimal places, so changing format never reinterprets your precision.", labelKey: "drawing.fractionDenominator.label", hintKey: "drawing.fractionDenominator.hint", command: "UNITS", control: num(1, 256, 1) },
          { key: "angleType", slice: "units", label: "Angle format", hint: "How angles read and are entered in this drawing. Stored with the drawing, not with your preferences.", labelKey: "drawing.angleType.label", hintKey: "drawing.angleType.hint", command: "UNITS", control: choiceKeyed(["degrees", "dms", "radians", "grads", "surveyor"], [
            "settings.angleType.degrees",
            "settings.angleType.dms",
            "settings.angleType.radians",
            "settings.angleType.grads",
            "settings.angleType.surveyor",
          ]) },
          { key: "angleDecimalPlaces", slice: "units", label: "Angle decimal places", hint: "Digits after the point on angles. Separate from length precision.", labelKey: "drawing.angleDecimalPlaces.label", hintKey: "drawing.angleDecimalPlaces.hint", command: "UNITS", control: num(0, 8, 1) },
        ],
      },
      {
        /**
         * ⛔ **THE PRECISION A NEW DRAWING STARTS WITH** (fix/106, the owner's
         * requests of 2026-10-30) — the drafter's PREFERENCES, unlike the
         * Precision rows above, which are the open drawing's. NEW applies the
         * one for the kind of drawing it makes (`withPrecisionDefaults`); no open
         * or saved drawing changes, which each hint says in the drafter's words.
         *
         * ⚠ Number fields and one dropdown, not toggles: a count of places and
         * a choice of fraction are neither of them on/off.
         */
        sub: "New drawings",
        subKey: "settings.sub.newDrawingPrecision",
        fieldWidth: "m",
        rows: [
          { key: "precisionMillimeters", label: "Millimeter decimal places", hint: "How many decimal places a new millimeter drawing and its dimensions start with. Drawings already open or saved keep theirs.", labelKey: "settings.precisionMillimeters.label", hintKey: "settings.precisionMillimeters.hint", command: "UNITS", control: num(0, 8, 1) },
          { key: "precisionCentimeters", label: "Centimeter decimal places", hint: "How many decimal places a new centimeter drawing and its dimensions start with. Drawings already open or saved keep theirs.", labelKey: "settings.precisionCentimeters.label", hintKey: "settings.precisionCentimeters.hint", command: "UNITS", control: num(0, 8, 1) },
          { key: "precisionMeters", label: "Meter decimal places", hint: "How many decimal places a new meter drawing and its dimensions start with. Drawings already open or saved keep theirs.", labelKey: "settings.precisionMeters.label", hintKey: "settings.precisionMeters.hint", command: "UNITS", control: num(0, 8, 1) },
          // ⚠ `labels`, not keys: a fraction reads the same in every language.
          { key: "precisionInchFraction", label: "Smallest inch fraction", hint: "The finest fraction a new architectural or fractional drawing and its dimensions start with. Drawings already open or saved keep theirs.", labelKey: "settings.precisionInchFraction.label", hintKey: "settings.precisionInchFraction.hint", command: "UNITS", control: { kind: "choice", options: INCH_FRACTIONS.map(String), labels: INCH_FRACTIONS.map((d) => `1/${d}`), numeric: true } },
          { key: "precisionInchDecimals", label: "Inch decimal places", hint: "How many decimal places a new engineering or decimal-inch drawing and its dimensions start with. Drawings already open or saved keep theirs.", labelKey: "settings.precisionInchDecimals.label", hintKey: "settings.precisionInchDecimals.hint", command: "UNITS", control: num(0, 8, 1) },
        ],
      },
      {
        sub: "Text & Dimensions",
        subKey: "settings.sub.textAndDimensions",
        fieldWidth: "m",
        // The CURRENT text and dimension style are deliberately not rows: the
        // list of styles to choose from lives on the DRAWING, not in settings,
        // so a control here would either be empty or need the drawing threaded
        // into a panel that is otherwise about the application. STYLE and
        // DIMSTYLE own that, and they say so.
        note: "Which text and dimension style is CURRENT is set by STYLE and DIMSTYLE — the styles themselves live in the drawing rather than in settings.",
        noteKey: "settings.note.textAndDimensions",
        rows: [
          { key: "textHeight", label: "Text height", hint: "The default at the TEXT prompt. A style with a fixed height wins over it.", labelKey: "drawing.textHeight.label", hintKey: "drawing.textHeight.hint", command: "TEXTSIZE", control: num(0.0001, 1e6) },
          { key: "textSingleLine", label: "Single-line text by default", hint: "Start TEXT in single-line mode rather than multiline paragraphs.", labelKey: "drawing.textSingleLine.label", hintKey: "drawing.textSingleLine.hint", command: "TEXT", control: toggle },
          /**
           * §358: the live spell checker, which is the SYSTEM's rather than Draft's.
           *
           * ⚠ It sits here rather than in its own section because it is a property of
           * editing text, and it is a PREFERENCE — which is why it can live in
           * settings at all where the current text style, a property of the drawing,
           * cannot. The note above says so for the styles.
           */
          { key: "spellCheck", label: "Check spelling while editing text", hint: "Underlines misspelled words in the text editor and offers corrections on right-click. Uses your system's dictionaries.", labelKey: "drafting.spellCheck.label", hintKey: "drafting.spellCheck.hint", command: "SPELLCHECK", control: toggle },
        ],
        actions: [
          { label: "Text styles…", hint: "Manage fonts, widths and fixed heights for text in this drawing.", command: "STYLE", labelKey: "settings.action.style.label", hintKey: "settings.action.style.hint" },
          { label: "Dimension styles…", hint: "Configure arrowheads, tolerances and text placement for dimensions.", command: "DIMSTYLE", labelKey: "settings.action.dimstyle.label", hintKey: "settings.action.dimstyle.hint" },
          { label: "Linetype scale…", hint: "Adjust the global dash scale factor stored with this drawing.", command: "LTSCALE", labelKey: "settings.action.ltscale.label", hintKey: "settings.action.ltscale.hint" },
        ],
      },
      {
        sub: "Dimension Styles",
        subKey: "settings.sub.dimStyles",
        rows: [],
        surface: "dimStyles",
      },
      {
        sub: "Points",
        subKey: "settings.sub.points",
        fieldWidth: "l",
        rows: [
          { key: "pointStyle", label: "Point style", hint: "The point symbol, by name rather than the numeric code the drawing format stores. Changes every point at once.", labelKey: "drawing.pointStyle.label", hintKey: "drawing.pointStyle.hint", command: "PDMODE", control: choiceKeyed(POINT_STYLES, [
            "point.style.dot",
            "point.style.cross",
            "point.style.x",
            "point.style.circleCross",
            "point.style.square",
          ]) },
          { key: "pointSize.mode", label: "Point size measured in", hint: "Relative is a percentage of the viewport and stays the same size at any zoom; absolute is drawing units.", labelKey: "drawing.pointSize.mode.label", hintKey: "drawing.pointSize.mode.hint", command: "PDSIZE", control: choiceKeyed(["relative", "absolute"], [
            "point.sizeMode.relative",
            "point.sizeMode.absolute",
          ]) },
          { key: "pointSize.value", label: "Point size", hint: "Per the mode above.", labelKey: "drawing.pointSize.value.label", hintKey: "drawing.pointSize.value.hint", command: "PDSIZE", control: num(0.0001, 1e6) },
        ],
      },
      {
        sub: "References",
        subKey: "settings.sub.references",
        // Under DRAWING rather than Interface: it changes what a reload does to
        // this drawing's layer table, which is content, not chrome.
        rows: [
          { key: "visretain", label: "Keep my overrides of referenced layers", hint: "VISRETAIN — on, a reload keeps how you set an xref's layers; off, the referenced file wins.", labelKey: "drawing.visretain.label", hintKey: "drawing.visretain.hint", command: "VISRETAIN", control: toggle },
        ],
      },
      {
        /**
         * §13.3's crash recovery. Under DRAWING because what it protects is the
         * drawing's unsaved work — though the switch itself is an application
         * preference, like every `drafting` row: it is not saved in the file.
         */
        sub: "Recovery",
        subKey: "settings.sub.recovery",
        fieldWidth: "m",
        rows: [
          { key: "autosave", label: "Keep recovery copies", hint: "A copy of each drawing with unsaved changes, kept apart from your file and offered back after a crash.", labelKey: "drawing.autosave.label", hintKey: "drawing.autosave.hint", command: "AUTOSAVE", control: toggle },
          { key: "autosaveMinutes", label: "Minutes between recovery copies", hint: "How long a drawing may hold unsaved changes before a copy is made.", labelKey: "drawing.autosaveMinutes.label", hintKey: "drawing.autosaveMinutes.hint", command: "SAVETIME", control: num(AUTOSAVE_MIN_MINUTES, AUTOSAVE_MAX_MINUTES, 1) },
        ],
      },
      {
        sub: "Files & Export",
        subKey: "settings.sub.filesAndExport",
        fieldWidth: "xl",
        rows: [
          { key: "workingFolder", label: "Working folder", hint: "Where file dialogs start when nothing better is known — a project folder outlasts a session. WORKFOLDER opens a picker.", labelKey: "interface.workingFolder.label", hintKey: "interface.workingFolder.hint", command: "WORKFOLDER", control: text },
          { key: "templatesFolder", label: "Templates folder", hint: "Folder where new-drawing templates live. Leave empty for the shipped templates folder.", labelKey: "drawing.templatesFolder.label", hintKey: "drawing.templatesFolder.hint", command: "TEMPLATEFOLDER", control: text },
          { key: "materialsFolder", label: "Materials folder", hint: "Folder of preset material files (.ammat.json / .json) shown in the Materials panel library.", labelKey: "drawing.materialsFolder.label", hintKey: "drawing.materialsFolder.hint", command: "MATERIALSFOLDER", control: text },
          { key: "dxfVersion", label: "DXF export version", hint: "Release written by EXPORT DXF. R2000 preserves true colors, lineweights and modern entities; R12 maximizes legacy compatibility.", labelKey: "drawing.dxfVersion.label", hintKey: "drawing.dxfVersion.hint", command: "DXFVERSION", control: choiceKeyed(["R2000", "R12"], [
            "settings.dxfVersion.r2000",
            "settings.dxfVersion.r12",
          ]) },
        ],
        actions: [
          { label: "Drawing elevation…", hint: "Set default Z elevation for new 2D objects in this drawing.", command: "ELEV", labelKey: "settings.action.elev.label", hintKey: "settings.action.elev.hint" },
          { label: "Grid limits…", hint: "Set lower-left and upper-right drawing boundary limits.", command: "LIMITS", labelKey: "settings.action.limits.label", hintKey: "settings.action.limits.hint" },
          { label: "Reload settings file…", hint: "Reload settings.json from disk and merge changes now.", command: "SETTINGSRELOAD", labelKey: "settings.action.settingsreload.label", hintKey: "settings.action.settingsreload.hint" },
        ],
      },
      {
        sub: "CAM",
        subKey: "settings.sub.cam",
        surface: "camTools",
        fieldWidth: "m",
        rows: [
          {
            key: "camPost",
            label: "G-code post-processor",
            hint: "Controller dialect (GRBL, LinuxCNC, Mach3, FANUC ISO, or Laser/Plasma) used by CAM G-code exports.",
            labelKey: "drawing.camPost.label",
            hintKey: "drawing.camPost.hint",
            command: "CAMPOST",
            control: {
              kind: "choice",
              options: GCODE_POST_IDS,
              labels: GCODE_POST_IDS.map((id) => POST_PROCESSORS[id].name),
            },
          },
          { key: "camKerf", label: "CAM kerf allowance", hint: "Default cutting kerf compensation width used when exporting profiles.", labelKey: "drawing.camKerf.label", hintKey: "drawing.camKerf.hint", command: "PROFILEOUT", control: num(0, 100, 0.01) },
        ],
        actions: [
          {
            label: "CAM tool library (command line)…",
            hint: "List, add, remove, or reset reusable cutter presets via CAMTOOL.",
            command: "CAMTOOL",
            labelKey: "settings.action.camtool.label",
            hintKey: "settings.action.camtool.hint",
          },
        ],
      },
      {
        sub: "Paper sizes",
        subKey: "settings.sub.paperSizes",
        surface: "paperSizes",
        rows: [],
        actions: [
          { label: "Custom paper sizes (command line)…", hint: "Add, list, or remove custom paper stocks via PAPERSIZE.", command: "PAPERSIZE", labelKey: "settings.action.papersize.label", hintKey: "settings.action.papersize.hint" },
        ],
      },
    ],
  },
  {
    group: "Interface",
    groupKey: "settings.group.interface",
    subs: [
      {
        sub: "Language",
        subKey: "settings.sub.language",
        surface: "languagePacks",
        fieldWidth: "xl",
        rows: [
          {
            key: "language",
            label: "Language",
            hint: "The language the app speaks. Commands you type stay English in every language. Non-US languages default new drawings to Metric.",
            labelKey: "settings.language.label",
            hintKey: "settings.language.hint",
            command: "LANGUAGE",
            control: {
              kind: "choice",
              options: OFFERED_LANGUAGES.map((l) => l.tag),
              labels: OFFERED_LANGUAGES.map((l) => languageLabel(l)),
            },
          },
          {
            key: "defaultUnitSystem",
            label: "Default drawing units",
            hint: "Auto uses Architectural inches for US English and Metric millimeters for every other language.",
            labelKey: "interface.defaultUnitSystem.label",
            hintKey: "interface.defaultUnitSystem.hint",
            command: "UNITSYSTEM",
            control: choiceKeyed(UNIT_SYSTEM_PREFS, [
              "settings.unitSystem.auto",
              "settings.unitSystem.imperial",
              "settings.unitSystem.metric",
            ]),
          },
        ],
        actions: [
          {
            label: "Language packs…",
            hint: "Export a CSV template, load a community or custom CSV/JSON translation pack, or revert to built-in strings.",
            command: "LANGPACK",
            labelKey: "settings.action.langpack.label",
            hintKey: "settings.action.langpack.hint",
          },
          {
            label: "First-run setup…",
            hint: "Open the first-boot welcome picker to configure language, units, theme, and command surface defaults.",
            command: "SETUP",
            labelKey: "settings.action.setup.label",
            hintKey: "settings.action.setup.hint",
          },
        ],
      },
      {
        // ⛔ fix/125: the drafter's theme — the owner's four. The engine had three
        //   palettes and no door at all; `THEME` is the typed one.
        sub: "Theme",
        subKey: "settings.sub.theme",
        rows: [
          { key: "uiTheme", label: "Theme", hint: "Dark, Light, OLED (true black), or System — the desktop's light or dark. Light uses a light drawing canvas by default; customize it in Viewport & Colors.", labelKey: "interface.uiTheme.label", hintKey: "interface.uiTheme.hint", command: "THEME", control: segmentedKeyed(THEME_CHOICES, [
            "interface.theme.dark",
            "interface.theme.light",
            "interface.theme.oled",
            "interface.theme.system",
          ]) },
        ],
      },
      {
        sub: "Viewport & Colors",
        subKey: "settings.sub.viewportColors",
        rows: [],
        surface: "viewportColors",
      },
      {
        // ⚠ NOT "Chrome", which is what this was called first. That is the
        // word §11 and `chromeCommands.ts` use for the shell's furniture, and
        // it is the right word INSIDE the codebase — but a drafter reading a
        // settings tab called "Chrome" thinks of a browser. A label says what
        // the thing does; the five rows under it are all bars you can show or
        // hide, so that is what it is called.
        sub: "Show & hide",
        subKey: "settings.sub.showAndHide",
        fieldWidth: "m",
        note: "The same five the status bar's gear offers — this is the other door to them.",
        noteKey: "settings.note.showAndHide",
        rows: [
          { key: "showMenuBar", label: "Menu bar", hint: "The complete surface — everything Draft can do, with each command's alias beside it. On by default.", labelKey: "interface.showMenuBar.label", hintKey: "interface.showMenuBar.hint", command: "MENUBAR", control: toggle },
          { key: "showToolbars", label: "Toolbars", hint: "Off by default — the ribbon already shows these, with tabs to organize them.", labelKey: "interface.showToolbars.label", hintKey: "interface.showToolbars.hint", command: "TOOLBAR", control: toggle },
          // ⛔ fix/112: the five toolbars, one per ribbon tab — each a toggle (never a
          //   checkbox) and an edge. `TOOLBAR <name>` is the typed door to each.
          { key: "toolbarShown.draw", label: "Draw toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.draw", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.draw", label: "Draw toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.draw.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          { key: "toolbarShown.modify", label: "Modify toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.modify", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.modify", label: "Modify toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.modify.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          { key: "toolbarShown.annotate", label: "Annotate toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.annotate", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.annotate", label: "Annotate toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.annotate.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          { key: "toolbarShown.structure", label: "Structure toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.structure", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.structure", label: "Structure toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.structure.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          { key: "toolbarShown.model", label: "Model toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.model", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.model", label: "Model toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.model.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          { key: "toolbarShown.surfaces", label: "Surfaces toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.surfaces", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.surfaces", label: "Surfaces toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.surfaces.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          { key: "toolbarShown.parametric", label: "Parametric toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.parametric", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.parametric", label: "Parametric toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.parametric.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          { key: "toolbarShown.output", label: "Output toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.output", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.output", label: "Output toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.output.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          { key: "toolbarShown.visualize", label: "Visualize toolbar", hint: "One strip of its ribbon tab's main groups. Shown when Toolbars is on; turning it on turns Toolbars on.", labelKey: "toolbar.name.visualize", hintKey: "interface.toolbarShown.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarDock.visualize", label: "Visualize toolbar position", hint: "Toolbars on one edge sit side by side; a side dock turns the strip into a column. Floating puts it over the drawing — drag its title strip to move it.", labelKey: "interface.toolbarDock.visualize.label", hintKey: "interface.toolbarDock.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_PLACES, TOOLBAR_PLACE_KEYS) },
          // ⛔ fix/123: ONE icon size for every toolbar — the owner: "if you set a size
          //   of toolbar icons it would be universal". A dropdown: five sizes do not
          //   fit a segmented row.
          // ⛔ fix/123: the toolbars' names beside their grips — one toggle for all.
          { key: "toolbarShowNames", label: "Toolbar names", hint: "Each docked toolbar shows its name beside its grip (under it down a side, once the column is wide enough). Floating toolbars already have a title.", labelKey: "interface.toolbarShowNames.label", hintKey: "interface.toolbarShowNames.hint", command: "TOOLBAR", control: toggle },
          { key: "toolbarIconSize", label: "Toolbar icon size", hint: "One size for every toolbar, docked or floating. Also from any toolbar's right-click menu, or Shift and drag its edge.", labelKey: "interface.toolbarIconSize.label", hintKey: "interface.toolbarIconSize.hint", command: "TOOLBAR", control: choiceKeyed(TOOLBAR_SIZES, [
            "interface.iconSize.small",
            "interface.iconSize.medium",
            "interface.iconSize.large",
            "toolbar.size.xlarge",
            "toolbar.size.xxlarge",
          ]) },
          // ⛔ fix/121: rows (top/bottom) or columns (sides) belong to the EDGE — the
          //   owner: every toolbar docked in one place follows one count. One row
          //   per edge replaces fix/113's one per toolbar.
          { key: "toolbarEdgeLines.top", label: "Toolbar rows, top edge", hint: "Every toolbar docked to this edge lays its buttons in this many rows (top and bottom) or columns (sides). Setting it on any of them sets it here.", labelKey: "interface.toolbarEdgeLines.top.label", hintKey: "interface.toolbarEdgeLines.hint", command: "TOOLBAR", control: { kind: "choice", options: ["1", "2", "3", "4"], labels: ["1", "2", "3", "4"], numeric: true, segmented: true } },
          { key: "toolbarEdgeLines.bottom", label: "Toolbar rows, bottom edge", hint: "Every toolbar docked to this edge lays its buttons in this many rows (top and bottom) or columns (sides). Setting it on any of them sets it here.", labelKey: "interface.toolbarEdgeLines.bottom.label", hintKey: "interface.toolbarEdgeLines.hint", command: "TOOLBAR", control: { kind: "choice", options: ["1", "2", "3", "4"], labels: ["1", "2", "3", "4"], numeric: true, segmented: true } },
          { key: "toolbarEdgeLines.left", label: "Toolbar columns, left edge", hint: "Every toolbar docked to this edge lays its buttons in this many rows (top and bottom) or columns (sides). Setting it on any of them sets it here.", labelKey: "interface.toolbarEdgeLines.left.label", hintKey: "interface.toolbarEdgeLines.hint", command: "TOOLBAR", control: { kind: "choice", options: ["1", "2", "3", "4"], labels: ["1", "2", "3", "4"], numeric: true, segmented: true } },
          { key: "toolbarEdgeLines.right", label: "Toolbar columns, right edge", hint: "Every toolbar docked to this edge lays its buttons in this many rows (top and bottom) or columns (sides). Setting it on any of them sets it here.", labelKey: "interface.toolbarEdgeLines.right.label", hintKey: "interface.toolbarEdgeLines.hint", command: "TOOLBAR", control: { kind: "choice", options: ["1", "2", "3", "4"], labels: ["1", "2", "3", "4"], numeric: true, segmented: true } },
          { key: "showPropertiesBar", label: "Properties bar", hint: "STATE rather than a command surface, so it is on by default.", labelKey: "interface.showPropertiesBar.label", hintKey: "interface.showPropertiesBar.hint", command: "PROPBAR", control: toggle },
          // ⚠ `interface.dock.*` and `RIBBON_DOCKS` reused, not twinned — the
          // ribbon row below uses the same four, and they name an EDGE.
          { key: "propertiesBarDock", label: "Properties bar position", hint: "A side dock suits a wide screen; the bar becomes a column.", labelKey: "interface.propertiesBarDock.label", hintKey: "interface.propertiesBarDock.hint", command: "PROPBARDOCK", control: choiceKeyed(RIBBON_DOCKS, [
            "interface.dock.top",
            "interface.dock.bottom",
            "interface.dock.left",
            "interface.dock.right",
          ]) },
          // ⚠ fix/111: the bar's Small / Medium / Large, the ribbon's icon-size
          //   names reused, as `interface.dock.*` are above.
          { key: "propBarSize", label: "Properties bar size", hint: "Small, Medium or Large: the controls, text and group buttons together. Medium is the bar as it shipped.", labelKey: "interface.propBarSize.label", hintKey: "interface.propBarSize.hint", command: "PROPBARSIZE", control: segmentedKeyed(RIBBON_ICON_SIZES, [
            "interface.iconSize.small",
            "interface.iconSize.medium",
            "interface.iconSize.large",
          ]) },
          { key: "propBarShowAll", label: "Expand all Properties bar groups", hint: "Show every property category on the Properties bar even when nothing is selected.", labelKey: "interface.propBarShowAll.label", hintKey: "interface.propBarShowAll.hint", command: "PROPBAR", control: toggle },
          { key: "sheetPanelAuto", label: "Auto-open Sheet panel on layouts", hint: "Automatically open the Sheet panel when switching to a paper-space layout tab.", labelKey: "interface.sheetPanelAuto.label", hintKey: "interface.sheetPanelAuto.hint", command: "SHEETPANEL", control: toggle },
          { key: "showActivityBar", label: "Activity bar", hint: "The activity rail — the only thing making a closed panel reachable.", labelKey: "interface.showActivityBar.label", hintKey: "interface.showActivityBar.hint", command: "ACTIVITYBAR", control: toggle },
          // ⛔ fix/124: WHERE the rail sits — the one setting its right-click menu and
          //   `ACTIVITYBAR Left/Right/Top/Bottom` write. The dock edges' own words.
          { key: "activityBarPosition", label: "Activity bar position", hint: "Left or right of the window, or centered in the menu bar (top) or the status bar (bottom).", labelKey: "interface.activityBarPosition.label", hintKey: "interface.activityBarPosition.hint", command: "ACTIVITYBAR", control: segmentedKeyed(ACTIVITY_BAR_POSITIONS, [
            "interface.dock.left",
            "interface.dock.right",
            "interface.dock.top",
            "interface.dock.bottom",
          ]) },
        ],
      },
      {
        sub: "External Editor",
        subKey: "settings.sub.externalEditor",
        fieldWidth: "xl",
        rows: [
          {
            key: "externalCodeEditor",
            label: "External code editor",
            hint: "Editor launched when opening a node graph (.graph.txt) outside Draft.",
            labelKey: "settings.externalCodeEditor.label",
            hintKey: "settings.externalCodeEditor.hint",
            command: "NODETEXT",
            control: choiceKeyed(EXTERNAL_EDITOR_PRESETS, [
              "settings.editor.system",
              "settings.editor.vscode",
              "settings.editor.cursor",
              "settings.editor.zed",
              "settings.editor.sublime",
              "settings.editor.codium",
              "settings.editor.custom",
            ]),
          },
          {
            key: "externalCodeEditorCustom",
            label: "Custom editor command",
            hint: "Command line used when Custom is selected. Use {file} to place the path, or leave it off to append.",
            labelKey: "settings.externalCodeEditorCustom.label",
            hintKey: "settings.externalCodeEditorCustom.hint",
            command: "NODETEXT",
            control: text,
          },
        ],
        actions: [
          {
            label: "Node Graph Window…",
            hint: "Open the floating Node Graph editor with Graph, Split, and Code views.",
            command: "NODEWINDOW",
            labelKey: "settings.action.nodewindow.label",
            hintKey: "settings.action.nodewindow.hint",
          },
        ],
      },
      {
        sub: "Ribbon",
        subKey: "settings.sub.ribbon",
        rows: [
          { key: "showRibbon", label: "Ribbon", hint: "The default command surface, and on by default. Right-click a button to hide just that one.", labelKey: "interface.showRibbon.label", hintKey: "interface.showRibbon.hint", command: "RIBBON", control: toggle },
          { key: "ribbonDock", label: "Dock", hint: "The side docks are for a wide screen with a tall drawing.", labelKey: "interface.ribbonDock.label", hintKey: "interface.ribbonDock.hint", command: "RIBBONDOCK", control: segmentedKeyed(RIBBON_DOCKS, [
            "interface.dock.top",
            "interface.dock.bottom",
            "interface.dock.left",
            "interface.dock.right",
          ]) },
          { key: "ribbonIconSize", label: "Icon size", hint: "Named sizes rather than a pixel number — the overflow measurement caches a width per tab.", labelKey: "interface.ribbonIconSize.label", hintKey: "interface.ribbonIconSize.hint", command: "RIBBONICONS", control: segmentedKeyed(RIBBON_ICON_SIZES, [
            "interface.iconSize.small",
            "interface.iconSize.medium",
            "interface.iconSize.large",
          ]) },
          { key: "ribbonAlign", label: "Panel alignment", hint: "Means top/middle/bottom in a side dock.", labelKey: "interface.ribbonAlign.label", hintKey: "interface.ribbonAlign.hint", command: "RIBBONALIGN", control: segmentedKeyed(RIBBON_ALIGNMENTS, [
            "interface.align.left",
            "interface.align.centre",
            "interface.align.right",
          ]) },
          { key: "ribbonShowLabels", label: "Show button names", hint: "Show text captions below ribbon icons or compact buttons to icons only.", labelKey: "interface.ribbonShowLabels.label", hintKey: "interface.ribbonShowLabels.hint", command: "RIBBON", control: toggle },
          { key: "ribbonMinimized", label: "Minimize ribbon to tabs", hint: "Keep only ribbon tab headings visible until clicked.", labelKey: "interface.ribbonMinimized.label", hintKey: "interface.ribbonMinimized.hint", command: "RIBBON", control: toggle },
          { key: "showAllRibbonTabs", label: "All workspace tabs", hint: "Show every ribbon tab at once instead of filtering tabs to the active workflow mode.", labelKey: "interface.showAllRibbonTabs.label", hintKey: "interface.showAllRibbonTabs.hint", command: "WORKMODE", control: toggle },
          { key: "workspaceAutoViewport", label: "Auto-adapt viewports on workspace switch", hint: "Open a 2D/3D split, full 3D view, or sheet paper space automatically when switching workspaces.", labelKey: "interface.workspaceAutoViewport.label", hintKey: "interface.workspaceAutoViewport.hint", command: "WORKMODE", control: toggle },
        ],
        actions: [
          {
            label: "Hidden tools and panels…",
            hint: "Per-button hiding. Two hundred commands is more than any one drafter uses.",
            command: "RIBBONTOOLS", labelKey: "settings.action.ribbontools.label", hintKey: "settings.action.ribbontools.hint" },
        ],
      },
      {
        sub: "Command line",
        subKey: "settings.sub.commandLine",
        fieldWidth: "l",
        rows: [
          { key: "commandLines", label: "Visible lines", hint: "Four by default. Dragging the command line's edge sets this same value, so whichever you did last — the drag or this field — is what opens next time.", labelKey: "interface.commandLines.label", hintKey: "interface.commandLines.hint", command: "CMDLINES", control: num(1, MAX_COMMAND_LINES, 1) },
          { key: "suggestionRows", label: "Autocomplete rows", hint: "How many suggestions show before the list scrolls.", labelKey: "interface.suggestionRows.label", hintKey: "interface.suggestionRows.hint", command: "CMDSUGGEST", control: num(1, MAX_SUGGESTION_ROWS, 1) },
          { key: "commandLineDock", label: "Position", hint: "Floating overlays the drawing and fades while you draw.", labelKey: "interface.commandLineDock.label", hintKey: "interface.commandLineDock.hint", command: "CMDDOCK", control: choiceKeyed(COMMAND_LINE_DOCKS, [
            "interface.cmdDock.bottom",
            "interface.cmdDock.top",
            "interface.cmdDock.floating",
          ]) },
          { key: "commandLineOpacity", label: "Fade while drawing", hint: "State-driven opacity, and only while FLOATING — a docked command line has nothing behind it to see.", labelKey: "interface.commandLineOpacity.label", hintKey: "interface.commandLineOpacity.hint", command: "CMDOPACITY", control: num(MIN_COMMAND_OPACITY, 1, 0.05) },
          { key: "commandLineFont", label: "Font family", hint: "Monospace is appended whatever you choose, so coordinates stay aligned.", labelKey: "interface.commandLineFont.label", hintKey: "interface.commandLineFont.hint", command: "CMDFONT", control: text },
          { key: "commandLineFontSize", label: "Font size", hint: "In pixels. The log's height is stored in LINES, so this changes how tall those lines are.", labelKey: "interface.commandLineFontSize.label", hintKey: "interface.commandLineFontSize.hint", command: "CMDFONT", control: num(MIN_COMMAND_FONT_PX, MAX_COMMAND_FONT_PX, 1) },
          { key: "commandLineLineHeight", label: "Line height", hint: "A multiple of the font size.", labelKey: "interface.commandLineLineHeight.label", hintKey: "interface.commandLineLineHeight.hint", command: "CMDFONT", control: num(MIN_COMMAND_LINE_HEIGHT, MAX_COMMAND_LINE_HEIGHT, 0.05) },
        ],
      },
      {
        sub: "Mouse",
        subKey: "settings.sub.mouse",
        fieldWidth: "m",
        rows: [
          { key: "zoomSpeed", label: "Wheel zoom speed", hint: "1 is finest, 10 is fastest; 5 doubles the view in about 3 notches. A trackpad swipe scales by how far it actually moved.", labelKey: "interface.zoomSpeed.label", hintKey: "interface.zoomSpeed.hint", command: "ZOOMSPEED", control: num(ZOOM_SPEED_MIN, ZOOM_SPEED_MAX, 1) },
        ],
      },
    ],
  },
  {
    /**
     * The settings that are TABLES rather than values — each one a command that
     * opens its own editor. They were entries in File ▸ Settings until that
     * menu collapsed to a single item, and losing them would have been the trap
     * this project keeps meeting: a surface reachable by one door, and the door
     * removed.
     */
    group: "Customize",
    groupKey: "settings.group.customize",
    subs: [
      {
        sub: "Input",
        subKey: "settings.sub.input",
        note: "The alias map and the keybinding list. Both are files a drafter can also edit by hand — these are the commands that edit them in place.",
        noteKey: "settings.note.input",
        rows: [],
        actions: [
          {
            label: "Command aliases…",
            hint: "The alias map — the equivalent of the alias file a drafting tool keeps beside its program. A drafter who has typed C for COPY for twenty years must be able to keep doing it.",
            command: "ALIAS", labelKey: "settings.action.alias.label", hintKey: "settings.action.alias.hint" },
          {
            label: "Keyboard shortcuts…",
            hint: "The keybinding cascade. Your entries only; the shipped table is merged underneath at read time.",
            command: "KEYBIND", labelKey: "settings.action.keybind.label", hintKey: "settings.action.keybind.hint" },
        ],
      },
      {
        sub: "Layout",
        subKey: "settings.sub.layout",
        rows: [],
        actions: [
          {
            label: "Workspaces…",
            hint: "Saved arrangements of panels and chrome.",
            command: "WORKSPACE", labelKey: "settings.action.workspace.label", hintKey: "settings.action.workspace.hint" },
          {
            // §7.5a, in the slot §11.8's tool palette had. The row went with the
            // command rather than being left naming one that no longer exists —
            // this schema's own guard is that every ACTION resolves.
            label: "Block libraries…",
            hint: "Folders of symbol drawings, and which of them get a button.",
            command: "LIBRARY", labelKey: "settings.action.library.label", hintKey: "settings.action.library.hint" },
          {
            label: "Reset workspace layout…",
            hint: "Restore docked panels to the shipped default arrangement.",
            command: "WSRESET", labelKey: "settings.action.wsreset.label", hintKey: "settings.action.wsreset.hint" },
          {
            label: "Command macros…",
            hint: "Save and replay recorded sequences of command-line inputs.",
            command: "MACRO", labelKey: "settings.action.macro.label", hintKey: "settings.action.macro.hint" },
        ],
      },
    ],
  },
  {
    group: "3D",
    groupKey: "settings.group.3d",
    subs: [
      {
        sub: "View",
        subKey: "settings.sub.view",
        fieldWidth: "l",
        rows: [
          { key: "visualStyle", label: "Visual style of a new pane", hint: "Least to most rendered. A style is per PANE — VS sets the one you are looking at, and this is what the next pane opens with.", labelKey: "3d.visualStyle.label", hintKey: "3d.visualStyle.hint", command: "VS", /* ⚠ These five keys ALREADY EXISTED — `visualStyleLabel()` resolves the same
             ones, and nothing in the settings panel was calling it. */
          control: choiceKeyed(VISUAL_STYLES, [
            "visualStyle.name.wireframe",
            "visualStyle.name.hidden",
            "visualStyle.name.shaded",
            "visualStyle.name.shadedEdges",
            "visualStyle.name.xray",
          ]) },
          { key: "vportArrangement", label: "Viewport arrangement", hint: "Third angle is the US default; first angle is what a European drawing office reads without thinking.", labelKey: "3d.vportArrangement.label", hintKey: "3d.vportArrangement.hint", command: "VPORTS", control: choiceKeyed(VPORT_ARRANGEMENTS, [
            "3d.vport.thirdAngle",
            "3d.vport.firstAngle",
            "3d.vport.reading",
          ]) },
          { key: "viewTransitionMs", label: "View transition", hint: "Milliseconds for an eased camera move. Zero is instant.", labelKey: "3d.viewTransitionMs.label", hintKey: "3d.viewTransitionMs.hint", command: "VIEWTRANS", control: num(0, 5000, 10) },
          {
            key: "performanceMode",
            label: "Performance mode",
            hint: "Balances pixel ratio, shadows, SSAO, and sub-pixel culling for low-power laptops or full workstation fidelity.",
            labelKey: "3d.performanceMode.label",
            hintKey: "3d.performanceMode.hint",
            command: "PERFMODE",
            control: choiceKeyed(PERFORMANCE_MODES, [
              "3d.perfMode.auto",
              "3d.perfMode.balanced",
              "3d.perfMode.lowPower",
              "3d.perfMode.highQuality",
            ]),
          },
          { key: "lightingPreset", label: "3D lighting & IBL preset", hint: "Default PBR environment and key/fill lighting preset for 3D viewports.", labelKey: "3d.lightingPreset.label", hintKey: "3d.lightingPreset.hint", command: "LIGHTING", control: choiceKeyed(LIGHTING_PRESET_IDS, [
            "3d.lighting.draft",
            "3d.lighting.studio",
            "3d.lighting.daylight",
            "3d.lighting.warm",
            "3d.lighting.night",
            "3d.lighting.overcast",
            "3d.lighting.showroom",
          ]) },
          { key: "autoUpdateAssocViews", label: "Auto-update section & detail views", hint: "Automatically regenerate associative 2D projection, section, and detail views when 3D solids change.", labelKey: "3d.autoUpdateAssocViews.label", hintKey: "3d.autoUpdateAssocViews.hint", command: "VIEWUPDATE", control: toggle },
          {
            key: "bimDefaultPoche",
            label: "Default BIM cut pochè",
            hint: "Initial cut fill style assigned to new BIM projects (overridable per project, view, and print).",
            labelKey: "settings.bimDefaultPoche.label",
            hintKey: "settings.bimDefaultPoche.hint",
            command: "SETTINGS",
            control: choiceKeyed(["none", "solid", "hatch"], [
              "bim.views.poche.none",
              "bim.views.poche.solid",
              "bim.views.poche.hatch",
            ]),
          },
        ],
      },
      {
        sub: "ViewCube",
        subKey: "settings.sub.viewCube",
        fieldWidth: "m",
        rows: [
          { key: "showViewCube", label: "Show the ViewCube", hint: "The orientation cube in the corner of a 3D pane — click a face to look at it.", labelKey: "3d.showViewCube.label", hintKey: "3d.showViewCube.hint", command: "VIEWCUBE", control: toggle },
          { key: "view3dNavMode", label: "3D navigation widget", hint: "Choose the view list, the 3D ViewCube gizmo, or both in the 3D viewport corner (or right-click it to swap).", labelKey: "3d.view3dNavMode.label", hintKey: "3d.view3dNavMode.hint", command: "VIEWCUBE", control: segmentedKeyed(VIEW3D_NAV_MODES, [
            "3d.navMode.list",
            "3d.navMode.cube",
            "3d.navMode.both",
          ]) },
          { key: "viewCubeHome", label: "Home view", hint: "One of the named view presets, so Home is somewhere a drafter can also reach by NAME.", labelKey: "3d.viewCubeHome.label", hintKey: "3d.viewCubeHome.hint", command: "CUBEHOME", /* ⚠ Ten keys that ALREADY EXISTED — `presetLabel()` resolves them, and this
             list was showing `Sw`/`Se`/`Ne`/`Nw` instead of `SW Isometric`. */
          control: choiceKeyed(Object.keys(PRESET_VIEWS), [
            "view.preset.top",
            "view.preset.bottom",
            "view.preset.front",
            "view.preset.back",
            "view.preset.left",
            "view.preset.right",
            "view.preset.sw",
            "view.preset.se",
            "view.preset.ne",
            "view.preset.nw",
          ]) },
          { key: "orbitFree", label: "Free orbit", hint: "Off keeps world +Z up, which is the default.", labelKey: "3d.orbitFree.label", hintKey: "3d.orbitFree.hint", command: "ORBIT", control: toggle },
          { key: "trackpadNav3d", label: "Trackpad 3D navigation", hint: "Auto maps two-finger trackpad swipes to orbit (Shift pans, pinch zooms) while keeping mouse wheel zoom.", labelKey: "3d.trackpadNav.label", hintKey: "3d.trackpadNav.hint", command: "ORBIT", control: segmentedKeyed(TRACKPAD_NAV_MODES, [
            "3d.trackpadNav.auto",
            "3d.trackpadNav.trackpad",
            "3d.trackpadNav.mouse",
          ]) },
        ],
        actions: [
          { label: "Run RT Benchmark", hint: "Measure path-tracing backend capability and throughput (ms/spp, M rays/s).", command: "RTBENCH", labelKey: "settings.action.rtbench.label", hintKey: "settings.action.rtbench.hint" },
        ],
      },
      {
        sub: "Editing",
        subKey: "settings.sub.editing",
        rows: [
          { key: "warnOnSever", label: "Warn before severing history", hint: "The one-time warning before a subobject edit severs a solid's history, and the way back from having suppressed it.", labelKey: "3d.warnOnSever.label", hintKey: "3d.warnOnSever.hint", command: "SEVERWARN", control: toggle },
          { key: "trimAcrossPlanes", label: "Trim across 3D planes", hint: "PROJMODE — allow TRIM and EXTEND to cut against edges projected into the active plane.", labelKey: "3d.trimAcrossPlanes.label", hintKey: "3d.trimAcrossPlanes.hint", command: "PROJMODE", control: toggle },
        ],
      },
    ],
  },
  {
    group: "Collaboration",
    groupKey: "settings.group.collaboration",
    subs: [
      {
        sub: "Server & Account",
        subKey: "settings.sub.serverAccount",
        fieldWidth: "xl",
        rows: [
          { key: "collabServerUrl", label: "Default server URL", hint: "Base URL for Amalgative Server sign-in, live rooms, and Draft Spaces.", labelKey: "settings.collabServerUrl.label", hintKey: "settings.collabServerUrl.hint", command: "SERVERAUTH", control: text },
          { key: "collabDisplayName", label: "Default author name", hint: "Name proposed when joining unauthenticated local sessions without an account.", labelKey: "settings.collabDisplayName.label", hintKey: "settings.collabDisplayName.hint", command: "SERVERAUTH", control: text },
        ],
        actions: [
          { label: "Server sign in & sessions…", hint: "Authenticate with email OTP, OIDC, or browser sign-in and manage active device sessions.", command: "SERVERAUTH", labelKey: "settings.action.serverauth.label", hintKey: "settings.action.serverauth.hint" },
          { label: "Collaboration panel…", hint: "Open the Collaboration panel for account status, live sharing and Draft Spaces.", command: "COLLABPANEL", labelKey: "settings.action.collabpanel.label", hintKey: "settings.action.collabpanel.hint" },
        ],
      },
      {
        sub: "Sharing & Spaces",
        subKey: "settings.sub.sharingSpaces",
        fieldWidth: "l",
        rows: [
          { key: "collabAutoCheckpoint", label: "Auto-upload checkpoints", hint: "Automatically push compacted snapshots when collaborating inside a Draft Space.", labelKey: "settings.collabAutoCheckpoint.label", hintKey: "settings.collabAutoCheckpoint.hint", command: "VCOMPACT", control: toggle },
          { key: "collabShowCursors", label: "Show collaborator cursors", hint: "Display live peer selection and cursor presence indicators while sharing.", labelKey: "settings.collabShowCursors.label", hintKey: "settings.collabShowCursors.hint", command: "SHARE", control: toggle },
          { key: "linkedPlanroomCode", label: "Linked Redline Plan Room", hint: "Default Plan Room code used by PUBLISHREDLINE and PULLREDLINE.", labelKey: "settings.linkedPlanroomCode.label", hintKey: "settings.linkedPlanroomCode.hint", command: "PUBLISHREDLINE", control: text },
          { key: "linkedPlanroomFolder", label: "Linked Plan Room folder", hint: "Default target folder when publishing sheets to Redline.", labelKey: "settings.linkedPlanroomFolder.label", hintKey: "settings.linkedPlanroomFolder.hint", command: "PUBLISHREDLINE", control: text },
          { key: "linkedSequenceRoomId", label: "Linked Sequence room ID", hint: "Default Sequence collaboration room ID used by SEQSYNC.", labelKey: "settings.linkedSequenceRoomId.label", hintKey: "settings.linkedSequenceRoomId.hint", command: "SEQSYNC", control: text },
          { key: "linkedSequenceSheetId", label: "Linked Sequence sheet ID", hint: "Default Sequence sheet ID synchronized by SEQSYNC and TABLEUPDATE.", labelKey: "settings.linkedSequenceSheetId.label", hintKey: "settings.linkedSequenceSheetId.hint", command: "SEQSYNC", control: text },
        ],
        actions: [
          { label: "Draft Spaces…", hint: "Create or join project spaces, open rooms, invite members and sync shared assets.", command: "DRAFTSPACE", labelKey: "settings.action.draftspace.label", hintKey: "settings.action.draftspace.hint" },
          { label: "Share current drawing…", hint: "Connect the active drawing to a live collaboration room.", command: "SHARE", labelKey: "settings.action.share.label", hintKey: "settings.action.share.hint" },
          { label: "Compact history…", hint: "Write a compacted snapshot checkpoint for the active branch.", command: "VCOMPACT", labelKey: "settings.action.vcompact.label", hintKey: "settings.action.vcompact.hint" },
        ],
      },
    ],
  },
  {
    group: "AI & Plugins",
    groupKey: "settings.group.aiPlugins",
    subs: [
      {
        sub: "AI Assistant",
        subKey: "settings.sub.aiAssistant",
        fieldWidth: "xl",
        rows: [
          { key: "mcpBridgeUrl", label: "AI bridge endpoint", hint: "Lets an AI client drive Draft through the command registry. Empty is off, and only a loopback address is accepted.", labelKey: "interface.mcpBridgeUrl.label", hintKey: "interface.mcpBridgeUrl.hint", command: "MCPBRIDGE", control: text, webRefusalKey: "mcpBridge.refuse.web" },
        ],
        actions: [
          { label: "AI API keys…", hint: "Configure cloud or local model API credentials for the Assistant.", command: "AIKEY", labelKey: "settings.action.aikey.label", hintKey: "settings.action.aikey.hint" },
          { label: "Drawing read access…", hint: "Approve or revoke external AI bridge and plugin access for the open drawing.", command: "AIACCESS", labelKey: "settings.action.aiaccess.label", hintKey: "settings.action.aiaccess.hint" },
          { label: "Open AI Assistant…", hint: "Check provider readiness or ask the Assistant directly.", command: "ASSISTANT", labelKey: "settings.action.assistant.label", hintKey: "settings.action.assistant.hint" },
        ],
      },
      {
        sub: "Plugins",
        subKey: "settings.sub.plugins",
        fieldWidth: "xl",
        rows: [
          { key: "pluginFolder", label: "Plugin folder", hint: "The folder Draft will load plugins from. Draft does not run plugins yet: PLUGINS reads this folder and reports what it finds. It is read only when you run PLUGINS — it is not watched, so run PLUGINS again after adding a file.", labelKey: "interface.pluginFolder.label", hintKey: "interface.pluginFolder.hint", command: "PLUGINS", control: text },
        ],
        actions: [
          { label: "Manage plugins…", hint: "Scan the plugin folder and manage per-plugin consent approvals.", command: "PLUGINS", labelKey: "settings.action.plugins.label", hintKey: "settings.action.plugins.hint" },
        ],
      },
    ],
  },
  {
    // ⚠ LAST, not first. A drafter opening Settings is looking for snaps and
    // units; the agreement is something they consult twice a year. It was
    // briefly first and read as though the product were about its licence.
    group: "License",
    groupKey: "settings.group.license",
    subs: [
      { sub: "License", subKey: "settings.sub.license", rows: [], surface: "license" },
      {
        /**
         * `updates.md` §5.1 — *"Adds to Settings ▸ License"*.
         *
         * A SUB of Licence rather than a group of its own, because §5.1 says so
         * and because the reason is sound: a drafter comes here to answer "what
         * am I running and what happens to it", and the build's identity, its
         * expiry and where its replacement comes from are three answers to that
         * one question. The expiry and the updater are the same concern from two
         * ends — `updates.md` §6 says they "must be designed together".
         */
        sub: "Updates",
        subKey: "settings.sub.updates",
        surface: "updates",
        rows: [
          {
            key: "autoUpdateCheck",
            label: "Check for updates automatically",
            hint: "The silent check, at start and every four hours. Off leaves Help ▸ Check for Updates working.",
            labelKey: "license.autoUpdateCheck.label",
            hintKey: "license.autoUpdateCheck.hint",
            command: "AUTOUPDATE",
            control: toggle,
          },
        ],
        actions: [
          {
            /**
             * ⚠ The same command the Help menu runs, reached a second way — not
             * a second implementation. That is the rule this whole panel rests
             * on, and an updater with its own private check button would have
             * broken it in the one surface built to demonstrate it.
             */
            label: "Check for Updates…",
            hint: "Asks now, and answers either way — including when there is nothing.",
            command: "CHECKFORUPDATES", labelKey: "settings.action.checkforupdates.label", hintKey: "settings.action.checkforupdates.hint" },
        ],
      },
    ],
  },
];

/** Every row, flattened — what the §11.1 test walks. */
export const ALL_SETTING_ROWS: readonly SettingRow[] = SETTINGS_TREE.flatMap((g) =>
  g.subs.flatMap((s) => s.rows),
);

/** Every action, flattened. Checked against the registry exactly as the rows are. */
export const ALL_SETTING_ACTIONS: readonly SettingAction[] = SETTINGS_TREE.flatMap((g) =>
  g.subs.flatMap((s) => s.actions ?? []),
);
