import { baseUnitOfInsUnitsCode, type BaseUnit } from "../engine/units/units";
import {
  DEFAULT_APPEARANCE,
  flatten,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makePoint,
  makeText,
  BY_BACKGROUND,
  BY_BLOCK,
  type Entity,
  type EntityId,
  type PolyVertex,
  type TextHAlign,
  type TextVAlign,
} from "../engine/scene/entity";
import { defaultSampleTolerance, sampleBSplineWithin } from "../engine/geometry/bspline";
import { makeBlockRefFields, wouldCycle, type BlockDefinition } from "../engine/scene/block";
import { makeDimensionFields } from "../engine/scene/dimension";
import {
  dimensionFromDefinition,
  dimensionTextOverride,
  movedTextAlong,
  readRotatedDimension,
  type DimensionDefinition,
} from "./dimensionDefinition";
import { makeHatchFields } from "../engine/scene/hatch";
import { linetypeByName } from "../engine/scene/linetype";
import { makeLayer, type Layer } from "../engine/scene/layer";
import { aciToHex } from "../engine/color/aciPalette";
import { decodeTransparency } from "../engine/color/transparency";

import type { XClip } from "../engine/scene/xclip";
import type { Point } from "../engine/geometry/vec";
// ⚠⚠ `dxfImport`'s own function, reused rather than reimplemented: two paths
// that order the same drawing must not be able to drift apart, and that drift
// is precisely the defect this import fixes.
import { applySortTable, losesInlineFormatting, plainFromMText, shoelace, undefinedLinetypesUsed } from "./dxfImport";
import { parseMText } from "./mtextParse";
import { readDwgAcDs } from "./convert/dwgAcDs";
import { openDwgSections } from "./convert/dwgR2007";
import { readDwgHeaderLeadingBefore2007, readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { polylineWidthOf } from "./polylineWidth";
import { DwgBits } from "./convert/dwgBits";
import { dwgSolidEntities, mmPerInsUnit, type DwgAcisModel, type DwgSolidRefusal } from "./dwgSolids";
import { decodeSatCipher } from "./acisSat";
import { makeViewportFields } from "../engine/scene/layout";
import { collectImportedPatterns, dxfPairsFromDwgDefinition,
  type ImportedHatchPattern } from "./dxfHatchPattern";
import type { DrawingPattern } from "../engine/hatch/pattern";
import { hatchPatternsDraftLacks } from "./hatchPatternLoss";
// ⚠ The same tolerance and the same edge rules `dxfImport.ts` uses — one module, so they cannot drift.
import { HATCH_TOL, hatchArcEdgeRun, hatchEllipseEdgeRun, hatchSplineEdgeRun } from "./hatchEdges";
import { readDwgMaterial } from "./dwgMaterial";
import {
  DWG_TYPE_PFACE_FACE,
  DWG_TYPE_PFACE_VERTEX,
  DWG_TYPE_POLYFACE,
  readDwgPfaceVertex,
  readDwgPolyface,
  type DwgPolyfaceRead,
} from "./dwgPolyface";
import { polyfaceMesh } from "./dxfMesh";
import { meshEntitiesFor, openEdgesOf } from "./meshImport";
import { DWG_VIEWPORT_STATUS } from "./dwgLayout";
import { ACAD_BY_BLOCK, ACAD_BY_LAYER, ACAD_GLOBAL, acadMaterialId, materialFromAcad, type MaterialLoss } from "./acadMaterial";
import type { Material } from "../engine/scene/material";
import {
  DWG_LINEWEIGHT_BYBLOCK,
  DWG_LTYPE_BY_HANDLE,
  dwgEntityColour,
  dwgFormatOf,
  dwgReaderVerified,
  type DwgFormatArg,
  dwgIsR2013Plus,
  dwgIsR2018Plus,
  dwgLinetypeFlagName,
  dwgLineweightMm,
  dwgObjectHandles,
  readDwgArc,
  readDwgAttribute,
  readDwgBlockControl,
  readDwgBlockHeader,
  readDwgClasses,
  readDwgDictionary,
  readDwgDimension,
  readDwgDimensionRecord,
  readDwgEntityHandles,
  dwgReleaseName,
  readDwgEntityOwner,
  readDwgHatch,
  readDwgImage,
  readDwgInsert,
  readDwgLayer,
  readDwgLayout,
  readDwgLeader,
  readDwgLine,
  readDwgLwPolyline,
  readDwgMLeader,
  readDwgMText,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPolyline,
  readDwgSimpleEntity,
  readDwgSortEntsTable,
  readDwgSpatialFilter,
  readDwgSpline,
  readDwgText,
  readDwgVertex,
  readDwgViewport,
  type DwgArc,
  type DwgAttribute,
  type DwgCommonEntity,
  type DwgDimension,
  type DwgHatch,
  type DwgImage,
  type DwgLayer,
  type DwgLeader,
  type DwgLwPolyline,
  type DwgMLeader,
  type DwgMText,
  type DwgObjectLocation,
  type DwgPolyline,
  type DwgSimpleEntity,
  type DwgSortEntsTable,
  type DwgSpline,
  type DwgText,
  type DwgViewport,
  readDwgCommonEntity,
  readDwgInlineAcis,
  readDwgEntryName,
  readDwgDimStyle,
  readDwgDimStyleBefore2010,
  dwgLeaderStyleHandle,
  dwgEedItems,
  DWG_TYPE_DIMSTYLE,
  type DwgDimStyle,
  readDwgTextStyle,
  dwgTextStyleHandle,
  dwgMLeaderHandles,
} from "./convert/dwg";
import type { DimOverrides, DimStyle } from "../engine/scene/dimStyle";
import type { TextStyle } from "../engine/scene/textStyle";
import { acadFontXdata, collectTextStyles, type AcadTextStyleRecord } from "./textStyleImport";
import { keepDrafterBlocks } from "./importBlocks";
import {
  ACAD_DIMSTYLE_DEFAULTS,
  ACAD_DIMSTYLE_GROUPS,
  acadDimVarKind,
  collectDimStyles,
  acadDimGroupValue,
  mleaderOverridesFromAcad,
  dimOverridesFromAcad,
  type AcadDimVars,
} from "./dimStyleImport";

/**
 * ⚠⚠ **THE FIRST DWG GEOMETRY THAT BECOMES A DRAFT ENTITY. LINE ONLY.**
 *
 * Sixteen types have readers and none of them had ever produced anything a
 * drafter could look at. **A per-handle comparison proves the BYTES are right;
 * it cannot prove the chain from bytes to a drawing exists at all** — and that
 * gap is where this project's shipped defects have lived: an entity that
 * typechecked, passed the whole suite and drew nothing; a mirror stored
 * correctly and drawn as a rotation.
 *
 * So this is deliberately one type, end to end, rather than sixteen types
 * halfway.
 *
 * ## ⚠ WHAT THIS DOES NOT DO, AND THE NUMBERS ARE EXACT
 *
 * `basement.dwg` holds **2,290 LINEs: 104 in model space and 2,186 inside block
 * definitions.** ⚠ **Only the 104 arrive here.** The other 2,186 need block
 * definitions and the INSERTs that place them — `readDwgInsert` resolves all 230
 * of those to the right block, but nothing yet builds a `BlockDefinition`. **A
 * drawing imported through this function is missing 95% of its lines and says
 * so** in `unmapped`, rather than looking complete.
 *
 * ⚠ Every other entity type is counted, not converted. Nothing is silently
 * dropped.
 */
/**
 * A paper SHEET read out of a DWG — the same shape `dxfImport.ts` returns, so
 * `mergeDwg` and `mergeDxf` can add sheets the same way.
 *
 * ⚠ `paper` is in the DRAWING'S OWN UNITS, taken from §20.4.84's limits rather
 * than from its millimetre pair. See `readDwgLayout`.
 */
export interface DwgImportedLayout {
  name: string;
  paper: { width: number; height: number };
  entities: Entity[];
}

export interface DwgImportResult {
  /**
   * ⛔ The patterns the FILE defines, matching `DxfImportResult.patterns`. A
   * hatch whose name Draft's shipped library lacks draws as a solid blob, and
   * the DWG record carries the geometry to draw it properly — §20.4.75's
   * definition lines, which `readDwgHatch` keeps.
   *
   * ⚠ Normalised and de-duplicated through the SAME converter the DXF door
   * uses, so one drawing saved two ways defines the same patterns. That is what
   * `dwgImport.test.ts`'s twin asserts.
   */
  patterns: DrawingPattern[];
  /** Model-space entities, in object-map order. */
  entities: Entity[];
  /**
   * ⚠ Block definitions, with their geometry in the definition's OWN
   * coordinates — built before the references that name them, because a
   * reference to a definition that does not exist yet draws nothing.
   */
  blocks: BlockDefinition[];
  /** Every layer the drawing names, whether or not an entity uses it. */
  layers: Layer[];
  /**
   * ⚠⚠ Objects READ but not turned into a Draft entity, by §20.3 type code.
   * **This is the honest half of the result** — it is large by design, and it
   * shrinks as types are mapped rather than as bugs are fixed.
   */
  unmapped: Map<number, number>;
  /**
   * ⚠ Type code → the name the drawing's own class list gives it, for the codes
   * at 500 and above. Fixed types below 500 are absent: their meaning does not
   * vary and the code identifies them.
   *
   * ⚠⚠ **Not decoration — the report cannot be correct without it.** Class codes
   * are per drawing, so any list of "types not worth reporting" written in
   * numbers is a list that means something else in the next file.
   */
  unmappedNames: Map<number, string>;
  /** Objects whose preamble did not parse at all. */
  unreadable: number;
  /**
   * ⛔⛔ **The drawing's 3D SOLIDS AND SURFACES** — `3DSOLID`, `REGION`, `BODY`
   * and the `*SURFACE` classes — read from their ACIS models (`dwgSolids.ts`).
   * Until 2026-09-24 every one was counted in `unmapped`: the library model
   * arrived as 2,131 flat objects while its building was 731 solids.
   *
   * `placed` counts DWG OBJECTS placed (one can become more than one Draft
   * body); `refused` counts the rest BY REASON, and each reason is a sentence
   * the drafter reads. ⚠ **They are no longer in `unmapped`**, so the two
   * reports cannot count one object twice.
   */
  solids: { placed: number; triangles: number; refused: Map<DwgSolidRefusal, number> };
  /**
   * ⚠⚠ Entities the FILE marks hidden — §20.2's invisibility field, the DWG's
   * form of DXF's group 60.
   *
   * ⚠ **The reader has read this field all along and the importer discarded
   * it.** `readDwgCommonEntity` has returned `invisible` since it was written;
   * nothing ever asked. See `Entity.hidden` for what it costs.
   */
  hiddenCount: number;
  /**
   * ⚠⚠ Block references the file CLIPS, brought in whole.
   *
   * **36 of `6200-004 GUEST ROOM.dwg`'s 309 references — 12%.** Draft has
   * `BlockRefEntityFields.clip` and `XCLIP` creates one, so this is a reading
   * gap rather than a model gap; §20.4.x's `SPATIAL_FILTER` hangs three
   * dictionary hops off the reference (xdictionary → `ACAD_FILTER` → `SPATIAL`)
   * and this reader has no dictionary support at all.
   *
   * ⚠ **Counted before it is read, deliberately.** The reference arrives showing
   * MORE than the drawing showed — nothing is missing, there is extra — **which
   * looks exactly like a correct import.** The silence is the defect and the
   * reading is the feature, and they separate: this removes the harm today.
   *
   * ⚠ The DXF exporter has reported this loss all along
   * (`dxfExport.degraded.xclip`). **Its honesty outward is what made the inward
   * silence easy to miss** — a reader grepping `xclip` finds a careful comment
   * and concludes it is handled.
   */
  clippedReferences: number;
  /**
   * ⚠⚠ §7.5c's image definitions this DWG holds and Draft cannot read — the
   * one door that is entirely absent on the DWG side.
   *
   * **Counted before it is read**, which is `clippedReferences`' shape and for
   * its reason: the drawing arrives showing LESS than it holds, silently. The
   * lookup is provable — `ACAD_IMAGE_DICT` in the root dictionary, then its
   * entries — but §20.4.81's `IMAGEDEF` layout has **no witness in any file we
   * own**, so a reader past this point could not be held to anything.
   */
  imageDefinitions: number;
  /**
   * ⚠ An `ACAD_IMAGE_DICT` that was FOUND and could not be followed. Separate
   * from zero images on purpose — collapsing them is the defect that makes a
   * broken reader indistinguishable from an empty drawing.
   */
  imageDefinitionsRefused: number;
  /**
   * §7f: references whose `mode` Draft DEFAULTED because the file's own flag
   * contradicts its own pathname.
   *
   * ⛔⛔ **ALWAYS 0 SINCE 2026-09-19.** The contradiction was
   * `readDwgBlockHeader` consuming two bits the record does not carry; with them
   * gone, `xrefOverlaid` is read and nothing is assumed. The DXF door has always
   * reported 0. **So the echo this feeds no longer fires from either importer.**
   *
   * ⚠ Kept rather than removed, and this is the shape of the decision: the
   * evidence is SIX references from one office's two drawings, which is enough
   * to stop guessing and not enough to prove the field is at that offset in
   * every DWG ever written. A reader that has to guess again has somewhere to
   * say so, and `XrefSource.modeDefaulted` still comes back off disk for
   * drawings saved before that day.
   *
   * ⚠ Counted per REFERENCE rather than per file — each carries its own mode,
   * unlike an image path where ten placements are one repair. **The drafter's
   * action is "check which of these should nest", which is one action over a
   * set**, so the echo fires once per import with this count.
   */
  xrefModeAssumed: number;
  /**
   * ⚠⚠ Hatches whose pattern name Draft does not have, by name.
   *
   * **They print as a solid black blob** — an unknown name falls through to a
   * solid fill in the renderer and the plot, which is the better of the two
   * wrong answers and was never reported. **219 of 329 hatches across the
   * five real drawings**, `Amalagtive_template.dxf` the worst proportionally.
   *
   * ⚠⚠ **DATED: as of 2026-09-11 this map is EMPTY for all three corpus
   * drawings.** The shipped library grew to eight patterns and covers everything
   * those files use, so the 219-of-329 count records what was true when it was
   * taken and not what a drafter meets today. It is kept because the measurement
   * is correct about its moment — re-take it before quoting it as current.
   * See `hatchPatternLoss.ts`.
   */
  unknownPatterns: Map<string, number>;
  /**
   * ⚠⚠ §9's SHEETS, each with its own geometry — kept apart from `entities` for
   * the reason `dxfImport.ts`'s `ImportedLayout` records: a `Layout` owns its
   * geometry in its own `EntitySpace`, and merging a title block through the
   * model-space path drops it into the middle of the building.
   *
   * ⚠ **The MODEL tab is not one of these.** It is a LAYOUT object like the
   * others and names `*Model_Space`; its limits read 12 × 9 against a stated
   * 24 × 36, which is nobody's paper.
   *
   * ⚠⚠ **This replaces a `paperSpaceSkipped` counter that lived about an hour.**
   * Twelve block references were being dropped and reported as *"not
   * supported"*; the counter made the sentence true, and carrying the sheets
   * makes the loss stop existing. **Fix first, then see what needs saying** —
   * the note and its catalogue keys come out with this.
   */
  layouts: DwgImportedLayout[];
  /**
   * ⚠⚠ Block references REFUSED because placing them would make a definition
   * contain itself. **Zero in `basement.dwg`** — maximum nesting depth is 1 and
   * there are no cycles — but CAD programs refuse self-referential blocks, so a
   * non-zero count here means either a damaged file or a wrong ownership
   * resolution, and those are very different things.
   */
  cyclicReferences: number;
  /**
   * ⚠⚠ **Attribute values dropped because their tag was already taken.**
   *
   * A DWG lets one INSERT carry several attributes with the SAME tag, and a
   * title block's revision rows are exactly that: this drawing's two title
   * blocks each hold 23 attributes under 13 distinct tags, repeating
   * `00.00.00` and `-` once per revision row. **Draft's `attributes` is a
   * `Record<string, string>`**, so the model cannot hold them — the first
   * occurrence in the file's own order is kept and the rest are counted here.
   *
   * ⚠ This is a loss in the ENTITY MODEL, not in the reader: all 119 attributes
   * are read correctly and 21 of them have nowhere to go. **Counted rather than
   * overwritten in silence**, so §13.2 has a number to report.
   *
   * ⚠⚠ **WHAT §13.2 SHOULD SAY, because "21 attributes collapsed" means nothing
   * to a drafter:** *a title block keeps its FIRST revision row and loses the
   * rest.* That names the case they will actually meet. **The count is the
   * measurement; that sentence is the report**, and whoever wires this importer
   * into `mergeImport.ts` should use it rather than the number.
   *
   * ⚠ Ruled by the PM rather than fixed here: `BlockRefEntityFields.attributes`
   * is read by the properties panel, the DXF exporter and serialisation, and
   * **nothing else in Draft produces a duplicate tag** — so widening a shipped
   * type for one importer is scoped work, not a fix. Import-only, so a drafter
   * cannot lose data they already had, only fail to gain some.
   */
  attributesCollapsed: number;
  /**
   * MTEXT whose inline formatting was reduced to the plain runs Draft can hold.
   *
   * ⚠⚠ **THE SAME FACT `dxfImport` REPORTS, from the other format, and the DWG
   * path was silent about it because the reduction never happened here.** While
   * the markup was kept verbatim there was genuinely nothing to report — the
   * reader had lost nothing, it had corrupted everything — so `unmodelledCodes`
   * was the wrong instrument and stayed quiet. *A loss is reported where it is
   * observable*, and it only became observable once the text was reduced.
   *
   * ⚠ Counted with `losesInlineFormatting`, the DXF path's own predicate, so
   * the two formats cannot drift about what counts as a loss.
   */
  mtextFormatting: number;
  /** Polylines whose width tapers — `DxfImportResult.polylineWidthsVarying`, by the same rule (`polylineWidthOf`). */
  polylineWidthsVarying: number;
  /**
   * LINEAR dimensions whose rotation is neither an axis nor their points'
   * direction — `DxfImportResult.dimensionsApproximated`, from the same
   * predicate (`readRotatedDimension`) and reported in the same sentence.
   */
  dimensionsApproximated: number;
  /**
   * ⛔ The file's DIMENSION STYLES as Draft's (0.6.7) — `dimStyleImport.ts`,
   * one mapping for both readers. Each imported dimension names one of these
   * by id (its name); `mergeImport` lands them, a style the drawing already
   * has by that name winning.
   */
  dimStyles: DimStyle[];
  /**
   * Per variable, by the format's own name: how many styles, and how many
   * dimensions' own `DSTYLE` overrides, set it to something Draft cannot hold.
   */
  dimStyleLosses: Map<string, number>;
  /** DIMSTYLE records the reader could not parse; their dimensions take Draft's default style. */
  dimStylesUnread: number;
  /**
   * ⛔ The file's TEXT STYLES as Draft's (0.6.7) — `textStyleImport.ts`, the
   * mapping `dxfImport` uses. A text, an attribute definition and a dimension
   * style (`DIMTXSTY`) name one by id (its name).
   */
  textStyles: TextStyle[];
  /** Per setting (`VERTICAL`, `BACKWARDS`, `UPSIDE-DOWN`, `BIGFONT`): how many styles set it. */
  textStyleLosses: Map<string, number>;
  /** Per shape font Draft drew in another face: that face (a stack) and how many styles use it. */
  fontSubstitutions: Map<string, { face: string; styles: number }>;
  /**
   * §7.2. Linetypes this drawing NAMES that Draft does not have, so they draw
   * solid.
   *
   * ⚠⚠ **NOT split into simple and complex the way `dxfImport` splits it, and
   * the reason is THIS READER rather than the format.** A DXF's LTYPE record
   * carries group 74 beside each dash, so the DXF path can say *"and this one
   * draws text along the line"*. §20.4.56 carries the same fact and
   * **`readDwgLayer`'s table walk reads only the LTYPE record's NAME** — the
   * dashes and their element types are in the file and nothing here parses
   * them yet.
   *
   * ⚠ Said that way deliberately: *"the DWG reader does not read this yet"*
   * invites somebody to close it, where *"a DWG cannot say"* would be false and
   * would close the question wrongly.
   */
  linetypeUndefined: number;
  /**
   * §9. DISTINCT layers that a sheet viewport hides and Draft will show.
   *
   * ⚠ Distinct LAYERS across every viewport, not one per viewport: a layer
   * frozen in three viewports is one layer to a drafter and one to this count.
   */
  viewportFrozenLayers: number;
  /**
   * §13.2. The file's version when it is older than any Draft has CHECKED, or
   * `null`.
   *
   * ⚠⚠ **Since 2026-09-24 that is older than R2004.** The real 2004 and 2007
   * drawings were each imported against the same model saved as 2018 and match
   * it (`dwgR2004Import.test.ts`, `dwgR2007Import.test.ts`), so neither is
   * "untested" any more. The note below is the state before, kept for why.
   *
   * ⛔⛔ **A COVERAGE STATEMENT, NOT A SUSPECTED DEFECT.** `dwgIsR2010Plus` is
   * false for AC1018 (R2004) and older, and **nothing refuses those files** —
   * they take the reader's pre-R2010 path. That path is **20 `if (r2010Plus)`
   * branches and 26 ternaries whose false side nothing in the suite reaches**:
   * hardcoding the predicate to `true` passes all 10,204 tests, and mutating
   * the pre-R2010 type sentinel at 8 sites, the pre-R2010 length read and the
   * pre-R2010 handle stream all survive.
   *
   * ⚠⚠ **The corpus cannot close this** — AC1024 ×1, AC1027 ×18, AC1032 ×2, and
   * nothing older exists to test with. So the drafter is TOLD rather than
   * refused: *untested is not broken*, that path was written from the
   * specification, and a refusal would turn a possibly-correct import into a
   * certain failure.
   *
   * ⚠ **Both strings, not the code alone.** The release designation lives in a
   * table in `convert/dwg.ts`; handing the command layer only `"AC1018"` would
   * make it re-derive what the reader has already read.
   */
  untestedVersion: { code: string; release: string } | null;
  /**
   * ⛔⛔ **The drawing's MATERIALS** (`docs/internal/MATERIALS_SCOPE.md` §8) — every
   * `MATERIAL` object but the two reserved names, in the file's order,
   * referenced or not: `DxfImportResult.materials`' rule, through the same
   * converter (`materialFromAcad`), so one drawing saved both ways lands the
   * same table under the same ids.
   *
   * ⚠ Until 2026-10-02 every one was counted in `unmapped` (`readDwgMaterial`
   * was written and nothing called it). A MATERIAL the reader cannot frame
   * still is — reported, never dropped.
   *
   * ⚠⚠ **No entity names one yet.** §20.4.2's per-entity material handle is
   * read and discarded by `readDwgCommonEntity`; resolving it is MAT-7's, and
   * every corpus entity measured inherits (`materialFlags` 0, by layer).
   */
  materials: Material[];
  /** What the materials held that Draft does not read — REPORTED by name. */
  materialLosses: Set<MaterialLoss>;
}

/**
 * The layer an entity belongs to, by name.
 *
 * ⚠ A line whose layer handle names nothing goes to layer `0`, which every
 * drawing has — **rather than to a layer invented from a handle**, which would
 * put real geometry on a layer the drafter cannot find in the list.
 */
/**
 * §7c's xref clip for one reference, or why there is none.
 *
 * ## ⚠⚠ THREE DICTIONARY HOPS, MATCHED BY NAME AND NEVER BY HANDLE
 *
 * ```
 * INSERT ──► extension dictionary ──► "ACAD_FILTER" ──► "SPATIAL" ──► SPATIAL_FILTER
 * ```
 *
 * In `6200-004 GUEST ROOM.dwg` those four handles are `0x5C526`, `0x5C527`,
 * `0x5C528`, `0x5C529` — **consecutive, and following that would be the
 * coincidence this reader has been burned by twice.** The chain is walked by
 * name.
 *
 * ## ⚠⚠ THE BOUNDARY IS IN NEITHER THE BLOCK'S SPACE NOR THE WORLD'S
 *
 * `inverseBlockTransform`, read as **three rows of four**, maps it into the
 * definition's own coordinates — which is where `BlockRefEntityFields.clip`
 * lives, so the clip travels with the reference exactly as its geometry does.
 * **Verified against 31 blocks' stated extents**; see `readDwgSpatialFilter`.
 *
 * ⚠ `refused` is returned beside the answer rather than swallowed: **a clip
 * this could not follow is a reference showing more than the drawing did**, and
 * it has to stay countable. A reader that returns `undefined` for both "no clip"
 * and "a clip I could not read" cannot report the second.
 */
function dwgReferenceClip(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  common: DwgCommonEntity,
  objectAt: (handle: number) => Uint8Array | null,
  filterType: number,
): { clip?: XClip; refused: boolean } {
  const refs = readDwgEntityHandles(data, fmt, common);
  if (!refs?.xdictionary) return { refused: false };

  const step = (handle: number, key: string): number | undefined => {
    const bytes = objectAt(handle);
    if (!bytes) return undefined;
    return readDwgDictionary(bytes, fmt, r2013Plus)?.entries.get(key);
  };
  const filterDict = step(refs.xdictionary, "ACAD_FILTER");
  if (filterDict === undefined) return { refused: false };
  const spatial = step(filterDict, "SPATIAL");
  // ⚠ Past this point a clip EXISTS and we failed to follow it, which is the
  // difference between "no clip" and "a clip I could not read".
  if (spatial === undefined) return { refused: true };
  const bytes = objectAt(spatial);
  if (!bytes) return { refused: true };
  const filter = readDwgSpatialFilter(bytes, fmt, r2013Plus, filterType);
  if (!filter || filter.boundary.length < 2) return { refused: true };

  const m = filter.inverseBlockTransform;
  const at = (x: number, y: number): Point => ({
    x: m[0] * x + m[1] * y + m[3],
    y: m[4] * x + m[5] * y + m[7],
  });
  /**
   * ⚠ Two points is a RECTANGLE stated as opposite corners — §20.4.94's own
   * convention and the one §20.4.80's image clip uses. **A two-point loop would
   * enclose nothing**, which is the reading that silently hides everything.
   */
  const loop =
    filter.boundary.length === 2
      ? [
          at(filter.boundary[0][0], filter.boundary[0][1]),
          at(filter.boundary[1][0], filter.boundary[0][1]),
          at(filter.boundary[1][0], filter.boundary[1][1]),
          at(filter.boundary[0][0], filter.boundary[1][1]),
        ]
      : filter.boundary.map(([x, y]) => at(x, y));
  return { clip: { loop, enabled: filter.displayed }, refused: false };
}

export function dwgLayerIdFor(
  data: Uint8Array,
  fmt: DwgFormatArg,
  common: DwgCommonEntity,
  layerNames: ReadonlyMap<number, string>,
): string {
  const refs = readDwgEntityHandles(data, fmt, common);
  const name = refs ? layerNames.get(refs.layer) : undefined;
  return name && name.length > 0 ? name : "0";
}

/**
 * ⚠⚠ **THE SEAM.** A DWG line is three doubles per end in world coordinates; a
 * Draft line is two 2D points and a layer. **This one function is the whole
 * crossing**, and it is exported so it can be tested against the DXF importer's
 * output without a three-megabyte drawing in the repository.
 *
 * ⚠ The Z components are dropped, and that is a real loss on a 3D drawing —
 * Draft's `LineEntity` is planar. It is not reported yet because nothing in
 * `basement.dwg` has a non-zero Z, and a channel with nothing to say is worse
 * than none. **The day a drawing needs it, §13.2 has the `approximated`
 * channel for exactly this.**
 */
export function dwgLineEntity(
  line: { start: [number, number, number]; end: [number, number, number] },
  layerId: string,
  nextId: () => EntityId,
): Entity {
  const { start, end } = line;
  return makeLine(nextId(), { x: start[0], y: start[1] }, { x: end[0], y: end[1] }, layerId);
}

/** §20.4.1's entmode: 2 is a model-space entity with no owner handle. */
const ENTMODE_MODEL = 2;

/**
 * ⚠⚠ **A DWG spline in EITHER of its two shapes, as a Draft entity.**
 *
 * Draft's `SplineEntity` carries both representations and enforces the choice
 * in the type system: **when `nurbs` is present it IS the curve** and `points`
 * is meaningless. So the mapping is direct rather than lossy:
 *
 * - §20.4.40's **scenario 1** — control points and knots — becomes `nurbs`.
 * - ⚠⚠ **Scenario 2 — fit points — becomes `points`, and MUST NOT become
 *   `nurbs`.** A curve interpolates its fit points and merely approaches its
 *   control points; **treating the 16 fit-point splines' points as a control
 *   net would produce a curve that passes NEAR the right places and through
 *   none of them.** Plausible on screen, wrong everywhere, and no count catches
 *   it.
 *
 * ⚠ The DWG stores tangents as normalised VECTORS and Draft as angles. A zero
 * vector means **no tangent constraint**, not one pointing along +X, so it maps
 * to `undefined` rather than to `0`.
 *
 * ⚠ `weights` is omitted when the curve is not rational — Draft reads an absent
 * `weights` as all-1, and an explicit array of ones would be the same curve
 * described more expensively.
 */
export function dwgSplineEntity(
  spline: DwgSpline,
  layerId: string,
  nextId: () => EntityId,
): Entity {
  const angleOf = (v: [number, number, number]): number | undefined =>
    v[0] === 0 && v[1] === 0 ? undefined : Math.atan2(v[1], v[0]);
  const base = {
    id: nextId(),
    type: "spline" as const,
    layerId,
    closed: spline.closed,
    ...DEFAULT_APPEARANCE,
  };
  if (spline.scenario === 2) {
    const start = angleOf(spline.startTangent);
    const end = angleOf(spline.endTangent);
    return {
      ...base,
      points: spline.fitPoints.map(([x, y]) => ({ x, y })),
      ...(start === undefined ? {} : { startTangent: start }),
      ...(end === undefined ? {} : { endTangent: end }),
    } as Entity;
  }
  const nurbs = {
    degree: spline.degree,
    controls: spline.controlPoints.map(([x, y]) => ({ x, y })),
    knots: [...spline.knots],
    ...(spline.rational && spline.weights.length ? { weights: [...spline.weights] } : {}),
  };
  /**
   * ⛔⛔ **THE COMPATIBILITY POLYLINE, which this importer left EMPTY and the DXF
   * one has always filled.** Found 2026-09-09 comparing a DWG with its own DXF
   * twin: every spline came back `points: []` here and sampled there — **1,769
   * splines in `basement.dwg` and 6,740 in another real drawing.**
   *
   * ⚠⚠ **It is not the curve and never was.** `SplineEntity` is explicit —
   * *"§5.8's fit points, and meaningless when `nurbs` is present … when `nurbs`
   * is set, it IS the curve"* — so nothing on screen was ever wrong, which is
   * exactly why this survived. `dxfImport` says what it IS for: *"the sampled
   * polyline kept ONLY so that a reader of an older Draft, or anything not yet
   * taught about `nurbs`, still has geometry rather than nothing."* **A DWG
   * saved to `.amdr` and opened by such a reader had nothing at all.**
   *
   * ⚠ The SAME two functions the DXF importer calls, deliberately: a second
   * sampling rule here would give a drawing and its twin different fallbacks,
   * and this file has already paid for two readers answering one question.
   *
   * ⚠ A sample that yields fewer than two points is dropped rather than stored —
   * a one-point polyline is not a fallback, it is a dot where a curve was.
   * **This differs from `dxfImport` deliberately**: that path refuses the whole
   * ENTITY, and here the curve still has its `nurbs` and still draws, so losing
   * only the fallback is the smaller loss.
   *
   * ⚠⚠ **UNEXERCISED BY THE CORPUS, and a mutation says so**: replacing the
   * check with a bare `sampled` kills no test, because no spline in either
   * drawing samples to fewer than two points. *It is a guard against an input
   * this project has never seen, kept because the alternative is storing a dot,
   * and named here so nobody reads its survival as coverage.*
   */
  const sampled = sampleBSplineWithin(
    { degree: nurbs.degree, controls: nurbs.controls, knots: nurbs.knots, ...(nurbs.weights ? { weights: nurbs.weights } : {}) },
    defaultSampleTolerance({ degree: nurbs.degree, controls: nurbs.controls, knots: nurbs.knots }),
  ).points;
  return {
    ...base,
    points: sampled.length >= 2 ? sampled : [],
    nurbs,
  } as Entity;
}

/**
 * §20.4.85's LWPOLYLINE as a Draft polyline.
 *
 * ⚠ **A bulge belongs to the vertex it LEAVES**, and §20.4.85 stores the bulges
 * as their own run after all the vertices. A polyline with fewer bulges than
 * vertices — which is legal — takes 0 for the rest, and a reader that zipped the
 * two lists from the end would put every arc on the wrong segment.
 *
 * ⚠ `width` is the world-space rendered width, and is set only when the record
 * actually carries one: §20.4.85's constant width is present only when the flag
 * says so, and a stored 0 would mean "hairline" rather than "unset".
 *
 * ⛔ And its per-vertex widths (flag 32), which until fix/093 were read and
 * dropped: `polylineWidthOf`, the DXF reader's rule — one value on every
 * segment is a constant width, a taper is counted (`noteVaryingWidth`).
 */
export function dwgPolylineEntity(
  polyline: DwgLwPolyline,
  layerId: string,
  nextId: () => EntityId,
  noteVaryingWidth: () => void = () => {},
): Entity {
  const vertices: PolyVertex[] = polyline.points.map(([x, y], i) => ({
    x,
    y,
    bulge: polyline.bulges[i] ?? 0,
  }));
  const closed = (polyline.flag & 0x200) !== 0;
  const { width, varying } = polylineWidthOf(
    polyline.constWidth,
    polyline.widths.map(([start, end]) => ({ start, end })),
    closed,
  );
  if (varying) noteVaryingWidth();
  return {
    id: nextId(),
    type: "polyline" as const,
    layerId,
    vertices,
    // ⚠ 0x200, derived from the twin — §20.4.85 does not document it. See
    // `dwgArcPolyline.test.ts`.
    closed,
    ...(width ? { width } : {}),
    ...DEFAULT_APPEARANCE,
  } as Entity;
}

/** §20.4.18's ARC. ⚠ Radians on both sides — the DXF's degrees never appear here. */
export function dwgArcEntity(arc: DwgArc, layerId: string, nextId: () => EntityId): Entity {
  return makeArc(
    nextId(),
    {
      center: { x: arc.center[0], y: arc.center[1] },
      radius: arc.radius,
      startAngle: arc.startAngle,
      endAngle: arc.endAngle,
    },
    layerId,
  );
}

/** §20.4.20's CIRCLE. */
export function dwgCircleEntity(
  entity: DwgSimpleEntity,
  layerId: string,
  nextId: () => EntityId,
): Entity {
  return makeCircle(nextId(), { x: entity.point[0], y: entity.point[1] }, entity.radius, layerId);
}

/**
 * §20.4.39's ELLIPSE.
 *
 * ⚠ Draft stores the major axis **endpoint relative to the centre**, which is
 * exactly what the DWG's semi-major axis vector is — so nothing is converted.
 * ⚠⚠ §20.4.39's start and end are **eccentric anomalies in radians already**,
 * unlike every other angle in this format, and Draft's `startParam`/`endParam`
 * are parameters rather than angles. **The one pair that must NOT be converted.**
 */
export function dwgEllipseEntity(
  entity: DwgSimpleEntity,
  layerId: string,
  nextId: () => EntityId,
): Entity {
  return makeEllipse(
    nextId(),
    {
      center: { x: entity.point[0], y: entity.point[1] },
      major: { x: entity.vector[0], y: entity.vector[1] },
      ratio: entity.axisRatio,
      startParam: entity.start,
      endParam: entity.end,
    },
    layerId,
  );
}

/**
 * §20.4.42's RAY and §20.4.43's XLINE.
 *
 * ⚠ Draft holds both as one type with a flag, for the reason `entity.ts` gives:
 * they are the same geometry with one end. **`ray` is sparse** — absent means
 * infinite both ways — so an XLINE must not carry `ray: false`.
 */
export function dwgConstructionEntity(
  entity: DwgSimpleEntity,
  ray: boolean,
  layerId: string,
  nextId: () => EntityId,
): Entity {
  return {
    id: nextId(),
    type: "xline" as const,
    at: { x: entity.point[0], y: entity.point[1] },
    dir: { x: entity.vector[0], y: entity.vector[1] },
    ...(ray ? { ray: true as const } : {}),
    layerId,
    ...DEFAULT_APPEARANCE,
  } as Entity;
}

/**
 * §20.4.16's 2D POLYLINE — the OLD-STYLE polyline, whose vertices are separate
 * objects.
 *
 * ⚠⚠ **This is not §20.4.85's LWPOLYLINE.** A LWPOLYLINE holds its points
 * inline; a 2D POLYLINE owns a run of VERTEX objects and a SEQEND, which is why
 * this drawing has 84 VERTEX and 45 SEQEND records for 38 polylines. **Draft has
 * one polyline entity and both become it**, so the two DWG shapes converge here
 * and nowhere earlier.
 */
export function dwgOldPolylineEntity(
  polyline: DwgPolyline,
  vertices: readonly { point: [number, number, number]; bulge: number; startWidth?: number; endWidth?: number }[],
  layerId: string,
  nextId: () => EntityId,
  noteVaryingWidth: () => void = () => {},
): Entity {
  // ⚠ §20.4.16's flag word, whose bit 0 IS the DXF's closed bit here — unlike
  // §20.4.85's, where the closed bit is 0x200 and undocumented.
  const closed = (polyline.flags & 1) !== 0;
  /**
   * ⛔ Widths (fix/093) — `polylineWidthOf`, the DXF reader's rule: the header's
   * start / end are the default, and a VERTEX states its own when either of its
   * two is non-zero (a DWG vertex has no "absent"; LibreDWG's DXF writes a
   * vertex's 40 / 41 on the same condition).
   */
  const { width, varying } = polylineWidthOf(
    0,
    vertices.map((v) => (v.startWidth || v.endWidth ? { start: v.startWidth ?? 0, end: v.endWidth ?? 0 } : {})),
    closed,
    { start: polyline.startWidth, end: polyline.endWidth },
  );
  if (varying) noteVaryingWidth();
  const e = makePolyline(
    nextId(),
    vertices.map((v) => ({ x: v.point[0], y: v.point[1], bulge: v.bulge })),
    closed,
    layerId,
  );
  return width ? ({ ...e, width } as Entity) : e;
}

/**
 * §20.4.35's SOLID as a filled area.
 *
 * ⚠⚠ **THE FOURTH CORNER IS STORED BEFORE THE THIRD.** A SOLID's corners go
 * round the shape as 1, 2, **4, 3** — groups 10, 11, 13, 12 — so walking them in
 * file order draws a bow-tie: two triangles crossing at the centre, filled, in
 * roughly the right place. **Draft's DXF importer takes them in the same
 * corrected order, for the same reason.**
 *
 * ⚠ Draft has no SOLID entity; it carries one as a hatch with the `SOLID`
 * pattern, which is what the DXF importer does. **Two implementations of the
 * same decision, and they agree without sharing code** — but if that decision
 * ever changes, both have to.
 *
 * ⚠ A degenerate SOLID fills nothing and returns `null`: three collinear
 * corners are still three points, so the test is AREA rather than count.
 */
export function dwgSolidEntity(
  entity: DwgSimpleEntity,
  layerId: string,
  nextId: () => EntityId,
): Entity | null {
  const [a, b, d, c] = entity.corners;
  if (!a || !b || !c || !d) return null;
  const loop: { x: number; y: number }[] = [];
  for (const [x, y] of [a, b, c, d]) {
    const last = loop[loop.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) > 1e-12) loop.push({ x, y });
  }
  if (loop.length < 3) return null;
  let twiceArea = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i]!;
    const q = loop[(i + 1) % loop.length]!;
    twiceArea += p.x * q.y - q.x * p.y;
  }
  if (Math.abs(twiceArea) < 1e-12) return null;
  return {
    id: nextId(),
    layerId,
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], [loop], { patternName: "SOLID" }),
  } as Entity;
}

/**
 * §8.11's MULTILEADER — one Draft leader per LEADER_LINE.
 *
 * ⚠⚠ **One object, several entities, and `dxfImport` made the same choice for
 * the same reason**: an mleader can carry more than one arrow off a single
 * note, and Draft's leader is one arrow with one bend. **Matching the DXF's
 * split is what lets the two importers be compared at all** — 125 leader lines
 * across 116 records in `6200-004`, and the other reader produces 125 too.
 *
 * ⚠ The first goes back as the entity; the rest are appended to `alsoPlace`,
 * so every leader off one note lands in the same space.
 *
 * ⛔⛔ **THE NOTE ARRIVES NOW, and this paragraph used to say it could not.** It
 * read: *"No text. §20.4.86's content block sits past the leaders and is not
 * read yet, so these import text-less."* **116 leaders imported with nothing
 * written on them** against 122 of 163 in the DXF twin — `PEMKO 369-DP`,
 * `GLAZING TAPE`, `3/16" CAULKING`. An arrow pointing at nothing.
 *
 * ⚠⚠ **The content block still is not parsed, and it turned out not to be
 * needed.** R2007+ moves every string in an object to the STRING STREAM at its
 * far end, so the note is reachable without walking the block that holds it.
 * *The cheaper route existed because of a rule this file already knew and had
 * written down elsewhere.*
 *
 * ⚠ A multileader with no note still imports text-less — a state §8.11 allows,
 * and the same one `dxfImport` produces for the mleaders carrying no `340`.
 */
export function dwgMLeaderEntities(
  mleader: DwgMLeader,
  layerId: string,
  nextId: () => EntityId,
  alsoPlace: Entity[],
  /** What the MULTILEADER draws, as its leaders' overrides — `mleaderOverridesFromAcad` (0.6.7). */
  drawn: DimOverrides = {},
): Entity | null {
  const built: Entity[] = [];
  for (const line of mleader.leaders) {
    // ⚠ Two points is the minimum that points at anything — the same refusal
    // `dwgLeaderEntity` and the DXF importer both make.
    if (line.points.length < 2) continue;
    const [head, elbow] = line.points.map(([x, y]) => ({ x, y }));
    built.push({
      id: nextId(),
      layerId,
      ...DEFAULT_APPEARANCE,
      /**
       * ⛔⛔ **THE NOTE GOES ON THE FIRST LINE ONLY, and the comment here first
       * claimed the opposite.** It read *"every leader line off one note carries
       * the note"* — reasoned, not measured, and **wrong**: one annotation with
       * two arrows would draw its words twice, overlapping, because Draft's
       * leader is one arrow carrying its own text.
       *
       * ⚠ Measured against the twin: 116 records make **127** leader lines, and
       * the DXF importer leaves exactly **11** of them empty — the eleven extra
       * arrows. Attaching the note to all of them gave 2 empties where the twin
       * has 11. *The count of what is MISSING was the thing that showed it.*
       */
      ...makeDimensionFields("leader", head!, elbow!, elbow!, {
        // ⚠⚠ **`plainFromMText`, the DXF path's own reducer** — its note says
        // *"ONE reducer, not two"*, and this is the second caller it was
        // written for. The stream hands back MTEXT source: measured against the
        // twin, 32 of 127 notes carried an `\A1;` alignment code and the two
        // readers disagreed on exactly those.
        textOverride: built.length === 0 ? plainFromMText(mleader.text) : "",
        /**
         * ⛔⛔ **THE LANDING, parsed by the reader since it was written and
         * thrown away** — the horizontal shoulder the note sits on. The DXF
         * twin carries it on **127 of 127** leaders and this path carried it on
         * none. *The fourth producer-with-no-consumer in this importer, and the
         * cheapest of them: the value was already on the wire.*
         *
         * ⚠ Zero is OMITTED rather than written. An override of 0 is a shoulder
         * of no length; an absent field is *"this note does not override the
         * style"*. **They are different statements** and only the second is
         * true of a leader that never set one.
         */
        ...(line.landing > 0 || Object.keys(drawn).length
          ? { overrides: { ...drawn, ...(line.landing > 0 ? { leaderLanding: line.landing } : {}) } }
          : {}),
      }),
    } as Entity);
  }
  if (!built.length) return null;
  alsoPlace.push(...built.slice(1));
  return built[0];
}

/**
 * §7.6a's WIPEOUT — a region that HIDES what is under it, from §20.4.80's IMAGE.
 *
 * ## ⚠⚠ THE BOUNDARY IS IN IMAGE SPACE AND ITS Y RUNS DOWN
 *
 * The world point for a boundary point `(x, y)` in pixels, with the image
 * `W × H` pixels across:
 *
 *     insert + U·(x + 0.5) + V·(H − y − 0.5)
 *
 * ⚠ **Written in the GENERAL form even though every wipeout is 1 × 1**, where
 * it collapses to the DXF importer's `V·(0.5 − y)`. That file learned this the
 * hard way: its comment described the 1 × 1 special case *as though it were the
 * rule*, and a real IMAGE — `640 × 480`, boundary running `−0.5 … 639.5` —
 * contradicts it. **The formula was never wrong; only its explanation was, and
 * the explanation is what the next reader generalises from.**
 *
 * ⚠⚠ The obvious `V·(y + 0.5)` is not a near miss. On the real records it is
 * out by the whole width of the image — 76.9 units — so the mask lands
 * somewhere else entirely and hides the wrong thing.
 *
 * ⚠ **Clipping OFF means the WHOLE image rectangle, not "no mask."** A wipeout
 * with the flag clear still hides its full extent, and reading it as *nothing*
 * would silently drop the mask — the exact failure a mask exists to prevent.
 *
 * ⚠ A `boundaryType` of 1 is a RECTANGLE stated as two opposite corners, not a
 * two-point polygon, which would be a degenerate loop enclosing no area.
 */
export function dwgWipeoutEntity(
  image: DwgImage,
  layerId: string,
  nextId: () => EntityId,
): Entity | null {
  const [ix, iy] = image.insert;
  const [ux, uy] = image.u;
  const [vx, vy] = image.v;
  // ⚠ Both vectors zero is a wipeout with no extent: a broken RECORD, so this
  // is `null` rather than a shape Draft cannot hold.
  if (Math.hypot(ux, uy) < 1e-12 && Math.hypot(vx, vy) < 1e-12) return null;
  const [w, h] = image.size;

  const at = (x: number, y: number): Point => ({
    x: ix + ux * (x + 0.5) + vx * (h - y - 0.5),
    y: iy + uy * (x + 0.5) + vy * (h - y - 0.5),
  });

  const b = image.boundary;
  let loop: Point[];
  if (!image.clipping || b.length < 2) {
    loop = [at(-0.5, -0.5), at(w - 0.5, -0.5), at(w - 0.5, h - 0.5), at(-0.5, h - 0.5)];
  } else if (image.boundaryType === 1) {
    const [[x0, y0], [x1, y1]] = [b[0], b[1]];
    loop = [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
  } else {
    loop = b.map(([x, y]: [number, number]) => at(x, y));
    /**
     * ⚠ A closing point that REPEATS the first carries a zero-length edge for
     * every consumer downstream. The DXF importer drops it for the same reason;
     * whether a DWG repeats it is not something either format guarantees, so it
     * is checked rather than assumed either way.
     */
    const first = loop[0];
    const last = loop[loop.length - 1];
    if (loop.length > 2 && Math.hypot(last.x - first.x, last.y - first.y) < 1e-9) loop.pop();
  }

  // A mask enclosing no area hides nothing — a broken record, like a degenerate
  // SOLID, and counted as unmapped rather than dropped.
  if (loop.length < 3 || Math.abs(shoelace(loop)) < 1e-12) return null;

  return {
    id: nextId(),
    layerId,
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], [loop], { patternName: "SOLID" }),
    mask: true,
  } as Entity;
}

/**
 * §20.4.75's HATCH as a Draft hatch.
 *
 * ⚠⚠ **Draft's `Loop` is a `Point[]`, so a curved boundary must be FLATTENED.**
 * That is a §13.2 `approximated` loss and it is real: an arc boundary becomes a
 * polyline at `HATCH_TOL`. It is done by building the real entity and calling
 * `flatten` on it — **not by a second tessellator** — so an imported boundary
 * curves exactly the way the same curve drawn in Draft would.
 *
 * ⚠ `boundaryIds` is empty and that is correct rather than a shortcut: Draft's
 * hatches reference the entities they were built from so that moving a boundary
 * recalculates the fill, and **an imported hatch was built from nothing in this
 * drawing.**
 *
 * ⚠ `loops[0]` is the outer boundary and the rest are islands, which is what
 * §20.4.75's multiple paths mean.
 */
export function dwgHatchEntity(
  hatch: DwgHatch,
  layerId: string,
  nextId: () => EntityId,
): Entity | null {
  const loops: { x: number; y: number }[][] = [];
  for (const path of hatch.paths) {
    const points: { x: number; y: number }[] = [];
    if (path.polyline.length >= 2) {
      for (const run of flatten(makePolyline("h" as EntityId, path.polyline, path.closed, layerId), HATCH_TOL)) {
        points.push(...run);
      }
    }
    for (const segment of path.segments) {
      if (segment.kind === "line") {
        points.push({ x: segment.a[0], y: segment.a[1] }, { x: segment.b[0], y: segment.b[1] });
      } else if (segment.kind === "arc") {
        /**
         * ⛔⛔ **THE CLOCKWISE FLAG WAS READ AND NEVER USED** until 2026-10-18,
         * so every clockwise arc edge took the complemented angles at face value
         * — the defect `dxfImport.ts` had fixed, still live here. Measured on a
         * real drawing read both ways: a wall hatch ezdxf gives as 266.70 came
         * back as 170.82, and all twelve of the file's nineteen hatches that
         * have a clockwise arc edge were wrong.
         * The rule is now `hatchEdges.ts`'s, which both readers call.
         */
        points.push(...hatchArcEdgeRun({
          center: { x: segment.center[0], y: segment.center[1] },
          radius: segment.radius,
          start: segment.start,
          end: segment.end,
          ccw: segment.ccw,
        }));
      } else if (segment.kind === "ellipse") {
        /**
         * ⚠⚠ The same clockwise rule — and the stated values are ANGLES, which
         * this used as ellipse PARAMETERS. They agree only at the quarter turns,
         * so a partial ellipse edge at any other angle was drawn short or long.
         * ⚠ No real DWG to hand has an ellipse edge; that these are the same
         * numbers as DXF's groups 50/51 is the format's mapping, not a
         * measurement. `dxfHatchOracle.test.ts` feeds this function the values
         * ezdxf wrote.
         */
        const run = hatchEllipseEdgeRun({
          center: { x: segment.center[0], y: segment.center[1] },
          major: { x: segment.major[0], y: segment.major[1] },
          ratio: segment.ratio,
          start: segment.start,
          end: segment.end,
          ccw: segment.ccw,
        });
        // ⚠ An edge describing no ellipse refuses the hatch: the caller counts
        // a `null` as unmapped, where a loop with a side missing would fill the
        // wrong region in silence.
        if (!run) return null;
        points.push(...run);
      } else {
        /**
         * ⛔⛔ **THIS WAS THE CONTROL POLYGON until 2026-10-18** — the control
         * points pushed as the boundary's vertices, on the argument that
         * evaluating the curve "would be a second spline evaluator". It need
         * not be: `engine/geometry/bspline.ts` already evaluates DXF's SPLINE,
         * and a B-spline does not pass through its interior control points, so
         * the polygon filled a different region — 27% too much on a circle
         * quadrant stated as a NURBS — and reported nothing. The note called
         * the hull "stated"; nothing a drafter sees stated it.
         *
         * ⚠ Now the curve, through `hatchEdges.ts`, which the DXF reader calls
         * on the same numbers. An edge describing no curve refuses the hatch,
         * as a broken ellipse edge does.
         */
        const tangent = ([x, y]: [number, number]) => ({ x, y });
        const run = hatchSplineEdgeRun({
          degree: segment.degree,
          rational: segment.rational,
          periodic: segment.periodic,
          knots: segment.knots,
          controls: segment.controls.map(([x, y]) => ({ x, y })),
          weights: segment.weights,
          fitPoints: segment.fitPoints.map(([x, y]) => ({ x, y })),
          startTangent: tangent(segment.startTangent),
          endTangent: tangent(segment.endTangent),
        });
        if (!run) return null;
        points.push(...run);
      }
    }
    // ⚠ Consecutive duplicates come from segments sharing an endpoint, which
    // every closed boundary does at each corner.
    const loop: { x: number; y: number }[] = [];
    for (const p of points) {
      const last = loop[loop.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-12) loop.push(p);
    }
    if (loop.length >= 3) loops.push(loop);
  }
  if (!loops.length) return null;
  return {
    id: nextId(),
    layerId,
    ...DEFAULT_APPEARANCE,
    ...makeHatchFields([], loops, {
      /**
       * ⛔ The pattern's ORIGIN: the first definition line's base point, in
       * world axes — `dxfImport`'s reading of groups 43/44, for the same
       * reason. The store's definition is relative to that same family, so its
       * base point is the origin; without it every hatch came back anchored at
       * (0, 0), including the ones Draft's own DWG writer places elsewhere.
       */
      ...(!hatch.solidFill && hatch.definition.length
        ? { patternOrigin: { x: hatch.definition[0]!.origin[0], y: hatch.definition[0]!.origin[1] } }
        : {}),
      patternName: hatch.solidFill ? "SOLID" : hatch.name,
      ...(hatch.solidFill ? {} : { patternAngle: hatch.angle, patternScale: hatch.scale }),
      islandMode: hatch.style === 1 ? "outer" : hatch.style === 2 ? "ignore" : "normal",
    }),
  } as Entity;
}

/**
 * §20.4.38's VIEWPORT as Draft's `viewport` — a window in a sheet looking into
 * model space.
 *
 * ⚠⚠ **Returns `null` for the PAPER SPACE'S OWN VIEW, which every layout has and
 * which is not a drafter's window.** A sheet carries two VIEWPORT records: the
 * window, and a degenerate one describing the sheet's own extent.
 *
 * ⚠ **The test is a RELATIONSHIP, not a flag**, and `dxfImport.ts` records why:
 * *"the test is geometric because `id`, `status` and the flags were all measured
 * to fail on one of the five real layouts."* The own view is the one whose model
 * view IS its paper window — same centre, same height, **scale exactly 1**.
 * Measured here on all ten records across three drawings: five own views, five
 * real windows, one of each per sheet.
 *
 * ⚠ The reasoning is reused and the code is not: those are DXF group codes and
 * these are §20.4.38's fields, and a hand copy would be a third implementation
 * of a rule that already ships.
 */
export function dwgIsPaperSpaceOwnView(viewport: DwgViewport): boolean {
  const [cx, cy] = viewport.center;
  const [vx, vy] = viewport.viewCenter;
  if (!(viewport.height > 0) || !(viewport.viewHeight > 0)) return false;
  return (
    Math.abs(vx - cx) < 1e-9 &&
    Math.abs(vy - cy) < 1e-9 &&
    Math.abs(viewport.viewHeight - viewport.height) < 1e-6
  );
}

export function dwgViewportEntity(
  viewport: DwgViewport,
  layerId: string,
  nextId: () => EntityId,
): Entity | null {
  const [cx, cy] = viewport.center;
  const [vx, vy] = viewport.viewCenter;
  /**
   * ⚠ A window with no height shows nothing and is a real loss, unlike the own
   * view above — which is why the two nulls are separated: the own view is
   * filtered by {@link dwgIsPaperSpaceOwnView} BEFORE this is called, so a null
   * from here can be counted honestly.
   */
  if (!(viewport.height > 0) || !(viewport.viewHeight > 0)) return null;
  return {
    id: nextId(),
    layerId,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(
      { x: cx, y: cy },
      viewport.width,
      viewport.height,
      {
        target: { x: vx, y: vy },
        /**
         * ⚠⚠ **The scale is what makes it a window rather than a rectangle**, and
         * a wrong one looks entirely plausible — a drawing at the wrong size
         * inside a correct border. Paper height over model height, checked
         * against the twin: 0.02083, 0.02035 and 0.00406, exact.
         */
        scale: viewport.height / viewport.viewHeight,
        /**
         * ⚠ §20.4.38's status bits — the DXF reference's group 90, which
         * `dxfImport.ts` reads `locked` from too. ⛔ No viewport in any file
         * here is locked or off (10 of 10 clear), so both are read from the
         * format's documentation and held only by Draft's own writer's round
         * trip (`dwgExportLayouts.test.ts`); `docs/formats/DWG_WRITER_GAPS.md` item 13 asks.
         */
        locked: (viewport.statusFlags & DWG_VIEWPORT_STATUS.LOCKED) !== 0,
        on: (viewport.statusFlags & DWG_VIEWPORT_STATUS.OFF) === 0,
      },
    ),
  } as Entity;
}

/**
 * §20.4.47's LEADER as a Draft dimension of kind `leader`.
 *
 * ⚠⚠ **NOT a new entity type.** §8.11's leader is *"a kind of dimension rather
 * than an entity of its own, which is what makes it small"* — the dimension
 * style already decides its arrowhead and its text, and the renderer, the DXF
 * export, plotting, the palette and grip editing all handle it already. **This
 * mapping is the same one `dxfImport.ts` makes from a DXF `LEADER` record**, so
 * a leader arriving by either route becomes the same entity.
 *
 * ⚠ `textOverride` is EMPTY rather than absent: §8.11 reads an absent override
 * as *"just the measurement"*, and a leader measures nothing.
 *
 * ⚠ The LANDING — the last span, from the elbow to the text — rides as an
 * override because the file states it and Draft's style would otherwise supply
 * its own, moving the note away from the line pointing at it.
 *
 * ## ⚠⚠ WHAT THE CORPUS SHOWED, WHICH IS ALMOST NOTHING
 *
 * `readDwgLeader` was verified against **two leaders**, and those two appear
 * byte-identical in all three real drawings because both inherit them from
 * the same template. **The sample is two, seen three times** — and every field
 * had exactly ONE value across them: annotation type `3` (none), path type `0`
 * (straight), text box `0 × 0`, hookline false, **arrowhead off**. No branch of
 * anything here has been seen twice. They were read; they were not varied.
 *
 * ## ⚠⚠ AND IF YOU ARE ABOUT TO GREP `DimType`, READ THE WHOLE DECLARATION
 *
 * I reported four times that Draft had no leader entity and that adding one was
 * an open design question. **It was neither** — `"leader"` is the NINTH of
 * eleven `DimType` members and has been since long before this reader existed.
 * **I missed it by reading the declaration through a 40-line window**: it runs
 * to 65 lines because of long doc comments *between* members, so the first
 * eight fitted and eight became "the list". That premise survived into a
 * ruling and fifteen files of a duplicate entity type, all reverted, and was
 * caught only by tripping over `dxfImport.ts`'s own `LEADER` case.
 *
 * ⚠ **A window is an exclusion, and an exclusion is invisible in what it
 * returns.** Open `src/engine/scene/dimension.ts` to its end.
 */
export function dwgLeaderEntity(
  leader: DwgLeader,
  layerId: string,
  nextId: () => EntityId,
): Entity | null {
  const points = leader.points.map(([x, y]) => ({ x, y }));
  // ⚠ Two points is the minimum that points at anything; one is an arrowhead
  // with no direction, and the DXF importer refuses the same case.
  if (points.length < 2) return null;
  const [head, elbow, tail] = points;
  const landing = tail ? Math.hypot(tail.x - elbow!.x, tail.y - elbow!.y) : 0;
  return {
    id: nextId(),
    layerId,
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("leader", head!, elbow!, elbow!, {
      textOverride: "",
      ...(landing > 0 ? { overrides: { leaderLanding: landing } } : {}),
    }),
  } as Entity;
}

/** §20.4.31's POINT. */
export function dwgPointEntity(
  entity: DwgSimpleEntity,
  layerId: string,
  nextId: () => EntityId,
): Entity {
  return makePoint(nextId(), { x: entity.point[0], y: entity.point[1] }, layerId);
}

/**
 * §20.4.46's MTEXT as a Draft text.
 *
 * ⚠⚠ **THE ATTACHMENT IS THE FIELD THAT MOVES THE NOTE.** §20.4.46's group 71
 * is 1–9 in reading order — Top/Middle/Bottom × Left/Centre/Right — and it is
 * NOT a TEXT's group 72/73. **Draft's DXF importer had exactly this defect: it
 * read MTEXT's 71 through TEXT's rule, went looking for a group 11 an MTEXT does
 * not have, and put every note at (0,0).**
 *
 * ⚠ `wrapWidth` is set only when the record carries a reference rectangle. A
 * stored 0 means "no wrapping", and passing it through would wrap every line to
 * zero width.
 *
 * ⛔⛔ **THE CONTENT IS PARSED HERE, AND THE SENTENCE THAT USED TO STAND HERE IS
 * WHY EVERY DWG MTEXT REACHED PAPER AS ITS OWN MARKUP.** It read: *"The content
 * is MTEXT's own markup, kept verbatim. Draft's `plainFromMText` strips it at
 * the point of display, and stripping it here would throw away the paragraph and
 * font codes the drawing actually carries."*
 *
 * ⛔ **Nothing strips it at the point of display.** `plainFromMText` and
 * `parseMText` have no caller in `src/engine/` or `src/ui/` at all — the only
 * mention in the renderer is `plotGlyphs.ts`, which says the OPPOSITE and relies
 * on it: *"the breaks arrive from MTEXT's `\P`, which `plainFromMText` converts
 * on import — so the reader gained a capability this function was never told
 * about."* Two comments in one repository, pointing at each other, and the stage
 * one of them named did not exist.
 *
 * ⚠⚠ **A comment describing an INTENTION reads exactly like one describing the
 * code.** This one named a real function and a real reduction and was wrong only
 * about WHERE, which is why it survived review and a rewrite of this file.
 *
 * ⚠⚠ **What a drafter got**, driven in the built app by the Drive session on
 * 2026-09-10 and read out of the plotted PDF as text rather than as a
 * screenshot: `basement.dwg`'s 24x36 sheet stamped
 * `\pxqd;{\fHaettenschweiler|b0|i0|c0|p34;NOT FOR CONSTRUCTION}` across it, and
 * the instrument-of-service notice printed with its font spec inline. The
 * ~40-character prefix is also counted for WRAP, so the real words are pushed
 * out of their title-block cells.
 *
 * ⚠ Measured across the corpus, model space + blocks + layouts, by asking
 * whether `parseMText` would change the stored string: **97 of 461 texts in
 * `basement.dwg`, 86 of 349 in `6200-004 GUEST ROOM.dwg`, 17 of 376 in
 * `Amalagtive_template.dwt` — and 0 of 421, 0 of 321, 0 of 336 in their DXF
 * twins.** The twins are the control and they are why this is the reader.
 *
 * ⚠ `runs` come with the reduction rather than after it: §8.2's per-run
 * formatting is the same scan, so a DWG title block that plotted plain now
 * plots bold where the drawing says bold. Attached only when non-empty, which
 * is `dxfImport`'s own rule at its MTEXT.
 */
export function dwgTextEntity(
  mtext: DwgMText,
  layerId: string,
  nextId: () => EntityId,
): Entity {
  const attach = mtext.attachment;
  const h: TextHAlign = attach ? (["left", "center", "right"] as const)[(attach - 1) % 3]! : "left";
  const v: TextVAlign = attach
    ? (["top", "middle", "bottom"] as const)[Math.floor((attach - 1) / 3)]!
    : "baseline";
  /**
   * ⚠⚠ **PARSED, not stripped** — `dxfImport` does exactly this at its own
   * MTEXT, and `parseMText(raw).content` is byte-identical to what
   * `plainFromMText` returns because the latter calls the former. *One reducer,
   * not two*, which is the note `plainFromMText` already carries.
   */
  const parsed = parseMText(mtext.text);
  return {
    ...makeText(
      nextId(),
      { x: mtext.insertion[0], y: mtext.insertion[1] },
      parsed.content,
      mtext.height,
      layerId,
      {
        rotation: Math.atan2(mtext.xAxis[1], mtext.xAxis[0]),
        hAlign: h,
        vAlign: v,
        ...(mtext.rectWidth > 0 ? { wrapWidth: mtext.rectWidth } : {}),
      },
    ),
    // ⚠ Only when there are any — absent `runs` is what every consumer saw
    // before §8.2, and it is the DXF path's rule at the same field.
    ...(parsed.runs.length ? { runs: parsed.runs } : {}),
  };
}

/**
 * §20.4.3's TEXT as a Draft text.
 *
 * ⚠⚠ **`dxfImport`'s TEXT rule, applied to the same fields**: when either
 * alignment code is set, the ALIGNMENT point is the text's real position and
 * the insertion point is where the writing application computed the left end of
 * the baseline to be. Measured on the 224 real ATTRIB and ATTDEF bodies in
 * `draft-fixtures/dwg-blocks-real.json`, which share this record: **all 218 justified
 * ones store an alignment point that differs from their insertion point.**
 * Reading the insertion point there would move every centred label left by
 * half its own width.
 *
 * ⚠ The same codes the DXF reader maps, mapped the same way — 1 centre and 2
 * right; 1 bottom, 2 middle and 3 top — so a TEXT means one thing whichever
 * door it came through. ⚠ The width factor, oblique and the aligned/fit
 * justifications (3, 5) have no Draft field and are not carried, **exactly as
 * `dxfImport` does not carry them**; a loss report for them belongs to both
 * readers at once, not to this one.
 *
 * ⚠ An EMPTY value is still a text here, unlike the DXF reader's *"nothing to
 * draw"*: that rule returns null, which this reader counts as unmapped, and a
 * record the drafter could select in another CAD program is not an unsupported
 * one.
 */
export function dwgPlainTextEntity(text: DwgText, layerId: string, nextId: () => EntityId): Entity {
  const aligned = text.hAlign !== 0 || text.vAlign !== 0;
  const at = aligned ? text.alignment : text.insertion;
  return makeText(nextId(), { x: at[0], y: at[1] }, text.value, text.height, layerId, {
    rotation: text.rotation,
    hAlign: text.hAlign === 1 ? "center" : text.hAlign === 2 ? "right" : "left",
    vAlign: text.vAlign === 1 ? "bottom" : text.vAlign === 2 ? "middle" : text.vAlign === 3 ? "top" : "baseline",
  });
}

/**
 * §20.4.4's ATTRIB and §20.4.5's ATTDEF as a Draft text.
 *
 * ⚠⚠ **An ATTDEF is a TEXT that knows it is a FIELD** (§7.4), and Draft stores
 * it as exactly that — the same text entity carrying a tag. Draft's DXF
 * importer reached the same conclusion for the same reason, and the two paths
 * agree without sharing code.
 *
 * ⚠ **A TEXT's alignment is not an MTEXT's attachment.** §20.4.3's group 72 is
 * the horizontal alignment and 73 the vertical, with 0 meaning left and
 * BASELINE — not "top". An MTEXT read through this rule is the defect that put
 * every note at the origin; **this is the other side of that fence and the
 * codes genuinely are alignments here.**
 *
 * ⚠ §20.4.4's group 70 carries the modes: 1 invisible, 2 constant, 4 verify,
 * 8 preset. They are sparse on the entity, so an ordinary attribute's file is
 * unchanged by the field existing.
 *
 * ## ⛔⛔ TWO FIELDS THIS READ WRONGLY UNTIL 2026-09-23 — both `dxfImport`'s rule, now applied here too
 *
 * 1. **The position.** It read the INSERTION point for every attribute, and a
 *    justified one's insertion point is where the writing application computed
 *    the LEFT END OF THE BASELINE to be — not where the drafter anchored it.
 *    Measured over the corpus: **every justified attribute body, 349 ATTDEFs
 *    and 480 ATTRIBs, stores an alignment point that differs from its insertion
 *    point**, and the DXF twins name the ALIGNMENT point as group 11, which
 *    `dxfImport` reads. So a centred room number arrived half its own width to
 *    the left, and a right-aligned one a whole width — `dwgPlainTextEntity`'s
 *    rule, which had been written for TEXT beside this function and not applied
 *    to it.
 * 2. **An ATTDEF's content.** It read the PROMPT, on the note *"an ATTDEF has
 *    no value"*. **It has one: §20.4.3's value is the DEFAULT**, the first
 *    string, and it is what `TextEntity.content` holds (§7.4) and what
 *    `dxfImport` reads from group 1. Measured: the default differs from the
 *    prompt on 437 of the 507 ATTDEFs an ATTRIB answers, and 351 ATTRIBs
 *    carry their ATTDEF's default unchanged. So a reference with no value for
 *    a tag drew the question instead of the answer.
 *
 * `dwgImport.test.ts` holds both against the DXF twins of three drawings.
 */
/**
 * ⛔ An attribute's words: a MULTI-LINE one's are its embedded MTEXT's, as
 * MTEXT (0.6.7) — `dxfImport`'s `dxfRecordText` rule, for the definition and
 * for an INSERT's value alike.
 */
export function dwgAttributeValue(attribute: DwgAttribute): string {
  return attribute.mtext !== undefined ? parseMText(attribute.mtext).content : attribute.value;
}

export function dwgAttributeEntity(
  attribute: DwgAttribute,
  layerId: string,
  nextId: () => EntityId,
): Entity {
  const h: TextHAlign = attribute.hAlign === 1 ? "center" : attribute.hAlign === 2 ? "right" : "left";
  const v: TextVAlign =
    attribute.vAlign === 1 ? "bottom" : attribute.vAlign === 2 ? "middle" : attribute.vAlign === 3 ? "top" : "baseline";
  const at = attribute.hAlign !== 0 || attribute.vAlign !== 0 ? attribute.alignment : attribute.insertion;
  return {
    ...makeText(
      nextId(),
      { x: at[0], y: at[1] },
      // ⚠ For an ATTDEF this is its DEFAULT value — see (2) above. The prompt
      // has no field of its own: Draft's tag is its prompt (§7.4).
      dwgAttributeValue(attribute),
      attribute.height,
      layerId,
      { rotation: attribute.rotation, hAlign: h, vAlign: v },
    ),
    tag: attribute.tag,
    ...(attribute.flags & 1 ? { attInvisible: true } : {}),
    ...(attribute.flags & 2
      ? { attMode: "constant" as const }
      : attribute.flags & 4
        ? { attMode: "verify" as const }
        : attribute.flags & 8
          ? { attMode: "preset" as const }
          : {}),
  } as Entity;
}

/**
 * §2.11's `CMC` as a dimension style's colour: a Draft colour, or null for
 * ByLayer (`0xC0`) and ByBlock (`0xC1`) — Draft's style has one "follow the
 * dimension" value. `0xC3` carries an index, `0xC2` a true colour; before
 * R2004 the colour is the index alone.
 */
export function dwgCmcColour(cmc: { index: number; rgb: number }): string | null {
  const marker = cmc.rgb >>> 24;
  if (marker === 0xc2) return `#${(cmc.rgb & 0xffffff).toString(16).padStart(6, "0")}`;
  if (marker === 0xc3) return aciToHex(cmc.rgb & 0xff);
  if (marker === 0xc0 || marker === 0xc1) return null;
  return aciToHex(cmc.index);
}

/**
 * One §20.4.68 DIMSTYLE as the variables `dimStyleFromAcad` reads — its
 * numbers, its colours, its strings, and its references resolved to NAMES by
 * `nameOf` (a null handle names nothing: the format's default).
 */
export function dwgDimStyleVars(style: DwgDimStyle, nameOf: (handle: number) => string): AcadDimVars {
  const vars: AcadDimVars = {};
  for (const [name, value] of Object.entries(style.values)) {
    vars[name] = typeof value === "number" ? value : dwgCmcColour(value);
  }
  vars.DIMPOST = style.post;
  vars.DIMAPOST = style.altPost;
  vars.DIMMZS = style.mzs;
  vars.DIMALTMZS = style.altMzs;
  for (const k of ["DIMTXSTY", "DIMLDRBLK", "DIMBLK", "DIMBLK1", "DIMBLK2", "DIMLTYPE", "DIMLTEX1", "DIMLTEX2"] as const) {
    const ref = style.refs[k];
    vars[k] = ref.value === 0 ? (k === "DIMTXSTY" ? "Standard" : "") : nameOf(ref.value);
  }
  return vars;
}

/**
 * A DWG dimension's `DSTYLE` overrides — the `ACAD` application's EED, the
 * same items `dxfImport` reads from `1001 ACAD` xdata — as variables.
 */
export function dwgDimStyleOverrides(
  common: DwgCommonEntity,
  appNames: ReadonlyMap<number, string>,
  r2007Plus: boolean,
  nameOf: (handle: number) => string,
): AcadDimVars {
  const out: AcadDimVars = {};
  for (const block of common.eed ?? []) {
    if ((appNames.get(block.app) ?? "").toUpperCase() !== "ACAD") continue;
    const items = dwgEedItems(block.data, r2007Plus);
    if (!items) continue;
    let inside = false;
    let code: number | null = null;
    for (const { code: c, value } of items) {
      if (!inside) {
        if (c === 1000 && String(value).toUpperCase() === "DSTYLE") inside = true;
        continue;
      }
      if (c === 1002) {
        if (value === "}") inside = false;
        continue;
      }
      if (code === null) {
        if (c === 1070) code = Number(value);
        continue;
      }
      const name = ACAD_DIMSTYLE_GROUPS.get(code);
      const kind = name ? acadDimVarKind(name) : null;
      if (name && kind === "name") out[name] = c === 1005 ? nameOf(parseInt(String(value), 16)) : String(value);
      else if (name && kind === "colour") out[name] = aciToHex(Number(value));
      // ⚠ `DSTYLE` EED names a variable by its DXF group, and group 50 holds DEGREES — `acadDimGroupValue`.
      else if (name) out[name] = acadDimGroupValue(code, Number(value));
      code = null;
    }
  }
  return out;
}

/**
 * §20.4.24's LINEAR and §20.4.25's ALIGNED dimension as a Draft dimension.
 *
 * ⚠⚠ **A dimension whose text lands right and whose MEASUREMENT is wrong looks
 * like a drawing.** So the measured points, the dimension line's point and the
 * measurement are three separate things here, mapped from three separate
 * fields: **a dimension can be drawn in exactly the right place and report the
 * wrong number, and nothing about its appearance says so.**
 *
 * ⚠ `measurement` is carried from the file rather than recomputed. §8.3 says a
 * text override cannot influence the number a dimension reports — **and the
 * converse matters here: recomputing would silently correct a drawing that
 * disagrees with itself**, which is a decision for a drafter looking at it, not
 * for an importer.
 *
 * ⚠ `axis` is which delta a LINEAR dimension measures, and it cannot be
 * re-derived from the points: §20.4.24's rotation is the dimension line's
 * direction, and a horizontal dimension dragged far above its points still
 * measures X.
 *
 * ⛔⛔ **And the rotation is not always an axis.** Until 0.6.7 any rotation was
 * snapped to the nearer axis — `dxfImport`'s defect exactly, in the same
 * words — so a LINEAR record along its own points came in as a vertical or
 * horizontal dimension: the file's number, carried, on a picture measuring
 * something else, which the first edit then recomputed to the wrong value.
 * `readRotatedDimension` is both readers' answer, so the two formats cannot
 * disagree about one drawing. Null for a rotated record measuring nothing at a
 * non-axis angle; the caller counts it unmapped.
 */
export function dwgDimensionEntity(
  dimension: DwgDimension,
  aligned: boolean,
  layerId: string,
  nextId: () => EntityId,
  /** Count a dimension that came in as its nearest form — `dimensionsApproximated`. */
  noteApproximated: () => void = () => {},
): Entity | null {
  const at = (p: [number, number, number]) => ({ x: p[0], y: p[1] });
  const reading = aligned ? null : readRotatedDimension(at(dimension.first), at(dimension.second), dimension.rotation);
  if (!aligned && !reading) return null;
  if (reading?.approximated) noteApproximated();
  const fields = makeDimensionFields(
      reading ? reading.dimType : "aligned",
      reading ? reading.origin1 : at(dimension.first),
      reading ? reading.origin2 : at(dimension.second),
      at(dimension.definition),
      {
        measurement: dimension.measurement,
        ...(reading?.dimType === "linear" ? { axis: reading.axis } : {}),
        // ⚠ Empty — or `<>` — means "show the measurement", which is not the
        // same as an override of the empty string. The DXF reader's rule.
        ...(dimensionTextOverride(dimension.userText) !== undefined ? { textOverride: dimension.userText } : {}),
      },
    );
  /**
   * ⚠ The drafter's text position, the DXF reader's rule (`movedTextAlong`).
   * §20.4.22's `Flags 1` bit 0 is the OPPOSITE of the DXF's 70 bit 128 — set
   * when the text is NOT user-positioned.
   */
  const mid = dimension.textMidpoint;
  const along =
    mid && (dimension.flags & 1) === 0 ? movedTextAlong(fields, { x: mid[0], y: mid[1] }) : undefined;
  return {
    id: nextId(),
    layerId,
    ...DEFAULT_APPEARANCE,
    ...fields,
    ...(along === undefined ? {} : { textAlong: along }),
  } as Entity;
}

/**
 * §20.4.23's ORDINATE, §20.4.26's 3-point and §20.4.27's 2-line ANGULAR,
 * §20.4.28's RADIUS and §20.4.29's DIAMETER as Draft dimensions — through
 * `dimensionFromDefinition`, **the DXF reader's mapping, not a copy of it**, so
 * one drawing saved as DWG and as DXF comes in as one drawing.
 *
 * ⚠⚠ **Until 0.6.7 all five were counted unmapped** — reported as not
 * supported, with the geometry they measured arriving whole and the dimensions
 * missing. A DWG ANGULAR was the gap docs/internal/RELEASE.md named.
 *
 * ⚠ Each record's points are lettered as the DXF groups are (§20.4.23–§20.4.29
 * use the same numbers), so the mapping is a renaming and nothing more:
 * - **ANG3PT**: `10-pt` on the arc, `13-pt`/`14-pt` the legs, `15-pt` the vertex.
 * - **ANG2LN**: `13-pt`→`14-pt` the first line, `15-pt`→`10-pt` the second,
 *   `16-pt` on the arc — a `2RD`, in the entity's plane as the DXF's 16 is.
 * - **RADIUS**: `10-pt` the centre, `15-pt` on the curve; **DIAMETER**: `10-pt`
 *   the far end, `15-pt` the near one; both placed by the text midpoint (11).
 * - **ORDINATE**: `10-pt` the datum, `13-pt` the feature, `14-pt` the leader's
 *   end; `Flags 2` bit 0 is the DXF's 64, an X ordinate (ACadSharp reads it so).
 *
 * ⚠ The measurement is Draft's, from the points, as the DXF reader's is for
 * these kinds; the record's `Actual measurement` is not carried. ⚠ The
 * DIMSTYLE is not mapped (neither reader maps one): the dimension takes
 * Draft's default style, as its DXF twin does.
 *
 * Null when the mapping refuses the record — degenerate geometry, or a legacy
 * form it cannot hold; the caller counts it unmapped rather than dropping it.
 */
export function dwgDimensionKindEntity(
  read: NonNullable<ReturnType<typeof readDwgDimensionRecord>>,
  layerId: string,
  nextId: () => EntityId,
): Entity | null {
  const at = (p: readonly number[]) => ({ x: p[0]!, y: p[1]! });
  const { body, dimension } = read;
  const text = at(dimension.textMidpoint);
  const definition: DimensionDefinition | null =
    body.type === 0x17
      ? { kind: "angular3pt", arc: at(body.p10), leg1: at(body.p13), leg2: at(body.p14), vertex: at(body.p15) }
      : body.type === 0x18
        ? { kind: "angular2ln", line1: [at(body.p13), at(body.p14)], line2: [at(body.p15), at(body.p10)], arc: at(body.p16) }
        : body.type === 0x19
          ? { kind: "radius", centre: at(body.p10), near: at(body.p15), text }
          : body.type === 0x1a
            ? { kind: "diameter", far: at(body.p10), near: at(body.p15), text, stated: dimension.measurement }
            : body.type === 0x14
              ? { kind: "ordinate", datum: at(body.p10), feature: at(body.p13), leaderEnd: at(body.p14), xType: (body.flags2 & 1) !== 0 }
              : null;
  if (!definition) return null;
  const fields = dimensionFromDefinition(definition, dimensionTextOverride(dimension.userText));
  if (!fields) return null;
  return { id: nextId(), layerId, ...DEFAULT_APPEARANCE, ...fields } as Entity;
}

/** §20.3's LAYER, LINE, INSERT, SPLINE and BLOCK HEADER. */
const TYPE_LAYER = 0x33;
/**
 * §20.4.56's LTYPE record — the linetype TABLE, which nothing read until
 * 2026-09-09. ⚠ Identified from the file rather than from the spec's numbering:
 * `basement.dwg` holds 11 objects of this type and their names are
 * `ByBlock, ByLayer, Continuous, HIDDEN2, HIDDEN4, DASHED…`, which is a linetype
 * table and could not be anything else.
 */
const TYPE_LTYPE = 0x39;

/**
 * §20.4.54's LAYER record onto Draft's `Layer` — the one place the DWG's own
 * words become drawing state.
 *
 * ⚠⚠ **Every field is a DECISION and they are not all the same decision**, which
 * is why this is a function rather than a spread. `dxfImport`'s LAYER branch is
 * the sibling; the differences below are real differences between the two
 * FORMATS, not two readings of one rule.
 */
export function applyDwgLayer(layer: Layer, rec: DwgLayer): void {
  /**
   * ⛔⛔ **A RECORD THAT DID NOT PARSE IS DECLINED WHOLE, and this is the guard
   * that keeps a fix from becoming a worse defect.**
   *
   * `colorKind === "unknown"` means the `CMC`'s marker was neither of §2.11's
   * two, so the read is misaligned — and the flag bits that precede it are then
   * not the flags either. Measured on `6200-004 GUEST ROOM.dwg` (**AC1024**):
   * every layer came back `on: false` with colours that were the same bytes
   * rotated. **Painting that would open the drawing invisible**, which is
   * strictly worse than the uniform white this function exists to fix.
   *
   * ⚠ So the fallback is EXACTLY the old behaviour — `makeLayer`'s defaults,
   * name only — rather than a partial read. *Refuse rather than approximate.*
   *
   * ⛔⛔ **THE GAP THIS PARAGRAPH NAMED IS CLOSED, AND THE PARAGRAPH OUTLIVED
   * IT.** It read: *"it says the reader does not yet understand AC1024's LAYER
   * layout, which is a real gap with a named witness in the corpus."* That was
   * true when written and stopped being true the same day `r2013Plus` was
   * threaded into `readDwgLayer` — **one bit in §20.4.1 that R2013 and later
   * carry and R2010 does not.** `dwgLayerInk.test.ts`'s AC1024 block is now
   * titled *"the version gap is CLOSED"* and asserts 553 colours against the
   * DXF twin.
   *
   * ⚠⚠ **Re-measured 2026-09-18 rather than inferred from the test's title**:
   * `6200-004 GUEST ROOM.dwg` imports 558 layers with **64 distinct colours,
   * 9 frozen, 12 locked, 14 non-plotting and 13 linetypes**. A file this
   * paragraph called unparseable is read in full. *A correction lands in the
   * code and the prose keeps asserting the defect* — the guard below was right
   * throughout; only this claim about WHY it fires had rotted.
   *
   * ⚠ So the guard stays and its meaning narrows: it is now a genuine
   * structural refusal for a record whose `CMC` marker is neither of §2.11's
   * two — a damaged object, or a generation nothing in the corpus witnesses —
   * and **not** a standing statement that some shipped version is unreadable.
   * It is not a tolerance and must not become one.
   */
  if (rec.colorKind === "unknown") return;

  /**
   * ⚠⚠ **The colour is an ACI INDEX and `aciToHex` is the shared palette** —
   * the same function `dxfImport` reaches for, so a `.dwg` and its DXF twin
   * cannot come out different colours. `readDwgLayer` takes the index out of
   * the `CMC`'s RGB long (`0xC30000xx`) because §2.11 says the index itself is
   * *"(always 0)"*.
   *
   * ⚠ **A true colour is NOT an index and must not be run through the palette.**
   * `colorKind === "rgb"` means the marker SAID an explicit RGB (0xC2), and
   * feeding that long to `aciToHex` would read a 24-bit colour as a palette slot
   * and return either nonsense or null. Carried as the RGB it is.
   *
   * ⚠ Neither corpus DWG contains one, so this arm has **no witness** and is
   * written from §2.11 rather than from a file. Said here rather than left to
   * look exercised: a mutation run reports it as unreachable, and that is the
   * truth about the corpus rather than about the code.
   *
   * ⚠ `aciToHex` DECLINES index 7 (`ACI_FOREGROUND`) and anything outside
   * 1..255, returning null — 7 is "whatever the background is not", which
   * `makeLayer`'s default already expresses. **A null is left alone rather than
   * forced**, so a layer Draft cannot colour keeps the default instead of going
   * black on a black canvas.
   */
  if (rec.colorKind === "rgb") {
    layer.color = `#${(rec.color & 0xffffff).toString(16).padStart(6, "0")}`;
  } else {
    const hex = aciToHex(rec.color);
    if (hex !== null) layer.color = hex;
  }

  /**
   * ⚠⚠ **`on` comes from the BIT, not from the colour's sign.** §20.4.54
   * records that the format owner's usual policy is not to report this bit as
   * such, but to negate the colour when the layer is off — so both carry it,
   * and `readDwgLayer` reads both. A reader trusting only the sign would call
   * every layer on.
   * ⚠ That is the opposite of the DXF path, where the negative index IS the
   * signal and there is no bit — the same fact, stored two ways by two formats.
   */
  layer.on = rec.on;
  layer.frozen = rec.frozen;
  layer.locked = rec.locked;
  layer.plot = rec.plotting;
  const layerLineweight = dwgLineweightMm(rec.lineweight);
  if (layerLineweight !== null) layer.lineweight = layerLineweight;

  /**
   * ⛔ **LINEWEIGHT IS DELIBERATELY NOT CARRIED, and this is a refusal rather
   * than an oversight.**
   *
   * `rec.lineweight` is §20.4.54's `Values & 0x03E0`, which is an **ENUM INDEX**
   * into the format's standard-width table — not a width. DXF's group 370 is the
   * width itself, in hundredths of a millimetre, which is why `dxfImport` can
   * hand it straight to `inkOf` and this cannot.
   *
   * ⚠⚠ **The first draft of this function called `dwgLineweight(...)` under a
   * comment saying it was "shared with the entity path". No such function
   * exists** — the entity path reads the byte with `bits.rc()` and stores the
   * raw number, and nothing in this repository has ever converted it. *That
   * comment was an intention describing itself as a description*, which is the
   * class this codebase has been bitten by four times; it is recorded here
   * rather than quietly deleted.
   *
   * ⛔⛔ **THE TABLE NOW EXISTS AND THIS IS STILL A REFUSAL — for the other
   * reason.** The note here read: *"carrying it means introducing a 24-entry
   * table AND a witness that the indices mean what the table says, on a real
   * file."* The table landed on 2026-09-09 and the witness on 2026-09-20:
   * `dwgLineweightMm` is checked entity-for-entity against the DXF twins, and
   * its three sentinels are pinned at 29, 30 and 31.
   *
   * ⚠⚠ **What blocks it is now the FIELD, not the table.** `rec.lineweight`
   * reads a constant `3` on all 848 real layers in drawings whose twins say
   * `370 -3` on every one — and **no five-bit window of any of those layers'
   * `Values` reads 31**, at any shift. So these bits are not the enum's index,
   * and running them through `dwgLineweightMm` would put **0.13 mm on every
   * layer of every DWG**. *A wrong lineweight prints* — the old note's last
   * clause survives its own premise.
   *
   * ⚠ See `readDwgLayer`, which carries the sweep.
   */
}
const TYPE_LINE = 0x13;
const TYPE_INSERT = 0x07;
/** §20.3's fixed code for BLOCK CONTROL — §20.4.51 names the active paper space. */
const TYPE_BLOCK_CONTROL = 0x30;
/** ⚠ §20.3's FIXED code for LAYOUT. **Not the class list's 502** — a drawing
 * REGISTERS `AcDbLayout` as a class whether or not its objects are numbered by
 * it, and looking the name up in §5.8's list does not say which was asked. */
const TYPE_LAYOUT = 0x52;
/** §20.3's fixed code for VIEWPORT — a window in a sheet. */
const TYPE_VIEWPORT = 0x22;
const TYPE_SPLINE = 0x24;
const TYPE_ARC = 0x11;
const TYPE_POINT = 0x1b;
const TYPE_MTEXT = 0x2c;
/** §20.4.3's TEXT. ⚠ Read since 2026-09-23 — see `readDwgText`. */
const TYPE_TEXT = 0x01;
const TYPE_LWPOLYLINE = 0x4d;
const TYPE_ATTRIB = 0x02;
const TYPE_ATTDEF = 0x03;
const TYPE_DIM_LINEAR = 0x15;
const TYPE_DIM_ALIGNED = 0x16;
/**
 * §20.3's other five DIMENSION records — ordinate, 3-point angular, 2-line
 * angular, radius and diameter — read since 0.6.7 through
 * `readDwgDimensionRecord` and `dimensionFromDefinition`.
 */
const TYPE_DIM_KINDS: ReadonlySet<number> = new Set([0x14, 0x17, 0x18, 0x19, 0x1a]);
const TYPE_CIRCLE = 0x12;
const TYPE_ELLIPSE = 0x23;
const TYPE_RAY = 0x28;
const TYPE_XLINE = 0x29;
const TYPE_OLD_POLYLINE = 0x0f;
const TYPE_SOLID = 0x1f;
const TYPE_HATCH = 0x4e;
const TYPE_LEADER = 0x2d;
const TYPE_VERTEX = 0x0a;
/** Every type the importer maps, so the dispatch below and the guard agree. */
/** §20.4.44's DICTIONARY, type `0x2a` — a fixed type, so the code is stable. */
const DWG_DICTIONARY = 0x2a;

const MAPPED = new Set([
  TYPE_VIEWPORT,
  TYPE_LINE,
  TYPE_SPLINE,
  TYPE_ARC,
  TYPE_POINT,
  TYPE_MTEXT,
  TYPE_TEXT,
  TYPE_LWPOLYLINE,
  TYPE_ATTDEF,
  TYPE_DIM_LINEAR,
  TYPE_DIM_ALIGNED,
  ...TYPE_DIM_KINDS,
  TYPE_CIRCLE,
  TYPE_ELLIPSE,
  TYPE_RAY,
  TYPE_XLINE,
  TYPE_OLD_POLYLINE,
  TYPE_SOLID,
  TYPE_HATCH,
  TYPE_LEADER,
]);
const TYPE_BLOCK_HEADER = 0x31;
/** §20.3's STYLE (text style) and APPID records — a DIMSTYLE names one, an EED block the other. */
const TYPE_STYLE = 0x35;
const TYPE_APPID = 0x43;

/**
 * ⚠ §20.4.52 gives model and paper space their own BLOCK HEADERs. **They are
 * spaces, not blocks**, and a definition made from one would be a copy of the
 * drawing inside the drawing.
 */
const isSpace = (name: string) => name.startsWith("*Model_Space") || name.startsWith("*Paper_Space");

/**
 * An entity's OWN ink — colour, lineweight, transparency and linetype, from
 * §20.4.1's common data — as the fields to spread onto it.
 *
 * ⛔⛔ **A FUNCTION because a BLOCK REFERENCE needs it too, and got none of it.**
 * This was inline in the entity path, which an INSERT never reaches — it is
 * built and pushed on a path of its own — so every reference imported from a
 * DWG arrived ByLayer whatever it carried. Measured 2026-09-23 on
 * `basement.dwg` against its DXF twin: the twin's references carry their own
 * grey and 162 ByBlock lineweights; the DWG's carried none. It mattered little
 * while Draft drew ByBlock wrongly anyway — and it is the reference's ink that a
 * ByBlock part now draws with (§7.4).
 */
function commonInk(
  common: DwgCommonEntity,
  data: Uint8Array,
  fmt: DwgFormatArg,
  linetypeNames: ReadonlyMap<number, string>,
): Partial<Entity> {
  let entity: Partial<Entity> = {};
  const ink = dwgEntityColour(common.color, common.rgb);
  if (ink !== null) entity = { ...entity, color: ink };
  /**
   * ⛔⛔ **BYBLOCK IS CARRIED — colour 0, lineweight 30 — and was dropped until
   * 2026-09-23**, by `dxfImport.inkOf`'s rule, which this reader mirrors and
   * which was wrong in the same way: `null` meant "look elsewhere" and the
   * entity was left ABSENT, which is ByLayer — so a ByBlock part of a block
   * drew through its own layer, never through the reference that placed it.
   * The linetype's ByBlock (flag 1) was already carried, below.
   */
  else if (common.color === 0 && common.rgb === null) entity = { ...entity, color: BY_BLOCK };
  const width = dwgLineweightMm(common.lineweight);
  if (width !== null) entity = { ...entity, lineweight: width };
  else if (common.lineweight === DWG_LINEWEIGHT_BYBLOCK) entity = { ...entity, lineweight: BY_BLOCK };
  /**
   * ⛔⛔ **§2.11's TRANSPARENCY, the FOURTH producer-with-no-consumer** — and
   * this one was worse, because until today the producer stopped one line
   * short of producing: `enc()` decoded the word and `readDwgCommonEntity`'s
   * return literal had no slot for it, so the value existed for the length of
   * one expression and then did not.
   *
   * ⚠ Spread only when the word says something, on the rule directly above:
   * writing `transparency: undefined` onto an entity is an override saying
   * "no override", and ByLayer is the ABSENT case here.
   *
   * ⚠ Shares `decodeTransparency` with `dxfImport`, so `basement.dwg` and
   * `basement_v1.dxf` cannot come out with different transparencies — the
   * rule `aciToHex` is held to twenty lines up.
   */
  if (common.transparency !== null) {
    const d = decodeTransparency(common.transparency);
    if (d.kind === "byBlock") entity = { ...entity, transparency: BY_BLOCK };
    else if (d.kind === "value") {
      entity = { ...entity, transparency: d.transparency };
    }
  }
  /**
   * ⛔⛔ **AND THE ENTITY'S OWN LINETYPE, the last of the three.** `basement.dwg`
   * flags **169 entities CONTINUOUS and 51 by handle** — 50 of those `HIDDEN`,
   * exactly what its twin reports — and every one arrived `ByLayer`, so a
   * hidden line on a continuous layer drew solid.
   *
   * ⚠ The handle case resolves the same way the LAYER's does: ask what the
   * handles POINT AT rather than trusting §20.4.2's order, which is almost
   * entirely conditional on flags. Only an LTYPE record is in the table.
   *
   * ⚠⚠ **An unresolved handle stays `ByLayer` rather than guessing** — and
   * that branch is **UNEXERCISED**, measured rather than assumed: a mutant
   * making it answer `Dashed` kills no test, because **every flag-3 entity in
   * both corpus drawings resolves.** Kept because `ByLayer` is the honest
   * answer for a linetype this table does not hold, and named here so its
   * survival is not read as coverage.
   *
   * ⚠ Establishing that took two attempts and the first was wrong in the
   * OTHER direction. The first mutant replaced the whole LOOP with "take the
   * first handle, else guess `Hidden`" — which is a different change, and it
   * passed **by coincidence**: the guess happened to equal the right answer
   * for all 50 of `basement`'s hidden lines. *A mutant that alters more than
   * the decision under test can survive for a reason that has nothing to do
   * with the guard.*
   */
  const flagName = dwgLinetypeFlagName(common.refs.ltypeFlags);
  let styleName = flagName;
  if (common.refs.ltypeFlags === DWG_LTYPE_BY_HANDLE) {
    for (const h of dwgObjectHandles(data, fmt, common.handle)) {
      const found = linetypeNames.get(h);
      if (found) {
        styleName = found;
        break;
      }
    }
  }
  if (styleName !== null) {
    entity = { ...entity, linetype: linetypeByName(styleName)?.name ?? styleName };
  }
  return entity;
}

/**
 * Opens a DWG and returns its model-space lines as Draft entities.
 *
 * Returns `null` if the container cannot be opened — a file that is not a DWG,
 * or a version whose page map this reader does not understand.
 */
/**
 * Whether this drawing holds any 3D model — a 3D solid, region, body or
 * surface (an ACIS model, in its data storage section or its objects), or a
 * polyface mesh.
 *
 * ⚠⚠ **Asked BEFORE `importDwg`, so the caller can load the manifold kernel
 * first.** A solid's plan outline is projected by that kernel, and a solid read
 * while it has not loaded gets none and draws NOTHING in plan — the STEP and
 * 3DM rows load it for the same reason. Asked rather than loaded always,
 * because most drawings hold no solid and the kernel is a WebAssembly fetch.
 */
export function dwgHoldsModels(bytes: Uint8Array): boolean {
  const container = openDwgSections(bytes);
  if (!container) return false;
  const data = container.section("AcDb:AcDsPrototype_1b");
  const records = data ? readDwgAcDs(data) : null;
  if (records?.some((r) => /^(ACIS|ASM) BinaryFile/.test(String.fromCharCode(...r.data.subarray(0, 14))))) return true;
  /**
   * ⛔⛔ **Before R2013 there is no data storage section — the models are
   * INSIDE their objects** (§20.4.41), so the question above answers "no" for
   * every 2004 and 2007 drawing, and their solids were read with the kernel
   * unloaded: 749 placed, none with a plan. Asked of the object map instead —
   * the first REGION, 3DSOLID, BODY or surface-class object answers it.
   */
  const handles = container.section("AcDb:Handles");
  const objects = container.section("AcDb:AcDbObjects");
  const map = handles ? readDwgObjectMap(handles) : null;
  if (!map || !objects) return false;
  const fmt = dwgFormatOf(container.version);
  /**
   * ⛔ And a POLYFACE MESH — §20.4.33, the shape Draft's own writer gives a
   * solid — in ANY version: its plan outline is projected by the same kernel.
   * From R2013 it is the only thing the object map is asked; before, the ACIS
   * types are asked too.
   */
  const r2013 = dwgIsR2013Plus(container.version);
  const types = new Set(r2013 ? [DWG_TYPE_POLYFACE] : [0x25, 0x26, 0x27, DWG_TYPE_POLYFACE]);
  const classSection = r2013 ? null : container.section("AcDb:Classes");
  for (const [code, c] of (classSection ? readDwgClasses(classSection, container.version) : null) ?? []) {
    if (/^(EXTRUDED|LOFTED|REVOLVED|SWEPT|PLANE|NURBS)SURFACE$/.test(c.dxfName)) types.add(code);
  }
  return map.some((row) => types.has(readDwgObjectPreamble(objects, row.offset, fmt)?.type ?? -1));
}

/**
 * ⚠ The name this function had while it answered for ACIS models alone — kept
 * so the tests and notes that name it still reach it. It answers for polyface
 * meshes too since 2026-10-02; new callers use {@link dwgHoldsModels}.
 */
export const dwgHoldsAcisModels = dwgHoldsModels;

export function importDwg(bytes: Uint8Array, nextId: () => EntityId): DwgImportResult | null {
  // ⛔ Only the drafter's blocks leave the reader — `importBlocks.ts` (0.6.7), `dxfImport`'s rule.
  const read = readDwg(bytes, nextId);
  return read && keepDrafterBlocks(read);
}

/**
 * ⚠ `importDwg` WITH every block the file's table holds — `importDxfWithEveryBlock`'s
 * twin, and like it **an instrument, not a door**: for the tests that measure
 * decoding on the records that live in the blocks a drawing does not keep.
 */
export function importDwgWithEveryBlock(bytes: Uint8Array, nextId: () => EntityId): DwgImportResult | null {
  return readDwg(bytes, nextId);
}

/** `importDwg` before `keepDrafterBlocks` — every block the file's table holds. */
function readDwg(bytes: Uint8Array, nextId: () => EntityId): DwgImportResult | null {
  /**
   * ⛔⛔ **The patterns the DWG defines, so the two doors carry the same
   * fidelity.** `DwgHatch.definition` exists precisely so this is possible, and
   * its own docblock says why: *"a drawing imported from DXF carries its own
   * patterns and the SAME drawing imported from DWG does not — one file, two
   * doors, different fidelity, and nothing would say so."* That was written
   * before the DXF side was wired and it described the gap this closes.
   */
  const hatchPatterns: ImportedHatchPattern[] = [];
  /**
   * ⚠ Both containers through one door — R2007's (`dwgR2007.ts`) and the
   * R2004 one R2010+ shares. See `openDwgSections`.
   */
  const container = openDwgSections(bytes);
  if (!container) return null;
  const version = container.version;
  const sectionNamed = (name: string) => container.section(name);
  const objects = sectionNamed("AcDb:AcDbObjects");
  const handles = sectionNamed("AcDb:Handles");
  /**
   * §5.8's class list, read here for ONE reason: `unmapped` is keyed by §20.3
   * type code, and codes from 500 up are assigned PER DRAWING. **A report that
   * filters or names them by number is reading a different type in the next
   * file.** `MULTILEADER` is 514 in all three real drawings and that is a
   * fact about those drawings, not about the format.
   */
  const classSection = sectionNamed("AcDb:Classes");
  const classNames = classSection ? readDwgClasses(classSection, version) : null;
  /**
   * §5.8's code for `SPATIAL_FILTER`, or −1. ⚠ Per DRAWING, never carried over
   * from another file — codes from 500 up are assigned per drawing.
   */
  let spatialFilterType = -1;
  /**
   * §7.6a's WIPEOUT, likewise per drawing.
   *
   * ⚠⚠ **Resolving it here makes the type MAPPED rather than adding a second
   * dispatch** — which is deliberate after `SORTENTSTABLE`: a dispatch placed
   * below the `MAPPED` gate never runs, because the gate counts the type as
   * unmapped and `continue`s first. A wipeout builds an ENTITY, so it has to
   * travel the ordinary path, and the cleanest way in is to stop the gate
   * refusing it.
   */
  let wipeoutType = -1;
  /**
   * §20.4.48's MULTILEADER, per drawing like the two above.
   *
   * ⚠⚠ **One object here becomes MORE THAN ONE entity**, which nothing else in
   * this walk does: a multileader carries a leader LINE per arrow, and Draft's
   * leader is one arrow with one bend. `dxfImport` made the same choice — *one
   * leader per line* — and matching it is what lets the two importers be
   * compared at all.
   */
  let mleaderType = -1;
  /**
   * §20.3's LAYOUT: the fixed `0x52` from R2004 on, and a CLASS before —
   * the real 2000 drawing names it class 502, so a walk for 0x52 found no sheets.
   */
  let layoutType = TYPE_LAYOUT;
  /**
   * The ACIS-bearing types: §20.4's REGION (37), 3DSOLID (38) and BODY (39) by
   * fixed code, and the surface classes by NAME, per drawing — the library
   * model's `EXTRUDEDSURFACE` is 525 in its file and that is a fact about that file.
   */
  const acisTypes = new Set<number>([0x25, 0x26, 0x27]);
  if (classNames) {
    for (const [code, c] of classNames) {
      if (c.dxfName === "SPATIAL_FILTER") spatialFilterType = code;
      else if (c.dxfName === "WIPEOUT") wipeoutType = code;
      else if (c.dxfName === "MULTILEADER") mleaderType = code;
      else if (c.dxfName === "LAYOUT" && !dwgFormatOf(version).r2004) layoutType = code;
      else if (/^(EXTRUDED|LOFTED|REVOLVED|SWEPT|PLANE|NURBS)SURFACE$/.test(c.dxfName)) acisTypes.add(code);
    }
  }
  /**
   * Handle → that object's ACIS model, from the R2013+ data storage section —
   * **where every one of the library model's 749 lives; none is inside its own object.**
   * Read only when the drawing has one, and only its SAB records kept.
   */
  const acisByHandle = new Map<number, DwgAcisModel>();
  const dataStorage = sectionNamed("AcDb:AcDsPrototype_1b");
  for (const rec of (dataStorage ? readDwgAcDs(dataStorage) : null) ?? []) {
    if (/^(ACIS|ASM) BinaryFile/.test(String.fromCharCode(...rec.data.subarray(0, 14)))) {
      acisByHandle.set(rec.handle, rec.data);
    }
  }
  /**
   * The drawing's unit in millimetres, from its header's `INSUNITS` — ⚠ used
   * ONLY for the mesh's finest chord, never to scale geometry. Read lazily: it
   * is needed only if the drawing has a solid.
   */
  let mmPerUnit: number | null | undefined;
  const unitOfDrawing = (): number | null => {
    if (mmPerUnit !== undefined) return mmPerUnit;
    mmPerUnit = null;
    try {
      const header = sectionNamed("AcDb:Header");
      const code = header ? readDwgHeaderSection(header, version).section.values.INSUNITS : undefined;
      mmPerUnit = mmPerInsUnit(Number(code));
    } catch {
      // ⚠ An unreadable header costs only the floor's unit; millimetres are assumed.
    }
    return mmPerUnit;
  };
  const solids = { placed: 0, triangles: 0, refused: new Map<DwgSolidRefusal, number>() };
  if (!objects || !handles) return null;
  const map = readDwgObjectMap(handles);
  if (!map) return null;
  /**
   * Handle → that object's bytes.
   *
   * ⚠ §7c's clip needs to reach objects the walk has not arrived at yet — a
   * dictionary three hops from a reference — so the map is indexed once rather
   * than searched per lookup. **`objectAt` below re-reads the preamble to size
   * the slice**, which is the only place that cost is paid.
   */
  const offsetByHandle = new Map<number, DwgObjectLocation>();
  for (const row of map) offsetByHandle.set(Number(row.handle), row);

  const fmt = dwgFormatOf(version);
  /**
   * ⚠⚠ **A SEPARATE QUESTION**, and treating it as the same one gave an R2010
   * drawing 6,283 entities with every count right and every coordinate wrong.
   * See `dwgIsR2013Plus`.
   */
  const r2013 = dwgIsR2013Plus(version);
  /** ⚠ A THIRD version question — §20.4.4's attribute type. See `dwgIsR2018Plus`. */
  const r2018 = dwgIsR2018Plus(version);
  /**
   * A 3D solid's own record carries nothing this import uses beyond §20.4.1's
   * common entity data — its layer, ink and space. Its geometry is the ACIS
   * model, found by handle; see `acisByHandle`.
   */
  const acisCommon = (data: Uint8Array) => {
    const bits = new DwgBits(data);
    const common = readDwgCommonEntity(bits, fmt, r2013);
    if (!common) return null;
    /**
     * ⛔ **Before R2013 the model is INSIDE the object** (§20.4.41), and there
     * is no data storage section to find it in. Read here, once, when the
     * handle has no stored model — every R2004 and R2007 solid.
     */
    if (!acisByHandle.has(common.handle)) {
      const inline = readDwgInlineAcis(bits, data.length);
      // SAB from R2004 on; R2000's SAT text, deciphered by the DXF work's reader.
      if (inline?.kind === "sab") acisByHandle.set(common.handle, inline.bytes);
      else if (inline?.kind === "sat") acisByHandle.set(common.handle, { satText: decodeSatCipher(inline.encoded) });
    }
    return { common };
  };
  /** An object's own bytes: the map gives where it starts, the object its size. */
  const objectAt = (row: DwgObjectLocation): Uint8Array | null => {
    const preamble = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, fmt);
    if (!preamble) return null;
    return objects.subarray(row.offset, Math.min(row.offset + preamble.size + 16, objects.length));
  };
  /** The same, by handle — §7c's chain reaches objects the walk has not met. */
  const objectByHandle = (handle: number): Uint8Array | null => {
    const row = offsetByHandle.get(handle);
    return row ? objectAt(row) : null;
  };

  /**
   * ⚠ Layers FIRST, and all of them. An entity names its layer by HANDLE, so
   * the names have to exist before any entity is converted — and a drawing's
   * unused layers are still the drafter's, so they come across too.
   */
  const layerNames = new Map<number, string>();
  /**
   * ⚠⚠ **THE LAYER RECORD, not just its name — and this path read ONLY the
   * name until 2026-09-09.**
   *
   * `readDwgLayer` has parsed colour, on, frozen, locked, plotting and
   * lineweight since it was written, with its own tests and its own §20.4.54
   * citations. **Nothing called it.** `DwgLayer` had no consumer outside
   * `dwg.ts`, so every property except the name was discarded and every layer
   * arrived at `makeLayer`'s defaults — white, on, thawed, unlocked, plotting.
   *
   * ⚠⚠ **Reported against a real drawing: the layers did not have the
   * correct colours.** Colour was what could be SEEN; on/frozen/locked/plot
   * were going the same way silently, which matters more on a file where the
   * register records 57.5% of the entities as marked hidden.
   *
   * ⚠⚠ **THE DXF SIDE WAS FIXED FOR EXACTLY THIS AND THE DWG SIDE WAS NEVER
   * DONE.** `dxfImport`'s LAYER branch carries the note — *"THE LAYER TABLE
   * READ NONE OF ITS OWN INK"* — and its reason is this report in advance: *"a
   * real 96-layer architectural plan arrived with 598 indices unread, and
   * colour in an architectural plan is layer semantics: it was the difference
   * between a drawing and a picture of one."* **A fix applied to one importer
   * is not applied to the pattern**, and this is the second reader.
   *
   * ⚠ A record that will not parse falls back to the NAME alone rather than
   * dropping the layer: a layer Draft cannot fully read is still the drafter's,
   * and losing it would take its entities to layer `0`.
   */
  /**
   * ⛔⛔ **THE LINETYPE TABLE, and without it every layer of every DWG was
   * `Continuous`** — so a HIDDEN layer drew solid. `basement.dwg`'s DXF twin
   * says **52 of its 108 layers** are hidden, dashed, centre or phantom, and
   * Draft drew all 108 the same.
   *
   * ⚠ Built before the layer walk because a layer names its linetype by HANDLE,
   * and the LTYPE records can sit anywhere in the object map.
   */
  const linetypeNames = new Map<number, string>();
  for (const row of map) {
    const data = objectAt(row);
    if (!data) continue;
    if (readDwgObjectPreamble(data, 0, fmt)?.type !== TYPE_LTYPE) continue;
    // ⚠ The entry name, inline before R2007 and the stream's first string after.
    const name = readDwgEntryName(data, fmt, r2013) ?? "";
    if (name) linetypeNames.set(Number(row.handle), name);
  }

  /**
   * ⛔ §20.4.68's DIMSTYLE records as Draft's dimension styles (0.6.7), through
   * `collectDimStyles` — `dxfImport`'s mapping. A style names its text style,
   * arrowhead blocks and linetypes by HANDLE; each is resolved to the NAME the
   * mapping reads, through the STYLE, BLOCK HEADER and LTYPE records. ⚠ Built
   * before any entity, which names its style by handle. See `dwgDimStyleVars`.
   */
  const recordNames = new Map<number, string>();
  const appNames = new Map<number, string>();
  const dimStyleRecords: { handle: number; name: string; vars: AcadDimVars }[] = [];
  let dimStylesUnread = 0;
  const textStyleHandles: number[] = [];
  for (const row of map) {
    const data = objectAt(row);
    if (!data) continue;
    const type = readDwgObjectPreamble(data, 0, fmt)?.type;
    if (type === TYPE_STYLE || type === TYPE_BLOCK_HEADER || type === TYPE_LTYPE || type === TYPE_APPID) {
      const name = readDwgEntryName(data, fmt, r2013);
      if (name !== null) (type === TYPE_APPID ? appNames : recordNames).set(Number(row.handle), name);
      if (type === TYPE_STYLE) textStyleHandles.push(Number(row.handle));
    } else if (type === DWG_TYPE_DIMSTYLE) {
      dimStyleRecords.push({ handle: Number(row.handle), name: "", vars: {} });
    }
  }
  for (const rec of dimStyleRecords) {
    const data = objectByHandle(rec.handle);
    // ⚠ R2010+'s form, measured bit for bit, and R2000–R2007's, measured against it.
    const read = !data ? null : fmt.r2010 ? readDwgDimStyle(data, fmt, r2013) : readDwgDimStyleBefore2010(data, fmt);
    if (!read) {
      dimStylesUnread++;
      continue;
    }
    rec.name = read.dimStyle.name;
    rec.vars = dwgDimStyleVars(read.dimStyle, (h) => recordNames.get(h) ?? "");
  }
  /**
   * ⚠ The drawing's angle precision, from the header: a style's `DIMADEC` is
   * held when it is this (`dimStyleFromAcad`). An unreadable header is the
   * format's default.
   */
  const drawingVars: { AUPREC?: number; LUNITS?: number; AUNITS?: number; INSUNITS?: BaseUnit } = {};
  try {
    const header = sectionNamed("AcDb:Header");
    // ⚠ R2000 and R2004 through their leading fields, which hold all three (fix/092).
    const values: Readonly<Record<string, unknown>> = !header
      ? {}
      : version === "AC1015" || version === "AC1018"
        ? readDwgHeaderLeadingBefore2007(header, version)
        : readDwgHeaderSection(header, version).section.values;
    // ⚠ And its number format — `LUNITS`/`AUNITS` — which a style's `DIMLUNIT`… are held against.
    for (const k of ["AUPREC", "LUNITS", "AUNITS"] as const) {
      const v = Number((values as Record<string, unknown>)[k]);
      if (Number.isFinite(v)) drawingVars[k] = v;
    }
    /**
     * ⚠ fix/105: and its unit, which a metric style's `DIMLFAC` is held
     * against. ⚠ R2000/R2004's leading fields stop before `INSUNITS`
     * (`readDwgHeaderLeadingBefore2007`), so there a factor stays lost.
     */
    const ins = Number((values as Record<string, unknown>).INSUNITS);
    if (Number.isFinite(ins)) drawingVars.INSUNITS = baseUnitOfInsUnitsCode(ins);
  } catch {
    // ⚠ The format's default stands.
  }
  const dimStyleTable = collectDimStyles(dimStyleRecords.filter((r) => r.name), drawingVars);
  /**
   * ⛔ §20.4.56's STYLE records as Draft's text styles (0.6.7), through
   * `collectTextStyles` — `dxfImport`'s mapping. ⚠ The TrueType family is the
   * record's `ACAD` EED (1000, and 1071's bold/italic bits), as the DXF's
   * xdata; a SHAPE-file record is a linetype's, not a text style.
   */
  const textStyleRecords: AcadTextStyleRecord[] = [];
  const textStyleIdByHandle = new Map<number, string>();
  for (const handle of textStyleHandles) {
    const data = objectByHandle(handle);
    const read = data ? readDwgTextStyle(data, fmt, r2013) : null;
    if (!read || read.style.shapeFile || !read.style.name) continue;
    const s = read.style;
    const xdata: { code: number; value: string | number }[] = [];
    for (const block of s.eed) {
      xdata.push({ code: 1001, value: appNames.get(block.app) ?? "?" });
      xdata.push(...(dwgEedItems(block.data, fmt.r2007) ?? []));
    }
    const { family, flags: familyFlags } = acadFontXdata(xdata);
    textStyleRecords.push({
      name: s.name,
      fontFile: s.fontName,
      bigFont: s.bigFontName,
      family,
      familyFlags,
      height: s.fixedHeight,
      widthFactor: s.widthFactor,
      obliqueDegrees: (s.obliqueAngle * 180) / Math.PI,
      vertical: s.vertical,
      generation: s.generation,
    });
    textStyleIdByHandle.set(handle, s.name.toLowerCase());
  }
  const textStyleTable = collectTextStyles(textStyleRecords);
  /** A text's style by its STYLE handle — the imported style's id, or none (Draft's default). */
  const textStyleIdOf = (handle: number | null): string | undefined => {
    const key = handle === null ? undefined : textStyleIdByHandle.get(handle);
    return key === undefined ? undefined : textStyleTable.styles.get(key)?.id;
  };
  const dimStyleLosses = new Map(dimStyleTable.lost);
  /**
   * ⚠ A DIMSTYLE this reader cannot parse leaves its dimensions on Draft's
   * default — counted, `dimStylesUnread`.
   */
  const dimStyleNameByHandle = new Map(dimStyleRecords.filter((r) => r.name).map((r) => [r.handle, r.name.toLowerCase()]));
  /** A DIMENSION's style by its DIMSTYLE handle, and its own `DSTYLE` overrides from its EED. */
  const dimStyleOf = (handle: number | null, common: DwgCommonEntity): { styleId?: string; overrides?: DimOverrides } => {
    const key = handle === null ? undefined : dimStyleNameByHandle.get(handle);
    const style = key === undefined ? undefined : dimStyleTable.styles.get(key);
    const out: { styleId?: string; overrides?: DimOverrides } = style ? { styleId: style.id } : {};
    const over = dwgDimStyleOverrides(common, appNames, fmt.r2007, (h) => recordNames.get(h) ?? "");
    if (Object.keys(over).length) {
      const read = dimOverridesFromAcad((key && dimStyleTable.varsByName.get(key)) || ACAD_DIMSTYLE_DEFAULTS, over, drawingVars);
      for (const n of read.lost) dimStyleLosses.set(n, (dimStyleLosses.get(n) ?? 0) + 1);
      if (Object.keys(read.overrides).length) out.overrides = read.overrides;
    }
    return out;
  };

  const layerRecords = new Map<string, DwgLayer>();
  const layerLinetypes = new Map<string, string>();
  /** Each LAYER's handle stream, resolved — its material is found in it after the walk. */
  const layerHandleRefs = new Map<string, readonly number[]>();
  for (const row of map) {
    const data = objectAt(row);
    if (!data) continue;
    if (readDwgObjectPreamble(data, 0, fmt)?.type !== TYPE_LAYER) continue;
    const name = readDwgEntryName(data, fmt, r2013);
    if (name === null) continue;
    layerNames.set(row.handle, name);
    const parsed = readDwgLayer(data, fmt, r2013);
    if (parsed) layerRecords.set(name, parsed.layer);
    /**
     * ⚠⚠ **Resolved by what the handle POINTS AT, not by its position in
     * §20.4.54's list.** Several of that list's entries are conditional on
     * flags, and a wrong condition yields a plausible handle naming the wrong
     * object. Only an LTYPE record is in `linetypeNames`, so this cannot pick
     * the wrong one — and on 666 layers across two drawings every one resolved
     * and every name agreed with the DXF twin.
     */
    const refs = dwgObjectHandles(data, fmt, Number(row.handle));
    for (const h of refs) {
      const lt = linetypeNames.get(h);
      if (lt) {
        layerLinetypes.set(name, lt);
        break;
      }
    }
    // ⚠ Kept for the MATERIAL, which resolves the same way once the MATERIALs
    // are read — see `layerHandleRefs` before the result.
    if (!layerHandleRefs.has(name)) layerHandleRefs.set(name, refs);
  }
  const layers = new Map<string, Layer>();
  for (const name of layerNames.values()) {
    if (layers.has(name)) continue;
    /**
     * ⚠⚠ **`BY_BACKGROUND`, NOT `makeLayer`'s `#ffffff`** — the decision
     * `dxfImport.layerOf` already made, in its own words: *"a layer at ACI 7
     * means the opposite of the paper, so `aciToHex` correctly declines to
     * colour it, and the layer then kept a literal white it had been given
     * before anyone asked. On a white sheet that is an invisible layer."*
     *
     * ⚠ Found here by the DXF twin disagreeing on exactly the ACI-7 layers —
     * `0`, `-WIPEOUT` and the five `SEAT-*` ones. **The third decision in this
     * one change that the DXF importer had already made and this one had never
     * inherited**, after the layer table's ink and the palette itself.
     */
    const layer = makeLayer(name, BY_BACKGROUND);
    /**
     * ⚠ `linetypeByName` FIRST, falling back to the raw name — exactly what
     * `dxfImport` does at its own layer table. Draft knows eight linetypes and a
     * drawing may name `HIDDEN2`; normalising what it knows and keeping what it
     * does not is what lets a DWG and its twin come out the same, and what lets
     * the name mean something the day Draft learns it.
     */
    const lt = layerLinetypes.get(name);
    if (lt) layer.linetype = linetypeByName(lt)?.name ?? lt;
    const rec = layerRecords.get(name);
    if (rec) applyDwgLayer(layer, rec);
    layers.set(name, layer);
  }

  /**
   * ⚠⚠ **DEFINITIONS BEFORE REFERENCES.** A `blockref` naming a definition the
   * drawing does not have draws nothing, so the headers are read first and the
   * geometry is attached to them before any INSERT is converted.
   */
  const blocks = new Map<number, BlockDefinition>();
  /** ⚠ `*Model_Space` and `*Paper_Space`, which get no definition — see below. */
  const spaceHandles = new Set<number>();
  /** ⚠ The model tab's block, so a LAYOUT naming it is not taken for a sheet. */
  let modelSpaceHandle: number | null = null;
  for (const row of map) {
    const data = objectAt(row);
    if (!data) continue;
    if (readDwgObjectPreamble(data, 0, fmt)?.type !== TYPE_BLOCK_HEADER) continue;
    const read = readDwgBlockHeader(data, fmt, r2013);
    if (!read) continue;
    if (isSpace(read.header.name)) {
      // ⚠ Kept as a HANDLE even though no definition is made: an entity owned by
      // one of these is on a sheet, which is a different fact from an entity
      // whose owner could not be found at all.
      spaceHandles.add(read.handle);
      if (read.header.name.startsWith("*Model_Space")) modelSpaceHandle = read.handle;
      continue;
    }
    const { name, basePoint } = read.header;
    /**
     * ⚠⚠ **ANONYMOUS BLOCKS SHARE A NAME.** The DWG calls all eight of this
     * drawing's anonymous blocks `*U`, and its `*D` blocks likewise — the
     * numbering in a DXF's `*U18` is **the DXF exporter's invention**, not
     * something the file carries.
     *
     * ⚠ So a unique id has to be invented here too, and it is invented
     * DIFFERENTLY: `*U#<handle>`, from the one thing that is unique and stable
     * in the file. **It will not match the DXF's numbering and is not meant
     * to** — a name that looked like the exporter's would invite exactly the
     * comparison that cannot hold.
     */
    const id = blocks.size && name.length <= 2 && name.startsWith("*") ? `${name}#${read.handle.toString(16)}` : name;
    blocks.set(read.handle, {
      id,
      name: id,
      basePoint: { x: basePoint[0], y: basePoint[1] },
      entities: [],
      /**
       * §7f's EXTERNAL REFERENCE — **path READ and mode READ. Both come out of
       * the file now; neither is a guess.**
       *
       * ## ⛔ WHAT THE OLD DEFAULT WAS, AND WHICH WAY IT ERRED
       *
       * Until 2026-09-19 every reference was written `overlay` with
       * `modeDefaulted: true`. That default was chosen on DIRECTION rather than
       * odds, and the direction is worth keeping in view because **the two
       * mistakes are not symmetric**:
       *
       * ```
       * attach shown as overlay   the reference does NOT propagate to whoever
       *                           references this drawing, so NESTED references
       *                           are HIDDEN and the drawing looks SIMPLER than
       *                           it is. Nobody sees an absence.
       * overlay shown as attach   references appear that the drafter deliberately
       *                           kept out of a host — wrong, and it is wrong
       *                           WHERE A HUMAN NOTICES.
       * ```
       *
       * The default therefore erred towards the quiet one, on purpose. ⚠⚠ **It
       * is no longer a guess in either direction, so the asymmetry is now a
       * reason to read the bit rather than a reason to pick a side.**
       *
       * ## ⚠ WHY THE BIT IS TRUSTED NOW
       *
       * The blocker was retired the same day. The note here used to read:
       * *"`Blkisxref` reads false on every one of the five references and true
       * on a `*U` anonymous block with no path… seven constraints were searched
       * and no alignment satisfies them."* **That was `readDwgBlockHeader`
       * consuming two bits the record does not carry.** With them gone, `isXref`
       * is set on exactly the 8 headers carrying an `Xref pname`, and
       * `xrefOverlaid` agrees with `importDxf` on WHICH references are overlays,
       * by name — pinned in `dwgBlockHeaderAlignment.test.ts`.
       *
       * ⚠⚠ **SIX OBSERVATIONS, AND THEY ARE ONE OFFICE'S DRAWINGS.** The
       * agreement is 6 of 6 across `6200-004 GUEST ROOM` and `basement`, which
       * came from one source. That is the whole corpus, not a sample of DWG writers:
       * it says the FIELD is at the right offset for files these versions of
       * the reference application wrote, and says nothing about a DWG from
       * another application.
       * **A seventh reference disagreeing is news, not a refutation of this.**
       *
       * ▶ Measured before the change, on the same two files: all 8 references
       * read `overlay`, and 2 of the 6 the DXF twins can speak for were really
       * attaches — `X-A200-PLAN-FENWICK` and `HMI_Eames_Lounge_Chair_Tall_2D`,
       * both LOADED, both hiding whatever they nest.
       *
       * ⚠ `modeDefaulted` is left ABSENT rather than written false: it is
       * sparse and absent-means-read, so writing it would be recording a guess
       * that was not made. `xrefModeAssumed` falls to 0 for a DWG as a
       * consequence, and the import echo about assumed modes stops firing.
       *
       * ## ⛔⛔ `status` DOES NOT COME FROM THE `Loaded Bit` — 2026-09-20
       *
       * ⚠⚠ **This is a SEPARATE field from `mode` above and it was settled on
       * separate evidence.** Until today this line read
       * `read.header.loaded ? "loaded" : "unresolved"`, which rode in with the
       * first version of this importer and was never the subject of the flag-run
       * correction. **The bit is read correctly. The WORD it was mapped onto is
       * wrong**, and measuring what the bit means is what shows it:
       *
       * ```
       *                              Loaded Bit   xref-dependent layers it
       *                                           contributed to the host
       * 6200-004  X-A200-PLAN-FENWICK   loaded     135
       *           X-DETAIL-PLAN-FENWICK  NOT        78
       *           X-3000-002 SLABS4      NOT        85
       *           X-3500-001 RE          NOT        83
       *           X-4000-001 MASONRY     NOT        93
       * basement  all three              loaded     6 each
       * ```
       *
       * ⚠⚠ **A reference contributing 78 dependent layers WAS FOUND AND READ.**
       * All 8 contributed some; the four reading NOT loaded are therefore
       * RESOLVED AND UNLOADED — a CAD program keeps an unloaded reference's
       * symbol tables and stops drawing its geometry, which is a state a
       * drafter CHOSE. ▶ Counted through both doors independently: `importDwg`
       * and `importDxf` split the same 474 dependent layers 85/83/93/135/78
       * across the same five names. **Two files, one answer.**
       *
       * ⛔ `XrefStatus` has no word for that. Its two values are a report on
       * **Draft's OWN read attempt** — `unresolved` is what `loadXref` writes
       * when it could not open the file, and `problem` carries the error for the
       * panel to show. **So the old mapping announced a failure that provably
       * did not happen, on 4 of the corpus's 8 references, with `problem` empty
       * — the exact rendering of a read error with its reason lost.**
       *
       * ⚠ An importer has made no attempt to report: neither door opens the
       * referenced file, and **all 8 definitions arrive with ZERO entities from
       * both doors.** `loaded` is what `dxfImport` already writes for that same
       * situation, so the two doors now answer alike for the five references
       * `6200-004` exports both ways — they disagreed on this field until today.
       *
       * ⚠⚠ **THE UNLOADED FACT IS SET ASIDE, NOT DISPROVED.** It is real, it is
       * measured, and `XrefStatus` would need a third value to carry it — which
       * reaches the panel, the catalog, `amdr.ts`'s persisted schema and every
       * language, and is a larger change than this field. `dwgBlockHeaderAlignment.test.ts`
       * PINS the 4/4 corpus split of the bit itself, so the measurement survives
       * in a form that fails when it stops being true rather than in this prose.
       */
      ...(read.header.xrefPath
        ? {
            source: {
              path: read.header.xrefPath,
              mode: read.header.xrefOverlaid ? ("overlay" as const) : ("attach" as const),
              // ⚠ NOT `read.header.loaded` — see above. The bit says UNLOADED,
              // which is not what either of these two words means.
              status: "loaded" as const,
              // ⚠ Empty: a DWG states its references flat. See `dxfImport`.
              via: [],
            },
          }
        : {}),
    });
  }

  /**
   * ⚠⚠ **§9's SHEETS, and which `*Paper_Space` each one is.**
   *
   * ⚠ A drawing with two sheets holds TWO block headers named `*Paper_Space`,
   * byte for byte — `*Paper_Space0` is the DXF exporter's invention.
   * So §20.4.1's entmode 1, *"the owner is the paper space, implied"*, needs
   * §20.4.51's BLOCK CONTROL to say WHICH. See `readDwgBlockControl`.
   *
   * ⚠ The MODEL tab is a LAYOUT too and is not a sheet: it names `*Model_Space`,
   * and its limits read 12 × 9 against a stated 24 × 36, which is nobody's
   * paper. It is excluded by the block it names rather than by its name.
   */
  let activePaperSpace: number | null = null;
  for (const row of map) {
    const data = objectAt(row);
    if (!data) continue;
    if (readDwgObjectPreamble(data, 0, fmt)?.type !== TYPE_BLOCK_CONTROL) continue;
    activePaperSpace = readDwgBlockControl(data, fmt, r2013)?.paperSpace ?? null;
    break;
  }
  /** Sheet by the handle of the `*Paper_Space` block its geometry lives in. */
  const sheets = new Map<number, DwgImportedLayout>();
  for (const row of map) {
    const data = objectAt(row);
    if (!data) continue;
    if (readDwgObjectPreamble(data, 0, fmt)?.type !== layoutType) continue;
    const read = readDwgLayout(data, fmt, r2013, layoutType);
    const block = read?.layout.paperSpaceBlock;
    if (!read || block === undefined || block === null) continue;
    if (!spaceHandles.has(block) || block === modelSpaceHandle) continue;
    const { limits } = read.layout;
    sheets.set(block, {
      name: read.layout.name,
      /**
       * ⚠ From the LIMITS, in the drawing's own units — not from the millimetre
       * pair, which would need a unit setting this reader does not parse and a
       * rotation applied. See `readDwgLayout`.
       */
      paper: { width: limits.maxX - limits.minX, height: limits.maxY - limits.minY },
      entities: [],
    });
  }

  /**
   * ⚠⚠ **An ATTRIB belongs to its INSERT, not to a block definition.** Measured:
   * all 119 in this drawing are owned by one of 7 INSERTs, and all 105 ATTDEFs
   * are owned by BLOCK HEADERs. **They are the same record shape with different
   * destinations** — a definition's ATTDEF is a field, and a reference's ATTRIB
   * is the value filled into it.
   *
   * So the values are collected first, by handle, and the INSERT below reads
   * them from its own owned list rather than each ATTRIB hunting its owner.
   */
  const attributeValues = new Map<number, { tag: string; value: string }>();
  for (const row of map) {
    const data = objectAt(row);
    if (!data) continue;
    if (readDwgObjectPreamble(data, 0, fmt)?.type !== TYPE_ATTRIB) continue;
    const read = readDwgAttribute(data, fmt, r2013, r2018);
    if (read) attributeValues.set(read.common.handle, { tag: read.attribute.tag, value: dwgAttributeValue(read.attribute) });
  }

  /**
   * ⚠⚠ **A VERTEX belongs to its POLYLINE, the way an ATTRIB belongs to its
   * INSERT.** §20.4.16's 2D polyline owns a run of VERTEX objects — 84 of them
   * across this drawing's 38 polylines — so the vertices are collected by
   * handle here and the polyline reads its own owned list below. **They are not
   * entities of their own and must not be emitted as any.**
   */
  const vertexData = new Map<number, { point: [number, number, number]; bulge: number; startWidth: number; endWidth: number }>();
  for (const row of map) {
    const data = objectAt(row);
    if (!data) continue;
    if (readDwgObjectPreamble(data, 0, fmt)?.type !== TYPE_VERTEX) continue;
    const read = readDwgVertex(data, fmt, r2013);
    if (read) {
      const { point, bulge, startWidth, endWidth } = read.vertex;
      vertexData.set(read.common.handle, { point, bulge, startWidth, endWidth });
    }
  }

  /** ⚠ By id, for the cycle check — `wouldCycle` walks by definition id. */
  const byId = new Map<string, BlockDefinition>();
  for (const definition of blocks.values()) byId.set(definition.id, definition);

  const entities: Entity[] = [];
  const unmapped = new Map<number, number>();
  /**
   * Built entity → the handle of the DWG object it came from.
   *
   * ⚠⚠ A `Map` keyed on the entity OBJECT rather than a parallel array: entities
   * are routed to four different destinations below — model space, the active
   * sheet, a named one, a block definition — and an index into a list nobody
   * keeps in step is how a draw order gets applied to the wrong drawing.
   */
  const builtFrom = new Map<Entity, number>();
  /** §20.4.93's tables, collected in the same walk. */
  const sortTables: DwgSortEntsTable[] = [];
  let unreadable = 0;
  let hiddenCount = 0;
  let clippedReferences = 0;
  /** ⚠ See the dispatch below: the count exists because the reader cannot yet. */
  let imageDefinitions = 0;
  let imageDefinitionsRefused = 0;
  let cyclicReferences = 0;
  let attributesCollapsed = 0;
  let mtextFormatting = 0;
  let polylineWidthsVarying = 0;
  let dimensionsApproximated = 0;
  /** References whose ATTRIB values wait for their definitions' contents — see `keyAttributes`. */
  const pendingAttributes: {
    reference: Extract<Entity, { type: "blockref" }>;
    definition: { entities: Entity[] };
    handles: readonly number[];
  }[] = [];
  /**
   * §9's per-viewport layer freeze. ⚠ **DISTINCT LAYERS, not (viewport, layer)
   * pairs** — a layer frozen in three viewports is ONE layer, and the sentence
   * this feeds says *layers*. The corpus cannot tell the two rules apart (each
   * of `8800`'s six is frozen in exactly one viewport), which is precisely the
   * condition under which the wrong one ships.
   */
  const vpFrozenLayers = new Set<string>();
  /** §8's materials, in the file's order — see `DwgImportResult.materials`. */
  const materials: Material[] = [];
  /** Each MATERIAL object's NAME, by its handle — what a LAYER's material handle resolves through. */
  const materialNames = new Map<number, string>();
  const materialLosses = new Set<MaterialLoss>();
  for (const row of map) {
    const data = objectAt(row);
    if (!data) {
      unreadable++;
      continue;
    }
    const preamble = readDwgObjectPreamble(data, 0, fmt);
    if (!preamble) {
      unreadable++;
      continue;
    }
    if (preamble.type === TYPE_INSERT) {
      const insert = readDwgInsert(data, fmt, r2013);
      const definition = insert ? blocks.get(insert.insert.blockHeader) : undefined;
      if (!insert || !definition) {
        unmapped.set(preamble.type, (unmapped.get(preamble.type) ?? 0) + 1);
        continue;
      }
      /**
       * ⚠⚠ **A paper-space reference is SHEET CONTENT, not an unsupported
       * record**, and it was counted as the latter until it was measured: three
       * of this drawing's 230, reported as *"not supported"* alongside 224 that
       * came through by the same code.
       *
       * ⚠ §9's sheets now READ (`readDwgLayout`), so these are carryable rather
       * than impossible. **Until they are carried they are counted and named**,
       * because a title block is the first thing anybody looks at on a drawing
       * and its absence should not be described as a limitation of the reader.
       */
      /**
       * ⚠⚠ **Entmode 1 is the ACTIVE paper space** — §20.4.51's BLOCK CONTROL
       * says which of the identically-named `*Paper_Space` blocks that is.
       */
      const sheetOfActive = activePaperSpace === null ? undefined : sheets.get(activePaperSpace);
      let destinationSheet: DwgImportedLayout | undefined;
      if (insert.common.refs.entmode === 1) {
        if (!sheetOfActive) {
          unmapped.set(preamble.type, (unmapped.get(preamble.type) ?? 0) + 1);
          continue;
        }
        destinationSheet = sheetOfActive;
      }
      const layerId = dwgLayerIdFor(data, fmt, insert.common, layerNames);
      /**
       * §7c's xref clip. ⚠ `refused` is counted rather than swallowed: a clip
       * this could not follow is a reference showing MORE than the drawing did,
       * and the drafter has to be told.
       */
      const clipped = spatialFilterType < 0
        ? { refused: false }
        : dwgReferenceClip(data, fmt, r2013, insert.common, objectByHandle, spatialFilterType);
      if (clipped.refused) clippedReferences++;
      if (!layers.has(layerId)) layers.set(layerId, makeLayer(layerId));
      const [sx, sy] = insert.insert.scale;
      /**
       * ⚠ **Where the reference goes is decided BEFORE its attributes are
       * built**, because building them counts what had to be dropped — and
       * counting a loss on a reference that is then discarded reports a loss
       * the drawing never suffered. Measured: doing it the other way round gave
       * 51 collapsed attributes where 21 were real, the other 30 belonging to a
       * paper-space reference this importer does not carry at all.
       */
      let destination: Entity[] | null = destinationSheet ? destinationSheet.entities : null;
      if (destination === null && insert.common.refs.entmode === ENTMODE_MODEL) {
        destination = entities;
      } else if (destination === null) {
        /**
         * ⚠⚠ **A NESTED reference goes into the definition that OWNS it**, not
         * into model space — the same relation the in-block geometry uses.
         * Putting it at the top level would place every block's contents twice:
         * once inside its parent and once loose at the drawing's origin.
         *
         * ⚠ **Measured before designing for the general case, per §20.4.52's
         * lesson**: `basement.dwg`'s maximum nesting depth is **1**, it has **no
         * cycles**, and all 86 referencing definitions point only at leaves — so
         * no topological pass is needed and none is written. **What IS written
         * is the refusal**, because a cycle would otherwise recurse forever at
         * render time.
         */
        const owner = readDwgEntityOwner(data, fmt, insert.common.handle, insert.common);
        /**
         * ⚠⚠ **THE SECOND PAPER-SPACE PATH, AND IT IS INVISIBLE FROM THE
         * FIRST.** A reference on a NON-ACTIVE sheet carries entmode 0 and names
         * its `*Paper_Space` as owner rather than entmode 1 — three per drawing
         * each way, so handling only the entmode guard reaches exactly half.
         * **Exactly half is the most explicable wrong number there is.**
         */
        const onSheet = owner === null ? undefined : sheets.get(owner);
        if (onSheet) destination = onSheet.entities;
        else {
          const parent = owner === null ? undefined : blocks.get(owner);
          if (!parent) {
            unmapped.set(preamble.type, (unmapped.get(preamble.type) ?? 0) + 1);
            continue;
          }
          if (wouldCycle(parent.id, definition.id, (id) => byId.get(id))) {
            cyclicReferences++;
            continue;
          }
          destination = parent.entities;
        }
      }

      /**
       * ⚠⚠ **KEYED BY PLACEHOLDER, NOT BY TAG.** A title block declares several
       * ATTDEFs under one tag — its revision rows — and keying the values by tag
       * gave every row the FIRST row's text. Measured in `basement_v1.dxf`: 43
       * placeholders under 13 tags, and every repeated tag carrying DIFFERENT
       * values.
       *
       * ⚠ **Position is checked against the TAG rather than trusted.** The Nth
       * ATTRIB is the Nth ATTDEF in every INSERT of that file — verified, 43/43
       * and 23/23, exact — but a file that disagrees must not silently attach a
       * value to the wrong placeholder. When the tags corroborate the position
       * the placeholder's id is used; when they do not, this falls back to the
       * tag keying that shipped before, first occurrence winning, and
       * `attributesCollapsed` counts it exactly as it always did.
       *
       * ⛔⛔ **KEYED AFTER THE WALK, NOT HERE — see `keyAttributes` below.** The
       * placeholders are the DEFINITION's contents, and this walk is in HANDLE
       * order: a definition whose contents come after the reference has none
       * yet at this point, so every value fell back to tag keying. The
       * reference application's own files happen to put definitions first;
       * Draft's DWG writer puts them after model space, so a Draft title block
       * went out and came back with its repeated revision rows collapsed. Found
       * 2026-09-23 by the export's round trip.
       */
      if (insert.common.invisible) hiddenCount++;
      const reference = {
        id: nextId(),
        layerId,
        ...(insert.common.invisible ? { hidden: true as const } : {}),
        ...DEFAULT_APPEARANCE,
        // ⛔ The reference's OWN ink — see `commonInk`.
        ...commonInk(insert.common, data, fmt, linetypeNames),
        ...makeBlockRefFields(
          definition.id,
          { x: insert.insert.insertion[0], y: insert.insert.insertion[1] },
          { rotation: insert.insert.rotation, scale: { x: sx, y: sy } },
        ),
        // §7c — in the DEFINITION's own coordinates, which is where
        // `BlockRefEntityFields.clip` lives, so it travels with the reference.
        ...(clipped.clip ? { clip: clipped.clip } : {}),
      } as Extract<Entity, { type: "blockref" }>;
      destination.push(reference);
      pendingAttributes.push({ reference, definition, handles: insert.insert.attributes });
      continue;
    }
    /**
     * ⚠ ATTRIB and VERTEX are deliberately absent from `MAPPED`: neither is an
     * entity of its own here. An ATTRIB is a VALUE on the reference that owns
     * it and a VERTEX is a POINT on the polyline that owns it, both collected
     * above.
     * **Counting it as unmapped would be wrong** — it is carried, just not as a
     * standalone entity — so it is skipped without being counted as a loss.
     */
    if (preamble.type === TYPE_ATTRIB || preamble.type === TYPE_VERTEX) continue;
    /**
     * ⚠ A POLYFACE's positions and faces are read through the polyline that
     * owns them (below), as a 2D polyline's VERTEXes are — carried, so not
     * counted as unmapped.
     */
    if (preamble.type === DWG_TYPE_PFACE_VERTEX || preamble.type === DWG_TYPE_PFACE_FACE) continue;
    /**
     * ⚠⚠ **THE PAPER SPACE'S OWN VIEW IS NOT A LOSS AND MUST NOT BE COUNTED AS
     * ONE.** Every sheet carries a second VIEWPORT record describing its own
     * extent — same centre, same height, scale exactly 1 — and it is not a
     * drafter's window. Letting it fall through to `unmapped` would print
     * *"Not imported: 0x22 (2) — not supported"* about a record that is carried
     * correctly by being ignored, which is the exact sentence this reader spent
     * an evening removing. **Skipped like ATTRIB and VERTEX: carried, just not
     * as an entity of its own.**
     */
    if (preamble.type === TYPE_VIEWPORT) {
      const seen = readDwgViewport(data, fmt, r2013);
      if (seen && dwgIsPaperSpaceOwnView(seen.viewport)) continue;
    }
    /**
     * §6.11's DRAW ORDER — §20.4.93.
     *
     * ⚠⚠ **ABOVE the `MAPPED` gate, and the first attempt was below it.** A
     * SORTENTSTABLE builds no entity, so a dispatch placed in the not-an-entity
     * branch never ran: this gate counts it as unmapped and `continue`s first.
     * **The code read correctly and did nothing**, and only counting the applied
     * orders — zero — showed it. Third defect of that shape today.
     *
     * ⚠ Matched by NAME: it is a class type, so its code is per drawing.
     */
    /**
     * §7c's xref clipping.
     *
     * ⚠⚠ **This used to increment `clippedReferences` here** — the report-only
     * commit that said *"N references came in whole"* while nothing read them.
     * **The reader landed, so the count moved to the reference itself**, where
     * it now means *a clip that could not be FOLLOWED* rather than *a clip that
     * was not attempted*. Counting both would have reported 36 refusals
     * alongside 36 successful clips, which is what the first run did.
     *
     * ⚠ The record is still skipped rather than left to `unmapped`: it is read,
     * through the reference that owns it.
     */
    /**
     * §7.5c's IMAGES — the door that is entirely missing on the DWG side.
     *
     * ## ⚠⚠ REPORT-ONLY, AND FOR A REASON THIS FILE HAS ALREADY LIVED THROUGH
     *
     * Draft reads and writes raster images through DXF and **cannot see one in
     * a DWG at all.** The route to them is `ACAD_IMAGE_DICT`, a named entry in
     * the root dictionary whose own entries are name → `IMAGEDEF`.
     *
     * ⚠⚠ **The lookup is provable and the payload is NOT.** Finding the key and
     * counting the entries needs only the dictionary reader, which is held to
     * 3,357 of 3,357. Reading an `IMAGEDEF` needs §20.4.81's field order — and
     * **there is no witness for it anywhere**: not one `IMAGE`, `IMAGEDEF` or
     * `ACAD_IMAGE_DICT` exists in the corpus, in any file, in either format.
     *
     * ⚠ That absence is EVIDENCE rather than silence. The same DXFs carry 1,637
     * to 3,315 `DICTIONARY` objects and every sibling named dictionary —
     * `ACAD_GROUP`, `ACAD_LAYOUT`, `ACAD_PLOTSETTINGS`, `ACAD_MLEADERSTYLE` —
     * so the image dictionary is missing because it is created only for a
     * drawing that HAS a raster, not because the export dropped it.
     *
     * ⚠⚠ So a reader written past this point could not be held to anything, and
     * **would look finished**: with no image in any file we own, a correct
     * reader and a broken one produce identical output and a green suite. The
     * count is where the honesty is until a specimen exists.
     *
     * ⚠ This is `clippedReferences`' shape exactly — *counted before it is
     * read, deliberately* — and the comment above records what happens next:
     * when the reader lands, the count moves to the thing it counts and stops
     * meaning "not attempted". It is a placeholder for a number, not for work.
     */
    if (preamble.type === DWG_DICTIONARY) {
      const dict = readDwgDictionary(data, fmt, r2013);
      const imageDict = dict?.entries.get("ACAD_IMAGE_DICT");
      if (imageDict !== undefined) {
        const bytes = objectByHandle(imageDict);
        const defs = bytes ? readDwgDictionary(bytes, fmt, r2013) : null;
        // ⚠ A dictionary we found and could NOT follow is not zero images. The
        // two must not collapse, for `clippedReferences`' reason.
        if (defs) imageDefinitions += defs.entries.size;
        else imageDefinitionsRefused++;
      }
      // ⚠ Deliberately NOT `continue`: a DICTIONARY still counts as unmapped
      // exactly as it did before, or this changes the loss report's numbers
      // while claiming to only add a count.
    }
    /**
     * ⛔ MATERIAL — `docs/internal/MATERIALS_SCOPE.md` §8, through `dxfImport`'s rule: the two
     * reserved names are not materials (an entity naming `ByLayer` inherits),
     * `Global` and every other name land in the table.
     *
     * ⚠ Read, so NOT counted in `unmapped` — the two reports must not count one
     * object twice (`solids`' rule). ⚠ A frame that does not parse falls through
     * to `unmapped` below rather than vanishing.
     */
    if (classNames?.get(preamble.type)?.dxfName === "MATERIAL") {
      const read = readDwgMaterial(data, fmt, r2013);
      if (read && read.material.name) {
        const name = read.material.name;
        // ⚠ Every MATERIAL by handle, the reserved two included — a LAYER names
        // its material by handle, resolved once the walk is done.
        materialNames.set(Number(row.handle), name);
        // ⚠ A reserved name's losses are not the drafter's: nothing of it is
        // kept to have lost anything. `dxfMaterialTable`'s order exactly.
        // ⚠ UNGUARDED: no file we own has a reserved material with a loss, so a
        // mutant moving this line out of the branch survived (2026-10-02).
        if (name !== ACAD_BY_LAYER && name !== ACAD_BY_BLOCK) {
          materials.push(materialFromAcad(read.material, materialLosses, "dwg"));
          for (const l of read.losses) materialLosses.add(l);
        }
        continue;
      }
    }
    if (classNames?.get(preamble.type)?.dxfName === "SPATIAL_FILTER") continue;
    if (classNames?.get(preamble.type)?.dxfName === "SORTENTSTABLE") {
      const table = readDwgSortEntsTable(data, fmt, r2013, preamble.type);
      if (table) {
        sortTables.push(table);
        continue;
      }
    }
    if (
      !MAPPED.has(preamble.type) &&
      preamble.type !== wipeoutType &&
      preamble.type !== mleaderType &&
      preamble.type !== DWG_TYPE_POLYFACE &&
      !acisTypes.has(preamble.type)
    ) {
      unmapped.set(preamble.type, (unmapped.get(preamble.type) ?? 0) + 1);
      continue;
    }
    /**
     * ⚠⚠ **`r2013` — NOT `r2010`.** This line passed `r2010` for both, on a
     * reading of §20.4.1 that turned out to be wrong, and it was right for
     * `AC1032` by luck and wrong for every `AC1024` spline: all 6,740 of them
     * failed to decode in one drawing while the reader's own test suite passed.
     */
    const read =
      preamble.type === TYPE_LINE
        ? readDwgLine(data, fmt, r2013)
        : preamble.type === TYPE_VIEWPORT
          ? readDwgViewport(data, fmt, r2013)
        : preamble.type === TYPE_SPLINE
          ? readDwgSpline(data, fmt, r2013)
          : preamble.type === TYPE_ARC
            ? readDwgArc(data, fmt, r2013)
            : preamble.type === TYPE_MTEXT
              ? readDwgMText(data, fmt, r2013)
              : preamble.type === TYPE_TEXT
                ? readDwgText(data, fmt, r2013)
              : preamble.type === TYPE_LWPOLYLINE
                ? readDwgLwPolyline(data, fmt, r2013)
                : preamble.type === TYPE_ATTDEF
                  ? readDwgAttribute(data, fmt, r2013, r2018)
                  : preamble.type === TYPE_DIM_LINEAR || preamble.type === TYPE_DIM_ALIGNED
                    ? readDwgDimension(data, fmt, r2013)
                  : TYPE_DIM_KINDS.has(preamble.type)
                    ? readDwgDimensionRecord(data, fmt, r2013)
                    : preamble.type === TYPE_OLD_POLYLINE
                      ? readDwgPolyline(data, fmt, r2013)
                      : preamble.type === TYPE_HATCH
                        ? readDwgHatch(data, fmt, r2013)
                        : preamble.type === TYPE_LEADER
                          ? readDwgLeader(data, fmt, r2013)
                  : preamble.type === wipeoutType
                  ? readDwgImage(data, fmt, r2013, wipeoutType)
                : preamble.type === mleaderType
                  ? readDwgMLeader(data, fmt, r2013, mleaderType)
                : preamble.type === DWG_TYPE_POLYFACE
                  ? readDwgPolyface(data, fmt, r2013)
                : acisTypes.has(preamble.type)
                  ? /**
                     * ⚠ Only `.common` is real. Typed as a simple entity so the
                     * per-type casts below still compile; none of them is
                     * reached for a solid, because `acisPlaced` answers first.
                     */
                    (acisCommon(data) as unknown as ReturnType<typeof readDwgSimpleEntity>)
                : readDwgSimpleEntity(data, fmt, r2013);
    if (!read) {
      unreadable++;
      continue;
    }
    // ⚠ Collected here rather than in `dwgHatchEntity`, which returns ONE entity
    // and has nowhere to put a drawing-wide fact — the same reason the DXF
    // reader does this in a pass of its own.
    const readHatch = (read as { hatch?: DwgHatch }).hatch;
    if (readHatch && !readHatch.solidFill && readHatch.definition.length) {
      hatchPatterns.push({
        name: readHatch.name,
        pairs: dxfPairsFromDwgDefinition(readHatch.definition),
        // ⚠ DWG angles are RADIANS and the converter takes DEGREES.
        patternAngleDeg: (readHatch.angle * 180) / Math.PI,
        patternScale: readHatch.scale,
      });
    }
    const common = read.common;
    /**
     * ⚠ Entities beyond the first from ONE object. Empty for every type but
     * MULTILEADER, and placed in the same branch as the first so a leader
     * cannot land in a different space from its siblings.
     */
    const alsoPlace: Entity[] = [];
    const layerId = dwgLayerIdFor(data, fmt, common, layerNames);
    if (!layers.has(layerId)) layers.set(layerId, makeLayer(layerId));
    /**
     * §9. ⛔⛔ **Counted, not carried** — Draft models per-viewport visibility
     * (`engine/scene/vpOverride.ts`) and neither reader fills it, so the loss is
     * REPORTED rather than fixed. The read exists to feed that sentence and does
     * nothing else.
     *
     * ⚠⚠ **Null handles and layers the drawing does not have are SKIPPED, and
     * that is the whole difficulty.** `8800`'s viewport carries a list of
     * ELEVEN: five null handles and six layers. *A count of slots is not a
     * count of layers* — reporting eleven, or six where the drawing has one,
     * are both wrong in ways a drafter cannot check. `layerNames` holds exactly
     * the layers the drawing defines, so both classes fall out of the lookup.
     */
    if (preamble.type === TYPE_VIEWPORT) {
      const vp = (read as { viewport: DwgViewport }).viewport;
      const refs = readDwgEntityHandles(data, fmt, common);
      if (refs && vp.frozenLayerCount > 0) {
        for (let i = 0; i < vp.frozenLayerCount; i++) {
          const name = layerNames.get(refs.bits.handle().value);
          if (name !== undefined) vpFrozenLayers.add(name);
        }
      }
    }
    /**
     * ⛔ A 3D solid or surface: its ACIS model, through the STEP door's mesher.
     * ⚠ One object can be several bodies (one per lump); the first is `entity`
     * and the rest ride in `alsoPlace`, so all of them land in one space. A
     * refusal is counted by reason and the object goes no further — it is NOT
     * also counted in `unmapped`.
     */
    let acisPlaced: Entity[] | null = null;
    if (acisTypes.has(preamble.type)) {
      const model = acisByHandle.get(common.handle);
      const placed = model
        ? dwgSolidEntities(model, "", layerId, nextId, unitOfDrawing())
        : ({ ok: false, refusal: "notStored" } as const);
      if (!placed.ok || !placed.value.entities.length) {
        const why: DwgSolidRefusal = placed.ok ? "mesh" : placed.refusal;
        solids.refused.set(why, (solids.refused.get(why) ?? 0) + 1);
        continue;
      }
      solids.placed++;
      solids.triangles += placed.value.triangles;
      acisPlaced = placed.value.entities;
      alsoPlace.push(...acisPlaced.slice(1));
    }
    /**
     * ⚠ Keyed on the TYPE CODE rather than on the shape of what came back:
     * §20.4.16's 2D polyline and §20.4.85's LWPOLYLINE both return a field
     * called `polyline` and they are different records. **Narrowing by property
     * name would have picked whichever the compiler saw first.**
     */
    /**
     * ⛔ §20.4.33's POLYFACE MESH — the shape Draft's own DWG writer gives a 3D
     * solid — as the mesh body a DXF polyface becomes (`dxfMesh.ts`'s
     * `polyfaceMesh`, `meshImport.ts`'s `meshEntitiesFor`): one reader for the
     * faces whichever door they came through.
     *
     * ⚠⚠ WHOLE OR NOT AT ALL, `dxfMesh.ts`'s rule: a vertex that will not read,
     * or a face naming a vertex the mesh lacks, refuses the whole mesh — it is
     * counted in `unmapped` under the polyline's type rather than placed with a
     * hole.
     */
    let meshPlaced: Entity | null = null;
    if (preamble.type === DWG_TYPE_POLYFACE) {
      const pface = read as unknown as DwgPolyfaceRead;
      const run = pface.owned.map((h) => {
        const bytes = objectByHandle(h);
        return bytes ? readDwgPfaceVertex(bytes, fmt, r2013) : null;
      });
      const mesh = run.every((v) => v !== null)
        ? polyfaceMesh(
            run.map((v) =>
              v!.kind === "location"
                ? { at: v!.point, flags: v!.flags, indices: [] }
                // ⚠ A DWG face record has no flags field; its TYPE says what
                // DXF's 128-without-64 says.
                : { at: [0, 0, 0] as const, flags: 128, indices: v!.indices },
            ),
          )
        : null;
      if (!mesh || !mesh.ok) {
        unmapped.set(preamble.type, (unmapped.get(preamble.type) ?? 0) + 1);
        continue;
      }
      const triangles = mesh.mesh.tris.length / 3;
      meshPlaced = meshEntitiesFor(
        [{ name: "", mesh: mesh.mesh, triangles, closed: openEdgesOf(mesh.mesh) === 0 }],
        "",
        nextId,
        layerId,
      )[0]!;
    }
    let entity: Entity | null = meshPlaced
      ? meshPlaced
      : acisPlaced
      ? acisPlaced[0]!
      : preamble.type === TYPE_LINE
        ? dwgLineEntity((read as { line: Parameters<typeof dwgLineEntity>[0] }).line, layerId, nextId)
        : preamble.type === TYPE_VIEWPORT
          ? dwgViewportEntity((read as { viewport: DwgViewport }).viewport, layerId, nextId)
        : preamble.type === TYPE_SPLINE
          ? dwgSplineEntity((read as { spline: DwgSpline }).spline, layerId, nextId)
          : preamble.type === TYPE_ARC
            ? dwgArcEntity((read as { arc: DwgArc }).arc, layerId, nextId)
            : preamble.type === TYPE_MTEXT
              ? (() => {
                  // ⚠ Counted on the RAW string, before the reduction, and with
                  // `dxfImport`'s own predicate — the list of what is modelled
                  // lives with the parser so the two formats cannot drift.
                  if (losesInlineFormatting((read as { mtext: DwgMText }).mtext.text)) mtextFormatting++;
                  return dwgTextEntity((read as { mtext: DwgMText }).mtext, layerId, nextId);
                })()
              : preamble.type === TYPE_TEXT
                ? dwgPlainTextEntity((read as { text: DwgText }).text, layerId, nextId)
              : preamble.type === TYPE_LWPOLYLINE
                ? dwgPolylineEntity((read as { polyline: DwgLwPolyline }).polyline, layerId, nextId, () => polylineWidthsVarying++)
                : preamble.type === TYPE_ATTDEF
                  ? dwgAttributeEntity((read as { attribute: DwgAttribute }).attribute, layerId, nextId)
                  : preamble.type === TYPE_DIM_LINEAR || preamble.type === TYPE_DIM_ALIGNED
                    ? dwgDimensionEntity(
                        (read as { dimension: DwgDimension }).dimension,
                        preamble.type === TYPE_DIM_ALIGNED,
                        layerId,
                        nextId,
                        () => dimensionsApproximated++,
                      )
                  : TYPE_DIM_KINDS.has(preamble.type)
                    ? dwgDimensionKindEntity(
                        read as unknown as NonNullable<ReturnType<typeof readDwgDimensionRecord>>,
                        layerId,
                        nextId,
                      )
                    : preamble.type === TYPE_OLD_POLYLINE
                      ? dwgOldPolylineEntity(
                          (read as { polyline: DwgPolyline }).polyline,
                          (read as { polyline: DwgPolyline }).polyline.vertices
                            .map((h) => vertexData.get(h))
                            .filter((v) => v !== undefined),
                          layerId,
                          nextId,
                          () => polylineWidthsVarying++,
                        )
                      : preamble.type === TYPE_CIRCLE
                        ? dwgCircleEntity((read as { entity: DwgSimpleEntity }).entity, layerId, nextId)
                        : preamble.type === TYPE_ELLIPSE
                          ? dwgEllipseEntity((read as { entity: DwgSimpleEntity }).entity, layerId, nextId)
                          : preamble.type === TYPE_LEADER
                          ? dwgLeaderEntity((read as { leader: DwgLeader }).leader, layerId, nextId)
                          : preamble.type === TYPE_HATCH
                            ? dwgHatchEntity((read as { hatch: DwgHatch }).hatch, layerId, nextId)
                          : preamble.type === TYPE_SOLID
                            ? dwgSolidEntity((read as { entity: DwgSimpleEntity }).entity, layerId, nextId)
                            : preamble.type === TYPE_RAY || preamble.type === TYPE_XLINE
                              ? dwgConstructionEntity(
                                  (read as { entity: DwgSimpleEntity }).entity,
                                  preamble.type === TYPE_RAY,
                                  layerId,
                                  nextId,
                                )
                              : preamble.type === wipeoutType
                                ? dwgWipeoutEntity((read as { image: DwgImage }).image, layerId, nextId)
                              : preamble.type === mleaderType
                                ? (() => {
                                    const mleader = (read as { mleader: DwgMLeader }).mleader;
                                    /**
                                     * ⛔ Its drawn properties (0.6.7), as the DXF reader takes them:
                                     * §20.4.48's colours and weight, the context's text height, arrow
                                     * size and landing gap, its arrowhead BLOCK and text STYLE by handle
                                     * — one mapping, `mleaderOverridesFromAcad`. A block content is
                                     * still the leader's loss (`unmapped`, below, as before).
                                     */
                                    const p = mleader.properties;
                                    if (!p) return dwgMLeaderEntities(mleader, layerId, nextId, alsoPlace);
                                    const h = dwgMLeaderHandles(data, fmt, common, p);
                                    const drawn = mleaderOverridesFromAcad({
                                      arrowBlock: h.arrow ? recordNames.get(h.arrow) ?? "" : undefined,
                                      lineColor: p.lineColor,
                                      textColor: p.textColor,
                                      lineweight: p.lineweight,
                                      textHeight: p.textHeight,
                                      arrowSize: p.arrowSize,
                                      landingGap: p.landingGap,
                                      textStyleId: textStyleIdOf(h.textStyle),
                                    });
                                    for (const n of drawn.lost) dimStyleLosses.set(n, (dimStyleLosses.get(n) ?? 0) + 1);
                                    return dwgMLeaderEntities(mleader, layerId, nextId, alsoPlace, drawn.overrides);
                                  })()
                              : dwgPointEntity((read as { entity: DwgSimpleEntity }).entity, layerId, nextId);

    /**
     * ⚠ A degenerate SOLID fills nothing, so `dwgSolidEntity` returns `null`.
     * **Counted as unmapped rather than dropped**: a record that describes no
     * area is a fact about the drawing, not an absence.
     */
    if (!entity) {
      unmapped.set(preamble.type, (unmapped.get(preamble.type) ?? 0) + 1);
      continue;
    }
    // ⛔ A DIMENSION's style, by its DIMSTYLE handle, and its own overrides (0.6.7).
    if (preamble.type === TYPE_DIM_LINEAR || preamble.type === TYPE_DIM_ALIGNED || TYPE_DIM_KINDS.has(preamble.type)) {
      entity = { ...entity, ...dimStyleOf((read as { dimStyle: number | null }).dimStyle, common) } as Entity;
    }
    /**
     * ⛔ A LEADER's style and overrides too (0.6.7) — §20.4.47 names a DIMSTYLE
     * and its EED carries `DSTYLE` as a dimension's does. ⚠ Merged over the
     * leader's OWN overrides (its landing), which the file states per leader.
     */
    // ⛔ A text's STYLE (0.6.7) — the first handle after the common ones.
    if ((preamble.type === TYPE_TEXT || preamble.type === TYPE_MTEXT || preamble.type === TYPE_ATTDEF) && entity.type === "text") {
      const styleId = textStyleIdOf(dwgTextStyleHandle(data, fmt, common));
      if (styleId !== undefined) entity = { ...entity, styleId };
    }
    if (preamble.type === TYPE_LEADER && entity.type === "dimension") {
      const styled = dimStyleOf(dwgLeaderStyleHandle(data, fmt, common), common);
      const own = (entity as { overrides?: DimOverrides }).overrides;
      entity = {
        ...entity,
        ...styled,
        ...(own || styled.overrides ? { overrides: { ...styled.overrides, ...own } } : {}),
      } as Entity;
    }
    /**
     * ⚠⚠ **§20.2's invisibility, which this reader has returned since it was
     * written and nothing ever read.** See `Entity.hidden`: 57% to 76% of
     * the real drawings carry the DXF equivalent.
     */
    if (common.invisible) {
      hiddenCount++;
      entity = { ...entity, hidden: true } as Entity;
    }
    /**
     * ⛔⛔ **THE ENTITY'S OWN INK, and the same sentence above applies to it:
     * read since this reader was written, applied to nothing.**
     *
     * Measured 2026-09-09 against the DXF twins: **`basement.dwg` produced
     * `ByLayer` on 6,247 of 6,247 entities for colour, linetype AND lineweight**,
     * while its twin carries **502 colour overrides and 3,016 explicit widths**.
     * *A reader that yields zero overrides across six thousand entities is not
     * reading them* — and `DwgCommonEntity` had `color`, `rgb` and `lineweight`
     * on it the whole time, with no consumer anywhere. **The third
     * producer-with-no-consumer in this importer**, after the layer table's ink
     * and §20.2's invisibility, which is the note directly above.
     *
     * ⚠ Spread only when there IS one: `dwgEntityColour` and `dwgLineweightMm`
     * return `null` for ByLayer, ByBlock and ByLwDefault, and writing
     * `color: undefined` onto an entity is not the same as leaving it alone —
     * it is an override that says "no override".
     */
    /**
     * ⛔⛔ **THE ENTITY PLANE IS PARSED AND NOT CARRIED — §16.1, and this is a
     * NAMED GAP rather than an oversight.** Measured 2026-09-10.
     *
     * `extrusion` sits on `DwgLine`, `DwgArc`, `DwgLwPolyline`, `DwgMText`,
     * `DwgInsert`, `DwgText`, `DwgPolyline`, `DwgDimensionCommon`,
     * `DwgSimpleEntity` and `DwgLeader`, and `elevation` on six of those —
     * **every one read off the wire and discarded.** `dxfImport` carries the
     * same two facts through `planeOf` and `elevationOf`, so **a drawing whose
     * geometry sits on a rotated UCS imports correctly from a DXF and FLAT from
     * its DWG twin.** *Both readers or neither*, and this is neither.
     *
     * ⚠⚠ **The fields PARSE — that much is measured, not assumed.** Across
     * `basement.dwg`, `6200-004 GUEST ROOM.dwg` and `Amalagtive_template.dwt`,
     * i.e. AC1024 and AC1032: **`extrusion` reads exactly `(0, 0, 1)` on 13,279
     * entities and `elevation` exactly `0` on 3,717 — not one anomaly.** A
     * misparse produces garbage, not `(0, 0, 1)` thirteen thousand times.
     *
     * ⛔ **So why is it not wired?** Because **no drawing in the corpus is
     * anything but flat**, on either side: 24,331 entities across three DXF
     * twins carry zero normals and zero elevations too. Wiring it would be
     * *provably inert on every file we have* — which means the corpus can show
     * it does no harm and **cannot show it does any good.** The one case it
     * exists for is the one case nothing here can exercise, and *a change with
     * no witness is how a plausible-and-wrong reader gets written* — the same
     * reasoning that keeps `on` hardcoded and `dwgAttributeEntity` untouched.
     *
     * ⚠ `dwgEntityPlaneWitness.test.ts` is the TRIPWIRE: it fails the day a
     * drawing with a non-world plane enters the corpus, saying that this is the
     * moment to wire it and that the measurement above is the starting point.
     * **Until then this is a gap that is known, located and sized, which is a
     * different thing from a gap nobody has looked at.**
     */
    const ink = commonInk(common, data, fmt, linetypeNames);
    entity = { ...entity, ...ink } as Entity;
    /**
     * ⚠ A solid of several lumps is several bodies, and every one is the same
     * DWG object's — so every one takes its ink and its hidden flag, not only
     * the first. (A multileader's extra leaders are left as they were.)
     */
    if (acisPlaced) {
      for (let k = 0; k < alsoPlace.length; k++) {
        alsoPlace[k] = { ...alsoPlace[k]!, ...ink, ...(common.invisible ? { hidden: true } : {}) } as Entity;
      }
    }
    // ⚠ Which DWG object built this entity, for §6.11's draw order. Recorded
    // for EVERY space: a sheet has its own SORTENTSTABLE, owned by its block.
    builtFrom.set(entity, common.handle);
    for (const e of alsoPlace) builtFrom.set(e, common.handle);
    if (common.refs.entmode === ENTMODE_MODEL) {
      entities.push(entity, ...alsoPlace);
      continue;
    }
    /**
     * ⚠⚠ **§9's SHEETS, by the same two paths the block references take**:
     * entmode 1 is the ACTIVE paper space — §20.4.51's BLOCK CONTROL says which
     * of the identically-named `*Paper_Space` blocks that is — and a non-active
     * sheet's geometry carries entmode 0 naming its own block as owner, handled
     * with the block definitions below.
     */
    if (common.refs.entmode === 1) {
      const sheet = activePaperSpace === null ? undefined : sheets.get(activePaperSpace);
      if (!sheet) {
        unmapped.set(preamble.type, (unmapped.get(preamble.type) ?? 0) + 1);
        continue;
      }
      sheet.entities.push(entity, ...alsoPlace);
      continue;
    }
    /**
     * ⚠⚠ **An in-block entity names its OWNER**, and that is where its geometry
     * belongs — in the definition's own coordinates, not at the drawing's
     * origin. §20.4.52's owned-entity list is not read (see `readDwgBlockHeader`);
     * this is the other end of the same relation and all 2,186 of this drawing's
     * in-block lines resolve through it.
     */
    const owner = readDwgEntityOwner(data, fmt, common.handle, common);
    const onSheet = owner === null ? undefined : sheets.get(owner);
    if (onSheet) {
      onSheet.entities.push(entity, ...alsoPlace);
      continue;
    }
    const definition = owner === null ? undefined : blocks.get(owner);
    if (!definition) {
      unmapped.set(preamble.type, (unmapped.get(preamble.type) ?? 0) + 1);
      continue;
    }
    definition.entities.push(entity, ...alsoPlace);
  }

  /**
   * The references' attribute VALUES, keyed now that every definition holds
   * all its placeholders — see the INSERT branch for why not earlier, and for
   * the keying rule, which is unchanged: by placeholder when the Nth ATTRIB's
   * tag is the Nth ATTDEF's, else by tag with the first occurrence winning.
   *
   * ⚠ Sparse, as `makeBlockRefFields` makes it: no values, no map.
   */
  for (const { reference, definition, handles } of pendingAttributes) {
    const placeholders = definition.entities.filter(
      (e): e is Extract<Entity, { type: "text" }> => e.type === "text" && !!e.tag,
    );
    const attributes: Record<string, string> = {};
    let slot = 0;
    for (const handle of handles) {
      const value = attributeValues.get(handle);
      if (!value || !value.tag) continue;
      const placeholder = placeholders[slot];
      slot++;
      if (placeholder && placeholder.tag === value.tag) {
        attributes[placeholder.id] = value.value;
        continue;
      }
      // ⚠ FIRST occurrence wins — the file's own order, so a title block keeps
      // its leading revision row rather than its last. See `attributesCollapsed`.
      if (Object.prototype.hasOwnProperty.call(attributes, value.tag)) {
        attributesCollapsed++;
        continue;
      }
      attributes[value.tag] = value.value;
    }
    if (Object.keys(attributes).length) reference.attributes = attributes;
  }

  // ⚠ Built once and reused: the pattern walk needs the same lists the result
  // carries, and rebuilding them here would let the two disagree.
  const blockList = [...blocks.values()];
  const layoutList = [...sheets.values()];
  /**
   * §6.11's DRAW ORDER, applied last — `applySortTable` is `dxfImport`'s, reused
   * rather than reimplemented, so the two paths cannot drift into ordering the
   * same drawing differently. **That drift is the defect this fixes.**
   *
   * ⚠ One table per space, matched by the block it owns. Model space is the
   * common case; a sheet has its own, owned by its `*Paper_Space` block.
   */
  for (const table of sortTables) {
    const inSpace =
      table.owner === modelSpaceHandle
        ? entities
        : (blocks.get(table.owner)?.entities ?? sheets.get(table.owner)?.entities);
    if (!inSpace?.length) continue;
    applySortTable(
      inSpace.map((e: Entity) => ({ handle: (builtFrom.get(e) ?? 0).toString(16), entities: [e] })),
      new Map(
        [...table.keys].map(([entity, sort]) => [entity.toString(16), sort.toString(16)]),
      ),
    );
  }

  const { patterns: definedPatterns } = collectImportedPatterns(hatchPatterns);

  /**
   * ⛔ Each LAYER's MATERIAL (`Layer.material`, `docs/internal/MATERIALS_SCOPE.md` §10) —
   * §20.4.54's material handle, R2007 and later.
   *
   * ⚠⚠ **Resolved by what the handle POINTS AT**, the linetype's rule above:
   * only a MATERIAL is in `materialNames`, so no other handle in the stream
   * (owner, reactors, plot style, linetype) can be taken for it. Here, after
   * the walk, because the MATERIALs can sit anywhere in the object map.
   *
   * ⚠ `Global` lands as ABSENT — the default every layer of every real drawing
   * names — and so do the two reserved names, as `dxfImport`'s 347 does. Any
   * other name is the material the table landed under `acadMaterialId`. ⚠ A
   * pre-R2007 file has no MATERIAL read (§8.6), so its layers carry none.
   */
  for (const [name, handles] of layerHandleRefs) {
    const layer = layers.get(name);
    if (!layer) continue;
    for (const h of handles) {
      const material = materialNames.get(h);
      if (material === undefined) continue;
      if (material !== ACAD_GLOBAL && material !== ACAD_BY_LAYER && material !== ACAD_BY_BLOCK) {
        layer.material = acadMaterialId(material);
      }
      break;
    }
  }

  return {
    patterns: definedPatterns,
    entities,
    blocks: blockList,
    layers: [...layers.values()],
    layouts: layoutList,
    unknownPatterns: hatchPatternsDraftLacks(entities, blockList, layoutList, definedPatterns),
    unmapped,
    unmappedNames: new Map(
      [...unmapped.keys()]
        .map((t) => [t, classNames?.get(t)?.dxfName] as const)
        .filter((e): e is readonly [number, string] => e[1] !== undefined),
    ),
    unreadable,
    solids,
    materials,
    materialLosses,
    hiddenCount,
    cyclicReferences,
    attributesCollapsed,
    mtextFormatting,
    polylineWidthsVarying,
    dimensionsApproximated,
    dimStyles: [...dimStyleTable.styles.values()],
    dimStyleLosses,
    dimStylesUnread,
    textStyles: [...textStyleTable.styles.values()],
    textStyleLosses: textStyleTable.lost,
    fontSubstitutions: textStyleTable.substitutions,
    /**
     * ⚠ Counted from the BUILT layers and entities rather than from the LTYPE
     * records, so a linetype the drawing defines and nobody names cannot
     * inflate it — the same rule as `hiddenCount`, and the same rule the DXF
     * path states at its own pair of counters.
     *
     * ⚠⚠ Over blocks and layouts as well as model space: **model space is not
     * the drawing**, and all five of the corpus's drawing-local linetypes are
     * named by layers an xref brought in.
     *
     * ⛔ **AND THAT LAST SENTENCE IS ALSO A COVERAGE HOLE, measured rather than
     * suspected.** Because every one of them is named by a LAYER — a
     * drawing-wide table — the `blockList`/`layoutList` arms here are never
     * reached by any file in the corpus: a mutant deleting them on 2026-09-10
     * **SURVIVED**, changing no count on any of the three DWGs.
     *
     * ⚠ The DXF side of the identical shape IS guarded, by a hand-written file
     * in `linetypeRefused.test.ts` whose only unknown linetype sits on an entity
     * inside a BLOCK. **The same cannot be written for DWG: Draft has a DXF
     * writer and no DWG writer**, so there is no way to author the witness, and
     * the corpus does not contain one. *Kept because dropping the arms would be
     * wrong the day such a drawing arrives, and recorded because "it is in the
     * code" is not "it is tested".*
     */
    /**
     * ⚠ Computed from the same predicate the readers are handed, so the warning
     * cannot disagree with the path actually taken.
     */
    untestedVersion: dwgReaderVerified(version) ? null : { code: version, release: dwgReleaseName(version) },
    viewportFrozenLayers: vpFrozenLayers.size,
    linetypeUndefined: undefinedLinetypesUsed([...layers.values()], [
      ...entities,
      ...blockList.flatMap((b) => b.entities),
      ...layoutList.flatMap((l) => l.entities),
    ] as { linetype?: string }[]).length,
    clippedReferences,
    imageDefinitions,
    imageDefinitionsRefused,
    xrefModeAssumed: blocks.size
      ? [...blocks.values()].filter((b) => b.source?.modeDefaulted).length
      : 0,
  };
}
