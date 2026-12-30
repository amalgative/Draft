import { currentLanguage, t, tPlural } from "../i18n/t";
import { z } from "zod";
import { Drawing } from "../engine/scene/drawing";
import type { Entity } from "../engine/scene/entity";
import { BY_BACKGROUND, parseAuthorTag } from "../engine/scene/entity";
import { BY_LAYER } from "../engine/scene/entity";
import {
  DEFAULT_CURRENT_TEXT_STYLE,
  isDefaultCurrentDimStyle,
  isDefaultCurrentTextStyle,
} from "../engine/scene/currentText";
import { DEFAULT_CURRENT_HATCH, type CurrentHatch } from "../engine/scene/hatch";
import type { Layer } from "../engine/scene/layer";
import { DEFAULT_LAYER_ID, defaultLayers } from "../engine/scene/layer";
import { defaultTextStyles } from "../engine/scene/textStyle";
import { defaultTableStyles } from "../engine/scene/tableStyle";
import { DEFAULT_UNITS, type UnitSettings } from "../engine/units/units";
import { patternUnitScaleFor } from "../engine/hatch/pattern";
import { defaultDimStyles, type DimOverrides } from "../engine/scene/dimStyle";
import type { BlockDefinition, ParamSchema } from "../engine/scene/block";
import { blockScale } from "../engine/scene/block";
import { MODEL_SPACE } from "../engine/scene/layout";
import type { NamedView } from "../engine/scene/namedView";
import { VISUAL_STYLES, type VisualStyle } from "../engine/render3d/visualStyle";
import { LIGHTING_PRESET_IDS, type LightingPresetId } from "../engine/render3d/lightingRig";
import { normalizeUcs } from "../engine/scene/ucs";
import { MATERIAL_SOURCES, TEXTURE_SLOTS, type Material } from "../engine/scene/material";
import { isShaderGraphDoc, type ShaderGraphDoc } from "../engine/render3d/shaderGraph";
import { firstById, type SystemDefinition } from "../engine/system/systemDefinition";
import { rebuildOldFillets } from "../engine/scene/filletRepair";
import { distrustStaleChamferRecords } from "../engine/scene/chamfer";
import { rebuildOldFlippedRevolves, rebuildOldProfileSolids } from "../engine/scene/profileSolidRepair";
import type { PenTable } from "../engine/scene/plotStyle";
import { plotInkOf, type PlotSettings } from "../ui/common/plotDialogModel";

/**
 * `.amdr` serialization (plan.md §5, A9).
 *
 * The drawing crosses the IPC bridge as this DTO. Rust owns the SQLite schema
 * and indexes `id` / `type` / `layerId` as real columns, but treats `data` as an
 * OPAQUE STRING. That seam is deliberate: it gives per-concern tables and
 * partial loads without vendoring the entity schema into Rust, which is exactly
 * the cross-language coupling that has been painful between the editor and the
 * collaboration servers. Adding an entity type touches TypeScript only.
 */
/**
 * The format this build writes, and the highest it reads.
 *
 * **2 — §7.1's `ByBackground`.** Until format 2 a layer's colour was always a
 * literal, and layer 0 shipped as `#d8dce3`: right on the dark model canvas, and
 * pale grey on a white sheet AND in the plotted PDF. Every drawing saved before
 * this carries that literal, so the fix does not reach one without a migration.
 *
 * ⚠ **A VERSION rather than a colour test that runs forever.** "Any layer that is
 * `#d8dce3` becomes background-aware" would reach the same files and never stop —
 * it would convert a layer somebody deliberately sets to that hex next year, with
 * no way to make one stay. The version is what PROVES a file predates the change,
 * which is the whole reason a format carries one.
 *
 * ⚠ **Bumping it is ONE-WAY**: `deserialize` refuses a file whose version exceeds
 * what it reads, so anything saved by this build cannot be opened by a build
 * older than it. That guard is right and it is the price of using it.
 */
/**
 * ⚠⚠ **2 → 3 on 2026-09-05: `BlockRefEntity.scale` became per-axis** (§7.4,
 * by ruling). An older file's scalar is migrated on load by `reviveEntity`;
 * the bump is so an OLDER Draft REFUSES a newer file rather than reading
 * `{x, y}` where it expects a number — which would not throw, it would compute
 * `NaN` transforms and draw nothing.
 */
/**
 * ⚠⚠ **NOT BUMPED FOR `Entity.hidden` (2026-09-06), AND HERE IS THE WORKING —
 * because the next person will reach for a bump here and should not.**
 *
 * The criterion above is MISREADING: 2 → 3 exists so an older build refuses a
 * newer file rather than computing `NaN` from a shape it does not expect. An
 * optional `hidden` misreads nothing:
 *
 * | | |
 * |---|---|
 * | rejected by the schema? | **No.** `EntityRow.data` is a `z.string()` — the entity is JSON *inside* a string, so the validator never sees the field |
 * | misread into nonsense? | **No.** Nothing computes on it |
 * | lost on re-save? | **No.** `reviveEntity` returns the object unchanged and `serialize` does `JSON.stringify(e)` — it survives a full round trip through an older build |
 * | consequence | an older build DRAWS the hidden geometry, silently |
 *
 * ⚠ **That last row is an argument for bumping and it loses to three others.**
 * A bump spent where the criterion does not reach devalues the criterion. An
 * older build drawing hidden geometry is **what every build did until today** —
 * the status quo, not a regression — while refusing to open the file is a NEW
 * harm the bump would invent. And bumping is one-way: when the criterion does
 * not compel it, take the reversible branch.
 *
 * ⚠⚠ The symmetry argument — *2 → 3 stopped drawing NOTHING, this would stop
 * drawing what was HIDDEN* — fails on an asymmetry: **drawing nothing is
 * unrecoverable without a newer build; drawing extra is recovered by reopening
 * in the newer build, which the drafter already has.**
 */
/**
 * ⚠⚠ **NOT BUMPED FOR `SurfaceEntity.tilt` (2026-10-06), by the criterion
 * above — MEASURED, against `git archive v0.6.5-beta` opening a file this build
 * wrote** (feat/066-surface-tilt):
 *
 * | | |
 * |---|---|
 * | rejected? | **No.** OPEN says "2 objects" and nothing else; the entity arrives byte-identical, `tilt` and all |
 * | misread into nonsense? | **No.** 0.6.5 never reads the field: its plan is exactly this build's plan with the tilt removed; its 3D pane draws the rings flat at the elevation (as it did every surface), and shades none |
 * | lost on re-save? | **No.** 0.6.5's re-save carries `tilt` and `elevation`; this build reopens it with every world ring where it was (deviation 0) |
 * | consequence | 0.6.5 draws a tilted surface UPRIGHT, silently — and a plan ROTATE there adds to `rotation` under the kept tilt, so the turn lands up to 2.79 units off the true one on the test sheet when this build reads it back |
 *
 * The last row is the `hidden` argument again, and loses for the reason given
 * there: drawing it upright is what 0.6.5 did with every surface, and refusing
 * the file would be a new harm.
 */
/**
 * ⚠⚠ **NOT BUMPED FOR PLOT PRESETS AND PEN TABLES (2026-10-06)** — measured
 * against `git archive v0.6.5-beta` opening a file this build wrote, carrying a
 * GREY default preset with every new answer, a sheet's own GREY settings, a
 * colour pen table, a drawing default table and a sheet naming NONE:
 *
 * | | |
 * |---|---|
 * | rejected? | **No.** OPEN says only *"1 plot style table could not be read and was dropped"* — the colour table, refused by 0.6.5's row because it carries no `styles` (on purpose: see `ColorPenTableRow`) |
 * | misread into nonsense? | **No.** Every setup survives; zod strips `ink`, `lineweights`, `printer`, `copies`, `tray`, `margins`, `penTable` and `default`. A GREY preset plots BLACK there, because `monochrome` is derived from the ink on write; lineweights-off and margins are ignored; a sheet naming the dropped table or NONE plots as drawn |
 * | lost on re-save? | **Yes** — the new fields, the default flag, the colour table and the default pen table. This build reads that re-save back as plain MONO presets with no default |
 * | consequence | a downgrade and back loses the presets' new answers, loudly for the table and silently for the rest — the `hidden` argument again: refusing the file would be a new harm, and 0.6.5 plotting a grey preset in black is the nearest thing it can do |
 */
export const SCHEMA_VERSION = 3;

/**
 * ⛔⛔ **4 — written by a `.amsys` SYSTEM DEFINITION only (2026-10-02), and
 * every drawing still writes 3.**
 *
 * ⚠⚠ **This one meets the criterion above, and `hidden` did not.** An older
 * build opening a system does not compute nonsense — zod strips the record and
 * the file opens as the drawing it also is. But that build then OWNS the path,
 * and its next SAVE writes the drawing back WITHOUT the record: the system's
 * parameters, framework and identity gone, from a file whose name still says
 * `.amsys`. Measured on the routing at `919e130b` (0.6.5 plus the start-screen
 * button): `verdictFor` answers `open`, `doorForOpen` answers `open` with
 * `unidentified`, and `becomesSaveTarget` is true. **That is data loss in a
 * build already shipped, which only a refusal there can prevent** — and the
 * version IS the refusal, because every build checks it.
 *
 * ⚠ **Only the system's file carries it**, so the one-way cost lands where the
 * hazard is: a drawing saved by this build still opens in 0.6.5, and a system
 * definition — which 0.6.5 could not edit as one anyway — is refused there with
 * *"saved by a newer version"*, naming both numbers.
 */
export const SYSTEM_SCHEMA_VERSION = 4;

/** The highest version this build READS — the larger of the two it writes. */
export const READS_UP_TO = Math.max(SCHEMA_VERSION, SYSTEM_SCHEMA_VERSION);

/**
 * Layer 0's colour up to format 1, migrated to `ByBackground` on load.
 *
 * ⚠ Applied to LAYER 0 ONLY, not to every layer holding the value. Layer 0's
 * colour is the one nobody chose — it is what `defaultLayers()` handed out — so
 * converting it restores an inheritance rather than overriding a decision. A
 * drafter who set some other layer to this exact grey picked it, and a migration
 * that reached them would be the heuristic this version bump exists to avoid.
 */
const LEGACY_DEFAULT_LAYER_COLOR = "#d8dce3";

/**
 * An array whose malformed ROWS are dropped, not the whole file (spec.md §13.1).
 *
 * **This is the difference between losing a row and losing a drawing.** A plain
 * `z.array(Row)` fails the entire parse when one element is wrong, and zod
 * reports it as a document-level error — so a `.amdr` with one named view whose
 * `azimuth` a newer build wrote as a string refused to open a week's work. That
 * is §13.1's forward-compatibility rule broken by the least important row in the
 * file, which is exactly the failure `workspace` already had and had fixed.
 *
 * **`.catch(null)` per row rather than `.catch([])` on the array**, and the
 * difference is the whole point: catching at the array level throws away every
 * row because one was bad, which converts a small loss into a large silent one.
 * The nulls are filtered by the reader, which COUNTS them — a drop nobody is
 * told about is the same bug wearing a different coat.
 *
 * The writer is unaffected: `Row[]` is assignable to `(Row | null)[]`, so
 * `serialize` stays type-checked against the same schema it always was.
 */
const lenientRows = <T extends z.ZodTypeAny>(row: T) => z.array(row.nullable().catch(null));

/** Drop the rows that would not parse, and say how many there were. */
function kept<T>(rows: readonly (T | null)[] | undefined): { rows: T[]; dropped: number } {
  if (!rows) return { rows: [], dropped: 0 };
  const out = rows.filter((r): r is T => r !== null);
  return { rows: out, dropped: rows.length - out.length };
}

/** One row of the `entity` table. `data` is the entity, JSON-encoded. */
const EntityRow = z.object({
  id: z.string(),
  type: z.string(),
  layerId: z.string(),
  data: z.string(),
});

const LayerRow = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  lineweight: z.number(),
  linetype: z.string(),
  on: z.boolean(),
  frozen: z.boolean(),
  locked: z.boolean(),
  plot: z.boolean(),
  /** Plot style assignment (spec.md §13.1b). Optional: older files have none. */
  plotStyle: z.string().optional(),
  /**
   * §7.1's layer TRANSPARENCY — 0 opaque, 1 invisible.
   *
   * ⚠⚠ **A LAYER is spelled out column by column while an ENTITY rides through
   * as JSON**, which is why `Entity.transparency` needed nothing here and this
   * did. Zod strips a key the schema does not name, so a field added to `Layer`
   * and not to this row is written by `serialize`, sits in the file, and
   * VANISHES on the next open — a round trip that loses what it carried.
   *
   * ⚠ No format bump, on `Entity.hidden`'s working: optional, absent means 0,
   * nothing computes on it, and an older build opening a file with it drops one
   * field rather than misreading anything. What such a build shows is a fully
   * opaque layer — which is what every build showed until today.
   */
  transparency: z.number().optional(),
  /**
   * §7.1's NESTED LAYERS — the layer this one hangs under.
   *
   * ⛔⛔ **Missing from this row until 2026-09-23**, so zod stripped it on every
   * open, from ANY store — a second loss stacked on the file format's (which
   * kept no layer field outside its nine columns until `layerExtras`). Found by
   * `layerFieldsSurvive.test.ts`, which enumerates `Layer` from its source so
   * that the next field added to it fails there instead of vanishing here.
   */
  parent: z.string().optional(),
  /**
   * The layer's MATERIAL — an id in the drawing's material table, absent for
   * the `Global` material every DWG carries (`Layer.material`).
   *
   * ⚠ No format bump, `transparency`'s working: optional and absent means the
   * default. It rides `layerExtras` in the file, beside the three above, so
   * both writers keep it with no edit of their own; an older build opening a
   * file with it drops one field and shows the layer at `Global` — what every
   * build showed until 0.6.6.
   */
  material: z.string().optional(),
});

/** A plot style table (spec.md §13.1b). */
const PlotStyleRow = z.object({
  name: z.string(),
  color: z.string().optional(),
  screening: z.number().optional(),
  lineweight: z.number().optional(),
  linetype: z.string().optional(),
  plot: z.boolean().optional(),
});

const NamedPlotStyleTableRow = z.object({
  name: z.string(),
  default: PlotStyleRow.optional(),
  // Lenient like every other row array: one unreadable STYLE should cost that
  // style, not the table it is in — and the table sits inside a lenient array
  // itself, so a strict one here turned a single bad row into a whole plot
  // configuration. Found by the sweep, not by hand.
  styles: lenientRows(PlotStyleRow),
});

/** One PEN of a colour-dependent table (added 2026-10-06). */
const ColorPenRow = z.object({
  aci: z.number().int().min(1).max(255),
  color: z.string().optional(),
  screening: z.number().optional(),
  lineweight: z.number().optional(),
  linetype: z.string().optional(),
  plot: z.boolean().optional(),
});

/**
 * A COLOUR-DEPENDENT pen table — the conventional `.ctb` (added 2026-10-06).
 *
 * ⚠⚠ **In the SAME array as the named tables, and WITHOUT a `styles` field —
 * both on purpose, and MEASURED against `git archive v0.6.5-beta`.** One array
 * because the two kinds share one namespace (a sheet names a table and gets
 * one). No `styles` because 0.6.5's row REQUIRES it: that build therefore
 * DROPS a colour table and SAYS so on OPEN ("1 plot style table could not be
 * read"), and plots any sheet naming it as drawn. Writing `styles: []` would
 * have made 0.6.5 read it SILENTLY as an empty named table — the same plot, and
 * the same loss on its next save, with nothing said. A loud loss beats a quiet
 * one.
 */
const ColorPenTableRow = z.object({
  kind: z.literal("color"),
  name: z.string(),
  description: z.string().optional(),
  // ⚠ Lenient for `styles`' reason: one unreadable pen costs that pen.
  pens: lenientRows(ColorPenRow),
});

/** Either kind. ⚠ The colour row FIRST: it is the one with a discriminant. */
const PlotStyleTableRow = z.union([ColorPenTableRow, NamedPlotStyleTableRow]);

/** One line FAMILY of a file-supplied hatch pattern definition. */
const PatternFamilyRow = z.object({
  angle: z.number(),
  /**
   * ⚠ Flat rather than `origin: { x, y }`: every other row in this schema is
   * flat, and a nested object costs a second shape for nothing.
   *
   * ⛔⛔ **RELATIVE TO THE FIRST FAMILY, NOT A WORLD POSITION** — measured by
   * -56 on the DXF side, and *"a reader who assumes world will reintroduce
   * this"*. DXF groups 43/44 are the absolute world coordinates of a pattern
   * line's base, so two placements of ONE pattern carry different numbers: the
   * two ANSI37 bases in `basement_v1.dxf` are 36.4 and 12.9 apart, and neither
   * is a whole multiple of the 0.125 spacing, so no lattice reduction merges
   * them. What a library entry actually carries is the offset BETWEEN
   * families — `AR-B816` is `0,0` and `0,4` — and that is what survives.
   *
   * ⚠ What is lost is the pattern's absolute phase, and **an instance cannot
   * tell us that anyway**: the reference application anchors it to the snap
   * base, which is not in the hatch record.
   */
  originX: z.number(),
  originY: z.number(),
  deltaX: z.number(),
  /** The perpendicular spacing. A family with zero here is no family. */
  deltaY: z.number(),
  dashes: z.array(z.number()),
});

/**
 * One hatch pattern a FILE supplied, carried by the drawing that uses it.
 *
 * ⛔⛔ **THE NUMBERS ARE IN THE DRAWING'S OWN UNITS**, not the shipped library's
 * millimetres. Those are two different unit spaces and `DrawingPattern` is a
 * separate type for exactly that reason — mixing them is the mechanism that
 * produced the 25.4x recorded in `patternUnits.test.ts`.
 *
 * ⚠ `families`, not `lines`: in the engine `lines` are the GENERATED infinite
 * lines, and reusing that word at the wire would name two different things.
 *
 * ⚠ **No `id`.** The other tables are `StyleTable`s keyed by id with a
 * guaranteed fallback; a hatch naming a missing pattern must fall through to a
 * solid fill instead, so this is name-keyed and may legitimately miss.
 */
const PatternRow = z.object({
  name: z.string(),
  /** The author's prose. May be empty. No catalogue key is possible for it. */
  description: z.string(),
  families: z.array(PatternFamilyRow),
});

const TextStyleRow = z.object({
  id: z.string(),
  name: z.string(),
  font: z.string(),
  height: z.number(),
  widthFactor: z.number(),
  obliqueAngle: z.number(),
  bold: z.boolean(),
  italic: z.boolean(),
  /**
   * ⚠ **Optional on the wire, `false` on read.** Every `.amdr` written before
   * 2026-09-11 has no underline, and a required field here would refuse those
   * files outright — the §13.1 failure this schema is lenient everywhere else to
   * avoid. Absent must mean exactly today's behaviour.
   */
  underline: z.boolean().optional(),
});

/**
 * A TABLE STYLE (spec.md §8.12) — three tiers, and nothing else.
 *
 * The tier is written out in full rather than referenced, because a `.amdr` is
 * read by builds that may not share this module's types and a row that means
 * anything has to say so on its face.
 */
const CellTierRow = z.object({
  textStyleId: z.string(),
  height: z.number(),
  hAlign: z.enum(["left", "center", "right"]),
  vAlign: z.enum(["baseline", "bottom", "middle", "top"]),
  marginX: z.number(),
  marginY: z.number(),
});

const TableStyleRow = z.object({
  id: z.string(),
  name: z.string(),
  title: CellTierRow,
  header: CellTierRow,
  data: CellTierRow,
});

/**
 * §8.1's units.
 *
 * ⚠⚠ **EVERY ENUM HERE CATCHES, and the reason is measured rather than
 * anticipated.** `units` is `.optional()` on the document — but *optional means
 * "may be absent", not "may be wrong"*, and zod fails the WHOLE parse on a
 * field that is present and unrecognised. Run against zod directly:
 *
 * ```
 * optional + absent          true
 * optional + a FUTURE value  FALSE   <- the entire document, not just units
 * catch    + a FUTURE value  true
 * ```
 *
 * ⚠⚠ **So a drawing saved by a build with one more length format did not open
 * here at all** — not "opened with default units", did not open. **That made
 * every future addition to any of these three enums a save-format change**, and
 * it was found by asking what it would cost to add `scientific`.
 *
 * ⚠ **This file already argued for this and this row missed it**: `source` two
 * hundred lines up carries *"`.catch(undefined)` rather than plain
 * `.optional()`, which is the lesson `workspace` above already paid for: an
 * optional field that is PRESENT but malformed fails the whole parse."* **The
 * rule is not new here; the application is.**
 *
 * ⚠ **PER FIELD rather than over the block**, so an unreadable format costs the
 * FORMAT and not the drafter's precision, denominator and base unit with it —
 * the same shape as `source` costing a reference its link and never its
 * geometry. Each falls back to `DEFAULT_UNITS`' own value, so an unreadable
 * field lands exactly where an absent one does.
 *
 * ⚠⚠ **A SUBSTITUTION NOTICE WAS CONSIDERED AND REFUSED (decided 2026-09-07),
 * and the reason is a POPULATION rather than a design.** Nobody outside the
 * project has seen this format — **there is no installed base, so a drawing
 * carrying a format this build does not know can only have been written by a
 * build that HAS it.** The older-build-opens-newer-file case cannot arise, and a
 * message for it would fire never. That is `mtextWrapped`'s shape exactly: a key
 * built for a defect one fact away from not existing.
 *
 * ⚠ **The remaining case is a CORRUPTED field, and it does not earn one
 * either** — *"this file's length format is one this build does not know"* would
 * be describing the wrong thing, and a drawing whose units block is damaged has
 * larger problems than which format its lengths print in. **Recorded so the next
 * reader sees a case considered rather than one missed.**
 *
 * ⚠⚠ **The catching itself is NOT insurance against that population and does not
 * fall with it.** A row is only as lenient as its strictest field, and three of
 * these six still threw the whole document away after the enums were fixed —
 * which is a defect in this loader whoever the drawings belong to.
 */
const UnitsRow = z.object({
  lengthType: z
    .enum(["scientific", "decimal", "architectural", "engineering", "fractional"])
    .catch("decimal"),
  // ⚠ The NUMBERS catch too, and they were found by measuring the fixed row
  // rather than by declaring the enums done: `decimalPlaces: "four"` still threw
  // the whole document away after the three enums were caught. **A row is only
  // as lenient as its strictest field**, and three of six were still strict.
  decimalPlaces: z.number().catch(4),
  fractionDenominator: z.number().catch(16),
  angleType: z.enum(["degrees", "dms", "radians", "grads", "surveyor"]).catch("degrees"),
  angleDecimalPlaces: z.number().catch(2),
  baseUnit: z
    .enum(["unitless", "inches", "feet", "millimeters", "centimeters", "meters"])
    .catch("inches"),
});

/**
 * Dimension styles are stored LOOSELY — every field optional, unknown fields
 * passed through by zod's default stripping being disabled here.
 *
 * §13.1 requires that a file written by a newer build survive a round trip
 * through an older one. A strict row would reject a style carrying a field this
 * build does not know about, which is precisely the forward-compatibility break
 * the spec forbids.
 */
const DimStyleRow = z
  .object({ id: z.string(), name: z.string() })
  .passthrough()
  // Widened on the way out: the DTO type must accept a full DimStyle, and zod's
  // inferred passthrough type is a bag of unknowns that does not.
  .transform((v) => v as unknown as Record<string, unknown>);

/**
 * A block definition row. Its entities are JSON-encoded for the same reason
 * model-space entities are: Rust treats the blob as opaque, so adding an entity
 * type touches TypeScript only (see the module note).
 */
/**
 * A coordinate frame: an origin, a construction-plane normal, and the bearing of
 * its X axis within that plane (spec.md §16.3, §16.1).
 *
 * The origin's `z` and the `normal` are both OPTIONAL, and both absences mean
 * the plan — so a file written before §16.1's entity plane existed loads with
 * every frame exactly where it was, and a drawing that never tilts writes no
 * field about tilting. `UcsState.load` is what fills them in.
 */
const UcsRow = z.object({
  name: z.string().nullable(),
  origin: z.object({ x: z.number(), y: z.number(), z: z.number().optional() }),
  normal: z.object({ x: z.number(), y: z.number(), z: z.number() }).optional(),
  angle: z.number(),
});

/**
 * A saved way of looking at the drawing (spec.md §16.4).
 *
 * The camera is in WORLD quantities — a target, a direction and how much is
 * visible — never the 2D pane's scale-and-pixel-offset, which would restore a
 * different view on a differently sized window. The UCS is embedded by VALUE for
 * the reason `namedView.ts` gives: a name can dangle, and a dangling frame
 * restores the camera while silently leaving the drafter typing in the wrong one.
 */
/**
 * The chrome half of a saved workspace — every flag OPTIONAL.
 *
 * `resolveChrome` merges whatever is here over the shipped defaults, so a file
 * written before a surface existed has no opinion about it rather than an
 * opinion of "off". Taking silence as off would mean every older drawing quietly
 * turned off each surface added after it was saved.
 */
const ChromeRow = z.object({
  menuBar: z.boolean().optional(),
  ribbon: z.boolean().optional(),
  toolbars: z.boolean().optional(),
  propertiesBar: z.boolean().optional(),
  activityBar: z.boolean().optional(),
});

const WorkspaceRow = z.object({
  layout: z.unknown().optional(),
  chrome: ChromeRow.optional(),
});

const NamedViewRow = z.object({
  name: z.string(),
  target: z.object({ x: z.number(), y: z.number(), z: z.number() }),
  halfHeight: z.number(),
  azimuth: z.number(),
  elevation: z.number(),
  visualStyle: z.string(),
  lightingPreset: z.string().optional().catch(undefined),
  ucs: UcsRow,
  space: z.string(),
});

/**
 * Where an xref's geometry came from (spec.md §7.5).
 *
 * On a BLOCK row rather than in a table of its own, because that is what an
 * xref IS here — a definition whose geometry came from elsewhere — and a
 * parallel table would be a second list to keep in step with the first.
 *
 * Optional, like every field added after the format existed: a file written
 * before xrefs simply has none, and every definition in it is a §7.4 block.
 *
 * **The GEOMETRY is written too**, in the row's `entities` like any other
 * definition's, and that is a decision rather than an oversight. A host that
 * stored only the path would be unopenable-in-effect the moment a reference was
 * missing or slow, and every open would block on the filesystem before anything
 * could be drawn. Cached, the drawing opens instantly showing what it looked
 * like when it was saved, and the reload that follows is an update rather than a
 * prerequisite.
 */
const XrefSourceRow = z.object({
  path: z.string(),
  mode: z.enum(["attach", "overlay"]),
  /**
   * ⚠⚠ **Persisted, and that is the whole point of it.** A flag that evaporated
   * on save would let the `.amdr` record Draft's defaulted `mode` **as though
   * the file had stated it** — the drafter opens a DWG, five references are
   * marked `overlay`, they save, and the guess has become data with nothing
   * anywhere saying so. See `XrefSource.modeDefaulted`.
   */
  modeDefaulted: z.boolean().optional(),
  status: z.enum(["loaded", "unresolved"]),
  problem: z.string().optional(),
  via: z.array(z.string()),
});

/**
 * One node of §17's graph.
 *
 * ⚠⚠ **`type` is any STRING and `params` any object, deliberately.** §17.8: *"a
 * version that does not understand a node type must round-trip it without
 * corrupting it."* A schema that validated `type` against this build's node set
 * would drop a node written by a newer one — and dropping is corruption, not
 * leniency. The row survives, the evaluator refuses to run a graph containing it
 * by name, and §17.8's stored entities mean the drawing still opens showing the
 * right geometry.
 */
const NodeRow = z.object({
  id: z.string(),
  type: z.string(),
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).catch({}),
  /**
   * §17.7's authored position. `.catch(undefined)` for the reason every optional
   * field here has it: a damaged coordinate costs the node its PLACE — the
   * editor lays it out by depth again — and never costs the drawing.
   */
  at: z.object({ x: z.number(), y: z.number() }).optional().catch(undefined),
  /** Optional AI edit-protection lock flag (`NodeInstance.locked`). */
  locked: z.boolean().optional().catch(undefined),
  /** Optional visual/locking group tag (`NodeInstance.group`). */
  group: z.string().optional().catch(undefined),
});

/** One wire. Both ends are plain strings for the reason `NodeRow.type` is. */
const WireRow = z.object({
  fromNode: z.string(),
  fromSocket: z.string(),
  toNode: z.string(),
  toSocket: z.string(),
});

/**
 * §7.5c's IMAGE DEFINITION — one file, however many placements name it.
 *
 * ⚠⚠ **Persisted, because a definition that does not survive a save is an image
 * with no path after a reload** — it would draw its placeholder forever and the
 * drafter would have no way to tell a missing file from a lost record.
 *
 * ⚠ `loaded` is NOT saved. It is a fact about this session's filesystem, not
 * about the drawing, and writing it would mean a file opened on a machine where
 * the picture is missing still claims it is there. It is recomputed on attach.
 */
const ImageDefRow = z.object({
  id: z.string(),
  path: z.string(),
  size: z.object({ width: z.number(), height: z.number() }),
});

/**
 * An imported MATERIAL (`material.ts`) — kept, not drawn.
 *
 * ⚠⚠ **ALL-OR-NOTHING PER MATERIAL, and counted.** The PBR block and the texture
 * list are strict INSIDE the row: a half-read material is a different material
 * — a PBR block silently dropped writes back as a plain one, a texture dropped
 * writes back as a surface without its map — and neither would say so. A
 * malformed row costs that one material, which `dropped.materials` names.
 */
const MaterialColorRow = z.object({ r: z.number(), g: z.number(), b: z.number(), a: z.number() });
const MaterialRow = z.object({
  id: z.string(),
  name: z.string(),
  diffuse: MaterialColorRow,
  ambient: MaterialColorRow,
  emission: MaterialColorRow,
  specular: MaterialColorRow,
  reflection: MaterialColorRow,
  transparent: MaterialColorRow,
  shine: z.number(),
  transparency: z.number(),
  reflectivity: z.number(),
  indexOfRefraction: z.number(),
  fresnelIndexOfRefraction: z.number(),
  fresnelReflections: z.boolean(),
  reflectionGlossiness: z.number(),
  refractionGlossiness: z.number(),
  disableLighting: z.boolean(),
  pbr: z
    .object({
      baseColor: MaterialColorRow,
      metallic: z.number(),
      roughness: z.number(),
      specular: z.number(),
      specularTint: z.number(),
      subsurface: z.number(),
      subsurfaceScatteringColor: MaterialColorRow,
      subsurfaceScatteringRadius: z.number(),
      anisotropic: z.number(),
      anisotropicRotation: z.number(),
      sheen: z.number(),
      sheenTint: z.number(),
      clearcoat: z.number(),
      clearcoatRoughness: z.number(),
      opacity: z.number(),
      opacityIor: z.number(),
      opacityRoughness: z.number(),
      emission: MaterialColorRow,
    })
    .optional(),
  textures: z.array(
    z.object({
      slot: z.enum(TEXTURE_SLOTS),
      path: z.string(),
      enabled: z.boolean(),
      repeat: z.object({ u: z.number(), v: z.number() }),
      offset: z.object({ u: z.number(), v: z.number() }),
      rotation: z.number(),
      /**
       * ⚠⚠ The DWG half (`docs/internal/MATERIALS_SCOPE.md` §8) — OPTIONAL, because a
       * material from 3DM has none, and LISTED, because zod STRIPS an unlisted
       * key: a field `material.ts` gained and this row forgot would read back
       * absent on every OPEN with nothing said. `satisfies Material[]` below
       * does not catch that direction — an optional field is satisfied by its
       * absence — so `dxfMaterials.test.ts` round-trips each one through here.
       * ⚠ Mutated 2026-10-02: dropping `blend`, `mapper`, `description`,
       * `channels` or `channelFlags` from this row fails its full trip, each.
       * (This named a test file that never existed.)
       */
      blend: z.number().optional(),
      mapper: z
        .object({
          projection: z.enum(["planar", "box", "cylinder", "sphere"]),
          tiling: z.enum(["tile", "crop", "clamp"]),
          autoTransform: z.number(),
          matrix: z.array(z.number()).length(16),
        })
        .optional(),
    }),
  ),
  description: z.string().optional(),
  channels: z
    .object({
      ambient: z.object({ fromObject: z.boolean(), factor: z.number() }),
      diffuse: z.object({ fromObject: z.boolean(), factor: z.number() }),
      specular: z.object({ fromObject: z.boolean(), factor: z.number() }),
    })
    .optional(),
  channelFlags: z.number().optional(),
  /**
   * Provenance (`material.ts`, `docs/internal/MATERIALS_SCOPE.md` §9). ⚠ `.catch(undefined)`,
   * NOT part of the all-or-nothing rule above: an unknown or damaged tag costs
   * the LABEL — the panel then says "not recorded" — and never the material,
   * which is complete without it. Absent in every file written before 0.6.5.
   */
  source: z.enum(MATERIAL_SOURCES).optional().catch(undefined),
  shaderGraph: z.custom<ShaderGraphDoc>((v) => isShaderGraphDoc(v)).optional().catch(undefined),
});

const ConstraintPointRefRow = z.discriminatedUnion("part", [
  z.object({
    entityId: z.string().min(1),
    part: z.enum(["start", "end", "center", "position"]),
  }),
  z.object({
    entityId: z.string().min(1),
    part: z.literal("vertex"),
    index: z.number().int().min(0),
  }),
]);

const ConstraintRow = z.discriminatedUnion("kind", [
  z.object({ id: z.string().min(1), kind: z.literal("coincident"), a: ConstraintPointRefRow, b: ConstraintPointRefRow }),
  z.object({ id: z.string().min(1), kind: z.literal("fix"), point: ConstraintPointRefRow, x: z.number(), y: z.number() }),
  z.object({ id: z.string().min(1), kind: z.literal("horizontal"), a: ConstraintPointRefRow, b: ConstraintPointRefRow }),
  z.object({ id: z.string().min(1), kind: z.literal("vertical"), a: ConstraintPointRefRow, b: ConstraintPointRefRow }),
  z.object({ id: z.string().min(1), kind: z.literal("parallel"), lineA: z.string().min(1), lineB: z.string().min(1) }),
  z.object({ id: z.string().min(1), kind: z.literal("perpendicular"), lineA: z.string().min(1), lineB: z.string().min(1) }),
  z.object({ id: z.string().min(1), kind: z.literal("collinear"), point: ConstraintPointRefRow, line: z.string().min(1) }),
  z.object({ id: z.string().min(1), kind: z.literal("equal"), a: z.string().min(1), b: z.string().min(1) }),
  z.object({ id: z.string().min(1), kind: z.literal("concentric"), a: z.string().min(1), b: z.string().min(1) }),
  z.object({ id: z.string().min(1), kind: z.literal("midpoint"), point: ConstraintPointRefRow, a: ConstraintPointRefRow, b: ConstraintPointRefRow }),
  z.object({ id: z.string().min(1), kind: z.literal("tangent"), a: z.string().min(1), b: z.string().min(1) }),
  z.object({ id: z.string().min(1), kind: z.literal("symmetric"), a: ConstraintPointRefRow, b: ConstraintPointRefRow, axisLine: z.string().min(1) }),
  z.object({ id: z.string().min(1), kind: z.literal("distance"), a: ConstraintPointRefRow, b: ConstraintPointRefRow, value: z.number(), parameterId: z.string().min(1).optional() }),
  z.object({ id: z.string().min(1), kind: z.literal("dx"), a: ConstraintPointRefRow, b: ConstraintPointRefRow, value: z.number(), parameterId: z.string().min(1).optional() }),
  z.object({ id: z.string().min(1), kind: z.literal("dy"), a: ConstraintPointRefRow, b: ConstraintPointRefRow, value: z.number(), parameterId: z.string().min(1).optional() }),
  z.object({ id: z.string().min(1), kind: z.literal("angle"), lineA: z.string().min(1), lineB: z.string().min(1), value: z.number(), parameterId: z.string().min(1).optional() }),
  z.object({ id: z.string().min(1), kind: z.literal("radius"), entityId: z.string().min(1), value: z.number(), parameterId: z.string().min(1).optional() }),
]);

const AssocViewSpecRow = z.object({
  kind: z.enum(["base", "section", "detail"]),
  view: z.object({ azimuth: z.number(), elevation: z.number() }),
  scale: z.number(),
  curvedHlr: z.boolean().optional(),
  sectionPlane: z
    .object({
      normal: z.object({ x: z.number(), y: z.number(), z: z.number() }),
      offset: z.number(),
    })
    .optional(),
  detail: z
    .object({
      center: z.object({ x: z.number(), y: z.number() }),
      radius: z.number(),
    })
    .optional(),
});

const BlockRow = z.object({
  id: z.string(),
  name: z.string(),
  basePoint: z.object({ x: z.number(), y: z.number() }),
  entities: z.string(),
  // `.catch(undefined)` rather than plain `.optional()`, which is the lesson
  // `workspace` above already paid for: an optional field that is PRESENT but
  // malformed fails the whole parse. A damaged source record must cost the
  // reference's LINK — it becomes an ordinary block holding the geometry it was
  // saved with — and never the drawing.
  source: XrefSourceRow.optional().catch(undefined),
  /**
   * §17.6's COMPONENT graph, as its own node and wire rows.
   *
   * ⚠ The SAME row shapes the drawing's own graph uses, deliberately: a
   * component's graph is not a different kind of graph, and two schemas for one
   * structure is how the two would come to disagree about an unknown node type.
   * `.catch(undefined)` for the reason `source` gives — a damaged graph costs
   * the definition its component-ness, leaving an ordinary block holding the
   * geometry it was saved with, and never costs the drawing.
   */
  nodes: z.array(NodeRow).optional().catch(undefined),
  wires: z.array(WireRow).optional().catch(undefined),
  params: z
    .record(z.string(), z.union([z.number(), z.string(), z.boolean()]))
    .optional()
    .catch(undefined),
  /**
   * `.amsys` §3.1's presentation of each declared parameter — `name`, `visible`,
   * `range`. See `BlockDefinition.paramSchema`.
   *
   * ⚠⚠ **Lenient PER ENTRY, and per field inside one.** A damaged entry costs
   * that parameter its presentation — it falls back to the owner's default rule,
   * numbers shown and the rest hidden — and never costs its neighbours, the
   * definition or the drawing. A whole-map `.catch` would have let one bad
   * range un-name every parameter of the component.
   */
  paramSchema: z
    .record(
      z.string(),
      z
        .object({
          name: z.string().optional().catch(undefined),
          visible: z.boolean().optional().catch(undefined),
          range: z
            .object({
              min: z.number().optional().catch(undefined),
              max: z.number().optional().catch(undefined),
            })
            .optional()
            .catch(undefined),
          // ⚠ ANY string, not the kinds this build honours: a newer build's
          // `area` is kept through a save and ignored where it is read — see
          // `ParamSchema.kind`. An enum here would drop it on the next SAVE.
          kind: z.string().optional().catch(undefined),
          // `.amsys` §3.1's formula, stored by parameter ID. ⚠ Not parsed
          // here: one that does not parse or names nothing is KEPT and held at
          // its default where it is read, and COMPPARAM says why.
          formula: z.string().optional().catch(undefined),
        })
        .catch({}),
    )
    .optional()
    .catch(undefined),
  /**
   * §17.6's NAMED CONFIGURATIONS. `.catch(undefined)` for the reason `source`
   * gives: a damaged list costs the definition its states — every instance then
   * falls back to the declared defaults and KEEPS its name, so putting the file
   * right puts them all back — and never costs the drawing.
   */
  /** §7.4's alignment. A damaged flag costs the behaviour, never the drawing. */
  aligns: z.boolean().optional().catch(undefined),
  /**
   * `.amsys` §3.1's AUTHORED list — see `BlockDefinition.explicitParams`. A
   * damaged flag reads as ABSENT, which is the derived rule every component
   * had before the flag existed: the next BCLOSE declares every node input
   * again, and nothing already declared is lost.
   */
  explicitParams: z.boolean().optional().catch(undefined),
  constraints: lenientRows(ConstraintRow).optional().catch(undefined),
  assocView: AssocViewSpecRow.optional().catch(undefined),
  states: z
    .array(
      z.object({
        name: z.string(),
        params: z
          .record(z.string(), z.union([z.number(), z.string(), z.boolean()]))
          .catch({}),
      }),
    )
    .optional()
    .catch(undefined),
});

/**
 * §13.1a's named PAGE SETUP (added 2026-08-12) — every answer the plot dialog
 * asks for, under one name.
 *
 * ⚠ **The PAPER is a NAME**, because the papers on offer are the application's
 * own list: a stored `12 × 9` would silently stop meaning ARCH-A the day that
 * list was spelled differently, while a name that no longer resolves is
 * something the dialog can say out loud.
 *
 * ⚠ `areaId` is whatever region the host offered — "extents", "sheet", a picked
 * window. The shared dialog never interprets it and neither does this.
 */
const ScaleModeRow = z.union([
  z.object({ kind: z.literal("actual") }),
  z.object({ kind: z.literal("fit") }),
  z.object({ kind: z.literal("custom"), factor: z.number() }),
]);

/** ⚠ The five answers, shared by a NAMED setup and a sheet's own. */
const PlotSettingsRow = {
  /**
   * ⚠⚠ Whether the paper name is what the SHEET is, or what to plot ONTO.
   *
   * `.catch("plot")` rather than required: the safe reading of a damaged or
   * older row is the one that does not re-size the drawing. A setup read as a
   * check plot prints something; one read as a re-sheeting changes the drawing.
   */
  paperIs: z.enum(["sheet", "plot"]).catch("plot"),
  paperName: z.string().optional(),
  scaleMode: ScaleModeRow,
  areaId: z.string(),
  monochrome: z.boolean(),
  /**
   * WHERE ON THE PAPER the plot sits (added 2026-08-12 — the conventional Plot offset).
   *
   * ⚠ **Optional, and absent means CENTRED**, which is what every setup written
   * before this field existed meant and still has to mean. A required row would
   * make every older `.amdr` fail to open for the sake of a default.
   *
   * ⚠ `.catch` on the numbers: a damaged offset falls back to the placement
   * that cannot crop anything, on the same rule `paperIs` states above — the
   * safe reading of a broken row is the one that does not quietly lose ink.
   */
  placement: z
    .object({
      centered: z.boolean().catch(true),
      offsetX: z.number().catch(0),
      offsetY: z.number().catch(0),
    })
    .optional()
    .catch(undefined),
  /**
   * ⚠ Optional, and absent means FALSE — plot lineweights at their true width.
   * A lineweight is the one quantity on a drawing that means something
   * absolute, so the reading a missing field gets is the one that leaves them
   * alone.
   */
  scaleLineweights: z.boolean().optional().catch(undefined),
  /**
   * The picked WINDOW's rectangle in PAPER units (added 2026-08-12).
   *
   * ⚠ Optional, and absent means no rectangle was stored — the behaviour every
   * setup written before this field had, where a set falls back to the whole
   * sheet and `plotSet` names the sheet it could not reproduce.
   *
   * ⚠ `.catch(undefined)` on the whole object rather than per-number, and the
   * difference matters here: a HALF-read rectangle is a crop nobody drew, which
   * would plot a wrong region of the page with no warning. A missing one plots
   * the whole sheet and says so. Falling back to the loud case is the same rule
   * `paperIs` and `placement` state above.
   */
  window: z
    .object({
      minX: z.number(),
      minY: z.number(),
      maxX: z.number(),
      maxY: z.number(),
    })
    .optional()
    .catch(undefined),
  /**
   * §13.1a's PLOT STAMP (added 2026-08-14) — `PlotStamp`, every field of it.
   *
   * ⛔⛔ **Missing from this row until 2026-09-24**, so zod stripped it on every
   * OPEN, from either writer, although the file held it: a "check print" setup
   * came back with no stamp and the next SAVE made that permanent. Added
   * ADDITIVELY (decided: fix it now, in 0.6.4) — a file without it opens exactly
   * as before, as no stamp.
   *
   * ⚠ Per-field `.catch(undefined)`: a stamp is ink laid over a placed sheet and
   * never moves the plot (`plotStamp.ts`), so a damaged field costs only itself
   * and reads as its default — OFF — rather than taking the rest of the stamp.
   * ⚠ Ten fields named one by one, like every row here: a field added to
   * `PlotStamp` and not to this is stripped again, and `populated()` sets all
   * ten so the deep compare in `openCarriesEveryField.test.ts` says which.
   */
  stamp: z
    .object({
      enabled: z.boolean().optional().catch(undefined),
      drawingName: z.boolean().optional().catch(undefined),
      layoutName: z.boolean().optional().catch(undefined),
      date: z.boolean().optional().catch(undefined),
      login: z.boolean().optional().catch(undefined),
      paperSize: z.boolean().optional().catch(undefined),
      plotScale: z.boolean().optional().catch(undefined),
      corner: z
        .enum(["bottom-left", "bottom-right", "top-left", "top-right"])
        .optional()
        .catch(undefined),
      height: z.number().optional().catch(undefined),
      margin: z.number().optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  /**
   * PLOT-SETTINGS PRESETS (added 2026-10-06): the answers a page setup gained
   * when it became a preset. ⚠ Every one OPTIONAL with `.catch(undefined)`, and
   * absent reads as what a setup meant before it existed — so every older file
   * opens unchanged, and a damaged field costs only itself.
   *
   * ⚠⚠ **0.6.5 strips all of them on OPEN, measured** (`git archive
   * v0.6.5-beta`): its row names none, and zod drops what a row does not name.
   * It KEEPS the setup — `monochrome` is still written, required there — and a
   * GREY setup plots black there because `withInk` writes `monochrome: true`.
   * A re-save in 0.6.5 then writes the setup without them.
   */
  ink: z.enum(["color", "gray", "mono"]).optional().catch(undefined),
  lineweights: z.boolean().optional().catch(undefined),
  printer: z.string().optional().catch(undefined),
  copies: z.number().int().min(1).optional().catch(undefined),
  tray: z.string().optional().catch(undefined),
  /**
   * ⚠ Whole-object `.catch(undefined)`, `window`'s rule: a HALF-read margin is a
   * crop nobody set, which would clip a plot with no warning. A missing one
   * prints the whole sheet.
   */
  margins: z
    .object({
      top: z.number().min(0),
      right: z.number().min(0),
      bottom: z.number().min(0),
      left: z.number().min(0),
    })
    .optional()
    .catch(undefined),
  /** ⚠ The EMPTY string is "none on purpose" — see `NO_PEN_TABLE`. */
  penTable: z.string().optional().catch(undefined),
};

/**
 * One sheet's plot settings as a FILE holds them — exported for PUBLISH's list
 * file (`publishList.ts`), whose "this preset for all" carries a copy.
 *
 * ⚠ The SAME rows a `.amdr` reads, so a preset copied into a list and read back
 * is held to exactly the rules it was held to inside the drawing — a second
 * schema would be a second answer to "what is a valid plot setting".
 */
export const PlotSettingsWire = z.object(PlotSettingsRow);

const PageSetupRow = z.object({
  name: z.string(),
  ...PlotSettingsRow,
  /**
   * The drawing's DEFAULT preset (added 2026-10-06). ⚠ Written only when
   * true; absent is "not the default", which every older setup is.
   */
  default: z.boolean().optional().catch(undefined),
});

/**
 * A layout row. Its entities are JSON-encoded like model space's, and for the
 * same reason: Rust treats the blob as opaque, so an entity type is a
 * TypeScript-only change.
 */
const LayoutRow = z.object({
  id: z.string(),
  name: z.string(),
  paper: z.object({ width: z.number(), height: z.number() }),
  /** Name of the plot style table this sheet plots through (spec.md §13.1b). */
  plotStyleTable: z.string().optional(),
  /**
   * Which named page setup this sheet issues under.
   *
   * ⚠ A NAME rather than a copy: changing "Issue set" has to change every sheet
   * that issues under it, and forty copies is thirty-nine chances to miss one.
   */
  pageSetup: z.string().optional(),
  /**
   * This sheet's OWN plot settings — the conventional "Apply to Layout".
   *
   * ⚠ These win over `pageSetup`, which is what "apply" means; see `Layout`.
   * ⚠ `.catch(undefined)` rather than plain optional: a damaged record must
   * cost this sheet its remembered settings, never the SHEET — its paper size,
   * its viewports and every object on it live in the same row.
   */
  settings: z.object(PlotSettingsRow).optional().catch(undefined),
  // Lenient, and this is the row that mattered most: a sheet's entity list is
  // INSIDE the layout row, so one malformed annotation used to cost the whole
  // SHEET — its paper size, its viewports and every other object on it.
  entities: lenientRows(EntityRow),
});

/**
 * ⛔⛔ **The `.amsys` RECORD** (*System Definition Spec* §2.2) — what makes a
 * drawing a system definition. See `engine/system/systemDefinition.ts`.
 *
 * ⚠⚠ **`.passthrough()` on every row, which nothing else in this file does, and
 * that is the spec's opacity rule applied to the reader.** Most of this record
 * is §4's, §5's and §7's, none of which is built — and §1 says Draft stores
 * `host`, `role` and `view_kind` and never interprets them. A row written by a
 * build (or by Build) that models more than this one must come back out of a
 * Draft save WHOLE, so unknown fields are carried rather than stripped. Zod's
 * default is to strip, which here would be data loss on every save.
 *
 * ⚠ **Lenient per row and per field, for §13.1's reason**: a bad parameter costs
 * that parameter, a bad meta field costs that field, and `describeDropped` says
 * which. ⚠ **What cannot be salvaged is the record's own `id`** — it is the
 * system's identity (§2.3, §7), and a record without one is reported as lost and
 * the file opens as a plain drawing that does NOT own its path, so nothing is
 * overwritten under a guessed identity.
 *
 * ⚠ §2.3's ids are REQUIRED where §2.3 requires them — parameters, reference
 * planes, representations — and on `nested[]`, which references by id. Lines and
 * dimensions are kept as written: the spec names no id for them.
 */
const SystemParameterRow = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    kind: z.string(),
    scope: z.string(),
    default: z.union([z.number(), z.string(), z.boolean()]),
    range: z
      .object({ min: z.number().optional(), max: z.number().optional() })
      .passthrough()
      .optional()
      .catch(undefined),
    formula: z.string().optional().catch(undefined),
    role: z.string().optional().catch(undefined),
    visible: z.boolean().optional().catch(undefined),
  })
  .passthrough();
const SystemIdRow = z.object({ id: z.string().min(1) }).passthrough();
const SystemOpaqueRow = z.object({}).passthrough();
const SystemRepresentationRow = z.object({ id: z.string().min(1), view_kind: z.string() }).passthrough();
const SystemNestedRow = z.object({ id: z.string().min(1), version: z.number() }).passthrough();
/**
 * ⚠ Each meta field CATCHES to its default rather than costing the record —
 * and `systemFromRow` compares against the raw file so a field that caught is
 * REPORTED rather than silently reset.
 */
const SystemMetaRow = z
  .object({
    name: z.string().catch(""),
    category: z.string().catch(""),
    version: z.number().catch(1),
    author: z.string().catch(""),
    description: z.string().catch(""),
  })
  .passthrough();
/** The record's arrays, by their §2.2 names — `framework`'s three are nested. */
const SYSTEM_TABLES = ["parameters", "nested", "representations"] as const;
const FRAMEWORK_TABLES = ["reference_planes", "reference_lines", "dimensions"] as const;
const SystemRecordRow = z
  .object({
    id: z.string().min(1),
    meta: SystemMetaRow.catch({ name: "", category: "", version: 1, author: "", description: "" }),
    parameters: lenientRows(SystemParameterRow).catch([]),
    framework: z
      .object({
        reference_planes: lenientRows(SystemIdRow).catch([]),
        reference_lines: lenientRows(SystemOpaqueRow).catch([]),
        dimensions: lenientRows(SystemOpaqueRow).catch([]),
      })
      .passthrough()
      .catch({ reference_planes: [], reference_lines: [], dimensions: [] }),
    nested: lenientRows(SystemNestedRow).catch([]),
    host: z.record(z.string(), z.unknown()).nullable().catch(null),
    representations: lenientRows(SystemRepresentationRow).catch([]),
  })
  .passthrough();

const DocumentDto = z.object({
  version: z.number(),
  name: z.string(),
  /** Handle high-water mark — see Drawing.restoreHandles. */
  handleSeq: z.number(),
  /**
   * §18.2's AUTHOR TAG — the prefix this drawing puts on the ids it mints.
   *
   * ⚠⚠ **It was granted, applied in memory, and never written down**, so every
   * reopen returned a shared drawing to UNSCOPED ids and the next thing drawn was a
   * bare `7`. Two drafters who both reopened then minted the same handles for
   * different entities, and a merge keyed on the id silently kept one — measured
   * live with two real drawings: six lines drawn, four in each afterwards.
   *
   * ⚠ **The server already keeps its half.** `draft.ts` persists an identity→tag map
   * precisely so *"a drafter who rejoins tomorrow gets the tag they minted
   * yesterday's ids under"*; the client threw its half away every save.
   *
   * ⚠ **Optional and lenient**, like every field added after the format shipped: a
   * `.amdr` written before this reads as absent, which `deserialize` then tries to
   * INFER from the ids rather than treating as "unscoped".
   */
  author: z.string().optional().catch(undefined),
  activeLayerId: z.string(),
  /**
   * ⛔⛔ **§16.8's ELEV and §7.1's CECOLOR / CELTYPE / CELWEIGHT — the drawing
   * state that decides what the NEXT command makes.**
   *
   * ⚠⚠ **`drawing.ts` has said *"it belongs in the file"* about these since they
   * were written, and until 2026-09-10 the writer ignored every one of them** —
   * a drafter's current elevation, thickness and colour did not survive a save.
   * Claimed before it was built, five times over; **true from here.**
   *
   * ⚠ They sit FLAT rather than under a `current` object because `activeLayerId`
   * directly above is the seventh member of this family and is already flat.
   * *Grouping six and leaving the seventh outside would split one family across
   * two shapes.*
   *
   * ⛔ Written only when they DIFFER from the default, so a drawing that never
   * touches them is byte-unchanged in every file it writes — which is what the
   * docblock beside them in `drawing.ts` has always promised.
   *
   * ⚠ Lenient like `author`: a malformed value reads as absent and the default
   * applies. §13.1 — one bad field must not refuse a drawing.
   */
  currentElevation: z.number().optional().catch(undefined),
  currentThickness: z.number().optional().catch(undefined),
  currentColor: z.string().optional().catch(undefined),
  currentLinetype: z.string().optional().catch(undefined),
  /**
   * ⛔⛔ **A UNION, and it is the only one of the three that needs one.**
   *
   * `Inherited<number>` is `number | "ByLayer" | "ByBlock"`, so the DEFAULT
   * value of this field is a STRING and a plain `z.number()` would reject it.
   * ⚠ Colour and linetype are unaffected because `"ByLayer"` is a legal string —
   * **two of three look identical and only one is a problem**, which is what
   * makes this easy to miss.
   *
   * ⚠⚠ **There was no existing encoding to copy, and that is worth saying so the
   * next person does not repeat the search.** Layer rows hold CONCRETE values;
   * entity appearance hides inside `EntityRow.data`, a `z.string()` holding JSON,
   * so the schema never sees it. **No schema-validated field in this document has
   * carried a ByLayer-shaped value before this one.**
   */
  currentLineweight: z
    .union([z.number(), z.literal("ByLayer"), z.literal("ByBlock")])
    .optional()
    .catch(undefined),
  /**
   * §11.6c's CPLOTSTYLE — the plot style NAME new objects take. Absent is
   * ByLayer, which is what every file before 2026-10-07 means.
   */
  currentPlotStyle: z.string().optional().catch(undefined),
  /** `HATCH`'s defaults — the three things it prompts for. See `CurrentHatch`. */
  currentHatch: z
    .object({
      patternName: z.string(),
      patternScale: z.number(),
      islandMode: z.string(),
    })
    .optional()
    .catch(undefined),
  /**
   * What the next TEXT and DIM are MADE with. See `CurrentTextStyle`.
   *
   * ⚠ `hAlign`/`vAlign` are `z.string()` rather than enums for `currentHatch`'s
   * reason: an unknown alignment from a newer build must cost that field, not
   * the drawing. They are narrowed on read.
   */
  currentTextStyle: z
    .object({
      styleId: z.string(),
      height: z.number(),
      hAlign: z.string(),
      vAlign: z.string(),
      bold: z.boolean(),
      italic: z.boolean(),
      underline: z.boolean(),
      // fix/109: what the bar set for the next text; absent is "by style".
      // ⚠ Each one lenient on its own: a bad value costs that field only.
      font: z.string().optional().catch(undefined),
      widthFactor: z.number().positive().optional().catch(undefined),
      oblique: z.number().optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  currentDimStyle: z
    .object({
      styleId: z.string(),
      // fix/109: the bar's overrides for the next dimension. A PASSTHROUGH bag,
      // as a dimension's own overrides and `DimStyleRow` are: a key a newer
      // build wrote must survive this one.
      overrides: z.record(z.string(), z.unknown()).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  // ⚠ **LENIENT, and this was the worst thing the sweep found.** It was a plain
  // `z.array`, so ONE malformed layer refused the ENTIRE drawing — the exact
  // failure §13.1 forbids, in the one table every entity resolves through. The
  // work that made views, sheets, plot style tables and coordinate systems
  // lenient never reached it, because nothing had ever handed it a bad row.
  layers: lenientRows(LayerRow),
  /**
   * Optional so a file written before text existed still loads — the reader
   * substitutes the built-in Standard style. Refusing those files would be a
   * backward-compatibility break for a field that has a sane default.
   */
  textStyles: lenientRows(TextStyleRow).optional().catch(undefined),
  /**
   * §7.6's file-supplied hatch patterns. Optional for every other table's
   * reason: a drawing written before this existed carries none, and requiring
   * it would refuse every `.amdr` on disk today.
   *
   * ⛔⛔ **THE POINT OF PERSISTING THEM AT ALL**: a hatch stores only
   * `patternName`, so importing `office.pat`, hatching a wall with `AR-B816`,
   * saving and reopening would leave Draft having never heard of the name — a
   * solid black blob, which is the 66.6%-of-329-hatches defect
   * `hatchPatternLoss.ts` records, reintroduced through a new door and worse,
   * because the drafter chose the pattern inside Draft and watched it work.
   */
  /**
   * ⛔⛔ **`.catch(undefined)` AND NOT A BARE `.optional()`, for the reason the
   * `units` row above already records.** `lenientRows` makes every ROW
   * survivable; it does nothing for a field that is not an ARRAY at all.
   * Measured here: `patterns: "patterns"` threw the entire document away, with
   * every row schema catching correctly. **A row catching cannot save a field
   * that is not a list**, exactly as a field catching cannot save a row that is
   * not an object.
   */
  patterns: lenientRows(PatternRow).optional().catch(undefined),
  /**
   * Display units travel WITH the drawing (§8.1). Geometry stays unit-agnostic —
   * this changes not one coordinate — but a drawing authored in feet and inches
   * has to reopen reading feet and inches, or every prompt and readout lies about
   * what the numbers mean. Optional for the same backward-compatibility reason as
   * `textStyles`.
   */
  /**
   * ⚠⚠ **`.catch(undefined)`, not bare `.optional()` — the row itself, as well
   * as every field in it.** Measured: `units: "metric"` and `units: null` threw
   * the whole document away even after all six fields caught, because a field
   * catching cannot save a row that is not an object. **The fields protect a
   * drawing from a newer BUILD; this protects it from a damaged FILE**, and
   * `describeDropped` tells the drafter which happened.
   */
  units: UnitsRow.optional().catch(undefined),
  dimStyles: lenientRows(DimStyleRow).optional().catch(undefined),
  /**
   * §8.12's table styles. Optional for the same backward-compatibility reason
   * `textStyles` is: a file written before tables existed has no table to style,
   * and opens with the seeded default.
   */
  tableStyles: lenientRows(TableStyleRow).optional().catch(undefined),
  blocks: lenientRows(BlockRow).optional().catch(undefined),
  /**
   * §7.5c's image definitions. Optional for every other table's reason: a
   * drawing written before images existed has none and its file is unchanged.
   *
   * ⚠⚠ **NO SCHEMA BUMP — and as of 2026-09-07 the ORIGINAL REASON IS VOID.**
   * It argued that an older build meets an unknown table, ignores it, and draws
   * each image's placeholder rather than MISREADING anything. **It has since been
   * confirmed that nothing saved in this format exists outside the development
   * machine**, so there is no older build and no older file to reason about.
   *
   * ⚠ The conclusion survives its premise, which is why the code is unchanged:
   * a bump exists to stop an old build misreading a new file, and it would now
   * be protecting nobody. **But the argument above was load-bearing when it was
   * written and is not any more**, and a comment whose reason has expired is the
   * defect this file has been finding all day — so it says so rather than
   * reading as though it still applied.
   *
   * ⚠⚠ **The table stays OPTIONAL on its own merits, not for compatibility**:
   * a drawing with no images should write no image table, exactly as it writes
   * no block table when it has no blocks.
   */
  imageDefs: lenientRows(ImageDefRow).optional().catch(undefined),
  /**
   * The MATERIAL TABLE (`material.ts`, `docs/internal/MATERIALS_SCOPE.md` §6) — kept, not drawn.
   *
   * ⚠ Written only when there IS one, like `patterns`: a drawing with no
   * materials is byte-identical to what it was, so every template's canonical
   * hash is unchanged. Lenient per row, and `.catch` on the field, for the
   * reason every table above states.
   *
   * ⚠⚠ **Rides the desktop `doc` blob — CHECKED against `commands/mod.rs`**:
   * `amdr_write` moves only `layers` and `entities` into tables and keeps every
   * other key whole. The entity's `material` reference needs nothing either: an
   * entity is `JSON.stringify`'d entire into `EntityRow.data`. A LAYER's material
   * (`Layer.material`, 0.6.6) needs nothing either, though the Rust `layer` table
   * is a column list: it rides `layerExtras`, which the Rust keeps for every
   * non-column layer field (`docs/internal/MATERIALS_SCOPE.md` §10.1). *(Until 2026-10-20 this
   * said a layer-level material would NOT survive and that layers did not carry
   * one — written before 0.6.6 gave them one, and never re-checked.)*
   */
  materials: lenientRows(MaterialRow).optional().catch(undefined),
  /**
   * §17's node graph. Optional for the backward-compatibility reason every table
   * here is: a drawing written before nodes existed has none, and its file is
   * byte-identical to what it was.
   */
  nodes: lenientRows(NodeRow).optional().catch(undefined),
  wires: lenientRows(WireRow).optional().catch(undefined),
  constraints: lenientRows(ConstraintRow).optional().catch(undefined),
  assocView: AssocViewSpecRow.optional().catch(undefined),
  layouts: lenientRows(LayoutRow).optional().catch(undefined),
  /**
   * Plot style tables (spec.md §13.1b). Optional for the same
   * backward-compatibility reason as `textStyles`: a file written before they
   * existed simply plots as the drawing looks, which is the documented default.
   */
  plotStyleTables: lenientRows(PlotStyleTableRow).optional().catch(undefined),
  /**
   * The drawing's DEFAULT pen table, by name (added 2026-10-06). Optional like
   * every field added after the format existed, and absent means none — what
   * every older drawing had. ⚠ 0.6.5 strips it on OPEN (measured), so a re-save
   * there loses the default and keeps every table.
   */
  defaultPlotStyleTable: z.string().optional().catch(undefined),
  /**
   * §13.1a's named PAGE SETUPS. Optional like every field added after the
   * format existed, and LENIENT for the reason the layer table is: one
   * malformed setup must cost that setup, never the drawing.
   */
  pageSetups: lenientRows(PageSetupRow).optional().catch(undefined),
  /** Which space was current when the drawing was saved (spec.md §9). */
  activeSpace: z.string().optional(),
  /**
   * The current annotation scale (spec.md §8.8's CANNOSCALE), paper units per
   * model unit. Optional like every field added after the format existed: a file
   * without one opens at 1:1, which is what a drawing with no annotative objects
   * has always been.
   */
  annotationScale: z.number().optional(),
  /**
   * §7.2's LTSCALE — the multiplier on every linetype's dash pattern.
   *
   * ⚠ **In the FILE because a dash pattern is stated in the drawing's own
   * units**, so the multiplier that makes it readable is a fact about this
   * drawing and not about the drafter. Held in settings it was one value across
   * every file opened, which drew a metric part's hidden edges with an
   * architectural plan's 48.
   *
   * Optional like every field added after the format existed: a file without one
   * opens at 1, which is exactly what those files were drawn with.
   */
  ltscale: z.number().optional(),
  /**
   * The multiplier putting the shipped pattern table into this drawing's space.
   *
   * ⚠⚠ **Absent does NOT mean 1 here, unlike every other optional scale** — it
   * means *"nobody had computed this yet"*, and the reader DERIVES it from this
   * file's own persisted `units`. That is the silent migration decided on: every drawing
   * written before today was rendering its hatches 25.4x too coarse if it was
   * measured in inches, and defaulting to 1 would preserve the defect forever
   * in exactly the files that have it.
   *
   * ⚠ Safe to migrate silently because the compensating value a drafter would
   * have had to type is 0.0394 and the properties bar's smallest offer is 0.25 —
   * **the UI could not express the workaround**, so almost nobody can have
   * applied one. That measurement is why this is a migration and not a risk.
   */
  patternUnitScale: z.number().optional(),
  /**
   * HPGAPTOL (§7.6), HPXLINE (§5.9) and ANNOALLVISIBLE (§8.8) — three settings
   * whose own docblocks in `drawing.ts` call them DRAWING state, because each
   * changes what a sheet PLOTS as: the first two what a hatch resolves to, the
   * third which annotative objects are there at all.
   *
   * ⛔⛔ **Before 2026-09-23 none of the three was in the file**, so every SAVE
   * dropped them and every OPEN came back at the defaults with nothing said — a
   * hatch that closed across a 0.5 gap reopened unable to find its boundary.
   * `openCarriesEveryField.test.ts` had them pinned as "not in the file at all".
   *
   * ⚠ Written only when they DIFFER from the default, like the current-* family
   * above, so a drawing that never touched them writes the same bytes it always
   * did, and a file written before them opens exactly as it always has.
   *
   * ⚠ Lenient like `author`: a malformed value reads as absent and the default
   * applies — and a negative tolerance is refused by the setter, not the schema,
   * so there is one rule for what a gap tolerance may be and it lives in one place.
   */
  gapTolerance: z.number().optional().catch(undefined),
  hatchConstruction: z.boolean().optional().catch(undefined),
  annoAllVisible: z.boolean().optional().catch(undefined),
  /**
   * §2.3's GRID LIMITS — the rectangle the visual grid is confined to, in WORLD
   * coordinates, and whether it is in force.
   *
   * Optional like every field added after the format existed, so a file written
   * before this loads with no limits and an infinite grid — which is both the
   * default and what those files have always shown.
   *
   * ⚠ **Saved at all because it is a property of the DRAWING and not of the
   * drafter.** Grid spacing, snap spacing and the isometric style are settings
   * and are deliberately not in this file; a limits rectangle is two points in
   * this drawing's coordinates, and re-picking the site boundary on every open
   * would make the feature not worth having.
   *
   * ⚠ Strict rather than lenient, and it costs only itself: there is no honest
   * per-field salvage for half a rectangle — a boundary with a plausible x and a
   * missing y is not a smaller boundary, it is an unknown one — and a drawing
   * whose limits will not parse should open with the infinite grid it had before
   * limits existed rather than refuse to open at all.
   */
  gridLimits: z
    .object({
      minX: z.number(),
      minY: z.number(),
      maxX: z.number(),
      maxY: z.number(),
      on: z.boolean(),
    })
    .optional()
    .catch(undefined),
  /**
   * **The 2D view the drawing was saved with** (added 2026-10-02: reopen the
   * saved view) — a window in WORLD units on the space named, `SavedView`.
   *
   * Optional like every field added after the format existed, and written only
   * when there IS one, so a drawing nobody has looked at through a 2D pane
   * writes the bytes it always did. **Absent is the fallback, not a default
   * view**: an older file, and every import, opens framed on its extents.
   *
   * ⚠ Lenient, and it costs only itself: a view that will not parse — or a
   * window with no height, which no camera can fit — reads as absent, and the
   * drawing opens on its extents. A view is never worth refusing a drawing over.
   *
   * ⚠ Rides the desktop writer's `doc` blob untouched (`amdr_write` moves only
   * `layers` and `entities` into tables), so the Rust side needed no change.
   */
  savedView: z
    .object({
      space: z.string(),
      centre: z.object({ x: z.number().finite(), y: z.number().finite() }),
      halfHeight: z.number().finite().positive(),
    })
    .optional()
    .catch(undefined),
  /** Per-drawing consent allowing cloud AI assistant requests (`plan.md` §7.3). */
  aiCloudConsent: z.boolean().optional().catch(undefined),
  /**
   * The last WINDOW plotted from model space, in MODEL units (decided
   * 2026-10-06: "Last window" is saved in the drawing) — `Drawing.lastPlotWindow`.
   *
   * Optional and written only when there IS one, so a drawing never plotted
   * from model space writes the bytes it always did. ⚠ Lenient for
   * `savedView`'s reason: a rectangle that will not parse, or one with no area,
   * reads as absent — "Last" then says there is no last window, and nothing
   * about the drawing is refused over it.
   *
   * ⚠ Rides the desktop writer's `doc` blob untouched, as `savedView` does.
   */
  lastPlotWindow: z
    .object({
      minX: z.number().finite(),
      minY: z.number().finite(),
      maxX: z.number().finite(),
      maxY: z.number().finite(),
    })
    .refine((w) => w.maxX !== w.minX && w.maxY !== w.minY)
    .optional()
    .catch(undefined),
  /**
   * The named coordinate systems and the current one (spec.md §16.3).
   *
   * Optional, like every field added after the format existed: a file written
   * before this loads in the World UCS, which is the default and the state a 2D
   * drawing never leaves. The UCS HISTORY is deliberately absent — §16.3 makes
   * it per-session, and a Previous that stepped back into a frame from a
   * different day would be a surprise rather than a convenience.
   */
  ucs: z
    .object({
      current: UcsRow,
      named: lenientRows(UcsRow),
    })
    .optional()
    // A malformed CURRENT frame costs the UCS table and nothing else. There is
    // no honest per-row salvage for it — a frame that will not parse cannot be
    // guessed at — and World is where a drawing without one opens anyway.
    .catch(undefined),
  /**
   * Named views (spec.md §16.4). Optional like every field added after the
   * format existed: a file written before them simply has none, and the ten
   * presets are always available anyway.
   */
  views: lenientRows(NamedViewRow).optional().catch(undefined),
  /**
   * ⛔⛔ **The `.amsys` record — present in a SYSTEM DEFINITION and absent from
   * every drawing**, so an ordinary drawing's file is byte-identical to what it
   * was before system definitions existed (`SystemRecordRow`).
   *
   * ⚠⚠ **Its file is written as `SYSTEM_SCHEMA_VERSION`, not `SCHEMA_VERSION`**
   * — see that constant for why an older build must REFUSE a system rather than
   * open it: it would own the path and save the record away.
   *
   * ⚠ Rides the desktop `doc` blob like `materials`: `amdr_write` moves only
   * `layers` and `entities` into tables and keeps every other key whole, so Rust
   * needed no change (`MESSAGE_TO_BUILD.md` (removed 2026-10-27; in git history) §11.5 said so before this existed).
   */
  system: SystemRecordRow.optional().catch(undefined),
  /**
   * The PER-DRAWING workspace (spec.md §11.7) — the arrangement this drawing
   * was last saved in, and which of §11's surfaces were showing.
   *
   * The drawing wins over the app default when both exist, which is the answer
   * that makes a per-drawing layout worth having: a drafter who arranged a
   * four-up for a site model expects it back when they reopen that model, not
   * the flat-plan arrangement they last used somewhere else. `resolveLayout`
   * owns that rule; this is only where it is written down.
   *
   * The LAYOUT is `unknown` on purpose — it is dockview's serialized grid, and
   * validating it here would mean vendoring dockview's schema into the file
   * format, which is exactly the cross-language coupling A9 avoids. An unusable
   * one falls through to the app default rather than failing the load.
   *
   * Optional, like every field added after the format existed. A drawing that
   * was never arranged writes no field about arranging.
   *
   * **`.catch` rather than plain `.optional()`**, and a test found the
   * difference. An optional zod field that is PRESENT but malformed fails the
   * whole parse — so a `.amdr` whose chrome flag had been hand-edited to a
   * string, or written by a build that gave one a different type, refused to
   * open the DRAWING. That is §13.1's forward-compatibility rule broken by the
   * least important field in the file. What is lost now is the arrangement,
   * which is what §11.7 says an unreadable layout should cost.
   */
  workspace: WorkspaceRow.optional().catch(undefined),
  /** Optional per-drawing workspace studios, CAM setup, and CAD spec book payload. */
  studios: z.unknown().optional().catch(undefined),
  // Lenient for the same reason as everything above, and this one closes a gap
  // the reader had been half-covering: it already SKIPPED a row whose `data`
  // blob would not JSON.parse, while a row whose own columns were wrong — a
  // `layerId` a newer build wrote as a number — still failed the whole file. It
  // was lenient about the content and strict about the envelope.
  entities: lenientRows(EntityRow),
});

export type DocumentDto = z.infer<typeof DocumentDto>;

/**
 * Serialize a drawing to its on-disk shape.
 *
 * `units` is passed IN rather than read from a store: this module is exercised
 * headlessly and must not reach into UI state (plan.md §3.2).
 */
/**
 * The author tag a file written before `author` was stored must have had.
 *
 * ⚠⚠ **Recovered from the ids rather than migrated.** Every `.amdr` saved before this
 * field existed still carries the evidence: a drawing scoped to `00` spells its ids
 * `00-1`, `00-2`. Reading it back is exact, needs no migration pass, and means the
 * files that already exist come back correctly rather than only new ones.
 *
 * ⚠ **One tag or nothing.** A drawing that has taken a peer's work holds ids under
 * BOTH authors — that is the whole point of a tag — and there is no honest way to pick
 * which one is this drawing's. Returning null leaves it unscoped, which is the state
 * it was already in, and `SHARE` says so.
 *
 * ⚠ **Unscoped ids do not vote.** A drawing minted before it was ever shared holds
 * bare handles; those say nothing about a tag and must not make the answer null for a
 * drawing that later got one. What decides is disagreement among the ids that DO carry
 * a tag.
 */
function inferAuthorTag(drawing: Drawing): string | null {
  let found: string | null = null;
  for (const space of [drawing.modelSpace(), ...drawing.layouts().map((l) => l.space)]) {
    for (const e of space.all()) {
      const tag = parseAuthorTag(e.id);
      if (tag === null) continue;
      if (found === null) found = tag;
      else if (found !== tag) return null;
    }
  }
  return found;
}

/**
 * A definition's parameter presentation, copied FIELD BY FIELD — the same
 * function on the way out and on the way back in, so the two cannot disagree
 * about which fields exist.
 *
 * ⚠ An entry that says nothing is dropped, so a parameter named and then
 * un-named writes what one never named writes: nothing.
 */
function copyParamSchema(
  map: Readonly<Record<string, Readonly<ParamSchema>>>,
): Record<string, ParamSchema> {
  const out: Record<string, ParamSchema> = {};
  for (const [id, entry] of Object.entries(map)) {
    const min = entry.range?.min;
    const max = entry.range?.max;
    const range = {
      ...(typeof min === "number" ? { min } : {}),
      ...(typeof max === "number" ? { max } : {}),
    };
    const copy: ParamSchema = {
      ...(entry.name ? { name: entry.name } : {}),
      ...(typeof entry.visible === "boolean" ? { visible: entry.visible } : {}),
      ...(Object.keys(range).length ? { range } : {}),
      ...(typeof entry.kind === "string" && entry.kind ? { kind: entry.kind } : {}),
      // ⚠⚠ A WHITELIST — every field named here or it is dropped on SAVE,
      // silently. `formula` was the fifth field and needed its own line.
      ...(typeof entry.formula === "string" && entry.formula.trim() ? { formula: entry.formula } : {}),
    };
    if (Object.keys(copy).length) out[id] = copy;
  }
  return out;
}

/**
 * A setup as the FILE holds it — ⚠ with `monochrome` derived from the ink.
 *
 * ⚠⚠ 0.6.5 reads ONLY `monochrome`, and requires it (2026-10-06, when the
 * ink became three-way). Deriving it here rather than trusting the stored
 * field means a record built without `withInk` still opens in 0.6.5 plotting
 * without colour whenever this build does.
 */
function settingsForWire<T extends PlotSettings>(settings: T): T {
  return { ...settings, monochrome: plotInkOf(settings) !== "color" };
}

/** Is this the shipped hatch default, and therefore not worth writing? */
const isDefaultHatch = (h: CurrentHatch): boolean =>
  h.patternName === DEFAULT_CURRENT_HATCH.patternName &&
  h.patternScale === DEFAULT_CURRENT_HATCH.patternScale &&
  h.islandMode === DEFAULT_CURRENT_HATCH.islandMode;

export function serialize(
  drawing: Drawing,
  units: UnitSettings = DEFAULT_UNITS,
  workspace?: z.infer<typeof WorkspaceRow>,
  studios?: unknown,
): DocumentDto {
  return {
    // ⚠ A system definition writes 4 so an older build REFUSES it — see
    // `SYSTEM_SCHEMA_VERSION`. A drawing writes exactly what it always did.
    version: drawing.system ? SYSTEM_SCHEMA_VERSION : SCHEMA_VERSION,
    name: drawing.name,
    handleSeq: drawing.handleWatermark,
    // ⚠ Written only when there IS one, so an unscoped drawing's file is byte-identical
    // to what it was before this field existed.
    ...(drawing.author ? { author: drawing.author } : {}),
    activeLayerId: drawing.activeLayer,
    /**
     * ⚠ Each written ONLY when it differs from its default, so a drawing that
     * never touched them produces the same bytes it always did. `author` above
     * is written the same way and for the same reason.
     */
    ...(drawing.currentElevation !== 0 ? { currentElevation: drawing.currentElevation } : {}),
    ...(drawing.currentThickness !== 0 ? { currentThickness: drawing.currentThickness } : {}),
    ...(drawing.currentColor !== BY_LAYER ? { currentColor: drawing.currentColor } : {}),
    ...(drawing.currentLinetype !== BY_LAYER ? { currentLinetype: drawing.currentLinetype } : {}),
    ...(drawing.currentLineweight !== BY_LAYER
      ? { currentLineweight: drawing.currentLineweight }
      : {}),
    ...(drawing.currentPlotStyle !== BY_LAYER ? { currentPlotStyle: drawing.currentPlotStyle } : {}),
    ...(isDefaultHatch(drawing.currentHatch) ? {} : { currentHatch: { ...drawing.currentHatch } }),
    ...(isDefaultCurrentTextStyle(drawing.currentTextStyle)
      ? {}
      : { currentTextStyle: { ...drawing.currentTextStyle } }),
    ...(isDefaultCurrentDimStyle(drawing.currentDimStyle)
      ? {}
      : { currentDimStyle: { ...drawing.currentDimStyle } }),
    layers: drawing.layers(),
    textStyles: drawing.textStyles(),
    ...(drawing.patternDefinitions().length
      ? {
          patterns: drawing.patternDefinitions().map((p) => ({
            name: p.name,
            description: p.description,
            families: p.lines.map((f) => ({
              angle: f.angle,
              originX: f.origin.x,
              originY: f.origin.y,
              deltaX: f.deltaX,
              deltaY: f.deltaY,
              dashes: [...f.dashes],
            })),
          })),
        }
      : {}),
    tableStyles: drawing.tableStyles(),
    dimStyles: drawing.dimStyles() as unknown as Record<string, unknown>[],
    ...(drawing.materials().length ? { materials: drawing.materials() } : {}),
    imageDefs: drawing.imageDefs().map((d) => ({
      id: d.id,
      path: d.path,
      size: { ...d.size },
    })),
    blocks: drawing.blocks().map((b) => ({
      id: b.id,
      name: b.name,
      basePoint: { ...b.basePoint },
      entities: JSON.stringify(b.entities),
      ...(b.source ? { source: { ...b.source, via: [...b.source.via] } } : {}),
      // ⚠ Sparse, like every optional field here: an ordinary §7.4 block writes
      // nothing about nodes, so no existing drawing changes shape.
      ...(b.graph
        ? {
            nodes: b.graph.nodes.map((n) => ({
              id: n.id,
              type: n.type,
              params: { ...n.params },
              ...(n.at ? { at: { ...n.at } } : {}),
              ...(n.locked ? { locked: true } : {}),
              ...(n.group ? { group: n.group } : {}),
            })),
            wires: b.graph.wires.map((w) => ({
              fromNode: w.from.node,
              fromSocket: w.from.socket,
              toNode: w.to.node,
              toSocket: w.to.socket,
            })),
          }
        : {}),
      ...(b.params && Object.keys(b.params).length ? { params: { ...b.params } } : {}),
      // ⚠ Sparse for the reason `params` is, and each entry COPIED FIELD BY
      // FIELD, by the same function the reader uses. A spread would write
      // whatever a later §3.1 field (`role`, `formula`) put on the object, the
      // schema above would strip it on the way back in, and the file would look
      // right while every load lost it. One copier means one list of fields.
      ...(b.paramSchema && Object.keys(b.paramSchema).length
        ? { paramSchema: copyParamSchema(b.paramSchema) }
        : {}),
      ...(b.aligns ? { aligns: true } : {}),
      // ⚠ Written only when TRUE, so every component nobody authored writes
      // exactly the bytes it wrote before this field existed.
      ...(b.explicitParams ? { explicitParams: true } : {}),
      ...(b.constraints?.length
        ? { constraints: JSON.parse(JSON.stringify(b.constraints)) as NonNullable<DocumentDto["constraints"]> }
        : {}),
      ...(b.assocView ? { assocView: JSON.parse(JSON.stringify(b.assocView)) } : {}),
      ...(b.configurations?.length
        ? { states: b.configurations.map((c) => ({ name: c.name, params: { ...c.params } })) }
        : {}),
    })),
    // ⚠ Written only when there IS a graph, so a drawing that has never had a
    // node in it carries no field about nodes — the same sparseness `author`
    // above keeps, and what makes this change invisible to every existing file.
    ...(drawing.nodeGraph().nodes.length
      ? {
          nodes: drawing.nodeGraph().nodes.map((n) => ({
            id: n.id,
            type: n.type,
            params: { ...n.params },
            ...(n.at ? { at: { ...n.at } } : {}),
            ...(n.locked ? { locked: true } : {}),
            ...(n.group ? { group: n.group } : {}),
          })),
          wires: drawing.nodeGraph().wires.map((w) => ({
            fromNode: w.from.node,
            fromSocket: w.from.socket,
            toNode: w.to.node,
            toSocket: w.to.socket,
          })),
        }
      : {}),
    ...(drawing.constraints().length
      ? {
          constraints: JSON.parse(
            JSON.stringify(drawing.constraints()),
          ) as NonNullable<DocumentDto["constraints"]>,
        }
      : {}),
    units,
    plotStyleTables: drawing.plotStyleTables(),
    // ⚠ Only when there IS one, so a drawing with no default pen table writes
    // the bytes it always did (decided 2026-10-06).
    ...(drawing.defaultPlotStyleTable !== undefined
      ? { defaultPlotStyleTable: drawing.defaultPlotStyleTable }
      : {}),
    layouts: drawing.layouts().map((l) => ({
      id: l.id,
      name: l.name,
      paper: { ...l.paper },
      ...(l.plotStyleTable !== undefined ? { plotStyleTable: l.plotStyleTable } : {}),
      ...(l.pageSetup !== undefined ? { pageSetup: l.pageSetup } : {}),
      ...(l.settings !== undefined ? { settings: settingsForWire(l.settings) } : {}),
      // ⚠⚠ **PAINT ORDER, because the array IS the arrival half of the draw
      // order.** `EntitySpace` numbers arrivals as they are `put`, and
      // `deserialize` puts them in the order this array holds — so writing
      // storage order instead would reshuffle what covers what every time a
      // drawing was saved and reopened. See `drawOrder.ts`.
      entities: [...l.space.ordered()].map((e) => ({
        id: e.id,
        type: e.type,
        layerId: e.layerId,
        data: JSON.stringify(e),
      })),
    })),
    activeSpace: drawing.activeSpace,
    annotationScale: drawing.annotationScale,
    ltscale: drawing.ltscale,
    patternUnitScale: drawing.patternUnitScale,
    // ⚠ Each only when it differs from its default — see the schema. The
    // defaults are 0, false and TRUE; the third is the one to misremember.
    ...(drawing.gapTolerance !== 0 ? { gapTolerance: drawing.gapTolerance } : {}),
    ...(drawing.hatchConstruction ? { hatchConstruction: true } : {}),
    ...(drawing.annoAllVisible ? {} : { annoAllVisible: false }),
    pageSetups: drawing.pageSetups().map(settingsForWire),
    // `?? undefined` rather than `null`: a drawing that never set limits writes
    // no field, which is what makes an old file and a limitless new one the
    // same bytes.
    gridLimits: drawing.gridLimits ?? undefined,
    // ⚠ Only when there IS one — see the schema. The getter already copies.
    ...(drawing.savedView ? { savedView: drawing.savedView } : {}),
    // ⚠ Only when there IS one — see the schema. The getter already copies.
    ...(drawing.lastPlotWindow ? { lastPlotWindow: drawing.lastPlotWindow } : {}),
    ...(drawing.aiCloudConsent ? { aiCloudConsent: true } : {}),
    ucs: drawing.ucs.snapshot(),
    views: drawing.views.snapshot(),
    /**
     * ⚠ Only when there IS one, so a drawing's file is byte-identical to what it
     * was before system definitions existed. A deep COPY, because the record's
     * rows are carried whole and a caller that edits the DTO must not reach the
     * live drawing through it.
     */
    ...(drawing.system
      ? { system: JSON.parse(JSON.stringify(drawing.system)) as NonNullable<DocumentDto["system"]> }
      : {}),
    // Passed IN rather than read from a store, like `units`: this module is
    // exercised headlessly and must not reach into UI state (plan.md §3.2). A
    // drawing saved with no shell mounted — a headless export, a test — simply
    // carries no workspace, which is the same as never having arranged one.
    ...(workspace ? { workspace } : {}),
    ...(studios !== undefined ? { studios } : {}),
    // ⚠ Paint order, for the reason the layouts' arrays are — see above.
    entities: [...drawing.modelSpace().ordered()].map((e) => ({
      id: e.id,
      type: e.type,
      layerId: e.layerId,
      data: JSON.stringify(e),
    })),
  };
}

export class AmdrFormatError extends Error {}

/**
 * ⛔⛔ **A drawing can be too large to WRITE AT ALL, and this is where that is
 * said in words instead of as a `RangeError`.**
 *
 * The whole document is handed to `amdrWrite` as one string, and **V8 caps a
 * string at 512 MB**. Measured on a real 86-page bid set: 1,681,513 entities
 * imported, whose rows alone come to **650.8 MB — 1.27x over** — at 405.9 bytes
 * an entity, so the ceiling is around **1.3 million entities**. Import and
 * display are unaffected; the drawing simply cannot be written.
 *
 * ⚠ What a drafter used to get was `Save failed: RangeError: Invalid string
 * length`, which names no cause and no next action, and reads as a one-off — so
 * they retry. **It is not a one-off: every later save fails identically.**
 */
/**
 * ⛔⛔ **A DOCUMENT'S CONTENT, AS A HASH — for telling an edited file from a
 * stale one.**
 *
 * `ensureShippedTemplates` may only refresh a template a drafter has not
 * touched, and the version stamp cannot tell the two apart. This can: a file
 * whose hash is one the app itself wrote is unedited.
 *
 * ## ⚠⚠ CANONICAL, NOT BYTES — three things vary per run and mean nothing
 *
 * - **Entity ids** carry a per-run prefix: the same template built twice gives
 *   `rnk47g4e-1` and `2tw3k8br-1`. Measured, not assumed.
 * - **`author`** is a random per-build tag. **Hashing it made three consecutive
 *   builds of one template produce three different hashes** — the failure that
 *   would have refused every refresh in the field while looking exactly like
 *   "every drafter edited their templates".
 * - **Key order** is not meaning, so keys are sorted.
 *
 * ⚠ Nested JSON-in-a-string (`entities`, a block's `data`) is parsed before
 * hashing, so a re-serialisation that reorders keys inside the string does not
 * read as a change.
 *
 * ⛔ **Hash the SAME representation on both sides.** The DTO `serialize`
 * produces and the document `amdrRead` returns are not identical in shape — an
 * entity is a row on one side and an object on the other — so a hash recorded at
 * write time is taken by reading the file BACK. Comparing the two forms directly
 * happens to agree for a template with an empty model space, and that is an
 * accident of these four files rather than a property.
 *
 * ⚠ **This is change detection, not security.** FNV-1a over the canonical text:
 * a drafter's edit changes it, and nothing here defends against someone
 * constructing a collision on purpose.
 */
export function canonicalDocumentHash(doc: unknown): string {
  const text = JSON.stringify(canonicalForHash(doc));
  // FNV-1a, 32 bits at a time over two lanes, so the result is 64 bits without
  // needing BigInt in a hot path.
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/** Sorted keys, no per-run identity, nested JSON parsed. */
function canonicalForHash(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicalForHash);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(o)
        .filter((k) => k !== "id" && k !== "author")
        .sort()
        .map((k) => [
          k,
          canonicalForHash(k === "data" || k === "entities" ? parseIfJson(o[k]) : o[k]),
        ]),
    );
  }
  return v;
}

const parseIfJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return v;
  }
};

export class AmdrTooLargeError extends Error {}

/**
 * The document as the one string `amdrWrite` takes — and the only place that
 * conversion is allowed to happen.
 *
 * ⚠⚠ **The guard cannot live in `amdrWrite`.** `JSON.stringify(dto)` is
 * evaluated to build that call's ARGUMENT, so the throw happens before the seam
 * is entered and a check inside it is unreachable by construction. The stringify
 * itself is the seam, which is why it is a function.
 *
 * ⛔ **Catching beats measuring first, and the reason is cost.** Estimating the
 * size means walking every entity — 1.2 s on the bid set above, on every save
 * that was going to succeed. This costs nothing when it works, and when it fails
 * the answer is exact rather than predicted.
 *
 * ⛔⛔ **`RangeError` ALONE IS TOO WIDE.** `JSON.stringify` also throws one for
 * deep nesting — *"Maximum call stack size exceeded"* — which is not a size
 * problem at all, and reporting it as *"your drawing has too many entities"*
 * would be false and unactionable. **A guard that catches a superset of its
 * cause mislabels every other member of that set.** So the MESSAGE is matched
 * and everything else rethrown; a circular structure throws `TypeError` and
 * propagates for the same reason.
 *
 * ⚠ `TOO_LONG` is engine-specific — it is V8's wording, which is what Draft runs
 * on in both WebKitGTK and the test runner. `amdrTooLarge.test.ts` pins it by
 * provoking a real one, so the day an engine renames it the test fails rather
 * than the guard silently widening back to every `RangeError`.
 */
const TOO_LONG = /Invalid string length/;

/** V8's cap on a single string, which is what a whole document must fit inside. */
const JSON_STRING_LIMIT = 0x1fffffe8;

/**
 * Measured on an 86-page bid set: 682,462,652 bytes of entity rows over
 * 1,681,513 entities. **An average across two entity types**, so it is an
 * estimate and the ceiling below is rounded to say so.
 */
const BYTES_PER_ENTITY = 405.9;

/**
 * About how many entities a drawing can hold and still be written.
 *
 * ⚠⚠ **DERIVED, and the strings substitute it rather than spelling it.** A
 * ceiling written into English prose is written into every locale, and the day
 * it is re-measured nothing makes the sentence disagree with the code — it just
 * becomes a number that was true once.
 */
export const AMDR_ENTITY_CEILING =
  Math.round(JSON_STRING_LIMIT / BYTES_PER_ENTITY / 10_000) * 10_000;

/**
 * ⚠⚠ **A COUNT IS LOCALISED, AND THIS IS NOT THE CASE
 * `numbersAndDates.test.ts` FORBIDS.** Read before deleting.
 *
 * That guard is titled *"drawing numbers never localise"* and its teeth are a
 * test that `1,50,2,50` must not parse as a coordinate: §8.1 promises every
 * `<default>` a prompt offers can be **retyped verbatim**, and a decimal comma
 * breaks it. Its source scan names three files — `units.ts`, `coords.ts`,
 * `format.ts` — and `amdr.ts` is not one.
 *
 * ⛔ **An entity count is not a drawing number.** Nobody retypes 1,681,513 into
 * a prompt and no parser reads it back, so nothing here can round-trip wrong.
 * *Two quantities that look identical in English are governed by different
 * rules.* In French the grouping is required rather than merely nicer:
 * **`1,320,000` in a French sentence reads as a decimal — a different number.**
 */
const counted = (n: number): string => n.toLocaleString(currentLanguage());

export function amdrJson(dto: DocumentDto): string {
  try {
    return JSON.stringify(dto);
  } catch (err) {
    if (!(err instanceof RangeError) || !TOO_LONG.test(err.message)) throw err;
    const count = countEntities(dto);
    throw new AmdrTooLargeError(
      // ⚠ `{entities}`, not `{count}`: `tPlural` spreads its own raw `count`
      // last and would overwrite a grouped one. It still picks the plural form.
      tPlural("amdr.refuse.tooLargeToWrite", count, {
        entities: counted(count),
        limit: counted(AMDR_ENTITY_CEILING),
      }),
    );
  }
}

/**
 * Entities in the document, model space and sheets together.
 *
 * ⚠ Blocks are NOT counted: `serialize` already writes a block's entities as a
 * string, so they are a nested count that would need parsing to reach, and a
 * number a drafter cannot see the parts of is worse than a smaller true one.
 * **This is a floor**, which is the safe direction for a message that says "more
 * than this will not fit".
 */
function countEntities(dto: DocumentDto): number {
  const d = dto as unknown as {
    entities?: readonly unknown[];
    layouts?: readonly { entities?: readonly unknown[] }[];
  };
  let n = d.entities?.length ?? 0;
  for (const l of d.layouts ?? []) n += l.entities?.length ?? 0;
  return n;
}

/** How many faults a refusal names before it starts counting the rest. */
const MAX_NAMED_FAULTS = 3;

/** `["layers", 2, "name"]` -> `layers[2].name`. The root object is `""`. */
function fieldPath(path: readonly (string | number)[]): string {
  return path.reduce<string>(
    (soFar, part) =>
      typeof part === "number" ? `${soFar}[${part}]` : soFar ? `${soFar}.${part}` : part,
    "",
  );
}

/** zod's messages are sentence-case, and these are spliced mid-sentence. */
function uncapitalize(text: string): string {
  return text ? text[0].toLowerCase() + text.slice(1) : text;
}

function joined(items: string[], separator: string): string {
  if (items.length <= MAX_NAMED_FAULTS) return items.join(separator);
  const rest = items.length - MAX_NAMED_FAULTS;
  return t("amdr.refuse.andMore", {
    items: items.slice(0, MAX_NAMED_FAULTS).join(separator),
    count: String(rest),
  });
}

/**
 * Why a `.amdr` could not be read, in a sentence that NAMES the field.
 *
 * ⚠⚠ **This was `issues[0]?.message`, which reported "Required" — naming
 * nothing — for a file missing ONE field, for a file missing ALL of them, and
 * for an object that was never a drawing at all.** Three unrelated faults, one
 * indistinguishable sentence, and a drafter holding an unopenable drawing with
 * no word to search for or to pass on. `amdrRealFile.test.ts` records in its own
 * comment that this exact message is what its first version failed with, and
 * finding out WHICH six keys were absent meant reading `commands/mod.rs`.
 *
 * ⚠ It also reported one fault as though it were the only one — `issues[0]` is
 * whichever zod reached first, not the most important. There is no honest way to
 * rank them, so this does not try: it names up to `MAX_NAMED_FAULTS` and SAYS
 * how many there were, which is the half that stops one being read as all.
 *
 * ⚠⚠ **WHERE THIS CAN AND CANNOT FIRE — driven in the AppImage, 2026-08-20.**
 * Every caller reaches `deserialize` through `amdrRead`, and the Rust reader
 * SYNTHESISES all six required fields: `handleSeq` is parse-or-0,
 * `activeLayerId` defaults to `"0"`, and an unparseable `doc` blob falls back to
 * `{}` before the indexed tables are overlaid. Every other field in
 * `DocumentDto` is optional or lenient. **So on the desktop path this branch
 * cannot be reached by a damaged file** — three were opened in the shipped
 * bundle to check, and none of them produced it:
 *
 * | the file | what the command line actually said |
 * |---|---|
 * | `handleSeq` set to `"twelve"` | *"Opened … — 22 object(s)"* — Rust coerced it to 0 |
 * | `version` set to `99` | the OTHER `AmdrFormatError`: *"saved by a newer version of Draft (format 99, this build reads 2)"* |
 * | 4 kB of random bytes | *"Could not read …: file is not a database"* — a Rust error |
 *
 * ⚠ That is SAFE, not a latent defect: `restoreHandles` recomputes the mark from
 * every entity's own handle, so a `handleSeq` of 0 cannot mint a colliding id.
 * ⚠ What it means for this function: it guards the dev/browser fallback and any
 * future caller that does not come through Rust — **not** a drafter's damaged
 * file. Do not "verify" it by opening one in the app; it will open.
 */
function describeParseFailure(error: z.ZodError): string {
  const issues = error.issues;
  // `safeParse` cannot fail with no issues; an empty sentence would be worse
  // than a vague one if it ever did.
  if (issues.length === 0) return t("amdr.refuse.notMatchingFormat");

  // A fault at the ROOT is the whole story — there are no fields to name
  // because there is no object to find them in.
  const root = issues.find((issue) => issue.path.length === 0);
  if (root) return `${uncapitalize(root.message)}.`;

  const missing = issues.filter(
    (issue) => issue.code === "invalid_type" && issue.received === "undefined",
  );
  if (missing.length === issues.length) {
    const names = missing.map((issue) => `"${fieldPath(issue.path)}"`);
    return missing.length === 1
      ? t("amdr.refuse.fieldMissing", { name: fieldPath(missing[0].path) })
      : t("amdr.refuse.fieldsMissing", {
          count: missing.length,
          names: joined(names, ", "),
        });
  }

  const faults = issues.map((issue) => `"${fieldPath(issue.path)}" ${uncapitalize(issue.message)}`);
  return faults.length === 1
    ? `${faults[0]}.`
    : t("amdr.refuse.problemsList", { count: String(faults.length), details: joined(faults, "; ") });
}

/**
 * The non-geometry rows a load had to drop (spec.md §13.1).
 *
 * Reported SEPARATELY from `skipped`, which counts objects, because they are
 * different losses and a drafter can act on each differently: a dropped view is
 * work someone did that is gone, a dropped sheet is a whole layout to rebuild,
 * and a dropped plot style table changes how the drawing prints. One number
 * covering all of them would say "3 unreadable" about three unrelated things.
 */
export interface DroppedRows {
  views: number;
  layouts: number;
  plotStyleTables: number;
  /** §13.1a's named page setups (added 2026-08-12). */
  pageSetups: number;
  namedUcs: number;
  /** Imported materials (`material.ts`), each all-or-nothing — see `MaterialRow`. */
  materials: number;
  /**
   * Layers, text styles and dimension styles.
   *
   * ⚠ **These three used to cost the whole DRAWING**, because their arrays were
   * strict. The sweep that found them is `amdrLenientSweep.test.ts`; the LAYER
   * table is the one that mattered, since every entity resolves its appearance
   * through it and one malformed row refused the file.
   */
  layers: number;
  textStyles: number;
  patterns: number;
  tableStyles: number;
  dimStyles: number;
  /**
   * Individual plot STYLES, dropped from tables that themselves survived.
   *
   * Its own count rather than folded into `plotStyleTables`, because §13.1's
   * rule is that every drop is reported and the two are different losses: a lost
   * table changes how a whole sheet prints, a lost style changes one assignment.
   * Counting them together would say "2 plot style tables" about one table and
   * one style.
   */
  plotStyles: number;
  /**
   * ⛔ Whole TABLES that were present and would not parse — §13.1's rule one
   * level up from the rows.
   *
   * ⚠ **Every one of these used to cost the whole DRAWING.** `lenientRows` is
   * `z.array(...)` with a per-row catch, which makes each ROW survivable and does
   * nothing for a field holding something that is not a list: the array schema
   * fails, and an optional field without a `.catch()` fails the document with it.
   * So a table written before its feature existed was survivable (absent) and a
   * table damaged on disk was fatal — the opposite of what every one of their
   * docblocks says they are optional FOR.
   *
   * ⚠ Booleans rather than counts because a table that would not parse tells us
   * nothing about how many rows it held. Same reason, and same shape, as `ucs`.
   */
  tables: {
    textStyles: boolean;
    patterns: boolean;
    dimStyles: boolean;
    tableStyles: boolean;
    blocks: boolean;
    imageDefs: boolean;
    materials: boolean;
    nodes: boolean;
    wires: boolean;
    layouts: boolean;
    plotStyleTables: boolean;
    pageSetups: boolean;
    views: boolean;
  };
  /** The whole UCS table, when its CURRENT frame would not parse. */
  ucs: boolean;
  /** The saved arrangement (§11.7), when it would not parse. */
  workspace: boolean;
  /** What the `.amsys` record lost — see `SystemDropped`. */
  system: SystemDropped;
}

/**
 * ⛔ What a load lost from a SYSTEM DEFINITION's record, each loss in its own
 * words — §13.1's rule applied to `.amsys` §2.2.
 *
 * ⚠⚠ **`record` is the one that changes what the file IS.** A record whose own
 * id would not parse cannot be salvaged — the id is the system's identity — so
 * the file opens as a plain DRAWING. Saying so is what stops a drafter finding
 * out at the next SAVE, which would write it without the record.
 */
export interface SystemDropped {
  readonly record: boolean;
  /** Meta fields that would not parse and were reset to their defaults. */
  readonly meta: number;
  /** The opaque host record, when it was not a record. */
  readonly host: boolean;
  /**
   * Rows lost per §2.2 list — unparseable, or repeating an id an earlier row
   * holds (§2.3). Keyed by the SPEC's field names, which are the file's.
   */
  readonly rows: Readonly<Record<SystemTable, number>>;
  /** Whole lists that were present and were not lists. */
  readonly tables: readonly SystemTable[];
}

/** The record's lists, by their §2.2 field names. */
export type SystemTable =
  | (typeof SYSTEM_TABLES)[number]
  | (typeof FRAMEWORK_TABLES)[number];

const NO_SYSTEM_ROWS: Record<SystemTable, number> = {
  parameters: 0,
  reference_planes: 0,
  reference_lines: 0,
  dimensions: 0,
  nested: 0,
  representations: 0,
};

const NOTHING_LOST_FROM_SYSTEM: SystemDropped = {
  record: false,
  meta: 0,
  host: false,
  rows: NO_SYSTEM_ROWS,
  tables: [],
};

/**
 * The record as the drawing holds it, and what reading it lost.
 *
 * ⚠⚠ **`raw` is the FILE's record, and every loss is found by asking it** —
 * after a `.catch()` a damaged field and an absent one read the same, which is
 * the reason `had` exists in `deserialize`. Here the question is per field and
 * per list.
 */
function systemFromRow(
  row: z.infer<typeof SystemRecordRow>,
  raw: unknown,
): { def: SystemDefinition; dropped: SystemDropped } {
  const rawObj = (v: unknown): Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const file = rawObj(raw);
  const fileMeta = rawObj(file.meta);
  const fileFramework = rawObj(file.framework);

  const rows: Record<SystemTable, number> = { ...NO_SYSTEM_ROWS };
  const tables: SystemTable[] = [];
  /** A list's rows, with what it lost counted — unparseable and duplicate alike. */
  const list = <T,>(table: SystemTable, parsed: readonly (T | null)[], fileValue: unknown): T[] => {
    if (fileValue !== undefined && !Array.isArray(fileValue)) tables.push(table);
    const ok = kept(parsed);
    rows[table] += ok.dropped;
    return ok.rows;
  };
  const unique = <T extends { readonly id: string }>(table: SystemTable, items: T[]): T[] => {
    const once = firstById(items);
    rows[table] += once.dropped;
    return once.rows;
  };

  const parameters = unique("parameters", list("parameters", row.parameters, file.parameters));
  const planes = unique(
    "reference_planes",
    list("reference_planes", row.framework.reference_planes, fileFramework.reference_planes),
  );
  const lines = list("reference_lines", row.framework.reference_lines, fileFramework.reference_lines);
  const dimensions = list("dimensions", row.framework.dimensions, fileFramework.dimensions);
  const nested = list("nested", row.nested, file.nested);
  const representations = unique(
    "representations",
    list("representations", row.representations, file.representations),
  );

  // A meta field that CAUGHT differs from what the file held; one the file
  // never had is a default, not a loss.
  // ⚠ And a `meta` that was not a record at all lost every field it had.
  const META_FIELDS = ["name", "category", "version", "author", "description"] as const;
  const metaWasNoRecord = file.meta !== undefined && file.meta !== fileMeta;
  const meta = metaWasNoRecord
    ? META_FIELDS.length
    : META_FIELDS.filter((k) => k in fileMeta && fileMeta[k] !== row.meta[k]).length;
  // ⚠ Explicit `null` is what the writer puts there for "no host", so only a
  // value that is neither null nor a record was lost.
  const host = file.host !== undefined && file.host !== null && row.host === null;

  return {
    def: {
      ...row,
      meta: row.meta,
      parameters,
      framework: { ...row.framework, reference_planes: planes, reference_lines: lines, dimensions },
      nested,
      host: row.host,
      representations,
    } as SystemDefinition,
    dropped: { record: false, meta, host, rows, tables },
  };
}

const NOTHING_DROPPED: DroppedRows = {
  layers: 0,
  textStyles: 0,
  patterns: 0,
  tableStyles: 0,
  dimStyles: 0,
  plotStyles: 0,
  views: 0,
  layouts: 0,
  plotStyleTables: 0,
  pageSetups: 0,
  namedUcs: 0,
  materials: 0,
  tables: {
    textStyles: false,
    patterns: false,
    dimStyles: false,
    tableStyles: false,
    blocks: false,
    imageDefs: false,
    materials: false,
    nodes: false,
    wires: false,
    layouts: false,
    plotStyleTables: false,
    pageSetups: false,
    views: false,
  },
  ucs: false,
  workspace: false,
  system: NOTHING_LOST_FROM_SYSTEM,
};

/**
 * What a load lost, as one sentence, or null when it lost nothing.
 *
 * Beside the counting rather than in the command, so every surface that opens a
 * drawing says the same thing — §11.5's rule for refusals applied to a report.
 */
export function describeDropped(d: DroppedRows): string | null {
  const parts: string[] = [];
  // ⚠ Each noun is its own tPlural pair. The old form built them with
  // `(n, one, many = one + "s")` — English morphology by suffix, which no other
  // language can be asked to follow.
  if (d.layers) parts.push(tPlural("amdr.dropped.layers", d.layers));
  if (d.textStyles) parts.push(tPlural("amdr.dropped.textStyles", d.textStyles));
  if (d.patterns) parts.push(tPlural("amdr.dropped.patterns", d.patterns));
  if (d.tableStyles) parts.push(tPlural("amdr.dropped.tableStyles", d.tableStyles));
  if (d.dimStyles) parts.push(tPlural("amdr.dropped.dimStyles", d.dimStyles));
  if (d.plotStyles) parts.push(tPlural("amdr.dropped.plotStyles", d.plotStyles));
  if (d.views) parts.push(tPlural("amdr.dropped.views", d.views));
  if (d.layouts) parts.push(tPlural("amdr.dropped.sheets", d.layouts));
  if (d.plotStyleTables) parts.push(tPlural("amdr.dropped.plotStyleTables", d.plotStyleTables));
  if (d.pageSetups) parts.push(tPlural("amdr.dropped.pageSetups", d.pageSetups));
  if (d.namedUcs) parts.push(tPlural("amdr.dropped.namedUcs", d.namedUcs));
  if (d.materials) parts.push(tPlural("amdr.dropped.materials", d.materials));
  if (d.tables.textStyles) parts.push(t("amdr.dropped.table.textStyles"));
  if (d.tables.patterns) parts.push(t("amdr.dropped.table.patterns"));
  if (d.tables.dimStyles) parts.push(t("amdr.dropped.table.dimStyles"));
  if (d.tables.tableStyles) parts.push(t("amdr.dropped.table.tableStyles"));
  if (d.tables.blocks) parts.push(t("amdr.dropped.table.blocks"));
  if (d.tables.imageDefs) parts.push(t("amdr.dropped.table.imageDefs"));
  if (d.tables.materials) parts.push(t("amdr.dropped.table.materials"));
  if (d.tables.nodes) parts.push(t("amdr.dropped.table.nodes"));
  if (d.tables.wires) parts.push(t("amdr.dropped.table.wires"));
  if (d.tables.layouts) parts.push(t("amdr.dropped.table.layouts"));
  if (d.tables.plotStyleTables) parts.push(t("amdr.dropped.table.plotStyleTables"));
  if (d.tables.pageSetups) parts.push(t("amdr.dropped.table.pageSetups"));
  if (d.tables.views) parts.push(t("amdr.dropped.table.views"));
  if (d.ucs) parts.push(t("amdr.dropped.ucs"));
  if (d.workspace) parts.push(t("amdr.dropped.workspace"));
  // ⚠ The `.amsys` record's losses. `record` is said FIRST among them because
  // it changes what the file opened AS, which every other part only qualifies.
  if (d.system.record) parts.push(t("amdr.dropped.system.record"));
  if (d.system.meta) parts.push(tPlural("amdr.dropped.system.meta", d.system.meta));
  if (d.system.host) parts.push(t("amdr.dropped.system.host"));
  // ⚠ The list is named by its §2.2 FIELD NAME, which is the file's own
  // vocabulary and Build's — like a keyword, it is not translated.
  for (const table of d.system.tables) parts.push(t("amdr.dropped.system.table", { table }));
  for (const [table, n] of Object.entries(d.system.rows)) {
    if (n) parts.push(tPlural("amdr.dropped.system.rows", n, { table }));
  }
  if (!parts.length) return null;
  // ⚠ The separator and the final join are KEYS: the list is variable length, so
  // the fixed-shape trick `xref.describe.*` uses cannot carry its punctuation.
  const list =
    parts.length === 1
      ? parts[0]
      : t("amdr.list.lastJoin", {
          init: parts.slice(0, -1).join(t("amdr.list.separator")),
          last: parts[parts.length - 1],
        });
  return tPlural("amdr.dropped.summary", parts.length, { list });
}

/**
 * Rebuild a drawing from its on-disk shape.
 *
 * Validation is strict about structure and lenient about content: a row whose
 * `data` will not parse is SKIPPED with a warning rather than failing the whole
 * load. Losing one entity beats refusing to open a drawing someone has spent a
 * week on — and forward compatibility (spec.md §13.1) means an unknown entity
 * type from a newer build must not be fatal either.
 */
/**
 * Bring one stored entity up to the current shape.
 *
 * ⚠⚠ **ENTITIES ARE PERSISTED AS RAW JSON AND READ BACK WITH `as Entity`.**
 * Nothing validates a field on load — no zod row, no per-type schema — so a
 * widened type is not a crash on an old file, it is a **well-typed lie**: the
 * type says `{x, y}` and the value is `2`, and every transform built on it
 * yields `NaN` silently.
 *
 * ⚠ **Applied at ALL THREE parse sites** — model entities, a block definition's
 * entities, and a layout's — because a migration reaching two of three is a
 * drawing that opens half-migrated. `blockScaleMigrationCoverage` asserts every
 * `JSON.parse(... ) as Entity` in this file goes through here.
 *
 * ⚠ **Deliberately one function rather than a chain.** When there is a
 * version-dependent migration, this is where the version fan-out goes.
 *
 * ⚠⚠ **A SOLID's stray `normal` is dropped, quietly** (decided 2026-10-06). Builds
 * before fix/066-tilted-ucs-solids stamped the tilted UCS's normal onto every
 * solid committed while it was current, and ROTATE's flat path wrote one. A
 * solid is placed by `at`, `elevation` and `tilt`, all in the world, and
 * nothing reads the field since that branch (`normalOf` and `isOnWorldPlane`
 * answer the world for a solid) — so the drawing in memory is the drawing in
 * the file, and this is NOT reported or marked modified, unlike
 * `rebuildOldFillets`, which changes geometry. The next save simply does not
 * write it.
 *
 * ⚠ A SURFACE's `normal` is left alone, and on purpose (fix/066-ucs-commands
 * checked): it is just as inert, but it is not just as empty. ROTATE about a
 * tilted axis still WRITES one onto a surface (the pinned known-wrong in
 * `mirrorSurface.test.ts`), and there it is the turned up-direction — the only
 * record of a tilt that the requested "give surfaces a tilt" may want to recover.
 * Dropping it here would not stop new ones being written, and would discard
 * that record before the card that owns it decides.
 *
 * ⚠⚠ **A layout VIEWPORT's `normal` and `elevation` are dropped, quietly**
 * (fix/066-viewport-stays-on-sheet). A viewport is a window on the flat sheet,
 * so it always lies in the sheet's plane at height 0 — and earlier builds wrote
 * both: MVIEW, its presets and LAYOUT ▸ Fit stamped ELEV and a tilted UCS's
 * normal onto a new one, MOVE, COPY, PASTE, SCALE, 3DMOVE and ALIGN lifted one,
 * and ROTATE, MIRROR, ALIGN and 3DROTATE turned one (until
 * fix/066-move-count-viewports). **Nothing that draws, plots or exports a sheet
 * reads either field** — `entityRenderer` draws the window from its centre, size
 * and boundary, `project.ts` returns a viewport unprojected, the DWG writer puts
 * its centre at Z 0 and the DXF writer omits viewports — so the sheet in memory
 * is the sheet in the file, and like the solid's normal this is neither
 * reported nor marked modified. What DOES read them reads them wrongly, which
 * is why they go: a stray normal took the window's grips away (`grippable`),
 * moved it in the tilted frame's axes and refused every later turn of it; a
 * stray elevation showed an Elevation row in Properties and LIST, and the
 * status bar's Z readout. The surface's reason for keeping its normal does not
 * apply: a viewport's normal records nothing, and no command may write one now.
 */
function reviveEntity(e: Entity): Entity {
  if (!e || typeof e !== "object") return e;
  if (e.type === "solid" && "normal" in e) {
    const { normal: _stray, ...rest } = e;
    return rest as Entity;
  }
  if (e.type === "viewport" && ("normal" in e || "elevation" in e)) {
    const { normal: _plane, elevation: _height, ...onSheet } = e;
    return onSheet as Entity;
  }
  if (e.type === "blockref") {
    const raw = (e as unknown as { scale?: unknown }).scale;
    // ⚠ Rewritten only when it is NOT already a pair, so a current file is
    // untouched and a re-save does not churn every reference.
    if (typeof raw !== "object" || raw === null) {
      return { ...e, scale: blockScale(raw as number | undefined) };
    }
  }
  return e;
}

export function deserialize(
  raw: unknown,
  id: string,
): {
  drawing: Drawing;
  skipped: number;
  dropped: DroppedRows;
  units: UnitSettings;
  workspace?: z.infer<typeof WorkspaceRow>;
  studios?: unknown;
  /**
   * Filleted solids an earlier build saved out of place, rebuilt as they were
   * read (`rebuildOldFillets`). ⚠ Counted so OPEN can SAY it and mark the
   * drawing modified: what is in memory is no longer what is in the file.
   */
  rebuiltFillets: number;
  /**
   * Solids an earlier build stood UPRIGHT from an outline on a tilted plane,
   * rebuilt on that plane as they were read (`rebuildOldProfileSolids`) —
   * counted for the same reason, and said the same way.
   */
  rebuiltProfileSolids: number;
  /**
   * REVOLVEs an earlier build stored flipped end for end along their axis, and
   * the fillets made on them, rebuilt as they were read (`rebuildOldFlippedRevolves`).
   */
  rebuiltRevolves: number;
} {
  // Fast-path: validate the `entities` array inline instead of running Zod's
  // per-row parser over tens of thousands of identical 4-string envelopes.
  // Non-array `entities` still fall through to `DocumentDto.safeParse(raw)` so
  // refusal diagnostics stay byte-for-byte identical.
  let fastRawEntities: unknown[] | null = null;
  let parseTarget: unknown = raw;
  if (
    typeof raw === "object" &&
    raw !== null &&
    !Array.isArray(raw) &&
    Array.isArray((raw as Record<string, unknown>).entities)
  ) {
    fastRawEntities = (raw as Record<string, unknown>).entities as unknown[];
    parseTarget = { ...(raw as Record<string, unknown>), entities: [] };
  }
  const parsed = DocumentDto.safeParse(parseTarget);
  if (!parsed.success) {
    // ⚠ FRAMED, like the `newerVersion` throw four lines below and unlike this
    // line until 2026-09-05, when it was a hardcoded English template literal.
    // The detail inside stays untranslatable; the sentence around it need not.
    throw new AmdrFormatError(
      t("amdr.refuse.notValidDrawing", { detail: describeParseFailure(parsed.error) }),
    );
  }
  const dto = parsed.data;
  if (dto.version > READS_UP_TO) {
    throw new AmdrFormatError(
      t("amdr.refuse.newerVersion", { saved: dto.version, supported: READS_UP_TO }),
    );
  }

  const drawing = new Drawing(id, dto.name);
  let skippedBlocks = 0;
  // A field that CAUGHT to undefined is indistinguishable from one that was
  // never written — unless the raw file is asked whether it had the key. That is
  // the only way to tell "this drawing has no saved arrangement" from "this
  // drawing's saved arrangement was unreadable", and a drafter deserves the
  // second sentence rather than silence.
  const had = (key: string): boolean =>
    typeof raw === "object" && raw !== null && key in (raw as Record<string, unknown>);
  const dropped: DroppedRows = {
    ...NOTHING_DROPPED,
    // ⚠ `had` is what separates damaged from absent. After a `.catch()`
    // both read as `undefined`, and only the raw file still knows which.
    tables: {
      textStyles: had("textStyles") && dto.textStyles === undefined,
      patterns: had("patterns") && dto.patterns === undefined,
      dimStyles: had("dimStyles") && dto.dimStyles === undefined,
      tableStyles: had("tableStyles") && dto.tableStyles === undefined,
      blocks: had("blocks") && dto.blocks === undefined,
      imageDefs: had("imageDefs") && dto.imageDefs === undefined,
      materials: had("materials") && dto.materials === undefined,
      nodes: had("nodes") && dto.nodes === undefined,
      wires: had("wires") && dto.wires === undefined,
      layouts: had("layouts") && dto.layouts === undefined,
      plotStyleTables: had("plotStyleTables") && dto.plotStyleTables === undefined,
      pageSetups: had("pageSetups") && dto.pageSetups === undefined,
      views: had("views") && dto.views === undefined,
    },
    ucs: had("ucs") && dto.ucs === undefined,
    workspace: had("workspace") && dto.workspace === undefined,
  };

  const layerRows = kept(dto.layers);
  dropped.layers = layerRows.dropped;
  // Falling back to the shipped table when EVERY row is gone, which is the same
  // rule an empty file already followed: a drawing with no layers cannot resolve
  // any appearance, so the geometry would be there and invisible.
  const layers: Layer[] = layerRows.rows.length ? layerRows.rows : defaultLayers();
  /**
   * §7.1's `ByBackground`, arriving in a drawing written before it existed.
   *
   * ⚠ **`dto.version < 2` is the whole guard**, and it is what makes this a
   * migration rather than a rule. Layer 0's colour was the literal `#d8dce3` up
   * to format 1 — handed out by `defaultLayers()`, not chosen — so a drawing that
   * still has it has it by inheritance. Without this the fix reaches only new
   * drawings, and every sheet already drawn goes on plotting pale grey.
   *
   * ⚠ Guarded on the VALUE too, not just the version: a v1 drafter who did open
   * the colour picker and set layer 0 to something made a decision, and a
   * migration must not read a decision as a default.
   */
  if (dto.version < 2) {
    for (const l of layers) {
      if (l.id === DEFAULT_LAYER_ID && l.color === LEGACY_DEFAULT_LAYER_COLOR) {
        l.color = BY_BACKGROUND;
      }
    }
  }
  drawing.setLayers(layers);
  drawing.setActiveLayer(
    layers.some((l) => l.id === dto.activeLayerId) ? dto.activeLayerId : layers[0].id,
  );

  /**
   * ⛔ **§16.8's ELEV and §7.1's current appearance, restored.** Absent means the
   * file predates them — or the drafter never moved them off the default — and
   * the shipped default already sits on the drawing, so nothing is assigned.
   *
   * ⚠ `adoptFrom` copies these onward. Without that half the reader would parse
   * them and OPEN would discard them: *a field read and never applied*, which is
   * how the author tag was lost.
   */
  if (dto.currentElevation !== undefined) drawing.currentElevation = dto.currentElevation;
  if (dto.currentThickness !== undefined) drawing.currentThickness = dto.currentThickness;
  if (dto.currentColor !== undefined) drawing.currentColor = dto.currentColor;
  if (dto.currentLinetype !== undefined) drawing.currentLinetype = dto.currentLinetype;
  if (dto.currentLineweight !== undefined) drawing.currentLineweight = dto.currentLineweight;
  if (dto.currentPlotStyle !== undefined) drawing.currentPlotStyle = dto.currentPlotStyle;
  if (dto.currentHatch !== undefined) {
    // ⚠ `islandMode` is a `z.string()` in the schema rather than an enum, so an
    // unknown mode from a newer build reads as a string this build cannot use.
    // Taking the default for it keeps the other two rather than dropping all
    // three — §13.1's rule that one bad field costs that field.
    const mode = dto.currentHatch.islandMode;
    drawing.currentHatch = {
      patternName: dto.currentHatch.patternName,
      patternScale: dto.currentHatch.patternScale,
      islandMode:
        mode === "normal" || mode === "outer" || mode === "ignore"
          ? mode
          : DEFAULT_CURRENT_HATCH.islandMode,
    };
  }
  if (dto.currentTextStyle !== undefined) {
    // ⚠ Same rule as `islandMode` above: an alignment this build does not know
    // costs that field and nothing else.
    const h = dto.currentTextStyle.hAlign;
    const v = dto.currentTextStyle.vAlign;
    drawing.currentTextStyle = {
      styleId: dto.currentTextStyle.styleId,
      height: dto.currentTextStyle.height,
      hAlign:
        h === "left" || h === "center" || h === "right" ? h : DEFAULT_CURRENT_TEXT_STYLE.hAlign,
      vAlign:
        v === "baseline" || v === "bottom" || v === "middle" || v === "top"
          ? v
          : DEFAULT_CURRENT_TEXT_STYLE.vAlign,
      bold: dto.currentTextStyle.bold,
      italic: dto.currentTextStyle.italic,
      underline: dto.currentTextStyle.underline,
      ...(dto.currentTextStyle.font !== undefined ? { font: dto.currentTextStyle.font } : {}),
      ...(dto.currentTextStyle.widthFactor !== undefined ? { widthFactor: dto.currentTextStyle.widthFactor } : {}),
      ...(dto.currentTextStyle.oblique !== undefined ? { oblique: dto.currentTextStyle.oblique } : {}),
    };
  }
  if (dto.currentDimStyle !== undefined) {
    const o = dto.currentDimStyle.overrides;
    drawing.currentDimStyle = {
      styleId: dto.currentDimStyle.styleId,
      ...(o && Object.keys(o).length ? { overrides: o as DimOverrides } : {}),
    };
  }

  const patternRows = kept(dto.patterns);
  dropped.patterns = patternRows.dropped;
  /**
   * ⚠ A family with zero spacing is dropped HERE rather than refused by the
   * schema: `deltaY: 0` is a number, so zod cannot tell it from a good one
   * without a refinement, and a refinement would drop the whole PATTERN for one
   * bad family. Dropping the family keeps the rest of the definition.
   */
  drawing.setPatternDefinitions(
    patternRows.rows.map((p) => ({
      name: p.name,
      description: p.description,
      lines: p.families
        .filter((f) => Math.abs(f.deltaY) > 0)
        .map((f) => ({
          angle: f.angle,
          origin: { x: f.originX, y: f.originY },
          deltaX: f.deltaX,
          deltaY: f.deltaY,
          dashes: [...f.dashes],
        })),
    })),
  );

  const textRows = kept(dto.textStyles);
  dropped.textStyles = textRows.dropped;
  /**
   * ⚠⚠ **`underline` is absent from every `.amdr` written before 2026-09-11**,
   * so it is optional on the wire and defaulted HERE rather than being required
   * of the file. A required field would have refused those drawings outright —
   * the §13.1 failure this schema is lenient everywhere else to avoid.
   *
   * ⚠ Defaulted at the READ, not left `undefined` to be coalesced by each
   * consumer: one `?? false` here, or one in every renderer, plotter and
   * exporter that ever asks. The second shape is how a field ends up meaning
   * different things in two places.
   */
  const textStyleRows = textRows.rows.map((r) => ({ ...r, underline: r.underline ?? false }));
  drawing.setTextStyles(textStyleRows.length ? textStyleRows : defaultTextStyles());
  // Merged over the defaults rather than replacing them, so a style row from a
  // newer build that is missing a field this build reads still renders.
  const dimRows = kept(dto.dimStyles);
  dropped.dimStyles = dimRows.dropped;
  drawing.setDimStyles(
    dimRows.rows.length
      ? dimRows.rows.map((row) => ({ ...defaultDimStyles()[0], ...row }))
      : defaultDimStyles(),
  );

  const tableRows = kept(dto.tableStyles);
  dropped.tableStyles = tableRows.dropped;
  // Merged over the seeded default for the reason the dim styles are: a row from
  // a newer build missing a field this one reads still resolves to a style that
  // draws, rather than to a tier with an undefined height.
  drawing.setTableStyles(
    tableRows.rows.length
      ? tableRows.rows.map((row) => ({ ...defaultTableStyles()[0], ...row }))
      : defaultTableStyles(),
  );

  // Definitions load BEFORE the entities that reference them, so a reference's
  // bounds can be computed as it is added rather than needing a second pass.
  /**
   * ⚠ Read BEFORE the entities, for the reason blocks are: an `image` names a
   * definition, and a placement whose definition is not there yet has nothing to
   * ask for its path.
   *
   * ⚠⚠ `loaded` is set FALSE on every one, never read from the file — see
   * `ImageDefRow`. Whether the picture is on this machine is a question for this
   * machine, and a saved `true` would be a claim about somebody else's disk.
   */
  /**
   * The material table, BEFORE the entities that name one — the order blocks
   * and image definitions are read in, for their reason.
   *
   * ⚠ Rows are copied as zod parsed them: `MaterialRow` lists every field of
   * `Material` and nothing else, so what reaches the drawing is exactly the
   * model's shape. `satisfies` makes a `Material` field the row forgot a
   * compile error HERE rather than a field every save silently strips.
   */
  const materialRows = kept(dto.materials);
  dropped.materials = materialRows.dropped;
  drawing.setMaterials(materialRows.rows satisfies Material[]);

  for (const row of kept(dto.imageDefs).rows) {
    drawing.setImageDef({ id: row.id, path: row.path, size: row.size, loaded: false });
  }

  /**
   * ⚠⚠ **Rebuilt HERE, in the reader, so every reader gets the repair** — OPEN,
   * but also a recovery copy, an XREF, a block library, a thumbnail and a
   * template. A repair in OPEN alone would leave INSERT copying a misplaced
   * fillet out of a library into a drawing that was never wrong.
   */
  let rebuiltFillets = 0;
  let rebuiltProfileSolids = 0;
  let rebuiltRevolves = 0;
  /**
   * Both repairs, the FILLETS first. ⚠ The other order misreads one case: an
   * old fillet moved OFF its upright source keeps its place in the profile
   * repair, and the fillet repair would then see an untilted fillet beside a
   * newly tilted source — its "tilt" signature — and take the source's tilt
   * into the fillet where it stands. Fillets first, both are still upright
   * and nothing is read; then a fillet still on its source moves with it.
   */
  const repairAll = (list: Entity[]): Entity[] => {
    const fillets = rebuildOldFillets(list);
    rebuiltFillets += fillets.rebuilt;
    const solids = rebuildOldProfileSolids(fillets.entities);
    rebuiltProfileSolids += solids.rebuilt;
    // ⚠ Last: a revolve both upright on a tilted plane and flipped has just been
    // rebuilt whole by today's rule, and must not be counted twice.
    const revolves = rebuildOldFlippedRevolves(solids.entities);
    rebuiltRevolves += revolves.rebuilt;
    /**
     * ⚠ And a chamfer's record of its source's faces is believed only where its
     * body agrees with it (`distrustStaleChamferRecords`) — an OLDER build
     * re-saves the record unchanged while mirroring or re-shaping what it
     * describes. Dropping one is not a repair the drafter needs told of, and
     * does not open the drawing modified: the chamfer draws exactly as saved,
     * and keeps that body, as it would have before records existed.
     */
    return distrustStaleChamferRecords(revolves.entities).entities;
  };
  const blocks: BlockDefinition[] = [];
  const blockRows = kept(dto.blocks);
  skippedBlocks += blockRows.dropped;
  for (const row of blockRows.rows) {
    try {
      const read = (JSON.parse(row.entities) as Entity[]).map(reviveEntity);
      if (Array.isArray(read)) {
        // ⚠ A block holds entities exactly as a space does, fillets included.
        const parsed = repairAll(read);
        const blockConstraints = kept(row.constraints).rows;
        blocks.push({
          id: row.id,
          name: row.name,
          basePoint: row.basePoint,
          entities: parsed,
          ...(row.source ? { source: row.source } : {}),
          // §17.6. Wires whose ends name no node are dropped here for exactly
          // the reason the drawing's own graph drops them — a dangling input
          // reads as unwired and authors different geometry silently.
          ...(row.nodes?.length
            ? {
                graph: {
                  nodes: row.nodes.map((n) => ({
                    id: n.id,
                    type: n.type,
                    params: n.params,
                    ...(n.at ? { at: n.at } : {}),
                    ...(n.locked ? { locked: true } : {}),
                    ...(n.group ? { group: n.group } : {}),
                  })),
                  wires: (row.wires ?? [])
                    .filter(
                      (w) =>
                        row.nodes!.some((n) => n.id === w.fromNode) &&
                        row.nodes!.some((n) => n.id === w.toNode),
                    )
                    .map((w) => ({
                      from: { node: w.fromNode, socket: w.fromSocket },
                      to: { node: w.toNode, socket: w.toSocket },
                    })),
                },
              }
            : {}),
          ...(row.params ? { params: row.params } : {}),
          ...(row.paramSchema && Object.keys(row.paramSchema).length
            ? { paramSchema: copyParamSchema(row.paramSchema) }
            : {}),
          ...(row.aligns ? { aligns: true } : {}),
          ...(row.explicitParams ? { explicitParams: true } : {}),
          ...(blockConstraints.length ? { constraints: blockConstraints } : {}),
          ...(row.assocView ? { assocView: row.assocView } : {}),
          ...(row.states?.length ? { configurations: row.states } : {}),
        });
      }
    } catch {
      // A definition whose geometry will not parse is skipped rather than
      // failing the load. Its references then draw nothing, which is visible and
      // fixable; refusing to open the drawing is neither.
      skippedBlocks++;
    }
  }
  drawing.setBlocks(blocks);

  // §17.8's graph. Per-row lenient like every table here, so one malformed node
  // costs that node rather than the drawing — and an UNKNOWN node type is not
  // malformed, so it survives untouched (see `NodeRow`).
  const nodeRows = kept(dto.nodes);
  const wireRows = kept(dto.wires);
  if (nodeRows.rows.length) {
    drawing.setNodeGraph({
      nodes: nodeRows.rows.map((n) => ({
        id: n.id,
        type: n.type,
        params: n.params,
        ...(n.at ? { at: n.at } : {}),
        ...(n.locked ? { locked: true } : {}),
        ...(n.group ? { group: n.group } : {}),
      })),
      // ⚠ A wire whose ends name no node is DROPPED, and that is the one place
      // this reader is stricter than "keep the row": the evaluator treats a
      // dangling input as unwired, which authors different geometry silently
      // rather than failing. A wire to nowhere is not data worth preserving.
      wires: wireRows.rows
        .filter(
          (w) =>
            nodeRows.rows.some((n) => n.id === w.fromNode) &&
            nodeRows.rows.some((n) => n.id === w.toNode),
        )
        .map((w) => ({
          from: { node: w.fromNode, socket: w.fromSocket },
          to: { node: w.toNode, socket: w.toSocket },
        })),
    });
  }

  const entities: Entity[] = [];
  let skipped = 0;
  let hasModelSolids = false;
  if (fastRawEntities !== null) {
    for (let i = 0; i < fastRawEntities.length; i++) {
      const row = fastRawEntities[i];
      if (row === null || typeof row !== "object") {
        skipped++;
        continue;
      }
      const r = row as Record<string, unknown>;
      if (
        typeof r.id !== "string" ||
        typeof r.type !== "string" ||
        typeof r.layerId !== "string" ||
        typeof r.data !== "string"
      ) {
        skipped++;
        continue;
      }
      try {
        const e = reviveEntity(JSON.parse(r.data) as Entity);
        // The row columns are the index; trust them over the blob if they disagree,
        // since they are what queries were built against.
        if (e && typeof e === "object" && e.id === r.id) {
          if (e.type === "solid") hasModelSolids = true;
          entities.push(e);
        } else {
          skipped++;
        }
      } catch {
        skipped++;
      }
    }
  } else {
    const entityRows = kept(dto.entities);
    skipped = entityRows.dropped;
    for (const row of entityRows.rows) {
      try {
        const e = reviveEntity(JSON.parse(row.data) as Entity);
        if (e && typeof e === "object" && e.id === row.id) {
          if (e.type === "solid") hasModelSolids = true;
          entities.push(e);
        } else {
          skipped++;
        }
      } catch {
        skipped++;
      }
    }
  }
  drawing.addMany(hasModelSolids ? repairAll(entities) : entities);

  // Layouts load AFTER model space, so a viewport's target resolves against
  // geometry that is already there.
  if (dto.plotStyleTables) {
    const tables = kept(dto.plotStyleTables);
    dropped.plotStyleTables = tables.dropped;
    // Each table's own STYLE rows are lenient too, so they are filtered here —
    // and counted separately, because losing a table and losing one style out of
    // a table are different losses to be told about.
    drawing.setPlotStyleTables(
      tables.rows.map((table): PenTable => {
        if ("kind" in table && table.kind === "color") {
          // ⚠ A dropped PEN is counted with the dropped styles: both are "one
          // entry of a table this file could not read", told apart from a lost
          // TABLE for the reason given above.
          const pens = kept(table.pens);
          dropped.plotStyles += pens.dropped;
          return {
            kind: "color",
            name: table.name,
            ...(table.description !== undefined ? { description: table.description } : {}),
            pens: pens.rows,
          };
        }
        const named = table as z.infer<typeof NamedPlotStyleTableRow>;
        const styles = kept(named.styles);
        dropped.plotStyles += styles.dropped;
        return { ...named, styles: styles.rows };
      }),
    );
  }
  // ⚠ After the tables, though it does not need them: a default naming a table
  // the file could not read plots AS DRAWN, which `sheetPenTable` handles.
  if (dto.defaultPlotStyleTable !== undefined) {
    drawing.setDefaultPlotStyleTable(dto.defaultPlotStyleTable);
  }

  const layoutRows = kept(dto.layouts);
  dropped.layouts = layoutRows.dropped;
  for (const row of layoutRows.rows) {
    // ⚠ The file's OWN id, because `activeSpace` is persisted as one. A reader
    // that minted a fresh id would open every saved drawing in model space —
    // silent, and indistinguishable from "it forgot which sheet I was on".
    const layout = drawing.addLayout(row.name, row.paper, row.id);
    layout.plotStyleTable = row.plotStyleTable;
    layout.pageSetup = row.pageSetup;
    layout.settings = row.settings;
    drawing.setActiveSpace(layout.id);
    const sheetEntities: Entity[] = [];
    const sheetRows = kept(row.entities);
    skipped += sheetRows.dropped;
    for (const e of sheetRows.rows) {
      try {
        const parsed = reviveEntity(JSON.parse(e.data) as Entity);
        if (parsed && typeof parsed === "object" && parsed.id === e.id) sheetEntities.push(parsed);
        else skipped++;
      } catch {
        skipped++;
      }
    }
    drawing.addMany(repairAll(sheetEntities));
  }
  // Restore the saved space last: adding to a layout required making it current.
  drawing.setActiveSpace(
    dto.activeSpace && dto.activeSpace !== MODEL_SPACE ? dto.activeSpace : MODEL_SPACE,
  );

  // A file written before UCSs existed loads in World, which is the default —
  // so nothing about an older drawing changes because this field arrived.
  if (dto.annotationScale) drawing.annotationScale = dto.annotationScale;
  // §7.2's LTSCALE. Absent means 1, which is what a file written before this
  // field was drawn with — so no existing drawing changes appearance.
  if (dto.ltscale) drawing.ltscale = dto.ltscale;
  /**
   * ⛔⛔ **DERIVED when absent, not defaulted to 1.** A file written before this
   * field existed carries no multiplier and was drawn with none — which is the
   * 25.4x defect, not a baseline worth preserving. So an old file takes the
   * value its OWN units imply, and opens looking the way it always should have.
   *
   * ⚠ `dto.units` is read here rather than the resolved `units` below because
   * the FILE's answer is what matters: a drawing authored in inches must migrate
   * as inches even if the caller passes something else.
   */
  drawing.patternUnitScale =
    dto.patternUnitScale ?? patternUnitScaleFor((dto.units ?? DEFAULT_UNITS).baseUnit);
  // HPGAPTOL, HPXLINE and ANNOALLVISIBLE. Absent means the default — the file
  // predates them or never moved them — and the default already sits on a fresh
  // drawing, so nothing is assigned and an older drawing opens as it always has.
  if (dto.gapTolerance !== undefined) drawing.gapTolerance = dto.gapTolerance;
  if (dto.hatchConstruction !== undefined) drawing.hatchConstruction = dto.hatchConstruction;
  if (dto.annoAllVisible !== undefined) drawing.annoAllVisible = dto.annoAllVisible;
  if (dto.pageSetups) {
    // ⚠ `kept`, like every lenient table: one malformed setup costs that setup
    // and never the drawing, which is the whole reason `lenientRows` exists.
    const setups = kept(dto.pageSetups);
    dropped.pageSetups = setups.dropped;
    drawing.setPageSetups(setups.rows);
  }
  // §2.3's grid limits. Absent means the infinite grid, which is the default, so
  // nothing about an older drawing changes because this field arrived.
  if (dto.gridLimits) drawing.gridLimits = { ...dto.gridLimits };
  // The view it was saved with. Absent means "frame the extents", which the
  // pane decides when it opens the drawing (`openingFor`), so nothing is set.
  if (dto.savedView) drawing.savedView = dto.savedView;
  // The last model-space plot window. Absent means none, which "Last" says.
  if (dto.lastPlotWindow) drawing.lastPlotWindow = dto.lastPlotWindow;
  if (dto.aiCloudConsent === true) drawing.setAiCloudConsent(true);
  if (dto.ucs) {
    const named = kept(dto.ucs.named);
    dropped.namedUcs = named.dropped;
    drawing.ucs.load({ current: dto.ucs.current, named: named.rows });
  }
  // Cast at the boundary, not in the store: zod cannot express "one of the five
  // §16.7 style names" without duplicating that list here, and a file naming a
  // style this build does not have should fall back rather than refuse to open.
  if (dto.views) {
    const views = kept(dto.views);
    dropped.views = views.dropped;
    drawing.views.load(views.rows.map(asNamedView));
  }

  /**
   * The `.amsys` record. ⚠ BEFORE `markSaved` below: `setSystem` is an edit by
   * `dirtyMeansSaved`'s rule, and a drawing that was merely read must not come
   * back looking modified.
   */
  if (dto.system) {
    const read = systemFromRow(dto.system, (raw as Record<string, unknown>).system);
    drawing.setSystem(read.def);
    dropped.system = read.dropped;
  } else if (had("system")) {
    dropped.system = { ...NOTHING_LOST_FROM_SYSTEM, record: true };
  }

  const constraintRows = kept(dto.constraints);
  if (constraintRows.rows.length) {
    drawing.setConstraints(constraintRows.rows);
  }

  /**
   * ⚠⚠ **Before the handles, because the tag is what the NEXT id is spelled with.**
   * `restoreHandles` only moves the counter; it says nothing about the prefix.
   */
  const tag = dto.author ?? inferAuthorTag(drawing);
  if (tag) drawing.setAuthorTag(tag);
  drawing.restoreHandles(dto.handleSeq);
  drawing.markSaved();

  // A file written before units were stored reads as the defaults rather than
  // inheriting whatever the last drawing happened to be set to.
  return {
    drawing,
    skipped: skipped + skippedBlocks,
    dropped,
    units: dto.units ?? { ...DEFAULT_UNITS },
    // Handed BACK rather than applied: a workspace is not part of the drawing
    // (workspace.ts — it is the same kind of thing as where a panel sits, not
    // what is drawn), and this module owns no shell to apply it to. The caller
    // resolves it against the app default and decides.
    workspace: dto.workspace,
    ...(dto.studios !== undefined ? { studios: dto.studios } : {}),
    rebuiltFillets,
    rebuiltProfileSolids,
    rebuiltRevolves,
  };
}

/**
 * A stored view row as the engine's record.
 *
 * The only field that needs deciding is the visual style: an unrecognised name
 * — a file from a build with a style this one does not have — falls back to
 * Wireframe rather than refusing to open the drawing. §16.7's styles are display
 * modes; losing one costs a drafter nothing they cannot re-pick.
 */
function asNamedView(row: z.infer<typeof NamedViewRow>): NamedView {
  const { lightingPreset: rawLighting, ...rest } = row;
  const style = VISUAL_STYLES.includes(row.visualStyle as VisualStyle)
    ? (row.visualStyle as VisualStyle)
    : "wireframe";
  const lightingPreset =
    rawLighting && (LIGHTING_PRESET_IDS as readonly string[]).includes(rawLighting)
      ? (rawLighting as LightingPresetId)
      : undefined;
  // The embedded frame is made whole for the same reason the drawing's own is:
  // a view saved before §16.1's plane existed names a plan frame by omission.
  return {
    ...rest,
    visualStyle: style,
    ...(lightingPreset ? { lightingPreset } : {}),
    ucs: normalizeUcs(row.ucs),
  };
}

/** A brand-new empty drawing has one layer, "0", and nothing on it. */
export function emptyDocument(name: string): DocumentDto {
  return {
    version: SCHEMA_VERSION,
    name,
    handleSeq: 0,
    activeLayerId: DEFAULT_LAYER_ID,
    layers: defaultLayers(),
    textStyles: defaultTextStyles(),
    tableStyles: defaultTableStyles(),
    dimStyles: defaultDimStyles() as unknown as Record<string, unknown>[],
    blocks: [],
    layouts: [],
    activeSpace: MODEL_SPACE,
    units: { ...DEFAULT_UNITS },
    entities: [],
  };
}
