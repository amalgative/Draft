import { BY_BACKGROUND,
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePoint,
  makePolyline,
  makeSpline,
  makeText,
  flatten,
  BY_LAYER,
  BY_BLOCK,
  type Entity,
  type EntityId,
  type Inherited,
} from "../engine/scene/entity";
import { decodeTransparency } from "../engine/color/transparency";
import {
  bsplineRefusal, defaultSampleTolerance, sampleBSplineWithin, type BSpline,
} from "../engine/geometry/bspline";
import { makeBlockRefFields, type BlockDefinition } from "../engine/scene/block";
import { makeDimensionFields } from "../engine/scene/dimension";
import {
  dimensionFromDefinition,
  dimensionTextOverride,
  movedTextAlong,
  readRotatedDimension,
  type DimensionDefinition,
} from "./dimensionDefinition";
import { makeHatchFields } from "../engine/scene/hatch";
import type { DimOverrides, DimStyle } from "../engine/scene/dimStyle";
import type { TextStyle } from "../engine/scene/textStyle";
import { acadFontXdata, collectTextStyles, type AcadTextStyleRecord } from "./textStyleImport";
import { dxfCaretDecode } from "./dxfEncoding";
import {
  ACAD_DIMSTYLE_DEFAULTS,
  ACAD_DIMSTYLE_GROUPS,
  acadDimVarKind,
  collectDimStyles,
  acadDimGroupValue,
  DIMDEC_FOLLOWS_DRAWING,
  DRAFT_XDATA_APP,
  dimOverridesFromAcad,
  mleaderOverridesFromAcad,
  type AcadDimVar,
  type AcadDimVars,
  type AcadDrawingVars,
} from "./dimStyleImport";
import { collectImportedPatterns } from "./dxfHatchPattern";
import type { DrawingPattern } from "../engine/hatch/pattern";
import { hatchPatternsDraftLacks } from "./hatchPatternLoss";
import {
  HATCH_TOL, hatchArcEdgeRun, hatchEllipseEdgeRun, hatchSplineEdgeRun, type HatchSplineEdge,
} from "./hatchEdges";
import { DEFAULT_LAYER_ID, makeLayer, type Layer } from "../engine/scene/layer";
import { ACI_FOREGROUND, aciToHex } from "../engine/color/aciPalette";
import { linetypeByName } from "../engine/scene/linetype";
import type { Point } from "../engine/geometry/vec";
import type { XClip } from "../engine/scene/xclip";
import {
  DEFAULT_IMAGE_BRIGHTNESS,
  DEFAULT_IMAGE_CONTRAST,
  DEFAULT_IMAGE_FADE,
  type ImageDefinition,
} from "../engine/scene/image";
import { unitScaleFactor, type BaseUnit } from "../engine/units/units";
import { canonicalNormal, isWorldNormal, type Point3 } from "../engine/geometry/plane";

/**
 * DXF import (spec.md §13.2, plan.md Phase 3.3).
 *
 * Deliberately TOLERANT. A DXF in the wild is whatever some other program
 * emitted — sections in an unexpected order, entities Draft has no equivalent
 * for, group codes it does not read. The rule throughout is that an unreadable
 * entity is SKIPPED and counted, never fatal: refusing to open a drawing because
 * one entity in ten thousand is malformed is useless to the person who needs the
 * other 9,999.
 *
 * Reads R12 and, for the entity types Draft has, later versions too — the group
 * codes for LINE, CIRCLE, ARC, TEXT and INSERT have not changed, and LWPOLYLINE
 * is handled because everything modern writes it.
 *
 * **Reading is deliberately WIDER than writing**, and the asymmetry is the whole
 * posture of this module rather than an inconsistency. Draft WRITES R12, which
 * has no SPLINE and no ELLIPSE — so both leave as polylines and §13.2's
 * lossy-degradation rule reports it. But a file arriving from somewhere else is
 * whatever that program emitted, and refusing a curve Draft can represent
 * perfectly well because of a limit in Draft's own EXPORT would be a strange
 * thing to do to the person trying to open it. Same reason LWPOLYLINE and MTEXT
 * are read: what a reader accepts is a question about other people's files.
 */

/**
 * A paper SHEET read out of a DXF (spec.md §9, §13.2).
 *
 * ⚠ Its entities are the sheet's OWN geometry — border, title block, notes and
 * the viewports looking into model space — never model geometry. They are kept
 * apart from `entities` because a `Layout` owns its geometry in its own
 * `EntitySpace`, and `addMany` writes to whatever space is on screen: merging
 * these through the ordinary path would drop a title block into the middle of
 * the building, which is the defect `addManyTo`'s own comment records.
 */
export interface ImportedLayout {
  name: string;
  /** In the DXF's OWN units, converted from the millimetres LAYOUT states. */
  paper: { width: number; height: number };
  entities: Entity[];
}

/**
 * ⛔ **Why a record was skipped, in the words a drafter reads.**
 *
 * ⚠ A constant rather than five literals at five call sites: `svgImport`'s
 * `"mask"` was a bare string in no constant, pinned by nothing, **one typo from
 * reporting a cause nobody would ever recognise** while every neighbour was
 * pinned. These are seven — the two mesh causes added 2026-09-24 — and they are the whole set.
 */
export const DXF_SKIP_CAUSES = {
  /** A present-but-unreadable float group — see `hasUnreadableNumber`. */
  unreadableNumber: "unreadable number",
  /** A POLYLINE whose VERTEX run did not yield a drawable line. */
  polylineVertices: "polyline without usable vertices",
  /** A MULTILEADER that produced nothing for a reason that is not block content. */
  emptyMultileader: "multileader with no geometry",
  /** An ATTRIB outside any INSERT — Draft HAS attributes, so this is damage. */
  strayAttribute: "attribute outside a reference",
  /** `toEntity` answered `null`: the record is broken rather than unrepresentable. */
  brokenRecord: "broken record",
  /** A mesh with a face naming a vertex it does not have — refused whole (`dxfMesh.ts`). */
  meshBadFace: "mesh face naming a missing vertex",
  /** A mesh or 3D face with nothing to draw: no face, or only zero-area ones. */
  meshEmpty: "mesh without usable faces",
} as const;

export interface DxfImportResult {
  entities: Entity[];
  layers: Layer[];
  blocks: BlockDefinition[];
  /** §9 sheets, in the order the file declares them. Model space is not one. */
  layouts: ImportedLayout[];
  /**
   * Entity types Draft has no equivalent for, and variants it deliberately
   * refuses — counted under the type's own name.
   *
   * ⚠⚠ **A count here is NOT evidence that a type is unimplemented.** It is what
   * fell through, and why is a separate question: ATTDEF, XLINE/RAY, LEADER and
   * SOLID each sat in this map while already being possible. **Read the case
   * before believing the count.**
   */
  unsupported: Map<string, number>;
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
  /**
   * ⛔⛔ **The patterns the FILE defines, which is the other half of
   * `unknownPatterns`.** A HATCH carries its own pattern definition — the family
   * angles, offsets and dashes — and this reader threw them away and matched on
   * the NAME alone. So a hatch whose name Draft's shipped library does not have
   * fell through to a solid fill, arriving with the geometry needed to draw it
   * correctly sitting in the same record.
   *
   * ⚠⚠ **The 219-of-329 figure above is HISTORICAL, measured 2026-09-11.** All
   * three corpus drawings now report an EMPTY `unknownPatterns`: the shipped
   * library grew to eight and caught up with what those files use. So this is
   * not a fix for a defect the corpus still exhibits — it is what makes a
   * drawing using a pattern Draft does not ship draw correctly, which no file to
   * hand does. The demonstration takes a synthetic drawing, and the one that
   * found the reporting defect beside it is `geok-pattern-probe.dxf`.
   *
   * ⚠ Normalised out of instance form and de-duplicated by name — see
   * `collectImportedPatterns`. In the DRAWING's units, like the store they go in.
   *
   * ⚠ A genuine collision — two hatches naming one pattern and meaning different
   * geometry — is detected by the collector and DISCARDED here, because this
   * result has no surface to report it on and a field nothing reads is worse
   * than a written-down gap. The corpus contains none; if one turns up it will
   * take the first and say nothing, and that is the known cost.
   */
  patterns: DrawingPattern[];
  unknownPatterns: Map<string, number>;
  /**
   * Records that were structurally BROKEN — a polyline with one vertex, an
   * ellipse with no axis, a spline whose knots do not describe a curve. Distinct
   * from `unsupported`, which is about what Draft can represent.
   *
   * ⚠ The TOTAL, kept because it is the sentence a drafter already reads.
   * `skippedCauses` sits beside it and never instead of it — *a message that
   * replaces a familiar number with an unfamiliar breakdown is a worse message
   * even when it carries more.* **Derived from the map, so the two cannot drift.**
   */
  skipped: number;
  /**
   * ⛔⛔ **The same records, BY CAUSE — and a cause may be keyed where a TYPE may
   * not.**
   *
   * The recorded objection, which must survive this: *"`undefined` is 'Draft
   * cannot represent this'; `null` is 'this record is broken'. **Reporting a
   * malformed record as an unsupported TYPE is what made this repo's own DXF
   * priority table wrong four times.**"* ⚠ **That argument stands, and it is why
   * this is not keyed by `r.type`** — a broken record's own type is untrustworthy,
   * so a table built from it is built from the damage.
   *
   * ⛔ **A cause is not a type.** It is what THIS READER decided, at a site that
   * knows why, and it is trustworthy exactly where the record is not. §13.2's
   * rationale is that a drafter acts on a cause: *"1 unreadable number, 1 stray
   * attribute"* is something to go and look at; *"3 malformed"* is not.
   */
  skippedCauses: Map<string, number>;
  /**
   * Curves that came in as an APPROXIMATION of what the file described —
   * §13.2's lossy-degradation rule, for the one loss that used to go unmentioned.
   *
   * ⚠⚠ **Only the resampled splines.** A SPLINE carrying fit points is stored
   * exactly, and a degree-1 one becomes a polyline exactly; neither is counted.
   * What lands here is a spline given only CONTROL POINTS, which §5.8 cannot
   * hold, so it is evaluated and resampled. **That distinction is the whole
   * value of the number**: it says how often real files take the path where
   * Draft is not storing what it was given.
   *
   * ⚠ It was zero-by-omission until 2026-09-03 — `unsupported` is about what
   * Draft cannot represent and `skipped` about what was broken, and an
   * approximation is neither, so it fell between them and was reported nowhere.
   */
  approximated: number;
  /**
   * ROTATED dimensions measured along an angle that is neither an axis nor
   * their own points' direction, which Draft's dimensions cannot hold.
   *
   * ⚠ Its own count and its own sentence, not `approximated`: that one's
   * sentence is about resampled CURVES. These arrive as aligned dimensions with
   * the file's number, line and extension-line directions, and one extension
   * line starting at a different point (`readRotatedDimension`). Shared with
   * the DWG reader, which has the same field.
   */
  dimensionsApproximated: number;
  /**
   * ⛔ Polylines whose width TAPERS — per-vertex start and end widths that are
   * not one value — which Draft's one constant `width` cannot hold
   * (`polylineWidthOf`, fix/093). They arrive at no width, a hairline along
   * the centre line. Shared with the DWG reader, which has the same field.
   */
  polylineWidthsVarying: number;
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
  /**
   * ⛔ The file's TEXT STYLES as Draft's (0.6.7) — `textStyleImport.ts`, one
   * mapping for both readers. A text, an attribute definition and a dimension
   * style (`DIMTXSTY`) name one by id (its name).
   */
  textStyles: TextStyle[];
  /** Per setting (`VERTICAL`, `BACKWARDS`, `UPSIDE-DOWN`, `BIGFONT`): how many styles set it. */
  textStyleLosses: Map<string, number>;
  /** Per shape font Draft drew in another face: that face (a stack) and how many styles use it. */
  fontSubstitutions: Map<string, { face: string; styles: number }>;
  /**
   * Objects that carried a PALETTE colour index Draft chose not to read, so they
   * kept their layer's colour (spec.md §13.2).
   *
   * ⚠⚠ **Its own count, and NOT `unsupported`.** That map's sentence is "Not
   * imported: {what}" — and these objects WERE imported, with their geometry
   * intact and one property defaulted. Reporting them there would state
   * something false about the drawing, which is the same defect as `AREA`
   * telling a drafter their region was not closed.
   *
   * ⚠ Shaped like `approximated` rather than like a map for the same reason it
   * is: a bare count under a complete sentence, because what a drafter needs is
   * not a token but what happened AND what they now have.
   */
  colorIndexed: number;
  /**
   * Objects whose ANNOTATIVE flag was dropped (§8.8).
   *
   * ⚠⚠ **A DEGRADATION rather than a loss: Draft has annotative entities and
   * this carries the object without the flag.** A recipient sees it at the size
   * it happens to be, and it does not rescale in their viewports.
   *
   * ⚠ **Counted per RECORD, not per xdata tag.** `basement_v1.dxf` carries 488
   * `AcadAnnotative` groups across 460 entities — **a drafter loses objects,
   * not tags.**
   *
   * ⚠⚠ **DXF-only, stated rather than implied**: `importDwg` reads no xdata, so
   * a DWG opened with no converter installed loses this silently, alongside the
   * 260 entities that path already loses. The ordinary DWG route converts to
   * DXF first and is counted here.
   */
  annotative: number;
  /**
   * Dynamic blocks whose VISIBILITY STATES were dropped.
   *
   * ⚠⚠ **A LOSS a recipient can tell**: the block arrives showing whatever it
   * was showing, with no way to switch. Found by a byte audit of what Draft's
   * export does not carry — ten of them in `basement_v1.dxf`, worth 119,897
   * bytes, **inside the OBJECTS section that audit twice called inert.**
   */
  blockVisibilityStates: number;
  /**
   * ⚠⚠ Entities the FILE marks hidden — §7.4's group 60.
   *
   * ⚠ 57% to 76% of the real drawings, so this fires on nearly everything a
   * drafter opens, and the sentence it feeds has to read as information rather
   * than as a warning. See `Entity.hidden`.
   */
  hiddenCount: number;
  /**
   * ⚠⚠ **`blockScaleUneven` WAS HERE, removed 2026-09-23 because what it
   * reported stopped being true.** It counted INSERTs with a different positive
   * factor on each axis, because Draft DREW them with one factor on both — the
   * wrong SHAPE, silently. `blockGeometry.transformEntityParts` now draws the
   * stretch (a circle is an ellipse, a text is stretched), so the count would be
   * a warning about a defect that no longer exists: the noise that gets a
   * warning switched off, which is how the `blockRefUneven` counter before it
   * died. What a stretch still approximates is named, per entity type, in
   * `affineParts` and spec.md §7.4.
   */
  /**
   * MTEXT whose inline formatting was reduced to plain runs.
   *
   * ⚠ Height changes, colour changes and font switches inside one string —
   * `{\H2.0x;BIG}` becomes `BIG`. The WORDS survive; the sizes and colours do
   * not, because Draft's text has one height and one colour for the whole
   * string. A defensible reduction, but §13.2 asks that it be said.
   *
   * ⚠⚠ **`\P` is NOT counted, and that was measured rather than assumed.**
   * Paragraph breaks become real newlines and multi-line content is carried, so
   * a note claiming they were lost would be false on every drawing that uses
   * them. See `plainFromMText`.
   */
  mtextFormatting: number;
  /**
   * §7.2. Linetypes this drawing NAMES that Draft does not have, and which
   * therefore draw solid — split by whether Draft could hold them at all.
   *
   * ⛔ `linetypeComplex` is the subset carrying TEXT or shapes along the line
   * (LTYPE group 74). Those are refused **deliberately**: importing their
   * dashes without their labels would draw a gas line and a sewer line
   * identically and label neither, which is a plausible wrong answer rather
   * than a visible refusal. See the note at `ltypeComplex`.
   *
   * ⚠ The two are DISJOINT and are reported as two sentences, because *"Draft
   * does not have this linetype"* and *"Draft cannot hold linetypes that draw
   * text"* send a drafter to two different places.
   */
  linetypeUndefined: number;
  linetypeComplex: number;
  /**
   * §9. DISTINCT layers that a sheet viewport hides and Draft will show.
   *
   * ⚠ Distinct LAYERS across every viewport, not one per viewport.
   */
  viewportFrozenLayers: number;
  /**
   * §20.4.81's image definitions — one per FILE, however many placements.
   *
   * ⚠ Registered before the entities for `layers` and `blocks`' reason: a
   * placement naming one must find it there.
   */
  imageDefs: ImageDefinition[];
  /**
   * ⚠⚠ File NAMES of images in a format this build cannot display — TIFF above
   * all, measured in `webkit2gtk4.1-2.52.5` (`DWG_READER` §7a).
   *
   * ## ⚠⚠ NAMES OF **FILES**, AND NOT A COUNT OF PLACEMENTS
   *
   * The path lives on the shared `IMAGEDEF`, so **ten placements of one scan are
   * one file, one name and one repair.** Counting entities would report ten
   * problems with a single fix — the noun this repository has now got wrong
   * twice, at 460 entities against 488 tags and at `{files}` on a
   * definition-level path.
   *
   * ## ⚠⚠ REPORTED AT IMPORT THOUGH IT FAILS AT PAINT, WHICH IS UNUSUAL
   *
   * Decoding is lazy, so the failure happens on first paint — **in a renderer
   * with no text channel at all**: `drawPlaceholderFrame` takes a colour, not a
   * string. *There is nowhere at the point of failure to say anything.* But the
   * FORMAT is knowable from the extension without decoding a byte, and knowable
   * at the moment the drafter has just opened the file and is reading the
   * report. **A loss is reported where it is observable, and this one is
   * observable a step earlier than it occurs.**
   *
   * ⚠ Without it, an empty frame means *"the file has moved"* — which is what it
   * means everywhere else in Draft — and a drafter spends an afternoon hunting
   * for a file sitting exactly where it should be. **The two repairs are
   * different: find it, versus convert it.**
   */
  imageFormatUnsupported: string[];
  /**
   * ⚠⚠ Block references the file CLIPS, brought in whole — §7c.
   *
   * **Both importers drop this, so both report it.** The DXF path has no clip
   * handling in its `INSERT` case at all; the DWG path has 36 `SPATIAL_FILTER`
   * records it does not read. Draft HAS the field — `BlockRefEntityFields.clip`,
   * and `XCLIP` creates one — so it is a reading gap, not a model gap.
   *
   * ⚠ The reference arrives showing MORE than the drawing showed. **Nothing is
   * missing, there is extra**, which looks exactly like a correct import — and
   * is why it is counted before it can be read.
   */
  clippedReferences: number;
  /**
   * §7f: references whose `mode` was DEFAULTED rather than read.
   *
   * ⚠⚠ **Always ZERO on this path, and that is a fact rather than a stub.** A
   * DXF states both halves on the `BLOCK` record — `70 & 4` says it is a
   * reference and `70 & 8` says it is an overlay — so this door never guesses.
   * **The DWG door does**, because its own flag contradicts its own pathname.
   *
   * ⚠ Present so the two results answer the same questions: a field that exists
   * on one importer and not the other is how a caller comes to handle only one.
   */
  xrefModeAssumed: number;
  /**
   * ⛔⛔ **The drawing's MESHES** — `3DFACE`, polyface and polygon `POLYLINE`s
   * and `MESH` — placed as the same mesh body an STL, OBJ or 3DM mesh becomes
   * (`dxfMesh.ts`, `meshEntitiesFor`). Until 2026-09-24 the three mesh records
   * were counted in `unsupported` and 3DFACE was not read at all.
   *
   * - `placed` / `triangles` — bodies made, and their triangles.
   * - `facesJoined` — 3DFACE records that became part of a body with OTHER
   *   faces (`joinFaces`): the shape is whole, the one-face-at-a-time identity
   *   is not. A notice.
   * - `smoothed` — a MESH with a smoothing level, or a polygon mesh with a fitted
   *   surface, placed as the unsmoothed control mesh. A loss of shape.
   * - `hiddenEdges` — bodies whose file marked an edge invisible, which Draft's
   *   edge drawing cannot honour. A notice.
   *
   * ⚠ A mesh record that is DAMAGED is not here: it is a `skippedCauses` entry,
   * refused whole (`dxfMesh.ts` says why).
   */
  meshes: { placed: number; triangles: number; facesJoined: number; smoothed: number; hiddenEdges: number };
  /**
   * ⛔⛔ **The drawing's 3D SOLIDS AND SURFACES** — `3DSOLID`, `REGION`, `BODY`
   * and the `*SURFACE` records — read from their ACIS models and placed through
   * the DWG slice's own path (`acisModelEntities`, `dwgSolids.ts`), so a solid
   * is the same `SolidEntity` / `SurfaceEntity` whichever door it came through.
   * Until 2026-09-24 every one was counted in `unsupported`.
   *
   * Where the model is: R2000–R2010 as SAT text in the record's group 1/3 lines
   * (`acisSat.ts`); R2013+ as SAB in the `ACDSDATA` section, keyed by the
   * record's handle (`readAcdsData`). ⚠ The SAME shape as
   * `DwgImportResult.solids`, and refused by the same reasons in the same
   * sentences — both readers or neither.
   */
  solids: { placed: number; triangles: number; refused: Map<DwgSolidRefusal, number> };
  /**
   * ⛔⛔ **The drawing's MATERIALS** (`docs/internal/MATERIALS_SCOPE.md` §8) — every
   * `MATERIAL` object in OBJECTS but the two reserved names, in the file's
   * order, referenced or not. Kept, not drawn. An entity's group 347 names one
   * by `Entity.material`.
   *
   * ⚠ Until 2026-09-24 nothing read them, and every DXF imported lost its
   * materials permanently — the ruling's argument for doing this before 1.0.
   */
  materials: Material[];
  /** What the materials held that Draft does not read — REPORTED by name. */
  materialLosses: Set<MaterialLoss>;
  /**
   * §7.7's GROUPS are read into `Entity.group` on the members themselves
   * (`dxfGroupTable`), under the FILE's names. This counts the objects the file
   * put in MORE than one group: §7.7 allows one, so each keeps the first group
   * the file lists and leaves the rest — a loss, so it is said.
   *
   * ⚠ A name the file shares with the drawing it lands in is NOT this reader's
   * business: it cannot see the drawing. `mergeDxfResult` renames on collision
   * (the Q11 ruling, 2026-10-03) and says so there.
   */
  groupMembershipsDropped: number;
  /**
   * The names this reader GENERATED, for the file's unnamed groups (`*A1`, …
   * — `dxfGroupTable`). The file gave them no name, so a clash on one is not a
   * rename to report: the merge mints the next free `GroupN` instead.
   */
  unnamedGroups: string[];
}

import { parseMText, unmodelledCodes } from "./mtextParse";
import { joinFaces, polyfaceMesh, polygonMesh, subdMesh, type DxfMeshRead } from "./dxfMesh";
import { meshEntitiesFor, openEdgesOf } from "./meshImport";
import { acisModelEntities, mmPerInsUnit, type DwgSolidRefusal } from "./dwgSolids";
import { readSab, type AcisModel } from "./acisSab";
import { decodeSatCipher, readSat } from "./acisSat";
import { readDxfMaterial } from "./dxfMaterial";
import {
  ACAD_BY_BLOCK,
  ACAD_BY_LAYER,
  ACAD_GLOBAL,
  materialFromAcad,
  type MaterialLoss,
} from "./acadMaterial";
import type { Material } from "../engine/scene/material";
import { groupKey } from "../engine/scene/group";
import { keepDrafterBlocks } from "./importBlocks";
import { polylineWidthOf, type VertexWidths } from "./polylineWidth";

const RAD = Math.PI / 180;

/**
 * MTEXT's inline formatting reduced to the plain runs Draft can honour.
 *
 * ⚠ **Extracted rather than copied** when MULTILEADER needed it: an mleader's
 * note is an MTEXT string in a different group code, so a second copy of this
 * would be a second answer to "what does `\P` mean" — and the two would drift in
 * exactly the way `mergeImport.ts` was extracted to prevent.
 */
export function plainFromMText(raw: string): string {
  /**
   * ⚠⚠ **ONE reducer, not two.** This was the implementation and `parseMText`
   * repeated its escape handling in order to report runs alongside; **two
   * implementations of "what does `\P` mean" would drift in exactly the way
   * extracting this function was meant to prevent** — and the one that drifted
   * would be this one, because MULTILEADER's note is the quieter caller.
   *
   * ⚠ The merge was not taken on faith. While the two were independent,
   * `parseMText(raw).content` was compared against this function's own output
   * over **all 356 real MTEXTs plus 17 synthetic cases** the real drawings
   * do not contain — nested groups, unbalanced braces, a code without its
   * semicolon — and matched every one. That comparison has since been retired
   * rather than kept: a function compared to itself through a delegation proves
   * nothing and would sit green watching nothing.
   */
  return parseMText(raw).content;
}

/**
 * Twice the signed area of a loop — positive counter-clockwise, negative
 * clockwise.
 *
 * ⚠⚠ **ZERO MEANS THE SIGNED AREA CANCELS, WHICH IS NOT THE SAME AS ENCLOSING
 * NOTHING.** This sentence used to read *"Zero means it encloses nothing"*, and
 * it is false for a self-intersecting loop: a symmetric bowtie —
 * `(0,0) (1,1) (1,0) (0,1)` — returns **0** because its two lobes have equal and
 * opposite area. **Every caller treats 0 as "degenerate, discard"**, so such a
 * boundary is dropped rather than drawn.
 *
 * ⚠ Left as it is rather than "fixed": exact cancellation needs near-perfect
 * symmetry, no drawing in the corpus produces one, and a boundary that crosses
 * itself has no well-defined inside for a hatch to fill anyway. **The sentence
 * was the defect, not the arithmetic** — a caller reading the old one would
 * believe a discard meant an empty loop.
 *
 * ⚠⚠ **And no caller has ever used the SIGN.** All five uses are
 * `Math.abs(shoelace(…)) < ε` — a degeneracy test. The orientation is correct
 * (pinned below) and is, so far, a promise the name makes and nothing collects.
 */
export function shoelace(loop: readonly Point[]): number {
  let a = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    a += (loop[j].x - loop[i].x) * (loop[j].y + loop[i].y);
  }
  return a;
}

/**
 * DXF's atom: a group code and its value, as TEXT.
 *
 * ⚠⚠ **Exported because the ENVELOPE is not the format.** A binary DXF is the
 * same group codes carrying the same values, written as bytes rather than as
 * line pairs — so `dxfBinary.ts` is a second TOKENISER feeding this same
 * stream, and everything from `records()` down is shared. Forking this file for
 * binary would have meant a second entity reader, and the two would have
 * drifted on the first entity type either one learned.
 *
 * ⚠ The value stays a STRING even when the binary form carried a double,
 * because that is what every reader below expects — `num()` calls `Number()` on
 * it, and `hasUnreadableNumber` depends on a non-finite value surviving as
 * text. The binary tokeniser formats with JavaScript's shortest round-tripping
 * representation, so no precision is lost crossing back through the string.
 */
export interface DxfPair {
  code: number;
  value: string;
}

/** The in-module name, so the ~30 uses below did not have to change. */
type Pair = DxfPair;

/** DXF is a flat stream of (code, value) pairs; everything else is convention. */
function readPairs(text: string): Pair[] {
  // Split on either line ending: plenty of writers emit bare LF despite the
  // specification, and refusing those files would exclude most of Unix.
  const lines = text.split(/\r\n|\n|\r/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    // A non-numeric code means the stream has desynchronised — usually a value
    // containing a newline. Stopping beats emitting nonsense from there on.
    if (!Number.isFinite(code)) break;
    out.push({ code, value: lines[i + 1] });
  }
  return out;
}

/** One entity's group codes, gathered until the next `0`. */
interface Record0 {
  type: string;
  codes: Map<number, string[]>;
  /**
   * Set by `num` when a group is PRESENT and does not parse to a finite number.
   * The driver counts such a record as `skipped` rather than importing geometry
   * built on a substituted zero.
   */
  unreadable?: boolean;
  /**
   * The same pairs IN ORDER.
   *
   * ⚠⚠ **HATCH cannot be read from `codes` and nothing else can be trusted to
   * notice.** Its boundary paths are delimited by COUNTS rather than markers —
   * `91` paths, each `93` edges — and every path draws from the same `10`/`20`
   * pools as the seed points at the end. Reconstructing that from parallel
   * lists means consuming several of them in exact lockstep, where ONE miscount
   * silently shifts every later path into plausible-but-wrong geometry. That is
   * the worst failure this importer could have: a hatch that covers the wrong
   * region still looks like a hatch.
   *
   * The format is defined as an ordered stream, so it is read as one. Kept for
   * every record rather than just HATCH because a conditional would be a second
   * thing to keep in step with the switch.
   */
  pairs: Pair[];
}

function num(r: Record0, code: number, fallback = 0): number {
  const v = r.codes.get(code)?.[0];
  if (v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Does this record carry a FLOAT group that is present and does not parse?
 *
 * ⚠⚠ **A value that is there and unreadable is not the same as one that is
 * absent, and `num` returns the fallback for both.** A `LINE` whose group 10 read
 * `1E400` — which `Number` parses to `Infinity` under IEEE 754, and which a
 * text-mangling exporter or an overflowing unit conversion produces easily —
 * imported as a line starting at the ORIGIN. Measured: one entity, `x = 0`, and
 * every count in the report at zero.
 *
 * ⚠ That fits none of §13.2's three channels. `unsupported` is what Draft cannot
 * represent; `skipped` is a record that was broken; `approximated` is usable
 * geometry with a caveat. **Geometry silently moved somewhere else is none of
 * them**, and it is worse than an absence because an absence is visible.
 *
 * Such a record is counted as `skipped` and produces nothing. Checked before any
 * branch builds, because the driver has a dozen branches and a check after them
 * would be a dozen chances to miss one.
 *
 * ⚠ **Only DXF's float groups, 10-59**, which are unambiguously numeric in the
 * specification. A wider sweep would risk condemning a record for a code Draft
 * never reads; the risk being closed is geometry silently relocated, and geometry
 * lives in these groups.
 *
 * ⚠ Found by running the geometry-kernel session's `!(x > 0)` signature against
 * Draft. Its own STEP reader had the same defect — a `CIRCLE` of radius `1.E400`
 * read as a curve without complaint — and of three implementations checked that
 * day, every one caught one costume of the fault and leaked the other.
 */
function hasUnreadableNumber(r: Record0): boolean {
  for (const [code, values] of r.codes) {
    if (code < 10 || code > 59) continue;
    for (const v of values) {
      // ⚠ No blank-string special case: `Number("")` and `Number("   ")` are both
      // 0, which is finite, so an empty group can never reach this as non-finite.
      // A guard for it was written here and removed — a mutant deleting it killed
      // nothing, because it could not change an outcome.
      if (!Number.isFinite(Number(v))) return true;
    }
  }
  return false;
}

function str(r: Record0, code: number, fallback = ""): string {
  return r.codes.get(code)?.[0] ?? fallback;
}

/**
 * ⛔⛔ **A text record's TEXT, assembled the way DXF splits it** — the one
 * reader of it for TEXT, MTEXT, ATTDEF and ATTRIB.
 *
 * - **MTEXT** splits a string longer than 250 characters into group-3 CHUNKS,
 *   in order, followed by group 1 with the remainder. ⚠ Until 0.6.7 this read
 *   group 1 FIRST and then only the FIRST group 3 — a 960-character note came
 *   back as its last 210 characters followed by its first 250, and the middle
 *   gone. (ezdxf's `split_mtext_string` writes exactly this split; the
 *   reference application's own DXFs carry it, `mtextLongText.test.ts`.)
 * - **ATTDEF / ATTRIB** have no chunks of their own — their group 3 is the
 *   PROMPT — but a MULTI-LINE one carries an EMBEDDED MTEXT after `101
 *   Embedded Object`, chunked as above, and its group 1 before the marker holds
 *   only the first line. ⚠ Group 1 was joined across the marker, so the value
 *   read as the first line followed by the embedded text's LAST chunk. The
 *   embedded text is the attribute's text, and it is MTEXT markup
 *   (`multiline: true`).
 * - **TEXT** is group 1, one string.
 *
 * ⚠ Extended data (1000+) is never text: the scan stops at it. ⚠ And the
 * result is caret-DECODED (`dxfCaretDecode`): `^I` is the tab a DWG holds.
 */
function dxfRecordText(r: Record0): { raw: string; multiline: boolean } {
  const own: string[] = [];
  const ownChunks: string[] = [];
  const embedded: string[] = [];
  const embeddedChunks: string[] = [];
  let inEmbedded = false;
  for (const { code, value } of r.pairs) {
    if (code >= 1000) break;
    if (code === 101) {
      inEmbedded = true;
      continue;
    }
    if (code === 1) (inEmbedded ? embedded : own).push(value);
    else if (code === 3) (inEmbedded ? embeddedChunks : ownChunks).push(value);
  }
  // ⚠ Caret pairs decoded on the JOINED string — see `dxfCaretDecode`.
  if (r.type === "MTEXT") return { raw: dxfCaretDecode(ownChunks.join("") + own.join("")), multiline: true };
  if ((r.type === "ATTDEF" || r.type === "ATTRIB") && inEmbedded && (embedded.length || embeddedChunks.length)) {
    return { raw: dxfCaretDecode(embeddedChunks.join("") + embedded.join("")), multiline: true };
  }
  return { raw: dxfCaretDecode(own[0] ?? ""), multiline: false };
}

function point(r: Record0, base = 10): Point {
  return { x: num(r, base), y: num(r, base + 10) };
}

/** Group the pair stream into records, one per `0` marker. */
function records(pairs: readonly Pair[]): Record0[] {
  const out: Record0[] = [];
  let current: Record0 | null = null;
  for (const { code, value } of pairs) {
    if (code === 0) {
      current = { type: value.trim().toUpperCase(), codes: new Map(), pairs: [] };
      out.push(current);
      continue;
    }
    if (!current) continue;
    current.pairs.push({ code, value });
    const list = current.codes.get(code);
    if (list) list.push(value);
    else current.codes.set(code, [value]);
  }
  return out;
}

/**
 * MULTILEADER, as §8.11's LEADER dimensions (spec.md §13.2).
 *
 * ⚠⚠ **ONE record becomes SEVERAL entities**, which is why it lives here rather
 * than in `toEntity`: an mleader can carry more than one leader line off a single
 * landing — the drafter's way of writing one note against three things — and
 * Draft's leader dimension is a single arrow with a single bend. It imports as
 * one leader per LINE, and **the note goes on the FIRST only**: putting it on all
 * of them would print the same words three times, which is not what the drawing
 * says. The rest are text-less leaders, a state §8.11 already allows in as many
 * words ("an empty string is a deliberate blank dimension").
 *
 * ⚠⚠ **Read from the ORDERED pair stream, for the same reason HATCH is** — and
 * this record is worse. `CONTEXT_DATA{`/`LEADER{`/`LEADER_LINE{` nest three deep
 * and REUSE codes at every level: `10`/`20`/`30` is the content base point, then
 * the last leader point, then a leader-line vertex; `40` is the content scale and
 * then the dogleg length; and **`304` is BOTH the note's text and the literal
 * `LEADER_LINE{` that opens a nesting level**. A flattened code map cannot tell
 * any of those apart, and the failure mode is a note attached to the wrong arrow.
 *
 * ⚠ **Scoped from the files.** All 120 mleaders across the three real drawings
 * carry MTEXT content (never a block), on ONE line, at rotation 0, with every
 * leader line holding exactly ONE vertex and every leader carrying a dogleg —
 * 129 leader lines in all. Block content is left to `unsupported`, counted and
 * reported, rather than guessed at.
 *
 * ⚠ **The stored numbers are already in drawing units — do NOT apply code 40.**
 * The context scale (4, 16, 24 or 48 in these files) is what the reference
 * application used to derive them and is recorded for round-tripping; the
 * coordinates, the char height and the dogleg length beside it are the drawn
 * values. Multiplying by it would import every note at 4 to 48 times its size,
 * which on a sheet full of annotation looks like a different drawing rather
 * than like a bug. Checked against ezdxf's own rendering of the same records:
 * char height 0.375 with scale 4.0 renders as TEXT of height 0.375.
 */
function mleaderDimensions(
  r: Record0,
  nextId: () => EntityId,
  layerId: string,
  plane: { normal?: Point3; elevation?: number },
  /** A BLOCK_RECORD handle's name — the arrowhead (group 342). */
  blockName: (handle: string) => string = () => "",
  /** Count a property the leader could not hold — `dimStyleLosses`. */
  noteLost: (name: string) => void = () => {},
  /** A STYLE handle's imported text style id — group 343 (0.6.7). */
  textStyleIdOf: (handle: string) => string | undefined = () => undefined,
): { entities: Entity[]; unsupported: boolean } {
  const P = r.pairs;

  let inContext = false;
  /** The current LEADER{...} being read, and the leader lines found inside it. */
  let leader: { bend?: Point; landing?: number; lines: Point[][] } | null = null;
  let line: Point[] | null = null;

  let text = "";
  let textHeight = 0;
  let arrowSize = 0;
  let textGap = 0;
  let blockContent = false;
  /** The record's own properties, after its CONTEXT_DATA — `leaderPropertiesFromAcad`. */
  let contextSeen = false;
  const props: { arrowBlock?: string; lineColor?: number; textColor?: number; lineweight?: number; textStyleId?: string } = {};
  const leaders: { bend: Point; landing: number; lines: Point[][] }[] = [];

  const closeLeader = () => {
    if (leader?.bend) leaders.push({ bend: leader.bend, landing: leader.landing ?? 0, lines: leader.lines });
    leader = null;
  };

  for (let i = 0; i < P.length; i++) {
    const code = P[i].code;
    const value = String(P[i].value).trim();

    if (code === 300) { inContext = value.startsWith("CONTEXT_DATA"); continue; }
    if (code === 301) { closeLeader(); inContext = false; contextSeen = true; continue; }
    if (!inContext) {
      // ⚠ AFTER the context: the entity's own drawn properties (0.6.7). The same
      // codes inside the context mean other things, so only these are read here.
      if (contextSeen) {
        if (code === 342) props.arrowBlock = blockName(value);
        else if (code === 91) props.lineColor = Number(value);
        else if (code === 92) props.textColor = Number(value);
        else if (code === 171) props.lineweight = Number(value);
        // ⛔ The note's text STYLE (0.6.7), by the id the file's style takes.
        else if (code === 343) props.textStyleId = textStyleIdOf(value);
      }
      continue;
    }

    if (code === 302) { closeLeader(); leader = { lines: [] }; continue; }
    if (code === 303) { closeLeader(); continue; }
    // ⚠ `304` opens a leader line INSIDE a leader and is the note's text outside
    // one. The same code, two meanings, one level apart.
    if (code === 304) {
      if (leader) { line = []; leader.lines.push(line); }
      else text = plainFromMText(dxfCaretDecode(value));
      continue;
    }
    if (code === 305) { line = null; continue; }

    if (code === 10) {
      const at = { x: Number(P[i].value), y: Number(P[i + 1]?.code === 20 ? P[i + 1].value : 0) };
      if (line) line.push(at);
      else if (leader) leader.bend = at;
      // The context's own `10` is the content base point, which Draft derives
      // from the bend and the landing rather than storing.
      continue;
    }
    if (code === 40 && leader) { leader.landing = Number(P[i].value); continue; }
    if (code === 41 && !leader) { textHeight = Number(P[i].value); continue; }
    if (code === 140 && !leader) { arrowSize = Number(P[i].value); continue; }
    if (code === 145 && !leader) { textGap = Number(P[i].value); continue; }
    // 296 = 1 means the content is a BLOCK, which Draft's leader cannot carry.
    if (code === 296 && !leader && Number(P[i].value) === 1) { blockContent = true; continue; }
  }
  closeLeader();

  if (blockContent) return { entities: [], unsupported: true };

  // ⛔ `mleaderOverridesFromAcad` — the mapping the DWG reader uses too (0.6.7).
  const drawn = mleaderOverridesFromAcad({ ...props, textHeight, arrowSize, landingGap: textGap });
  for (const name of drawn.lost) noteLost(name);
  const overrides = drawn.overrides;

  const entities: Entity[] = [];
  for (const ld of leaders) {
    for (const verts of ld.lines) {
      // ⚠ The FIRST vertex is the arrow tip. A leader line with more than one
      // vertex bends on its way to the landing, which Draft's leader cannot
      // hold; the arrow and the landing are still right, so the note is kept
      // and the intermediate bends are what is lost. None of the 129 leader
      // lines in the real drawings has any.
      if (!verts.length) continue;
      const arrow = verts[0];
      entities.push({
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        ...makeDimensionFields("leader", arrow, ld.bend, ld.bend, {
          // ⚠ Only the first leader line carries the note; see the block above.
          ...(entities.length === 0 && text ? { textOverride: text } : { textOverride: "" }),
          overrides: {
            ...overrides,
            // The landing length is stated per mleader, so it rides as an
            // override rather than taking the style's — a note whose landing
            // came from Draft's default would move away from its own text.
            ...(ld.landing > 0 ? { leaderLanding: ld.landing } : {}),
          },
        }),
        ...plane,
      });
    }
  }
  return { entities, unsupported: false };
}

/**
 * DXF `$INSUNITS` as a `BaseUnit`, for turning LAYOUT's millimetres into the
 * units the rest of the file is drawn in.
 *
 * Six codes are mapped — inches, feet, and the four metric ones. Anything else,
 * of the twenty-odd DXF defines, answers `unitless`, which makes the paper
 * conversion a no-op rather than a guess.
 *
 * ⚠⚠ **This said the mapping covered "the values these drawings actually use,
 * plus the metric ones", and that stopped being the reason on 2026-09-04** —
 * partly because it never quite was. `feet` is neither used by the real files nor
 * metric, so the sentence did not describe its own code; and the real files all
 * state `1`, so for as long as that was the justification, five of the six arms
 * rested on nothing. Mutation said so plainly: `case 4` and `case 6` returning
 * "inches" both SURVIVED the entire suite, while a control on `case 1` was killed
 * by two tests.
 *
 * ⚠ The reason now is that every arm is exercised, which is a property of the
 * TESTS rather than of the drawings — `dxfImport.test.ts` imports a sheet at each
 * of millimetres, metres, centimetres and feet and checks the paper size it comes
 * out at. That is what makes this table trustworthy; "our files happen not to use
 * the others" never did, because the failure it invites is one nothing downstream
 * disagrees with.
 */
/**
 * One `$`-named HEADER variable, read as the pair FOLLOWING its `9`.
 *
 * ⚠⚠ **The HEADER is ONE record, so `codes` is useless here** — nothing in it
 * carries a `0`, so every variable in the file's header flattens into the same
 * few code lists and `codes.get(70)` hands back the first `70` in the whole
 * section rather than the one belonging to this variable.
 *
 * ⚠⚠ **AND THE FLATTENED VERSION PASSED ON TWO FILES OUT OF THREE.** Written
 * that way first, `6200-004 GUEST ROOM.dxf` and `Amalagtive_template.dxf` both
 * read `$INSUNITS` as 1 — correctly, by coincidence, because the first `70` in
 * their headers happens to be 1 — while `basement_v1.dxf` read 0 and imported
 * its sheets at 431.8 × 279.4, the raw millimetres. **A majority of green files
 * is not a reading.** Same lesson as HATCH and MULTILEADER, met a third time, in
 * code written by someone who had just documented it twice.
 */
/** A header variable's value, or `undefined` when the header does not state it — `headerVar` says 0 for both. */
function headerVarStated(all: Record0[], name: string): number | undefined {
  for (const r of all) {
    const pairs = r.pairs;
    for (let i = 0; i < pairs.length - 1; i++) {
      if (pairs[i].code !== 9 || pairs[i].value.trim().toUpperCase() !== name) continue;
      const v = Number(pairs[i + 1].value);
      return Number.isFinite(v) ? v : undefined;
    }
  }
  return undefined;
}

function headerVar(all: Record0[], name: string): number {
  for (const r of all) {
    const pairs = r.pairs;
    for (let i = 0; i < pairs.length - 1; i++) {
      if (pairs[i].code !== 9) continue;
      if (pairs[i].value.trim().toUpperCase() !== name) continue;
      return Number(pairs[i + 1].value) || 0;
    }
  }
  return 0;
}

/**
 * ⛔ The DIMSTYLE table as Draft's dimension styles (0.6.7) — every record's
 * groups by `ACAD_DIMSTYLE_GROUPS`, its references resolved to NAMES, and the
 * mapping `dwgImport` shares (`collectDimStyles`).
 *
 * ⚠ A record states only the variables that differ from the format's default
 * (`ACAD_DIMSTYLE_DEFAULTS`); `dwgDimStyle.test.ts` holds three real twins to
 * that. ⚠ R2000+ names a style's text style, arrowheads and linetypes by
 * HANDLE (340–347), resolved through the STYLE, BLOCK_RECORD and LTYPE
 * tables; R12 names its arrowheads in 5, 6 and 7.
 */
/**
 * ⛔ The STYLE table as Draft's text styles (0.6.7) — `collectTextStyles`,
 * which `dwgImport` shares. ⚠ The TrueType family is the record's `ACAD` xdata
 * (1000) and its bold/italic bits are 1071's; group 3 is a FILE name.
 */
function dxfTextStyleTable(all: Record0[]): ReturnType<typeof collectTextStyles> {
  const records: AcadTextStyleRecord[] = [];
  for (const r of all) {
    if (r.type !== "STYLE") continue;
    const flags = num(r, 70);
    const name = str(r, 2, "");
    // ⚠ Bit 1 is a linetype's SHAPE file, not a text style.
    if (!name || flags & 1) continue;
    const xdata = r.pairs.filter((p) => p.code >= 1000).map((p) => ({ code: p.code, value: p.value }));
    const { family, flags: familyFlags } = acadFontXdata(xdata);
    records.push({
      name,
      fontFile: str(r, 3, ""),
      bigFont: str(r, 4, ""),
      family,
      familyFlags,
      height: num(r, 40),
      widthFactor: num(r, 41, 1),
      obliqueDegrees: num(r, 50),
      vertical: (flags & 4) !== 0,
      generation: num(r, 71),
    });
  }
  return collectTextStyles(records);
}

function dxfDimStyleTable(all: Record0[]): {
  drawing: AcadDrawingVars;
  styles: Map<string, DimStyle>;
  varsByName: Map<string, AcadDimVars>;
  lost: Map<string, number>;
  refName: (code: number, handle: string) => string;
} {
  const byHandle = new Map<string, string>();
  for (const r of all) {
    if (r.type !== "STYLE" && r.type !== "BLOCK_RECORD" && r.type !== "LTYPE") continue;
    const h = str(r, 5, "").trim().toUpperCase();
    if (h) byHandle.set(`${r.type}:${h}`, str(r, 2, ""));
  }
  const refName = (code: number, handle: string): string => {
    const h = handle.trim().toUpperCase();
    if (!h || h === "0") return "";
    const table = code === 340 ? "STYLE" : code >= 345 ? "LTYPE" : "BLOCK_RECORD";
    return byHandle.get(`${table}:${h}`) ?? "";
  };
  const records: { name: string; vars: AcadDimVars }[] = [];
  /** ⛔ Styles Draft's own writer marked as following the drawing's precision — see `DIMDEC_FOLLOWS_DRAWING`. */
  const following = new Set<string>();
  for (const r of all) {
    if (r.type !== "DIMSTYLE") continue;
    const name = str(r, 2, "");
    if (!name) continue;
    let app = "";
    for (const { code, value } of r.pairs) {
      if (code === 1001) app = value.trim().toUpperCase();
      else if (app === DRAFT_XDATA_APP && code === 1000 && value.trim() === DIMDEC_FOLLOWS_DRAWING) following.add(name.toLowerCase());
    }
    const vars: AcadDimVars = {};
    for (const { code, value } of r.pairs) {
      // ⚠ 70 is the record's own flags here, not `DIMTFILLCLR`.
      if (code === 70) continue;
      const v = dxfDimVar(code, value, refName);
      if (v) vars[v[0]] = v[1];
    }
    // R12's arrowhead names, by name.
    if (!r.codes.has(105)) {
      for (const [code, k] of [[5, "DIMBLK"], [6, "DIMBLK1"], [7, "DIMBLK2"]] as const) {
        if (r.codes.has(code)) vars[k] = str(r, code, "");
      }
    }
    records.push({ name, vars });
  }
  // ⚠ The drawing's angle precision: a style's `DIMADEC` is held when it is this (`dimStyleFromAcad`).
  // ⚠ And its number format: a style's `DIMLUNIT`/`DIMZIN`/`DIMFRAC`/`DIMAUNIT` are held against it.
  const drawing: AcadDrawingVars = {
    AUPREC: headerVar(all, "$AUPREC"),
    ...(headerVarStated(all, "$LUNITS") !== undefined ? { LUNITS: headerVarStated(all, "$LUNITS") } : {}),
    ...(headerVarStated(all, "$AUNITS") !== undefined ? { AUNITS: headerVarStated(all, "$AUNITS") } : {}),
    // ⚠ fix/105: the drawing's unit, which a metric style's `DIMLFAC` is held against.
    ...(headerVarStated(all, "$INSUNITS") !== undefined ? { INSUNITS: insUnits(headerVarStated(all, "$INSUNITS")!) } : {}),
  };
  const table = collectDimStyles(records, drawing);
  for (const key of following) {
    const style = table.styles.get(key);
    if (style) table.styles.set(key, { ...style, decimalPlaces: null });
  }
  return { ...table, refName, drawing };
}

/** One DIMSTYLE group (or `DSTYLE` pair) as a variable and its value, or null for a group that is none. */
function dxfDimVar(
  code: number,
  value: string,
  refName: (code: number, handle: string) => string,
): [string, AcadDimVar] | null {
  const name = ACAD_DIMSTYLE_GROUPS.get(code);
  if (!name) return null;
  const kind = acadDimVarKind(name);
  if (kind === "name") return [name, code >= 340 ? refName(code, value) : value];
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  // ⚠ Group 50 (`DIMJOGANG`) is DEGREES — `acadDimGroupValue`.
  return [name, kind === "colour" ? aciToHex(n) : acadDimGroupValue(code, n)];
}

/**
 * A dimension's `DSTYLE` overrides — `1001 ACAD`, `1000 DSTYLE`, `1002 {`,
 * then `1070` group-code / value pairs, `1002 }` — as variables. Empty when
 * it has none.
 */
function dxfDimStyleOverrides(r: Record0, refName: (code: number, handle: string) => string): AcadDimVars {
  const out: AcadDimVars = {};
  let app = "";
  let inside = false;
  let code: number | null = null;
  for (const { code: c, value } of r.pairs) {
    if (c === 1001) {
      app = value.trim().toUpperCase();
      inside = false;
      continue;
    }
    if (app !== "ACAD") continue;
    if (c === 1000 && value.trim().toUpperCase() === "DSTYLE") {
      inside = true;
      continue;
    }
    if (!inside) continue;
    if (c === 1002) {
      if (value.trim() === "}") inside = false;
      continue;
    }
    if (code === null) {
      if (c === 1070) code = Number(value);
      continue;
    }
    const v = dxfDimVar(code, value, refName);
    if (v) out[v[0]] = v[1];
    code = null;
  }
  return out;
}

/**
 * Is this VIEWPORT the paper space's own view rather than a drafter's window?
 * See the caller — the test is geometric because `id`, `status` and the flags
 * were all measured to fail on one of the five real layouts.
 */
function paperSpaceOwnView(r: Record0): boolean {
  const center = point(r, 10);
  const view = point(r, 12);
  const height = num(r, 41);
  const viewHeight = num(r, 45);
  if (!(height > 0) || !(viewHeight > 0)) return false;
  return (
    Math.abs(view.x - center.x) < 1e-9 &&
    Math.abs(view.y - center.y) < 1e-9 &&
    Math.abs(viewHeight - height) < 1e-6
  );
}

function insUnits(code: number): BaseUnit {
  switch (code) {
    case 1: return "inches";
    case 2: return "feet";
    case 4: return "millimeters";
    case 5: return "centimeters";
    case 6: return "meters";
    default: return "unitless";
  }
}

/**
 * The §9 sheets a file declares, read from its `LAYOUT` objects.
 *
 * ⚠⚠ **Read from the ORDERED pair stream, and this record needs it as much as
 * HATCH does.** A `LAYOUT` is two subclasses in one record: `AcDbPlotSettings`
 * then `AcDbLayout`, and **code 1 appears in BOTH** — the page setup's name in
 * the first and the SHEET's name in the second. `330` appears three times over
 * (a reactor's owner, the dictionary's, and finally the block record's). A
 * flattened code map hands back the wrong one of each, and the failure is a
 * sheet named after a printer configuration.
 *
 * ⚠⚠ **THE PAPER SIZE IS IN MILLIMETRES, ALWAYS — and it is stated PORTRAIT.**
 * `44`/`45` read 215.9 × 279.4 for Letter even in a drawing measured in inches,
 * so the number as given makes a 24 × 36 sheet eighteen feet across. And code
 * `73` is the plot ROTATION: every sheet in the real drawings states `1`, a
 * quarter turn, with its paper the other way round from the sheet it is. Both
 * were cross-checked against a DIFFERENT field of the same record — `AcDbLayout`'s
 * own limits (`10`/`11`) — which read 11.00 × 8.50 against a stated 8.50 × 11.00,
 * 17 × 11 against 11 × 17, and 36 × 24 against 24 × 36. Three confirmations
 * across two paper sizes, not one.
 */
function layoutTable(
  all: Record0[],
  units: BaseUnit,
): { name: string; paper: { width: number; height: number }; block: string }[] {
  // Handle → name for the block records, which is the only link a LAYOUT has to
  // the block its geometry lives in.
  const blockOf = new Map<string, string>();
  for (const r of all) {
    if (r.type !== "BLOCK_RECORD") continue;
    const handle = str(r, 5);
    const name = str(r, 2);
    if (handle && name) blockOf.set(handle.toUpperCase(), name);
  }

  const mm = unitScaleFactor("millimeters", units) ?? 1;
  const out: { name: string; paper: { width: number; height: number }; block: string }[] = [];
  for (const r of all) {
    if (r.type !== "LAYOUT") continue;
    let subclass = "";
    let name = "";
    let handle = "";
    let w = 0;
    let h = 0;
    let rotation = 0;
    let limMinX = 0;
    let limMinY = 0;
    let limMaxX = 0;
    let limMaxY = 0;
    let hasLimMinX = false;
    let hasLimMinY = false;
    let hasLimMaxX = false;
    let hasLimMaxY = false;
    for (const { code, value } of r.pairs) {
      if (code === 100) { subclass = value.trim(); continue; }
      if (subclass === "AcDbPlotSettings") {
        if (code === 44 && !w) w = Number(value) || 0;
        else if (code === 45 && !h) h = Number(value) || 0;
        else if (code === 73 && !rotation) rotation = Number(value) || 0;
      } else if (subclass === "AcDbLayout") {
        if (code === 1 && !name) name = value.trim();
        else if (code === 330 && !handle) handle = value.trim().toUpperCase();
        else if (code === 10 && !hasLimMinX) { limMinX = Number(value) || 0; hasLimMinX = true; }
        else if (code === 20 && !hasLimMinY) { limMinY = Number(value) || 0; hasLimMinY = true; }
        else if (code === 11 && !hasLimMaxX) { limMaxX = Number(value) || 0; hasLimMaxX = true; }
        else if (code === 21 && !hasLimMaxY) { limMaxY = Number(value) || 0; hasLimMaxY = true; }
      }
    }
    const block = blockOf.get(handle) ?? "";
    // ⚠ MODEL SPACE IS NOT A SHEET, and it declares a paper size like any other
    // layout — 24 × 36 with limits of 12 × 9, which is nobody's sheet. Excluded
    // by the block it owns rather than by its name, which a drafter can change.
    if (!name || !block || /^\*model_space$/i.test(block)) continue;
    if (w > 0 && h > 0) {
      // A quarter or three-quarter turn means the stated paper is the other way up.
      const turned = rotation === 1 || rotation === 3;
      out.push({
        name,
        paper: { width: (turned ? h : w) * mm, height: (turned ? w : h) * mm },
        block,
      });
    } else if (hasLimMinX && hasLimMinY && hasLimMaxX && hasLimMaxY) {
      const lw = limMaxX - limMinX;
      const lh = limMaxY - limMinY;
      if (lw > 0 && lh > 0) {
        // Unconfigured PlotSettings (44/45 = 0) fall back to AcDbLayout limits
        // (10/20 to 11/21), which are already in drawing units — matching DWG.
        out.push({
          name,
          paper: { width: lw, height: lh },
          block,
        });
      }
    }
  }
  return out;
}

/**
 * §20.4.81's `IMAGEDEF` objects — one record per FILE, however many placements.
 *
 * ⚠⚠ **The ids are MINTED and not the DXF's own handles**, for `toEntity`'s
 * reason one level up: another program's handles are hexadecimal and this is a
 * MERGE. A drawing that already holds a definition `31` would have a second
 * import's placements repointed at the wrong picture — **every image would draw,
 * nothing would fail, and the wrong photograph would be on the sheet.**
 *
 * ⚠ `280` is the file's LOADED flag and is deliberately not read. `loaded` is a
 * fact about a machine rather than about a drawing, so it starts false and is
 * recomputed on attach — the same reasoning that keeps it out of `amdr.ts`.
 */
function imageDefTable(all: Record0[]): Map<string, ImageDefinition> {
  const out = new Map<string, ImageDefinition>();
  let n = 0;
  for (const r of all) {
    if (r.type !== "IMAGEDEF") continue;
    const handle = str(r, 5).trim().toUpperCase();
    const path = str(r, 1).trim();
    if (!handle || !path) continue;
    const width = num(r, 10);
    const height = num(r, 20);
    // A definition with no pixels cannot scale a placement's per-pixel vectors,
    // so it is broken rather than merely unloaded.
    if (!(width > 0) || !(height > 0)) continue;
    out.set(handle, { id: `imgdef${++n}`, path, size: { width, height }, loaded: false });
  }
  return out;
}

/**
 * The five formats `webkit2gtk4.1-2.52.5` actually decodes, measured in an
 * offscreen `WebKit2.WebView` rather than recalled (`DWG_READER` §7a).
 *
 * ⚠⚠ **TIFF is the absent one that matters** — `.tif` is the classic DWG
 * raster reference, and it fails as a CONTAINER: uncompressed, LZW, Deflate and
 * 1-bit Group 4 all fail in the run where PNG succeeds.
 */
const DISPLAYABLE_IMAGE_FORMATS = new Set(["png", "jpg", "jpeg", "gif", "bmp", "webp"]);

/**
 * The file's own name, for the sentence a drafter reads.
 *
 * ⚠ **Both separators.** A DXF written on Windows carries `details\\north-east.PNG`
 * — measured in the oracle, backslash and a capitalised extension together — and
 * splitting on `/` alone would put the whole Windows path in the report.
 */
function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf(".");
  // ⚠ Lower-cased because the oracle carries `details\\north-east.PNG` — a
  // capitalised extension on a Windows path, both in one string.
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function imageBaseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/**
 * §20.4.80's clipping boundary, normalised into `ImageEntityFields.clip`'s space.
 *
 * ## ⚠⚠ `280` IS `XClip.enabled`, NOT "IS THERE A CLIP AT ALL"
 *
 * `XClip` carries an `enabled` flag on purpose — its own comment argues that a
 * boundary which can only be created and destroyed turns *"let me see the whole
 * thing for a moment"* into *"redraw the boundary afterwards"*. **DXF's `280` is
 * exactly that flag**, so a drafter who clipped an image and then switched
 * clipping off keeps their boundary through the import rather than having to
 * draw it again. Dropping the loop on `280 = 0` would throw away real work that
 * the destination type has a field for.
 *
 * ⚠ **Unlike a WIPEOUT**, where "not clipped" still means *mask the whole
 * rectangle* and so must produce a loop. A mask and a clip differ here.
 *
 * ⚠⚠ **But the FULL-EXTENT boundary is not a boundary anyone drew.** Three of
 * the oracle's four placements are unclipped and still carry `−0.5 … 639.5` —
 * the whole image, written down because the record has somewhere to write it.
 * Importing that as a disabled clip would give almost every image in every
 * drawing a clip object that means nothing. It is recognised and skipped: the
 * one case where "no boundary" and "the default boundary" are the same fact.
 *
 * ⛔ **AN INVERTED CLIP IS DROPPED, AND THAT IS A KNOWN GAP.** R2010+ adds a
 * clip MODE (`290`): outside — show what is inside the boundary — or inside,
 * which hides it instead. `XClip` has no mode, so an inverted boundary read as
 * an ordinary one shows **exactly the complement of what the drawing says**,
 * which is the worst available answer. Dropping the boundary shows the whole
 * picture: still wrong, but wrong in the direction a drafter can SEE, and it
 * does not silently invent a mask.
 *
 * ⚠⚠ **It is not counted, and the reason is that NO WITNESS EXISTS — not that a
 * search came back empty.** Scanning every DXF and DWG in the corpus for
 * `290` on `AcDbRasterImage` found 0 present and 0 set, **out of 0 image records
 * of any kind.** That is the absence of evidence rather than evidence of
 * absence, and the two age in opposite directions: *"none found"* invites nobody
 * to look again, while *"nothing to look at"* is retired by the first real
 * drawing with a placed image in it. See `DWG_READER` §5.
 *
 * ⚠ A counter nothing echoes is also the defect shape §9 catalogues, so this is
 * escalated rather than half-built.
 */
function imageClip(r: Record0, size: { width: number; height: number }): XClip | undefined {
  if (num(r, 290, 0) !== 0) return undefined;
  const enabled = num(r, 280, 0) !== 0;

  // ⚠ Read from the ORDERED pairs: 14 and 24 interleave, and a flattened
  // per-code map keeps only the first of each — `WIPEOUT`'s note, same trap.
  const xs: number[] = [];
  const ys: number[] = [];
  for (const { code, value } of r.pairs) {
    if (code === 14) xs.push(Number(value));
    else if (code === 24) ys.push(Number(value));
  }
  if (xs.length < 2 || ys.length < 2) return undefined;

  const at = (x: number, y: number): Point => ({
    x: (x + 0.5) / size.width,
    y: 1 - (y + 0.5) / size.height,
  });

  let loop: Point[];
  if (num(r, 71, 2) === 1) {
    // ⚠ A `71` of 1 is a RECTANGLE stated as two opposite corners, not a
    // two-point polygon — which would enclose no area at all.
    loop = [at(xs[0], ys[0]), at(xs[1], ys[0]), at(xs[1], ys[1]), at(xs[0], ys[1])];
  } else {
    const n = Math.min(xs.length, ys.length);
    loop = [];
    for (let i = 0; i < n; i++) loop.push(at(xs[i], ys[i]));
    // DXF closes the polygon by REPEATING the first point, and a repeated point
    // is a zero-length edge for every consumer downstream.
    const first = loop[0];
    const last = loop[loop.length - 1];
    if (loop.length > 2 && Math.hypot(last.x - first.x, last.y - first.y) < 1e-12) loop.pop();
  }

  // A boundary enclosing no area would hide the whole picture rather than clip
  // it — a broken record, so no clip rather than an empty one.
  if (loop.length < 3 || Math.abs(shoelace(loop)) < 1e-15) return undefined;

  // ⚠ The whole image, to within half a pixel of itself — see the header. Not a
  // clip, however the record chose to write it down.
  const spansAll =
    loop.length === 4 &&
    loop.every(
      (pt) =>
        (Math.abs(pt.x) < 1e-9 || Math.abs(pt.x - 1) < 1e-9) &&
        (Math.abs(pt.y) < 1e-9 || Math.abs(pt.y - 1) < 1e-9),
    ) &&
    new Set(loop.map((pt) => `${Math.round(pt.x)},${Math.round(pt.y)}`)).size === 4;
  if (spansAll) return undefined;

  return { loop, enabled };
}

/**
 * Convert one record to an entity, or null when Draft has no equivalent.
 *
 * `nextId` mints Draft handles rather than reusing the DXF's own: another
 * program's handles are hexadecimal and may collide with the drawing's existing
 * ones, and plan.md §3.11 requires ids to be Draft's to hand out.
 */
/**
 * ⚠⚠ **THREE ANSWERS, NOT TWO.** `undefined` means **Draft cannot represent
 * this** — no case for the type, or a case that deliberately refuses this
 * variant — and is REPORTED as unsupported. `null` means **this record is
 * BROKEN** and is counted as skipped. An `Entity` means it read.
 *
 * ⚠ They were one value, and the driver reported both as `unsupported`. So a
 * malformed LWPOLYLINE told the drafter *"LWPOLYLINE entities are not
 * supported"*, which is false — and `splineFrom`'s own comment has said "a
 * malformed spline is SKIPPED and counted" the whole time, describing behaviour
 * the module did not have.
 *
 * ⚠⚠ **That map is what this repo builds its DXF priority order from, and it
 * mis-attributed FOUR entity types in one day** — ATTDEF, XLINE/RAY, LEADER and
 * SOLID were every one of them already possible while sitting in `unsupported`.
 * The honest-looking report is what stopped anyone opening the case.
 *
 * ⚠ **Which answer each refusal is was decided PER CASE**, not by a rule: the
 * `default` branch and DIMENSION's unsupported subtypes are `undefined`; a
 * degenerate quad, a two-point-less polyline, a zero-length ellipse axis and an
 * unnamed INSERT are `null`. There is no third return value, because "no case
 * for the type" and "this variant is refused" reach the drafter as the same
 * sentence — but they are different decisions and each was made.
 */
function toEntity(
  r: Record0,
  nextId: () => EntityId,
  layerOf: (name: string) => string,
  imageDefOf: (handle: string) => ImageDefinition | undefined,
  /** Count a DIMENSION that came in as its nearest form — `dimensionsApproximated`. */
  noteApproximatedDimension: () => void = () => {},
  /** A DIMENSION's style and its own overrides — `dxfDimStyleTable`. */
  dimStyleOf: (r: Record0) => { styleId?: string; overrides?: DimOverrides } = () => ({}),
  /** A text's style (group 7) by the id the file's text style takes — `dxfTextStyleTable`. */
  textStyleIdOf: (name: string) => string | undefined = () => undefined,
  /** Count a polyline whose width tapers — `polylineWidthsVarying`. */
  noteVaryingWidth: () => void = () => {},
): Entity | null | undefined {
  const layerId = layerOf(str(r, 8, DEFAULT_LAYER_ID));
  const plane = { ...planeOf(r), ...elevationOf(r) };

  switch (r.type) {
    case "LINE":
      return { ...makeLine(nextId(), point(r, 10), point(r, 11), layerId), ...plane };

    case "CIRCLE":
      return { ...makeCircle(nextId(), point(r, 10), num(r, 40), layerId), ...plane };

    /**
     * POINT (spec.md §5.7, §13.2).
     *
     * ⚠⚠ **Its priority in this repo's DXF table was a WHOLE-FILE count**, and
     * the corrected one changes what this is for. Measured per section across the
     * three real drawings: the ENTITIES section holds **ZERO** points, and all
     * 108 / 252 / 12 of them are inside **BLOCK DEFINITIONS**. So this imports no
     * model-space geometry at all — what it restores is the SNAP TARGETS inside
     * every block that has one, wherever that block is inserted. A door block
     * whose hinge point vanished on import is a block a drafter cannot snap to,
     * and nothing on screen says why.
     *
     * ⚠ §5.7 plots a point as nothing (PDSIZE is a screen quantity, and the
     * screen-vs-plot audit lists that as a deliberate asymmetry). Importing it as
     * nothing is a different decision and the wrong one: it is invisible on
     * paper, not absent from the drawing.
     *
     * ⚠ Codes 50 (angle) and 39 (thickness) are not read. Draft's point has
     * neither, and both describe how a point is DRAWN rather than where it is —
     * which is the only thing a snap target needs.
     */
    case "POINT":
      return { ...makePoint(nextId(), point(r, 10), layerId), ...plane };

    /**
     * XLINE and RAY — §5.9's construction lines (spec.md §13.2).
     *
     * ⚠⚠ **Refused until now for a limit in Draft's own EXPORT, which is exactly
     * what this module's header says not to do.** R12 has neither, so `exportDxf`
     * drops both and reports it — correctly. But "reading is deliberately WIDER
     * than writing" is this importer's stated posture, and the reason SPLINE and
     * ELLIPSE are read: refusing a thing Draft represents perfectly well because
     * of a limit at the other end is a strange thing to do to the person opening
     * the file. `XLineEntity` has carried a `ray` flag all along.
     *
     * ⚠ Scoped from the files: `basement_v1.dxf` holds **9 RAYs, all inside BLOCK
     * definitions**, on a layer called `CL` with direction (0, 1) — centre lines
     * in a symbol, which is precisely what §5.9 is for. No XLINEs in any of the
     * three, so that half is read on the strength of sharing every group code
     * rather than on a file, and it is one line either way.
     *
     * ⚠ Group 11 is a DIRECTION, not a second point — the one difference from
     * LINE, and reading it as a point would put every construction line through
     * the origin.
     */
    case "XLINE":
    case "RAY": {
      const dir = point(r, 11);
      const len = Math.hypot(dir.x, dir.y);
      // A zero direction names no line. Skipped and counted, not guessed at.
      if (len < 1e-12) return null;
      return {
        id: nextId(),
        type: "xline",
        at: point(r, 10),
        // NORMALISED, because §5.9 documents `dir` as a unit vector and every
        // consumer may rely on it. DXF says it writes one; this does not depend
        // on that.
        dir: { x: dir.x / len, y: dir.y / len },
        // Sparse, exactly as `xlineCommands` writes it: an XLINE carries no
        // field about rays.
        ...(r.type === "RAY" ? { ray: true as const } : {}),
        layerId,
        ...DEFAULT_APPEARANCE,
        ...plane,
      };
    }

    /**
     * LEADER — R13's plain leader, as §8.11's leader dimension (spec.md §13.2).
     *
     * ⚠ **Draft already had the target**, built for MULTILEADER: arrow, bend and
     * a landing. A LEADER is simpler — a bare vertex list — so this is the same
     * entity read from three group codes instead of a three-deep nesting.
     *
     * ⚠ Scoped from the files: 2 in each of the three real drawings, all in
     * ENTITIES, and **every one has exactly 3 vertices** (code 76) — arrow, bend,
     * then the far end of the landing, which is Draft's model exactly. The third
     * vertex is horizontal from the second in all six.
     *
     * ⚠⚠ **A LEADER's NOTE IS NOT IN THIS RECORD.** DXF keeps it in a separate
     * MTEXT that the leader points at through code 340, and these six carry no
     * 340 at all. So the leader imports text-less and any note arrives as its own
     * text entity through the MTEXT case — which is honest and looks right on the
     * sheet. ⚠ It is NOT the MULTILEADER case: there the note is inside the
     * record, and attaching one from a neighbouring entity here would be a guess
     * about which text belongs to which leader.
     */
    case "LEADER": {
      const xs = r.codes.get(10) ?? [];
      const ys = r.codes.get(20) ?? [];
      if (xs.length < 2 || ys.length < xs.length) return null;
      const v = xs.map((x, i) => ({ x: Number(x), y: Number(ys[i]) }));
      // ⚠ The landing is the LAST span, and it rides as an override for the same
      // reason MULTILEADER's does: the file states it and Draft's style would
      // otherwise supply its own, moving the note away from the line to it.
      const landing = v.length >= 3 ? Math.hypot(v[2].x - v[1].x, v[2].y - v[1].y) : 0;
      /**
       * ⛔ Group 3 names the LEADER's dimension style and its `DSTYLE` xdata
       * overrides it, as a DIMENSION's do (0.6.7). ⚠ The landing the file
       * states for THIS leader wins over a style override of it.
       */
      const styled = dimStyleOf(r);
      const overrides = { ...styled.overrides, ...(landing > 0 ? { leaderLanding: landing } : {}) };
      return {
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        ...makeDimensionFields("leader", v[0], v[1], v[1], {
          // Empty rather than absent: §8.11 reads an absent override as "just the
          // measurement", and a leader measures nothing.
          textOverride: "",
          ...(styled.styleId ? { styleId: styled.styleId } : {}),
          ...(Object.keys(overrides).length ? { overrides } : {}),
        }),
        ...plane,
      };
    }

    /**
     * SOLID — a filled triangle or quadrilateral, as a SOLID-pattern hatch
     * (spec.md §7.6, §13.2).
     *
     * ⚠⚠ **THE CORNER ORDER IS 10, 11, 13, 12 — NOT 10, 11, 12, 13.** That is the
     * format's own quirk and the whole hazard of this entity: read in numeric
     * order the quad crosses itself, and a bowtie still fills, still selects and
     * still looks like a filled shape at a glance. The one in these files is an
     * arrowhead inside a block, where a bowtie reads as a slightly odd arrow.
     *
     * ⚠ **The third and fourth corners are EQUAL for a triangle**, which is how
     * DXF spells one, so the duplicate is dropped rather than stored — a loop
     * with a repeated point has a zero-length edge for every consumer downstream.
     * All five in these drawings are triangles.
     *
     * ⚠ Scoped from the files: 1 / 2 / 2, every one inside a BLOCK definition.
     */
    case "SOLID":
    case "TRACE": {
      const corners = [point(r, 10), point(r, 11), point(r, 13), point(r, 12)];
      const loop: Point[] = [];
      for (const c of corners) {
        const last = loop[loop.length - 1];
        if (!last || Math.hypot(c.x - last.x, c.y - last.y) > 1e-12) loop.push(c);
      }
      // A degenerate SOLID fills nothing. AREA rather than point count, exactly
      // as the HATCH case argues: three collinear corners are still three points.
      if (loop.length < 3 || Math.abs(shoelace(loop)) < 1e-12) return null;
      return {
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        ...makeHatchFields([], [loop], { patternName: "SOLID" }),
        ...plane,
      };
    }

    /**
     * WIPEOUT — §7.6a's mask, a region that HIDES what is under it.
     *
     * ⚠⚠ **The last type on the DXF priority order, and the only one that was a
     * genuine gap rather than an oversight.** Draft had no masking primitive at
     * all, and — the deeper half — **no DRAW ORDER**, so there was no such thing
     * as "on top" to import into. Both exist as of 2026-08-13; a wipeout is a
     * `mask` hatch (see `hatch.ts` for why it is a KIND of hatch) and the order
     * it needs is `drawOrder.ts`'s.
     *
     * ⚠ **Importing the boundary as LINEWORK would have been wrong in a different
     * way** — a rectangle drawn where the drawing means "hide this" — which is
     * why it stayed reported until the concept existed. Measured in the real
     * file: 2 records, both inside the `plan` BLOCK on layer `-WIPEOUT`, 3.0-unit
     * bands (a wall's thickness) 76.9 and 95.6 long, staple-shaped with 8
     * distinct vertices, lying over screened detail HATCH. Wall cleanup — the
     * commonest use there is.
     *
     * ⚠⚠ **THE BOUNDARY IS IN IMAGE SPACE AND ITS Y RUNS DOWN.** The world point
     * for a boundary point `(x, y)` is
     *
     *     insert + U·(x + 0.5) + V·(0.5 − y)
     *
     * **Derived against ezdxf, not from the specification**, and it agrees to
     * twelve decimals on both real records. ⚠ The obvious `V·(y + 0.5)` is not a
     * near miss that would look slightly off — it is out by the whole width of
     * the image, 76.9 units, so the mask lands somewhere else entirely. The
     * SPEC-shaped guess and the right answer are far apart here, which is the
     * good case; `dxfWipeoutOracle.test.ts` pins it either way.
     *
     * ## ⚠⚠ `14`/`24` ARE PIXELS, AND THIS COMMENT USED TO CALL THEM FRACTIONS
     *
     * It said *"fractions of the image, −0.5 … +0.5"*. **That is a description of
     * a 1 × 1 special case written as though it were the rule** — and every real
     * WIPEOUT is 1 × 1, so it was never contradicted here. `13`/`23` on a real
     * IMAGE are `640`/`480`, and its rectangular boundary runs `−0.5 … 639.5`.
     * The general form is
     *
     *     s = (x + 0.5) / W          t = 1 − (y + 0.5) / H
     *
     * which is the two expressions above once `W = H = 1`.
     *
     * ⚠ **The formula was never wrong; only its explanation was**, and the
     * explanation is what a reader generalises from. §9.10 on its own terms:
     * prose beside a verified number inherits none of its protection. **`U` and
     * `V` below are safe for the same reason and by the same accident** — codes
     * `11`/`12` are per PIXEL, and at one pixel across they are also per image.
     * See `case "IMAGE"`, which cannot take either shortcut.
     *
     * ⚠ **Clipping OFF means the WHOLE image rectangle**, not "no mask" — code
     * `280` is 1 on both real records, but a wipeout with it clear still hides
     * its full extent, and reading it as "nothing" would silently drop the mask.
     *
     * ⚠ **A `71` of 1 is a RECTANGLE stated as two opposite corners**, not a
     * two-point polygon — which would be a degenerate loop that fills nothing.
     */
    case "WIPEOUT": {
      const insert = point(r, 10);
      /**
       * ⛔⛔ **SCALED BY THE DECLARED PIXEL SIZE, exactly as the IMAGE case is.**
       *
       * This read `11`/`12` as the whole-image edges, correct *"only because a
       * wipeout is 1 × 1 pixel"* — an assumption about what a WRITER puts in a
       * file, verified against one corpus and enforced by nothing. Measured
       * 2026-09-09: a `WIPEOUT` declaring `13 = 2.0` imported one unit wide
       * instead of two, silently.
       *
       * ⚠⚠ Multiplying by `13`/`23` **reduces to the old behaviour for every
       * real wipeout the reference application wrote** — both real ones carry
       * `13 = 1.0`, `23 = 1.0` — and is right for a writer that does something
       * else. The assumption is gone rather than documented, and the two raster
       * cases now compute their edges by the same formula: `u_edge = 11 × 13`,
       * `v_edge = 12 × 23`.
       *
       * ⚠ Defaulting to 1 keeps a file that omits the codes reading as it did.
       */
      const px = num(r, 13, 1);
      const py = num(r, 23, 1);
      const e11 = point(r, 11);
      const e12 = point(r, 12);
      const u = { x: e11.x * px, y: e11.y * px };
      const v = { x: e12.x * py, y: e12.y * py };
      // ⚠ Both vectors zero is a wipeout with no extent: a broken RECORD, so
      // `null` rather than `undefined` — it is not that Draft cannot hold it.
      if (Math.hypot(u.x, u.y) < 1e-12 && Math.hypot(v.x, v.y) < 1e-12) return null;

      const at = (x: number, y: number): Point => ({
        x: insert.x + u.x * (x + 0.5) + v.x * (0.5 - y),
        y: insert.y + u.y * (x + 0.5) + v.y * (0.5 - y),
      });

      // The boundary in image fractions, read from the ORDERED pairs: 14 and 24
      // interleave and a flattened map keeps only the first of each.
      const xs: number[] = [];
      const ys: number[] = [];
      for (const { code, value } of r.pairs) {
        if (code === 14) xs.push(Number(value));
        else if (code === 24) ys.push(Number(value));
      }

      let loop: Point[];
      const clipped = num(r, 280, 1) !== 0;
      if (!clipped || xs.length < 2 || ys.length < 2) {
        // The whole image, which is what an unclipped wipeout masks.
        loop = [at(-0.5, -0.5), at(0.5, -0.5), at(0.5, 0.5), at(-0.5, 0.5)];
      } else if (num(r, 71, 2) === 1) {
        // Two opposite corners.
        const [x0, x1] = [xs[0], xs[1]];
        const [y0, y1] = [ys[0], ys[1]];
        loop = [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
      } else {
        const n = Math.min(xs.length, ys.length);
        loop = [];
        for (let i = 0; i < n; i++) loop.push(at(xs[i], ys[i]));
        // ⚠ DXF closes the polygon by REPEATING the first point; a loop with a
        // repeated point carries a zero-length edge for every consumer
        // downstream, exactly as SOLID's triangles do above.
        const first = loop[0];
        const last = loop[loop.length - 1];
        if (loop.length > 2 && Math.hypot(last.x - first.x, last.y - first.y) < 1e-9) loop.pop();
      }

      // A mask enclosing no area hides nothing — a broken record, like a
      // degenerate SOLID.
      if (loop.length < 3 || Math.abs(shoelace(loop)) < 1e-12) return null;

      return {
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        ...makeHatchFields([], [loop], { patternName: "SOLID" }),
        mask: true,
        ...plane,
      };
    }

    /**
     * IMAGE — §7.5c's raster placement (§20.4.80, DXF `AcDbRasterImage`).
     *
     * ## ⚠⚠ CODES 11 AND 12 ARE PER **PIXEL**, AND `WIPEOUT` ABOVE IS NOT A
     * ## PRECEDENT FOR READING THEM
     *
     * A DXF `WIPEOUT` *is* a raster image — same subclass, same codes — and the
     * case above uses `11`/`12` directly as the whole-image edges. **That is
     * correct there and would be catastrophic here**, because a wipeout's pixel
     * size (`13`/`23`) is always `1 × 1`, which makes "per pixel" and "whole
     * image" the same vector. Verified in the real `6200-004 GUEST ROOM.dxf`:
     * both real wipeouts carry `13 = 1.0`, `23 = 1.0`.
     *
     * ⚠ A real image does not. The oracle's first placement is `640 × 480` with
     * `11 = (0.0866, 0.05)` — magnitude exactly `0.1` — so its bottom edge is
     * **64 units, not 0.1**. Reading it the wipeout's way puts a 64-unit
     * photograph on the sheet at a tenth of a unit: present, pickable, and
     * invisible at any sane zoom.
     *
     *     u_edge = code 11 × code 13        v_edge = code 12 × code 23
     *
     * ⚠⚠ **The pixel size is taken from the IMAGE's own `13`/`23` and NOT from
     * its definition**, though the oracle confirms they agree. It keeps geometry
     * independent of whether the definition resolved — `image.ts`'s rule that a
     * placement whose file has gone must still bound, pick and plot in the right
     * place, which is the block reference's problem and the one this entity is
     * shaped to refuse.
     *
     * ## ⚠⚠ THE CLIP IS IN PIXELS, AND THE COMMENT ON `WIPEOUT` SAYS FRACTIONS
     *
     * That comment calls `14`/`24` *"fractions of the image, −0.5 … +0.5"*. **It
     * is describing a 1 × 1 special case as though it were the rule.** The
     * oracle's rectangular clip runs `−0.5 … 639.5` on a 640-wide image: those
     * are PIXEL coordinates. At `W = 1` they coincide, which is why its formula
     * is right and its prose is not — §9.10's lesson exactly, that prose beside
     * a verified number inherits none of its protection.
     *
     * ⚠ Normalising into `ImageEntityFields.clip`'s `0 … 1` space:
     *
     *     s = (x + 0.5) / W          t = 1 − (y + 0.5) / H
     *
     * **`t` is subtracted because image-space Y runs DOWN** while `v` runs up
     * from `at`. Put `W = H = 1` and this reduces to `at(x, y)`'s own
     * `(x + 0.5)` and `(0.5 − y)` — the formula derived against ezdxf and agreed
     * to twelve decimals — so the general form is checked against a verified
     * special case rather than against the specification's wording.
     */
    case "IMAGE": {
      const size = { width: num(r, 13), height: num(r, 23) };
      const uPer = point(r, 11);
      const vPer = point(r, 12);
      // No pixels means no scale for the per-pixel vectors, and no extent: a
      // broken record rather than something Draft cannot hold.
      if (!(size.width > 0) || !(size.height > 0)) return null;
      const u = { x: uPer.x * size.width, y: uPer.y * size.width };
      const v = { x: vPer.x * size.height, y: vPer.y * size.height };
      if (Math.hypot(u.x, u.y) < 1e-12 || Math.hypot(v.x, v.y) < 1e-12) return null;

      const def = imageDefOf(str(r, 340).trim().toUpperCase());
      // ⚠ A placement whose definition is missing is a BROKEN record and not an
      // unsupported one: `definitionId` is not optional, and an image naming no
      // file could never draw anything but a frame nobody could repair.
      if (!def) return null;

      /**
       * ⚠⚠ **`70` bit 1 is SHOW, and it is not the clip flag.** Bit 4 is
       * "use clipping boundary", which the oracle sets alongside `280` on the
       * clipped placement and clears on the others. `280` is the state a drafter
       * toggles, so that is the one read — reading bit 4 instead would ignore
       * IMAGECLIP on any file whose flags disagree.
       */
      const shown = (num(r, 70, 1) & 1) !== 0;

      const clip = imageClip(r, size);

      return {
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        type: "image",
        definitionId: def.id,
        at: point(r, 10),
        u,
        v,
        // ⚠ Read as given rather than defaulted: the oracle carries 73/12/40 on
        // one placement, and dropping them would be a §13.2 loss on exactly the
        // images a drafter had bothered to adjust.
        brightness: num(r, 281, DEFAULT_IMAGE_BRIGHTNESS),
        contrast: num(r, 282, DEFAULT_IMAGE_CONTRAST),
        fade: num(r, 283, DEFAULT_IMAGE_FADE),
        shown,
        ...(clip ? { clip } : {}),
        ...plane,
      } as unknown as Entity;
    }

    /**
     * VIEWPORT — §9's window in a sheet looking into model space (spec.md §13.2).
     *
     * ⚠ The fields map almost one for one, which is why this is small: `10`/`20`
     * with `40`/`41` is the window on the PAPER, `12`/`22` is the model point at
     * its centre, and `41 / 45` — paper height over the model height visible — is
     * `scale`, paper units per model unit. The two real drawings come out at
     * **1/48 exactly**, which is `1/4" = 1'-0"` and precisely what §9's `scale`
     * field documents.
     *
     * ⚠⚠ **CODE 68 IS NOT READ, and that was measured rather than assumed.** It
     * is the "viewport status field" and reads as though 0 means off — but the
     * real sheets carry `68`:2 on one drawing's viewport and **`68`:0 on
     * another's**, and both are perfectly ordinary viewports showing model
     * geometry. Reading it would import the second sheet's viewport switched OFF,
     * which draws its border and nothing inside: a blank window on a sheet that
     * looks otherwise complete. `on` is true.
     *
     * ⚠ **`locked` is read from the documented `0x4000` bit of code 90 and is
     * UNVERIFIED** — no viewport in any file to hand has it set, so nothing
     * exercises it. Read rather than defaulted because the asymmetry matters: a
     * locked viewport imported unlocked can have its scale destroyed by one
     * stray scroll, which §9 calls the most common way a finished sheet goes
     * silently wrong; an unlocked one imported locked is one command to undo.
     */
    case "VIEWPORT": {
      const width = num(r, 40);
      const height = num(r, 41);
      const viewHeight = num(r, 45);
      if (!(width > 0) || !(height > 0) || !(viewHeight > 0)) return null;
      return {
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        type: "viewport",
        center: point(r, 10),
        width,
        height,
        target: point(r, 12),
        scale: height / viewHeight,
        locked: (num(r, 90) & 0x4000) !== 0,
        on: true,
      };
    }

    case "ARC": {
      const arc = {
        center: point(r, 10),
        radius: num(r, 40),
        // DXF stores degrees; the kernel stores radians, CCW start→end either way.
        startAngle: num(r, 50) * RAD,
        endAngle: num(r, 51) * RAD,
      };
      return { ...makeArc(nextId(), arc, layerId), ...plane };
    }

    case "LWPOLYLINE": {
      /**
       * ⚠⚠⚠ **READ FROM THE ORDERED PAIRS, AND THE VERSION BEFORE THIS PUT EVERY
       * ARC ON THE WRONG EDGE.** The comment that stood here said it: the bulge
       * list "is present only for the vertices that have one — which is why the
       * bulge cannot simply be indexed alongside" — and the next line then did
       * exactly that, `bulges[i]` against a per-code list that COMPACTS. Four
       * vertices with one bulge on vertex 1 give `bulges = [0.5]`, so `bulges[0]`
       * hung the arc on vertex 0, and every bulge after a straight span shifted
       * the same way.
       *
       * ⚠⚠ Measured on the real corpus: `basement_v1.dxf` has 91 bulged
       * LWPOLYLINEs and **91 of them sparse**; `6200-004 GUEST ROOM.dxf` has 170
       * and **170 sparse**. Not one polyline in either drawing carries a bulge on
       * every vertex, which is the only case the old code got right. A 20x5
       * rectangle with its short edge bulged came back measuring **169.89 instead
       * of 104.37** — the right size, the right arcs, the wrong places.
       *
       * ⚠ The bulge attaches to the MOST RECENT vertex rather than to the pair
       * two along, so a writer that emits per-vertex widths (`40`/`41`) between
       * the `20` and the `42` is read correctly too. Nothing interleaves in the
       * 841 bulge codes across the corpus, so that tolerance is unexercised
       * there — it costs nothing and the older `POLYLINE` path, which does assume
       * adjacency, has the same class of bug waiting from the other direction.
       */
      const vertices: { x: number; y: number; bulge: number }[] = [];
      /** ⛔ Each vertex's own 40 / 41, by the same most-recent-vertex rule as its bulge (fix/093). */
      const widths: VertexWidths[] = [];
      let ys = 0;
      for (const { code, value } of r.pairs) {
        if (code === 10) {
          vertices.push({ x: Number(value), y: 0, bulge: 0 });
          widths.push({});
        } else if (code === 20 && vertices.length) {
          vertices[vertices.length - 1]!.y = Number(value);
          ys++;
        } else if (code === 42 && vertices.length) {
          vertices[vertices.length - 1]!.bulge = Number(value) || 0;
        } else if ((code === 40 || code === 41) && vertices.length) {
          widths[widths.length - 1]![code === 40 ? "start" : "end"] = Number(value) || 0;
        }
      }
      // ⚠ The same guard the parallel-array version had, kept: a vertex missing
      // its Y is a malformed record rather than one at y = 0.
      if (vertices.length < 2 || ys !== vertices.length) return null;
      const closed = (num(r, 70) & 1) === 1;
      /**
       * ⛔ Group 43, the constant width, and the per-vertex 40 / 41 that override
       * it — `polylineWidthOf`, the DWG reader's rule too. Until fix/093 neither
       * was read, so a wide polyline arrived as a hairline.
       */
      const { width, varying } = polylineWidthOf(num(r, 43), widths, closed);
      if (varying) noteVaryingWidth();
      return { ...makePolyline(nextId(), vertices, closed, layerId), ...plane, ...(width ? { width } : {}) };
    }

    case "ATTDEF":
    case "TEXT":
    case "MTEXT": {
      // MTEXT's group 1 carries formatting codes; the plain runs are all Draft
      // can honour, so the braces and \f escapes are stripped rather than shown.
      // ⚠ **Group 3 is MTEXT's CONTINUATION and an ATTDEF's PROMPT** — the same
      // code meaning two unrelated things, which is ordinary in DXF and is why
      // it is read per type rather than once. Appended for every type, a room
      // tag's default value came back as "101ROOM". See `dxfRecordText`.
      const { raw, multiline } = dxfRecordText(r);
      /**
       * ⚠⚠ **PARSED rather than stripped, for MTEXT.** §8.2's runs are the same
       * scan: the codes that used to be discarded now become ranges beside the
       * text. **`content` is byte-identical to what `plainFromMText` produced** —
       * checked against it over all 356 real MTEXTs in `mtextParse.test.ts`,
       * because the runs are new information and must never be a change to the
       * words.
       */
      const parsed = multiline ? parseMText(raw) : null;
      const content = parsed ? parsed.content : raw;

      /**
       * ⚠⚠ **AN ATTDEF IS DEFINED BY ITS TAG, NOT BY ITS DEFAULT VALUE**, and
       * reading it the other way was dropping exactly the definitions that
       * matter most. Group 1 is the DEFAULT, and a field defined EMPTY and
       * filled per insert is the ordinary case — it is what a title block is.
       *
       * ⚠ Measured across the three real drawings in `~/Dev/Test files/CAD/`:
       * they hold **81 / 105 / 102** ATTDEFs, every one with a tag, of which
       * **28 / 40 / 40** state an empty group 1 — which is precisely the count
       * this importer was reporting as `unsupported`. So two thirds of them
       * already imported and the empty-defaulted third silently did not.
       *
       * ⚠⚠ **And the failure was LOUD AND MIS-ATTRIBUTED, exactly like group
       * code 70 on DIMENSION.** `unsupported` reported ATTDEF honestly, so the
       * priority table read it as "Draft has no attribute-definition import"
       * when Draft has had one all along. A block whose fields arrive missing
       * gives `ATTEDIT` nothing to ask for and `ATTEXTRACT` nothing to extract —
       * on the title blocks §7.4 exists for.
       *
       * A TEXT or MTEXT with no content is still nothing to draw.
       */
      const tag = r.type === "ATTDEF" ? str(r, 2) : "";
      if (!content && !tag) return null;
      /**
       * ⚠⚠ **MTEXT'S 71/72 ARE NOT TEXT'S 72/73, AND READING THEM AS SUCH PUT
       * THE RECORD AT THE ORIGIN.**
       *
       * On a TEXT, `72` is the horizontal alignment and `73` the vertical, and a
       * non-zero one means the real position is in group 11. **On an MTEXT, `71`
       * is the attachment point and `72` is the DRAWING DIRECTION** — 1 meaning
       * left-to-right, which is what nearly every producer writes. Read through
       * TEXT's rule, that 1 became "centre-aligned", sent this branch looking for
       * a group 11 an MTEXT does not have, and placed the note at **(0, 0)**.
       *
       * ⚠ Found on 2026-09-06 when `dxf.ts` began writing MTEXT: the exporter's
       * own file came back at the origin. **The real drawings hide it — their 348
       * and 218 MTEXT records omit group 72 — so the defect needed a producer
       * that writes it, and every one of ours now does.**
       */
      const mtext = r.type === "MTEXT";
      const attach = mtext ? num(r, 71) : 0;
      // 1–9 in reading order: Top/Middle/Bottom × Left/Centre/Right.
      const hCode = mtext ? (attach ? (attach - 1) % 3 : 0) : num(r, 72);
      /**
       * ⛔ An ATTDEF's (as an ATTRIB's) vertical alignment is group **74**, in
       * its own subclass — its 73 is the FIELD LENGTH (0.6.7). Read as 73, every
       * aligned attribute in the twins came in baseline-aligned at its
       * INSERTION point, a few hundredths from where its DWG twin put it.
       * ⚠ 73 is the fallback when 74 is absent: Draft's own DXFs wrote an
       * attribute's alignment there before 0.6.7, and a real field length is 0.
       * (An ATTRIB is a VALUE here — the INSERT's run — and never reaches this.)
       */
      const attribute = r.type === "ATTDEF";
      const vCode = mtext
        ? attach
          ? [3, 2, 1][Math.floor((attach - 1) / 3)] ?? 0
          : 0
        : attribute && r.codes.has(74)
          ? num(r, 74)
          : num(r, 73);
      /**
       * When an alignment is given, the SECOND point is the real position — for
       * a TEXT. ⚠ An MTEXT's group 10 IS the attachment point, so it never
       * takes that branch — its group 11, when present, is a DIRECTION vector
       * (the rotation, below), not a point.
       */
      const at = !mtext && (hCode || vCode) ? point(r, 11) : point(r, 10);
      // ⚠ **An ATTDEF is a TEXT that knows it is a FIELD** (§7.4), and Draft
      // stores it as exactly that: the same text entity, carrying a tag. Read
      // here rather than in a case of its own because everything above — the
      // position, the alignment, the height — is read identically, and a second
      // copy of that reading is a second thing to keep in step. What it adds is
      // the tag and the modes, which is all an ATTDEF is.
      const att =
        tag
          ? {
              tag,
              ...(num(r, 70) & 1 ? { attInvisible: true } : {}),
              ...(num(r, 70) & 2
                ? { attMode: "constant" as const }
                : num(r, 70) & 4
                  ? { attMode: "verify" as const }
                  : num(r, 70) & 8
                    ? { attMode: "preset" as const }
                    : {}),
            }
          : {};
      return {
        ...makeText(nextId(), at, content, num(r, 40, 2.5), layerId, {
          // ⛔ Group 7: the text's STYLE, by the id the file's style takes (0.6.7).
          ...(textStyleIdOf(str(r, 7, "")) ? { styleId: textStyleIdOf(str(r, 7, ""))! } : {}),
          /**
           * ⛔ An MTEXT's direction is its group 11 X-AXIS VECTOR when it has
           * one, which wins over group 50 (0.6.7) — ezdxf's `get_rotation` and
           * `dwgTextEntity`'s `atan2` of §20.4.46's x-axis, the same rule. The
           * reference application writes the vector and no 50, so every turned
           * note in the twins came in level from the DXF and turned from the
           * DWG. ⚠ A TEXT's 11 is its alignment point, never a direction.
           */
          rotation:
            mtext && r.codes.has(11)
              ? Math.atan2(num(r, 21), num(r, 11))
              : num(r, 50) * RAD,
          hAlign: hCode === 1 ? "center" : hCode === 2 ? "right" : "left",
          vAlign: vCode === 1 ? "bottom" : vCode === 2 ? "middle" : vCode === 3 ? "top" : "baseline",
          /**
           * ⚠⚠ **MTEXT'S GROUP 41 IS THE COLUMN, AND DRAFT HAS ALWAYS HAD
           * SOMEWHERE TO PUT IT.** `TextEntity.wrapWidth` is the field §0.1
           * points at — *"ONE entity for both single- and multi-line: giving it
           * a `wrapWidth` makes it wrap, which is why there is no TEXT/MTEXT
           * split"* — and this reader never set it. A paragraph laid out in a
           * 3-unit column arrived as one line and ran on past where it stopped.
           *
           * ⚠ **The printed consequence is what made it worth finding**: on
           * `basement_v1.dxf`'s 24x36 sheet the contact block reached the right
           * edge of the paper and the email address was cut off by it. Measured
           * with `pdftotext -raw`, so the extractor was not the cause, and
           * confirmed against a 100 dpi render.
           *
           * ⚠⚠ **This was reported as "Draft's text has no column width" and
           * that was FALSE.** It was inferred from an imported entity's key
           * list, where the field is absent because nothing had set it — an
           * absent OPTIONAL read as an absent CAPABILITY, which is `?? []`
           * turning a missing property into an empty list in another costume.
           *
           * ⚠ OMITTED rather than set to 0 when there is no column: §8.2 reads
           * absent as "a single line of any length", and a stored 0 would be a
           * column nothing can fit inside.
           */
          ...(mtext && num(r, 41) > 0 ? { wrapWidth: num(r, 41) } : {}),
        }),
        ...att,
        // ⚠ Only when there are any: absent `runs` is exactly the behaviour every
        // consumer had before §8.2, and 259 of the 356 have none.
        ...(parsed?.runs.length ? { runs: parsed.runs } : {}),
        ...plane,
      };
    }

    case "ELLIPSE": {
      // The one entity whose DXF form IS Draft's form. Group 11 is the major
      // axis endpoint RELATIVE to the centre and group 40 the minor/major
      // ratio, which is exactly what §5.6's entity stores — so nothing is
      // converted and nothing can be lost in converting it.
      const major = point(r, 11);
      const ratio = num(r, 40);
      if (major.x === 0 && major.y === 0) return null;
      if (!(ratio > 0)) return null;

      // A ratio ABOVE 1 is malformed — DXF requires (0, 1] — but it is emitted,
      // and it means the two axes are the other way round. Turning the major
      // axis a quarter and inverting the ratio is the same ellipse, correctly
      // stated; refusing would drop a curve over a writer's bookkeeping.
      const swapped = ratio > 1;
      const axis = swapped ? { x: -major.y * ratio, y: major.x * ratio } : major;
      const r2 = swapped ? 1 / ratio : ratio;

      const start = num(r, 41, 0);
      const end = num(r, 42, Math.PI * 2);
      // A full ellipse carries NO parameter fields, per `makeEllipse`: absence
      // is what "closed" means there, and 0→2π written out would be a pair of
      // numbers that happen to describe the same thing less clearly.
      const full = Math.abs(end - start) >= Math.PI * 2 - 1e-9;
      return {
        ...makeEllipse(
          nextId(),
          { center: point(r, 10), major: axis, ratio: r2, ...(full ? {} : { startParam: start, endParam: end }) },
          layerId,
        ),
        ...plane,
      };
    }

    case "SPLINE": {
      const built = splineFrom(r, nextId, layerId);
      return built ? { ...built, ...plane } : null;
    }

    case "HATCH": {
      /**
       * §7.6's hatches (spec.md §13.2).
       *
       * ⚠⚠ **Read from the ORDERED pair stream, not from `codes`** — see
       * `Record0.pairs`. Boundary paths are delimited by counts and share the
       * `10`/`20` pools with the seed points, so a parallel-list reconstruction
       * shifts silently into wrong geometry.
       *
       * ⚠ **Scoped from real drawings again.** Across the two architectural
       * sheets: 1,086 boundary edges, of which **every single one is a LINE or a
       * circular ARC** — no elliptic arcs, no splines. Multiple paths per hatch
       * are common (up to five), which is islands, and Draft's `loops` already
       * means "first is the outer boundary, the rest are islands".
       *
       * ⚠ `boundaryIds` is EMPTY and that is correct, not a shortcut. Draft's
       * hatches reference the entities they were built from so that moving a
       * boundary recalculates the fill; an imported hatch was built from nothing
       * in this drawing. `loops` is documented as the cache that "keeps drawing
       * what it last covered" when the boundary is gone, which is exactly the
       * imported case.
       */
      const loops: Point[][] = [];
      const nPaths = num(r, 91);
      let i = 0;
      const P = r.pairs;
      /** Advance to the next `92`, which starts a boundary path. */
      const nextPath = () => { while (i < P.length && P[i].code !== 92) i++; };
      /** An edge of a kind this reader cannot take — see the edge loop's last branch. */
      let unreadableEdge = false;
      /** An ellipse or spline edge describing no curve — see `hatchEdges.ts`. */
      let brokenEdge = false;

      nextPath();
      while (i < P.length && loops.length < nPaths) {
        const flag = Number(P[i].value) || 0;
        i++;
        const pts: Point[] = [];

        if (flag & 2) {
          // POLYLINE path: a vertex list, optionally with bulges, like LWPOLYLINE.
          let hasBulge = 0, closed = 0, count = 0;
          for (; i < P.length && P[i].code !== 92 && count === 0; i++) {
            if (P[i].code === 72) hasBulge = Number(P[i].value) || 0;
            else if (P[i].code === 73) closed = Number(P[i].value) || 0;
            else if (P[i].code === 93) { count = Number(P[i].value) || 0; i++; break; }
          }
          const verts: { x: number; y: number; bulge: number }[] = [];
          while (i < P.length && verts.length < count) {
            if (P[i].code === 10) {
              const x = Number(P[i].value);
              const y = Number(P[i + 1]?.code === 20 ? P[i + 1].value : 0);
              let bulge = 0;
              if (hasBulge && P[i + 2]?.code === 42) bulge = Number(P[i + 2].value) || 0;
              verts.push({ x, y, bulge });
            }
            i++;
          }
          // ⚠ Through `flatten` on a real polyline rather than a second bulge
          // tessellator — the same rule this module already follows for curves.
          if (verts.length >= 2) {
            for (const run of flatten(makePolyline("h", verts, closed === 1, layerId), HATCH_TOL)) {
              pts.push(...run);
            }
          }
        } else {
          // EDGE path: `93` edges, each tagged by a `72` type.
          let edges = 0;
          for (; i < P.length && P[i].code !== 92; i++) {
            if (P[i].code === 93) { edges = Number(P[i].value) || 0; i++; break; }
          }
          let done = 0;
          while (i < P.length && done < edges && P[i].code !== 92) {
            if (P[i].code !== 72) { i++; continue; }
            const kind = Number(P[i].value) || 0;
            i++;
            const from = i;
            const g: Record<number, number> = {};
            for (; i < P.length && P[i].code !== 72 && P[i].code !== 92; i++) {
              if (g[P[i].code] === undefined) g[P[i].code] = Number(P[i].value);
            }
            if (kind === 1) {
              pts.push({ x: g[10] ?? 0, y: g[20] ?? 0 }, { x: g[11] ?? 0, y: g[21] ?? 0 });
            } else if (kind === 2) {
              /**
               * ⚠⚠ **A CLOCKWISE arc edge states COMPLEMENTARY angles**, swapped,
               * and its run is then REVERSED — see `hatchEdges.ts`, which holds
               * the rule for this reader and the DWG one. Reading it as a swap
               * alone turned a 4.8° arc into the 355.2° one going the other way
               * round — measured against `basement_v1.dxf`, where a wall hatch
               * of area 267 imported as 1538 over a bounding box ten times too
               * wide, and the region test agreed on 6535 of 14400 sample points.
               */
              pts.push(...hatchArcEdgeRun({
                center: { x: g[10] ?? 0, y: g[20] ?? 0 },
                radius: g[40] ?? 0,
                start: (g[50] ?? 0) * RAD,
                end: (g[51] ?? 0) * RAD,
                ccw: (g[73] ?? 1) !== 0,
              }));
            } else if (kind === 3) {
              /**
               * ⛔⛔ **THE ELLIPSE EDGE, WHICH THIS READER SKIPPED until
               * 2026-10-18.** It flattened kinds 1 and 2 and nothing else, so an
               * ellipse edge contributed no points. A boundary of one ellipse
               * and one line failed the area guard below and the hatch was
               * refused as an unsupported `HATCH` — reported, but as a type
               * Draft lacks. **A boundary with enough OTHER edges was worse**: it
               * closed with a chord where the ellipse was and imported over the
               * wrong region with nothing in the report. Found by
               * `tools/ezdxfHatchOracle.py`'s fifth hatch on its first run.
               *
               * ⚠ `10/20` the centre, `11/21` the major axis endpoint RELATIVE to
               * it, `40` minor over major, `50/51` the start and end ANGLES (not
               * parameters) and `73` counter-clockwise — with the same clockwise
               * complement as an arc edge. See `hatchEllipseEdgeRun`.
               */
              const run = hatchEllipseEdgeRun({
                center: { x: g[10] ?? 0, y: g[20] ?? 0 },
                major: { x: g[11] ?? 0, y: g[21] ?? 0 },
                ratio: g[40] ?? 0,
                start: (g[50] ?? 0) * RAD,
                end: (g[51] ?? 0) * RAD,
                ccw: (g[73] ?? 1) !== 0,
              });
              if (run) pts.push(...run);
              else brokenEdge = true;
            } else if (kind === 4) {
              /**
               * ⛔⛔ **THE SPLINE EDGE, WHICH THIS READER REFUSED until
               * 2026-10-18** — the whole hatch, counted as an unsupported `HATCH`
               * — while the DWG reader imported the same edge along its CONTROL
               * POLYGON. Now both read the curve through `hatchSplineEdgeRun`.
               *
               * ⚠⚠ **Read from the ORDERED pairs, not from `g`**, which keeps
               * only each code's FIRST value: a spline edge repeats `40` per
               * knot, `10/20` (and `42`) per control point and `11/21` per fit
               * point. Verified against ezdxf 1.4.4's `SplineEdge.load_tags`: 94
               * degree, 73 rational, 74 periodic, 95 knot count, 96 control
               * count, 40 knots, 10/20 control points each followed by its 42
               * weight when rational, 97 fit count, 11/21 fit points, 12/22 and
               * 13/23 the tangents.
               */
              const run = hatchSplineEdgeRun(dxfSplineEdge(P, from));
              if (run) pts.push(...run);
              else brokenEdge = true;
            } else {
              /**
               * ⚠⚠ **A kind no format defines makes the WHOLE hatch
               * unreadable** — not just this path. Skipping the edge closes the
               * boundary with a chord across where the curve was, which fills
               * the wrong region and imports as a success; skipping the path
               * fills an island that should be empty. Refused instead, and
               * counted, below.
               */
              unreadableEdge = true;
            }
            done++;
          }
        }

        // ⚠ AREA, not point count. A CLOSED two-vertex path tessellates to
        // three points — out and back — so a point-count guard admits a loop
        // enclosing nothing, and an empty hatch is an object a drafter can
        // select and never see. Collinear edge paths fail this for free.
        if (pts.length >= 3 && Math.abs(shoelace(pts)) > 1e-9) loops.push(pts);
        nextPath();
      }

      /**
       * ⛔ **A hatch with a boundary this reader cannot read is REFUSED AND
       * COUNTED, never imported with a side missing.** Until 2026-10-18 an edge
       * of an unknown kind contributed nothing and the loop closed over the gap:
       * a boundary of lines and a spline imported as a success covering the
       * wrong region, with nothing in the report. Only a boundary with too little
       * left to enclose anything reached the count below.
       *
       * - `null` — an ellipse edge describing no ellipse, or a spline edge
       *   describing no curve (knots that disagree with the control count or
       *   run backwards, a weight that is not positive, a rational edge short
       *   of weights): the record is BROKEN, and the driver counts it under
       *   `DXF_SKIP_CAUSES.brokenRecord`.
       * - `undefined` — an edge of a kind no format defines: the driver counts
       *   it in `unsupported` under `HATCH`, the type's own name, as it does
       *   DIMENSION's refused subtypes. Until 2026-10-18 a SPLINE edge landed
       *   here too. No real drawing to hand has a spline or an ellipse edge —
       *   all 1,086 boundary edges across them are lines or circular arcs.
       * - `undefined` too for a hatch whose every loop enclosed nothing, as it
       *   always was.
       */
      if (brokenEdge) return null;
      if (unreadableEdge || !loops.length) return undefined;
      /**
       * ⛔⛔ **THE PATTERN'S ORIGIN — the FIRST family's base point, groups 43/44
       * after the first 53.** A DXF definition is an INSTANCE in world axes, so
       * its base points are where the pattern sits: `ANSI37` in `basement_v1`
       * arrives at (184.13, −162.97). `patternLinesFromDxf` keeps the stagger
       * between families and subtracts the first family's base, which is right
       * for the pattern and dropped the placement on the floor — every hatch
       * came back with its origin at (0, 0), its lines out of register with the
       * file's by up to a whole spacing, and a Draft hatch with a moved origin
       * did not survive its own round trip. Relative to that same first family,
       * the store's definition puts family 0 at the origin, so the first base
       * point IS the origin.
       *
       * ⚠ Only when a definition is there: a solid fill has none, and a hatch
       * without one has no placement to read.
       */
      let patternOrigin: Point | undefined;
      if (num(r, 70) !== 1) {
        const first = P.findIndex((p) => p.code === 53);
        if (first >= 0) {
          const o = { x: 0, y: 0 };
          for (let k = first + 1; k < P.length && P[k].code !== 53 && P[k].code !== 49; k++) {
            if (P[k].code === 43) o.x = Number(P[k].value);
            else if (P[k].code === 44) o.y = Number(P[k].value);
          }
          if (Number.isFinite(o.x) && Number.isFinite(o.y)) patternOrigin = o;
        }
      }
      return {
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        ...makeHatchFields([], loops, {
          ...(patternOrigin ? { patternOrigin } : {}),
          // 70 = 1 means a SOLID fill; otherwise group 2 names the pattern.
          patternName: num(r, 70) === 1 ? "SOLID" : str(r, 2, "SOLID"),
          patternScale: num(r, 41, 1) || 1,
          patternAngle: num(r, 52) * RAD,
          /**
           * ⛔⛔ **GROUP 75, THE HATCH STYLE, AND THIS READER NEVER ASKED FOR
           * IT** — so every hatch from every DXF came back `normal`, which is
           * `makeHatchFields`' default. **A hatch with islands fills
           * differently under `outer`**, so this is what is drawn, not
           * bookkeeping.
           *
           * ⚠⚠ **FOUND BY THE DWG READER DISAGREEING, AND THE DWG READER WAS
           * RIGHT.** It reports `outer` for 19 of 19 hatches in `basement` and
           * 127 of 138 in `6200-004`; this one reported `normal` for all 21 and
           * all 138. **The FILE settles it**: group 75 reads `1` on 19 of 19
           * and on 127 of 135 — exactly the DWG's answer.
           *
           * ⚠ *A twin is an oracle only where it is READING.* This importer has
           * been the reference for the DWG one all evening, and here it was the
           * one at fault — the same "a reader producing one value for
           * everything is not reading it" test that found four DWG defects,
           * pointed the other way.
           *
           * ⚠ §7.6's three modes, and 0 is the default rather than an error:
           * `0` odd-parity/normal, `1` outer, `2` ignore.
           */
          islandMode: num(r, 75) === 1 ? "outer" : num(r, 75) === 2 ? "ignore" : "normal",
        }),
        ...plane,
      };
    }

    case "DIMENSION": {
      /**
       * §8.5–§8.9's dimensions (spec.md §13.2): linear, aligned, 3-point
       * angular, radius, diameter and ordinate.
       *
       * ⚠⚠ **Linear and aligned were scoped from REAL drawings.** Every
       * DIMENSION in the architectural sets in `~/Dev/Test files/CAD/` — 124 of
       * them — has group code 70 of `32` or `160`, which is type 0 with the
       * block-reference bit and, for `160`, user-positioned text. **All of them
       * are ROTATED LINEAR.** Aligned costs two lines more and is taken because
       * it shares every field.
       *
       * ⚠⚠ **The other four have no real drawing behind them — still — and were
       * refused until 2026-10-02 for exactly that reason.** What changed is an
       * INDEPENDENT witness: ezdxf 1.4.4's own builders, run that day, put each
       * point in the group read below, and `dxfDimensionKindsImport.test.ts`
       * reads records ezdxf wrote — not records Draft wrote — and compares them
       * with ezdxf's own measurements. Draft's DXF writer and the DWG writer
       * (`dwgExportDimensions.ts`) use the same table. A real file of each kind
       * written by the reference application is still the better witness, and
       * is on the checklist.
       *
       * ⚠ **TYPE 2, the TWO-LINE angular, is read since 0.6.7** — refused and
       * counted until then. Its groups mean something else entirely (13→14 the
       * first line, 15→10 the second, 16 the arc point), so Draft intersects
       * the lines for a vertex and takes the quadrant the arc point is in
       * (`readTwoLineAngular`); ezdxf 1.4.4's `add_angular_dim_2l` is the
       * witness for the groups. ⚠ Draft's own exports up to 0.6.5 wrote their
       * 3-point angular dimensions as type 2, with the vertex in both 10 and 15
       * — a second "line" of no length — so those stay refused and counted,
       * correctly, since their arc point was lost.
       *
       * ⚠ The low three bits are the type; 32, 64 and 128 are flags and must be
       * masked off first. Reading 70 whole gives 32, which is not a dimension
       * type at all and would fall through as unsupported — the entire reason
       * these files once imported no dimensions.
       */
      const flags = num(r, 70);
      const kind = flags & 7;

      /**
       * ⚠ Code 1 is the text OVERRIDE, and DXF spells "just the measurement" as
       * an ABSENT code 1 or the literal `<>` — `dimensionTextOverride`, which
       * the DWG reader shares.
       */
      // ⚠ Caret pairs decoded, as every DXF text is (`dxfCaretDecode`).
      const textOverride = dimensionTextOverride(dxfCaretDecode(str(r, 1, "")));
      const withText = textOverride !== undefined ? { textOverride } : {};
      // ⚠ Group 3 names the dimension's STYLE, and its `DSTYLE` xdata overrides it.
      const styled = dimStyleOf(r);
      /**
       * ⚠ A LINEAR or ALIGNED dimension's text, MOVED by the drafter: bit 128
       * says group 11 was placed by hand rather than by the style
       * (`movedTextAlong`, which the DWG reader shares). Text at the middle is
       * not "moved" — see it.
       */
      const withMovedText = (fields: ReturnType<typeof makeDimensionFields>) => {
        if (!(flags & 128) || !r.codes.has(11)) return fields;
        const along = movedTextAlong(fields, point(r, 11));
        return along === undefined ? fields : { ...fields, textAlong: along };
      };
      const dimension = (fields: ReturnType<typeof makeDimensionFields>): Entity => ({
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        ...withMovedText(fields),
        ...styled,
        ...plane,
      });

      if (kind === 0 || kind === 1) {
        // 13/14 are the extension line ORIGINS — the two points being measured.
        // 10 is a point on the dimension LINE, which is where the drafter dragged
        // it to; Draft stores that point rather than an offset for the same reason
        // its own placement does (`linePoint`).
        const origin1 = point(r, 13);
        const origin2 = point(r, 14);
        const linePoint = point(r, 10);

        if (kind === 1)
          return dimension(
            makeDimensionFields("aligned", origin1, origin2, linePoint, {
              ...withText,
              measurement: Math.hypot(origin2.x - origin1.x, origin2.y - origin1.y),
            }),
          );

        /**
         * ⚠ Which delta a ROTATED dimension measures comes from code 50, the
         * dimension line's angle — NOT from comparing the two origins. A
         * horizontal dimension between two points that differ in both x and y is
         * perfectly ordinary, and deriving the axis from the points would measure
         * the wrong one exactly when it matters.
         *
         * ⛔⛔ **And 50 is not always an axis.** Until 0.6.7 any angle was snapped
         * to the nearer axis, so ezdxf's ALIGNED dimension — which it writes as
         * type 0 at its points' own angle, 53.13° for a 3-4-5 — came in as a
         * VERTICAL one measuring 40 where the file measured 50.
         * `readRotatedDimension` reads an angle along the points as Draft's
         * aligned, and any other non-axis angle as the nearest aligned form,
         * which is counted as approximated.
         */
        const reading = readRotatedDimension(origin1, origin2, num(r, 50) * RAD);
        if (!reading) return null;
        if (reading.approximated) noteApproximatedDimension();
        return dimension(
          makeDimensionFields(reading.dimType, reading.origin1, reading.origin2, linePoint, {
            ...(reading.dimType === "linear" ? { axis: reading.axis } : {}),
            ...withText,
            measurement: reading.measurement,
          }),
        );
      }

      /**
       * The other five kinds, through `dimensionFromDefinition` — the one
       * mapping both readers use, so a DWG and its DXF twin cannot disagree
       * about what a point means. The per-kind rules, and the legacy forms of
       * Draft's own exports up to 0.6.5 that it refuses or repairs, are there.
       */
      const p10 = point(r, 10);
      const p15 = point(r, 15);
      const text = r.codes.has(11) ? point(r, 11) : null;
      const definition: DimensionDefinition | null =
        kind === 5
          ? { kind: "angular3pt", arc: p10, leg1: point(r, 13), leg2: point(r, 14), vertex: p15 }
          : kind === 4
            ? { kind: "radius", centre: p10, near: p15, text }
            : kind === 3
              ? { kind: "diameter", far: p10, near: p15, text, stated: num(r, 42, NaN) }
              : kind === 6
                ? { kind: "ordinate", datum: p10, feature: point(r, 13), leaderEnd: point(r, 14), xType: (flags & 64) !== 0 }
                : kind === 2
                  ? { kind: "angular2ln", line1: [point(r, 13), point(r, 14)], line2: [p15, p10], arc: point(r, 16) }
                  : null;
      // ⚠ `undefined`, not null: a type Draft has no reading for (7, which DXF
      // does not define) is "Draft cannot represent this", not "this record is
      // broken".
      if (!definition) return undefined;
      const fields = dimensionFromDefinition(definition, textOverride);
      return fields ? dimension(fields) : fields;
    }

    case "INSERT": {
      const name = str(r, 2);
      if (!name) return null;
      return {
        id: nextId(),
        layerId,
        ...DEFAULT_APPEARANCE,
        /**
         * ⚠⚠ **BOTH AXES, and until 2026-09-05 only X was read** — so a
         * reference scaled `-1/1` arrived as `-1/-1`, which is a rotation by π
         * rather than a reflection. 76 of the real drawings' references are mirrors and
         * every one of them came in rotated.
         *
         * ⚠ **Each of 41/42/43 defaults to 1 INDEPENDENTLY in DXF**, so `41=-1`
         * alone is a mirror. Defaulting the missing axes to the X factor — which
         * this file did briefly — reads a mirror as uniform.
         *
         * ⚠ Code 43 is still not stored: a block reference is a 2D placement
         * (§16.1) and `Mat` is a 2D affine, so a Z factor has nowhere to go and
         * nothing Draft draws depends on it.
         */
        ...makeBlockRefFields(name, point(r, 10), {
          scale: { x: num(r, 41, 1) || 1, y: num(r, 42, 1) || 1 },
          rotation: num(r, 50) * RAD,
        }),
        ...plane,
      };
    }

    // ⚠ THE type Draft has no case for. `undefined`, which is the one answer
    // this branch can give and the reason the split needs no second list.
    default:
      return undefined;
  }
}

/** The group codes a hatch boundary's spline edge is made of. */
const SPLINE_EDGE_CODES = new Set([94, 73, 74, 95, 96, 40, 10, 20, 42, 97, 11, 21, 12, 22, 13, 23]);

/**
 * A hatch boundary's SPLINE edge (`72` = 4), read from the ordered pairs that
 * follow its `72`, starting at `from`.
 *
 * ⚠⚠ **Where the edge ENDS is not marked.** The next `72` or `92` ends it — but
 * after a path's LAST edge come the path's own `97` source-object count and its
 * `330` handles, and after the last path the hatch's style, pattern and SEED
 * POINTS, which are `10/20` again. So the walk stops at the first code a spline
 * edge does not use, and the stated knot and control counts (`95`, `96`) are
 * then held against what was found: a seed point taken for a control point is a
 * count that disagrees, and the edge is broken rather than bent.
 *
 * ⚠ The `97` fit-point count is NOT trusted to delimit anything: a file written
 * before R2010 has none, and the path's own `97` follows instead. Fit points are
 * the `11/21` pairs found.
 *
 * Counts that disagree come back as an EMPTY knot vector, which
 * `hatchSplineEdgeRun` refuses — with a control net, no knots is no curve.
 */
function dxfSplineEdge(P: readonly Pair[], from: number): HatchSplineEdge {
  const edge: HatchSplineEdge = {
    degree: 3,
    rational: false,
    periodic: false,
    knots: [],
    controls: [],
    weights: [],
    fitPoints: [],
  };
  let knotCount: number | undefined;
  let controlCount: number | undefined;
  let start: Point | undefined;
  let end: Point | undefined;
  for (let k = from; k < P.length && P[k].code !== 72 && P[k].code !== 92 && SPLINE_EDGE_CODES.has(P[k].code); k++) {
    const v = Number(P[k].value);
    switch (P[k].code) {
      case 94: edge.degree = v; break;
      case 73: edge.rational = v !== 0; break;
      case 74: edge.periodic = v !== 0; break;
      case 95: knotCount = v; break;
      case 96: controlCount = v; break;
      case 40: edge.knots.push(v); break;
      case 10: edge.controls.push({ x: v, y: 0 }); break;
      case 20: if (edge.controls.length) edge.controls[edge.controls.length - 1]!.y = v; break;
      case 42: edge.weights.push(v); break;
      case 11: edge.fitPoints.push({ x: v, y: 0 }); break;
      case 21: if (edge.fitPoints.length) edge.fitPoints[edge.fitPoints.length - 1]!.y = v; break;
      case 12: start = { x: v, y: start?.y ?? 0 }; break;
      case 22: start = { x: start?.x ?? 0, y: v }; break;
      case 13: end = { x: v, y: end?.y ?? 0 }; break;
      case 23: end = { x: end?.x ?? 0, y: v }; break;
    }
  }
  if (
    (knotCount !== undefined && knotCount !== edge.knots.length) ||
    (controlCount !== undefined && controlCount !== edge.controls.length)
  ) {
    edge.knots = [];
    if (!edge.controls.length) edge.fitPoints = [];
  }
  return { ...edge, ...(start ? { startTangent: start } : {}), ...(end ? { endTangent: end } : {}) };
}

/**
 * A DXF SPLINE, as the nearest thing §5.8 has (spec.md §13.2).
 *
 * **The two are different curve families, and this is where that is paid for.**
 * DXF's SPLINE is a NURBS: control points the curve does not pass through, plus
 * a knot vector and optional weights. §5.8's spline is a uniform-knot
 * INTERPOLATING cubic through FIT points. There is no exact conversion in
 * general, so there are three cases and each is decided rather than defaulted.
 *
 * **FIT POINTS win whenever they are present**, and this is the case that costs
 * nothing: a spline authored from fit points carries them in group 11, they are
 * precisely what §5.8 stores, and the curve arrives exact. Most splines a drafter
 * drew in another CAD tool come this way.
 *
 * **Degree 1 is a POLYLINE, exactly.** A first-degree B-spline interpolates its
 * control points linearly, so it IS the polyline through them — no sampling and
 * no approximation. Worth the case, because "spline" in a file is sometimes just
 * how a program spells a chain of segments.
 *
 * **Otherwise it is EVALUATED and RESAMPLED**, and the result is an
 * approximation rather than the curve. The alternative — treating control points
 * as fit points — is the trap this function exists to avoid: it produces a curve
 * of roughly the right shape that passes through points the original never
 * touched, and it looks plausible enough that nobody checks. Sampling is honest
 * about being an approximation and is right to within the sample spacing;
 * pretending is wrong everywhere and says so nowhere.
 */
function splineFrom(
  r: Record0,
  nextId: () => EntityId,
  layerId: string,
): Entity | null {
  const flags = num(r, 70);
  const closed = (flags & 1) === 1;

  const nums = (code: number): number[] =>
    (r.codes.get(code) ?? []).map(Number).filter((v) => Number.isFinite(v));

  // Tangents are DIRECTIONS in radians in §5.8, and vectors in DXF. A zero
  // vector is "no tangent given", which is the same thing as absent — and the
  // sparse field is what keeps a plain spline's file free of them.
  const tangent = (base: number): number | undefined => {
    const v = { x: num(r, base, 0), y: num(r, base + 10, 0) };
    return v.x === 0 && v.y === 0 ? undefined : Math.atan2(v.y, v.x);
  };
  const startTangent = tangent(12);
  const endTangent = tangent(13);

  const fitX = nums(11);
  const fitY = nums(21);
  if (fitX.length >= 2 && fitY.length === fitX.length) {
    const points = fitX.map((x, i) => ({ x, y: fitY[i] }));
    return makeSpline(
      nextId(),
      { points, closed, ...(startTangent === undefined ? {} : { startTangent }), ...(endTangent === undefined ? {} : { endTangent }) },
      layerId,
    );
  }

  const cx = nums(10);
  const cy = nums(20);
  if (cx.length < 2 || cy.length !== cx.length) return null;
  const controls = cx.map((x, i) => ({ x, y: cy[i] }));
  const degree = num(r, 71, 3);

  if (degree === 1) {
    return makePolyline(
      nextId(),
      controls.map((p) => ({ ...p, bulge: 0 })),
      closed,
      layerId,
    );
  }

  const weights = nums(41);
  const spline: BSpline = {
    degree,
    controls,
    knots: nums(40),
    ...(weights.length === controls.length ? { weights } : {}),
  };
  // A malformed spline is SKIPPED and counted rather than guessed at, which is
  // this module's rule everywhere: the knot count either agrees with the control
  // count or the file is not describing a curve.
  if (bsplineRefusal(spline)) return null;

  // ⚠ ADAPTIVE by flatness since 2026-09-03. The fixed rate this replaces left
  // the polyline 4.7% of the curve's size away from a single-span cubic —
  // measured, not estimated — with nothing reporting it.
  /**
   * ⛔⛔ **PRESERVED, not resampled — and this is the reversal of §5.8, made on
   * a measurement.**
   *
   * §13.2 decided how to read a spline on the premise that *"most splines a
   * drafter drew in another CAD tool"* carry fit points, so the control-vertex
   * path was the rare fallback and resampling it was an acceptable loss.
   * Counted straight out of the DXF across three of the real drawings:
   * **16 of 10,194 carry fit points. 0.16%.** The rare case is everything.
   *
   * The curve now arrives as what the file says it is — degree, knots, control
   * points and weights — and `points` is the sampled polyline kept ONLY so that
   * a reader of an older Draft, or anything not yet taught about `nurbs`, still
   * has geometry rather than nothing. Every geometry path in Draft goes through
   * `splinePolyline`, which reads `nurbs` first.
   *
   * ⚠ `onApproximate` is NOT called any more on this branch, because nothing is
   * approximated here. §13.2's channel still exists and still fires wherever a
   * curve genuinely degrades — it simply no longer fires for the commonest
   * spline in a real drawing, which is the whole point.
   */
  const { points } = sampleBSplineWithin(spline, defaultSampleTolerance(spline));
  if (points.length < 2) return null;
  return makeSpline(
    nextId(),
    { points, closed },
    layerId,
    { degree, controls, knots: spline.knots, ...(spline.weights ? { weights: spline.weights } : {}) },
  );
}

/**
 * Group 210 — the extrusion direction, which is where DXF keeps a planar
 * entity's PLANE (spec.md §16.1, `plan.md` 4.10).
 *
 * Read as-is, because Draft's own representation is the same one: a normal, with
 * the in-plane axes derived by the arbitrary axis algorithm. That is the whole
 * argument 4.10 makes for choosing it — any other representation would have to
 * invent an in-plane X here, and a round trip would then move coordinates.
 *
 * Absent, and +Z, both mean the plan and both produce NO field, so importing a
 * flat drawing writes exactly the entities it wrote before planes existed. The
 * elevation comes with it: group 38 for a polyline, otherwise the Z ordinate.
 */
/**
 * The entity's ELEVATION — its distance along its own normal (spec.md §16.1).
 *
 * DXF puts it in the Z ordinate of the entity's primary point, and in group 38
 * for a POLYLINE (whose vertex Zs are ignored by readers in favour of it). Both
 * are read here.
 *
 * **This side of §16.8 was missing**, and had been since elevation shipped: the
 * exporter wrote group 30 from the first release and nothing ever read it back,
 * so a Draft drawing round-tripped through its own DXF came home flat. Found by
 * the round-trip test written for the entity plane rather than by anything
 * looking for it, which is the usual way.
 *
 * Absent and zero both produce NO field, so a flat drawing imports exactly as
 * it did — the same rule the normal above follows.
 */
function elevationOf(r: Record0): { elevation?: number } {
  const z = r.codes.has(38) ? num(r, 38) : num(r, 30);
  return z === 0 || !Number.isFinite(z) ? {} : { elevation: z };
}

function planeOf(r: Record0): { normal?: Point3 } {
  // 230 defaults to 1, which is the format's own default and what makes the
  // absent case fall out of the arithmetic instead of needing a guard: no 210
  // at all reads as (0, 0, 1), which `isWorldNormal` then drops. An early-out
  // for the missing case was written first and removed — a mutation pass showed
  // it could not change an answer, and a branch nothing can enter is worse than
  // the line it saves.
  const n = canonicalNormal({ x: num(r, 210), y: num(r, 220), z: num(r, 230, 1) });
  return isWorldNormal(n) ? {} : { normal: n };
}

/**
 * Parse a DXF into entities, layers and block definitions.
 *
 * POLYLINE is handled at this level rather than in `toEntity` because it is not
 * one record: it is a header, a run of VERTEX records, and a SEQEND, and only
 * the loop knows where that run ends.
 */
/**
 * An entity's OWN linetype (group 6), as §7.2 spells it.
 *
 * ⚠ **The reader half of a defect found in the writer**: a per-object linetype
 * is a thing Draft has, a thing R12 has, and a thing this importer read only
 * from the LAYER table — so a file that said `6 HIDDEN` on a line handed back a
 * line with no override, INCLUDING a file Draft had just written. The name is
 * normalised through `linetypeByName` because DXF spells them upper case and
 * Draft's own are mixed: a round trip must not turn `Hidden` into `HIDDEN` in
 * the properties panel.
 *
 * ⚠⚠ **Colour (group 62) USED TO BE REFUSED HERE**, arguing that *"an ACI index
 * is a palette entry, and turning one back into a colour is a decision about
 * which palette, not a lookup."* **That decision was already made and shipped:
 * `engine/export/dxfColor.ts` has mapped colours TO indices on every R12 export
 * since it was written.** The palette question was settled outbound and treated
 * as open inbound — and the inverse direction did not exist anywhere.
 */
/**
 * An entity's own TRUE COLOUR (group 420) and LINEWEIGHT (group 370), as §7.3
 * spells them.
 *
 * ⚠⚠ **Draft WRITES both and did not read either**, so this was a loss on a
 * Draft → DXF → Draft round trip rather than a foreign-file limitation: a
 * polyline set to `#00ff00` and 1.4mm went out as `420 65280` and `370 140` and
 * came back `ByLayer`/`ByLayer`. Measured on the bytes before the reader was
 * written, so the writer was cleared first — as it was for the bulge defect next
 * door, where the export also turned out to be correct.
 *
 * ⚠⚠ **Group 62 IS read now** (2026-09-06), from `engine/color/aciPalette.ts` —
 * a table generated from `ezdxf` and compared against it at gate time rather
 * than typed. **The asymmetry this used to leave — a file carrying 420 arrived
 * coloured and one carrying only 62 did not — is closed**, and
 * `unreadColorIndex` now counts only an index outside 1–255.
 *
 * ⚠ Negative lineweights are DXF's ByLayer (-1), ByBlock (-2) and default (-3).
 * All three mean "no override", which is what absence already means here, so
 * they are dropped rather than turned into a negative width.
 */
function inkOf(r: Record0): { color?: Inherited<string>; lineweight?: Inherited<number> } {
  const out: { color?: Inherited<string>; lineweight?: Inherited<number> } = {};
  const rgb = r.codes.get(420)?.[0];
  if (rgb !== undefined) {
    const n = Number(rgb);
    // ⚠ The exact inverse of the writer's `parseInt(hex, 16)`, padded, because
    // `#ff` and `#0000ff` are different colours and one of them is a bug.
    if (Number.isFinite(n) && n >= 0) out.color = `#${(n & 0xffffff).toString(16).padStart(6, "0")}`;
  }
  /**
   * ⚠⚠ **THE PALETTE INDEX, read at last.** 420 still wins — an exact RGB beats
   * a palette entry — but a file carrying only 62 is no longer a drawing in the
   * wrong colours. **A real 96-layer architectural plan arrived with 598 indices
   * unread, and colour in an architectural plan is layer semantics: it was the
   * difference between a drawing and a picture of one.**
   *
   * ⚠ Falls through when 420 was PRESENT BUT UNREADABLE, rather than on absence
   * alone. A negative or non-finite 420 used to suppress 62 as well, so a file
   * with one bad true colour lost its palette colour too — and
   * `unreadColorIndex` did not count that, because it only asked whether 420
   * was there.
   */
  if (out.color === undefined) {
    const aci = r.codes.get(62)?.[0];
    if (aci !== undefined) {
      const hex = aciToHex(Number(aci));
      if (hex !== null) out.color = hex;
      // ⛔ 0 is BYBLOCK — see the note below the lineweight.
      else if (Number(aci) === 0) out.color = BY_BLOCK;
    }
  }
  const lw = r.codes.get(370)?.[0];
  if (lw !== undefined) {
    const n = Number(lw);
    if (Number.isFinite(n) && n >= 0) out.lineweight = n / 100;
    /**
     * ⛔⛔ **BYBLOCK (colour 0, lineweight −2) IS CARRIED, and was dropped until
     * 2026-09-23.** This said ByBlock *"means no override, which is what
     * absence already means here"* — and absence means BYLAYER, which inside a
     * block resolves through the PART's own layer instead of through the
     * reference that placed it. So every ByBlock part of an imported block drew
     * in its own layer's colour, never the reference's. Measured with `ezdxf`
     * over the corpus: 253, 109 and 13 in-block entities with colour 0, and 482,
     * 18 and 18 with lineweight −2, in `basement_v1`, `6200-004 GUEST ROOM` and
     * the template. `transparencyOf` already carried its ByBlock; these two
     * are the same word in the same file.
     *
     * ⚠ −1 (ByLayer) and −3 (the default) still mean no override, and are
     * still dropped.
     */
    else if (n === -2) out.lineweight = BY_BLOCK;
  }
  return out;
}

/**
 * Whether this record carries a palette colour index Draft is choosing not to
 * read — the asymmetry `inkOf` creates, made visible.
 *
 * ⚠⚠ **A gap a drafter is told about is a decision; the same gap unreported is a
 * defect.** Without this, one file comes in coloured and another does not and
 * nothing on screen says why. §13.2 already applies that rule to geometry; this
 * is the same rule applied to something that is not.
 *
 * ⚠ 256 is ByLayer and 0 is ByBlock — both mean "look somewhere else", which
 * Draft honours exactly, so neither is a loss. A NEGATIVE index is the layer-off
 * convention and belongs to the layer table, not to an entity.
 */
function unreadColorIndex(r: Record0): number | null {
  if (r.codes.get(420)?.length) return null; // the true colour was read instead
  const raw = r.codes.get(62)?.[0];
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n === 256) return null;
  /**
   * ⚠⚠ **THE PALETTE IS READ NOW, so this counts what is LEFT — and what is
   * left is genuinely narrow: an index outside 1–255.** A file carrying `62 300`
   * names a palette entry that does not exist.
   *
   * ⚠ 7 is excluded because it is HONOURED rather than dropped: it means *the
   * opposite of the paper*, which is what no override already is. Counting it
   * would report a loss that did not happen.
   *
   * ⚠⚠ **The bucket must stay fillable.** A counter that can no longer be
   * non-zero is a report that always says "nothing was lost" — which reads as a
   * guarantee and is a tautology. This one still fills, on a file this reader
   * genuinely cannot colour.
   */
  if (n === ACI_FOREGROUND || aciToHex(n) !== null) return null;
  return n;
}

/**
 * §7.4's group 60 — is this entity HIDDEN?
 *
 * ⚠⚠ **57% to 76% of the real drawings carry it**, and Draft read it nowhere:
 * their hidden geometry was drawn on screen and written back out unflagged.
 *
 * ⚠ **Returns `{}` rather than `{ hidden: false }`.** Absent means visible and
 * the field is stored sparsely, so spreading this onto an ordinary entity adds
 * nothing to it — see `Entity.hidden`.
 *
 * ⚠ **`1` and only `1`.** §7.4 defines 0 as visible and 1 as invisible; a file
 * carrying anything else is not saying "hidden" and is not treated as if it
 * were.
 */
function hiddenOf(r: Record0): { hidden?: true } {
  return num(r, 60) === 1 ? { hidden: true } : {};
}

/**
 * §7.1's group 440 — this object's own TRANSPARENCY.
 *
 * ⚠⚠ **1,231 groups across the three real drawings and every one of them is
 * `0x01000000`, ByBlock.** Not one carries a literal value, so a reader that
 * handled only the value form would decode the whole corpus as "nothing here"
 * and be indistinguishable from this one on every file anybody has. The value
 * arm is written from the format rather than from the corpus, and
 * `transparency.test.ts` exercises it directly for that reason.
 *
 * ⚠ **Returns `{}` for ByLayer**, which is `hiddenOf`'s rule and `Entity`'s:
 * the field is stored sparsely, absent means ByLayer, and an ordinary entity
 * gains nothing by being spread with this.
 *
 * ⚠ `codes.has` rather than `num(r, 440)`'s fallback, because 0 is a MEANINGFUL
 * word here — byte 3 clear, ByLayer — and is exactly what `num`'s absent case
 * also returns. The two are the same answer today and would stop being so the
 * moment ByLayer stopped meaning "no field".
 */
function transparencyOf(r: Record0): { transparency?: Inherited<number> } {
  const raw = r.codes.get(440)?.[0];
  if (raw === undefined) return {};
  const n = Number(raw);
  if (!Number.isFinite(n)) return {};
  const d = decodeTransparency(n);
  if (d.kind === "byBlock") return { transparency: BY_BLOCK };
  if (d.kind === "value") return { transparency: d.transparency };
  return {};
}

/**
 * A LAYER's transparency, which DXF keeps in XDATA rather than in a group.
 *
 * ⚠⚠ **A DIFFERENT READ PATH from every other field on the LAYER record**, and
 * that is why it was missed: `1001 AcCmTransparency` names an application and
 * the `1071` that FOLLOWS it is the value, so `codes.get(1071)` alone would
 * read whatever long a different application happened to store. The ordered
 * `pairs` are what make the pairing checkable, which is the reason they exist.
 *
 * ⚠ **Only the value form counts.** `basement_v1.dxf` has 30 layers carrying
 * this xdata and 29 of them hold `0x00000000` — byte 3 clear, no value — so
 * reading the low byte unconditionally would call 29 opaque layers fully
 * transparent and erase most of the drawing.
 */
function layerTransparencyOf(r: Record0): number | undefined {
  let app: string | null = null;
  for (const { code, value } of r.pairs) {
    if (code === 1001) app = value.trim();
    else if (code === 1071 && app === "AcCmTransparency") {
      const n = Number(value);
      if (!Number.isFinite(n)) return undefined;
      const d = decodeTransparency(n);
      return d.kind === "value" ? d.transparency : undefined;
    }
  }
  return undefined;
}

function linetypeOf(r: Record0): { linetype?: string } {
  const raw = str(r, 6, "").trim();
  if (!raw) return {};
  const upper = raw.toUpperCase();
  if (upper === "BYLAYER") return {};
  // ⛔ BYBLOCK is an inheritance, not a linetype — and not ByLayer either: see
  // `inkOf`'s note, which this is the third word of.
  if (upper === "BYBLOCK") return { linetype: BY_BLOCK };
  return { linetype: linetypeByName(raw)?.name ?? raw };
}

/**
 * §6.11's DRAW ORDER, as DXF stores it: `SORTENTSTABLE` (spec.md §13.2).
 *
 * ⚠⚠ **MEASURED BEFORE IT WAS BUILT, because the handoff flagged it UNVERIFIED**
 * — and it earned the flag by turning out to matter. Across the three real
 * drawings the table moves geometry that genuinely OVERLAPS:
 *
 * | file | moved | flipped pairs | **overlapping** |
 * | --- | --- | --- | --- |
 * | `6200-004 GUEST ROOM` | 593 of 593 | 2923 | **902** |
 * | `basement_v1` (model) | 61 of 367 | 161 | **35** |
 * | `basement_v1` (`11x17`) | 5 of 5 | 4 | **4** |
 * | `Amalagtive_template` | 26 of 30 | 95 | **19** |
 *
 * "Flipped" counts pairs whose relative order the table reverses; "overlapping"
 * is the subset whose bounding boxes actually meet, which is the only part a
 * drafter can see. **Without this, 902 pairs in one drawing import stacked the
 * wrong way round** — and a hatch over its own linework is exactly what a
 * wipeout is there to fix.
 *
 * ⚠⚠ **CODE `5` APPEARS IN TWO ROLES IN ONE RECORD**, which is why this reads the
 * ORDERED pair stream and not the flattened code map. At the top it is the
 * table's OWN handle; after the `100 AcDbSortentsTable` marker it is the SORT
 * handle of each entry. `codes.get(5)` returns the first — the table's own —
 * so every entity would sort by the same key and the table would silently do
 * nothing. The same trap as `$INSUNITS`, `LAYOUT`'s code `1` and MULTILEADER's
 * `304`; the fourth time in this module.
 *
 * ⚠ `330` appears three times too — twice inside the `102 {ACAD_REACTORS` group
 * and once after the marker, where it names the BLOCK RECORD the table belongs
 * to. Only the one after the marker is the owner.
 *
 * ⚠ **An entity absent from the table sorts by its OWN handle**, which is the
 * format's rule and not a detail worth guessing at: `basement_v1` lists 102 of
 * its 367 model entities, so the mixed case is the normal one rather than an
 * edge case.
 */
export interface SortTable {
  /** Handle of the block record this table orders. */
  readonly owner: string;
  /** Entity handle → sort handle, both upper-case hex. */
  readonly keys: ReadonlyMap<string, string>;
}

export function sortTables(all: Record0[]): SortTable[] {
  const out: SortTable[] = [];
  for (const r of all) {
    if (r.type !== "SORTENTSTABLE") continue;
    let started = false;
    let owner = "";
    const keys = new Map<string, string>();
    let pending: string | null = null;
    for (const { code, value } of r.pairs) {
      if (code === 100) {
        started = value.trim() === "AcDbSortentsTable";
        continue;
      }
      if (!started) continue;
      const v = value.trim().toUpperCase();
      if (code === 330 && !owner) owner = v;
      else if (code === 331) pending = v;
      else if (code === 5 && pending !== null) {
        keys.set(pending, v);
        pending = null;
      }
    }
    if (owner) out.push({ owner, keys });
  }
  return out;
}

/**
 * Apply one space's sort table by writing `order` onto its entities.
 *
 * ⚠ **`order` is the RANK, written on every entity in the space**, not only on
 * the ones the table moves. Draft breaks ties by ARRIVAL, which is import order
 * — so leaving the unmoved ones at 0 would let arrival override the table for
 * exactly the pairs where the two disagree, which is every pair that matters.
 *
 * ⚠ Entities that produced no `order` (a record that imported nothing) simply do
 * not appear; the rank is over what was built.
 */
export function applySortTable(
  built: readonly { handle: string; entities: Entity[] }[],
  keys: ReadonlyMap<string, string>,
): void {
  const rows = built.filter((b) => b.entities.length);
  const rank = [...rows]
    .map((b, i) => ({ b, i }))
    .sort((x, y) => {
      // ⚠ Hex, and `parseInt(..., 16)` on a handle beyond 2^53 would collide.
      // Handles in these files are five digits, but compare as BigInt so a
      // larger drawing cannot quietly tie every entity together.
      const kx = BigInt("0x" + (keys.get(x.b.handle) ?? (x.b.handle || "0")));
      const ky = BigInt("0x" + (keys.get(y.b.handle) ?? (y.b.handle || "0")));
      if (kx !== ky) return kx < ky ? -1 : 1;
      // A tie keeps RECORD order, which is what the file itself would draw.
      return x.i - y.i;
    });
  rank.forEach(({ b }, position) => {
    for (const e of b.entities) (e as { order?: number }).order = position;
  });
}

/**
 * ⚠⚠ **WHAT A DRAFTER STILL LOSES, which is now ONE MTEXT in the real drawing.**
 *
 * This counter has been narrowed twice, and both times because it was answering
 * a different question from the one its sentence asks:
 *
 * ```
 * 97  every inline code, \A included
 * 13  ...minus the 84 carrying ONLY \A, which aligns content within a line and
 *     is a no-op when nothing on that line differs in vertical extent
 *  1  ...minus the 12 whose \f and \H are now PARSED INTO RUNS (§8.2)
 * ```
 *
 * ⚠ The remaining one carries `\p`, paragraph properties, which Draft has
 * nowhere to put.
 *
 * ⚠⚠ **The list of what IS modelled lives with the parser**, not here. A second
 * copy beside the counter would be a second answer to the same question, and the
 * two would drift the first time a code was added — leaving this reporting a loss
 * that had stopped happening. That is `step.lost.exactSurfaces` exactly, and it
 * took a day to notice last time.
 */
export function losesInlineFormatting(raw: string): boolean {
  return unmodelledCodes(raw).length > 0;
}

/**
 * §7.2. The DISTINCT linetype names these layers and entities use that Draft
 * has no definition for — lower-cased, so a name spelled two ways counts once.
 *
 * ⚠⚠ **Shared by both importers on purpose.** The DWG and DXF readers reach
 * this from completely different table code, and a second copy of the
 * "is it BYLAYER, is it known, is it already counted" rule is a second place
 * for it to drift — which is the note `linetypeOf` already carries one screen
 * up about its own third caller.
 */
export function undefinedLinetypesUsed(
  layers: readonly { linetype?: string }[],
  ents: readonly { linetype?: string }[],
): string[] {
  const seen = new Set<string>();
  for (const x of [...layers, ...ents]) {
    const n = x.linetype;
    // ⚠ `ByLayer`/`ByBlock` are INHERITANCE, not linetypes — they resolve to
    // whatever they point at, and counting them would report every entity in
    // the drawing as naming something Draft lacks.
    if (!n || n === BY_LAYER || n === BY_BLOCK) continue;
    if (!linetypeByName(n)) seen.add(n.toLowerCase());
  }
  return [...seen];
}

/**
 * The ACIS-bearing records, by DXF name: §20.4's REGION, 3DSOLID and BODY, and
 * the surface records — the DWG reader's list (`dwgImport.ts`), spelled as a
 * DXF spells them (`NURBSURFACE`).
 */
const ACIS_TYPES = /^(3DSOLID|REGION|BODY|(EXTRUDED|LOFTED|REVOLVED|SWEPT|PLANE|NURBS?)SURFACE)$/;

/**
 * The R2013+ `ACDSDATA` section: each ACIS model as SAB bytes, by the handle of
 * the record it belongs to — or `null` for a model whose bytes are damaged.
 *
 * The layout, MEASURED in the R2013 and R2018 saves of the library model (840
 * records each, 839 of them models): an `ACDSRECORD` holds sub-sections, each
 * opened by a group 2 name — `AcDbDs::ID` carries the owner's handle in 320;
 * `ASM_Data` carries the byte count in 94 and the bytes as hex in 310 chunks.
 * ezdxf 1.4.4 (MIT) `sections/acdsdata.py` was READ as a cross-check of the
 * container layer and states the same; nothing was copied.
 *
 * ⚠ A model whose 310 bytes do not add up to its 94 is DAMAGE, and is kept as
 * `null` so the solid is refused as broken rather than as not stored.
 */
function readAcdsData(all: readonly Record0[]): Map<string, Uint8Array | null> {
  const out = new Map<string, Uint8Array | null>();
  let section = "";
  for (const r of all) {
    if (r.type === "SECTION") section = str(r, 2).trim().toUpperCase();
    else if (r.type === "ENDSEC") section = "";
    if (section !== "ACDSDATA" || r.type !== "ACDSRECORD") continue;
    let sub = "";
    let handle = "";
    let size = -1;
    const hex: string[] = [];
    for (const { code, value } of r.pairs) {
      if (code === 2) sub = value.trim();
      else if (sub === "AcDbDs::ID" && code === 320) handle = value.trim().toUpperCase();
      else if (sub === "ASM_Data" && code === 94) size = Number(value);
      else if (sub === "ASM_Data" && code === 310) hex.push(value.trim());
    }
    if (!handle || size < 0) continue;
    const joined = hex.join("");
    const bytes = new Uint8Array(joined.length >> 1);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(joined.slice(2 * i, 2 * i + 2), 16);
    const whole = joined.length === 2 * size && /^[0-9A-Fa-f]*$/.test(joined);
    out.set(handle, whole ? bytes : null);
  }
  return out;
}

/**
 * One ACIS-bearing record's model: its own SAT lines when it has them, else its
 * `ACDSDATA` bytes — or why neither gave one.
 *
 * ⚠⚠ **A group 3 is the FIRST part of a long line, and the group 1 after it
 * ends that line** — MTEXT's convention, and the reference application's here.
 * MEASURED in the library model's R2010 DXF: 370 group 3 values in `AcDbModelerGeometry`,
 * every one exactly 255 characters, each followed by the group 1 holding the
 * rest of its line (a rotated transform's twelve doubles run past 255). Joined
 * the other way — a group 3 appended to the group 1 BEFORE it, which is how
 * ezdxf 1.4.4 reads and writes these — the line break lands inside a number,
 * and 2 of the 839 models were refused as `structure`. ⚠ So a DXF whose writer
 * puts the tail in group 3 is read wrongly here whenever a line passes 255
 * characters.
 *
 * ⚠ And `A` is written `^ ` (`decodeSatCipher` says why), undone on the joined
 * line before decoding.
 *
 * ⚠ Only the lines inside `AcDbModelerGeometry` are the model — a surface
 * record carries other subclasses after it. A record with no subclass markers
 * at all (a writer that omits them) is read whole.
 */
function acisModelOf(
  r: Record0,
  acds: ReadonlyMap<string, Uint8Array | null>,
): { ok: true; model: AcisModel } | { ok: false; refusal: DwgSolidRefusal } {
  const lines: string[] = [];
  let pending = "";
  let inside = !r.pairs.some((p) => p.code === 100 && p.value.trim() === "AcDbModelerGeometry");
  for (const { code, value } of r.pairs) {
    if (code === 100) inside = value.trim() === "AcDbModelerGeometry";
    else if (inside && code === 3) pending += value;
    else if (inside && code === 1) {
      lines.push(pending + value);
      pending = "";
    }
  }
  if (pending) lines.push(pending);
  if (lines.length) {
    const sat = readSat(lines.map((l) => decodeSatCipher(l.split("^ ").join("^"))).join("\n"));
    return sat.ok ? { ok: true, model: sat.value } : { ok: false, refusal: "structure" };
  }
  const bytes = acds.get(str(r, 5).trim().toUpperCase());
  if (bytes === undefined) return { ok: false, refusal: "notStored" };
  if (bytes === null) return { ok: false, refusal: "structure" };
  const sab = readSab(bytes);
  if (!sab.ok) return { ok: false, refusal: sab.refusal === "notSab" ? "notStored" : "structure" };
  return { ok: true, model: sab.value };
}

/**
 * Might this DXF hold a MESH or a 3D SOLID — so the caller should load the
 * manifold kernel BEFORE importing?
 *
 * ⚠⚠ The DWG row's rule (`dwgHoldsAcisModels`) and for its reason: a body's
 * plan outline is projected by that kernel, and a body read while it is still
 * loading gets none and draws NOTHING in plan. Asked rather than loaded always,
 * because most drawings hold no 3D and the kernel is a WebAssembly fetch.
 *
 * ⚠ A SCAN FOR NAMES, text or binary alike (both spell entity names and
 * subclass markers in ASCII). A false positive costs one fetch; a false
 * negative costs plans. ⚠ The one known false negative: an R12 polyface or
 * polygon mesh, which has no subclass marker to find and whose `POLYLINE` is
 * every 2D polyline's word too — it imports whole, with no plan outline.
 */
export function dxfHoldsModels(file: Uint8Array | string): boolean {
  const text = typeof file === "string" ? file : new TextDecoder("latin1").decode(file);
  // ⚠ A name ends at a line break in text and at a NUL in binary.
  return /(^|[\r\n\0])[ \t]*(3DFACE|MESH|3DSOLID|REGION|BODY|(EXTRUDED|LOFTED|REVOLVED|SWEPT|PLANE|NURBS?)SURFACE)[ \t]*(\r?\n|\0)|AcDbPoly(FaceMesh|gonMesh)|AcDbModelerGeometry/.test(
    text,
  );
}

/**
 * The drawing's `MATERIAL` objects — `docs/internal/MATERIALS_SCOPE.md` §8.
 *
 * ⚠ Read BEFORE the walk, like `imageDefTable`: an entity's 347 points FORWARD
 * into the OBJECTS section, which comes last.
 *
 * `byHandle` maps every MATERIAL's handle to what a reference to it MEANS —
 * a material id, or one of the two reserved names — so an entity naming
 * `ByLayer` gets Draft's absent `material` and one naming `ByBlock` gets
 * `BY_BLOCK`, exactly as a colour's reserved words do.
 */
function dxfMaterialTable(all: readonly Record0[]): {
  byHandle: Map<string, { id: string } | { reserved: typeof ACAD_BY_LAYER | typeof ACAD_BY_BLOCK }>;
  global: string | null;
  materials: Material[];
  losses: Set<MaterialLoss>;
} {
  const byHandle = new Map<string, { id: string } | { reserved: typeof ACAD_BY_LAYER | typeof ACAD_BY_BLOCK }>();
  const materials: Material[] = [];
  const losses = new Set<MaterialLoss>();
  let global: string | null = null;
  for (const r of all) {
    if (r.type !== "MATERIAL") continue;
    const handle = str(r, 5).trim().toUpperCase();
    const read = readDxfMaterial(r.pairs);
    const name = read.material.name;
    if (!name) continue;
    if (name === ACAD_BY_LAYER || name === ACAD_BY_BLOCK) {
      if (handle) byHandle.set(handle, { reserved: name });
      continue;
    }
    const material = materialFromAcad(read.material, losses, "dxf");
    for (const l of read.losses) losses.add(l);
    /**
     * ⚠ The tiling records the reference application keeps in a textured
     * material's extension dictionary are not read. **Reported only where there
     * is an image to tile** — `Global` carries four for its four image-less
     * maps in every drawing measured, and a line about them on every import
     * would be the warning a drafter learns to skip.
     */
    if (read.xdictionary && material.textures.some((t) => t.path)) losses.add("textureTiling");
    if (handle) byHandle.set(handle, { id: material.id });
    if (name === ACAD_GLOBAL) global = handle;
    materials.push(material);
  }
  return { byHandle, global, materials, losses };
}

/**
 * §7.7's GROUPS, from an R13+ file's OBJECTS section — review item 3.18's READ
 * half, which §7.7 called "a real gap rather than a limit of the format".
 *
 * ⚠ **The NAME is not on the GROUP record.** A GROUP holds its flags and its
 * members' handles (340); its name is the KEY it is filed under in the
 * `ACAD_GROUP` dictionary — a `3` name followed by the `350` handle. So the
 * dictionaries are walked as ordered pairs, and any entry pointing at a GROUP
 * names it. (Every dictionary rather than `ACAD_GROUP` alone: the entry is what
 * names it, and a group no dictionary names is treated as unnamed below.)
 *
 * ⚠ **An UNNAMED group (70 bit 1) is filed as `*A1`, `*A2`, …** — a placeholder
 * nobody typed. §7.7 gives a group a name a drafter can type at a prompt, so
 * these get §7.7's generated `Group1`, `Group2`, …, minted against the file's
 * named groups so one cannot join another.
 *
 * In file order, which is what decides "the first group the file lists" for an
 * object in two (`groupMembershipsDropped`).
 */
function dxfGroupTable(all: readonly Record0[]): { name: string; unnamed: boolean; members: string[] }[] {
  const records = all.filter((r) => r.type === "GROUP");
  if (!records.length) return [];
  const handleOf = (r: Record0) => str(r, 5).trim().toUpperCase();
  const handles = new Set(records.map(handleOf).filter(Boolean));
  const nameOf = new Map<string, string>();
  for (const r of all) {
    if (r.type !== "DICTIONARY") continue;
    let entry: string | null = null;
    for (const { code, value } of r.pairs) {
      if (code === 3) entry = value.trim();
      else if ((code === 350 || code === 360) && entry !== null) {
        const h = value.trim().toUpperCase();
        if (handles.has(h) && !nameOf.has(h)) nameOf.set(h, entry);
        entry = null;
      }
    }
  }
  const named = (r: Record0): string | null => {
    const name = nameOf.get(handleOf(r)) ?? "";
    return (num(r, 70) & 1) === 0 && name !== "" && !name.startsWith("*") ? name : null;
  };
  const taken = new Set(records.map(named).filter((n): n is string => n !== null).map(groupKey));
  let next = 1;
  return records.map((r) => {
    const members = (r.codes.get(340) ?? []).map((h) => h.trim().toUpperCase());
    const name = named(r);
    if (name !== null) return { name, unnamed: false, members };
    while (taken.has(groupKey(`Group${next}`))) next++;
    taken.add(groupKey(`Group${next}`));
    return { name: `Group${next}`, unnamed: true, members };
  });
}

export function importDxf(text: string, nextId: () => EntityId): DxfImportResult {
  return importDxfPairs(readPairs(text), nextId);
}

/**
 * The same import, from a pair stream somebody else tokenised.
 *
 * ⚠⚠ **This is the whole of what binary DXF needed.** `importDxf` above is now
 * one line: split the text into pairs, and hand them here. `dxfBinary.ts`
 * splits BYTES into the same pairs and hands them to the same place, so a
 * binary file is read by this exact reader — every entity type, every loss
 * channel, every skip cause — rather than by a copy of it.
 *
 * ⚠ Nothing below ever looked at `text` again; the tokeniser was the only
 * consumer, which is why the seam is a rename rather than a restructuring.
 */
export function importDxfPairs(pairs: readonly DxfPair[], nextId: () => EntityId): DxfImportResult {
  // ⛔ Only the drafter's blocks leave the reader — not the spaces, the
  // anonymous pictures or the arrowheads (`importBlocks.ts`, 0.6.7).
  return keepDrafterBlocks(readDxfPairs(pairs, nextId));
}

/**
 * ⚠ `importDxf` WITH every block the file's table holds — its spaces, its
 * anonymous pictures, its arrowheads. **An instrument, not a door**: for the
 * tests that measure how faithfully a record is DECODED, whose samples (a
 * dimension picture's ByBlock ink, its MTEXT) live in exactly the blocks
 * `keepDrafterBlocks` leaves behind. Nothing that lands in a drawing calls it.
 */
export function importDxfWithEveryBlock(text: string, nextId: () => EntityId): DxfImportResult {
  return readDxfPairs(readPairs(text), nextId);
}

/** `importDxfPairs` before `keepDrafterBlocks` — every block the file's table holds. */
function readDxfPairs(pairs: readonly DxfPair[], nextId: () => EntityId): DxfImportResult {
  const all = records(pairs);
  const entities: Entity[] = [];

  /**
   * §9's sheets, and the block each one's geometry lives in.
   *
   * ⚠⚠ **A DXF puts one paper space in the ENTITIES section and the REST in
   * BLOCKS**, which is the whole of the routing below. The layout owning
   * `*Paper_Space` gets the ENTITIES records carrying group `67` = 1; a layout
   * owning `*Paper_SpaceN` gets the contents of that block definition. Measured:
   * `basement_v1.dxf`'s `11x17` is the first and its `24x36` the second.
   */
  const units = insUnits(headerVar(all, "$INSUNITS"));
  const sheets = layoutTable(all, units);
  /**
   * ⛔ The file's dimension styles, before any entity: a DIMENSION names its
   * style by NAME (group 3). See `dxfDimStyleTable`; `dimStyleLosses` counts the
   * styles' and the overrides' variables together, per variable.
   */
  const dimStyleTable = dxfDimStyleTable(all);
  const textStyleTable = dxfTextStyleTable(all);
  const dimStyleLosses = new Map(dimStyleTable.lost);
  const dimStyleOf = (r: Record0): { styleId?: string; overrides?: DimOverrides } => {
    const key = str(r, 3, "").toLowerCase();
    const style = dimStyleTable.styles.get(key);
    const over = dxfDimStyleOverrides(r, dimStyleTable.refName);
    const out: { styleId?: string; overrides?: DimOverrides } = style ? { styleId: style.id } : {};
    if (Object.keys(over).length) {
      const read = dimOverridesFromAcad(dimStyleTable.varsByName.get(key) ?? ACAD_DIMSTYLE_DEFAULTS, over, dimStyleTable.drawing);
      for (const n of read.lost) dimStyleLosses.set(n, (dimStyleLosses.get(n) ?? 0) + 1);
      if (Object.keys(read.overrides).length) out.overrides = read.overrides;
    }
    return out;
  };
  const layouts: ImportedLayout[] = sheets.map((l) => ({ name: l.name, paper: l.paper, entities: [] }));
  const sheetOfBlock = new Map<string, ImportedLayout>();
  sheets.forEach((l, i) => sheetOfBlock.set(l.block.toUpperCase(), layouts[i]));
  /** The one paper space whose entities live in the ENTITIES section. */
  const entitiesSectionSheet = sheetOfBlock.get("*PAPER_SPACE");
  const layers = new Map<string, Layer>();
  const blocks: BlockDefinition[] = [];
  /**
   * ⚠⚠ **A REFERENCE MAY BE READ BEFORE ITS DEFINITION EXISTS.** An INSERT
   * inside a paper-space BLOCK is parsed during the BLOCKS section, and the
   * block it names can be declared LATER in that same section — measured in
   * `basement_v1.dxf`, where `X-TBLK-24x36`'s INSERT sits in `*Paper_Space14`
   * at record #16 and its definition is at #17.
   *
   * ⚠ So resolving the definition during the walk is ORDER-DEPENDENT, and the
   * first version of this did exactly that: four title blocks keyed correctly
   * and the fifth — the 43-placeholder one — silently fell back to tag keying,
   * which is the behaviour the change existed to remove. The ordered runs are
   * collected here and re-keyed once the block table is complete.
   */
  const pendingRuns: {
    ref: { attributes?: Record<string, string> };
    definitionId: string;
    run: [string, string][];
  }[] = [];
  const unsupported = new Map<string, number>();
  const skippedCauses = new Map<string, number>();
  const noteSkipped = (cause: string): void => {
    skippedCauses.set(cause, (skippedCauses.get(cause) ?? 0) + 1);
  };
  /**
   * ⚠⚠ **Structurally ZERO for splines since 2026-09-03, and that is the point
   * of this change rather than an oversight.** Every branch of `splineFrom` is
   * now exact: fit points win when present, degree 1 becomes the polyline it
   * IS, and a control-vertex curve is PRESERVED as the NURBS the file
   * described. Nothing resamples, so nothing is approximated to report.
   *
   * ⚠ The channel is kept rather than deleted because §13.2 is about the RULE
   * and not about splines: the day a DXF path degrades something, this is where
   * it says so. A counter reading zero because the loss stopped happening is a
   * different thing from one reading zero because nobody wired it, and the
   * test on the real drawings is what tells them apart.
   */
  const approximated = 0;
  /** See `DxfImportResult.dimensionsApproximated`; counted by `toEntity`. */
  let dimensionsApproximated = 0;
  /** See `DxfImportResult.polylineWidthsVarying`; counted by `toEntity` and the POLYLINE run. */
  let polylineWidthsVarying = 0;
  let colorIndexed = 0;

  /** Count a record whose palette index went unread — see `colorIndexed`. */
  const noteInk = (r: Record0): void => {
    if (unreadColorIndex(r) !== null) colorIndexed++;
  };

  let mtextFormatting = 0;

  /**
   * §7.2's LTYPE table, read for ONE question: does this drawing define a
   * linetype Draft cannot draw, and does that linetype contain TEXT?
   *
   * ⛔⛔ **The patterns are NOT carried, and that is Option A rather than an
   * oversight** — decided with Draft PM on 2026-09-10 against importing the
   * dashes and dropping the text. Every drawing-local linetype in the corpus is
   * a COMPLEX one: `GAS_LINE`, `Sewer-Existing-008`, `Electric-Existing`,
   * `Fiber-Optic-Existing`, `Water-Existing-06`, each writing a label along
   * itself. Importing `[0.5, -0.2, -0.25]` for `GAS_LINE` would draw a dashed
   * line with an unexplained gap where the word belongs — **plausible output
   * rather than obviously wrong output**, which screenshots fine and looks like
   * the feature working. A utility plan would reach a contractor with the gas
   * line and the sewer line drawing identically and neither labelled.
   *
   * ⚠ So they draw solid, as before, and the drafter is TOLD. *An honest
   * refusal beats a plausible wrong answer* — and the refusal being reachable
   * is the whole value of the option.
   *
   * ⚠⚠ **The honest payoff of carrying the patterns, so nobody re-proposes the
   * full table on an inflated number: ONE linetype in the corpus we can test
   * against** — `basement_v1.dxf`'s `ACAD_ISO07W100`, `[0, -3]`. The ISO family
   * is fifteen and none of the other fourteen are in any file we hold.
   */
  /**
   * §9's per-viewport layer freeze — group 331 on a VIEWPORT, which this
   * importer did not read at all until 2026-09-10.
   *
   * ⚠⚠ **DISTINCT LAYERS, not (viewport, layer) pairs.** A layer frozen in
   * three viewports is ONE layer, and the sentence this feeds says *layers*.
   * The corpus cannot tell the two rules apart — each of `8800`'s six is frozen
   * in exactly one viewport — so the distinction is asserted with a synthetic
   * two-viewport case instead.
   *
   * ⚠ Counted, not carried: Draft models per-viewport visibility and neither
   * reader fills it, so the loss is REPORTED. This read exists to feed that
   * sentence and does nothing else.
   */
  const vpFrozenLayers = new Set<string>();
  /** Layer handle → layer id, for resolving group 331. Layers only. */
  const layerByHandle = new Map<string, string>();
  const ltypeComplex = new Map<string, boolean>();
  /**
   * ⚠ Only what a layer or an entity actually NAMES is reported. A drawing
   * defining 47 linetypes and using 13 loses nothing by the other 34 — *a loss
   * is reported where it is observable*, and an unused definition is not
   * observable anywhere.
   */

  /**
   * Did this MTEXT carry formatting the plain runs cannot hold?
   *
   * ⚠ The three ESCAPED literals are removed first, so `\{` is not read as the
   * start of a formatting group — the same trap `plainFromMText` documents, and
   * the reason this is not a bare `/[{}]/` test.
   */

  /**
   * Count an MTEXT whose paragraph wrapped, or whose formatting was reduced.
   *
   * ⚠ Reads the RECORD rather than the entity, exactly as `noteInk` does: the
   * reference width and the raw runs are both gone by the time `toEntity` has
   * produced Draft's plain text, so this is the only place that can see them.
   */
  const noteMText = (r: Record0): void => {
    if (r.type !== "MTEXT") return;
    const { raw } = dxfRecordText(r);
    if (losesInlineFormatting(raw)) mtextFormatting++;
  };

  let annotative = 0;

  /**
   * Count an object whose ANNOTATIVE flag is dropped.
   *
   * ⚠⚠ **Draft HAS annotative entities (§8.8) and this carries the object
   * without the flag** — an equivalent exists and a simpler thing was taken,
   * which is a degradation rather than a loss. A recipient sees it at the size
   * it happens to be and it does not rescale in their viewports.
   *
   * ⚠ **Per RECORD, not per tag.** `basement_v1.dxf` carries 488 occurrences of
   * `1001 AcadAnnotative` across 460 entities — the rest are repeat groups on
   * one record or sit outside the entity sections. **A drafter loses objects,
   * not tags**, and an implementation reporting 488 has counted the wrong thing.
   *
   * ⚠⚠ **DXF-ONLY, and that is a stated limit rather than an oversight.**
   * `importDwg` reads no xdata at all, so a DWG opened on a machine with no
   * converter loses the same fact silently — alongside the 260 entities that
   * path already loses. **The ordinary DWG route goes through `convertToDxf`
   * and reaches this counter**, so the uncovered case is the fallback reader,
   * which is only used when the alternative is not opening the file.
   */
  const noteAnnotative = (r: Record0): void => {
    if ((r.codes.get(1001) ?? []).includes("AcadAnnotative")) annotative++;
  };

  let blockVisibilityStates = 0;

  /**
   * Count a dynamic block whose VISIBILITY STATES are dropped.
   *
   * ⚠⚠ **A recipient can tell.** The block arrives with the geometry it
   * currently shows and no way to switch — so this is a LOST, echoed as an
   * error rather than as a notice.
   *
   * ⚠ Counted from the OBJECTS section, which nothing else here reads: the
   * states live in `BLOCKVISIBILITYPARAMETER` records rather than on the block
   * definition, so the BLOCKS walk cannot see them. Ten in `basement_v1.dxf`,
   * worth 119,897 bytes — **inside the section a size audit twice called
   * inert.**
   */
  const noteVisibilityStates = (r: Record0): void => {
    if (r.type === "BLOCKVISIBILITYPARAMETER") blockVisibilityStates++;
  };



  const noteUnsupported = (type: string) =>
    unsupported.set(type, (unsupported.get(type) ?? 0) + 1);

  /** See `DxfImportResult.meshes`. */
  const meshes = { placed: 0, triangles: 0, facesJoined: 0, smoothed: 0, hiddenEdges: 0 };
  /** See `DxfImportResult.solids`. Read only when the file has an ACIS record. */
  const solids = { placed: 0, triangles: 0, refused: new Map<DwgSolidRefusal, number>() };
  const acds = all.some((r) => ACIS_TYPES.test(r.type)) ? readAcdsData(all) : new Map<string, Uint8Array | null>();
  /**
   * The drawing's unit in millimetres — ⚠ ONLY the finest chord of a solid's
   * mesh, never a scale on its geometry (`dwgSolidEntities` says why).
   */
  const solidUnit = mmPerInsUnit(headerVar(all, "$INSUNITS"));

  /**
   * One mesh read as the body it becomes — with the RECORD's layer and every
   * property the other entity branches spread, so a mesh is coloured by its
   * effective colour like the rest of the import.
   *
   * ⚠ `closed` is DERIVED by the exact weld (`openEdgesOf`), `meshImport.ts`'s
   * rule for every format that makes no claim — and none of these four does.
   */
  const placeMesh = (read: DxfMeshRead, r: Record0, sink: Entity[]): void => {
    if (!read.ok) {
      noteSkipped(read.refusal === "badFace" ? DXF_SKIP_CAUSES.meshBadFace : DXF_SKIP_CAUSES.meshEmpty);
      return;
    }
    const triangles = read.mesh.tris.length / 3;
    const [body] = meshEntitiesFor(
      [{ name: "", mesh: read.mesh, triangles, closed: openEdgesOf(read.mesh) === 0 }],
      "",
      nextId,
      layerOf(str(r, 8, DEFAULT_LAYER_ID)),
    );
    sink.push({ ...body!, ...linetypeOf(r), ...inkOf(r), ...hiddenOf(r), ...transparencyOf(r), ...materialOf(r) } as Entity);
    meshes.placed++;
    meshes.triangles += triangles;
    if (read.hiddenEdges) meshes.hiddenEdges++;
  };

  /**
   * ⚠⚠ **A RUN OF 3DFACEs, held until it ends** — `joinFaces` says why they are
   * joined. A run is CONSECUTIVE faces going to one sink with one layer and
   * identical properties; anything else ends it.
   *
   * ⚠⚠ **Flushed at the TOP of the walk, before any other record is looked
   * at** — before a section changes, a block closes, or the next record's
   * `provenance` marker is taken. So the bodies land in the sink ahead of
   * whatever came after the faces, and the draw-order spans stay contiguous:
   * the run's bodies fall in the span of its LAST face's handle, which is the
   * one thing `SORTENTSTABLE` can no longer tell apart.
   */
  let faceRun: {
    key: string;
    sink: Entity[];
    record: Record0;
    faces: [number, number, number][][];
    hidden: boolean[];
  } | null = null;
  const flushFaces = (): void => {
    if (!faceRun) return;
    const run = faceRun;
    faceRun = null;
    for (const piece of joinFaces(run.faces, run.hidden)) {
      placeMesh(piece, run.record, run.sink);
      // ⚠ Counted per PIECE: a face alone in its piece kept its identity.
      if (piece.ok && piece.faces > 1) meshes.facesJoined += piece.faces;
    }
  };

  // DXF handle → definition, minted once for the whole import so that two
  // placements naming one file get one row. See `imageDefTable`.
  const imageDefs = imageDefTable(all);
  const materialTable = dxfMaterialTable(all);
  /**
   * An entity's group 347, as Draft's `material` — spread beside
   * `transparencyOf` at EVERY site that builds an entity from a record.
   *
   * ⚠ Absent, or naming `ByLayer`, is Draft's absent field. A handle that names
   * no MATERIAL is treated the same: the object keeps everything else, and a
   * reference to nothing is not a material.
   */
  const materialOf = (r: Record0): { material?: string } => {
    const target = materialTable.byHandle.get(str(r, 347).trim().toUpperCase());
    if (!target) return {};
    if ("id" in target) return { material: target.id };
    return target.reserved === ACAD_BY_BLOCK ? { material: BY_BLOCK } : {};
  };

  // Layer names are ids in Draft, so an incoming name maps to itself — but a
  // name Draft never saw still has to exist as a layer or its entities become
  // unrenderable.
  const layerOf = (name: string): string => {
    const id = name.trim() || DEFAULT_LAYER_ID;
    /**
     * Through `makeLayer`, which §13.2's SVG importer also uses: an imported
     * layer has a name and nothing else, and what "nothing else" means is one
     * decision rather than one per importer.
     *
     * ⚠⚠ **`BY_BACKGROUND`, NOT `makeLayer`'s `#ffffff` DEFAULT** — and reading
     * the palette is what exposed this. A DXF layer at ACI 7 means *the opposite
     * of the paper*, so `aciToHex` correctly declines to colour it — **and the
     * layer then kept a literal white it had been given before anyone asked.**
     * On a white sheet that is an invisible layer, which is the *"drawing of
     * white lines"* this whole change exists to prevent.
     *
     * ⚠ The argument for the sentinel is `appearance.ts`'s own: *"an ordinary
     * entity is `ByLayer` onto a layer that is `ByBackground`."* That is what an
     * uncoloured layer IS; `#ffffff` was a guess that happened to be right on a
     * dark screen.
     */
    if (!layers.has(id)) layers.set(id, makeLayer(id, BY_BACKGROUND));
    return id;
  };

  /** See the note at the push site: one marker per record, closed afterwards. */
  const provenance: { handle: string; sink: Entity[]; start: number }[] = [];

  let section = "";
  let blockName: string | null = null;
  let blockBase: Point = { x: 0, y: 0 };
  let blockEntities: Entity[] = [];
  /** §7f: the reference this BLOCK is, if it is one. Cleared at each ENDBLK. */
  let blockXref: { path: string; mode: "attach" | "overlay" } | null = null;

  for (let i = 0; i < all.length; i++) {
    const r = all[i];

    // ⚠ Before anything else looks at this record — see `faceRun`.
    if (r.type !== "3DFACE") flushFaces();

    if (r.type === "SECTION") {
      section = str(r, 2).toUpperCase();
      continue;
    }
    if (r.type === "ENDSEC") {
      section = "";
      continue;
    }

    /**
     * ⚠ Before every section branch, for `noteInk`'s reason one section over:
     * this is the one place that sees every record exactly once, and the
     * OBJECTS section has no branch of its own to hang it off.
     */
    if (section === "OBJECTS") noteVisibilityStates(r);

    /**
     * ⚠⚠ **`74` is the element type, and `2` means the element is TEXT.** A
     * linetype with any non-zero 74 draws glyphs along the line, which Draft's
     * `Linetype` — `{ name, descriptionKey, pattern: number[] }` — cannot hold
     * at all. It is not a pattern Draft renders badly; it is a kind of pattern
     * Draft has no field for.
     *
     * ⚠ Read for the FLAG only. See `ltypeComplex` above for why the dashes
     * beside it are deliberately left in the file.
     */
    if (section === "TABLES" && r.type === "LTYPE") {
      const name = str(r, 2, "");
      if (name) ltypeComplex.set(name.toLowerCase(), (r.codes.get(74) ?? []).some((v) => Number(v) !== 0));
      continue;
    }

    if (section === "TABLES" && r.type === "LAYER") {
      const name = str(r, 2);
      if (!name) continue;
      const id = layerOf(name);
      // ⚠ For group 331 below. Only the LAYER table feeds this, so a 331 naming
      // anything else resolves to nothing and is skipped.
      const layerHandle = str(r, 5).trim().toUpperCase();
      if (layerHandle) layerByHandle.set(layerHandle, id);
      const aci = num(r, 62, 7);
      const layer = layers.get(id)!;
      // A NEGATIVE colour index is R12's way of saying the layer is off.
      layer.on = aci >= 0;
      layer.frozen = (num(r, 70) & 1) === 1;
      layer.locked = (num(r, 70) & 4) === 4;
      /**
       * ⛔⛔ **GROUP 290 — AND WITHOUT IT EVERY DXF LAYER ARRIVED PLOTTABLE,
       * INCLUDING `DEFPOINTS`.**
       *
       * LAYER's `290` is the plotting flag, **written only when a layer does
       * NOT plot** — so an absent code means "plots" and the fallback is `1`.
       * This branch read `70` and `62` and never asked for `290`, so the flag
       * was lost on every DXF Draft has ever opened: a drafter's construction
       * layers arrived marked plottable and would have come out in the plot.
       *
       * ⚠⚠ **THE DWG SIDE HAS BEEN RIGHT SINCE 2026-09-09 AND THIS WAS NOT.**
       * `readDwgLayer` takes it from §20.4.54's `Values` bit 5, measured 96/96
       * against a twin. **The two importers therefore disagreed about the same
       * drawing**: `basement.dwg` gave three non-plotting layers and
       * `basement_v1.dxf` gave none. *A fix is not applied to the pattern* —
       * the sentence `dwgImport` already carries twice, and this is the sibling
       * branch it was never carried to.
       *
       * ⚠⚠ **Found by asking a WELL-USED oracle a question nobody had asked
       * it.** `Amalagtive_template.dwt` and `Amalagtive_template.dxf` are a
       * third twin pair in the corpus, and they are far from neglected —
       * `dwgMTextMarkup`, `viewportFrozenLayers`, `viewportLockWitness`,
       * `linetypeRefused`, `dwgEntityPlaneWitness`, `dwgPageMap` and
       * `dwgObjectMap` all drive them. **What no test had compared was their
       * LAYER TABLE**: `dwgLayerInk.test.ts` reads `basement` and `6200-004
       * GUEST ROOM` and not this pair.
       *
       * ⚠ Compared for the first time on 2026-09-18 they agreed on colour
       * 78/78, linetype 78/78, frozen 78/78 and locked 78/78 — **and on `plot`
       * 75/78.** The three are `DEFPOINTS`, `-NPLT` and `-XLINES`, and reading
       * the file's group codes directly confirms `290` appears exactly three
       * times and is `0` every time.
       *
       * ⚠⚠ *The first draft of this note said the pair was "used by no test",
       * and a grep refuted it in one command.* **An unused fixture and an
       * unasked question look identical from the defect's side** and are
       * entirely different facts about the suite — the second being the
       * interesting one, because the files were in front of a dozen suites the
       * whole time.
       *
       * ⚠⚠ **This is the oracle the DWG layer suite RESTS ON**, which is why it
       * matters beyond the DXF path. `dwgLayerInk.test.ts` asserted
       * `twin.every((l) => l.plot)` under the message *"the twin has a
       * NON-PLOTTING layer"*: that assertion was pinning THIS defect. It read
       * as a fact about the corpus and was a fact about this branch. **Before
       * concluding a corpus cannot answer, check that the reader asked it.**
       */
      layer.plot = num(r, 290, 1) !== 0;
      /**
       * ⚠⚠ **THE LAYER TABLE READ NONE OF ITS OWN INK, AND THE ENTITY PATH WAS
       * FIXED FOR IT EARLIER THE SAME DAY.** Group 62 was read here only for the
       * on/off SIGN, 420 and 370 not at all, and the linetype was taken raw.
       * Measured, one layer out and back: `#ff8800` returned `#ffffff`, `0.7`
       * returned `0.25`, and `Dashed` returned `DASHED`.
       *
       * ⚠⚠ **The uppercasing is the sharpest of the three, because the rule
       * against it was already written — in `linetypeOf`, the function this path
       * did not call:** *"a round trip must not turn `Hidden` into `HIDDEN` in
       * the properties panel."* A rule stated inside the function that enforces
       * it is invisible to the path that needed it, so this now GOES THROUGH
       * that function rather than repeating its logic — otherwise the third
       * caller repeats this again.
       *
       * ⚠ `inkOf` and `linetypeOf` are the entity path's, unchanged: reading 420
       * and 370 while leaving 62's palette index alone is one decision, and two
       * copies of it are two places for it to drift. ⚠ Checked before assuming
       * two: LAYER is the ONLY table this importer parses — there is no LTYPE,
       * STYLE, DIMSTYLE or VPORT reader — so there is no third caller today.
       */
      const ink = inkOf(r);
      // ⚠ A LAYER cannot be ByBlock — it is what ByLayer resolves TO — so the
      // entity path's ByBlock answers are not a layer's and are dropped here.
      if (ink.color !== undefined && ink.color !== BY_BLOCK) layer.color = ink.color;
      if (typeof ink.lineweight === "number") layer.lineweight = ink.lineweight;
      const lt = linetypeOf(r).linetype;
      layer.linetype = lt !== undefined && lt !== BY_BLOCK ? lt : "Continuous";
      /**
       * ⚠ Assigned only when the xdata holds a VALUE, so the field stays absent
       * on the 29 of `basement_v1.dxf`'s 30 transparency-bearing layers whose
       * word is `0x00000000`. Writing an explicit 0 there would be the same
       * number and a different file: every layer in every drawing Draft has
       * ever opened would start carrying a transparency it does not have.
       */
      const transparency = layerTransparencyOf(r);
      if (transparency !== undefined) layer.transparency = transparency;
      /**
       * ⛔ A layer's 347 — its MATERIAL, which every object on it that names
       * none of its own takes (`Layer.material`, `docs/internal/MATERIALS_SCOPE.md` §10).
       *
       * ⚠ `Global` — what every layer of every real drawing measured names — is
       * the default and lands as ABSENT, so the layers of a drawing the
       * reference application wrote carry no field. ⚠ So do `ByLayer` and
       * `ByBlock` (a layer is what ByLayer resolves TO, and it sits in no
       * block), and a handle naming no MATERIAL: a reference to nothing is not
       * a material, `materialOf`'s rule.
       *
       * ⚠ Until 0.6.6 Draft layers held none, so any other material was counted
       * and REPORTED as lost on every import.
       */
      const layerMaterial = str(r, 347).trim().toUpperCase();
      if (layerMaterial && layerMaterial !== materialTable.global) {
        const target = materialTable.byHandle.get(layerMaterial);
        if (target && "id" in target) layer.material = target.id;
      }
      // ⚠ A palette index Draft does not read is a loss on a LAYER exactly as it
      // is on an object, and is counted the same way rather than silently.
      noteInk(r);
      noteMText(r);
      continue;
    }

    if (section === "BLOCKS") {
      if (r.type === "BLOCK") {
        blockName = str(r, 2) || null;
        blockBase = point(r, 10);
        blockEntities = [];
        /**
         * §7f's EXTERNAL REFERENCE, which this reader dropped entirely: an xref
         * arrived as an ordinary block and Draft could not tell the difference.
         *
         * ⚠⚠ **Group 70 carries TWO facts and reading only the first loses the
         * one a recipient sees.** Bit 4 says *this is a reference*; **bit 8 says
         * it is an OVERLAY rather than an attachment** — and an overlay does not
         * nest when the host is itself referenced, while an attachment does. **A
         * drafter who overlaid a survey base precisely so it would NOT reach
         * their consultant gets it reaching them**, and their own drawing looks
         * right, which is why nobody notices locally.
         *
         * ⚠ The path is group `1`, taken verbatim: a recipient has to recognise
         * what their own drawing says, and a normalised separator is a path they
         * cannot search for.
         */
        const flags = num(r, 70);
        const path = str(r, 1).trim();
        blockXref =
          (flags & 4) !== 0 && path
            ? { path, mode: (flags & 8) !== 0 ? ("overlay" as const) : ("attach" as const) }
            : null;
        continue;
      }
      if (r.type === "ENDBLK") {
        // ⚠ A `*Paper_Space*` block IS a sheet and is not a block definition: it
        // is not something a drafter can insert, and offering it in the block
        // list would put a whole title block on the end of an INSERT prompt.
        // Its entities have already gone to the layout by the routing below.
        if (blockName && sheetOfBlock.has(blockName.toUpperCase())) {
          blockName = null;
          continue;
        }
        if (blockName) {
          blocks.push({
            id: blockName,
            name: blockName,
            basePoint: blockBase,
            entities: blockEntities,
            /**
             * ⚠ `status` is `loaded`: the DXF carries the reference's geometry
             * inline, so at import time it IS resolved. **Whether the file is
             * still on disk is a question for RELOAD**, and answering it here
             * would be a claim about a filesystem this reader does not touch.
             */
            ...(blockXref
              ? {
                  source: {
                    path: blockXref.path,
                    mode: blockXref.mode,
                    status: "loaded" as const,
                    // ⚠ EMPTY: a DXF states its references flat, so nothing here
                    // arrived through another host. `via` is what makes RELOAD
                    // and DETACH refuse a nested reference, and inventing a
                    // chain would make them refuse ones a drafter can act on.
                    via: [],
                  },
                }
              : {}),
          });
        }
        blockName = null;
        blockXref = null;
        continue;
      }
    }

    if (section !== "ENTITIES" && section !== "BLOCKS") continue;
    if (r.type === "ENDBLK" || r.type === "BLOCK") continue;

    /**
     * ⚠⚠ **WHERE THIS RECORD BELONGS, and getting it wrong is invisible.** A
     * sheet's border and title block put into MODEL space land in the middle of
     * the building at 1:1, and a viewport there is meaningless. Three routes:
     * a `*Paper_Space*` block IS a sheet rather than a block definition; an
     * ENTITIES record with group `67` = 1 belongs to the sheet the ENTITIES
     * section's paper space is; everything else is model space or a real block.
     */
    const paperBlockSheet = blockName ? sheetOfBlock.get(blockName.toUpperCase()) : undefined;
    // ⚠ Counted HERE, before the branches, for the same reason the sink marker
    // below is: this is the one place that sees every entity record exactly
    // once. Placed after the POLYLINE branch it missed every polyline, which is
    // the commonest entity in the corpus and the one carrying most of the
    // colour indices.
    noteInk(r);
    noteMText(r);
    // ⚠ Beside `noteInk` and for its reason: this is the one place that sees
    // every entity record exactly once, and an INSERT inside a block definition
    // reaches it here. Counting at the INSERT branch instead would have missed
    // every reference nested in a definition — which on this corpus is most of
    // them, at roughly 16 entities inside blocks for every one at top level.
    // ⚠ Beside the other three and for their reason. The 460 annotative objects
    // in `basement_v1.dxf` are 435 inside block definitions and 25 at top
    // level, so a counter placed at a branch would have reported a twentieth of
    // them.
    noteAnnotative(r);

    const sink =
      section === "BLOCKS"
        ? (paperBlockSheet?.entities ?? (blockName ? blockEntities : entities))
        : num(r, 67) === 1 && entitiesSectionSheet
          ? entitiesSectionSheet.entities
          : entities;

    /**
     * ⚠⚠ **WHICH DXF RECORD PRODUCED WHICH ENTITIES**, needed only by
     * `SORTENTSTABLE` — and captured HERE, in the one place that already knows
     * both the record and its sink.
     *
     * ⚠ **A marker, not a wrapper.** Every branch below appends to `sink` with a
     * plain `push`, and there are a dozen of them; threading a handle through
     * each is a dozen chances to forget one, and a forgotten one is an entity
     * that silently keeps arrival order while its neighbours obey the table.
     * Recording the sink and its LENGTH before the record is processed lets the
     * span be closed afterwards from the next marker on the same sink, which
     * cannot be forgotten because it is not written per branch.
     */
    // ⚠ Before ANY branch builds geometry: a record with a present-but-
    // unreadable float group is broken, and a broken record is counted
    // rather than invented. See `hasUnreadableNumber`.
    if (hasUnreadableNumber(r)) {
      noteSkipped(DXF_SKIP_CAUSES.unreadableNumber);
      continue;
    }

    provenance.push({ handle: str(r, 5).toUpperCase(), sink, start: sink.length });

    /**
     * ⛔ A 3DFACE joins the run it continues, or starts one — `faceRun`.
     *
     * ⚠ The fourth corner is read with the third as its fallback: a triangle
     * repeats its third corner (the documented spelling, and Draft's own
     * export's), and a writer that omits 13/23/33 means the same triangle.
     */
    if (r.type === "3DFACE") {
      const corner = (k: number): [number, number, number] =>
        r.codes.has(10 + k) || k < 3
          ? [num(r, 10 + k), num(r, 20 + k), num(r, 30 + k)]
          : [num(r, 12), num(r, 22), num(r, 32)];
      const key = JSON.stringify([
        str(r, 8, DEFAULT_LAYER_ID),
        linetypeOf(r),
        inkOf(r),
        hiddenOf(r),
        transparencyOf(r),
        // ⚠ A run of faces is ONE body with ONE material: two solids exported
        // back to back with different materials must not weld into one.
        materialOf(r),
      ]);
      if (faceRun && (faceRun.sink !== sink || faceRun.key !== key)) flushFaces();
      faceRun ??= { key, sink, record: r, faces: [], hidden: [] };
      faceRun.faces.push([corner(0), corner(1), corner(2), corner(3)]);
      // Group 70's four low bits mark edges 1–4 invisible.
      faceRun.hidden.push((num(r, 70) & 15) !== 0);
      continue;
    }

    /**
     * ⛔ A 3D SOLID or SURFACE — its ACIS model through the DWG slice's path.
     * One record can be several bodies (one per lump), all in this record's
     * sink with its properties. A refusal is counted BY REASON and the record
     * goes no further — it is NOT also counted in `unsupported`.
     */
    if (ACIS_TYPES.test(r.type)) {
      const read = acisModelOf(r, acds);
      const placed = read.ok
        ? acisModelEntities(read.model, "", layerOf(str(r, 8, DEFAULT_LAYER_ID)), nextId, solidUnit)
        : read;
      if (!placed.ok || !placed.value.entities.length) {
        const why: DwgSolidRefusal = placed.ok ? "mesh" : placed.refusal;
        solids.refused.set(why, (solids.refused.get(why) ?? 0) + 1);
        continue;
      }
      solids.placed++;
      solids.triangles += placed.value.triangles;
      for (const e of placed.value.entities) {
        sink.push({ ...e, ...linetypeOf(r), ...inkOf(r), ...hiddenOf(r), ...transparencyOf(r), ...materialOf(r) } as Entity);
      }
      continue;
    }

    /**
     * ⛔ A MESH — its level-0 control cage (`subdMesh`). A smoothing level above
     * 0 means the drafter saw a smoothed surface, and that is reported.
     */
    if (r.type === "MESH") {
      const read = subdMesh(r.pairs);
      if (read.ok && read.level > 0) meshes.smoothed++;
      placeMesh(read, r, sink);
      continue;
    }

    // POLYLINE spans several records; consume its VERTEX run here.
    if (r.type === "POLYLINE") {
      const vertices: { x: number; y: number; bulge: number }[] = [];
      /** The VERTEX records themselves, for a mesh — whose vertices carry flags and indices. */
      const run: Record0[] = [];
      /**
       * ⚠⚠ **Z IS READ NOW, AND IT USED NOT TO BE.** This loop took 10, 20 and 42
       * and never looked at 30, so a 3D polyline imported FLAT — with `unsupported`
       * empty and `skipped` zero. **Measured 2026-09-18:** vertices at z=5 and z=7
       * came back as a polyline at z=0 with every count in the report at zero.
       * That is geometry silently moved somewhere else, which this module's own
       * note calls worse than an absence, because an absence is visible.
       */
      const zs: number[] = [];
      /** ⛔ Each VERTEX's own 40 / 41 — absent where it states none, and the header's default applies (fix/093). */
      const widths: VertexWidths[] = [];
      let j = i + 1;
      for (; j < all.length; j++) {
        const v = all[j];
        if (v.type === "VERTEX") {
          run.push(v);
          vertices.push({ x: num(v, 10), y: num(v, 20), bulge: num(v, 42) });
          zs.push(num(v, 30));
          widths.push({
            ...(v.codes.has(40) ? { start: num(v, 40) } : {}),
            ...(v.codes.has(41) ? { end: num(v, 41) } : {}),
          });
          continue;
        }
        // SEQEND ends it; so does anything else, because a POLYLINE whose SEQEND
        // is missing must not swallow the rest of the file.
        break;
      }
      i = all[j]?.type === "SEQEND" ? j : j - 1;

      const flags70 = num(r, 70);
      /**
       * ## ⛔⛔ A MESH'S VERTEX RUN IS NOT A PATH
       *
       * Bit 16 is a polygon mesh and bit 64 a polyface mesh. Their VERTEX records
       * are mesh vertices — and a polyface's are indexed by FACE records — so
       * stringing them together as a polyline draws a line through the cloud in
       * storage order. **Measured: a three-vertex polyface came back as a flat
       * three-point polyline with an empty loss report.** It is not an
       * approximation of the mesh; it is a different shape.
       *
       * ⛔ **Now built as the mesh it is** (2026-09-24, `dxfMesh.ts`). Until then
       * it was counted as `unsupported` and drawn as nothing — the honest
       * placeholder that refused the silent wrong answer until the real thing
       * existed.
       */
      if ((flags70 & 64) !== 0) {
        const read = polyfaceMesh(
          run.map((v) => ({
            at: [num(v, 10), num(v, 20), num(v, 30)] as const,
            flags: num(v, 70),
            indices: [71, 72, 73, 74].filter((c) => v.codes.has(c)).map((c) => num(v, c)),
          })),
        );
        placeMesh(read, r, sink);
        continue;
      }
      if ((flags70 & 16) !== 0) {
        /**
         * ⚠ A SMOOTHED polygon mesh (70 & 4, a fitted surface) carries the fitted
         * vertices (VERTEX 70 & 8) beside its M × N control net. The net is what
         * 71 × 72 counts, so the net is placed and the smoothing reported.
         */
        const fitted = (v: Record0) => (num(v, 70) & 8) !== 0;
        const smoothed = (flags70 & 4) !== 0 || run.some(fitted);
        const read = polygonMesh(
          num(r, 71),
          num(r, 72),
          (flags70 & 1) !== 0,
          (flags70 & 32) !== 0,
          run.filter((v) => !fitted(v)).map((v) => [num(v, 10), num(v, 20), num(v, 30)] as const),
        );
        if (read.ok && smoothed) meshes.smoothed++;
        placeMesh(read, r, sink);
        continue;
      }

      /**
       * ⚠⚠ Bit 8 is a 3D polyline: its z varies per vertex, and Draft's
       * `PolyVertex` has ONE elevation for the whole run.
       *
       * ▶ So a 3D polyline that happens to be PLANAR is representable and is
       * imported at its own height. One whose z actually varies is not, and is
       * counted rather than flattened — flattening moves every vertex to a plane
       * none of them are on, and reports nothing.
       */
      const planar = zs.length > 0 && zs.every((z) => z === zs[0]);
      if ((flags70 & 8) !== 0 && !planar) {
        noteUnsupported("POLYLINE (3D, non-planar)");
        continue;
      }

      if (vertices.length >= 2) {
        /**
         * ⛔ The header's 40 / 41 are the default width every VERTEX without its
         * own takes — `polylineWidthOf`, one rule with the LWPOLYLINE and the
         * DWG reader (fix/093). Until then neither was read.
         */
        const { width, varying } = polylineWidthOf(0, widths, (num(r, 70) & 1) === 1, {
          start: num(r, 40),
          end: num(r, 41),
        });
        if (varying) polylineWidthsVarying++;
        sink.push({
          ...makePolyline(
            nextId(),
            vertices,
            (num(r, 70) & 1) === 1,
            layerOf(str(r, 8, DEFAULT_LAYER_ID)),
          ),
          ...(width ? { width } : {}),
          // Group 210 rides on the POLYLINE header, not on its vertices, which
          // is why it is read from `r` here rather than from the run above; so
          // does group 38, R12's polyline elevation.
          ...planeOf(r),
          ...elevationOf(r),
          /*
           * ⚠ A PLANAR 3D polyline carries its height on the VERTICES, not on
           * group 38, so the header's elevation is absent and the run's shared z
           * is the real one. Spread AFTER `elevationOf` so it wins where it
           * applies, and omitted at z=0 so an ordinary 2D polyline is untouched.
           */
          ...((flags70 & 8) !== 0 && zs[0] ? { elevation: zs[0] } : {}),
          ...linetypeOf(r),
          ...hiddenOf(r),
          ...inkOf(r),
          ...transparencyOf(r),
          ...materialOf(r),
        });
      } else {
        noteSkipped(DXF_SKIP_CAUSES.polylineVertices);
      }
      continue;
    }

    // ⚠ One MULTILEADER record becomes one leader dimension PER LEADER LINE, so
    // like POLYLINE above it is handled at this level — `toEntity` returns one
    // entity or none, and this returns a list. See `mleaderDimensions`.
    if (r.type === "MULTILEADER") {
      const built = mleaderDimensions(
        r,
        nextId,
        layerOf(str(r, 8, DEFAULT_LAYER_ID)),
        { ...planeOf(r), ...elevationOf(r) },
        (h) => dimStyleTable.refName(342, h),
        (n) => dimStyleLosses.set(n, (dimStyleLosses.get(n) ?? 0) + 1),
        (h) => textStyleTable.styles.get(dimStyleTable.refName(340, h).toLowerCase())?.id,
      );
      // Block content is a thing Draft's leader cannot carry, so it is REPORTED
      // as unsupported rather than dropped — §13.2's rule. An mleader that
      // produced nothing for any other reason is structurally broken.
      if (built.unsupported) noteUnsupported("MULTILEADER");
      else if (!built.entities.length) noteSkipped(DXF_SKIP_CAUSES.emptyMultileader);
      for (const e of built.entities)
        sink.push({ ...e, ...linetypeOf(r), ...inkOf(r), ...hiddenOf(r), ...transparencyOf(r), ...materialOf(r) });
      continue;
    }

    /**
     * ⚠⚠ **EVERY LAYOUT CARRIES A VIEWPORT THAT IS NOT ONE**, and importing it
     * would put a spurious window across the whole sheet, on top of the real
     * viewports. It is the paper space's own overall view — the drawing editor's
     * camera on that tab, recorded as a VIEWPORT record.
     *
     * ⚠⚠ **`id` DOES NOT IDENTIFY IT, and that is a measurement rather than a
     * reading of the specification.** Three of the five real layouts carry
     * `id`:1 `status`:1 for it — and BOTH records in `basement_v1.dxf`'s `24x36`
     * carry `id`:0 `status`:0, where an id test imports it as a real viewport.
     * The `90` flags fail the same way (819232 on two of them, and 557088 on the
     * third, which is also what the genuine viewports carry).
     *
     * ⚠ **The only discriminator that held on all five is GEOMETRIC**: this
     * record's view centre equals its PAPER centre and its view height equals its
     * paper height — a window looking at itself, at a paper scale of exactly
     * 1.000000, where the real ones measure 0.004057, 0.020833 and 0.020349.
     *
     * ⚠ Dropped SILENTLY and on purpose, counted as neither unsupported nor
     * skipped. §13.2's rule is that LOSS is reported, and nothing is lost: this
     * is a record of where a tab was scrolled to, which Draft does not store any
     * more than it stores the sheet's plot margins.
     */
    if (r.type === "VIEWPORT" && paperSpaceOwnView(r)) continue;
    /**
     * §9. ⛔ **Group 331 is the viewport's frozen layers**, R2000 and later.
     * Read AFTER the pseudo-viewport skip above deliberately: that record is a
     * scroll position rather than a window, and counting its layers would report
     * a freeze no drafter set.
     *
     * ⚠ A 331 naming something that is not in the LAYER table resolves to
     * nothing and is skipped — the same rule the DWG path applies to its null
     * handles, and for the same reason: *a count of handles is not a count of
     * layers.*
     */
    if (r.type === "VIEWPORT") {
      for (const h of r.codes.get(331) ?? []) {
        const id = layerByHandle.get(String(h).trim().toUpperCase());
        if (id !== undefined) vpFrozenLayers.add(id);
      }
    }

    if (r.type === "VERTEX" || r.type === "SEQEND") continue;
    // A stray ATTRIB outside an INSERT's run: the run below consumes the ones
    // that belong to a reference, so anything reaching here has no INSERT to
    // belong to. It is not "an entity type Draft lacks" — Draft has attributes —
    // so it is counted as broken rather than reported as unsupported.
    if (r.type === "ATTRIB") {
      noteSkipped(DXF_SKIP_CAUSES.strayAttribute);
      continue;
    }

    const entity = toEntity(r, nextId, layerOf, (h) => imageDefs.get(h), () => dimensionsApproximated++, dimStyleOf, (name) =>
      textStyleTable.styles.get(name.toLowerCase())?.id, () => polylineWidthsVarying++);
    // ⚠ `undefined` is "Draft cannot represent this"; `null` is "this record is
    // broken". See `toEntity`. Reporting a malformed record as an unsupported
    // TYPE is what made this repo's own DXF priority table wrong four times.
    if (entity === undefined) {
      if (r.type) noteUnsupported(r.type);
      continue;
    }
    if (entity === null) {
      noteSkipped(DXF_SKIP_CAUSES.brokenRecord);
      continue;
    }

    // ⚠ **An INSERT's ATTRIB run, which is where a reference's VALUES live**
    // (§7.4). Group 66 announces it, but the run is read whether or not the flag
    // is set: writers disagree about 66 and a value that reached the file must
    // not be lost to a missing flag. Consumed exactly as POLYLINE's VERTEX run
    // above is, and for the same reason — the records belong to the one before
    // them, and a missing SEQEND must not swallow the rest of the file.
    if (entity.type === "blockref") {
      /**
       * ⚠⚠ **KEYED BY PLACEHOLDER, NOT BY TAG** — see `attributeValueOf`. A
       * title block declares several ATTDEFs under one tag, and keying by tag
       * gave every revision row the first row's text.
       *
       * ⚠ The run was ALREADY positional; it simply threw the position away on
       * the next line. The definition is reached by name, because a block's id
       * is its name here (`blocks.push({ id: blockName, ... })`).
       *
       * ⚠⚠ Position is CHECKED against the tag rather than trusted, so a file
       * whose ATTRIBs do not follow its ATTDEFs falls back to the tag keying
       * that shipped before rather than attaching a value to the wrong
       * placeholder. In `basement_v1.dxf` the two agree exactly, 43/43 and
       * 23/23.
       */
      const run: [string, string][] = [];
      let j = i + 1;
      for (; j < all.length && all[j].type === "ATTRIB"; j++) {
        const tag = str(all[j], 2);
        if (!tag) continue;
        // ⚠ A multi-line value is MTEXT markup; Draft's value is its words (`dxfRecordText`).
        const value = dxfRecordText(all[j]!);
        run.push([tag, value.multiline ? parseMText(value.raw).content : value.raw]);
      }
      if (j > i + 1) {
        i = all[j]?.type === "SEQEND" ? j : j - 1;
        if (run.length) {
          // Tag-keyed for now, and re-keyed by `keyAttributesByPlaceholder`
          // below once every BLOCK has been read. See its note for why it
          // cannot be done here.
          const values: Record<string, string> = {};
          for (const [tag, content] of run) {
            if (!Object.prototype.hasOwnProperty.call(values, tag)) values[tag] = content;
          }
          const pushed = {
            ...entity,
            ...linetypeOf(r),
            ...inkOf(r),
            ...hiddenOf(r),
            ...transparencyOf(r),
            ...materialOf(r),
            attributes: values,
          };
          sink.push(pushed);
          pendingRuns.push({ ref: pushed, definitionId: entity.definitionId, run });
          continue;
        }
      }
    }
    sink.push({ ...entity, ...linetypeOf(r), ...inkOf(r), ...hiddenOf(r), ...transparencyOf(r), ...materialOf(r) });
  }
  // ⚠ A file ending on a 3DFACE (no ENDSEC, no EOF) still places its run.
  flushFaces();

  /**
   * Re-key each reference's attribute values by PLACEHOLDER now that every
   * BLOCK has been read.
   *
   * ⚠ Position is CHECKED against the tag rather than trusted: the Nth ATTRIB
   * is the Nth ATTDEF in every INSERT of `basement_v1.dxf` — 43/43 and 23/23,
   * verified — but a file that disagrees keeps the tag keying that shipped
   * before rather than attaching a value to the wrong placeholder.
   */
  for (const pending of pendingRuns) {
    const def = blocks.find((b) => b.id === pending.definitionId);
    if (!def) continue;
    const placeholders = def.entities.filter(
      (e): e is Extract<Entity, { type: "text" }> => e.type === "text" && !!e.tag,
    );
    if (!placeholders.length) continue;
    const values: Record<string, string> = {};
    pending.run.forEach(([tag, content], slot) => {
      const placeholder = placeholders[slot];
      if (placeholder && placeholder.tag === tag) values[placeholder.id] = content;
      else if (!Object.prototype.hasOwnProperty.call(values, tag)) values[tag] = content;
    });
    pending.ref.attributes = values;
  }

  // Layer 0 must exist: entities naming a layer that is missing render through
  // the fallback, but the drawing itself needs at least one layer to be valid.
  layerOf(DEFAULT_LAYER_ID);

  /**
   * §6.11's DRAW ORDER, applied last — see `sortTables` for what it is and for
   * the measurement that justified building it.
   *
   * ⚠ **After everything is built**, because a table names entities by DXF
   * handle and the spans above are only complete once the walk has finished.
   */
  let groupMembershipsDropped = 0;
  const unnamedGroups: string[] = [];
  {
    // Block record handle → the entity array that block record's geometry
    // landed in. `*Model_Space` is the model; a `*Paper_Space*` is a SHEET;
    // anything else is a block definition.
    const blockRecordName = new Map<string, string>();
    for (const r of all) {
      if (r.type !== "BLOCK_RECORD") continue;
      const h = str(r, 5).toUpperCase();
      const n = str(r, 2);
      if (h && n) blockRecordName.set(h, n);
    }
    const spaceOf = (ownerHandle: string): Entity[] | undefined => {
      const name = blockRecordName.get(ownerHandle);
      if (!name) return undefined;
      if (/^\*model_space$/i.test(name)) return entities;
      const sheet = sheetOfBlock.get(name.toUpperCase());
      if (sheet) return sheet.entities;
      const block = blocks.find((b) => b.name.toUpperCase() === name.toUpperCase());
      return block?.entities;
    };

    // Close each marker's span: the entities a record produced run from its
    // `start` to the next marker on the SAME sink, or to that sink's end.
    const nextStart = new Map<Entity[], number>();
    const spans: { handle: string; sink: Entity[]; entities: Entity[] }[] = [];
    for (let k = provenance.length - 1; k >= 0; k--) {
      const m = provenance[k];
      const end = nextStart.get(m.sink) ?? m.sink.length;
      spans.push({ handle: m.handle, sink: m.sink, entities: m.sink.slice(m.start, end) });
      nextStart.set(m.sink, m.start);
    }
    spans.reverse();

    for (const table of sortTables(all)) {
      const space = spaceOf(table.owner);
      if (!space) continue;
      applySortTable(
        spans.filter((sp) => sp.sink === space).map((sp) => ({ handle: sp.handle, entities: sp.entities })),
        table.keys,
      );
    }

    /**
     * §7.7's groups onto their members — `dxfGroupTable`. After the walk and
     * for the sort table's reason: a GROUP names its members by HANDLE, from
     * the OBJECTS section at the end of the file, and the spans above are what
     * turns a handle into the entities its record built (several, for an
     * MLEADER; all of them join).
     *
     * ⚠ **Top-level spaces only** — the model and the sheets. Geometry inside a
     * block definition is in no group (§7.7: a group inside a definition is a
     * group nothing can pick), so a handle landing in a definition is passed by.
     *
     * ⚠ An object already in a group stays there (§7.7's at-most-one), and is
     * COUNTED once however many further groups name it.
     */
    const topLevel = new Set<Entity[]>([entities, ...layouts.map((l) => l.entities)]);
    const builtBy = new Map<string, Entity[]>();
    for (const sp of spans) if (sp.handle && topLevel.has(sp.sink)) builtBy.set(sp.handle, sp.entities);
    const doubled = new Set<Entity>();
    for (const g of dxfGroupTable(all)) {
      if (g.unnamed) unnamedGroups.push(g.name);
      for (const h of g.members) {
        for (const e of builtBy.get(h) ?? []) {
          if (e.group === undefined) e.group = g.name;
          else if (groupKey(e.group) !== groupKey(g.name)) doubled.add(e);
        }
      }
    }
    groupMembershipsDropped = doubled.size;
  }

  /**
   * ⚠ Which definitions are actually REACHED, counted from the built entities
   * rather than from the records — `hiddenCount`'s reason one field down, and
   * the reason a record that produced nothing cannot inflate a report.
   *
   * ⚠⚠ Blocks and layouts included: an image inside a title block is placed by
   * every INSERT of it, and a definition reported as unused because the file
   * only ever places it indirectly would drop the picture on every sheet.
   */
  const usedImageDefs = new Set(
    [
      ...entities,
      ...blocks.flatMap((b) => b.entities),
      ...layouts.flatMap((l) => l.entities),
    ]
      .filter((e) => e.type === "image")
      .map((e) => (e as unknown as { definitionId: string }).definitionId),
  );

  // ⚠ A separate pass over the records rather than a side effect inside
  // `toEntity`, which returns one entity and has nowhere to put a drawing-wide
  // fact. `all` is every record in the file, so hatches inside BLOCK definitions
  // define patterns here too — they are as much the drawing's as any other.
  const { patterns: definedPatterns } = collectImportedPatterns(
    all
      .filter((r) => r.type === "HATCH" && num(r, 70) !== 1)
      .map((r) => ({
        name: str(r, 2, ""),
        pairs: r.pairs,
        // ⚠ Degrees here, NOT the radians `patternAngle` is stored in: group 52
        // is what the converter takes, and converting twice is the error this
        // comment exists to stop.
        patternAngleDeg: num(r, 52),
        patternScale: num(r, 41, 1) || 1,
      }))
      // ⚠ A hatch with no group 2 would otherwise be stored under the empty
      // name. The `SOLID` check beside it is belt-and-braces with the group-70
      // filter above: a solid fill carries no definition block, so the converter
      // refuses it on its own, and mutating the 70 filter away changes no test
      // on this corpus. Kept for a malformed file that sets the flag AND writes
      // a definition — which nothing to hand does, so nothing covers it.
      .filter((h) => h.name !== "" && h.name.toUpperCase() !== "SOLID"),
  );

  return {
    entities,
    layers: [...layers.values()],
    blocks,
    // ⚠ A sheet that turned out to hold nothing is still a sheet: a drafter's
    // empty 24 × 36 is a fact about the drawing, and dropping it would make the
    // import quietly disagree with the file about how many sheets there are.
    layouts,
    unknownPatterns: hatchPatternsDraftLacks(entities, blocks, layouts, definedPatterns),
    patterns: definedPatterns,
    unsupported,
    skipped: [...skippedCauses.values()].reduce((a, b) => a + b, 0),
    skippedCauses,
    approximated,
    dimensionsApproximated,
    polylineWidthsVarying,
    dimStyles: [...dimStyleTable.styles.values()],
    textStyles: [...textStyleTable.styles.values()],
    textStyleLosses: textStyleTable.lost,
    fontSubstitutions: textStyleTable.substitutions,
    dimStyleLosses,
    colorIndexed,
    /**
     * ⚠ Counted from the BUILT entities rather than from the records, so a
     * record that produced no entity cannot inflate it — the same reason
     * `attributesCollapsed` is counted where the destination is decided.
     */
    hiddenCount: [
      ...entities,
      ...blocks.flatMap((b) => b.entities),
      ...layouts.flatMap((l) => l.entities),
    ].filter((e) => (e as { hidden?: boolean }).hidden === true).length,
    mtextFormatting,
    /**
     * ⚠⚠ **Counted from the BUILT layers and entities, not from the LTYPE
     * table**, for the reason `hiddenCount` gives two fields up and one this
     * file has met before: a drawing can DEFINE 47 linetypes and USE 13, and
     * the 34 nobody names lose nothing by not being imported. *A loss is
     * reported where it is observable.*
     *
     * ⚠ And counted over `blocks` and `layouts` as well as model space —
     * **model space is not the drawing.** The corpus's five drawing-local
     * linetypes are all named by layers an xref brought in.
     */
    ...(() => {
      const all = undefinedLinetypesUsed([...layers.values()], [
        ...entities,
        ...blocks.flatMap((b) => b.entities),
        ...layouts.flatMap((l) => l.entities),
      ] as { linetype?: string }[]);
      /**
       * ⚠ Split on the LTYPE table's group 74. A name that is used but has no
       * definition in this file at all counts as SIMPLE rather than complex —
       * it is the weaker claim, and claiming "contains text" about a record we
       * never saw would be inventing.
       */
      const complex = all.filter((n) => ltypeComplex.get(n) === true);
      return {
        viewportFrozenLayers: vpFrozenLayers.size,
        linetypeUndefined: all.length - complex.length,
        linetypeComplex: complex.length,
      };
    })(),
    /**
     * ⚠ Counted from the records, not from built entities: a SPATIAL_FILTER
     * builds nothing, which is exactly why it was invisible.
     */
    clippedReferences: all.filter((r) => r.type === "SPATIAL_FILTER").length,
    // ⚠ Structurally zero — see the field's own comment. Not a placeholder.
    xrefModeAssumed: 0,
    meshes,
    solids,
    annotative,
    blockVisibilityStates,
    /**
     * ⚠⚠ **Only the definitions a placement actually NAMES.** A DXF keeps an
     * `IMAGEDEF` alive for as long as anything references it, and files carry
     * definitions whose last placement was deleted. Importing those would put
     * rows in the drawing that nothing points at — and, worse, would report an
     * unreadable TIFF that **is not in the drawing**, sending a drafter to
     * convert a file they are not using.
     */
    materials: materialTable.materials,
    materialLosses: materialTable.losses,
    imageDefs: [...imageDefs.values()].filter((d) => usedImageDefs.has(d.id)),
    imageFormatUnsupported: [...imageDefs.values()]
      .filter((d) => usedImageDefs.has(d.id))
      .filter((d) => !DISPLAYABLE_IMAGE_FORMATS.has(extensionOf(d.path)))
      .map((d) => imageBaseName(d.path)),
    groupMembershipsDropped,
    unnamedGroups,
  };
}
