import { DwgBitWriter } from "./convert/dwgBitWriter";
import { DWG_LINEWEIGHT_BYLAYER } from "./convert/dwg";
import { BY_BLOCK_TRANSPARENCY_WORD } from "../engine/color/transparency";
import { insUnitsCode, type BaseUnit, type UnitSettings } from "../engine/units/units";
import { dwgObjectCrcBytes } from "./convert/dwgObjectCrc";
import { writeDwgClasses } from "./convert/dwgClassesWriter";
import { writeDwgFile, type DwgFileSection } from "./convert/dwgContainer";
import {
  DWG_TYPE_ARC,
  DWG_TYPE_CIRCLE,
  DWG_TYPE_LINE,
  writeDwgArc,
  writeDwgCircle,
  writeDwgCommon,
  writeDwgLine,
  type DwgWriteCommon,
} from "./convert/dwgEntityWriter";
import {
  DWG_TYPE_INSERT,
  DWG_TYPE_LWPOLYLINE,
  DWG_TYPE_POINT,
  DWG_TYPE_TEXT,
  writeDwgInsert,
  writeDwgLwPolyline,
  writeDwgPoint,
  writeDwgText,
  type DwgWriteText,
} from "./convert/dwgEntityWriter2";
import {
  DWG_TYPE_MTEXT,
  DWG_TYPE_SPLINE,
  dwgMTextStrings,
  writeDwgMText,
  writeDwgSpline,
  type DwgWriteMText,
  type DwgWriteSpline,
} from "./convert/dwgEntityWriter3";
import {
  DWG_TYPE_HATCH,
  dwgHatchStrings,
  writeDwgHatch,
  type DwgWriteHatch,
  type DwgWriteHatchDefinitionLine,
  type DwgWriteHatchGradient,
  type DwgWriteHatchPath,
} from "./convert/dwgEntityWriter4";
import {
  DWG_TYPE_ATTDEF,
  DWG_TYPE_ATTRIB,
  DWG_TYPE_ELLIPSE,
  DWG_TYPE_SEQEND,
  dwgAttributeStrings,
  writeDwgAttribute,
  writeDwgEllipse,
  writeDwgSeqend,
} from "./convert/dwgEntityWriter5";
import { DWG_TYPE_SOLID, writeDwgSolid } from "./convert/dwgEntityWriter5";
import {
  dwgDimensionStrings,
  writeDwgDimension,
  type DwgWriteDimension,
  type DwgWriteDimensionBody,
} from "./convert/dwgEntityWriter4";
import {
  ARROW_BLOCKS,
  DWG_DEFPOINTS,
  DWG_DIMENSION_FLAGS1,
  DWG_STANDARD_DIMSTYLE,
  arrowBlockParts,
  arrowBlocksUsed,
  dimOverrideVars,
  type BlockArrow,
  type DimOverrideVar,
  dwgDimStyleValues,
  dwgDimensionRecord,
  dwgDimensionTextAnchor,
  dwgDimensionType,
  dwgLineweightIndex,
} from "./dwgExportDimensions";
import { dimensionPicture, type DimensionPicture } from "../engine/export/dimensionPicture";
import { isAssociative, type DimensionEntityFields } from "../engine/scene/dimension";
import { writeDwgDimStyle } from "./dwgObjectWriters";
import { DEFAULT_UNITS } from "../engine/units/units";
import type { DwgWriteEed } from "./convert/dwgEntityWriter";
import {
  DWG_REF_HARD_OWNER,
  DWG_REF_HARD_POINTER,
  DWG_REF_SOFT_OWNER,
  DWG_REF_SOFT_POINTER,
  dwgEntityHandleRun,
  dwgHandleRefTo,
  type DwgHandleRef,
} from "./convert/dwgHandleWriter";
import { writeDwgHeaderSection } from "./convert/dwgHeaderSection";
import { writeDwgObjectMap } from "./convert/dwgObjectMapWriter";
import {
  writeDwgAppInfoSection,
  writeDwgAuxHeaderSection,
  writeDwgObjFreeSpaceSection,
  writeDwgRevHistorySection,
  writeDwgSummaryInfoSection,
  writeDwgTemplateSection,
  type DwgJulianDate,
} from "./convert/dwgSmallSections";
import { dwgBitRun, type DwgBitRun } from "./convert/dwgStringStream";
import {
  DWG_LAYER_LINEWEIGHT_DEFAULT,
  DWG_TYPE_BLOCK_CONTROL,
  DWG_TYPE_LAYER_CONTROL,
  DWG_TYPE_LTYPE_CONTROL,
  DWG_TYPE_STYLE_CONTROL,
  writeDwgBlockHeader,
  writeDwgLayer,
  writeDwgLtype,
  writeDwgStyle,
  writeDwgTableControl,
  type DwgWriteHandleRef,
  type DwgWriteTableHead,
} from "./convert/dwgTableObjects";
import {
  DWG_OBJECTS_SECTION_PROLOGUE,
  DWG_TYPE_APPID_CONTROL,
  DWG_TYPE_DIMSTYLE_CONTROL,
  DWG_TYPE_UCS_CONTROL,
  DWG_TYPE_VIEW_CONTROL,
  DWG_TYPE_VPORT_CONTROL,
  dwgAssembleEntity,
  dwgJoin,
  writeDwgAppId,
  writeDwgBlockEntity,
  writeDwgControl,
  writeDwgDictionary,
  writeDwgEndBlkEntity,
  writeDwgMaterial,
  writeDwgPlaceholder,
  writeDwgXRecord,
  type DwgWriteDictionaryEntry,
} from "./dwgObjectWriters";
import { dwgExportHeaderSection } from "./dwgExportHeader";
import { bulgeToArc } from "../engine/geometry/arc";
import { bsplineRefusal } from "../engine/geometry/bspline";
import { isFullEllipse } from "../engine/geometry/ellipse";
import { splineSpans } from "../engine/geometry/spline";
import { resolvePattern } from "../engine/hatch/resolve";
import { boundaryPathFlags, type Loop } from "../engine/hatch/clip";
import { patternLinesToDxf } from "./dxfHatchPattern";
import { entityTypeName } from "../i18n/entityTypeName";
import { t, tPlural } from "../i18n/t";
import { materialLossList, type MaterialLoss } from "./acadMaterial";
import {
  DWG_MATERIAL_CLASS,
  DWG_TILE_ITEMS,
  DWG_TILE_NAME,
  dwgDictionaryOrder,
  planDwgMaterials,
  type DwgMaterialEntry,
} from "./dwgExportMaterials";
import type { EntityType } from "../engine/scene/entity";
import { DWG_TYPE_VIEWPORT, writeDwgLayout, writeDwgViewport } from "./dwgObjectWriters";
import { dwgViewportTail, type DwgViewportBody } from "./dwgLayout";
import {
  DWG_MODEL_LAYOUT_BODY,
  DWG_VIEWPORT_REFS,
  dwgLayoutName,
  dwgPaperViewBody,
  dwgSheetLayoutBody,
  dwgSheetsToWrite,
  dwgViewportBody,
  dwgViewportRefusal,
} from "./dwgExportLayouts";
import {
  DWG_PFACE_VERTEX_FLAGS,
  DWG_TYPE_PFACE_FACE,
  DWG_TYPE_PFACE_VERTEX,
  DWG_TYPE_POLYFACE,
  dwgPolyfaceOf,
  writeDwgPfaceFaceBody,
  writeDwgPfaceVertexBody,
  writeDwgPolyfaceBody,
} from "./dwgPolyface";
import { solidFacesOf, type SolidEntity, type ViewportEntity } from "../engine/scene/entity";
import { toAci } from "../engine/export/dxfColor";
import { mtextAttachment, mtextContent, mtextRunDropsEmphasis, transparencyWordOf } from "../engine/export/dxf";
import { primaryFamily } from "../engine/export/fontFamily";
import { hasRuns, type TextRun } from "../engine/scene/textRuns";
import { LINE_SPACING, effectiveTextStyle, estimateTextWidth, type TextStyle } from "../engine/scene/textStyle";
import { DEFAULT_LAYER_ID, DEFAULT_LINEWEIGHT, layerState, type Layer } from "../engine/scene/layer";
import {
  BY_BACKGROUND,
  bsplineOf,
  ellipseOf,
  entityBounds,
  isOnWorldPlane,
  splineOf,
  type BlockRefEntity,
  type EllipseEntity,
  type Entity,
  type FitPointSpline,
  type HatchEntity,
  type SplineEntity,
  type TextEntity,
} from "../engine/scene/entity";
import type { Drawing } from "../engine/scene/drawing";
import { groupNames } from "../engine/scene/group";
import { resolveDimStyle, type DimStyle } from "../engine/scene/dimStyle";
import { blockScale } from "../engine/scene/block";
import { attributeValueOf, blockRefBounds, refMatrix, transformEntityParts } from "../engine/scene/blockGeometry";
import { componentContents } from "../engine/scene/component";
import { componentRecords } from "../engine/export/componentRecords";

/**
 * **DWG EXPORT — `AC1032` / R2018.** The door `src/io/convert/` never had.
 *
 * ## ⛔⛔ WHAT THIS CLOSES, AND WHAT IT DOES NOT
 *
 * Seven thousand six hundred lines of DWG writer are committed under
 * `src/io/convert/`, every piece of it checked byte for byte against real
 * drawings — and **nothing outside that directory called any of it**.
 * There was no `exportDwg`, no save format and no command; a drafter could not
 * produce a DWG at all. This is the function that can.
 *
 * ## ⛔⛔⛔ THE ORACLE, AND WHAT IT IS NOT EVIDENCE OF
 *
 * `dwgExport.test.ts` writes a drawing, reads it back with `importDwg` —
 * Draft's own reader — and compares entity by entity. **THAT IS DRAFT AGREEING
 * WITH DRAFT.** A reader and a writer in one repository are wrong together for
 * free, and this file's every layer below is where that risk was actually paid
 * down: the tables, the entity records, the object map, the container and the
 * header are each compared against the reference application's own bytes
 * elsewhere. **Whether the reference application opens what this produces is
 * settled by opening it there and by nothing here.**
 *
 * ## THE HANDLE SCHEME, WHICH IS LOAD-BEARING
 *
 * ⚠⚠ Every object needs a handle, every reference is a handle, and §23.1's
 * object map rows are handle-ordered DELTAS — so a handle scheme that is merely
 * self-consistent still produces a file whose map does not decode. The scheme
 * here is **measured off `Amalagtive_template.dwt`**, an AC1032 drawing template,
 * and it is the reference application's own: the nine control objects take 1,
 * 2, 3, 5, 6, 7, 8, 9 and 10 — **4 is skipped, in the template and here** — the
 * Named Object Dictionary is 12, and the fixed records follow in the order
 * {@link FIXED} lists. Everything after them is allocated in ascending order,
 * which is what §23.1 requires: *"handles in the object map are always in
 * increasing order"*, and it is what lets the delta be unsigned.
 *
 * ## WHAT GOES OUT
 *
 * | Draft | DWG | |
 * |---|---|---|
 * | every layer | LAYER | name, colour, frozen, locked, plot, linetype |
 * | `line` | LINE | §20.4.21 |
 * | `circle` | CIRCLE | §20.4.20 |
 * | `arc` | ARC | §20.4.18 |
 * | `point` | POINT | §20.4.31 |
 * | `polyline` | LWPOLYLINE | §20.4.85 — its arcs (bulges) and its constant width kept, one object (fix/094) |
 * | `text` anchored `top`, `middle` or `bottom` | MTEXT | §20.4.46 — lines, wrap width and inline formatting kept |
 * | `text` anchored on its `baseline` | TEXT, one per line | §20.4.3 — see {@link emitText} for why the split |
 * | `text` with a `tag` — §7.4's placeholder | ATTDEF | §20.4.5 — default, tag (the prompt too), any alignment, the four modes; in a definition or in model space |
 * | a `blockref`'s value for each non-constant placeholder | ATTRIB, then a SEQEND | §20.4.4 and §20.4.8 — the placeholder placed by the reference, carrying this reference's value; the INSERT's owned list names them |
 * | every text style | STYLE | name, fixed height, width factor, oblique; the typeface in `ACAD` xdata |
 * | every block definition | BLOCK_HEADER, BLOCK, its contents, ENDBLK | §20.4.52, §20.4.6, §20.4.7 — name, base point, owned list, insert list; the contents through the SAME emit functions as model space |
 * | `blockref` | INSERT | §20.4.9 — insertion, per-axis scale, rotation, layer; nested ones inside their definition |
 * | a §17.6 component | one BLOCK_HEADER per parameter set in use | its CURRENT geometry, `componentRecords.ts`'s pre-pass shared with DXF — counted, `components` |
 * | every object's `hidden` | §20.4.1's invisibility `BS`, 1 | the spelling of 2,289 real entities — see {@link commonOf} |
 * | every object's own `transparency` | §2.11's `ENC`, flag `0x2000` | the same word as DXF's group 440, ByBlock included |
 * | `ellipse`, closed or an arc | ELLIPSE | §20.4.39 — centre, axis vector, ratio and the two parameters, copied; see {@link ellipseSweep} |
 * | `spline` with `nurbs` | SPLINE | §20.4.40 — degree, knots, control points, weights: the file's curve returned to it |
 * | `spline` through fit points | SPLINE, control points | the EXACT curve Draft draws, its Bézier spans in B-spline form — counted, `splineFitPoints`; see {@link dwgSplineOf} |
 * | `hatch` | HATCH | §20.4.75 — loops as line boundary paths, islands, island style, pattern name, angle, scale and resolved lines, SOLID; see `emitHatch` |
 * | `dimension`, linear | DIMENSION, and its `*D` block | §20.4.24 — measured points, line, measurement, text override; the block holds the picture Draft draws, `dimensionPicture.ts`'s, and three POINTs on DEFPOINTS; see `emitDimension` |
 * | `dimension`, aligned, angular, radial, diameter, ordinate | DIMENSION, and its `*D` block | §20.4.25, §20.4.26, §20.4.28, §20.4.29, §20.4.23 — each point's slot in `dwgDimensionRecord`; ⚠ no real record of any of the five, see there |
 * | every dimension style | DIMSTYLE | §20.4.68 — see `dwgDimStyleValues`; the current one is also the header's `DIMSTYLE` and `DIM*` |
 * | §9's sheets, when one holds anything | a LAYOUT each and `Model`'s, a `*Paper_Space` each, what is on it | §20.4.84 — every field the reference application's own; see `dwgExportLayouts.ts` and `docs/formats/DWG_WRITER_GAPS.md` item 13 |
 * | `viewport`, on a sheet | VIEWPORT, after the sheet's own view | §20.4.38 — centre, size, view centre, view height, lock, on; a clipped, 3D or overridden one refused |
 * | `solid` | POLYLINE (PFACE), its VERTEXes and SEQEND | §20.4.33 — the faces Draft draws, NOT a 3DSOLID; see `emitSolid`, `dwgPolyface.ts` and item 14 |
 *
 * ## ⚠⚠ ELLIPSE, SPLINE AND HATCH — what is written, and what is decided not to be (2026-09-23)
 *
 * Every field choice is the corpus's own spelling — all 8 ELLIPSEs, 11,879
 * SPLINEs and 185 HATCHes in the 21 drawings, decoded verbatim before the
 * writer was wired; the numbers are at each field. Per feature:
 *
 * | feature | | why |
 * |---|---|---|
 * | an ellipse or elliptical arc | **written** | Draft's §5.6 model IS §20.4.39's; nothing is converted. ⚠ A closed one goes out 0 to 2π, which no real file shows — all 8 are arcs |
 * | a control-point spline | **written**, rational when a weight is not 1 | ⚠ the weight's `D` letter is unwitnessed — 0 of 11,879 real splines are rational |
 * | a spline drawn through points | **written as the curve Draft draws**, in control points | exact; its fit points stop being what edits it — `splineFitPoints` |
 * | a spline with no curve, or one §20.4.40 cannot hold | **not written** | `splineInvalid` |
 * | a hatch's loops and islands | **written** as line boundary paths | exact; a polyline path would need a pixel size no Draft value supplies |
 * | its pattern — library, drawing-defined, SOLID | **written** — name, angle, scale, the resolved lines through the hatch's ORIGIN; *custom* when the drawing defines it | its lines are in the record, so a pattern the recipient lacks still draws |
 * | a pattern nobody defines | **written SOLID**, as Draft draws it | `hatchPatternMissing` |
 * | associativity | **written non-associative** | `hatchAssociative` — see `emitHatch` |
 * | a solid fill's own colour | **not written** | `hatchSolidColor` |
 * | a mask (§7.6a) | **not written** | `hatchMask` — the DWG's is a WIPEOUT |
 * | a hatch enclosing nothing | **not written** | `hatchEmpty` — it drew nothing in Draft either |
 * | a gradient fill | **not applicable** | Draft has none |
 *
 * ## ⚠⚠ DIMENSIONS — what is written, and what is decided not to be (2026-09-23)
 *
 * Every field choice is the corpus's own spelling — all 94 DIMSTYLEs and 124
 * DIMENSIONs in the 21 drawings, and every one of their `*D` blocks, decoded
 * before the writer was wired; the numbers are at `emitDimension`,
 * `emitDimensionPicture`, `dimensionBytes` and in `dwgExportDimensions.ts`.
 * `readDwgDimStyle` is new with it, and re-encodes all 94 real DIMSTYLEs bit
 * for bit. Per feature:
 *
 * | feature | | why |
 * |---|---|---|
 * | a linear dimension, horizontal or vertical | **written** — DIMENSION, `*D` block, DEFPOINTS | the corpus's 124 are all §20.4.24; every field is theirs |
 * | aligned, angular (3-point), radius, diameter, ordinate — since 2026-10-02 | **written**, the same three parts | ⚠ no real record of any — §20.4.23–§20.4.29, ACadSharp's order and ezdxf's points; see `dwgDimensionRecord`, and `docs/formats/DWG_WRITER_GAPS.md` item 11's checklist |
 * | one of those Draft draws nothing for | **not written** | `dimensionEmpty` |
 * | an ordinate on the negative side of its datum | **written unsigned**, the picture signed | `dimensionOrdinateSign` |
 * | its picture | **written as Draft draws it** — LINEs, SOLID or LINE arrowheads, one MTEXT | the list the DXF draws from too, so the two cannot differ |
 * | its text override | **written** as MTEXT markup, `<>` kept | the corpus's `<> ROUGH OPENING\PV.I.F.` spelling |
 * | its style | **written**, every Draft style as a DIMSTYLE | lengths, placement, colours, weights, prefix and suffix, the number format |
 * | arc length, jogged radius, leader, centre mark, centreline | **not written** | `dimensionKind` — two are class-based records, three are not DIMENSIONs; see `dwgDimensionType` |
 * | associativity | **written non-associative** | `dimensionAssociative` — the DWG's is a class-based DIMASSOC object |
 * | a dimension's own overrides | in the picture AND, since 0.6.7, as `DSTYLE` EED — what needs an arrowhead BLOCK or has no variable only in the picture | `dimensionOverrides` |
 * | a mask, annotative scale | **in the picture, not the record** | `dimensionBackground`, `dimensionAnnotative` |
 * | a style's arrowheads other than closed filled, and its leaders' | **written** — a tick is `DIMTSZ`; every other kind, and every leader's, names the reference application's arrowhead BLOCK (`_OPEN`, `_DOT`, `_NONE`, `_ARCHTICK`), which is written (since fix/092) | see `arrowBlocks` in "2c" |
 * | a style's angular text direction, sub-styles, an unlisted lineweight | **not written** | `dimStyleTextDirection`, `dimStyleSubStyles`, `dimStyleLineweight` |
 * | the extension dictionary and `AcadAnnotative` xdata every real one carries | **not written** | header item 10 |
 *
 * ## ⚠⚠ ATTRIBUTES — what is written, and what is decided not to be (2026-09-23)
 *
 * Every field choice is the corpus's own spelling — all 507 ATTRIBs, 363
 * ATTDEFs, 65 attributed INSERTs and their SEQENDs, and 327 BLOCK_HEADERs in
 * the 21 drawings, decoded before the writer was wired; the numbers are at
 * `attributeBytes` and `emitAttributes`. Per feature:
 *
 * | feature | | why |
 * |---|---|---|
 * | a placeholder — tag, default, style, height, rotation, alignment | **written**, an ATTDEF | Draft's §7.4 placeholder IS a text with a tag; the tag doubles as the prompt, `dxf.ts`'s rule |
 * | a reference's values | **written**, one ATTRIB per non-constant placeholder, then a SEQEND | each ATTRIB is the placeholder placed by the reference — where Draft draws it — carrying the reference's value or the default |
 * | invisible, verify, preset | **written** as §20.4.4's flags 1, 4, 8 | ⚠ 0 of 870 real attributes set a mode; on the checklist |
 * | constant | **written** as flag 2 on the ATTDEF, and **no ATTRIB** | a constant ATTDEF is drawn in every reference — INFERRED, unwitnessed |
 * | a justified placeholder's insertion point | **estimated** — header item 8 | the ALIGNMENT point carries the exact anchor, as on all 829 real justified attributes |
 * | a value or default of several lines | **first line**, counted | `attributeLines` — §20.4.4's multi-line form embeds an MTEXT, 0 of 870 real ones |
 * | runs, a wrap width, fields, a mask on a placeholder | **as a TEXT's** | counted on the ATTDEF: `textFormatting`, `textWrap`, `textFields`, `textBackground` |
 * | the extension dictionary every real attribute carries | **not written** | header item 9 |
 *
 * ## ⚠⚠ BLOCKS — what is written, and what is decided not to be (2026-09-23)
 *
 * Every field choice below is the corpus's own spelling — 120 non-anonymous
 * definitions and 557 INSERTs across the 21 drawings, measured field by field;
 * the numbers are at each field. Per feature:
 *
 * | feature | | why |
 * |---|---|---|
 * | plain definitions and INSERTs | **written** | position, per-axis scale, rotation, layer, base point |
 * | nesting, and non-uniform scale inside it | **written** | nesting is native — a nested INSERT is owned by its definition, so the transforms compose in the reader exactly as they do in Draft's model — and, since 2026-09-23, on Draft's screen too (see `insertBytes`) |
 * | a mirror (`-1, 1`) | **written** | code `00`, as 76 real INSERTs are |
 * | a §17.6 component | **written as its current geometry** — one definition per parameter set a reference uses | exact shape; the graph and parameters do not travel — counted, `components` |
 * | an imported anonymous block (`*U…`) | **written anonymous**, as `*U` with the bit set | how all 155 of the corpus's are stored |
 * | a name a DWG block cannot hold | **written, cleaned** — `_` for the character, unique | counted, `blockRenamed` |
 * | ATTDEF / ATTRIB | **written** (2026-09-23) | see the ATTRIBUTES table below |
 * | an XCLIP | **written unclipped** | the clip needs an extension dictionary and a SPATIAL_FILTER, neither produced here — counted, `blockClip` |
 * | an external reference | **not written, and not bound** | `writeDwgBlockHeader` refuses the xref branch; binding would freeze a live reference — counted per definition, `externalReference` |
 * | MINSERT | **not applicable** | Draft has no MINSERT; its associative ARRAY stays unsupported and is named by type |
 * | a layer-0 object in a block | **written as it is** | the DWG reads layer 0 inside a block through the reference's layer, and so does Draft since 2026-09-23 — nothing to count (it was `blockLayerZero`) |
 *
 * ⚠ An object's own colour, lineweight and linetype go out ByLayer, and its
 * `thickness`, `elevation` and tilted plane go out as the defaults — **each
 * counted when the drafter set one**: `entityColor`, `entityLineweight`,
 * `entityLinetype`, `entityThickness`, `entityPlane`.
 *
 * ⚠⚠ **Whether MTEXT CAN carry a text is decided by `dxf.ts`'s own
 * `mtextAttachment`**, so the two writers never disagree about that question.
 * MTEXT attaches by the top, middle or bottom of its BLOCK and has no way to
 * say *baseline*; TEXT has exactly that and cannot hold a second line. ⚠ They
 * differ on one case by design — see {@link emitText}: a one-line top/middle/
 * bottom text is MTEXT here and TEXT in a DXF.
 * What either cannot carry is counted — see `textWrap`, `textLines`,
 * `textFormatting`, `textFields`, `textBackground` and `attributeLines`.
 *
 * ⚠ A polyline with a bulge was **exploded into LINEs and ARCs and counted**
 * until fix/094, because nothing measured said how a real file spells a bulged
 * polyline's optional blocks. The twins now say it (see the `polyline` case),
 * and it goes out as one LWPOLYLINE with its arcs and width.
 *
 * ⚠⚠ **Everything else is REFUSED AND NAMED, not approximated.** A DWG that
 * silently loses a title block is worse than one that never claimed to have it,
 * and unlike a DXF nobody can open the result in Draft to check.
 *
 * ## ⚠⚠ WHAT THIS FILE HAD TO INVENT, IN ONE PLACE
 *
 * Every item here is something no measurement settled. They are collected so a
 * reader does not have to find them scattered through the code:
 *
 * 1. **An empty VIEW, UCS and VPORT table.** Every real drawing has an
 *    `*Active` VPORT and records this writer has no writer for. An empty
 *    control object is structurally sound and **no measured file has one.**
 *    ✅ The DIMSTYLE table is no longer one of them: every Draft dimension
 *    style is written since 2026-09-23, and the header's `DIMSTYLE` names the
 *    current one where it named nothing.
 * 2. **No LAYOUT objects and an empty layout dictionary — when no sheet holds
 *    anything.** §9's `DICT_LAYOUTS` points at a real dictionary with a `Model`
 *    layout in it in 21 of 21 drawings. ✅ **Since 2026-10-02 a drawing whose
 *    sheets hold anything writes them all, and `Model`'s** (`dwgSheetsToWrite`);
 *    one whose only sheet is the empty starting one is still written without.
 * 3. **No MLINESTYLE, no VISUALSTYLE, no SCALE, no TABLESTYLE.** The header's
 *    `CMLSTYLE` and `DICT_VISUALSTYLE` therefore name the null handle, which no
 *    real drawing does. ✅ **MATERIAL is written since 2026-10-02 (MAT-6)** when
 *    the drawing has materials — `ByLayer`, `ByBlock`, `Global` and every one
 *    of the drafter's that can go out whole, with `CMATERIAL` and
 *    `DICT_MATERIALS` naming them (`dwgExportMaterials.ts`). A drawing with an
 *    empty material table still writes none, and its `CMATERIAL` stays null.
 * 4. **An empty class list** — or, when materials are written, the one
 *    `MATERIAL` row. Legal by `writeDwgClasses`; the reference application's
 *    own drawings hold 262 or more classes and its re-saves of Draft's eight.
 * 5. **`AcDb:Preview`, `AcDb:AppInfoHistory`, `AcDb:FileDepList` and
 *    `AcDb:AcDsPrototype_1b` are not written at all.**
 * 6. The header's four unexplained trailing shorts — see `dwgExportHeader.ts`.
 * 7. ✅ **The DIMSTYLE CONTROL's trailing run — RESOLVED 2026-09-23.** It was
 *    written empty, where 21 of 21 drawings write four or one. It now lists
 *    every DIMSTYLE record in handle order, the form 18 of the 21 take; the
 *    three with the most history list a subset in an order nothing derives.
 * 8. **Three text numbers Draft does not have, estimated** — see
 *    {@link emitText}: an MTEXT's two undocumented extents, a centred or
 *    right-aligned TEXT's insertion point, and the MTEXT line-spacing factor
 *    that makes the reader's spacing Draft's `LINE_SPACING`. ⚠ The insertion
 *    point extends to ATTDEFs and ATTRIBs, which also take top, middle and
 *    bottom — see {@link dwgTextBody}.
 * 9. **No extension dictionary on an ATTRIB or ATTDEF**, where all 870 real
 *    ones carry one holding an `AcDbContextDataManager` — annotation-scale
 *    context this writer has no objects for. The reference application
 *    re-saved Draft's
 *    dictionary-less TEXT and MTEXT without adding one; whether it does the
 *    same for an attribute is on the checklist.
 * 10. **No extension dictionary and no `AcadAnnotative` xdata on a DIMENSION**,
 *    where all 124 real ones carry both — the `AcDbContextDataManager`, and
 *    `AnnotativeData {1, 0}`, "not annotative". And **closed filled
 *    arrowheads as SOLIDs in a `*D` block**, which no real `*D` holds: all
 *    248 real arrowheads are INSERTs of `_ARCHTICK`, the only arrow the
 *    corpus's styles use. Both on the checklist.
 */

/** The only generation this writer targets. */
export const DWG_EXPORT_VERSION = "AC1032";

/** What a caller may vary. */
export interface DwgExportOptions {
  /**
   * §13's created and updated stamps, as Julian day plus milliseconds.
   *
   * ⚠ Injectable so a test's bytes do not change from one run to the next — the
   * same reason `dxf.ts` takes its date. Defaults to now.
   */
  now?: Date;
  /**
   * The drawing's base unit, declared in the file as §9's `INSUNITS`.
   *
   * ⚠ Read at the SAVE seam and passed in, because a `Drawing` does not carry
   * one. Defaults to `unitless`, which declares no unit rather than guessing —
   * see `DwgExportHeaderOptions.unit`, where the constant this replaced is
   * recorded.
   */
  unit?: BaseUnit;
  /**
   * The drawing's display format, passed to §9's `LUNITS`/`LUPREC`/`AUNITS`/
   * `AUPREC`. Omitted, the template's **Architectural** constants stand — see
   * `DwgExportHeaderOptions.units`.
   */
  units?: UnitSettings;
}

/**
 * What an export produced and what it cost.
 *
 * ⚠ Mirrors `ThreeDmExportResult` deliberately: three maps, because a count of
 * `entityColor` is a number of ENTITIES and a count of `layerOff` is a number
 * of LAYERS, and one message shape cannot say both.
 */
export interface DwgExportResult {
  /** The `.dwg`, or null when nothing could be written. */
  bytes: Uint8Array | null;
  /** Entities actually written. ⚠ NOT the entity count — see `unsupported`. */
  entities: number;
  /** Layers written to the LAYER table. */
  layers: number;
  /**
   * Block definitions written — Draft's own, plus one per extra parameter set
   * of a §17.6 component. ⚠ Their contents are NOT in `entities`, which counts
   * model space: an INSERT is one entity there however much it places.
   */
  blocks: number;
  /**
   * §9's sheets written — each a LAYOUT and a `*Paper_Space` block. ⚠ Zero
   * means no LAYOUT at all, not even `Model`'s: a drawing without sheets is
   * written exactly as it was before sheets were.
   */
  sheets: number;
  /** Objects written ON sheets, viewports included. ⚠ `entities` is model space's. */
  sheetEntities: number;
  /** Entities DWG has no writer for here, by **Draft's** type name. */
  unsupported: Map<string, number>;
  /** What went out as something other than what it was, by REASON. */
  approximated: Map<string, number>;
  /** Entities of a writable type that could not be written, by reason. */
  skipped: Map<string, number>;
  /**
   * Parts of a DWG this writer does not produce at all, by name.
   *
   * ⚠⚠ **A drawing-level report with no per-entity count**, which is why it is a
   * list rather than a map. It is here so the omissions in this file's header
   * reach a caller rather than only a reader of the source.
   */
  omitted: string[];
  /**
   * ⛔ The drawing's materials that were NOT written — each one that could
   * not go out whole (`wholeDwgMaterial`). COUNTED so the drafter is told, with
   * what stopped them in `materialLosses`. Until 2026-10-02 no material was
   * written and every one but the untouched default `Global` was counted here.
   */
  materialsNotWritten: number;
  /** Why they were not — the union of what stopped each (`wholeDwgMaterial`). */
  materialLosses: ReadonlySet<MaterialLoss>;
  /** Names written materials were given because another already held their own. */
  materialsRenamed: readonly string[];
}

const note = (map: Map<string, number>, key: string): void => {
  map.set(key, (map.get(key) ?? 0) + 1);
};

/* ------------------------------------------------------------------ *
 * The fixed handles, measured off the AC1032 template
 * ------------------------------------------------------------------ */

/**
 * The reference numbering for the objects every drawing starts with.
 *
 * ⚠⚠ **Measured, not chosen.** `Amalagtive_template.dwt` decodes with exactly
 * these: §9's header names handle 1 as `BLOCK_CONTROL`, 2 as `LAYER_CONTROL`,
 * 12 as `DICT_NAMED_OBJECTS`, 16 as `CLAYER`, 20/21/22 as the three linetypes
 * and 31 as `BLOCK_RECORD_MODEL_SPACE`, and the objects at those handles are
 * the objects those names say. **Handle 4 and handle 11 are absent from the
 * template and are absent here** — a gap in the map is legal and copying the
 * template is cheaper than defending a tidier scheme nobody measured.
 */
const FIXED = {
  blockControl: 1,
  layerControl: 2,
  styleControl: 3,
  ltypeControl: 5,
  viewControl: 6,
  ucsControl: 7,
  vportControl: 8,
  appIdControl: 9,
  dimStyleControl: 10,
  namedObjects: 12,
  dictGroup: 13,
  dictPlotStyles: 14,
  placeholder: 15,
  layerZero: 16,
  styleStandard: 17,
  appIdAcad: 18,
  ltypeByBlock: 20,
  ltypeByLayer: 21,
  ltypeContinuous: 22,
  dictMLineStyle: 23,
  dictPlotSettings: 25,
  dictLayout: 26,
  modelSpace: 31,
  modelBlock: 32,
  modelEndBlk: 33,
  paperSpace: 35,
  paperBlock: 36,
  paperEndBlk: 37,
} as const;

/** The first handle this writer allocates for the drawing's own objects. */
const FIRST_FREE_HANDLE = 40;

/**
 * ⛔ The two LAYOUTs whose handles are FIXED, in the two gaps {@link FIXED}
 * leaves — so a drawing with sheets numbers every other object exactly as one
 * without them. **34 (`0x22`) is where the reference application keeps
 * `Model`'s LAYOUT** in the library and corpus drawings; 38 is the first free
 * handle after the active `*Paper_Space`'s three, where it puts that sheet's
 * LAYOUT (header + 1 in
 * the library). Used only when the drawing has a sheet.
 */
const MODEL_LAYOUT = 34;
const FIRST_SHEET_LAYOUT = 38;

/**
 * How finely a solid is faceted for a DWG — the DXF writer's `tolerance`, so a
 * solid leaves Draft as the same faces through either exchange format.
 */
const DWG_SOLID_TOLERANCE = 0.01;

/** §2.13's null reference — a code with a zero value. */
const nullRef = (code: number): DwgWriteHandleRef => ({ code, value: 0 });
const ref = (code: number, value: number): DwgWriteHandleRef => ({ code, value });

/**
 * The head every non-entity object carries.
 *
 * ⚠ `xdicMissing: true` on every object this writes — no extension dictionaries
 * are produced, and the flag is the thing that says so. Writing it false with no
 * handle behind it shifts every reference after it by one.
 */
const head = (handle: number): DwgWriteTableHead => ({
  handle,
  eed: [],
  reactors: 0,
  xdicMissing: true,
  // ⚠ 0 on all 290 R2013+ table objects measured. See `DwgWriteTableHead.r2013Bit`.
  r2013Bit: false,
});

/** The three references every non-entity object opens its handle stream with. */
const leading = (owner: number, ownerCode: number) => ({
  owner: ref(ownerCode, owner),
  reactorRefs: [] as readonly DwgWriteHandleRef[],
  xdic: null,
});

/* ------------------------------------------------------------------ *
 * The entity frame
 * ------------------------------------------------------------------ */

/** §20.4.1's entmode for an entity that lives in model space. */
const ENTMODE_MODEL = 2;

/** §20.4.1's entmode for an entity that names its OWNER — one inside a block definition. */
const ENTMODE_OWNED = 0;

/**
 * Where an entity is written: model space, or inside one block definition.
 *
 * ⚠⚠ **One set of emit functions writes both**, which is the point: a line in a
 * door symbol is the same LINE record as a line in the plan, and a second copy
 * of the record-building for definitions would be a second place for the two
 * to disagree. What differs is exactly what this carries — who OWNS the
 * record, and whether its coordinates are the drawing's.
 */
interface Space {
  /**
   * The BLOCK_HEADER that owns what is written here, or null for model space.
   *
   * ⚠ Null is §20.4.1's entmode 2, which stores no owner; a handle is entmode 0,
   * which stores one — see {@link commonOf} and {@link entityHandles}.
   */
  readonly owner: number | null;
  /**
   * Every handle written into this space, in allocation order — which is
   * ascending, and which is the order all 120 real non-anonymous definitions in
   * the corpus list their owned entities in.
   */
  readonly owned: number[];
  /**
   * Grows the drawing's extents. ⚠ A NO-OP inside a definition: its coordinates
   * are its own, and a door symbol drawn about the origin says nothing about
   * where the plan is. The INSERT that places it grows them instead.
   */
  readonly grow: (x: number, y: number) => void;
  /** Objects actually written here — one per Draft object, however many records. */
  written: number;
  /**
   * ATTDEFs written here. ⚠ It is what sets §20.4.52's *has attributes* bit on
   * this space's BLOCK_HEADER, and the corpus sets that bit exactly when the
   * header's owned list holds an ATTDEF — 37 of 37 set, 290 of 290 clear, the
   * block drawings' `*Model_Space` among the 37.
   */
  attributeDefinitions: number;
  /**
   * ⛔ §9's SHEET — present only on a paper space. `entmode` is 1 for the
   * ACTIVE one (the `*Paper_Space` BLOCK CONTROL names, whose entities store no
   * owner) and absent for another, whose entities are entmode 0 and name its
   * header in `owner`. `viewports` collects the windows written, in order, for
   * its LAYOUT's viewport list.
   */
  sheet?: { entmode: 1 | 0; viewports: number[] };
}

/** §20.4.1's entmode for an entity written into `space`. */
const entmodeOf = (space: Space): number =>
  space.sheet?.entmode === 1 ? 1 : space.owner !== null ? ENTMODE_OWNED : ENTMODE_MODEL;

/**
 * The common entity data every entity this writer produces shares.
 *
 * ⚠⚠ **`entmode: 2` is what puts the entity in MODEL SPACE and it stores no
 * owner handle.** `dwgImport`'s `ENTMODE_MODEL` is the same 2 read back. An
 * entity written with entmode 0 would need an owner reference in its handle
 * stream, and one written with entmode 1 lands on the active sheet.
 *
 * ⚠ The colour is `ByLayer` (256) on every entity: Draft's per-entity colour is
 * an override the drafter sets and `DEFAULT_APPEARANCE` leaves at `ByLayer`, and
 * carrying an override this writer has not measured against a real entity would
 * put a colour in a drawing nobody chose. Counted as `entityColor` when a
 * drafter actually set one.
 */
function commonOf(type: number, handle: number, own?: Entity, space?: Space): DwgWriteCommon {
  return {
    // ⚠ Overwritten by `dwgAssembleEntity`, which is the only thing that can
    // know either number — see `DwgWritePreamble`.
    preamble: { sizeBytes: 0, handleStreamBits: 0 },
    type,
    handle,
    eed: [],
    graphics: null,
    entmode: space ? entmodeOf(space) : ENTMODE_MODEL,
    reactors: 0,
    xdicMissing: true,
    hasDsBinaryData: false,
    /**
     * ⚠ The transparency rides in the same `ENC` behind flag `0x2000` — see
     * {@link transparencyWordOf}. `null` clears the flag and costs nothing, which
     * is what every object without one of its own has always been written as.
     */
    color: { index: 256, rgb: null, transparency: own ? transparencyWordOf(own) : null, book: false },
    ltypeScale: 1,
    // ⚠ 0 is §20.4.1's `ByLayer`, and it stores NO handle. 3 would demand one.
    ltypeFlags: 0,
    plotstyleFlags: 0,
    materialFlags: 0,
    shadowFlags: 0,
    visualStyles: [false, false, false],
    /**
     * ⛔⛔ **§20.4.1's invisibility — `Entity.hidden` — and it was `0` on every
     * object**, so a drafter's hidden geometry arrived drawn, with nothing said,
     * though `importDwg` has read this very bit since it was written. *The
     * reader's half of a field is not the writer's.*
     *
     * ⚠⚠ **`1` is the real files' own spelling, measured rather than
     * reasoned:** the bit-for-bit writer tests re-encode **2,289** real
     * entities from `basement.dwg` whose raw invisibility `BS` is exactly 1 —
     * through this same `writeDwgCommon` — and every one matches the real bits.
     * No other raw value occurs (3,275 are 0). Counted 2026-09-23 by
     * instrumenting `dwgEntityWriter2.test.ts`'s verbatim decoder.
     */
    invisibleRaw: own?.hidden ? 1 : 0,
    /**
     * ⛔⛔ **THIS WAS `0`, AND `0` IS A WIDTH — 0.00 mm — NOT A SENTINEL.** Every
     * entity of every DWG this writer has ever produced carried an EXPLICIT
     * hairline override where the drafter chose nothing, and a round trip could
     * not see it: `dwgLineweightMm(0)` is `0`, so the file read back exactly as
     * it was written and agreed with itself.
     *
     * ⚠⚠ **The line above says why it was 0: it is `ltypeFlags`' reasoning,
     * applied one field too far.** `0` really is `ByLayer` for the two linetype
     * bits. For §20.4.1's lineweight `RC`, `ByLayer` is **29** — see
     * {@link DWG_LINEWEIGHT_BYLAYER}, measured against the DXF twins on
     * 11,532 entities. *Two adjacent fields, the same word, different codes.*
     *
     * ⚠ 29 is what the reference application itself writes — the byte on 965
     * of `basement.dwg`'s 2,290 lines, on 563 of `6200-004 GUEST ROOM.dwg`'s
     * 4,595, and on every entity of the eighteen block drawings.
     *
     * ⚠⚠ **INCLUDING THE FOUR RECORDS THAT ARE NOT DRAWN ENTITIES.** `commonOf`
     * also frames the `BLOCK` and `ENDBLK` of `*Model_Space` and `*Paper_Space`
     * — *ten records change in an exported drawing, not the six a drafter would
     * count* — and those four were carrying the spurious 0.00 mm too. Measured
     * against the corpus: **`*Model_Space` BLOCK is 29 in 21 files of 21 and
     * `*Paper_Space` in 23 of 23.** So this default is right for them by
     * measurement rather than by the six it was reasoned from.
     *
     * ⚠⚠ **And `dwgEntityWriter4.test.ts` and `dwgEntityWriter5.test.ts` have
     * written `lineweight: 0x1d` in their hand-built `PLAIN_COMMON` since they
     * were written** — 29, the right answer, sitting in a fixture two files away
     * from the export path that used 0. *A value that appears in a fixture is
     * not thereby asserted anywhere*; nothing compared the two.
     */
    lineweight: DWG_LINEWEIGHT_BYLAYER,
  };
}

/**
 * The handle stream for one of this writer's entities: a LAYER, then whatever
 * the type itself appends.
 *
 * ⛔⛔ **The layer handle is ALWAYS present and there is no flag that omits it.**
 * `DwgWriteEntityHandles.layer` says so. Everything else in §20.4.2's common set
 * is conditional on a flag in the DATA stream, and {@link commonOf} clears all
 * of them — so the COMMON part of this stream is exactly one reference long,
 * and a line, circle, arc, point or polyline has nothing after it.
 *
 * ⚠ Code 5, a hard pointer, spelled absolutely. Measured over 25,409 real
 * entities: the layer slot is spelled absolutely **27,587 times out of 27,587**,
 * so a relative form here would be legal and would resemble no real file.
 */
function entityHandles(
  space: Space,
  handle: number,
  layerHandle: number,
  extra: readonly DwgHandleRef[] = [],
): DwgBitRun {
  return dwgEntityHandleRun(
    {
      entmode: entmodeOf(space),
      reactors: 0,
      xdicMissing: true,
      colorBook: false,
      ltypeFlags: 0,
      plotstyleFlags: 0,
      materialFlags: 0,
      visualStyles: [false, false, false],
    },
    {
      /**
       * ⚠⚠ **An entity inside a definition names its BLOCK_HEADER, in the
       * shortest spelling, ties going RELATIVE** — `dwgHandleRefTo`'s rule, and
       * a measurement rather than a preference: over the 21-drawing corpus it
       * reproduces the owner reference of all 120 non-anonymous definitions'
       * BLOCK and ENDBLK, all 366 in-block INSERTs and 7,726 of the 10,438 other
       * in-block entities, code and value. **The 2,712 it does not are every one
       * in the one AC1024 drawing**, `6200-004 GUEST ROOM.dwg`, whose writer
       * broke width ties towards the absolute form; this writer produces AC1032.
       * Measured 2026-09-23. Both forms are legal and read back alike.
       */
      owner: space.owner === null ? null : dwgHandleRefTo(space.owner, handle, DWG_REF_SOFT_POINTER, true),
      reactors: [],
      xdictionary: null,
      color: null,
      layer: { code: DWG_REF_HARD_POINTER, value: layerHandle } satisfies DwgHandleRef,
      ltype: null,
      material: null,
      plotstyle: null,
      visualStyles: [],
    },
    true,
    /**
     * ⚠ The type's own tail, AFTER §20.4.2's common set. Empty for the five
     * geometry types; a TEXT's STYLE, or an MTEXT's STYLE and its R2018
     * application handle — see {@link emitText}.
     */
    extra,
  );
}

/** `[0, 0, 1]` — the extrusion of everything Draft draws on the world plane. */
const FLAT: readonly [number, number, number] = [0, 0, 1];

/** An angle in [0, 2π) — see the `*D` block's arcs. An angle already in range is returned unchanged, bit for bit. */
function dwgArcAngle(a: number): number {
  const tau = Math.PI * 2;
  if (a >= 0 && a < tau) return a;
  const wrapped = ((a % tau) + tau) % tau;
  return wrapped >= tau ? 0 : wrapped;
}

/* ------------------------------------------------------------------ *
 * Layers
 * ------------------------------------------------------------------ */

/**
 * §20.4.54's `Values`, packed — at §20.4.54's own positions: frozen 1, locked
 * 8, plot 16, and the lineweight window `0x03E0` reading 31, `BYLWDEFAULT`.
 *
 * ⛔⛔⛔ **2026-09-24: THE "ONE BIT LATER" RULE THIS FUNCTION WAS WRITTEN TO WAS
 * THE READER'S MISREAD, NOT THE FORMAT.** It packed `0xC0 | frozen 0x02 |
 * locked 0x10 | plot 0x20` into a `BS`, behind an `Xdep` bit and ahead of
 * *"seven unnamed bits"* `0000011` — and those 1 + 10 + 7 bits are exactly the
 * 18 bits of the raw-short `BS` `0x03E0 | frozen 1 | locked 8 | plot 16`. So
 * **every file Draft wrote is unchanged by this correction, byte for byte**;
 * what changed is that the reader, read at the right position, found a layer
 * whose lineweight is not the default — the hero drawing — and stopped
 * misplacing its colour. The *"no five-bit window reads 31"* puzzle the old
 * note ended on is answered the same way: `0xC0` + `0000011` IS `0x03E0`.
 *
 * ⚠ **`on` is NOT a bit here.** §20.4.54 says the format owner's normal policy
 * is not to report this per se but to negate the colour if the layer is off,
 * and `readDwgLayer` records that the bit's meaning is unverified because no
 * drawing in the corpus has a switched-off layer. An off layer therefore goes
 * out ON and is counted — see `layerOff`.
 *
 * ⚠ **The lineweight is always `BYLWDEFAULT`**, the value on 848 of 848 corpus
 * layers: Draft writes no layer lineweight, and `layerLineweight` is noted as
 * approximated for any layer that is not the default.
 */
function layerValues(frozen: boolean, locked: boolean, plot: boolean): number {
  return DWG_LAYER_LINEWEIGHT_DEFAULT | (frozen ? 0x01 : 0) | (locked ? 0x08 : 0) | (plot ? 0x10 : 0);
}

/**
 * §2.11's `CMC` for a layer, from Draft's hex colour.
 *
 * ⚠⚠ **`0xC3` is the ACI marker and the index is the LOW byte of the RGB long**
 * — §2.11 gives the `CMC` an index field and says it is *"always 0"*, and
 * `readDwgLayer` confirms that on 848 real layers. A writer putting the index in
 * the index field produces a layer other readers take as colourless.
 *
 * ⚠ `BY_BACKGROUND` is Draft's *"whatever the paper is not"*, which is ACI 7 —
 * the same mapping `dxf.ts` makes, so a DWG and a DXF of one drawing agree.
 */
function layerColor(color: string): { index: number; rgb: number; flags: number } {
  const aci = color === BY_BACKGROUND ? 7 : toAci(color);
  return { index: 0, rgb: ((0xc3 << 24) >>> 0) | (aci & 0xff), flags: 0 };
}

/* ------------------------------------------------------------------ *
 * Text styles and text
 * ------------------------------------------------------------------ */

/**
 * The `1071` word under a STYLE's `ACAD` xdata — the same three numbers
 * `dxf.ts` writes as `STYLE_XDATA_*`, for the same record.
 *
 * ⚠ 34 is the base word, and the corpus has it from the DWG side too: every
 * TrueType style in `basement.dwg`, `6200-004 GUEST ROOM.dwg` and the template
 * carries `47 22 00 00 00` — code 71, then 34 as a little-endian long — and
 * `CZ TXT 11x17 H`, the Haettenschweiler style, carries `22 00 00 02`, which is
 * 34 + BOLD. Measured 2026-09-23 off `draft-fixtures/dwg-tables-real.json`.
 */
const STYLE_EED_FLAGS = 34;
const STYLE_EED_ITALIC = 0x1000000;
const STYLE_EED_BOLD = 0x2000000;

/**
 * The MTEXT baseline pitch at line-spacing factor 1, in text heights.
 *
 * ⚠ Measured, thinly: the four two-line MTEXTs in the corpus written at factor
 * 1 with no inline height change are each 2.5 taller than a one-line MTEXT of
 * the same 1.5 height — 5/3 of a height per line, the figure the reference
 * application's documentation gives as "1.66". **Four records in one drawing**
 * is the whole of the evidence; the multi-line MTEXT on the sample's checklist
 * is what tests it.
 */
const MTEXT_SINGLE_SPACING = 5 / 3;

/**
 * A STYLE's typeface, as §28's extended data under the `ACAD` application.
 *
 * ⛔⛔ **THE FONT FILE IS WRITTEN EMPTY AND THE FACE GOES HERE — the shape
 * `dxf.ts` adopted on 2026-09-19 for the reason its STYLE table records:**
 * group 3 is a FILE NAME, a CSS stack has no file, and `${family}.ttf` names a
 * file on no machine. The corpus's own `CZ TXT 11x17 H` is exactly this record:
 * an empty file name and `Haettenschweiler` in the xdata.
 *
 * ⚠⚠ **The bytes are MEASURED, not read off §28.** Decoded 2026-09-23 from
 * `draft-fixtures/dwg-tables-real.json`: **20 real STYLE objects in five drawings,
 * AC1024, AC1027 and AC1032, carry an `ACAD` block, and all 20 are exactly:**
 *
 * ```
 *   00            code 0 — group 1000, a string
 *   0f 00         its length in CHARACTERS, a little-endian short
 *   53 00 77 00…  the characters, UTF-16LE — "Swis721 LtEx BT"
 *   47            code 71 — group 1071, a long
 *   22 00 00 00   34, little-endian
 * ```
 *
 * ⚠ R2007+'s string form: the pre-2007 one is a one-byte length and a code
 * page, and this writer only produces AC1032. `dwgTableObjects.test.ts`
 * re-encodes the EED of 383 real table objects byte for byte through the
 * framing this rides in; this function is the payload.
 *
 * ⚠ The application handle is 18, `ACAD`, which this writer always emits at
 * {@link FIXED}'s `appIdAcad` — and it is where real files keep it: 15 of the 20
 * name handle 18, and the other five are the two block drawings', whose table
 * numbering starts elsewhere and whose `ACAD` is 19.
 */
function styleFontEed(style: TextStyle): DwgWriteEed[] {
  const family = primaryFamily(style.font);
  if (!family) return [];
  const data: number[] = [0x00, family.length & 0xff, (family.length >> 8) & 0xff];
  for (let i = 0; i < family.length; i++) {
    const unit = family.charCodeAt(i);
    data.push(unit & 0xff, (unit >> 8) & 0xff);
  }
  const flags = STYLE_EED_FLAGS + (style.italic ? STYLE_EED_ITALIC : 0) + (style.bold ? STYLE_EED_BOLD : 0);
  data.push(71, flags & 0xff, (flags >> 8) & 0xff, (flags >> 16) & 0xff, (flags >>> 24) & 0xff);
  return [{ appHandleCode: DWG_REF_HARD_POINTER, appHandle: FIXED.appIdAcad, data }];
}

/**
 * ⛔⛔ **A dimension's `DSTYLE` overrides as §28's EED under `ACAD`** (0.6.7) —
 * `1000 DSTYLE`, `1002 {`, then each variable's `1070` group code and its
 * value, `1002 }`: what the reference application writes (19 of the corpus's
 * 124 dimensions carry it) and what `dwgDimStyleOverrides` reads back.
 *
 * R2007+'s item forms, as `styleFontEed`'s: a string is a 16-bit length and
 * UTF-16; a real 8 bytes little-endian; a handle 8 bytes BIG-endian. ⚠ An
 * arrowhead is its BLOCK's handle (`DIMBLK`, 342) — the null handle for
 * closed filled, as the DXF writer's `1005 0` — and one whose block was not
 * written is reported `unheld`, as a text style with no record.
 */
function dimOverrideEed(
  vars: readonly DimOverrideVar[],
  textStyleHandle: (id: string) => number | undefined,
  arrowHandle: (arrow: BlockArrow) => number | undefined,
): { eed: DwgWriteEed[]; unheld: boolean } {
  const data: number[] = [];
  const short = (v: number) => data.push(70, v & 0xff, (v >> 8) & 0xff);
  const string = (text: string) => {
    data.push(0, text.length & 0xff, (text.length >> 8) & 0xff);
    for (let i = 0; i < text.length; i++) data.push(text.charCodeAt(i) & 0xff, text.charCodeAt(i) >> 8);
  };
  let unheld = false;
  let written = 0;
  string("DSTYLE");
  data.push(2, 0);
  for (const v of vars) {
    if (v.kind === "textStyle" || v.kind === "arrow") {
      const handle =
        v.kind === "textStyle" ? textStyleHandle(v.value) : v.value === "closed-filled" ? 0 : arrowHandle(v.value);
      if (handle === undefined) {
        unheld = true;
        continue;
      }
      short(v.code);
      data.push(5);
      for (let k = 7; k >= 0; k--) data.push(Math.floor(handle / 2 ** (8 * k)) & 0xff);
    } else if (v.kind === "real") {
      short(v.code);
      const bytes = new Uint8Array(new Float64Array([v.value]).buffer);
      data.push(40, ...bytes);
    } else if (v.kind === "int") {
      short(v.code);
      short(v.value);
    } else {
      short(v.code);
      string(v.value);
    }
    written++;
  }
  data.push(2, 1);
  return { eed: written ? [{ appHandleCode: DWG_REF_HARD_POINTER, appHandle: FIXED.appIdAcad, data }] : [], unheld };
}

/**
 * Does MTEXT's markup, as `mtextContent` writes it, drop part of these runs?
 *
 * ⚠⚠ **`mtextContent` is `dxf.ts`'s, and bold and italic travel INSIDE a `\f`
 * and nowhere else** — MTEXT has no code for either on its own. So a run that
 * says `bold`/`italic` with no font goes out as plain text. Found while wiring
 * this writer, 2026-09-23.
 *
 * ⚠ **Underline is no longer on this list**: `runCodes` writes MTEXT's `\L`/`\l`
 * since 2026-09-23, so an underlined run is CARRIED, and counting it here would
 * be a loss sentence about something that arrived. The DXF writer reports the
 * remaining case as `dxfExport.degraded.textEmphasis`, through the SAME
 * function, so the two writers cannot come to disagree about what MTEXT's
 * markup drops.
 */
const mtextRunLoses = (runs: readonly TextRun[] | undefined): boolean => mtextRunDropsEmphasis(runs);

/* ------------------------------------------------------------------ *
 * Ellipses, splines and hatches
 * ------------------------------------------------------------------ */

/**
 * §20.4.39's two sweep angles for a Draft ellipse.
 *
 * ⚠ Draft stores §5.6's PARAMETERS and so does the DWG — §20.4.39's start and
 * end are eccentric anomalies, which `dwgEllipseEntity` reads back with no
 * conversion — so an arc's pair is COPIED. All 8 real ELLIPSEs keep their pair
 * unnormalised (one starts at −1.199, two end past 2π at 7.34 and 7.71), so a
 * copy is also the real files' own habit.
 *
 * ⚠⚠ **A closed ellipse goes out as 0 to 2π, and no real file shows that.** All
 * 8 corpus ellipses are arcs; `0, 2π` is DXF's spelling of a closed ellipse
 * (group 41/42, which `dxf.ts` writes), and §20.4.39 has no closed flag to say
 * it any other way. It is on the reference-application checklist in
 * `samples/README.md`.
 *
 * ⚠ The ratio is written as stored: every Draft producer keeps it in (0, 1] —
 * `ellipseFromAxes` sorts the axes, the SVG importer picks the longer one — and
 * all 8 real ratios are in it too (0.379 to 0.707).
 */
function ellipseSweep(e: EllipseEntity): [number, number] {
  const el = ellipseOf(e);
  if (isFullEllipse(el)) return [0, Math.PI * 2];
  return [el.startParam!, el.endParam!];
}

/**
 * §20.4.40's two tolerances, as every real control-point spline stores them:
 * knot 1e-9 and control 1e-10, **11,863 of 11,863** across four drawings in
 * three versions. They are the format's defaults, not properties of any curve.
 */
const SPLINE_KNOT_TOLERANCE = 1e-9;
const SPLINE_CONTROL_TOLERANCE = 1e-10;

/**
 * §20.4.40's R2013+ knot parameter *"custom"*, with spline flags 0 — the pair
 * that makes a record a control-point one. **5,123 of 5,123** real R2013+
 * control-point splines carry exactly this pair; the 16 fit-point ones carry
 * flags 9 and parameter 0, and no Draft spline goes out in that form (see
 * {@link dwgSplineOf}).
 */
const SPLINE_KNOT_PARAMETER_CUSTOM = 15;

/**
 * The §20.4.40 record for a Draft spline, or null when there is no curve to
 * write.
 *
 * ## ⛔⛔ A FIT-POINT SPLINE GOES OUT AS CONTROL POINTS, AND THAT IS THE EXACT CHOICE
 *
 * §20.4.40 can store fit points, and writing Draft's would look like the
 * faithful thing. **It is not: it hands the reader the POINTS and lets the
 * reader choose the CURVE.** Draft's §5.8 curve is its own — a C² cubic,
 * uniformly parameterised, natural or held ends (`splineSpans`); the 16 real
 * fit-point splines say knot parameter 0, *chord length*, so a reader would
 * pass through the same points and bend differently between them. Nothing
 * would fail.
 *
 * ▶ **So the curve Draft DRAWS goes out, exactly**: its Bézier spans as a
 * degree-3 B-spline whose interior knots each repeat three times —
 * `0,0,0,0, 1,1,1, 2,2,2, …, m,m,m,m` — which is a Bézier chain written in
 * B-spline form, the same curve to the last bit of arithmetic. **That is the
 * real files' own spelling, not a construction of this writer's:** 138 of the
 * corpus's 11,863 control-point splines carry exactly those integer knots, and
 * all 12 real CLOSED splines are among them, the closed bit set and their first
 * control point repeated as their last — which is what a closed Draft chain is.
 *
 * ⚠ What does not travel is that the curve was drawn THROUGH points: whoever
 * opens the file edits it by its control points. Counted, `splineFitPoints`.
 *
 * ⚠⚠ **A control-point spline (`nurbs`) goes out as itself** — degree, knots,
 * control points and weights, the file's curve returned to it. Rational only
 * when some weight is not 1, `dxf.ts`'s rule. ⛔ **The weights are the one
 * field here no real file witnesses**: 0 of 11,879 corpus splines are rational,
 * and §20.4.40 letters the weight `D`, a code its own legend lacks — see
 * `DwgWriteSpline.weights`. Written as `BD`, the reader's reading, and on the
 * checklist as unverified.
 *
 * ⚠ Null — the spline is SKIPPED AND NAMED, `splineInvalid` — for a fit-point
 * spline of fewer than two points (Draft draws no curve) and for a `nurbs`
 * `bsplineRefusal` refuses or of a degree §20.4.40's reader refuses (above 32).
 * A refused `nurbs` draws its sampled `points` in Draft; writing those as a
 * spline would be a different curve under the same name.
 */
export function dwgSplineOf(e: SplineEntity): { spline: DwgWriteSpline; fromFitPoints: boolean } | null {
  const shared = {
    // ⚠ The STATED scenario; R2013's knot parameter below is what makes it 1.
    scenario: 1,
    splineFlags: 0,
    knotParameter: SPLINE_KNOT_PARAMETER_CUSTOM,
    fitTolerance: 0,
    startTangent: [0, 0, 0] as const,
    endTangent: [0, 0, 0] as const,
    fitPoints: [],
    periodic: false,
    knotTolerance: SPLINE_KNOT_TOLERANCE,
    controlTolerance: SPLINE_CONTROL_TOLERANCE,
  };
  if (e.nurbs) {
    const n = e.nurbs;
    if (bsplineRefusal(bsplineOf(n)) !== null || n.degree > 32) return null;
    const rational = n.weights?.some((w) => w !== 1) ?? false;
    return {
      fromFitPoints: false,
      spline: {
        ...shared,
        degree: n.degree,
        rational,
        closed: e.closed,
        weighted: rational,
        knots: [...n.knots],
        controlPoints: n.controls.map((p) => [p.x, p.y, 0] as const),
        weights: rational ? [...n.weights!] : [],
      },
    };
  }
  const spans = splineSpans(splineOf(e as FitPointSpline));
  if (spans.length === 0) return null;
  const controls: (readonly [number, number, number])[] = [[spans[0]!.p0.x, spans[0]!.p0.y, 0]];
  for (const s of spans) controls.push([s.p1.x, s.p1.y, 0], [s.p2.x, s.p2.y, 0], [s.p3.x, s.p3.y, 0]);
  const knots = [0, 0, 0, 0];
  for (let i = 1; i < spans.length; i++) knots.push(i, i, i);
  knots.push(spans.length, spans.length, spans.length, spans.length);
  return {
    fromFitPoints: true,
    spline: {
      ...shared,
      degree: 3,
      rational: false,
      // ⚠ `splineSpans` closes the chain only from three points; below that a
      // "closed" spline draws open, and the bit must say what is drawn.
      closed: e.closed && e.points.length >= 3,
      weighted: false,
      knots,
      controlPoints: controls,
      weights: [],
    },
  };
}

/**
 * §20.4.75's boundary paths for a hatch's loops — one per loop, each a run of
 * LINE segments.
 *
 * ## ⚠⚠ WHY SEGMENTS, WHEN A POLYLINE PATH WOULD BE A COPY
 *
 * Draft's loops are point rings, so §20.4.75's polyline path looks like the
 * obvious fit — and `dxf.ts` uses it. **But every one of the corpus's 36
 * polyline paths also sets flag bit 4, *derived*, which summons a pixel size**
 * (flags 7 and 23 only; 22 hatches, 0.0059 to 0.164 — a value of the view the
 * hatch was made in), and a polyline path WITHOUT that bit is a spelling no
 * real file has. A segment path needs neither: flag 1 and a count, and the
 * corpus's commonest shape — **140 of 185 hatches have only flag-1 paths**,
 * and 78 real line-only paths chain end to start and close exactly as these do.
 *
 * ## ⛔⛔ THE FLAG IS THE PATH'S NESTING — `boundaryPathFlags`, the DXF writer's rule
 *
 * EXTERNAL (1) on a path at depth 0, OUTERMOST (16) — alone — on one at depth
 * 1, nothing deeper. Measured over all 185 real HATCHes, 2026-09-23: **184
 * EXTERNAL paths (flag 1, 7 or 23), every one at depth 0; 39 OUTERMOST paths,
 * every one flag 16 exactly and at depth 1** (16 `ANSI37` hatches of
 * `[16, 16, 1]`, 7 `ANSI32` of `[16, 1]`); no path deeper, none flagged 0.
 * ⚠ This writer flagged EVERY path 1 until then, on the word of this comment,
 * which counted *"17 two-path and one five-path hatch"* as flag-1 hatches with
 * ISLANDS. They have none: all 18 are separate areas, every path at depth 0.
 * An all-EXTERNAL island list is what a reader applying the style by flag
 * (ezdxf does) draws as `normal` whatever §20.4.75's style says.
 *
 * ⚠ Depth is taken over the rings WRITTEN, after the degenerate ones below are
 * dropped — a ring enclosing nothing encloses no other ring either.
 *
 * ⚠ Both are exact. A segment path reads back through `dwgHatchEntity` as the
 * same ring, its closing point repeated.
 *
 * ⚠ A loop's repeated closing point and any repeated consecutive point are
 * dropped — each would be a zero-length boundary segment — and a loop left with
 * fewer than three points is dropped whole: it encloses nothing, and draws
 * nothing in Draft either.
 */
export function dwgHatchPaths(loops: readonly Loop[]): DwgWriteHatchPath[] {
  const rings: Loop[] = [];
  for (const loop of loops) {
    const ring: { x: number; y: number }[] = [];
    for (const p of loop) {
      const last = ring[ring.length - 1];
      if (!last || last.x !== p.x || last.y !== p.y) ring.push(p);
    }
    while (ring.length > 1 && ring[0]!.x === ring[ring.length - 1]!.x && ring[0]!.y === ring[ring.length - 1]!.y) {
      ring.pop();
    }
    if (ring.length >= 3) rings.push(ring);
  }
  // ⛔ EXTERNAL or OUTERMOST by NESTING — see above. Never by list position.
  const flags = boundaryPathFlags(rings);
  return rings.map((ring, k) => ({
    flag: flags[k]!,
    // ⚠ Not associative — see `hatchAssociative` — so no path names a source.
    boundaryHandles: 0,
    kind: "segments" as const,
    segments: ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      return { kind: "line" as const, a: [a.x, a.y] as const, b: [b.x, b.y] as const };
    }),
  }));
}

/**
 * §20.4.75's R2004+ gradient block for a hatch that is not a gradient.
 *
 * ⚠⚠ **Copied, not derived** — seven fields and two colours whose meaning
 * §20.4.75 leaves half unnamed. **168 of 185 real hatches carry exactly this**,
 * solid and patterned alike, in all three versions: not a gradient, tint 1, two
 * colours at 0 and 1 with those two RGB longs, and the name `LINEAR`, which is
 * the FIRST string in the object and not the pattern's name (`dwgHatchStrings`).
 * Draft has no gradient fill, so there is nothing of Draft's to put here.
 *
 * ⚠ The two colours are §2.11's true-colour longs, marker `0xC2` and then
 * `0xRRGGBB`: **blue (0, 0, 255) and yellow (255, 255, 0)** — the usual default
 * gradient, which the same 168 hatches also name in xdata as ACI 5 and ACI 2.
 *
 * ⛔⛔ **THE SECOND WAS WRITTEN `0xC3000000` UNTIL 2026-09-23 — a hex slip, not
 * a choice.** The corpus value is `-1023410432` read signed, which is
 * `0xC2FFFF00`; it was converted by hand to the wrong long, and `0xC3` is the
 * ACI marker, so every hatch Draft wrote said *ACI 0, ByBlock* where every real
 * one says *yellow*. The test pinned the constant as written, so it agreed with
 * itself. **The reference application's re-save found it**
 * (`fixtures/dwg/refapp-resaved-curves-AC1032.dwg`): it rewrote the field to
 * `0xC2000000`, black, on both hatches, and left every other bit of both
 * records as Draft wrote it. The signed values are now written as read, so
 * nothing has to be converted by hand.
 */
const HATCH_NO_GRADIENT: DwgWriteHatchGradient = {
  isGradient: 0,
  reserved: 0,
  angle: 0,
  shift: 0,
  singleColor: 0,
  tint: 1,
  colors: [
    // ⚠ The SIGNED longs `bl` reads back, copied from the corpus decode:
    // `0xC20000FF` and `0xC2FFFF00`.
    { value: 0, unknownShort: 0, rgb: -1040187137, ignoredByte: 0 },
    { value: 1, unknownShort: 0, rgb: -1023410432, ignoredByte: 0 },
  ],
  name: "LINEAR",
};

/** §7.6's island mode as §20.4.75's style — `dwgHatchEntity`'s mapping, inverted. */
const HATCH_STYLE = { normal: 0, outer: 1, ignore: 2 } as const;

/**
 * A pattern's families as §20.4.75's definition lines — the INSTANCE, in world
 * axes, at the hatch's own angle and scale, anchored at its origin.
 *
 * ⚠⚠ **Through `patternLinesToDxf`, the DXF writer's own conversion**, so the
 * two writers cannot come to disagree about the frame: the family angle with
 * the hatch's added, offsets rotated out of the family's frame into x/y, every
 * length scaled — `dxf.ts` records measuring that against the reference ANSI31.
 * ⚠ DWG angles are RADIANS where group 53 is degrees; `dxfPairsFromDwgDefinition`
 * makes the same conversion the other way.
 *
 * ⛔⛔ **The base point carries the hatch's ORIGIN, which `patternLinesToDxf`
 * does not add.** A definition line is an infinite family through its base
 * point, so the base point is WHERE the pattern sits; Draft draws each family
 * through `patternOrigin` plus its own origin turned and scaled
 * (`generateLines`), and that sum is what goes out. The corpus agrees in shape
 * — its base points are world coordinates, as far out as (−4459.8, −1274.8) —
 * and cannot say more: the `ACAD` 1010 point the real files also keep on a hatch
 * matches the first base point on only 48 of the 151 patterned ones that
 * carry it, so it is not written. `dxf.ts` adds the origin the same way since
 * 2026-09-23 (it did not), and both readers take it back from the first line.
 */
function hatchDefinitionLines(
  lines: Parameters<typeof patternLinesToDxf>[0],
  angle: number,
  scale: number,
  origin: { x: number; y: number },
): DwgWriteHatchDefinitionLine[] {
  const out: { angle: number; origin: [number, number]; offset: [number, number]; dashes: number[] }[] = [];
  for (const { code, value } of patternLinesToDxf(lines, (angle * 180) / Math.PI, scale)) {
    const v = Number(value);
    const line = out[out.length - 1];
    if (code === 53) out.push({ angle: (v * Math.PI) / 180, origin: [0, 0], offset: [0, 0], dashes: [] });
    else if (code === 43) line!.origin[0] = v + origin.x;
    else if (code === 44) line!.origin[1] = v + origin.y;
    else if (code === 45) line!.offset[0] = v;
    else if (code === 46) line!.offset[1] = v;
    else if (code === 49) line!.dashes.push(v);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * The export
 * ------------------------------------------------------------------ */

/** The shape of one text line {@link dwgTextBody} needs, already in the record's own units. */
interface DwgTextLine {
  height: number;
  /** Radians. */
  rotation: number;
  elevation: number;
  widthFactor: number;
  /** Radians. */
  oblique: number;
  /** §20.4.3's group 72 — 0 left, 1 centre, 2 right. */
  hCode: number;
  /** §20.4.3's group 73 — 0 baseline, 1 bottom, 2 middle, 3 top. */
  vCode: number;
}

/** Draft's vertical alignment as §20.4.3's group 73 — `dxf.ts`'s `writeTextBody` mapping. */
const textVCode = (e: TextEntity): number =>
  e.vAlign === "bottom" ? 1 : e.vAlign === "middle" ? 2 : e.vAlign === "top" ? 3 : 0;

/** Draft's horizontal alignment as §20.4.3's group 72. */
const textHCode = (e: TextEntity): number => (e.hAlign === "center" ? 1 : e.hAlign === "right" ? 2 : 0);

/**
 * §20.4.3's TEXT body for ONE line anchored at `anchor` — the body TEXT, ATTDEF
 * and ATTRIB share (§20.4.4 opens with *"Common TEXT Entity Data"*).
 *
 * ## ⚠⚠ WHERE THE ANCHOR GOES, AND WHAT IS ESTIMATED
 *
 * A left/baseline line stores ONE point, its insertion, and `DataFlags` bit
 * `0x02` says the alignment point is absent. Any other alignment stores both,
 * and the ALIGNMENT point is the exact anchor: over the corpus, **every
 * justified attribute body — 349 ATTDEFs and 480 ATTRIBs — stores an alignment
 * point that differs from its insertion point**, and the 41 left/baseline ones
 * store none. The insertion point is then the left end of the baseline, which
 * the writing application computes from the glyphs and Draft cannot: header
 * item 8.
 *
 * - **along the baseline**, back by `estimateTextWidth`'s estimate — all of it
 *   for right, half for centre, as `emitText` has done since TEXT was written;
 * - **down the text's own y axis to its baseline**, by where Draft's renderer
 *   puts the first baseline for one line (`textRenderer.ts`): a full height
 *   below the anchor for top, half for middle, none for bottom or baseline. So
 *   the insertion point is the start of the baseline Draft DRAWS.
 *
 * ⚠ `DataFlags` sets a bit for exactly the fields at their default — the rule
 * that reproduces all 870 real ATTRIB and ATTDEF bodies' byte, measured
 * 2026-09-23 (six distinct values). The bit for the alignment point is set only
 * when both codes are 0.
 */
function dwgTextBody(anchor: { x: number; y: number }, line: string, t: DwgTextLine): DwgWriteText {
  const { height, rotation, elevation, widthFactor, oblique, hCode, vCode } = t;
  const aligned = hCode !== 0 || vCode !== 0;
  let insertion = anchor;
  if (aligned) {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    if (hCode !== 0) {
      const width = estimateTextWidth(line, height, widthFactor);
      const back = hCode === 1 ? width / 2 : width;
      insertion = { x: insertion.x - cos * back, y: insertion.y - sin * back };
    }
    // ⚠ Down the text's OWN y axis, (−sin, cos) — so a rotated label's
    // baseline moves with it.
    const down = vCode === 3 ? height : vCode === 2 ? height / 2 : 0;
    if (down !== 0) insertion = { x: insertion.x + sin * down, y: insertion.y - cos * down };
  }
  return {
    // ⛔ Every SET bit REMOVES a field — see `writeDwgTextBody`.
    dataFlags:
      (elevation === 0 ? 0x01 : 0) |
      (aligned ? 0 : 0x02) |
      (oblique === 0 ? 0x04 : 0) |
      (rotation === 0 ? 0x08 : 0) |
      (widthFactor === 1 ? 0x10 : 0) |
      0x20 |
      (hCode === 0 ? 0x40 : 0) |
      (vCode === 0 ? 0x80 : 0),
    elevation,
    insertion: [insertion.x, insertion.y],
    alignment: aligned ? [anchor.x, anchor.y] : [insertion.x, insertion.y],
    extrusion: FLAT,
    thickness: 0,
    oblique,
    rotation,
    height,
    widthFactor,
    generation: 0,
    hAlign: hCode,
    vAlign: vCode,
  };
}

/** §13's `TD` stamp — Julian day and milliseconds into it. */
function julian(date: Date): DwgJulianDate {
  const ms = date.getTime();
  const days = ms / 86_400_000 + 2_440_587.5;
  const day = Math.floor(days);
  return { day, milliseconds: Math.round((days - day) * 86_400_000) };
}

/**
 * Writes `drawing`'s model space as an `AC1032` DWG.
 *
 * Returns the bytes and the loss report. ⚠ `bytes` is null only when the
 * container itself refuses, which needs a drawing with no sections — impossible
 * here, since the tables are always written.
 */
/**
 * The entity types `exportDwg`'s switch writes.
 *
 * ⚠⚠ **This set and that switch MUST agree**, and the same point is made about
 * `hasThreeDmContent` in `threeDmExport.ts` and `hasMeshBodies` in `mesh.ts`.
 * If the set is wider, Draft opens a save dialog and then writes a file with no
 * geometry in it; if it is narrower, Draft refuses an export it could have done.
 * `dwgExport.test.ts` holds the two together by asking both about one entity of
 * every type Draft has.
 */
export const DWG_WRITTEN_TYPES: readonly EntityType[] = [
  "line",
  "circle",
  "arc",
  "point",
  "polyline",
  "text",
  "blockref",
  "ellipse",
  "spline",
  "hatch",
  "dimension",
  // ⚠ Since 2026-10-02, as a polyface mesh — see `emitSolid`.
  "solid",
];
const DWG_WRITABLE: ReadonlySet<string> = new Set(DWG_WRITTEN_TYPES);

/**
 * The characters a DWG block name may not hold.
 *
 * ⚠⚠ **INFERRED, not measured**: this is the documented set for named
 * objects, and no name in the 21-drawing corpus contains one — which is what a
 * rule enforced at creation would produce, and is not evidence of the rule.
 * Draft's BLOCK command refuses only an empty or taken name, so a drafter's
 * `DOOR/WINDOW` reaches this writer. ⚠ `*` is on it because a leading one is
 * how §20.4.52 spells an ANONYMOUS block; see {@link dwgBlockName}.
 */
const DWG_NAME_FORBIDDEN = /[<>\/\\":;?*|,=`]/;

/**
 * The names Draft's two importers give an anonymous block: `*U18` from a DXF,
 * whose numbering the DXF exporter invented; `*U`, or `*U#1a2` from a DWG,
 * which stores every anonymous name bare — see `dwgImport`'s *"ANONYMOUS
 * BLOCKS SHARE A NAME"*.
 */
const ANONYMOUS_NAME = /^\*([A-Za-z])(\d+|#[0-9a-fA-F]+)?$/;

/**
 * ⛔ **An anonymous block's BLOCK ENTITY name: its bare name and its 0-based
 * place in the BLOCK CONTROL's counted entries** — `*D2` for the third entry.
 * Ruled 2026-10-03 (Q9).
 *
 * ⚠⚠ The HEADER stays bare (`*D`, `*U`, `*Paper_Space`); only the BLOCK carries
 * the number. Measured 2026-10-03 over `~/Dev/Test files/CAD/`: every
 * anonymous BLOCK in `basement.dwg` (126 headers) and `6200-004 GUEST
 * ROOM.dwg` — `*D`, `*U` and a second `*Paper_Space` alike — is numbered by
 * exactly this rule, gaps included where a named definition holds the place
 * (`basement.dwg`: `*D2`…`*D5`, `*Paper_Space14`, `*U18`, `*D28`). And
 * the reference application's re-save of Draft's sample named its two `*D`
 * BLOCKs `*D2` and `*D3` — the sample's control lists `MARK`, `ROOM`, then
 * the two (`dwgRefappResaveDimensions.test.ts`), which is why they were not
 * 1 and 2.
 *
 * ⚠ The control does not count `*Model_Space` or the active `*Paper_Space`
 * (§20.4.51), so neither is ever numbered.
 */
export function dwgAnonymousBlockName(bare: string, controlPosition: number): string {
  return `${bare}${controlPosition}`;
}

/** A name {@link dwgBlockName} would write unchanged — not anonymous, nothing to clean. */
function dwgBlockNameIsClean(name: string): boolean {
  return !ANONYMOUS_NAME.test(name) && name !== "" && name.trim() === name && !DWG_NAME_FORBIDDEN.test(name);
}

/**
 * The name a definition is written under, and whether it is anonymous.
 *
 * ⚠⚠ **An anonymous block goes back out AS ONE — `*U`, the bare letter**, with
 * §20.4.52's anonymous bit set: that is how every one of the corpus's 155
 * anonymous definitions is stored (all `*D…` or `*U…`, the bit set on each), and
 * the `#1a2` Draft appended on the way in is Draft's own invention for a unique
 * id. Not counted as a rename: the drafter never chose that name.
 *
 * ⚠ Any other name keeps its spelling, with a forbidden character turned into
 * `_`, and is made unique case-insensitively with a `_2`, `_3` suffix — two
 * symbol-table records under one name is a table no reader can index. `used`
 * is updated in place.
 */
function dwgBlockName(wanted: string, used: Set<string>): { name: string; anonymous: boolean } {
  const anonymous = ANONYMOUS_NAME.exec(wanted);
  if (anonymous) return { name: `*${anonymous[1]!.toUpperCase()}`, anonymous: true };
  const base = wanted.replace(new RegExp(DWG_NAME_FORBIDDEN.source, "g"), "_").trim() || "_";
  let name = base;
  for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base}_${k}`;
  used.add(name.toLowerCase());
  return { name, anonymous: false };
}

/**
 * Is there anything in `drawing` this writer can put in a DWG?
 *
 * ⚠ Asked BEFORE the save dialog by `saveFormats.ts`, which is the whole reason
 * it exists separately from the export — `meshCommands.ts` records that the
 * refusal-after-the-chooser ordering was lost once to a delegation, and
 * "finding that out at the save prompt wastes the drafter's decision about where
 * to put it."
 */
export function hasDwgContent(drawing: Drawing): boolean {
  /**
   * ⛔ A SHEET holding anything is content: every sheet is then written as a
   * LAYOUT, so a drawing whose only work is on a sheet saves — `exportDwg`'s
   * `sheets`, and `dwgSheetsToWrite`'s rule for both.
   */
  if (dwgSheetsToWrite(drawing.layouts()).write) return true;
  for (const e of drawing.modelSpace().all()) {
    /**
     * ⚠ A block reference is the first writable type with an unwritable case
     * (a TAGGED text was, until it began going out as an ATTDEF on
     * 2026-09-23): one naming an EXTERNAL reference, or a
     * definition the drawing does not have, is skipped by the switch — see its
     * `blockref` arm. ⚠ A reference to an EMPTY definition is still written,
     * and so still counts: the INSERT and its BLOCK go out, placing nothing.
     */
    if (e.type === "blockref") {
      const def = drawing.block(e.definitionId);
      if (!def || def.source) continue;
    }
    /**
     * ⚠ And three more, each the switch's own test asked here rather than
     * restated: a MASKING hatch and a hatch with no loop that encloses
     * anything are skipped (`hatchMask`, `hatchEmpty`), and a spline with no
     * curve to write is skipped (`splineInvalid`).
     */
    if (e.type === "hatch" && (e.mask || dwgHatchPaths(e.loops).length === 0)) continue;
    if (e.type === "spline" && dwgSplineOf(e) === null) continue;
    /** ⚠ And the solid arm's: a body with nothing to mesh, or too much for one polyface. */
    if (e.type === "solid" && typeof dwgPolyfaceOf(solidFacesOf(e, DWG_SOLID_TOLERANCE)) === "string") continue;
    /**
     * ⚠ And the dimension arm's: a kind no DIMENSION record holds is counted
     * and not written (`dimensionKind`), and so is one Draft draws nothing for
     * (`dimensionEmpty`) — `emitDimension`'s two tests, asked the same way.
     */
    if (e.type === "dimension") {
      if (dwgDimensionType(e.dimType) === null || dwgDimensionRecord(e) === null) continue;
      const picture = dimensionPicture(e, {
        dimStyle: (id) => drawing.dimStyle(id),
        formatMeasurement: drawing.formatMeasurement,
      });
      if (!picture) continue;
    }
    if (DWG_WRITABLE.has(e.type)) return true;
  }
  return false;
}

export function exportDwg(drawing: Drawing, options: DwgExportOptions = {}): DwgExportResult {
  /** ⛔ MAT-6: what of the material table goes out, decided before anything is written. */
  const materialPlan = planDwgMaterials(drawing.materials());
  /**
   * ⛔ §9's sheets, in tab order — written only when there is one, so a
   * drawing without sheets is the file it always was (see `DwgExportResult.sheets`).
   */
  const sheetPlan = dwgSheetsToWrite(drawing.layouts());
  const layouts = sheetPlan.write ? drawing.layouts() : [];
  const result: DwgExportResult = {
    bytes: null,
    entities: 0,
    layers: 0,
    blocks: 0,
    sheets: 0,
    sheetEntities: 0,
    unsupported: new Map(),
    approximated: new Map(),
    skipped: new Map(),
    omitted: [
      // ⚠ Since 2026-10-02 a drawing WITH sheets writes them — a LAYOUT each,
      // `Model`'s, their paper spaces and their viewports. One without writes
      // no LAYOUT, and `*Paper_Space`'s BLOCK_HEADER, BLOCK and ENDBLK empty,
      // as before: every drawing has them and `writeDwgBlockHeader` needs the pair.
      ...(layouts.length ? [] : ["layouts", "paperSpaceContent"]),
      "viewTable",
      "ucsTable",
      "vportTable",
      "mlineStyles",
      // ⚠ Only when the drawing has no materials: then the three every
      // real drawing holds are not written either — see `planDwgMaterials`.
      ...(materialPlan ? [] : ["materials"]),
      "visualStyles",
      "annotationScales",
      "classes",
      "preview",
      "appInfoEntries",
    ],
    materialsNotWritten: materialPlan?.refused ?? 0,
    materialLosses: materialPlan?.losses ?? new Set(),
    materialsRenamed: materialPlan?.renamed ?? [],
  };
  // ⚠ Counted per SHEET — see `dwgSheetsToWrite` for which empty sheets are not news.
  if (sheetPlan.emptyDropped) result.skipped.set("sheetsEmpty", sheetPlan.emptyDropped);

  /**
   * ⛔ §7.7's GROUPS are not written (no GROUP objects, no `ACAD_GROUP`
   * entries), and until 2026-10-02 that was not said either (review list 3.18).
   * Counted once per GROUP under `approximated` — each member went out, loose,
   * which is "something other than what it was". Model space and block
   * definitions, which is what this writer writes.
   */
  const groups = groupNames([...drawing.modelSpace().ordered(), ...drawing.blocks().flatMap((b) => b.entities)]);
  if (groups.length) result.approximated.set("groups", groups.length);

  /** Handle → the object's bytes, built in ascending handle order. */
  const objects = new Map<number, Uint8Array>();
  let nextHandle = FIRST_FREE_HANDLE;
  const allocate = (): number => nextHandle++;

  /* ---- 1. the layer table ---- */

  /**
   * ⚠⚠ **Layer `0` is written whether or not the drawing has one, and it keeps
   * handle 16.** §9's `CLAYER` has to name a layer, `BLOCK_RECORD`'s BLOCK and
   * ENDBLK entities have to sit on one, and every real drawing has a layer
   * called `0`. A drawing whose layers were all renamed
   * would otherwise produce a file whose entities name a layer that is not there.
   */
  const layerHandles = new Map<string, number>();
  const layerObjects: { handle: number; layer: Layer | null }[] = [];
  const byId = new Map(drawing.layers().map((l) => [l.id, l]));
  const zero = byId.get(DEFAULT_LAYER_ID) ?? null;
  layerHandles.set(DEFAULT_LAYER_ID, FIXED.layerZero);
  layerObjects.push({ handle: FIXED.layerZero, layer: zero });
  for (const layer of drawing.layers()) {
    if (layer.id === DEFAULT_LAYER_ID) continue;
    const handle = allocate();
    layerHandles.set(layer.id, handle);
    layerObjects.push({ handle, layer });
  }

  const layerWrites: { layer: Layer | null; write: (material: DwgWriteHandleRef) => void }[] = [];
  for (const { handle, layer } of layerObjects) {
    const state = layer ? layerState(layer, (id) => byId.get(id)) : null;
    if (layer && !state!.on) note(result.approximated, "layerOff");
    if (layer && layer.linetype !== "Continuous") note(result.approximated, "layerLinetype");
    /**
     * ⚠⚠ **ONLY A LINEWEIGHT THE DRAFTER MOVED OFF THE DEFAULT.** No lineweight
     * is written at all — see `layerValues` — so counting every layer would put
     * a loss line on every drawing and teach a drafter to ignore the channel.
     * `threeDmExport.ts` made the same call for the same reason: asserting
     * `plotWeight` on every layer would have that writer tell the 3DM authoring
     * application a lineweight nobody chose.
     */
    if (layer && layer.lineweight !== DEFAULT_LINEWEIGHT) {
      note(result.approximated, "layerLineweight");
    }
    if (layer && layer.parent !== undefined) note(result.approximated, "layerNesting");
    /**
     * ⚠ WRITTEN LAST, once the materials have handles: a LAYER names its
     * material (§20.4.54's material handle, code 5 — `Global` on every layer
     * of all seven R2007+ fixtures; the layer's own `Layer.material` here when
     * that material is written), and the materials are allocated after
     * everything else so a drawing with them numbers every other object as it
     * would without them.
     */
    layerWrites.push({ layer, write: (material) => objects.set(
      handle,
      writeDwgLayer(
        {
          head: head(handle),
          ...leading(FIXED.layerControl, DWG_REF_SOFT_POINTER),
          name: layer ? layer.name : DEFAULT_LAYER_ID,
          // ⚠ 0 and 256 are the only two values 848 real layers take, and both
          // are two-bit `BS` codes. 0 is "not from an xref" once the reader's
          // subtract-one is applied.
          xrefIndexRaw: 0,
          values: state
            ? layerValues(state.frozen, state.locked, state.plot)
            : layerValues(false, false, true),
          color: layerColor(layer ? layer.color : BY_BACKGROUND),
          xrefBlock: nullRef(DWG_REF_HARD_POINTER),
          // §20.4.54: *"by default points to PLACEHOLDER with handle 0x0f"*.
          plotStyle: ref(DWG_REF_HARD_POINTER, FIXED.placeholder),
          material,
          // ⚠ Every layer is `Continuous`; see `layerLinetype` above.
          linetype: ref(DWG_REF_HARD_POINTER, FIXED.ltypeContinuous),
          // ⛔ R2013+ stores a fifth trailing NULL and R2010 does not — measured
          // on 290 against 558. `writeDwgLayer` refuses the wrong one.
          unknownRef: nullRef(DWG_REF_HARD_POINTER),
        },
        true,
      ),
    ) });
  }
  result.layers = layerObjects.length;

  /* ---- 1b. the text style table ---- */

  /**
   * ⚠⚠ **EVERY STYLE, BEFORE ANY ENTITY, because a text's handle stream names
   * its STYLE** and the handles are allocated in ascending order — a style
   * allocated after the text that points at it would still be legal, and would
   * be the one place in this writer where a reference points FORWARD.
   *
   * ⚠⚠ **`Standard` keeps handle 17 whatever the drawing calls its styles.**
   * §9's `TEXTSTYLE` and `DIMTXSTY` name 17, the template numbers it 17, and
   * every real drawing has a `Standard`. So the Draft style NAMED
   * `Standard` — case-insensitively, since DWG table names are — is written
   * there; a drawing with none gets the record this writer always wrote, the
   * shipped `txt` font, which is exactly the reference `Standard` (the corpus
   * reads `txt`, fixed height 0, last height 0.2 in all five drawings).
   *
   * ⚠ A second style whose name differs only by case would be a second record
   * with one name, which a symbol table cannot hold. Its texts are pointed at
   * the first. ⚠ **Not reachable through Draft's own STYLE command**, which
   * matches a typed name case-insensitively and edits that style rather than
   * adding a second (`textCommands.ts`, `styles.find(... toLowerCase() ...)`),
   * so this guards imported or hand-edited data, not a path a drafter takes.
   */
  const styleHandles = new Map<string, number>();
  const styleRecords: { handle: number; name: string; style: TextStyle | null }[] = [];
  {
    const byLowerName = new Map<string, number>();
    const all = drawing.textStyles();
    const standard = all.find((s) => s.name.toLowerCase() === "standard") ?? null;
    styleRecords.push({ handle: FIXED.styleStandard, name: "Standard", style: standard });
    byLowerName.set("standard", FIXED.styleStandard);
    if (standard) styleHandles.set(standard.id, FIXED.styleStandard);
    for (const s of all) {
      if (s === standard) continue;
      const key = s.name.toLowerCase();
      const existing = byLowerName.get(key);
      if (existing !== undefined) {
        styleHandles.set(s.id, existing);
        continue;
      }
      const handle = allocate();
      byLowerName.set(key, handle);
      styleHandles.set(s.id, handle);
      styleRecords.push({ handle, name: s.name, style: s });
    }
  }
  /**
   * The STYLE a text points at. ⚠ Through `drawing.textStyle`, which falls back
   * to the default style for an id the table does not have — the same answer the
   * renderer gets, so the file names the style the screen drew with.
   */
  const styleOf = (e: TextEntity): { style: TextStyle; handle: number } => {
    const style = drawing.textStyle(e.styleId);
    return { style, handle: styleHandles.get(style.id) ?? FIXED.styleStandard };
  };

  /* ---- 2. the entities ---- */

  /** Extents, accumulated from what is actually WRITTEN. */
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number): void => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const modelSpace: Space = { owner: null, owned: [], grow, written: 0, attributeDefinitions: 0 };

  /** One record, into the objects map and onto its space's owned list. */
  const put = (space: Space, built: { handle: number; bytes: Uint8Array }): void => {
    objects.set(built.handle, built.bytes);
    space.owned.push(built.handle);
  };

  /* ---- 2a. which block definitions go out, under which names ---- */

  /**
   * One BLOCK_HEADER this writer will produce — a Draft definition, or one
   * parameter set of a §17.6 component.
   *
   * ⚠ The handles are 0 until {@link records} is walked after model space —
   * see "2b" — and nothing reads them before then: an INSERT's bytes wait in
   * {@link pending} for exactly that reason.
   */
  interface BlockRecord {
    /** The name written — see {@link dwgBlockName}. */
    name: string;
    /** §20.4.52's anonymous bit — a `*U`/`*D` name an importer brought in. */
    anonymous: boolean;
    basePoint: { x: number; y: number };
    /** What the definition DRAWS — for a component, at this record's parameters. */
    entities: readonly Entity[];
    /**
     * ATTDEFs written into it — §20.4.52's *has attributes* bit. ⚠ Known only
     * once its contents are written, in "2b".
     */
    attributeDefinitions: number;
    header: number;
    block: number;
    endBlock: number;
    owned: readonly number[];
    /** Every INSERT naming this record, in allocation — ascending — order. */
    inserts: number[];
  }

  const records: BlockRecord[] = [];
  const recordByDefinition = new Map<string, BlockRecord>();
  const recordByVariant = new Map<string, BlockRecord>();
  /**
   * ⚠ Lower-cased, because a DWG symbol table is case-insensitive — the same
   * reason `byLowerName` does this for STYLE. The two spaces are reserved.
   */
  const usedNames = new Set<string>(["*model_space", "*paper_space"]);
  /**
   * §17.6's components — **the DXF writer's own pre-pass, shared** (see below);
   * here first because the arrowheads are counted over their contents too.
   */
  const components = componentRecords(drawing);
  /**
   * ⛔⛔ **The arrowhead BLOCKS this drawing names** (fix/092) — each style's
   * `DIMBLK` and `DIMLDRBLK` and each dimension's `DSTYLE` `DIMBLK`
   * (`arrowBlocksUsed`, the DXF writer's rule), counted over every dimension
   * the writer can meet: model space, every sheet, every definition and every
   * component variant. Their names are RESERVED here, before a drafter's
   * claims one, so a drafter's own `_DOT` is the block that moves — the DXF
   * writer's `DxfBlockNames` order. ⚠ A dimension this walk missed cannot
   * corrupt the file: its arrow has no handle and is counted `unheld`.
   */
  const arrowKinds = (() => {
    const units = options.units ?? DEFAULT_UNITS;
    // ⚠ The style a dimension's record states: the first of its name's, ignoring case — `dimStyleRecords`' rule.
    const recordStyle = (id: string): DimStyle => {
      const name = drawing.dimStyle(id).name.toLowerCase();
      return drawing.dimStyles().find((s) => s.name.toLowerCase() === name) ?? drawing.dimStyle(id);
    };
    const anywhere: Entity[] = [
      ...drawing.modelSpace().all(),
      ...layouts.flatMap((l) => [...l.space.all()]),
      ...drawing.blocks().flatMap((def) => (def.source ? [] : def.graph ? componentContents(def, {}) : def.entities)),
      ...components.extra.flatMap((v) => v.entities),
    ];
    const overrides: DimOverrideVar[] = [];
    for (const e of anywhere) {
      if (e.type !== "dimension") continue;
      const drawn = resolveDimStyle(drawing.dimStyle(e.styleId), e.overrides, e.dimType);
      overrides.push(...dimOverrideVars(recordStyle(e.styleId), drawn, units));
    }
    return arrowBlocksUsed(drawing.dimStyles(), overrides);
  })();
  for (const [kind, name] of ARROW_BLOCKS) if (arrowKinds.has(kind)) usedNames.add(name.toLowerCase());
  /**
   * ⚠ A drafter's name that needs no cleaning CLAIMS itself first, so a
   * cleaned name that lands on it is the one that moves — `DOOR/WINDOW` becomes
   * `DOOR_WINDOW_2` beside a real `DOOR_WINDOW`, rather than the untouched name
   * being the one renamed. A second claim to one name — which Draft's BLOCK
   * refuses, and an imported file need not — goes through the cleaning path.
   */
  const claimed = new Set<string>();
  for (const def of drawing.blocks()) {
    if (def.source || !dwgBlockNameIsClean(def.name) || usedNames.has(def.name.toLowerCase())) continue;
    usedNames.add(def.name.toLowerCase());
    claimed.add(def.id);
  }
  const makeRecord = (
    wanted: string,
    isClaimed: boolean,
    basePoint: { x: number; y: number },
    entities: readonly Entity[],
    countRename: boolean,
  ): BlockRecord => {
    const { name, anonymous } = isClaimed ? { name: wanted, anonymous: false } : dwgBlockName(wanted, usedNames);
    if (countRename && !anonymous && name !== wanted) note(result.approximated, "blockRenamed");
    const record: BlockRecord = {
      name,
      anonymous,
      basePoint,
      entities,
      attributeDefinitions: 0,
      header: 0,
      block: 0,
      endBlock: 0,
      owned: [],
      inserts: [],
    };
    records.push(record);
    return record;
  };

  /**
   * §17.6 — one record per parameter set a reference actually uses, **the
   * DXF writer's own pre-pass, shared**, so the two formats cannot come to
   * disagree about which variants exist. See `componentRecords.ts` for why a
   * retuned door exported as its definition would be a wrong dimension.
   */
  for (const def of drawing.blocks()) {
    /**
     * ⛔ **An EXTERNAL REFERENCE is not written, and not bound either.** §20.4.52's
     * xref branch is refused by `writeDwgBlockHeader` — its field list has no
     * measurement behind it — and writing the definition as an ordinary block
     * would turn a live reference to another file into a frozen copy of it.
     * Counted per definition, as `externalReference`.
     */
    if (def.source) continue;
    /**
     * ⚠ A component's own record is what a reference at the DEFAULTS draws —
     * `componentContents` with no overrides, the walk `flattenBlockRef` makes
     * — rather than the stored `entities`, which are documented to be the same
     * thing and are not what the screen reads.
     */
    const entities = def.graph ? componentContents(def, {}) : def.entities;
    /**
     * ⚠ Counted once per component DEFINITION, however many parameter sets it
     * went out as: what the drafter loses is that THIS component can no longer
     * be retuned, which is one fact whether three doors were widened or none.
     */
    if (def.graph) note(result.approximated, "components");
    recordByDefinition.set(
      def.id,
      makeRecord(def.name, claimed.has(def.id), def.basePoint, entities, true),
    );
  }
  for (const variant of components.extra) {
    const def = drawing.block(variant.definitionId);
    // ⚠ The variant's suffix, under the definition's NAME rather than its id.
    const suffix = variant.name.slice(variant.definitionId.length);
    recordByVariant.set(
      variant.name,
      makeRecord(`${def?.name ?? variant.definitionId}${suffix}`, false, variant.basePoint, variant.entities, false),
    );
  }

  /** The record a reference names — or why there is none. */
  const recordFor = (e: BlockRefEntity): BlockRecord | "missing" | "external" => {
    const def = drawing.block(e.definitionId);
    if (!def) return "missing";
    if (def.source) return "external";
    const own = recordByDefinition.get(def.id)!;
    if (!def.graph) return own;
    const name = components.nameFor(e);
    return name === def.id ? own : (recordByVariant.get(name) ?? own);
  };

  /** An INSERT whose handle is fixed and whose bytes wait for its BLOCK_HEADER's. */
  interface PendingInsert {
    handle: number;
    ref: BlockRefEntity;
    record: BlockRecord;
    layerHandle: number;
    space: Space;
    /** Its ATTRIBs and their SEQEND, already written — see {@link emitAttributes}. */
    attributes: { attributes: number[]; seqend: number } | null;
  }
  const pending: PendingInsert[] = [];

  /**
   * §20.4.9's INSERT.
   *
   * ## ⚠⚠ WHAT IS WRITTEN AS THE REAL FILES HAVE IT — measured over 557 real INSERTs
   *
   * - **The scale code.** `11` for (1, 1, 1) on 147 of 147; `10`, one double,
   *   for every other uniform scale, 334 of 334; `00` for the rest, 76 of 76.
   *   **`01` on none**, so it is never chosen here — see `dwgEntityWriter2.ts`,
   *   whose writer refuses a code that cannot carry its scale.
   * - **The BLOCK_HEADER reference** is code 5, a hard pointer, spelled
   *   absolutely — 557 of 557, including the 120 that name anonymous blocks.
   * - **The extrusion** is a plain `3BD` of (0, 0, 1) on 557 of 557.
   *
   * ⚠⚠ **Z is not a value Draft holds** — a reference is a 2D placement and its
   * scale is `{ x, y }`. It is X when the placement is uniform and 1 when it
   * is not, **`dxf.ts`'s own rule for group 43**, so a mirror (`-1, 1`) is not
   * also mirrored in Z and the two writers say the same thing.
   *
   * ⚠⚠ **A NON-UNIFORM scale is written exactly as stored** — `{x: 2, y: 1}`
   * is 2 × 1 in the DWG, as in the DXF. Until 2026-09-23 Draft's own screen
   * drew it 2 × 2 (`transformEntityBy` decomposed with a uniform factor), so
   * the file was faithful and the picture was not; `transformEntityParts` now
   * draws the stretch, and the two agree.
   */
  const insertBytes = (p: PendingInsert): Uint8Array => {
    const { x, y } = blockScale(p.ref.scale);
    const scale: [number, number, number] = [x, y, x === y ? x : 1];
    const scaleCode = x === 1 && y === 1 ? 3 : x === y ? 2 : 0;
    const common = commonOf(DWG_TYPE_INSERT, p.handle, p.ref, p.space);
    return dwgAssembleEntity(
      DWG_TYPE_INSERT,
      (w, preamble) =>
        writeDwgInsert(
          w,
          { ...common, preamble },
          {
            insertion: [p.ref.at.x, p.ref.at.y, 0],
            scaleCode,
            scale,
            // ⚠ RADIANS both sides, like the ARC's angles.
            rotation: p.ref.rotation ?? 0,
            extrusion: FLAT,
            // ⚠ §20.4.9's group 66, and the owned count stored only behind it.
            hasAttributes: p.attributes !== null,
            ownedCount: p.attributes?.attributes.length ?? 0,
          },
          true,
          true,
        ),
      [],
      /**
       * ⚠⚠ **After the BLOCK_HEADER: each ATTRIB, then the SEQEND — all code 3,
       * hard owners, spelled ABSOLUTELY**, as every one of the 65 real INSERTs
       * with attributes writes them, 507 ATTRIBs and 65 SEQENDs. The owner
       * slot's relative spellings do not reach here.
       */
      entityHandles(p.space, p.handle, p.layerHandle, [
        { code: DWG_REF_HARD_POINTER, value: p.record.header },
        ...(p.attributes
          ? [
              ...p.attributes.attributes.map((h) => ({ code: DWG_REF_HARD_OWNER, value: h })),
              { code: DWG_REF_HARD_OWNER, value: p.attributes.seqend },
            ]
          : []),
      ]),
    );
  };

  const layerOf = (e: Entity): number => layerHandles.get(e.layerId) ?? FIXED.layerZero;

  /**
   * ⚠ `own` is the DRAFT object the record comes from, whose hidden flag and
   * transparency the record carries.
   */
  const emitLine = (
    space: Space,
    a: { x: number; y: number },
    b: { x: number; y: number },
    layerHandle: number,
    own: Entity,
  ): void => {
    const handle = allocate();
    const common = commonOf(DWG_TYPE_LINE, handle, own, space);
    put(space, {
      handle,
      bytes: dwgAssembleEntity(
        DWG_TYPE_LINE,
        (w, preamble) =>
          writeDwgLine(
            w,
            { ...common, preamble },
            {
              start: [a.x, a.y, 0],
              end: [b.x, b.y, 0],
              // ⚠ §20.4.21's *"Z's are zero"* bit, and it is a CHOICE rather
              // than a derivation: a flat line can be written either way, 130
              // bits apart, and both read back as z = 0. Draft's curves are
              // planar by construction, so the short form is always correct
              // here and is what real files hold for a flat line.
              zerosZ: true,
              thickness: 0,
              extrusion: FLAT,
            },
            true,
            true,
          ),
        [],
        entityHandles(space, handle, layerHandle),
      ),
    });
    space.grow(a.x, a.y);
    space.grow(b.x, b.y);
  };

  const emitArc = (
    space: Space,
    center: { x: number; y: number },
    radius: number,
    start: number,
    end: number,
    layerHandle: number,
    own: Entity,
  ): void => {
    const handle = allocate();
    const common = commonOf(DWG_TYPE_ARC, handle, own, space);
    put(space, {
      handle,
      bytes: dwgAssembleEntity(
        DWG_TYPE_ARC,
        (w, preamble) =>
          writeDwgArc(
            w,
            { ...common, preamble },
            {
              center: [center.x, center.y, 0],
              radius,
              thickness: 0,
              extrusion: FLAT,
              // ⚠ RADIANS. The DXF twin prints degrees and Draft stores radians.
              startAngle: start,
              endAngle: end,
            },
            true,
            true,
          ),
        [],
        entityHandles(space, handle, layerHandle),
      ),
    });
    space.grow(center.x - radius, center.y - radius);
    space.grow(center.x + radius, center.y + radius);
  };

  /**
   * One Draft text, as an MTEXT or as TEXTs.
   *
   * ## ⛔⛔ WHICH RECORD, AND WHY THE SPLIT IS NOT A PREFERENCE
   *
   * `mtextAttachment` — `dxf.ts`'s, shared so the two writers cannot disagree —
   * answers for `top`, `middle` and `bottom` and returns null for `baseline`.
   * **MTEXT hangs its block off the insertion point by the block's top, middle
   * or bottom; there is no attachment meaning "the first line's baseline".**
   * TEXT is the opposite: its insertion point IS the baseline, and it cannot
   * hold a second line. So:
   *
   * | Draft | written as | exact? |
   * |---|---|---|
   * | top / middle / bottom, any lines, any wrap, any runs | one MTEXT | yes, bar the runs `mtextContent` cannot spell |
   * | baseline, one line | one TEXT | yes |
   * | baseline, several lines | one TEXT per line, `LINE_SPACING` apart | ⚠ counted — `textLines` |
   * | baseline with a wrap width | TEXT, unwrapped | ⚠ counted — `textWrap` |
   * | baseline with runs | TEXT, plain | ⚠ counted — `textFormatting` |
   *
   * ⚠ That is `dxf.ts`'s own split for R2000, with one difference that is a
   * correction rather than a choice: **the DXF writer sends a one-line
   * top/middle/bottom text to TEXT with a vertical code, and a wrap width on it
   * was dropped with nothing said.** Here every text MTEXT can anchor goes to
   * MTEXT, which carries the wrap width and whose three anchors `dxf.ts`
   * records as exact against `textRenderer.ts`. ⚠ `dxf.ts` closed its half on
   * 2026-09-23 the narrow way: a one-line text WITH a wrap width goes to MTEXT
   * there too, and one without still goes to TEXT.
   *
   * ## ⚠⚠ THE NUMBERS DRAFT DOES NOT HAVE — header item 8
   *
   * 1. **An MTEXT's extents height and width.** Undocumented, absent from DXF,
   *    non-zero on all 1,039 real MTEXTs, and they are the ink's measured size —
   *    a single line's height runs 1.00 to 2.11 times the text height across 995
   *    unwrapped one-line MTEXTs, median 1.028. Draft has no font metrics
   *    headlessly, so they are `estimateTextWidth`'s deliberate over-estimate and
   *    one line-pitch per extra line. **`readDwgMText` discards both**, so
   *    nothing here can see whether another reader minds.
   * 2. **A centred or right TEXT's insertion point.** Measured on 224 real
   *    ATTRIB and ATTDEF bodies — which share this record — every justified one
   *    stores its ALIGNMENT point and an insertion point that differs from it:
   *    the left end of the baseline, which the writing application computes
   *    from the glyphs.
   *    Draft cannot, so the insertion is the anchor moved back along the
   *    baseline by the estimated width, and the ALIGNMENT point carries the
   *    exact anchor. ⚠ Which of the two a reader draws from on open is not
   *    settled here; it is on the checklist in `samples/README.md`.
   * 3. **MTEXT line spacing.** Draft puts lines `LINE_SPACING` (1.4) heights
   *    apart; the format's factor 1 is 5/3 of a height — measured off four
   *    two-line MTEXTs in the corpus, whose extents exceed a one-line MTEXT's by
   *    exactly 2.5 at height 1.5. So the factor written is 1.4 ÷ 5/3 = 0.84, in
   *    the *"at least"* style every real MTEXT uses (1, on 1,039 of 1,039).
   *
   * ## ⚠ WHAT IS WRITTEN AS THE REAL FILES HAVE IT
   *
   * - **TEXT's `DataFlags`** set a bit for exactly the fields at their default.
   *   The 6 real left/baseline ATTRIB and ATTDEF bodies are `0xff` — nothing
   *   stored — and every one of the 218 justified ones clears `0x02` to store
   *   the alignment point. Both shapes are reproduced.
   * - **The width factor and oblique are the STYLE's, on the TEXT as well.** A
   *   TEXT carries its own copy (§20.4.3's 41 and 51) and draws with that, not
   *   with the style's; Draft draws every text with its style's. Written to
   *   both, so the two agree in other CAD programs as they do in Draft.
   * - **The handle tails**, measured: every real ATTRIB/ATTDEF (224 of 224)
   *   ends `…layer, style`, both code 5; every real non-annotative R2018 MTEXT
   *   (594 of 594) ends `…layer, style, 5:0` — the null registered-application
   *   handle §20.4.46 puts inside the *"not annotative"* block — and none of the
   *   36 annotative ones has it.
   * - **The R2018 "not annotative" block** takes the values all 594 real ones
   *   carry: version 4, default flag set, the seven redundant fields equal to
   *   their first-block twins, no columns.
   *
   * ⚠ Fields go out as the text they last showed and are counted — the loss
   * `dxf.ts` reports as `fields`. A background mask is counted and NOT written:
   * §20.4.46's background block is on the wire only behind flags that **0 of
   * 1,039 real MTEXTs set**, and a first-ever branch is not what to put in front
   * of another program to carry a readability aid.
   */
  const emitText = (space: Space, e: TextEntity, layerHandle: number): void => {
    const { style: named, handle: styleHandle } = styleOf(e);
    /**
     * ⚠ §7.4's STRETCH and LEAN fold in here (`effectiveTextStyle`), so a TEXT
     * record's own width factor and oblique — §20.4.3's 41 and 51, which the
     * reader draws with — are what Draft draws with. The STYLE record the text
     * points at is untouched; only this text's copy differs.
     */
    const style = effectiveTextStyle(named, e);
    const styleRef: DwgHandleRef = { code: DWG_REF_HARD_POINTER, value: styleHandle };
    const height = e.height;
    const rotation = e.rotation ?? 0;
    const elevation = e.elevation ?? 0;
    const widthFactor = style.widthFactor;
    // ⚠ DEGREES in Draft's style and RADIANS in §20.4.3, as in the STYLE record.
    const oblique = (style.obliqueAngle * Math.PI) / 180;

    if (e.fields?.length) note(result.approximated, "textFields");
    if (e.background) note(result.approximated, "textBackground");

    const attachment = mtextAttachment(e);
    if (attachment !== null) {
      // ⚠ The STYLE's underline has no STYLE field in DWG either — §20.4.56 has
      // none — so it goes with the runs `mtextContent` cannot spell.
      if (style.underline || mtextRunLoses(e.runs)) note(result.approximated, "textFormatting");
      // ⚠ MTEXT has no width factor or oblique of its own, so a stretched one
      // arrives at its style's proportions — counted, not silently squared up.
      if (style !== named) note(result.approximated, "textStretch");
      const handle = allocate();
      const common = commonOf(DWG_TYPE_MTEXT, handle, e, space);
      const xAxis: [number, number, number] = [Math.cos(rotation), Math.sin(rotation), 0];
      const insertion: [number, number, number] = [e.at.x, e.at.y, elevation];
      const lines = e.content.split("\n");
      const widest = Math.max(0, ...lines.map((l) => estimateTextWidth(l, height, widthFactor)));
      // ⚠ A stored 0 is "no wrap", which is what an absent `wrapWidth` means —
      // `dwgTextEntity` reads it back that way, and so do other readers.
      const rectWidth = e.wrapWidth ?? 0;
      const extentsWidth = e.wrapWidth ?? widest;
      const extentsHeight = height * (1 + (lines.length - 1) * LINE_SPACING);
      const mtext: DwgWriteMText = {
        insertion,
        extrusion: FLAT,
        xAxis,
        rectWidth,
        rectHeight: 0,
        height,
        attachment,
        // ⚠ 1 is left-to-right, the only direction Draft has — and the value
        // `dxf.ts` leaves implicit by omitting group 72.
        drawingDirection: 1,
        extentsHeight,
        extentsWidth,
        text: mtextContent(e.content, e.runs),
        linespacingStyle: 1,
        linespacingFactor: LINE_SPACING / MTEXT_SINGLE_SPACING,
        unknownBit: false,
        backgroundFlags: 0,
        background: null,
        notAnnotative: {
          version: 4,
          defaultFlag: true,
          attachmentPoint: attachment,
          xAxis,
          insertion,
          rectWidth,
          rectHeight: 0,
          extentsWidth,
          extentsHeight,
          columnType: 0,
          columns: null,
        },
        backgroundColorName: null,
        backgroundBookName: null,
      };
      put(space, {
        handle,
        bytes: dwgAssembleEntity(
          DWG_TYPE_MTEXT,
          (w, preamble) => writeDwgMText(w, { ...common, preamble }, mtext, true, true, true),
          dwgMTextStrings(mtext),
          entityHandles(space, handle, layerHandle, [styleRef, { code: DWG_REF_HARD_POINTER, value: 0 }]),
        ),
      });
      space.grow(e.at.x, e.at.y);
      return;
    }

    if (style.underline || hasRuns(e.runs)) note(result.approximated, "textFormatting");
    if (e.wrapWidth !== undefined) note(result.approximated, "textWrap");
    const lines = e.content.split("\n");
    if (lines.length > 1) note(result.approximated, "textLines");
    const hCode = textHCode(e);
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    lines.forEach((line, i) => {
      // ⚠ `dxf.ts`'s own offset for the same split, so the two files agree:
      // each further line one `LINE_SPACING` down the text's own y axis.
      const dy = -i * height * LINE_SPACING;
      const anchor = { x: e.at.x - sin * dy, y: e.at.y + cos * dy };
      // ⚠ This branch is BASELINE by construction: vAlign 0.
      const text = dwgTextBody(anchor, line, { height, rotation, elevation, widthFactor, oblique, hCode, vCode: 0 });
      const handle = allocate();
      const common = commonOf(DWG_TYPE_TEXT, handle, e, space);
      put(space, {
        handle,
        bytes: dwgAssembleEntity(
          DWG_TYPE_TEXT,
          (w, preamble) => writeDwgText(w, { ...common, preamble }, text, true, true),
          // ⛔ The value lives in the STRING stream on R2007+, never the data —
          // see `writeDwgText`. Forgetting it gives a TEXT that says nothing.
          [line],
          entityHandles(space, handle, layerHandle, [styleRef]),
        ),
      });
      space.grow(anchor.x, anchor.y);
    });
  };

  /**
   * One §20.4.5 ATTDEF or §20.4.4 ATTRIB — a Draft placeholder, already in the
   * coordinates of the space it is written into — as its bytes.
   *
   * ## ⚠⚠ WHAT IS WRITTEN AS THE REAL FILES HAVE IT — measured over 870 real attributes
   *
   * Every ATTRIB (507) and ATTDEF (363) in the 21 drawings, decoded through
   * `readDwgAttribute` and a raw handle walk, 2026-09-23:
   *
   * - **the body** — {@link dwgTextBody}; `DataFlags` by the default rule 870
   *   of 870; generation, thickness and elevation 0 and extrusion (0, 0, 1),
   *   870 of 870;
   * - **the collar** — version byte 0 (870 of 870), attribute type 1 where
   *   R2018 has the byte (442 of 442), field length 0 (870 of 870), ATTDEF's
   *   second version byte 0 (363 of 363);
   * - **the lock-position bit SET**, as 694 of 870 are, and **every ATTRIB's
   *   equals its ATTDEF's**, 507 of 507. ⚠ Draft has no lock: a Draft
   *   attribute cannot be moved off its placeholder, which is what a SET bit
   *   says, so 1 is also the faithful value;
   * - **the handle tail** — `…layer, style`, both code 5, 870 of 870;
   * - **the common data** — ByLayer colour, lineweight 29, linetype scale 1,
   *   870 of 870 — `commonOf`'s own defaults.
   *
   * ⚠⚠ **What every real attribute has and these do not: an extension
   * dictionary**, 870 of 870, each holding one `AcDbContextDataManager` —
   * annotation-scale context. This writer produces no extension dictionaries
   * and no annotative objects (`omitted`'s `annotationScales`), and the
   * reference application re-saved Draft's dictionary-less TEXT and MTEXT
   * without adding one.
   *
   * ⚠ §20.4.4's group 70 carries the modes — 1 invisible, 2 constant, 4 verify,
   * 8 preset, `dxf.ts`'s `attFlags` — and **0 of 870 real attributes set any
   * of them**, so the byte's position is proven by 870 records and a non-zero
   * value by none. On the reference-application checklist.
   *
   * ⚠ The TAG is the prompt as well, `dxf.ts`'s group 3: §7.4 records that
   * Draft keeps one field for both.
   */
  const attributeBytes = (type: number, handle: number, space: Space, e: TextEntity, layerHandle: number): Uint8Array => {
    const { style: named, handle: styleHandle } = styleOf(e);
    const style = effectiveTextStyle(named, e);
    const lines = e.content.split("\n");
    /**
     * ⚠ §20.4.4's multi-line attribute embeds a whole MTEXT object, which
     * `writeDwgAttribute` refuses — and 0 of 870 real attributes use it. So a
     * value of several lines keeps its FIRST, as `dxf.ts`'s ATTDEF does, and
     * is counted.
     */
    if (lines.length > 1) note(result.approximated, "attributeLines");
    const text = dwgTextBody(e.at, lines[0]!, {
      height: e.height,
      rotation: e.rotation ?? 0,
      elevation: e.elevation ?? 0,
      widthFactor: style.widthFactor,
      // ⚠ DEGREES in Draft's style and RADIANS in §20.4.3.
      oblique: (style.obliqueAngle * Math.PI) / 180,
      hCode: textHCode(e),
      vCode: textVCode(e),
    });
    const flags =
      (e.attInvisible ? 1 : 0) |
      (e.attMode === "constant" ? 2 : 0) |
      (e.attMode === "verify" ? 4 : 0) |
      (e.attMode === "preset" ? 8 : 0);
    const definition = type === DWG_TYPE_ATTDEF;
    const common = commonOf(type, handle, e, space);
    return dwgAssembleEntity(
      type,
      (w, preamble) =>
        writeDwgAttribute(
          w,
          { ...common, preamble },
          text,
          {
            version: 0,
            attributeType: 1,
            fieldLength: 0,
            flags,
            lockPosition: true,
            definitionVersion: 0,
          },
          true,
          true,
          true,
        ),
      // ⛔ VALUE, TAG, PROMPT — see `dwgAttributeStrings`. An ATTDEF's value is
      // its DEFAULT, which is what Draft's `content` is (§7.4).
      dwgAttributeStrings(type, lines[0]!, e.tag!, definition ? e.tag! : ""),
      entityHandles(space, handle, layerHandle, [{ code: DWG_REF_HARD_POINTER, value: styleHandle }]),
    );
  };

  /**
   * §20.4.5's ATTDEF — a placeholder, in a definition or in model space.
   *
   * ⚠ In model space it is entmode 2 with no owner, as all 75 of the corpus's
   * model-space ATTDEFs are (the block drawings'); in a definition, entmode 0
   * owned by its BLOCK_HEADER, spelled by `dwgHandleRefTo`'s rule — 288 of
   * 288. ⚠ What the text cannot carry is counted as a TEXT's is.
   */
  const emitAttributeDefinition = (space: Space, e: TextEntity, layerHandle: number): void => {
    if (e.fields?.length) note(result.approximated, "textFields");
    if (e.background) note(result.approximated, "textBackground");
    if (drawing.textStyle(e.styleId).underline || hasRuns(e.runs)) note(result.approximated, "textFormatting");
    if (e.wrapWidth !== undefined) note(result.approximated, "textWrap");
    const handle = allocate();
    put(space, { handle, bytes: attributeBytes(DWG_TYPE_ATTDEF, handle, space, e, layerHandle) });
    space.attributeDefinitions++;
    space.grow(e.at.x, e.at.y);
  };

  /**
   * A reference's ATTRIBs and their SEQEND — §20.4.4 and §20.4.8 — written now,
   * so their handles follow the INSERT's; the INSERT's own bytes wait in
   * {@link pending} and name them.
   *
   * ## ⚠⚠ WHAT IS WRITTEN AS THE REAL FILES HAVE IT — measured over 65 INSERTs and their 507 ATTRIBs
   *
   * - **one ATTRIB per non-constant placeholder, in the definition's order**:
   *   every real INSERT carries exactly as many as its block has ATTDEFs (65
   *   of 65), the Nth naming the Nth ATTDEF's tag (507 of 507);
   * - **each ATTRIB on its ATTDEF's layer and in its ATTDEF's style** — 507 of
   *   507 each, **layer `0` included**: 125 ATTRIBs of a layer-0 ATTDEF stay on
   *   `0` under an INSERT on another layer;
   * - **its position** is the placeholder PLACED by the reference —
   *   `refMatrix` and `transformEntityParts`, the pair `flattenBlockRef` and
   *   `dxf.ts`'s `attributesOf` use, so the ATTRIB is where Draft draws it. The
   *   corpus agrees for the exact point: the ATTRIB's alignment point is its
   *   ATTDEF's carried through the INSERT on 477 of 477 uniformly scaled
   *   ones, and its height is the ATTDEF's times the Y scale on 507 of 507;
   * - **owned by the INSERT**, entmode 0, the owner spelled by
   *   `dwgHandleRefTo`'s rule — 507 of 507 — and **in no BLOCK_HEADER's owned
   *   list**: 0 of 327 headers list an ATTRIB or a SEQEND;
   * - **the SEQEND** — entmode 0, owned by the INSERT by the same rule (65 of
   *   65), on the INSERT's layer (65 of 65), no extension dictionary and only
   *   those two references (65 of 65), `commonOf`'s defaults (65 of 65).
   *
   * ⛔ **A CONSTANT placeholder gets no ATTRIB.** Its value is the definition's
   * and cannot differ, and a constant ATTDEF is drawn as part of every
   * reference — an ATTRIB beside it would draw the value twice. ⚠ INFERRED
   * from documented behaviour: 0 of 870 real attributes are constant.
   *
   * ⚠ Handles: the ATTRIBs ascending straight after the INSERT, then the
   * SEQEND. The corpus's ATTRIBs follow their INSERT in the same order but are
   * never adjacent — the writer allocated each one's extension dictionary between
   * them, and this writer writes none.
   */
  const emitAttributes = (
    insert: number,
    ref: BlockRefEntity,
    record: BlockRecord,
    layerHandle: number,
  ): { attributes: number[]; seqend: number } | null => {
    const placeholders = record.entities.filter(
      (c): c is TextEntity => c.type === "text" && !!c.tag && c.attMode !== "constant",
    );
    if (placeholders.length === 0) return null;
    // ⚠ The record's base point, not the definition's: a component's variant
    // carries its own. `refMatrix` reads nothing else of the definition.
    const m = refMatrix(ref, { basePoint: record.basePoint } as Parameters<typeof refMatrix>[1]);
    // ⚠ What the ATTRIBs and the SEQEND are written INTO: owned by the INSERT,
    // on no owned list, and — like a definition — growing nothing, because the
    // INSERT has already grown the extents by the whole reference.
    const owner: Space = { owner: insert, owned: [], grow: () => {}, written: 0, attributeDefinitions: 0 };
    const attributes: number[] = [];
    for (const child of placeholders) {
      const valued: TextEntity = { ...child, content: attributeValueOf(child, ref) };
      // ⚠ A text is always ONE part — a stretch becomes its `stretch` and `lean`.
      const placed = transformEntityParts(valued, m)[0] as TextEntity;
      const handle = allocate();
      objects.set(handle, attributeBytes(DWG_TYPE_ATTRIB, handle, owner, placed, layerOf(child)));
      attributes.push(handle);
    }
    const seqend = allocate();
    const common = commonOf(DWG_TYPE_SEQEND, seqend, undefined, owner);
    objects.set(
      seqend,
      dwgAssembleEntity(
        DWG_TYPE_SEQEND,
        (w, preamble) => writeDwgSeqend(w, { ...common, preamble }, true, true),
        [],
        entityHandles(owner, seqend, layerHandle),
      ),
    );
    return { attributes, seqend };
  };

  /**
   * A linear dimension whose handle and place in its space are fixed, and whose
   * bytes wait for its DIMSTYLE and its `*D` block — both allocated after the
   * block definitions, as a nested INSERT's header is.
   */
  interface PendingDimension {
    handle: number;
    e: DimensionEntityFields & Entity;
    picture: DimensionPicture;
    /** Its record's tail, measurement and DEFPOINTS points — `dwgDimensionRecord`. */
    record: { body: DwgWriteDimensionBody; measurement: number; points: { x: number; y: number }[] };
    layerHandle: number;
    space: Space;
    /** The `*D` block's BLOCK_HEADER, once allocated. */
    header: number;
  }
  const pendingDimensions: PendingDimension[] = [];

  /**
   * A DIMENSION — its handle and its losses now, its bytes and its `*D` block
   * later (see "2c").
   *
   * ## ⚠⚠ WHAT GOES OUT, AND WHAT IS COUNTED
   *
   * - **Linear (§20.4.24) since 2026-09-23, measured over the corpus's 124 and
   *   passed by the reference application; aligned, angular (3-point), radius,
   *   diameter and ordinate since 2026-10-02, with no real record of any of
   *   them** — see `dwgDimensionRecord` for each one's evidence, and
   *   `docs/formats/DWG_WRITER_GAPS.md` item 11 for the reference-application checklist that
   *   has not yet been run. Every other kind is counted, `dimensionKind`, and
   *   not written (`dwgDimensionType`).
   * - **A dimension Draft draws nothing for** — an aligned one between one
   *   point and itself, a radius of zero, an angle with no vertex — is counted,
   *   `dimensionEmpty`, and not written, as a hatch enclosing nothing is: a
   *   DIMENSION naming an empty `*D` block would be a record nothing can see.
   * - ⛔ **An ordinate below or left of its datum** is written with an
   *   unsigned measurement and Draft's signed picture — counted,
   *   `dimensionOrdinateSign`; see `dwgDimensionRecord`.
   * - **Non-associative.** 63 of the 124 real ones are associative, and what
   *   makes them so is a `DIMASSOC` object — a class-based record reached by a
   *   reactor and an `ACAD_DIMASSOC` extension-dictionary entry, holding point
   *   references this writer has no writer for (and a class list it writes
   *   empty). Counted, `dimensionAssociative`: the dimension keeps its picture
   *   and its measurement and stops following the geometry.
   * - ⛔ **A dimension's own overrides** are resolved into its picture, which is
   *   exact, AND since 0.6.7 written where real files carry them (19 of the
   *   124): `ACAD` `DSTYLE` EED — `dimOverrideEed`, `dxf.ts`'s xdata item for
   *   item. ⚠ What has no variable or needs an arrowhead BLOCK this writer does
   *   not write is still counted, `dimensionOverrides` — editing the dimension
   *   there redraws that part by its style.
   * - **A background mask** is an override too (`DIMTFILL`). Counted,
   *   `dimensionBackground`.
   * - **An annotative dimension** is written at its style's own size — the
   *   picture `dxf.ts` writes as well — where the screen scales it. Counted,
   *   `dimensionAnnotative`.
   */
  const emitDimension = (space: Space, e: DimensionEntityFields & Entity, layerHandle: number): boolean => {
    if (dwgDimensionType(e.dimType) === null) {
      note(result.skipped, "dimensionKind");
      return false;
    }
    const picture = dimensionPicture(e, {
      dimStyle: (id) => drawing.dimStyle(id),
      formatMeasurement: drawing.formatMeasurement,
    });
    const record = dwgDimensionRecord(e);
    if (!picture || !record) {
      /**
       * ⛔ Unreachable for a LINEAR dimension, and refused loudly rather than
       * counted: `linearGeometry.ts` returns no geometry only when the measured
       * direction is undefined, and a linear dimension's is its axis — level or
       * plumb, never undefined — so even coincident origins draw.
       */
      if (e.dimType === "linear") {
        throw new Error(`the linear dimension ${e.id} has no picture, which its fixed axis should make impossible`);
      }
      note(result.skipped, "dimensionEmpty");
      return false;
    }
    if (e.dimType === "ordinate" && e.measurement < 0) note(result.approximated, "dimensionOrdinateSign");
    if (isAssociative(e)) note(result.approximated, "dimensionAssociative");
    if (e.background) note(result.approximated, "dimensionBackground");
    if (e.annotative === true) note(result.approximated, "dimensionAnnotative");
    const handle = allocate();
    space.owned.push(handle);
    pendingDimensions.push({ handle, e, picture, record, layerHandle, space, header: 0 });
    for (const part of picture.parts) {
      if (part.kind === "line") {
        space.grow(part.a.x, part.a.y);
        space.grow(part.b.x, part.b.y);
      } else if (part.kind === "solid") {
        for (const c of part.corners) space.grow(c.x, c.y);
      } else if (part.kind === "text") {
        space.grow(part.text.at.x, part.text.at.y);
      } else if (part.kind === "arc") {
        // ⚠ The whole circle, as `emitArc` grows by an arc — an angular
        // dimension's is the only arc a picture holds.
        space.grow(part.arc.center.x - part.arc.radius, part.arc.center.y - part.arc.radius);
        space.grow(part.arc.center.x + part.arc.radius, part.arc.center.y + part.arc.radius);
      }
    }
    return true;
  };

  /** Grows a space's extents by an object's own bounds. */
  const growBy = (space: Space, e: Entity): void => {
    const b = entityBounds(e);
    space.grow(b.minX, b.minY);
    space.grow(b.maxX, b.maxY);
  };

  /**
   * §20.4.39's ELLIPSE.
   *
   * ⚠⚠ **Every field is a copy** — centre, the major axis as a vector from it,
   * the ratio, the two parameters — because Draft's §5.6 model IS the DWG's,
   * as `dwgEllipseEntity` records reading it. Measured over the 8 real
   * ELLIPSEs: centre and axis Z 0, extrusion a plain `3BD` (0, 0, 1), and
   * nothing in the handle stream after the layer, 8 of 8 each.
   */
  const emitEllipse = (space: Space, e: EllipseEntity, layerHandle: number): void => {
    const handle = allocate();
    const common = commonOf(DWG_TYPE_ELLIPSE, handle, e, space);
    const [startAngle, endAngle] = ellipseSweep(e);
    put(space, {
      handle,
      bytes: dwgAssembleEntity(
        DWG_TYPE_ELLIPSE,
        (w, preamble) =>
          writeDwgEllipse(
            w,
            { ...common, preamble },
            {
              center: [e.center.x, e.center.y, 0],
              majorAxis: [e.major.x, e.major.y, 0],
              extrusion: FLAT,
              axisRatio: e.ratio,
              startAngle,
              endAngle,
            },
            true,
            true,
          ),
        [],
        entityHandles(space, handle, layerHandle),
      ),
    });
    growBy(space, e);
  };

  /**
   * §20.4.40's SPLINE — see {@link dwgSplineOf} for which form, and why.
   *
   * ⚠ Nothing after the layer in the handle stream and no string stream: 11,879
   * of 11,879 real splines. ⚠ Every one of them also carries one xdata block
   * under `AcDbBlockRepETag` — a dynamic-block representation tag, a fact about
   * the block it sat in rather than about the curve — and none is written.
   */
  const emitSpline = (space: Space, e: SplineEntity, layerHandle: number): boolean => {
    const record = dwgSplineOf(e);
    if (record === null) {
      note(result.skipped, "splineInvalid");
      return false;
    }
    if (record.fromFitPoints) note(result.approximated, "splineFitPoints");
    const handle = allocate();
    const common = commonOf(DWG_TYPE_SPLINE, handle, e, space);
    put(space, {
      handle,
      bytes: dwgAssembleEntity(
        DWG_TYPE_SPLINE,
        (w, preamble) => writeDwgSpline(w, { ...common, preamble }, record.spline, true, true),
        [],
        entityHandles(space, handle, layerHandle),
      ),
    });
    growBy(space, e);
    return true;
  };

  /**
   * §20.4.75's HATCH.
   *
   * ## ⚠⚠ WHAT IS WRITTEN AS THE REAL FILES HAVE IT — measured over 185 real HATCHes
   *
   * - **the gradient block** is {@link HATCH_NO_GRADIENT}, 168 of 185;
   * - **elevation 0 and a `3BD` extrusion (0, 0, 1)**, 185 of 185;
   * - **not associative, and so nothing after the layer** in the handle
   *   stream: all 114 non-associative real hatches, 114 of 114;
   * - **the paths** — see {@link dwgHatchPaths};
   * - **the pattern type** — 1, *predefined*, for a library pattern and for
   *   SOLID (all 18 solid fills); 2, *custom*, for a pattern the drawing
   *   defines itself, as the one custom pattern in the corpus
   *   (`CMU_SOLIDER_STACKED_C`) is; 0, *user-defined*, on none, and Draft has
   *   no such kind;
   * - **no double hatch** (167 of 167 patterned) and **one seed point** (163 of
   *   185): the click that found the boundary when Draft kept one, else the
   *   origin, which 58 real seeds are;
   * - **the pattern name** upper-cased, as `dxf.ts` writes group 2 and as every
   *   corpus name is.
   *
   * ## ⚠⚠ WHAT IS DECIDED NOT TO BE WRITTEN, AND NAMED
   *
   * | Draft | | |
   * |---|---|---|
   * | associativity — `boundaryIds` or a pick point | **written non-associative** | the DWG's association is two-way: the hatch lists its boundary objects AND each of them lists the hatch as a reactor, and this writer writes no reactors. A one-way claim is worse than none — `hatchAssociative` |
   * | a pattern neither the drawing nor the library knows | **written SOLID** | which is what Draft draws for it (`hatchRenderer`); the name does not travel — `hatchPatternMissing` |
   * | `solidColor` | **not written** | a DWG solid fill is the object's own colour, which goes out ByLayer — `hatchSolidColor` |
   * | a MASK (§7.6a) | **not written** | the DWG's mask is a WIPEOUT, a class-based object with no writer here; a solid HATCH would paint in ink what Draft paints in paper — `hatchMask` |
   * | a gradient | **nothing to write** | Draft has no gradient fill |
   * | the island mode | **written as stored** | the screen and the plot honour it too since 2026-09-23 (`islandLoops`); they filled a SOLID hatch even-odd whatever the mode. Each path's EXTERNAL/OUTERMOST flag is its nesting (`boundaryPathFlags`, the DXF writer's rule), so a reader applying the style by flag applies it to the region Draft draws — until 2026-09-23 every path went out EXTERNAL, which such a reader draws as `normal` |
   */
  const emitHatch = (space: Space, e: HatchEntity, layerHandle: number): boolean => {
    if (e.mask) {
      note(result.skipped, "hatchMask");
      return false;
    }
    const paths = dwgHatchPaths(e.loops);
    if (paths.length === 0) {
      note(result.skipped, "hatchEmpty");
      return false;
    }
    const resolved = resolvePattern(e.patternName, {
      own: (name) => drawing.patternDefinition(name),
      libraryScale: drawing.patternUnitScale,
    });
    const solid = !resolved || resolved.lines.length === 0;
    if (!resolved) note(result.approximated, "hatchPatternMissing");
    if (solid && e.solidColor !== undefined) note(result.approximated, "hatchSolidColor");
    if (e.boundaryIds.length > 0 || e.pickPoint) note(result.approximated, "hatchAssociative");
    const seed = e.pickPoint ?? { x: 0, y: 0 };
    const hatch: DwgWriteHatch = {
      gradient: HATCH_NO_GRADIENT,
      elevation: 0,
      extrusion: FLAT,
      name: solid ? "SOLID" : e.patternName.toUpperCase(),
      solidFill: solid,
      associative: false,
      paths,
      style: HATCH_STYLE[e.islandMode],
      patternType: !solid && resolved!.source === "drawing" ? 2 : 1,
      pattern: solid
        ? null
        : {
            angle: e.patternAngle,
            scale: e.patternScale,
            doubleHatch: false,
            definition: hatchDefinitionLines(resolved!.lines, e.patternAngle, e.patternScale, e.patternOrigin),
          },
      // ⚠ No path sets the *derived* bit, so §20.4.75 stores no pixel size.
      pixelSize: 0,
      seeds: [[seed.x, seed.y]],
    };
    const handle = allocate();
    const common = commonOf(DWG_TYPE_HATCH, handle, e, space);
    put(space, {
      handle,
      bytes: dwgAssembleEntity(
        DWG_TYPE_HATCH,
        (w, preamble) => writeDwgHatch(w, { ...common, preamble }, hatch, true, true),
        // ⛔ The gradient name FIRST, then the pattern's — see `dwgHatchStrings`.
        dwgHatchStrings(hatch),
        entityHandles(space, handle, layerHandle),
      ),
    });
    growBy(space, e);
    return true;
  };

  /**
   * ⛔⛔ A 3D SOLID — as a POLYFACE MESH, because a DWG 3DSOLID is an ACIS
   * model nothing here can prove another program would accept (`dwgPolyface.ts`
   * says why). The faces are `solidFacesOf`'s at the DXF writer's 0.01, so a
   * solid leaves Draft as the same faces through either exchange format.
   *
   * ⚠ The POLYLINE, then one VERTEX per position (flags 192), then one face
   * VERTEX per face, then the SEQEND — ascending handles, as the specification's
   * R13 example lays them out. Each child is entmode 0, owned by the polyline, on
   * its layer; the polyline's handle stream lists them all, then the SEQEND,
   * as code-3 hard owners — `basement.dwg`'s 2D polylines, 38 of 38.
   *
   * ⛔ WHOLE OR NOT AT ALL: a body with nothing to mesh (`solidEmpty`) or more
   * than a polyface can index (`solidTooLarge`) is not written, and counted.
   */
  const emitSolid = (space: Space, e: SolidEntity, layerHandle: number): boolean => {
    const mesh = dwgPolyfaceOf(solidFacesOf(e, DWG_SOLID_TOLERANCE));
    if (mesh === "empty") {
      note(result.skipped, "solidEmpty");
      return false;
    }
    if (mesh === "tooLarge") {
      note(result.skipped, "solidTooLarge");
      return false;
    }
    const handle = allocate();
    const vertices = mesh.vertices.map(() => allocate());
    const faces = mesh.faces.map(() => allocate());
    const seqend = allocate();
    const children: Space = { owner: handle, owned: [], grow: () => {}, written: 0, attributeDefinitions: 0 };
    const common = commonOf(DWG_TYPE_POLYFACE, handle, e, space);
    put(space, {
      handle,
      bytes: dwgAssembleEntity(
        DWG_TYPE_POLYFACE,
        (w, preamble) => {
          writeDwgCommon(w, { ...common, preamble }, true, true);
          writeDwgPolyfaceBody(w, mesh.vertices.length, mesh.faces.length, vertices.length + faces.length);
        },
        [],
        entityHandles(space, handle, layerHandle, [
          ...[...vertices, ...faces].map((h) => ({ code: DWG_REF_HARD_OWNER, value: h })),
          { code: DWG_REF_HARD_OWNER, value: seqend },
        ]),
      ),
    });
    mesh.vertices.forEach((p, k) => {
      const h = vertices[k]!;
      const c = commonOf(DWG_TYPE_PFACE_VERTEX, h, undefined, children);
      objects.set(
        h,
        dwgAssembleEntity(
          DWG_TYPE_PFACE_VERTEX,
          (w, preamble) => {
            writeDwgCommon(w, { ...c, preamble }, true, true);
            writeDwgPfaceVertexBody(w, DWG_PFACE_VERTEX_FLAGS, p);
          },
          [],
          entityHandles(children, h, layerHandle),
        ),
      );
      space.grow(p[0], p[1]);
    });
    mesh.faces.forEach((indices, k) => {
      const h = faces[k]!;
      const c = commonOf(DWG_TYPE_PFACE_FACE, h, undefined, children);
      objects.set(
        h,
        dwgAssembleEntity(
          DWG_TYPE_PFACE_FACE,
          (w, preamble) => {
            writeDwgCommon(w, { ...c, preamble }, true, true);
            writeDwgPfaceFaceBody(w, indices);
          },
          [],
          entityHandles(children, h, layerHandle),
        ),
      );
    });
    const end = commonOf(DWG_TYPE_SEQEND, seqend, undefined, children);
    objects.set(
      seqend,
      dwgAssembleEntity(
        DWG_TYPE_SEQEND,
        (w, preamble) => writeDwgSeqend(w, { ...end, preamble }, true, true),
        [],
        entityHandles(children, seqend, layerHandle),
      ),
    );
    note(result.approximated, "solidMesh");
    return true;
  };

  /** One VIEWPORT entity: `body`, framed, into `space`. */
  const putViewport = (space: Space, body: DwgViewportBody, layerHandle: number, own?: Entity): number => {
    const handle = allocate();
    put(space, {
      handle,
      bytes: writeDwgViewport(
        commonOf(DWG_TYPE_VIEWPORT, handle, own, space),
        body,
        entityHandles(space, handle, layerHandle, dwgViewportTail(DWG_VIEWPORT_REFS)),
      ),
    });
    space.grow(body.center[0] - body.width / 2, body.center[1] - body.height / 2);
    space.grow(body.center[0] + body.width / 2, body.center[1] + body.height / 2);
    return handle;
  };

  /**
   * §9's VIEWPORT — a window in a sheet. ⛔ Only on a sheet: a DWG has no
   * model-space VIEWPORT entity, so one anywhere else is unsupported, as it
   * was. ⛔ WHOLE OR NOT AT ALL — see `dwgViewportRefusal`.
   */
  const emitViewport = (space: Space, e: ViewportEntity, layerHandle: number): boolean => {
    if (!space.sheet) {
      note(result.unsupported, e.type);
      return false;
    }
    const refusal = dwgViewportRefusal(e);
    if (refusal) {
      note(result.skipped, refusal);
      return false;
    }
    space.sheet.viewports.push(putViewport(space, dwgViewportBody(e), layerHandle, e));
    return true;
  };

  const emitEntity = (e: Entity, space: Space): void => {
    const layerHandle = layerOf(e);
    if (e.color !== undefined && e.color !== "ByLayer") note(result.approximated, "entityColor");
    /**
     * ⛔⛔ **COLOUR WAS REPORTED AND ITS TWO SIBLINGS WERE NOT.** `commonOf`
     * writes every object ByLayer for colour, linetype AND lineweight alike —
     * but only colour was ever noted, so an object with its own lineweight or
     * linetype left as its layer's with nothing said. Found 2026-09-23 while
     * checking a survey's claim that this writer "silently changes layer
     * state": the layer half was wrong, every layer loss is reported; the
     * silence was one level down, on the object.
     *
     * ⚠ The same test as colour's — anything not ByLayer, ByBlock included,
     * since ByBlock is not what the recipient receives either.
     */
    if (e.lineweight !== undefined && e.lineweight !== "ByLayer") note(result.approximated, "entityLineweight");
    if (e.linetype !== undefined && e.linetype !== "ByLayer") note(result.approximated, "entityLinetype");
    const written = space.written;
    switch (e.type) {
      case "line":
        emitLine(space, e.a, e.b, layerHandle, e);
        space.written++;
        break;
      case "circle": {
        const handle = allocate();
        const common = commonOf(DWG_TYPE_CIRCLE, handle, e, space);
        put(space, {
          handle,
          bytes: dwgAssembleEntity(
            DWG_TYPE_CIRCLE,
            (w, preamble) =>
              writeDwgCircle(
                w,
                { ...common, preamble },
                {
                  center: [e.center.x, e.center.y, 0],
                  radius: e.radius,
                  thickness: 0,
                  extrusion: FLAT,
                },
                true,
                true,
              ),
            [],
            entityHandles(space, handle, layerHandle),
          ),
        });
        space.grow(e.center.x - e.radius, e.center.y - e.radius);
        space.grow(e.center.x + e.radius, e.center.y + e.radius);
        space.written++;
        break;
      }
      case "arc":
        emitArc(space, e.center, e.radius, e.startAngle, e.endAngle, layerHandle, e);
        space.written++;
        break;
      case "point": {
        const handle = allocate();
        const common = commonOf(DWG_TYPE_POINT, handle, e, space);
        put(space, {
          handle,
          bytes: dwgAssembleEntity(
            DWG_TYPE_POINT,
            (w, preamble) =>
              writeDwgPoint(
                w,
                { ...common, preamble },
                {
                  point: [e.at.x, e.at.y, 0],
                  thickness: 0,
                  extrusion: FLAT,
                  // ⚠ §20.4.31's group 50 is the point's X-AXIS ANGLE, not a
                  // rotation of it. Draft's point has neither.
                  xAxisAngle: 0,
                },
                true,
                true,
              ),
            [],
            entityHandles(space, handle, layerHandle),
          ),
        });
        space.grow(e.at.x, e.at.y);
        space.written++;
        break;
      }
      case "polyline": {
        /**
         * ⛔⛔ **ONE LWPOLYLINE, ITS WIDTH AND ITS ARCS KEPT** (fix/094). Until
         * then a bulged polyline was exploded into LINEs and ARCs (counted
         * `polylineBulge`) and every polyline went out at `constWidth` 0, so a
         * wide one arrived a hairline with nothing said — the reason given was
         * that nothing had measured how a real file spells the optional blocks.
         *
         * ## ⚠⚠ THE SPELLING, MEASURED (the reference application's three twins, 2026-10-21)
         *
         * - **a bulge is flag 16 with ONE bulge PER VERTEX** — 299 of 299 bulged
         *   LWPOLYLINEs carry exactly as many bulges as points; none is sparse;
         * - **an OPEN polyline's last bulge is 0** — 228 of 228: it starts no
         *   segment (spec.md §5.2 ignores it too), so it is written 0 whatever
         *   Draft holds there;
         * - **a constant width is flag 4 and its `BD`** — the one wide record in
         *   each twin, `_ARCHTICK`'s (fix/092 writes the same); no twin holds a
         *   wide AND bulged one, so flag 20 is the two measured bits together;
         * - **closed is 512**, as before.
         *
         * `dwgPolylineWidth.test.ts` holds every LWPOLYLINE of the public library
         * drawing to this writer's re-spelling, and Draft's reader to the width
         * and arcs exactly. ⚠ Not written, and counted as before: a plane or
         * elevation (`entityPlane`), and §20.4.85's 256 (linetype generation),
         * which Draft does not hold.
         */
        const handle = allocate();
        const common = commonOf(DWG_TYPE_LWPOLYLINE, handle, e, space);
        const points = e.vertices.map((v) => [v.x, v.y] as const);
        const last = e.closed ? e.vertices.length : e.vertices.length - 1;
        const bulges = e.vertices.map((v, i) => (i < last ? (v.bulge ?? 0) : 0));
        const bulged = bulges.some((b) => b !== 0);
        const width = e.width !== undefined && e.width > 0 ? e.width : 0;
        for (const [x, y] of points) space.grow(x, y);
        // ⚠ An arc's bulge reaches past its two ends: its extent is the arc's, as the exploded ARC's was.
        for (let i = 0; i < last; i++) {
          if (bulges[i] === 0) continue;
          const arc = bulgeToArc(e.vertices[i]!, e.vertices[(i + 1) % e.vertices.length]!, bulges[i]!);
          if (!arc) continue;
          space.grow(arc.center.x - arc.radius, arc.center.y - arc.radius);
          space.grow(arc.center.x + arc.radius, arc.center.y + arc.radius);
        }
        put(space, {
          handle,
          bytes: dwgAssembleEntity(
            DWG_TYPE_LWPOLYLINE,
            (w, preamble) =>
              writeDwgLwPolyline(
                w,
                { ...common, preamble },
                {
                  // ⚠⚠ §20.4.85's group 70 decides which optional blocks are
                  // STORED, and it is not derived from the arrays: 4 constant
                  // width, 16 bulges, 512 closed — each only when its value is
                  // there; no elevation, thickness, extrusion, vertex ids or
                  // per-vertex widths.
                  flag: (width ? 4 : 0) + (bulged ? 16 : 0) + (e.closed ? 512 : 0),
                  constWidth: width,
                  elevation: 0,
                  thickness: 0,
                  extrusion: FLAT,
                  points,
                  bulges: bulged ? bulges : [],
                  vertexIds: [],
                  widths: [],
                },
                true,
                true,
              ),
            [],
            entityHandles(space, handle, layerHandle),
          ),
        });
        space.written++;
        break;
      }
      case "text":
        /**
         * ⛔⛔ **A TAGGED TEXT IS AN ATTRIBUTE DEFINITION (§7.4), AND IT GOES OUT
         * AS ONE — an ATTDEF, never a TEXT.** Written as a caption it would be
         * the defect `dxf.ts` records at its own ATTDEF: *"a definition arrived
         * in the receiving program as a caption reading its own default
         * value"* — the tag, the modes and the fact that it is a field at all,
         * gone. Until 2026-09-23 this writer had no ATTDEF and skipped it.
         */
        if (e.tag) {
          emitAttributeDefinition(space, e, layerHandle);
          space.written++;
          break;
        }
        emitText(space, e, layerHandle);
        space.written++;
        break;
      case "blockref": {
        const record = recordFor(e);
        /**
         * ⚠ A reference to a definition the drawing does not have draws NOTHING
         * in Draft — `flattenBlockRef` returns no parts — so writing nothing is
         * the same picture. It is still an object that did not go out, so it is
         * counted rather than passed over.
         */
        if (record === "missing") {
          note(result.skipped, "blockMissing");
          break;
        }
        // ⚠ Counted once per DEFINITION, below, rather than per placement.
        if (record === "external") break;
        /**
         * ⚠ §7.5's clip rides on an extension dictionary and a SPATIAL_FILTER,
         * neither of which this writer produces — so the reference goes out
         * WHOLE and says so, the call `dxf.ts` makes for the same reason:
         * dropping it would lose the geometry and baking the clip would turn a
         * reference into loose lines.
         */
        if (e.clip?.enabled) note(result.approximated, "blockClip");
        /**
         * ⚠ **A LAYER-0 OBJECT IN A BLOCK is not counted, and was until
         * 2026-09-23** (`blockLayerZero`). The DWG's own rule reads it through
         * the layer the INSERT is on, and Draft did not — it drew it in layer
         * 0's colour — so the same file drew differently here and there, and
         * this said so. Draft now draws it the DWG's way (`flattenBlockRef`'s
         * layer-0 rule), so the file and the screen agree and there is nothing
         * left to tell the drafter. The object goes out on layer `0`, as it is
         * stored: that is what makes the reader apply the same rule.
         */
        const handle = allocate();
        // ⚠ The bytes wait for every definition's BLOCK_HEADER handle — see
        // `pending`. The handle, and its place in the space, are fixed NOW —
        // and so are its ATTRIBs', which follow it.
        space.owned.push(handle);
        record.inserts.push(handle);
        const attributes = emitAttributes(handle, e, record, layerHandle);
        pending.push({ handle, ref: e, record, layerHandle, space, attributes });
        if (space.owner === null || space.sheet) {
          const bounds = blockRefBounds(e, (id) => drawing.block(id));
          if (bounds) {
            space.grow(bounds.minX, bounds.minY);
            space.grow(bounds.maxX, bounds.maxY);
          } else {
            space.grow(e.at.x, e.at.y);
          }
        }
        space.written++;
        break;
      }
      case "ellipse":
        emitEllipse(space, e, layerHandle);
        space.written++;
        break;
      case "spline":
        if (emitSpline(space, e, layerHandle)) space.written++;
        break;
      case "hatch":
        if (emitHatch(space, e, layerHandle)) space.written++;
        break;
      case "dimension":
        if (emitDimension(space, e, layerHandle)) space.written++;
        break;
      case "solid":
        if (emitSolid(space, e, layerHandle)) space.written++;
        break;
      case "viewport":
        if (emitViewport(space, e, layerHandle)) space.written++;
        break;
      default:
        note(result.unsupported, e.type);
        break;
    }
    /**
     * ⛔⛔ **THICKNESS AND THE PLANE, which every record above writes as the
     * defaults** — `thickness: 0`, `extrusion: FLAT`, and a zero Z on every
     * geometry record — so a thickened wall or a circle on a tilted plane
     * arrived flat in the XY plane with nothing said. Found 2026-09-23.
     *
     * ⚠⚠ **REPORTED rather than written, and the reason is evidence, not
     * effort.** The fields exist on every one of these records, but: (1) every
     * entity of every drawing in the corpus is flat — `extrusion` reads exactly
     * `(0, 0, 1)` on 13,279 entities and `elevation` 0 on 3,717, see
     * `dwgImport`'s plane note — so no real file's spelling of a non-default
     * one has ever been measured, and each record spells them in compressed
     * forms — §2's `BT` and `BE`, the LWPOLYLINE's flag bits, TEXT's
     * `DataFlags` — whose choice is measured only for the default; (2)
     * `importDwg` reads neither, so a round trip could not tell a right one
     * from a wrong one; and (3) a LINE and a POINT store WORLD coordinates
     * where the others store the plane's, so a tilted one needs a transform
     * nothing here checks. *A first-ever spelling with no witness is how a
     * plausible-and-wrong file gets written* — the reasoning `textBackground`
     * gives above.
     *
     * ⚠ A text's elevation IS written — `emitText` puts it in the insertion
     * point — so only its plane counts. ⚠ Counted only for an object that was
     * WRITTEN: an unsupported one is already named for what it is.
     */
    if (space.written > written) {
      if (e.thickness) note(result.approximated, "entityThickness");
      /**
       * ⚠ Not for a solid: its tilt and elevation are IN its faces, which go
       * out in world coordinates — nothing of its placement is lost.
       */
      if (e.type !== "solid" && (!isOnWorldPlane(e) || (e.type !== "text" && (e.elevation ?? 0) !== 0))) {
        note(result.approximated, "entityPlane");
      }
      /**
       * ⛔ MAT-7: an object's OWN material — §20.4.1's material flags and
       * §20.4.2's handle — is not written: every record above goes out with
       * flags 0, by layer. ⚠ Not built, because nothing measured spells it:
       * all 16,662 entities sampled across the seven R2007+ fixtures carry
       * flags 0, so neither the handle's place among the common handles nor
       * another reader's reading of it has a file to be held to; and the
       * objects a drafter can give a material — solids, surfaces, regions — are
       * not written to a DWG at all. So an object that names one is COUNTED.
       */
      if (e.material !== undefined) note(result.approximated, "entityMaterial");
    }
  };

  for (const e of drawing.modelSpace().all()) emitEntity(e, modelSpace);
  result.entities = modelSpace.written;

  /* ---- 2a'. §9's sheets ---- */

  /**
   * One sheet as it is written: its LAYOUT, its `*Paper_Space` block and what
   * is on it. See `dwgExportLayouts.ts` for the shape and where each part of
   * it is measured.
   *
   * ⚠⚠ **The FIRST sheet in tab order is the active paper space** — the one
   * BLOCK CONTROL names, at the fixed handles 35, 36 and 37 every Draft DWG has
   * always written, and whose entities are entmode 1. Every other sheet gets
   * its own `*Paper_Space` header, LAYOUT, BLOCK and ENDBLK — allocated in that
   * order, the library's — and its entities name the header as owner.
   */
  interface SheetRecord {
    name: string;
    paper: { width: number; height: number };
    tabOrder: number;
    header: number;
    layout: number;
    block: number;
    endBlock: number;
    space: Space;
    /** The paper's own VIEWPORT, or 0 when the sheet has no window. */
    ownView: number;
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
  }
  const sheetRecords: SheetRecord[] = [];
  {
    const usedLayoutNames = new Set<string>(["model"]);
    layouts.forEach((layout, i) => {
      const active = i === 0;
      const name = dwgLayoutName(layout.name, usedLayoutNames);
      if (name !== layout.name) note(result.approximated, "layoutRenamed");
      /**
       * ⛔ What a sheet carries that is not its paper and its content goes out
       * as the reference application's own unset page: no named setup, no own
       * plot settings, no plot style table — see `dwgSheetLayoutBody`. Counted
       * per sheet.
       */
      if (layout.pageSetup !== undefined || layout.settings !== undefined || layout.plotStyleTable !== undefined) {
        note(result.approximated, "layoutPlotSettings");
      }
      const header = active ? FIXED.paperSpace : allocate();
      const layoutHandle = active ? FIRST_SHEET_LAYOUT : allocate();
      const block = active ? FIXED.paperBlock : allocate();
      const endBlock = active ? FIXED.paperEndBlk : allocate();
      const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      const space: Space = {
        owner: active ? null : header,
        owned: [],
        grow: (x, y) => {
          if (x < bounds.minX) bounds.minX = x;
          if (y < bounds.minY) bounds.minY = y;
          if (x > bounds.maxX) bounds.maxX = x;
          if (y > bounds.maxY) bounds.maxY = y;
        },
        written: 0,
        attributeDefinitions: 0,
        sheet: { entmode: active ? 1 : 0, viewports: [] },
      };
      /**
       * ⚠ The paper's OWN view first, and only on a sheet that will hold a
       * window: a reader takes a sheet's first VIEWPORT for its own view, so a
       * drafter's window written first would become the sheet's view. A sheet
       * with no window carries none, as the four the reference application
       * created in its re-saves do.
       */
      const all = [...layout.space.all()];
      const windows = all.some((e) => e.type === "viewport" && dwgViewportRefusal(e) === null);
      const ownView = windows ? putViewport(space, dwgPaperViewBody(layout.paper), FIXED.layerZero) : 0;
      for (const e of all) emitEntity(e, space);
      result.sheetEntities += space.written;
      sheetRecords.push({
        name,
        paper: { width: layout.paper.width, height: layout.paper.height },
        tabOrder: i + 1,
        header,
        layout: layoutHandle,
        block,
        endBlock,
        space,
        ownView,
        bounds,
      });
    });
    result.sheets = sheetRecords.length;
  }

  /* ---- 2b. the block definitions ---- */

  /**
   * ⚠⚠ **AFTER MODEL SPACE, and the order is load-bearing for one reason
   * outside this file**: `dwgRefappResave.test.ts` compares the reference
   * application's re-save of the sample against the sample BY HANDLE, and the
   * sample's texts are at 49, 50 and 51. Allocating the definitions first would
   * move every one of them. The corpus does not constrain the order — 50 of its
   * 120 definitions are not even contiguous — and §23.1 only asks that the MAP
   * be ascending.
   *
   * Each definition is allocated as the corpus's other 70 are: its
   * BLOCK_HEADER, its BLOCK, its contents, its ENDBLK, ascending.
   */
  for (const record of records) {
    record.header = allocate();
    record.block = allocate();
    const space: Space = { owner: record.header, owned: [], grow: () => {}, written: 0, attributeDefinitions: 0 };
    for (const child of record.entities) emitEntity(child, space);
    record.owned = space.owned;
    record.attributeDefinitions = space.attributeDefinitions;
    record.endBlock = allocate();
  }
  for (const def of drawing.blocks()) if (def.source) note(result.skipped, "externalReference");
  result.blocks = records.length;

  /**
   * The INSERTs, now that every BLOCK_HEADER has a handle.
   *
   * ⚠⚠ **Deferred because a reference may name a definition allocated after
   * it** — every model-space one does, by the ordering above, and a nested one
   * may name a definition later in the list. Only the BYTES wait: the handle
   * and the owner were fixed when the reference was met.
   */
  for (const p of pending) objects.set(p.handle, insertBytes(p));

  /* ---- 2c. dimension styles, DEFPOINTS, and each dimension's *D block ---- */

  /**
   * §20.4.68's DIMSTYLE records — **every Draft dimension style**, whether or
   * not a dimension uses it, as `writeDwgStyle` writes every text style.
   *
   * ⚠⚠ **ALLOCATED HERE, AFTER THE DEFINITIONS**, not beside the text styles:
   * a handle taken before the entities would renumber every entity of every
   * drawing, and `dwgRefappResave*.test.ts` compare the reference re-saves of
   * the sample BY HANDLE. A DIMENSION names its style FORWARD, which §23.1 does
   * not mind — an INSERT already names a BLOCK_HEADER allocated after it.
   *
   * ⚠ A drawing with no dimension style at all — which Draft's own table does
   * not produce — gets the reference `Standard`, every one of 21 corpus drawings
   * having at least one record. ⚠ A second style whose name differs only by
   * case is pointed at the first, as `styleHandles` does for text styles.
   */
  interface DimStyleRecord {
    handle: number;
    name: string;
    style: DimStyle | null;
  }
  const dimStyleRecords: DimStyleRecord[] = [];
  const dimStyleHandles = new Map<string, number>();
  {
    const byLowerName = new Map<string, number>();
    for (const s of drawing.dimStyles()) {
      const existing = byLowerName.get(s.name.toLowerCase());
      if (existing !== undefined) {
        dimStyleHandles.set(s.id, existing);
        continue;
      }
      const handle = allocate();
      byLowerName.set(s.name.toLowerCase(), handle);
      dimStyleHandles.set(s.id, handle);
      dimStyleRecords.push({ handle, name: s.name, style: s });
    }
    if (dimStyleRecords.length === 0) dimStyleRecords.push({ handle: allocate(), name: "Standard", style: null });
  }
  /** The DIMSTYLE a dimension names — through `drawing.dimStyle`, the renderer's own fallback. */
  const dimStyleHandleOf = (id: string): number =>
    dimStyleHandles.get(drawing.dimStyle(id).id) ?? dimStyleRecords[0]!.handle;

  /**
   * The DEFPOINTS layer every `*D` block's three POINTs sit on — the drawing's
   * own when it has one, by name; otherwise written here, the corpus's record
   * (see `DWG_DEFPOINTS`). ⚠ Only when a dimension is written: it is the
   * format's layer for dimensions, not every drawing's.
   */
  let defpointsLayer = 0;
  if (pendingDimensions.length > 0) {
    const own = drawing.layers().find((l) => l.name.toLowerCase() === DWG_DEFPOINTS.name.toLowerCase());
    if (own) {
      defpointsLayer = layerHandles.get(own.id) ?? FIXED.layerZero;
    } else {
      defpointsLayer = allocate();
      layerObjects.push({ handle: defpointsLayer, layer: null });
      result.layers = layerObjects.length;
      objects.set(
        defpointsLayer,
        writeDwgLayer(
          {
            head: head(defpointsLayer),
            ...leading(FIXED.layerControl, DWG_REF_SOFT_POINTER),
            name: DWG_DEFPOINTS.name,
            xrefIndexRaw: 0,
            // ⚠ Plot OFF — 6 of 6.
            values: layerValues(false, false, false),
            color: { index: 0, rgb: (0xc3000000 | DWG_DEFPOINTS.aci) >>> 0, flags: 0 },
            xrefBlock: nullRef(DWG_REF_HARD_POINTER),
            plotStyle: ref(DWG_REF_HARD_POINTER, FIXED.placeholder),
            material: nullRef(DWG_REF_HARD_POINTER),
            linetype: ref(DWG_REF_HARD_POINTER, FIXED.ltypeContinuous),
            unknownRef: nullRef(DWG_REF_HARD_POINTER),
          },
          true,
        ),
      );
    }
  }

  /**
   * One dimension's picture, written into its `*D` block.
   *
   * ## ⚠⚠ WHAT IS WRITTEN AS THE REAL FILES HAVE IT — measured over the 124 `*D` blocks
   *
   * - **the parts on the DIMENSION's layer** — LINE 487 of 487, arrowhead 248
   *   of 248, MTEXT 124 of 124 — entmode 0, owned by the header by
   *   `dwgHandleRefTo`'s rule (1,231 of 1,231), no reactors, no dictionary;
   * - **the lines in the dimension-line colour and weight** — `DIMCLRD` as the
   *   ENC index (487 of 487 carry the style's ACI 8), and `DIMLWD`'s ByBlock
   *   as §20.4.1's lineweight 30 (344 of 487; the 143 are ByLayer styles). A
   *   Draft style's `null` colour is ByBlock, index 0;
   * - **the text an MTEXT** (124 of 124), attachment 5 at the text midpoint,
   *   opening `\A1;` (124 of 124), in `DIMCLRT`'s colour, lineweight ByLayer
   *   (124 of 124) — see `dwgDimensionTextAnchor` for the anchor;
   * - **three POINTs on DEFPOINTS** at the 13, 14 and 10 points (372 of 372),
   *   ByBlock, lineweight ByLayer;
   * - ⛔ **every one of them transparency ByBlock** — §2.11's ENC flag `0x2000`
   *   with `0x01000000`, on 1,191 of 1,191 `*D` contents in the 20 corpus DWGs
   *   (LINE, POINT, MTEXT, arrow INSERT), and on every entity the reference
   *   application rewrote in Draft's own re-save
   *   (`dwgRefappResaveDimensions.test.ts`). Written since 2026-10-03 (the
   *   Q9 ruling); it was none — or, worse, the DIMENSION's own transparency, which
   *   `commonOf` copied onto every part.
   *
   * ⚠ **The arrowheads are SOLIDs** — or LINEs, for the kinds Draft strokes —
   * where every real one is an INSERT of the style's arrow block (248 of 248,
   * `_ARCHTICK` on all 89 styles that name one). A closed filled arrowhead is
   * the format's default, which needs no block; no real `*D` block holds one to
   * measure. On the checklist.
   *
   * ⛔ **A SOLID arrowhead's weight is ByLayer (29)**, where the lines keep
   * `DIMLWD`'s: the reference application's own redraw of a closed filled
   * dimension in Draft's re-save wrote its two SOLIDs 29 beside LINEs at 30.
   * Written since 2026-10-03 (the Q9 ruling); Draft gave them the lines' 30. ⚠ Those
   * two SOLIDs are the only witness — the corpus's arrowheads are all
   * `_ARCHTICK` INSERTs, which carry the lines' weight — and a dot's twelve
   * SOLIDs follow them unwitnessed. A stroked arrowhead (open, tick) is LINEs
   * and keeps the lines' weight.
   */
  const emitDimensionPicture = (inner: Space, p: PendingDimension): void => {
    const style = p.picture.style;
    const lineColor = style.lineColor === null ? 0 : toAci(style.lineColor);
    const textColor = style.textColor === null ? 0 : toAci(style.textColor);
    // ⚠ §20.4.1's ByBlock lineweight is 30 — `DWG_LINEWEIGHT_BYBLOCK`.
    const lineweight = style.lineweight === null ? 30 : (dwgLineweightIndex(style.lineweight) ?? 30);
    const painted = (type: number, handle: number, color: number, weight: number): DwgWriteCommon => {
      const common = commonOf(type, handle, p.e, inner);
      return {
        ...common,
        color: { ...common.color, index: color, transparency: BY_BLOCK_TRANSPARENCY_WORD },
        lineweight: weight,
      };
    };
    const record = (type: number, write: (w: DwgBitWriter, common: DwgWriteCommon) => void, color: number, weight: number, layer = p.layerHandle, strings: readonly string[] = [], extra: readonly DwgHandleRef[] = []): void => {
      const handle = allocate();
      const common = painted(type, handle, color, weight);
      put(inner, {
        handle,
        bytes: dwgAssembleEntity(
          type,
          (w, preamble) => write(w, { ...common, preamble }),
          strings,
          entityHandles(inner, handle, layer, extra),
        ),
      });
    };
    for (const part of p.picture.parts) {
      switch (part.kind) {
        case "line":
          record(
            DWG_TYPE_LINE,
            (w, common) =>
              writeDwgLine(
                w,
                common,
                { start: [part.a.x, part.a.y, 0], end: [part.b.x, part.b.y, 0], zerosZ: true, thickness: 0, extrusion: FLAT },
                true,
                true,
              ),
            lineColor,
            lineweight,
          );
          break;
        case "arc":
          record(
            DWG_TYPE_ARC,
            (w, common) =>
              writeDwgArc(
                w,
                common,
                {
                  center: [part.arc.center.x, part.arc.center.y, 0],
                  radius: part.arc.radius,
                  thickness: 0,
                  extrusion: FLAT,
                  /**
                   * ⚠ Into [0, 2π), each end on its own: an angular
                   * dimension's sweep starts at an `atan2` — negative below
                   * the vertex — and its outside stubs reach past both ends.
                   * An ARC runs counter-clockwise from start to end, so
                   * wrapping each end keeps the same arc. Linear pictures hold
                   * no arc.
                   */
                  startAngle: dwgArcAngle(part.arc.startAngle),
                  endAngle: dwgArcAngle(part.arc.endAngle),
                },
                true,
                true,
              ),
            lineColor,
            lineweight,
          );
          break;
        case "solid":
          record(
            DWG_TYPE_SOLID,
            (w, common) =>
              writeDwgSolid(
                w,
                common,
                {
                  thickness: 0,
                  elevation: 0,
                  corners: part.corners.map((c) => [c.x, c.y] as [number, number]),
                  extrusion: FLAT,
                },
                true,
                true,
              ),
            lineColor,
            // ⛔ ByLayer, not the lines' weight — see above.
            DWG_LINEWEIGHT_BYLAYER,
          );
          break;
        case "text": {
          const text = part.text;
          const textStyle = drawing.textStyle(style.textStyleId);
          const styleHandle = styleHandles.get(textStyle.id) ?? FIXED.styleStandard;
          const { attachment, midpoint } = dwgDimensionTextAnchor(text);
          const xAxis: [number, number, number] = [Math.cos(text.rotation), Math.sin(text.rotation), 0];
          const insertion: [number, number, number] = [midpoint.x, midpoint.y, 0];
          const lines = text.content.split("\n");
          const extentsWidth = Math.max(0, ...lines.map((l) => estimateTextWidth(l, text.height, textStyle.widthFactor)));
          const extentsHeight = text.height * (1 + (lines.length - 1) * LINE_SPACING);
          const mtext: DwgWriteMText = {
            insertion,
            extrusion: FLAT,
            xAxis,
            rectWidth: 0,
            rectHeight: 0,
            height: text.height,
            attachment,
            drawingDirection: 1,
            extentsHeight,
            extentsWidth,
            // ⚠ `\A1;` opens all 124 real ones — MTEXT's "centre vertically".
            text: `\\A1;${mtextContent(text.content)}`,
            linespacingStyle: 1,
            linespacingFactor: LINE_SPACING / MTEXT_SINGLE_SPACING,
            unknownBit: false,
            backgroundFlags: 0,
            background: null,
            notAnnotative: {
              version: 4,
              defaultFlag: true,
              attachmentPoint: attachment,
              xAxis,
              insertion,
              rectWidth: 0,
              rectHeight: 0,
              extentsWidth,
              extentsHeight,
              columnType: 0,
              columns: null,
            },
            backgroundColorName: null,
            backgroundBookName: null,
          };
          record(
            DWG_TYPE_MTEXT,
            (w, common) => writeDwgMText(w, common, mtext, true, true, true),
            textColor,
            DWG_LINEWEIGHT_BYLAYER,
            p.layerHandle,
            dwgMTextStrings(mtext),
            [{ code: DWG_REF_HARD_POINTER, value: styleHandle }, { code: DWG_REF_HARD_POINTER, value: 0 }],
          );
          break;
        }
      }
    }
    // ⚠ The record's own points in its own order — for a linear one the 13, 14
    // and 10 points, 372 of 372. See `dwgDimensionRecord`.
    for (const at of p.record.points) {
      record(
        DWG_TYPE_POINT,
        (w, common) =>
          writeDwgPoint(w, common, { point: [at.x, at.y, 0], thickness: 0, extrusion: FLAT, xAxisAngle: 0 }, true, true),
        0,
        DWG_LINEWEIGHT_BYLAYER,
        defpointsLayer,
      );
    }
  };

  /**
   * The `*D` blocks — a BLOCK_HEADER, its BLOCK, its ENDBLK, then the picture:
   * the order 107 of the 124 real ones are allocated in (the other 17 put the
   * ENDBLK last). The HEADER is named `*D` bare, as all 124 are stored — which
   * is why `dwgImport` has to invent `*D#handle`. ⛔ The BLOCK entity is
   * NUMBERED: see {@link dwgAnonymousBlockName}.
   */
  interface DimensionBlock {
    header: number;
    block: number;
    endBlock: number;
    owned: readonly number[];
  }
  const dimensionBlocks: DimensionBlock[] = [];
  for (const p of pendingDimensions) {
    p.header = allocate();
    const block = allocate();
    const endBlock = allocate();
    const inner: Space = { owner: p.header, owned: [], grow: () => {}, written: 0, attributeDefinitions: 0 };
    emitDimensionPicture(inner, p);
    dimensionBlocks.push({ header: p.header, block, endBlock, owned: inner.owned });
  }

  /**
   * The DIMENSION records — §20.4.22's common data and §20.4.24's linear tail.
   *
   * ## ⚠⚠ WHAT IS WRITTEN AS THE REAL FILES HAVE IT — measured over 124 real ones
   *
   * - version byte 0, extrusion (0, 0, 1), elevation 0, text rotation 0,
   *   horizontal direction 0 (123), insertion scale (1, 1, 1) and rotation 0,
   *   line spacing style 1 at factor 1, arrow flips and the unknown bit clear,
   *   the 12-point (0, 0) (107 — the other 17 are dimensions inside blocks),
   *   extension-line rotation 0 — 124 of 124 each;
   * - `Flags 1` 10 — see `DWG_DIMENSION_FLAGS1`;
   * - the 10-point ON the dimension line AND on the second extension line,
   *   124 of 124; the rotation 0 or a quarter turn for Draft's two axes;
   * - the measurement equal to the points' separation along that rotation,
   *   124 of 124 — Draft's cached `measurement`, which its picture shows;
   * - the user text empty when Draft shows the measurement (118 of 124), else
   *   Draft's override as MTEXT markup — `<>` is the measurement in both, and a
   *   line break is `\P`, as in `<> ROUGH OPENING\PV.I.F.` (4 of 124). ⚠ A
   *   deliberately EMPTY override is a single space: an empty user text is
   *   "show the measurement" — the documented convention, unwitnessed;
   * - the handle tail `…layer, DIMSTYLE, *D header`, all code 5 — 124 of 124;
   * - ByLayer colour and lineweight, `commonOf`'s defaults — 124 of 124.
   *
   * ⚠ **Not written: the extension dictionary every real one carries** (124 of
   * 124, holding an `AcDbContextDataManager`) and its `AcadAnnotative` xdata
   * (124 of 124, `AnnotativeData {1, 0}` — not annotative), the same absence
   * header item 9 records for attributes.
   */
  /** The style a dimension's DIMSTYLE record states — the first of its name's, as the records are written. */
  const dimRecordStyleOf = (id: string): DimStyle => {
    const handle = dimStyleHandleOf(id);
    return dimStyleRecords.find((r) => r.handle === handle)?.style ?? drawing.dimStyle(id);
  };
  const dimensionBytes = (p: PendingDimension): Uint8Array => {
    const base = dimRecordStyleOf(p.e.styleId);
    const drawn = resolveDimStyle(drawing.dimStyle(p.e.styleId), p.e.overrides, p.e.dimType);
    const units = options.units ?? DEFAULT_UNITS;
    const overrides = dimOverrideEed(
      dimOverrideVars(base, drawn, units),
      (id) => styleHandles.get(id),
      (kind) => arrowHandle(kind),
    );
    /**
     * ⚠ What the EED cannot say: a text style or an arrowhead with no record
     * (`unheld`), or a setting with no variable — the style-level losses the
     * overrides ADD.
     */
    const baseLosses = new Set(dwgDimStyleValues(base, units).losses);
    if (
      overrides.unheld ||
      dwgDimStyleValues(drawn, units).losses.some((l) => !baseLosses.has(l)) ||
      p.e.overrides?.leaderLanding !== undefined
    ) {
      note(result.approximated, "dimensionOverrides");
    }
    const text = p.picture.parts.find((k) => k.kind === "text");
    const anchor = text && text.kind === "text" ? dwgDimensionTextAnchor(text.text) : null;
    const midpoint = anchor?.midpoint ?? p.picture.geometry.text.at;
    const override = p.e.textOverride;
    const dimension: DwgWriteDimension = {
      common: {
        versionByte: 0,
        extrusion: FLAT,
        textMidpoint: [midpoint.x, midpoint.y],
        elevation: 0,
        flags1: DWG_DIMENSION_FLAGS1,
        userText: override === undefined ? "" : override === "" ? " " : mtextContent(override),
        textRotation: 0,
        horizontalDirection: 0,
        insertScale: [1, 1, 1],
        insertRotation: 0,
        attachment: anchor?.attachment ?? 5,
        linespacingStyle: 1,
        linespacingFactor: 1,
        measurement: p.record.measurement,
        unknownBit: false,
        flipArrow1: false,
        flipArrow2: false,
        insertionPoint: [0, 0],
      },
      body: p.record.body,
    };
    const type = p.record.body.type;
    const common = { ...commonOf(type, p.handle, p.e, p.space), eed: overrides.eed };
    return dwgAssembleEntity(
      type,
      (w, preamble) => writeDwgDimension(w, { ...common, preamble }, dimension, true, true),
      dwgDimensionStrings(dimension),
      entityHandles(p.space, p.handle, p.layerHandle, [
        { code: DWG_REF_HARD_POINTER, value: dimStyleHandleOf(p.e.styleId) },
        { code: DWG_REF_HARD_POINTER, value: p.header },
      ]),
    );
  };
  /**
   * ⛔⛔ **The arrowhead BLOCKS** (fix/092) — `arrowKinds`' blocks, each a
   * BLOCK_HEADER, its BLOCK, its contents and its ENDBLK, allocated in that
   * order AFTER every `*D` block, so no handle a drawing without them had
   * moves. A DIMSTYLE's `DIMBLK`/`DIMLDRBLK` and a dimension's `DSTYLE` name
   * the header; nothing INSERTs one — Draft draws its arrowheads into the `*D`
   * blocks as SOLIDs and LINEs.
   *
   * ## ⚠⚠ WRITTEN AS THE REFERENCE APPLICATION'S OWN `_ARCHTICK`
   *
   * Two witnesses, read field by field (`dwgArrowBlocks.test.ts`):
   * `basement.dwg`'s `_ARCHTICK` and the public library drawing's `_ArchTick`
   * (`fixtures/dwg/library-final-model-AC1032.dwg`). Both agree on the header
   * — base (0, 0, 0), `insertUnits` 0, explodable, scaling 0, no preview, no
   * dictionary — and on the LWPOLYLINE: flag 4, constant width 0.15,
   * (−0.5, −0.5) to (0.5, 0.5), layer `0`, entmode 0, colour ByBlock (index 0),
   * linetype ByBlock (`ltypeFlags` 1, no handle), lineweight ByLayer (29). They
   * DIFFER in two places, and the library's — this writer's ordinary
   * spelling — is taken: `basement.dwg`'s brackets carry lineweight 28 and its
   * polyline shadow flags 2, where the library's are 29 and 0.
   *
   * `_DOT`, `_OPEN` and `_NONE` have no witness in either: their geometry is
   * ezdxf's (`arrowBlockParts`), written in the same form.
   */
  interface ArrowBlock {
    kind: BlockArrow;
    name: string;
    header: number;
    block: number;
    endBlock: number;
    owned: readonly number[];
  }
  const arrowBlocks: ArrowBlock[] = [];
  for (const [kind, name] of ARROW_BLOCKS) {
    if (!arrowKinds.has(kind)) continue;
    const header = allocate();
    const block = allocate();
    const inner: Space = { owner: header, owned: [], grow: () => {}, written: 0, attributeDefinitions: 0 };
    for (const part of arrowBlockParts(kind)) {
      const handle = allocate();
      const type = part.kind === "line" ? DWG_TYPE_LINE : DWG_TYPE_LWPOLYLINE;
      const plain = commonOf(type, handle, undefined, inner);
      // ⚠ ByBlock colour (index 0) and linetype (`ltypeFlags` 1, which stores no handle) — both witnesses.
      const common: DwgWriteCommon = { ...plain, color: { ...plain.color, index: 0 }, ltypeFlags: 1 };
      put(inner, {
        handle,
        bytes: dwgAssembleEntity(
          type,
          (w, preamble) =>
            part.kind === "line"
              ? writeDwgLine(
                  w,
                  { ...common, preamble },
                  { start: [part.a[0], part.a[1], 0], end: [part.b[0], part.b[1], 0], zerosZ: true, thickness: 0, extrusion: FLAT },
                  true,
                  true,
                )
              : writeDwgLwPolyline(
                  w,
                  { ...common, preamble },
                  {
                    // ⚠ 4 constant width, 16 bulges, 512 closed — each only when its value is there.
                    flag: (part.width !== 0 ? 4 : 0) + (part.points.some((q) => q[2] !== 0) ? 16 : 0) + (part.closed ? 512 : 0),
                    constWidth: part.width,
                    elevation: 0,
                    thickness: 0,
                    extrusion: FLAT,
                    points: part.points.map((q) => [q[0], q[1]] as const),
                    bulges: part.points.some((q) => q[2] !== 0) ? part.points.map((q) => q[2]) : [],
                    vertexIds: [],
                    widths: [],
                  },
                  true,
                  true,
                ),
          [],
          entityHandles(inner, handle, FIXED.layerZero),
        ),
      });
    }
    arrowBlocks.push({ kind, name, header, block, endBlock: allocate(), owned: inner.owned });
  }
  const arrowHandle = (kind: BlockArrow): number | undefined => arrowBlocks.find((a) => a.kind === kind)?.header;
  /** A DIMSTYLE's `DIMBLK` or `DIMLDRBLK`: null for closed filled, else its block's header. */
  const arrowRef = (kind: DimStyle["arrow"]): DwgWriteHandleRef => {
    const handle = kind === "closed-filled" ? undefined : arrowHandle(kind);
    return handle === undefined ? nullRef(DWG_REF_HARD_POINTER) : ref(DWG_REF_HARD_POINTER, handle);
  };

  for (const p of pendingDimensions) objects.set(p.handle, dimensionBytes(p));


  /* ---- 3. the two spaces, the definitions, and the BLOCK/ENDBLK that bracket each ---- */

  /**
   * ⛔ **The BLOCK CONTROL's counted entries, in order — ONE list**, read by the
   * control in "4" and by every anonymous BLOCK entity's name below
   * ({@link dwgAnonymousBlockName}). A name computed from a second copy of this
   * order would be a number that could stop agreeing with the position it
   * claims, and nothing would refuse it.
   *
   * ⚠ A non-active sheet's `*Paper_Space` FIRST, as it was made first: it IS
   * counted (the library's `2:5d`, `basement.dwg`'s `2:6060cb5`), where the
   * active one is not — it is the trailing reference. Then the definitions,
   * then the `*D` blocks — creation order; all 124 real `*D` headers are in
   * their drawing's BLOCK CONTROL.
   */
  const blockControlHeaders: readonly number[] = [
    ...sheetRecords.slice(1).map((s) => s.header),
    ...records.map((r) => r.header),
    ...dimensionBlocks.map((d) => d.header),
    ...arrowBlocks.map((a) => a.header),
  ];
  const controlPosition = (header: number): number => {
    const at = blockControlHeaders.indexOf(header);
    if (at < 0) throw new Error(`block header ${header} is not in the BLOCK CONTROL`);
    return at;
  };

  /**
   * ⚠⚠ **Every entity is HARD-OWNED by its block header** and the list is in the
   * data stream as a `BL` count — so the count and the handles cannot disagree.
   * `writeDwgBlockHeader` writes `owned.length` and then that many references.
   */
  const owned: DwgWriteHandleRef[] = modelSpace.owned.map((h) => ref(DWG_REF_HARD_OWNER, h));

  /**
   * Where a BLOCK or an ENDBLK says it belongs: §20.4.1's entmode, and the
   * owner reference that entmode 0 — and only entmode 0 — stores.
   */
  interface Bracket {
    entmode: number;
    owner: DwgHandleRef | null;
  }

  /**
   * ⛔⛔ **THE TWO SPACES' BRACKETS ARE NOT OWNED THE WAY A DEFINITION'S ARE.**
   * Until 2026-09-23 all four were written entmode 0 with an absolute code-5
   * owner naming their space's BLOCK_HEADER. The corpus writes `*Model_Space`'s
   * BLOCK and ENDBLK with entmode **2** and the active `*Paper_Space`'s with
   * entmode **1**, and no owner at all — 21 of 21 drawings each. The reference
   * application opened and AUDITed Draft's form without comment, twice; **and
   * its `SAVEAS` rewrote all four into the corpus's form** — the entmode
   * changed and the owner was dropped, every other bit unchanged
   * (`fixtures/dwg/refapp-resaved-blocks-AC1032.dwg`, handles 32, 33, 36, 37).
   * So this is the reference application's own spelling, and all four are now
   * byte-identical to its re-encoding. `dwgRefappResaveBlocks.test.ts` holds
   * them there.
   *
   * ⚠ A definition's brackets keep entmode 0: they are owned by a definition,
   * which neither 1 nor 2 can say — see `definitionBracket`.
   */
  const MODEL_BRACKET: Bracket = { entmode: ENTMODE_MODEL, owner: null };
  const PAPER_BRACKET: Bracket = { entmode: 1, owner: null };

  /** The handle stream of a BLOCK or an ENDBLK: its owner when it has one, then layer `0`. */
  const bracketHandles = (bracket: Bracket): DwgBitRun =>
    dwgEntityHandleRun(
      {
        entmode: bracket.entmode,
        reactors: 0,
        xdicMissing: true,
        colorBook: false,
        ltypeFlags: 0,
        plotstyleFlags: 0,
        materialFlags: 0,
        visualStyles: [false, false, false],
      },
      {
        owner: bracket.owner,
        reactors: [],
        xdictionary: null,
        color: null,
        layer: { code: DWG_REF_HARD_POINTER, value: FIXED.layerZero },
        ltype: null,
        material: null,
        plotstyle: null,
        visualStyles: [],
      },
      true,
    );

  const blockEntity = (blockHandle: number, bracket: Bracket, name: string): Uint8Array =>
    writeDwgBlockEntity(
      (w, preamble) =>
        writeDwgCommon(w, { ...commonOf(0x04, blockHandle), preamble, entmode: bracket.entmode }, true, true),
      name,
      bracketHandles(bracket),
    );

  const endBlkEntity = (endHandle: number, bracket: Bracket): Uint8Array =>
    writeDwgEndBlkEntity(
      (w, preamble) =>
        writeDwgCommon(w, { ...commonOf(0x05, endHandle), preamble, entmode: bracket.entmode }, true, true),
      bracketHandles(bracket),
    );

  objects.set(FIXED.modelBlock, blockEntity(FIXED.modelBlock, MODEL_BRACKET, "*Model_Space"));
  objects.set(FIXED.modelEndBlk, endBlkEntity(FIXED.modelEndBlk, MODEL_BRACKET));
  objects.set(FIXED.paperBlock, blockEntity(FIXED.paperBlock, PAPER_BRACKET, "*Paper_Space"));
  objects.set(FIXED.paperEndBlk, endBlkEntity(FIXED.paperEndBlk, PAPER_BRACKET));

  const blockHeader = (block: {
    handle: number;
    name: string;
    anonymous: boolean;
    hasAttributes: boolean;
    basePoint: readonly [number, number, number];
    blockEntity: number;
    endBlock: number;
    owned: readonly DwgWriteHandleRef[];
    inserts: readonly number[];
    /** §20.4.52's group 70. ⚠ Absent is the drawing's unit; a `*D` block's is 0 — 124 of 124. */
    insertUnits?: number;
    /** A space's LAYOUT, when one is written — code 5, as the reference re-saves name theirs. */
    layout?: number;
  }): Uint8Array =>
    writeDwgBlockHeader(
      {
        head: head(block.handle),
        ...leading(FIXED.blockControl, DWG_REF_SOFT_POINTER),
        name: block.name,
        xrefIndexRaw: 0,
        anonymous: block.anonymous,
        /**
         * ⚠ Set exactly when the owned list holds an ATTDEF — 37 of 37 real
         * headers set it, 290 of 290 clear it, and the block drawings'
         * `*Model_Space` is among the 37, so model space follows the rule too.
         */
        hasAttributes: block.hasAttributes,
        isXref: false,
        xrefOverlaid: false,
        loaded: false,
        basePoint: block.basePoint,
        xrefPathName: "",
        /**
         * ⚠ §20.4.52's insert run is a UNARY count — one non-zero byte per
         * INSERT that references this definition, and that many soft pointers
         * after the ENDBLK. **Every byte is 1**, 437 of 437 in the corpus, and
         * **the list is exactly the INSERTs naming the definition** — every
         * one of the 120 real non-anonymous definitions, the 77 with none
         * included, matched against a walk of every INSERT in its drawing.
         * Neither space is ever inserted, so theirs is the terminating zero.
         */
        insertCounts: block.inserts.map(() => 1),
        description: "",
        preview: [],
        /**
         * ⛔⛔ **THE THIRD MEMBER OF THE `INSUNITS` FAMILY.** The note here
         * read *"Draft has no drawing-level unit setting to read, and the
         * template carries 1"* — true when it was written and false from
         * 2026-09-19, when the unit started arriving at `options.unit`. **A
         * comment describing an absence outlives the absence**, and this one
         * kept asserting inches on every block of every drawing for a day
         * after the same constant was fixed one field away.
         *
         * ⚠ §20.4.52's group 70 is the same `INSUNITS` enumeration, so it
         * takes the same table rather than a second copy of it. ⚠ A Draft
         * definition is drawn in the drawing's own units, so its contents
         * declare the drawing's unit too.
         */
        insertUnits: block.insertUnits ?? insUnitsCode(options.unit ?? "unitless"),
        // ⚠ 115 of the corpus's 120 definitions are explodable.
        explodable: true,
        /**
         * ⚠ Group 281, *"scale uniformly"* when 1. **0 here**, because Draft lets
         * a reference be scaled per axis (§7.4) and a definition that refused
         * it would refuse what the drawing already does. The corpus is split,
         * 52 at 0 and 68 at 1.
         */
        blockScaling: 0,
        nullRef: nullRef(DWG_REF_HARD_POINTER),
        blockEntity: ref(DWG_REF_HARD_OWNER, block.blockEntity),
        owned: block.owned,
        endBlock: ref(DWG_REF_HARD_OWNER, block.endBlock),
        // ⚠ Soft pointers, code 4 — 437 of 437.
        inserts: block.inserts.map((h) => ref(DWG_REF_SOFT_POINTER, h)),
        // ⛔ Group 340's LAYOUT — a space's, when the drawing has sheets (code 5,
        // the reference re-saves). ⚠ A definition that is not a sheet has none in
        // any drawing: code 5, null, 120 of 120.
        layout: block.layout ? ref(DWG_REF_HARD_POINTER, block.layout) : nullRef(DWG_REF_HARD_POINTER),
      },
      true,
    );

  objects.set(
    FIXED.modelSpace,
    blockHeader({
      handle: FIXED.modelSpace,
      name: "*Model_Space",
      anonymous: false,
      hasAttributes: modelSpace.attributeDefinitions > 0,
      basePoint: [0, 0, 0],
      blockEntity: FIXED.modelBlock,
      endBlock: FIXED.modelEndBlk,
      owned,
      inserts: [],
      ...(sheetRecords.length ? { layout: MODEL_LAYOUT } : {}),
    }),
  );
  /**
   * ⚠ With no sheet, the active `*Paper_Space` is written empty with no
   * LAYOUT — the form the reference application re-saved byte-identical but
   * for the LAYOUT it added. With sheets, every sheet's — the first at 35.
   */
  if (sheetRecords.length === 0) {
    objects.set(
      FIXED.paperSpace,
      blockHeader({
        handle: FIXED.paperSpace,
        name: "*Paper_Space",
        anonymous: false,
        hasAttributes: false,
        basePoint: [0, 0, 0],
        blockEntity: FIXED.paperBlock,
        endBlock: FIXED.paperEndBlk,
        owned: [],
        inserts: [],
      }),
    );
  }
  for (const sheet of sheetRecords) {
    /**
     * ⚠ A non-active sheet's BLOCK and ENDBLK are owned by its header, entmode
     * 0, `dwgHandleRefTo`'s spelling — the library's `12:2` for a BLOCK two
     * after its header. The active one's are entmode 1, written above.
     */
    if (sheet.header !== FIXED.paperSpace) {
      const bracket = (self: number): Bracket => ({
        entmode: ENTMODE_OWNED,
        owner: dwgHandleRefTo(sheet.header, self, DWG_REF_SOFT_POINTER, true),
      });
      // ⚠ Numbered by its place in the BLOCK CONTROL, as every anonymous
      // BLOCK is ({@link dwgAnonymousBlockName}) — the library's
      // `*Paper_Space0` is the first entry, `basement.dwg`'s `*Paper_Space14`
      // the fifteenth. The active sheet's is `*Paper_Space`, bare, above.
      objects.set(
        sheet.block,
        blockEntity(sheet.block, bracket(sheet.block), dwgAnonymousBlockName("*Paper_Space", controlPosition(sheet.header))),
      );
      objects.set(sheet.endBlock, endBlkEntity(sheet.endBlock, bracket(sheet.endBlock)));
    }
    objects.set(
      sheet.header,
      blockHeader({
        handle: sheet.header,
        // ⚠⚠ EVERY sheet's header is `*Paper_Space`, bare — only the BLOCK is numbered.
        name: "*Paper_Space",
        anonymous: false,
        hasAttributes: sheet.space.attributeDefinitions > 0,
        basePoint: [0, 0, 0],
        blockEntity: sheet.block,
        endBlock: sheet.endBlock,
        owned: sheet.space.owned.map((h) => ref(DWG_REF_HARD_OWNER, h)),
        inserts: [],
        layout: sheet.layout,
      }),
    );
  }

  /**
   * §7.4's DEFINITIONS — a BLOCK_HEADER, a BLOCK, the contents written above
   * through the same emit functions model space uses, and an ENDBLK.
   *
   * ⚠⚠ **What is written as the real files have it**, over the corpus's 120
   * non-anonymous, non-xref definitions: BLOCK and ENDBLK on layer `0`,
   * ByLayer, entmode 0, no reactors, no extension dictionary; the BLOCK's name
   * the same string as its header's, 120 of 120; the header's references to
   * BLOCK, owned entities and ENDBLK all hard owners (code 3), 120 of 120.
   */
  for (const record of records) {
    /**
     * ⛔ A BLOCK entity is owned by its BLOCK_HEADER, which entmode 2 cannot
     * say — 2 means model space and stores no owner. Entmode 0 is the arm that
     * carries one, spelled relatively: 120 of 120 in the corpus, and the
     * reference application wrote MARK's back unchanged.
     */
    const definitionBracket = (self: number): Bracket => ({
      entmode: ENTMODE_OWNED,
      owner: dwgHandleRefTo(record.header, self, DWG_REF_SOFT_POINTER, true),
    });
    // ⚠ An anonymous definition's BLOCK is numbered as a `*D`'s is — the
    // corpus's `*U18`, `*U20`… follow the same rule. Its header stays bare.
    const blockName = record.anonymous
      ? dwgAnonymousBlockName(record.name, controlPosition(record.header))
      : record.name;
    objects.set(record.block, blockEntity(record.block, definitionBracket(record.block), blockName));
    objects.set(record.endBlock, endBlkEntity(record.endBlock, definitionBracket(record.endBlock)));
    objects.set(
      record.header,
      blockHeader({
        handle: record.header,
        name: record.name,
        anonymous: record.anonymous,
        hasAttributes: record.attributeDefinitions > 0,
        basePoint: [record.basePoint.x, record.basePoint.y, 0],
        blockEntity: record.block,
        endBlock: record.endBlock,
        owned: record.owned.map((h) => ref(DWG_REF_HARD_OWNER, h)),
        inserts: record.inserts,
      }),
    );
  }

  /**
   * The dimensions' `*D` blocks, measured over the corpus's 124: the header
   * anonymous, named `*D`, base point (0, 0, 0), **`insertUnits` 0** where an
   * ordinary definition declares the drawing's unit, explodable, no insert
   * list (a DIMENSION is not an INSERT — 0 of 124 list theirs), no dictionary;
   * its BLOCK and ENDBLK entmode 0 on layer `0`, owned by `dwgHandleRefTo`'s
   * rule — codes 8 and 12 on all 124, which is what the rule gives a BLOCK one
   * handle after its header and an ENDBLK two.
   */
  for (const d of dimensionBlocks) {
    const bracket = (self: number): Bracket => ({
      entmode: ENTMODE_OWNED,
      owner: dwgHandleRefTo(d.header, self, DWG_REF_SOFT_POINTER, true),
    });
    objects.set(d.block, blockEntity(d.block, bracket(d.block), dwgAnonymousBlockName("*D", controlPosition(d.header))));
    objects.set(d.endBlock, endBlkEntity(d.endBlock, bracket(d.endBlock)));
    objects.set(
      d.header,
      blockHeader({
        handle: d.header,
        name: "*D",
        anonymous: true,
        hasAttributes: false,
        basePoint: [0, 0, 0],
        blockEntity: d.block,
        endBlock: d.endBlock,
        owned: d.owned.map((h) => ref(DWG_REF_HARD_OWNER, h)),
        inserts: [],
        insertUnits: 0,
      }),
    );
  }

  /**
   * The arrowhead blocks' brackets and headers — as a definition's (entmode 0,
   * owned by `dwgHandleRefTo`'s rule), the header `insertUnits` 0 as both
   * witnesses' (see {@link arrowBlocks}), and no insert list: nothing inserts them.
   */
  for (const a of arrowBlocks) {
    const bracket = (self: number): Bracket => ({
      entmode: ENTMODE_OWNED,
      owner: dwgHandleRefTo(a.header, self, DWG_REF_SOFT_POINTER, true),
    });
    objects.set(a.block, blockEntity(a.block, bracket(a.block), a.name));
    objects.set(a.endBlock, endBlkEntity(a.endBlock, bracket(a.endBlock)));
    objects.set(
      a.header,
      blockHeader({
        handle: a.header,
        name: a.name,
        anonymous: false,
        hasAttributes: false,
        basePoint: [0, 0, 0],
        blockEntity: a.block,
        endBlock: a.endBlock,
        owned: a.owned.map((h) => ref(DWG_REF_HARD_OWNER, h)),
        inserts: [],
        insertUnits: 0,
      }),
    );
  }

  /* ---- 4. the symbol tables ---- */

  objects.set(
    FIXED.blockControl,
    writeDwgTableControl(
      {
        head: head(FIXED.blockControl),
        ...leading(0, DWG_REF_SOFT_POINTER),
        type: DWG_TYPE_BLOCK_CONTROL,
        // ⛔⛔ §20.4.51: *"Doesn't count *MODEL_SPACE and *PAPER_SPACE."* The two
        // spaces are in `trailing`, outside the count and inside the stream.
        // Every definition IS counted, and is a soft owner (code 2).
        numEntries: blockControlHeaders.length,
        // ⚠ `blockControlHeaders`' order — the one the anonymous BLOCK names
        // are numbered by; see there.
        entries: blockControlHeaders.map((h) => ref(DWG_REF_SOFT_OWNER, h)),
        trailing: [
          ref(DWG_REF_HARD_OWNER, FIXED.modelSpace),
          ref(DWG_REF_HARD_OWNER, FIXED.paperSpace),
        ],
      },
      true,
    ),
  );

  objects.set(
    FIXED.layerControl,
    writeDwgTableControl(
      {
        head: head(FIXED.layerControl),
        ...leading(0, DWG_REF_SOFT_POINTER),
        type: DWG_TYPE_LAYER_CONTROL,
        // ⚠ §20.4.53: *"Counts layer 0, too."*
        numEntries: layerObjects.length,
        entries: layerObjects.map((l) => ref(DWG_REF_SOFT_OWNER, l.handle)),
        trailing: [],
      },
      true,
    ),
  );

  objects.set(
    FIXED.styleControl,
    writeDwgTableControl(
      {
        head: head(FIXED.styleControl),
        ...leading(0, DWG_REF_SOFT_POINTER),
        type: DWG_TYPE_STYLE_CONTROL,
        // ⚠ Unlike the linetype control there are no uncounted entries: every
        // STYLE record, `Standard` included, is in the count and the list.
        numEntries: styleRecords.length,
        entries: styleRecords.map((r) => ref(DWG_REF_SOFT_OWNER, r.handle)),
        trailing: [],
      },
      true,
    ),
  );

  objects.set(
    FIXED.ltypeControl,
    writeDwgTableControl(
      {
        head: head(FIXED.ltypeControl),
        ...leading(0, DWG_REF_SOFT_POINTER),
        type: DWG_TYPE_LTYPE_CONTROL,
        // ⛔ §20.4.57: *"Doesn't count BYBLOCK and BYLAYER even though they both
        // have entries."* They are the trailing pair.
        numEntries: 1,
        entries: [ref(DWG_REF_SOFT_OWNER, FIXED.ltypeContinuous)],
        /**
         * ⛔⛔ **BYBLOCK FIRST, THEN BYLAYER — THE OPPOSITE OF §20.4.57's
         * SENTENCE, and the order is how a reader tells the two apart.**
         * §20.4.57 says the handle list is *"the linetypes, ending with BYLAYER
         * and BYBLOCK"*, and this wrote exactly that until 2026-09-23. **Every
         * one of the 21 real drawings in the corpus ends it `ByBlock, ByLayer`**
         * — AC1024, AC1027 and AC1032 alike, measured by resolving the two
         * trailing handles to their records' names.
         *
         * ⚠⚠ **What the wrong order cost, measured in the reference
         * application**: the first `AUDIT` ever run on a Draft DWG reported
         * *"AcDbLinetypeTableRecord: "ByBlock" Special Name Incorrect"* and the
         * same for `"ByLayer"` — two records whose bytes were already identical
         * to the real files'. It took the FIRST trailing handle to be the
         * BYBLOCK linetype, found it named `ByLayer`, and objected to both. And
         * its `SAVEAS` of that file
         * (`fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg`) wrote the
         * belief into §9's header: `LTYPE_BYLAYER` → the record named
         * `ByBlock`. *The records were right; the list that says which is which
         * was not.* `dwgRefappResave.test.ts` holds all three halves.
         *
         * ⚠ INFERRED, not observed: beyond AUDIT, the swap made `CELTYPE` —
         * handle 21, the record named `ByLayer` — the reader's BYBLOCK linetype,
         * so an object drawn in that file there would have been ByBlock.
         */
        trailing: [
          ref(DWG_REF_HARD_OWNER, FIXED.ltypeByBlock),
          ref(DWG_REF_HARD_OWNER, FIXED.ltypeByLayer),
        ],
      },
      true,
    ),
  );

  for (const [handle, type] of [
    [FIXED.viewControl, DWG_TYPE_VIEW_CONTROL],
    [FIXED.ucsControl, DWG_TYPE_UCS_CONTROL],
    [FIXED.vportControl, DWG_TYPE_VPORT_CONTROL],
  ] as const) {
    objects.set(
      handle,
      writeDwgControl(
        {
          head: head(handle),
          ...leading(0, DWG_REF_SOFT_POINTER),
          type,
          numEntries: 0,
          entries: [],
        },
        true,
      ),
    );
  }

  /**
   * §20.4.67's DIMSTYLE CONTROL — every record, soft owners (code 2), then the
   * undocumented `RC`-counted run of hard pointers (code 5) `writeDwgControl`
   * calls `moreHandles`.
   *
   * ⚠⚠ **The run lists every record, in handle order** — what 18 of the 21
   * corpus drawings do (every block and title-block drawing: 4 of 4, and 1 of 1
   * in `STL RECT TUBE.dwg`). The other three, the drawings with the most
   * history, list a subset — four of six, nine and ten, `Standard` never among
   * them — in no order this writer can derive. Until 2026-09-23 the run was
   * written EMPTY, which no drawing does (header item 7).
   */
  objects.set(
    FIXED.dimStyleControl,
    writeDwgControl(
      {
        head: head(FIXED.dimStyleControl),
        ...leading(0, DWG_REF_SOFT_POINTER),
        type: DWG_TYPE_DIMSTYLE_CONTROL,
        numEntries: dimStyleRecords.length,
        entries: dimStyleRecords.map((r) => ref(DWG_REF_SOFT_OWNER, r.handle)),
        moreHandles: dimStyleRecords
          .map((r) => r.handle)
          .sort((a, b) => a - b)
          .map((h) => ref(DWG_REF_HARD_POINTER, h)),
      },
      true,
    ),
  );

  /**
   * §20.4.68's DIMSTYLE records — see `dwgDimStyleValues` for what each Draft
   * field becomes and `DWG_STANDARD_DIMSTYLE` for everything else.
   *
   * ⚠⚠ **What is written as the real files have it**, over the corpus's 94:
   * no Xdep bit (94 of 94), `xrefindex+1` 0, no dictionary (94 of 94), the
   * R2013 bit clear (88 of 88), the owner `dwgHandleRefTo`'s spelling of the
   * control (code 4 absolute on 25, 8 on 18, 12 on 51 — 94 of 94 the rule's),
   * every reference after it code 5, the external-reference block null (94 of
   * 94), `DIMBLK1` and `DIMBLK2` null (94 of 94), and the three linetypes
   * `ByLayer` — 23 of 94; the other 71, `Standard` among them, name none, and
   * with every layer this writer produces `Continuous` the two draw alike.
   * ⚠ No EED: `Standard` carries none (3 of 3); the annotative and
   * dimension-break xdata the other 91 carry is not written.
   */
  for (const record of dimStyleRecords) {
    const mapped = record.style
      ? dwgDimStyleValues(record.style, options.units ?? DEFAULT_UNITS)
      : { values: { ...DWG_STANDARD_DIMSTYLE }, post: "", losses: [] };
    for (const loss of mapped.losses) note(result.approximated, loss);
    const textStyle = record.style ? drawing.textStyle(record.style.textStyleId) : null;
    const byLayer = ref(DWG_REF_HARD_POINTER, FIXED.ltypeByLayer);
    objects.set(
      record.handle,
      writeDwgDimStyle(
        {
          head: head(record.handle),
          owner: dwgHandleRefTo(FIXED.dimStyleControl, record.handle, DWG_REF_SOFT_POINTER, true),
          reactorRefs: [],
          xdic: null,
          name: record.name,
          xrefIndexRaw: 0,
          values: mapped.values,
          post: mapped.post,
          altPost: "",
          altMzs: "",
          mzs: "",
          xrefBlock: nullRef(DWG_REF_HARD_POINTER),
          DIMTXSTY: ref(
            DWG_REF_HARD_POINTER,
            (textStyle ? styleHandles.get(textStyle.id) : undefined) ?? FIXED.styleStandard,
          ),
          // ⚠ Null is the format's closed filled arrowhead; every other kind its block (fix/092).
          DIMLDRBLK: record.style ? arrowRef(resolveDimStyle(record.style, undefined, "leader").arrow) : nullRef(DWG_REF_HARD_POINTER),
          // ⚠ A tick is `DIMTSZ`, which a reader takes first: its `DIMBLK` stays null, as the DXF writer's.
          DIMBLK: record.style && record.style.arrow !== "tick" ? arrowRef(record.style.arrow) : nullRef(DWG_REF_HARD_POINTER),
          DIMBLK1: nullRef(DWG_REF_HARD_POINTER),
          DIMBLK2: nullRef(DWG_REF_HARD_POINTER),
          DIMLTYPE: byLayer,
          DIMLTEX1: byLayer,
          DIMLTEX2: byLayer,
        },
        true,
      ),
    );
  }

  objects.set(
    FIXED.appIdControl,
    writeDwgControl(
      {
        head: head(FIXED.appIdControl),
        ...leading(0, DWG_REF_SOFT_POINTER),
        type: DWG_TYPE_APPID_CONTROL,
        numEntries: 1,
        entries: [ref(DWG_REF_SOFT_OWNER, FIXED.appIdAcad)],
      },
      true,
    ),
  );

  objects.set(
    FIXED.appIdAcad,
    writeDwgAppId(
      {
        head: head(FIXED.appIdAcad),
        ...leading(FIXED.appIdControl, DWG_REF_SOFT_POINTER),
        name: "ACAD",
        xrefIndexRaw: 0,
        unknownRc: 0,
        xrefBlock: nullRef(DWG_REF_HARD_POINTER),
      },
      true,
    ),
  );

  /**
   * The STYLE records — `Standard` at 17 and every other Draft style after the
   * layers. See {@link styleRecords} for the numbering.
   *
   * ⚠⚠ **A style Draft does not have is written as the reference `Standard`**
   * — the shipped `txt` shape font, height not fixed, last height 0.2: the
   * record this writer always wrote, and field for field what all five corpus
   * drawings carry at handle 17.
   *
   * ⚠⚠ **A Draft style's height goes out as the FIXED height, which is what
   * Draft's own model says it is**: `TextStyle.height` documents a style height
   * of 0 as meaning always ask, the common CAD convention. `dxf.ts` writes the
   * same number to group 40. Every text also carries its own height, which is
   * what it is drawn at; the fixed height governs what a CAD program's TEXT
   * command offers next. ⚠ The note this replaced said a non-zero fixed height
   * *"would override every text object"*, and the corpus contradicts it: of the
   * 916 real MTEXTs whose STYLE handle names a style with a fixed height, **761
   * carry a different height of their own** — `CZ TXT` is fixed at 3/32 and
   * holds MTEXTs of 4.5 and 12 (measured 2026-09-23, style handles resolved
   * against the tables fixture). It is on the checklist regardless.
   *
   * ⚠ `lastHeight` is §20.4.56's group 42, the height the TEXT command last
   * used — a prompt default, not a property of any text. The style's own height
   * when it has one, else the usual 0.2.
   */
  for (const record of styleRecords) {
    const s = record.style;
    const eed = s ? styleFontEed(s) : [];
    objects.set(
      record.handle,
      writeDwgStyle(
        {
          head: { ...head(record.handle), eed },
          ...leading(FIXED.styleControl, DWG_REF_SOFT_POINTER),
          name: record.name,
          xrefIndexRaw: 0,
          vertical: false,
          shapeFile: false,
          fixedHeight: s ? s.height : 0,
          widthFactor: s ? s.widthFactor : 1,
          // ⚠ RADIANS on the wire; Draft's style holds degrees.
          obliqueAngle: s ? (s.obliqueAngle * Math.PI) / 180 : 0,
          generation: 0,
          lastHeight: s && s.height > 0 ? s.height : 0.2,
          // ⛔ EMPTY when the typeface is in the xdata — see `styleFontEed`. A
          // style with no family to name keeps the shipped `txt`.
          fontName: eed.length ? "" : "txt",
          bigFontName: "",
          xrefBlock: nullRef(DWG_REF_HARD_POINTER),
        },
        true,
      ),
    );
  }

  /**
   * The three linetypes every drawing has.
   *
   * ⚠ `ByBlock` and `ByLayer` are entries of the table that the control object's
   * count excludes; `Continuous` is the one it counts. All three are unbroken —
   * no dashes — so none of them needs §20.4.58's 512-byte strings area, and
   * `writeDwgLtype` refuses one that does not match its dashes.
   */
  for (const [handle, name, description] of [
    [FIXED.ltypeByBlock, "ByBlock", ""],
    [FIXED.ltypeByLayer, "ByLayer", ""],
    [FIXED.ltypeContinuous, "Continuous", "Solid line"],
  ] as const) {
    objects.set(
      handle,
      writeDwgLtype(
        {
          head: head(handle),
          ...leading(FIXED.ltypeControl, DWG_REF_SOFT_POINTER),
          name,
          description,
          xrefIndexRaw: 0,
          patternLength: 0,
          // ⚠ §20.4.58: *"Always 'A'"* — 65, on all 129 measured.
          alignment: 65,
          dashes: [],
          textArea: null,
          xrefBlock: nullRef(DWG_REF_HARD_POINTER),
          shapeRefs: [],
        },
        true,
      ),
    );
  }

  /* ---- 4b. the materials (MAT-6) ---- */

  /**
   * ⛔ `ACAD_MATERIAL` and its MATERIALs — allocated LAST, so every other
   * handle is what it would be without them, and laid out as
   * `dwgExportMaterials.ts` measured the reference application laying them out.
   * Each MATERIAL is followed by its extension dictionary and its `*TILE`
   * records when it has a scaled map, the order of its re-saves.
   */
  let materialDictionary = 0;
  let materialHandles: { count: number; byLayer: number; global: number; byEntry: ReadonlyMap<DwgMaterialEntry, number> } | null = null;
  /** ⚠ The first class number — the only class this writer registers. */
  const MATERIAL_CLASS_NUMBER = 500;
  if (materialPlan) {
    materialDictionary = allocate();
    const placed = materialPlan.entries.map((entry) => {
      const handle = allocate();
      const xdic = entry.tiles.length ? allocate() : 0;
      const tiles = entry.tiles.map((channel) => ({ channel, handle: allocate() }));
      return { entry, handle, xdic, tiles };
    });
    objects.set(
      materialDictionary,
      writeDwgDictionary(
        {
          head: { ...head(materialDictionary), reactors: 1 },
          owner: ref(DWG_REF_SOFT_POINTER, FIXED.namedObjects),
          reactorRefs: [ref(DWG_REF_SOFT_POINTER, FIXED.namedObjects)],
          xdic: null,
          cloning: 1,
          hardOwner: 0,
          entries: dwgDictionaryOrder(placed.map((p) => ({ name: p.entry.name, handle: p.handle }))).map((e) => ({
            name: e.name,
            ref: ref(DWG_REF_SOFT_OWNER, e.handle),
          })),
        },
        true,
      ),
    );
    for (const { entry, handle, xdic, tiles } of placed) {
      objects.set(
        handle,
        writeDwgMaterial(
          {
            head: { ...head(handle), reactors: 1, xdicMissing: xdic === 0 },
            owner: dwgHandleRefTo(materialDictionary, handle, DWG_REF_SOFT_POINTER, true),
            reactorRefs: [ref(DWG_REF_SOFT_POINTER, materialDictionary)],
            xdic: xdic ? ref(DWG_REF_HARD_OWNER, xdic) : null,
            type: MATERIAL_CLASS_NUMBER,
            material: entry.body,
          },
          true,
        ),
      );
      if (!xdic) continue;
      objects.set(
        xdic,
        writeDwgDictionary(
          {
            head: head(xdic),
            owner: dwgHandleRefTo(handle, xdic, DWG_REF_SOFT_POINTER, true),
            reactorRefs: [],
            xdic: null,
            cloning: 1,
            hardOwner: 1,
            entries: dwgDictionaryOrder(tiles.map((tile) => ({ name: DWG_TILE_NAME[tile.channel], handle: tile.handle }))).map(
              (e) => ({ name: e.name, ref: ref(DWG_REF_SOFT_OWNER, e.handle) }),
            ),
          },
          true,
        ),
      );
      for (const tile of tiles) {
        objects.set(
          tile.handle,
          writeDwgXRecord(
            {
              head: { ...head(tile.handle), reactors: 1 },
              owner: dwgHandleRefTo(xdic, tile.handle, DWG_REF_SOFT_POINTER, true),
              reactorRefs: [ref(DWG_REF_SOFT_POINTER, xdic)],
              xdic: null,
              cloning: 1,
              items: DWG_TILE_ITEMS,
            },
            true,
          ),
        );
      }
    }
    materialHandles = {
      count: placed.length,
      byLayer: placed.find((p) => p.entry === materialPlan.byLayer)!.handle,
      global: placed.find((p) => p.entry === materialPlan.global)!.handle,
      byEntry: new Map(placed.map((p) => [p.entry, p.handle])),
    };
  }
  /**
   * ⛔ Each LAYER's material: its own (`Layer.material`) when that material
   * was written WHOLE, else `Global` — and a layer whose material was refused
   * or is not in the table is COUNTED (`layerMaterial`), never pointed at a
   * neighbour or at nothing. ⚠ A drawing with no materials writes the null
   * reference it always did — and a layer naming one there is counted too.
   */
  for (const { layer, write } of layerWrites) {
    const own = layer?.material === undefined ? undefined : materialPlan?.byMaterialId.get(layer.material);
    if (layer?.material !== undefined && !own) note(result.approximated, "layerMaterial");
    if (!materialHandles) {
      write(nullRef(DWG_REF_HARD_POINTER));
      continue;
    }
    const handle = own ? materialHandles.byEntry.get(own)! : materialHandles.global;
    write(ref(DWG_REF_HARD_POINTER, handle));
  }

  /* ---- 5. the dictionaries ---- */

  const dictionary = (
    handle: number,
    owner: number,
    entries: readonly DwgWriteDictionaryEntry[],
  ): Uint8Array =>
    writeDwgDictionary(
      {
        head: head(handle),
        ...leading(owner, owner === 0 ? DWG_REF_SOFT_POINTER : DWG_REF_HARD_OWNER),
        // ⚠ Group 281. 0 in every dictionary measured whose entries are objects
        // it owns; the flag chooses what happens to a duplicate on insert.
        cloning: 0,
        hardOwner: 0,
        entries,
      },
      true,
    );

  objects.set(
    FIXED.namedObjects,
    dictionary(FIXED.namedObjects, 0, [
      { name: "ACAD_GROUP", ref: ref(DWG_REF_HARD_OWNER, FIXED.dictGroup) },
      { name: "ACAD_LAYOUT", ref: ref(DWG_REF_HARD_OWNER, FIXED.dictLayout) },
      /**
       * ⚠ Soft owner (2), as the real files name `ACAD_MATERIAL` in all seven
       * R2007+ fixtures — and every other entry of its root dictionary. The
       * four entries around it keep this writer's older hard-owner spelling:
       * changing them would change every DWG Draft writes, and is not this
       * card's.
       */
      ...(materialPlan ? [{ name: "ACAD_MATERIAL", ref: ref(DWG_REF_SOFT_OWNER, materialDictionary) }] : []),
      { name: "ACAD_MLINESTYLE", ref: ref(DWG_REF_HARD_OWNER, FIXED.dictMLineStyle) },
      { name: "ACAD_PLOTSETTINGS", ref: ref(DWG_REF_HARD_OWNER, FIXED.dictPlotSettings) },
      { name: "ACAD_PLOTSTYLENAME", ref: ref(DWG_REF_HARD_OWNER, FIXED.dictPlotStyles) },
    ]),
  );
  objects.set(FIXED.dictGroup, dictionary(FIXED.dictGroup, FIXED.namedObjects, []));
  /**
   * ⛔ §9's LAYOUTs — `Model`'s and one per sheet — when the drawing has a
   * sheet, and the `ACAD_LAYOUT` entries naming them: in NAME order, soft
   * owners, as all six committed drawings hold theirs. Each LAYOUT is owned by
   * the dictionary and lists it as its one reactor (`4:1a` twice — all 22
   * measured LAYOUTs); see `dwgExportLayouts.ts` for every field.
   */
  const layoutEntries: { name: string; handle: number }[] = [];
  /** The active sheet's limits and extents, for the header — see `paperSpace` there. */
  let activePaper: NonNullable<Parameters<typeof dwgExportHeaderSection>[0]["paperSpace"]> | undefined;
  if (sheetRecords.length) {
    const layoutObject = (
      handle: number,
      body: Parameters<typeof writeDwgLayout>[0]["body"],
      paperSpaceBlock: number,
      ownView: number,
      viewports: readonly number[],
    ): Uint8Array =>
      writeDwgLayout(
        {
          // ⚠ The R2013 bit is "has a data-storage record" — Draft writes none.
          head: { ...head(handle), reactors: 1 },
          owner: ref(DWG_REF_SOFT_POINTER, FIXED.dictLayout),
          reactorRefs: [ref(DWG_REF_SOFT_POINTER, FIXED.dictLayout)],
          xdic: null,
          body,
          refs: {
            plotView: nullRef(DWG_REF_HARD_POINTER),
            visualStyle: nullRef(DWG_REF_SOFT_POINTER),
            paperSpaceBlock: ref(DWG_REF_SOFT_POINTER, paperSpaceBlock),
            // ⚠ The sheet's own view when it has one, as `basement.dwg`'s two;
            // the reference fresh sheets, which have none, name nothing.
            // `Model`'s names the `*Active` VPORT, which this writer has no
            // table for (`omitted: "vportTable"`) — so nothing.
            lastActiveViewport: ownView ? ref(DWG_REF_SOFT_POINTER, ownView) : nullRef(DWG_REF_SOFT_POINTER),
            baseUcs: nullRef(DWG_REF_HARD_POINTER),
            namedUcs: nullRef(DWG_REF_HARD_POINTER),
            viewports: viewports.map((h) => ref(DWG_REF_SOFT_POINTER, h)),
          },
        },
        true,
      );
    objects.set(MODEL_LAYOUT, layoutObject(MODEL_LAYOUT, DWG_MODEL_LAYOUT_BODY, FIXED.modelSpace, 0, []));
    layoutEntries.push({ name: DWG_MODEL_LAYOUT_BODY.name, handle: MODEL_LAYOUT });
    for (const sheet of sheetRecords) {
      const b = sheet.bounds;
      const grown = Number.isFinite(b.minX);
      const viewports = sheet.ownView ? [sheet.ownView, ...sheet.space.sheet!.viewports] : [];
      objects.set(
        sheet.layout,
        layoutObject(
          sheet.layout,
          dwgSheetLayoutBody(sheet.name, sheet.tabOrder, sheet.paper, {
            // ⚠ INFERRED: what the sheet holds, or its paper when it holds nothing.
            min: grown ? [b.minX, b.minY, 0] : [0, 0, 0],
            max: grown ? [b.maxX, b.maxY, 0] : [sheet.paper.width, sheet.paper.height, 0],
          }),
          sheet.header,
          sheet.ownView,
          viewports,
        ),
      );
      layoutEntries.push({ name: sheet.name, handle: sheet.layout });
      if (sheet.header === FIXED.paperSpace) {
        const body = dwgSheetLayoutBody(sheet.name, sheet.tabOrder, sheet.paper, {
          min: grown ? [b.minX, b.minY, 0] : [0, 0, 0],
          max: grown ? [b.maxX, b.maxY, 0] : [sheet.paper.width, sheet.paper.height, 0],
        });
        activePaper = {
          limits: { min: body.limitsMin, max: body.limitsMax },
          extents: { min: body.extentsMin, max: body.extentsMax },
        };
      }
    }
  }
  objects.set(
    FIXED.dictLayout,
    dictionary(
      FIXED.dictLayout,
      FIXED.namedObjects,
      dwgDictionaryOrder(layoutEntries).map((e) => ({ name: e.name, ref: ref(DWG_REF_SOFT_OWNER, e.handle) })),
    ),
  );
  objects.set(FIXED.dictMLineStyle, dictionary(FIXED.dictMLineStyle, FIXED.namedObjects, []));
  objects.set(
    FIXED.dictPlotSettings,
    dictionary(FIXED.dictPlotSettings, FIXED.namedObjects, []),
  );
  objects.set(
    FIXED.dictPlotStyles,
    dictionary(FIXED.dictPlotStyles, FIXED.namedObjects, [
      { name: "Normal", ref: ref(DWG_REF_HARD_OWNER, FIXED.placeholder) },
    ]),
  );
  objects.set(
    FIXED.placeholder,
    writeDwgPlaceholder(
      {
        head: head(FIXED.placeholder),
        ...leading(FIXED.dictPlotStyles, DWG_REF_HARD_OWNER),
      },
      true,
    ),
  );

  /* ---- 6. the objects section and its map ---- */

  /**
   * ⚠⚠ **ASCENDING HANDLE ORDER, and it is not a tidiness preference.** §23.1's
   * rows are `MC` handle DELTAS, which are unsigned — `writeDwgObjectMap` refuses
   * a row whose handle is not greater than the one before it, and `mc()` would
   * throw on the negative delta anyway.
   */
  const order = [...objects.keys()].sort((a, b) => a - b);
  const rows: { handle: number; offset: number }[] = [];
  const chunks: Uint8Array[] = [DWG_OBJECTS_SECTION_PROLOGUE];
  let at = DWG_OBJECTS_SECTION_PROLOGUE.length;
  for (const handle of order) {
    const body = objects.get(handle)!;
    rows.push({ handle, offset: at });
    chunks.push(body);
    // ⚠ §20.2's two CRC bytes, after the object and outside its `MS`. The
    // object map's next offset counts them — measured: every real section's
    // offsets tile with exactly this stride.
    chunks.push(dwgObjectCrcBytes(body));
    at += body.length + 2;
  }
  const objectsSection = dwgJoin(chunks);
  const handlesSection = writeDwgObjectMap(rows);

  /* ---- 7. the header ---- */

  /**
   * The current dimension style — Draft's `currentDimStyle`, or the first
   * record when that names no written style — and the header's copy of it.
   */
  const currentDimStyle = (() => {
    const handle = dimStyleHandles.get(drawing.currentDimStyle.styleId) ?? dimStyleRecords[0]!.handle;
    const record = dimStyleRecords.find((r) => r.handle === handle)!;
    const mapped = record.style
      ? dwgDimStyleValues(record.style, options.units ?? DEFAULT_UNITS)
      : { values: { ...DWG_STANDARD_DIMSTYLE }, post: "" };
    const textStyle = record.style ? drawing.textStyle(record.style.textStyleId) : null;
    const style = record.style;
    return {
      handle,
      textStyle: (textStyle ? styleHandles.get(textStyle.id) : undefined) ?? FIXED.styleStandard,
      // ⚠ The current style's arrowhead blocks, as its record names them (fix/092).
      leaderBlock: style ? arrowRef(resolveDimStyle(style, undefined, "leader").arrow).value : 0,
      block: style && style.arrow !== "tick" ? arrowRef(style.arrow).value : 0,
      header: mapped,
    };
  })();

  const now = options.now ?? new Date();
  const stamp = julian(now);
  const finite = Number.isFinite(minX);
  const headerSection = writeDwgHeaderSection(
    dwgExportHeaderSection({
      // ⛔ One past the highest handle. An editor allocates the next object from
      // this, so a seed inside the map is a drawing whose next edit collides.
      handseed: nextHandle,
      unit: options.unit,
      units: options.units,
      dimensionStyle: currentDimStyle.header,
      ...(activePaper ? { paperSpace: activePaper } : {}),
      extents: {
        min: finite ? [minX, minY, 0] : [0, 0, 0],
        max: finite ? [maxX, maxY, 0] : [0, 0, 0],
      },
      handles: {
        CLAYER: { code: 5, value: FIXED.layerZero },
        TEXTSTYLE: { code: 5, value: FIXED.styleStandard },
        CELTYPE: { code: 5, value: FIXED.ltypeByLayer },
        // ⚠ `ByLayer`, as all seven R2007+ fixtures; null when no materials are written.
        CMATERIAL: { code: 5, value: materialHandles?.byLayer ?? 0 },
        // ⚠ The current dimension style — until 2026-09-23 null, as no drawing has it.
        DIMSTYLE: { code: 5, value: currentDimStyle.handle },
        CMLSTYLE: { code: 5, value: 0 },
        PUCSNAME: { code: 5, value: 0 },
        PUCSORTHOREF: { code: 5, value: 0 },
        PUCSBASE: { code: 5, value: 0 },
        UCSNAME: { code: 5, value: 0 },
        UCSORTHOREF: { code: 5, value: 0 },
        UCSBASE: { code: 5, value: 0 },
        DIMTXSTY: { code: 5, value: currentDimStyle.textStyle },
        DIMLDRBLK: { code: 5, value: currentDimStyle.leaderBlock },
        DIMBLK: { code: 5, value: currentDimStyle.block },
        DIMBLK1: { code: 5, value: 0 },
        DIMBLK2: { code: 5, value: 0 },
        DIMLTYPE: { code: 5, value: FIXED.ltypeByLayer },
        DIMLTEX1: { code: 5, value: FIXED.ltypeByLayer },
        DIMLTEX2: { code: 5, value: FIXED.ltypeByLayer },
        BLOCK_CONTROL: { code: 3, value: FIXED.blockControl },
        LAYER_CONTROL: { code: 3, value: FIXED.layerControl },
        STYLE_CONTROL: { code: 3, value: FIXED.styleControl },
        LINETYPE_CONTROL: { code: 3, value: FIXED.ltypeControl },
        VIEW_CONTROL: { code: 3, value: FIXED.viewControl },
        UCS_CONTROL: { code: 3, value: FIXED.ucsControl },
        VPORT_CONTROL: { code: 3, value: FIXED.vportControl },
        APPID_CONTROL: { code: 3, value: FIXED.appIdControl },
        DIMSTYLE_CONTROL: { code: 3, value: FIXED.dimStyleControl },
        DICT_ACAD_GROUP: { code: 5, value: FIXED.dictGroup },
        DICT_ACAD_MLINESTYLE: { code: 5, value: FIXED.dictMLineStyle },
        DICT_NAMED_OBJECTS: { code: 3, value: FIXED.namedObjects },
        DICT_LAYOUTS: { code: 5, value: FIXED.dictLayout },
        DICT_PLOTSETTINGS: { code: 5, value: FIXED.dictPlotSettings },
        DICT_PLOTSTYLES: { code: 5, value: FIXED.dictPlotStyles },
        DICT_MATERIALS: { code: 5, value: materialDictionary },
        DICT_COLORS: { code: 5, value: 0 },
        DICT_VISUALSTYLE: { code: 5, value: 0 },
        DICT_UNKNOWN_R2013: { code: 5, value: 0 },
        BLOCK_RECORD_PAPER_SPACE: { code: 5, value: FIXED.paperSpace },
        BLOCK_RECORD_MODEL_SPACE: { code: 5, value: FIXED.modelSpace },
        LTYPE_BYLAYER: { code: 5, value: FIXED.ltypeByLayer },
        LTYPE_BYBLOCK: { code: 5, value: FIXED.ltypeByBlock },
        LTYPE_CONTINUOUS: { code: 5, value: FIXED.ltypeContinuous },
        INTERFEREOBJVS: { code: 5, value: 0 },
        INTERFEREVPVS: { code: 5, value: 0 },
        DRAGVS: { code: 5, value: 0 },
      },
    }),
  );

  /* ---- 8. the small sections, and the file ---- */

  const auxHeader = writeDwgAuxHeaderSection({
    // ⚠ 129 bytes for R2018; the 123-byte form is R2013 and earlier.
    wide: true,
    signature: [0xff, 0x77, 0x01],
    version: 33,
    maintenance: 0,
    saves: 1,
    minusOne: 0xffffffff,
    savesPart1: 1,
    savesPart2: 0,
    unknown: 0,
    version2: 33,
    maintenance2: 0,
    version3: 33,
    maintenance3: 0,
    constants: [0, 0, 0, 0],
    zero: 0,
    one: 1,
    words: [0, 0, 0, 0, 0],
    created: stamp,
    updated: stamp,
    handseed: nextHandle,
    educationalPlotStamp: 0,
    zero2: 0,
    savesDelta: 0,
    tail: [0, 0, 0, 0, 0, 0, 0, 0],
  });

  const summaryInfo = writeDwgSummaryInfoSection({
    title: "",
    subject: "",
    author: "",
    keywords: "",
    comments: "",
    lastSavedBy: "",
    revisionNumber: "",
    hyperlinkBase: "",
    editingTime: { day: 0, milliseconds: 0 },
    created: stamp,
    updated: stamp,
    properties: [],
    unknown1: 0,
    unknown2: 0,
  });

  const sections: DwgFileSection[] = [
    {
      /**
       * ⛔⛔ **NO ENTRIES, AND THAT IS A REFUSAL RATHER THAN A GAP.** Every real
       * `AcDb:AppInfo` carries two entries behind 16-byte checksums, and the
       * first of them is the format owner's *"Trusted DWG"* claim naming the
       * application that saved the file. **Draft is not that application**, the
       * checksum function is not established here, and a file asserting
       * otherwise would be a lie in a field a drafter cannot see. The section
       * is written with its header and no entries.
       *
       * ⚠ Uncompressed, which is what every real drawing does with this section
       * — `compressed = 1`, 21 of 21 — and which gives it the 128-byte page
       * granularity §4.5 uses for an uncompressed section.
       */
      name: "AcDb:AppInfo",
      data: writeDwgAppInfoSection({ unknown: 3, name: "AppInfoDataList", entries: [] }),
      compressed: false,
    },
    { name: "AcDb:SummaryInfo", data: summaryInfo, compressed: false },
    { name: "AcDb:RevHistory", data: writeDwgRevHistorySection({ words: [0, 0, 1, 0] }) },
    { name: "AcDb:AcDbObjects", data: objectsSection },
    {
      name: "AcDb:ObjFreeSpace",
      data: writeDwgObjFreeSpaceSection({
        unknown: 0,
        objects: rows.length,
        updated: stamp,
        valueCount: 4,
        // ⚠ §21.1's own eight, and 21 of 21 drawings carry exactly these.
        values: [0x32, 0, 0x64, 0, 0x200, 0, 0xffffffff, 0],
      }),
    },
    { name: "AcDb:Template", data: writeDwgTemplateSection({ description: "", measurement: 1 }) },
    { name: "AcDb:Handles", data: handlesSection },
    /**
     * ⚠ Legal and unlike any drawing: no measured file registers fewer than 8
     * classes (the reference re-saves of Draft's DWGs) and the reference
     * application's own hold 262 or more. The one class-based object this
     * writer emits is MATERIAL, so the list is that one row when a material is
     * written, and empty otherwise — every drawing without materials keeps the
     * section it always had.
     */
    {
      name: "AcDb:Classes",
      data: writeDwgClasses(
        materialHandles
          ? [{ ...DWG_MATERIAL_CLASS, number: MATERIAL_CLASS_NUMBER, numObjects: materialHandles.count }]
          : [],
      ),
    },
    { name: "AcDb:AuxHeader", data: auxHeader },
    { name: "AcDb:Header", data: headerSection },
  ];

  result.bytes = writeDwgFile({ signature: DWG_EXPORT_VERSION, sections });
  return result;
}

/**
 * ⚠ Re-exported so a caller assembling an object stream of its own does not have
 * to reach past this module into `convert/`.
 */
export { dwgBitRun, DwgBitWriter };

/**
 * The loss report as SENTENCES, in the drafter's language.
 *
 * ## ⚠⚠ WHY THE EXPORTER DOES NOT RETURN THESE DIRECTLY
 *
 * `DwgExportResult` carries CODES — `entityColor`, `layerOff` — because a
 * count of `entityColor` is a number of entities and a count of `layerOff` is
 * a number of layers, and the caller has to be able to tell them apart. This
 * turns them into text, once, so every door that ever offers a DWG save prints
 * the same sentences rather than inventing its own.
 *
 * ⚠⚠ **`unsupported` NAMES THE TYPES.** `threeDmExport.ts` records why in its
 * own report: a drafter reading *"3 objects not exported"* has to guess which
 * three, and the answer decides whether the file is usable or useless. The names
 * are Draft's own — the nouns the properties panel shows — through
 * `entityTypeName`, so they are translated with everything else.
 *
 * ⛔ The model-space sentence is unconditional and last. It is not a loss that
 * happened to this drawing; it is the shape of what a DWG from Draft currently
 * IS, and a drafter about to send one needs it whether or not anything else
 * went wrong.
 */
export function dwgExportDegraded(result: DwgExportResult): string[] {
  const lines: string[] = [];
  const unsupported = [...result.unsupported.entries()];
  if (unsupported.length > 0) {
    const total = unsupported.reduce((n, [, count]) => n + count, 0);
    lines.push(
      tPlural("dwgExport.degraded.unsupported", total, {
        count: total,
        types: unsupported.map(([type]) => entityTypeName(type as EntityType)).join(", "),
        /**
         * ⚠⚠ The writer's own list, so the sentence cannot fall behind it —
         * it named seven kinds for a day after four more had started going out.
         */
        written: DWG_WRITTEN_TYPES.map((type) => entityTypeName(type)).join(", "),
      }),
    );
  }
  /**
   * ⚠⚠ **THE KEYS ARE WRITTEN OUT, NOT BUILT FROM THE REASON CODE.** A template
   * literal would be shorter and `i18n.test.ts`'s orphan sweep cannot see
   * through one — a catalogue key nothing cites LITERALLY reads as an orphan,
   * and the guard is right to say so: a key assembled at runtime is a key
   * nothing can prove is reachable.
   */
  for (const [reason, key] of [
    ["layerOff", "dwgExport.degraded.layerOff"],
    ["layerLinetype", "dwgExport.degraded.layerLinetype"],
    ["layerLineweight", "dwgExport.degraded.layerLineweight"],
    ["layerNesting", "dwgExport.degraded.layerNesting"],
    ["layerMaterial", "dwgExport.degraded.layerMaterial"],
    ["entityColor", "dwgExport.degraded.entityColor"],
    ["entityLineweight", "dwgExport.degraded.entityLineweight"],
    ["entityLinetype", "dwgExport.degraded.entityLinetype"],
    ["entityThickness", "dwgExport.degraded.entityThickness"],
    ["entityPlane", "dwgExport.degraded.entityPlane"],
    ["entityMaterial", "dwgExport.degraded.entityMaterial"],
    ["textLines", "dwgExport.degraded.textLines"],
    ["textWrap", "dwgExport.degraded.textWrap"],
    ["textFormatting", "dwgExport.degraded.textFormatting"],
    ["textFields", "dwgExport.degraded.textFields"],
    ["textBackground", "dwgExport.degraded.textBackground"],
    ["textStretch", "dwgExport.degraded.textStretch"],
    ["attributeLines", "dwgExport.degraded.attributeLines"],
    ["blockClip", "dwgExport.degraded.blockClip"],
    ["blockRenamed", "dwgExport.degraded.blockRenamed"],
    ["components", "dwgExport.degraded.components"],
    ["splineFitPoints", "dwgExport.degraded.splineFitPoints"],
    ["hatchAssociative", "dwgExport.degraded.hatchAssociative"],
    ["hatchPatternMissing", "dwgExport.degraded.hatchPatternMissing"],
    ["hatchSolidColor", "dwgExport.degraded.hatchSolidColor"],
    ["dimensionAssociative", "dwgExport.degraded.dimensionAssociative"],
    ["dimensionOverrides", "dwgExport.degraded.dimensionOverrides"],
    ["dimensionBackground", "dwgExport.degraded.dimensionBackground"],
    ["dimensionAnnotative", "dwgExport.degraded.dimensionAnnotative"],
    ["dimensionOrdinateSign", "dwgExport.degraded.dimensionOrdinateSign"],
    ["dimStyleTextDirection", "dwgExport.degraded.dimStyleTextDirection"],
    ["dimStyleSubStyles", "dwgExport.degraded.dimStyleSubStyles"],
    ["dimStyleLineweight", "dwgExport.degraded.dimStyleLineweight"],
    ["groups", "dwgExport.degraded.groups"],
    ["solidMesh", "dwgExport.degraded.solidMesh"],
    ["layoutRenamed", "dwgExport.degraded.layoutRenamed"],
    ["layoutPlotSettings", "dwgExport.degraded.layoutPlotSettings"],
  ] as const) {
    const count = result.approximated.get(reason);
    if (count) lines.push(tPlural(key, count, { count }));
  }
  /**
   * ⚠⚠ **`skipped` IS READ FOR THE REASONS THAT ARE LOSSES, and only those.**
   * (Its other code, `bulgeDegenerate` — a segment that still went out as a
   * line — went with the exploded polyline in fix/094.) An attribute
   * definition, an external reference, a reference to a missing block, a
   * masking hatch, a hatch enclosing nothing and a spline with no curve did
   * NOT go out.
   */
  for (const [reason, key] of [
    ["externalReference", "dwgExport.degraded.externalReference"],
    ["blockMissing", "dwgExport.degraded.blockMissing"],
    ["hatchMask", "dwgExport.degraded.hatchMask"],
    ["hatchEmpty", "dwgExport.degraded.hatchEmpty"],
    ["splineInvalid", "dwgExport.degraded.splineInvalid"],
    ["dimensionKind", "dwgExport.degraded.dimensionKind"],
    ["dimensionEmpty", "dwgExport.degraded.dimensionEmpty"],
    ["solidEmpty", "dwgExport.degraded.solidEmpty"],
    ["solidTooLarge", "dwgExport.degraded.solidTooLarge"],
    ["viewportBoundary", "dwgExport.degraded.viewportBoundary"],
    ["viewportView", "dwgExport.degraded.viewportView"],
    ["viewportOverrides", "dwgExport.degraded.viewportOverrides"],
    ["viewportEmpty", "dwgExport.degraded.viewportEmpty"],
    ["sheetsEmpty", "dwgExport.degraded.sheetsEmpty"],
  ] as const) {
    const count = result.skipped.get(reason);
    if (count) lines.push(tPlural(key, count, { count }));
  }
  /**
   * ⛔ Materials, said ONCE for the table rather than per object, with WHAT
   * stopped them — a material is written whole or not at all
   * (`wholeDwgMaterial`). ⚠ Not a `skipped` reason — those count ENTITIES, and
   * these are table rows. An object naming any material is `entityMaterial`.
   */
  if (result.materialsNotWritten) {
    lines.push(
      tPlural("dwgExport.degraded.materialsNotWritten", result.materialsNotWritten, {
        count: result.materialsNotWritten,
        what: materialLossList(result.materialLosses),
      }),
    );
  }
  if (result.materialsRenamed.length) {
    lines.push(t("dwgExport.degraded.materialNames", { names: result.materialsRenamed.join(", ") }));
  }
  lines.push(t("dwgExport.degraded.drawingContents"));
  return lines;
}
