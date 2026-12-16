import { DEFAULT_DXF_VERSION, type DxfVersion } from "./dxfVersion";
export { DEFAULT_DXF_VERSION, type DxfVersion } from "./dxfVersion";
import { patternLinesToDxf } from "../../io/dxfHatchPattern";
import { dxfMaterialPairs } from "../../io/dxfMaterial";
import {
  ACAD_BY_BLOCK,
  ACAD_BY_LAYER,
  ACAD_GLOBAL,
  acadFromMaterial,
  acadMaterialDefaults,
  materialLossSentence,
  type AcadMaterial,
  type MaterialLoss,
} from "../../io/acadMaterial";
import { t, tPlural } from "../../i18n/t";
import { DEFAULT_LINEWEIGHT } from "../scene/layer";
import { linetypeByName, patternLength } from "../scene/linetype";
import { hasRuns, segmentsIn, type RunFormat, type TextRun } from "../scene/textRuns";
import type { ImageDefinition } from "../scene/image";
import {
  BY_BLOCK,
  BY_LAYER,
  ellipseOf,
  isOnWorldPlane,
  normalOf,
  solidFacesOf,
  splineOf,
  type Entity,
  type ImageEntity,
  splinePolyline,
  type FitPointSpline,
} from "../scene/entity";
import { flattenEllipse } from "../geometry/ellipse";
import { surfaceWorldTriangles } from "../scene/surface";
import { encodeSatDxfLines, writeAcisSat } from "../../io/acisSatWrite";
import { ACI_BYBLOCK, ACI_BYLAYER, isExactAci, parseColor, toAci } from "./dxfColor";
import { BY_BLOCK_TRANSPARENCY_WORD, encodeTransparency } from "../color/transparency";
import { primaryFamily } from "./fontFamily";
import { dimensionGeometry, measurementKind } from "../dimension/geometry";
import { dimensionPicture } from "./dimensionPicture";
import { linearBaseline } from "../dimension/linearGeometry";
import { radialRayEnds } from "../dimension/radialGeometry";
import { angularLegsCcw } from "../dimension/angularGeometry";
import { resolveDimStyle, type ArrowKind, type DimStyle } from "../scene/dimStyle";
import { DWG_DIMSTYLE_FIELDS } from "../../io/convert/dwg";
import {
  ARROW_BLOCKS,
  arrowBlockParts,
  arrowBlocksUsed,
  dimOverrideVars,
  dwgCmcAci,
  dwgDimStyleValues,
  type BlockArrow,
  type DimOverrideVar,
} from "../../io/dwgExportDimensions";
import { DIMDEC_FOLLOWS_DRAWING, DRAFT_XDATA_APP, acadDimGroupWritten } from "../../io/dimStyleImport";
import { DXF_MAX_STRING, dxfCaretEncode, dxfMTextChunks, dxfTextLines } from "../../io/dxfEncoding";
import { DEFAULT_UNITS, displayUnitsCodes, type UnitSettings } from "../units/units";
import type { TableStyle } from "../scene/tableStyle";
import { tableGridEntities, tableParts } from "../scene/tableGeometry";
import { applyDashes, boundaryPathFlags, clipToRegion, islandLoops, loopDepths, spanPoints } from "../hatch/clip";
import { generateLines } from "../hatch/pattern";
import { resolvePattern } from "../hatch/resolve";
import { loopsBounds } from "../scene/hatch";
import { isGrouped } from "../scene/group";
import { arcToBulge } from "../geometry/arc";
import { attributeValueOf, refMatrix, transformEntityParts } from "../scene/blockGeometry";
import type { BlockRefEntity } from "../scene/entity";
import type { Drawing } from "../scene/drawing";
import { insUnitsCode, unitName, type BaseUnit } from "../units/units";
import { componentRecords, type ComponentRecords } from "./componentRecords";
import { DxfBlockNames } from "./blockNames";
import type { Point } from "../geometry/vec";
import { effectiveTextStyle, type TextStyle } from "../scene/textStyle";

/**
 * DXF R12 export (spec.md §13.2, plan.md Phase 3.3).
 *
 * R12 is the target because it is the version everything reads — every CAD
 * program, every viewer, every laser cutter's software. Its entity set is also
 * almost exactly Draft's, so the mapping is direct for the geometry that
 * matters and the exceptions are few enough to handle honestly.
 *
 * §13.2's rule governs those exceptions: an entity R12 cannot express is
 * EXPLODED into ones it can, and the user is told what was lost. Silently
 * dropping it would hand someone a file that is missing part of their drawing.
 */

/**
 * `100` subclass markers, by entity type (R2000 and later).
 *
 * ⚠ Derived from the type rather than passed at each of the eighteen `head`
 * call sites — the marker IS a function of the record name, so a table cannot
 * drift from the writers the way eighteen extra arguments could.
 *
 * ⚠ Types needing a SECOND marker part-way through their groups — `ARC` after
 * the radius, `ATTDEF` and `ATTRIB` after the text body — push it themselves;
 * only the first one belongs here, because only the first one has a fixed
 * position.
 *
 * ⛔⛔ **This sentence was TRUE OF `ARC` AND FALSE OF THE OTHER TWO until
 * 2026-09-08.** Neither `AcDbAttributeDefinition` nor `AcDbAttribute` was
 * written anywhere, so every exported attribute lost its TAG to a conforming
 * reader. *A comment describing an intention reads exactly like a comment
 * describing the code*, which is why it survived here for as long as it did —
 * and why the fix comes with a test rather than an edit to this paragraph.
 */
const SUBCLASS: Record<string, string> = {
  POINT: "AcDbPoint",
  LINE: "AcDbLine",
  CIRCLE: "AcDbCircle",
  ARC: "AcDbCircle",
  POLYLINE: "AcDb2dPolyline",
  VERTEX: "AcDbVertex",
  LWPOLYLINE: "AcDbPolyline",
  ELLIPSE: "AcDbEllipse",
  SPLINE: "AcDbSpline",
  TEXT: "AcDbText",
  MTEXT: "AcDbMText",
  ATTDEF: "AcDbText",
  ATTRIB: "AcDbText",
  INSERT: "AcDbBlockReference",
  SOLID: "AcDbTrace",
  HATCH: "AcDbHatch",
  DIMENSION: "AcDbDimension",
  XLINE: "AcDbXline",
  RAY: "AcDbRay",
  "3DFACE": "AcDbFace",
};

/** What could not survive the round trip, for the caller to report. */
export interface DxfExportReport {
  /** Human-readable notes, one per kind of degradation that occurred. */
  degraded: string[];
  entityCount: number;
}

export interface DxfExportResult {
  text: string;
  report: DxfExportReport;
}

const DEG = 180 / Math.PI;

/** One group code / value pair. DXF is nothing but a stream of these. */
class DxfWriter {
  private readonly parts: string[] = [];
  /**
   * ⚠⚠ **R2000 needs a HANDLE on every record**, unique across the file, and an
   * owner pointer to the record that contains it. None of it draws anything and
   * all of it is load-bearing: a file missing handles opens in some readers and
   * not others, which fails at the RECIPIENT rather than at the writer.
   *
   * Hex, upper case, starting past the fixed handles the tables below use. It is
   * a counter rather than anything derived from the entity, because DXF requires
   * only uniqueness and a derived handle would collide the first time two
   * entities shared whatever it derived from.
   */
  private nextHandle = 0x100;

  constructor(readonly version: DxfVersion) {}

  /**
   * ⛔ Material id → its `MATERIAL`'s handle (`docs/internal/MATERIALS_SCOPE.md` §8), filled by
   * the pre-pass before any entity is written, and read by `head` — which every
   * entity goes through and which has no `WriteContext` to read it from.
   * `BY_BLOCK` maps to the reserved `ByBlock` material's handle.
   */
  materialHandles = new Map<string, string>();
  /** Set by `head` when an entity names a material the table does not hold. */
  materialMissing = false;

  /** A fresh handle, as DXF spells one. */
  handle(): string {
    return (this.nextHandle++).toString(16).toUpperCase();
  }

  /** The next handle that WILL be issued — `$HANDSEED`, which R2000 requires. */
  handSeed(): string {
    return (this.nextHandle + 1).toString(16).toUpperCase();
  }

  /** True when the file being written can carry post-R12 records. */
  get wide(): boolean {
    return this.version !== "R12";
  }

  push(code: number, value: string | number): this {
    this.parts.push(String(code));
    this.parts.push(
      typeof value === "number"
        ? // Fixed notation: R12 readers predate exponent support in several
          // fields, and a coordinate written as 1e-7 is read as zero by some.
          //
          // ⚠ That argument is for the NOTATION and says nothing about the nine
          // decimals, which are a separate choice riding on the back of a stated
          // one. Nine is right for coordinates — a 100 m drawing in millimetres
          // still resolves to 1e-9 mm — and it is the binding limit for the
          // dimensionless numbers: a spline WEIGHT of 0.7071067811865476 goes out
          // as 0.707106781, a relative error of 2.6e-10. Geometrically nothing,
          // and worth knowing rather than assuming, because §13.2 calls curves
          // the part that always survives and Draft's own `.amdr` keeps them
          // EXACT. This file is interchange; that one is the drawing.
          Number.isInteger(value)
          ? String(value)
          : value.toFixed(9).replace(/0+$/, "").replace(/\.$/, ".0")
        : value,
    );
    return this;
  }

  point(base: number, p: Point, z = 0): this {
    return this.push(base, p.x).push(base + 10, p.y).push(base + 20, z);
  }

  toString(): string {
    // CRLF: the line ending every DXF reader expects, and some older ones
    // require. It costs nothing to be exact about it.
    return this.parts.join("\r\n") + "\r\n";
  }
}

/** Colour, as R12 spells it: an index, with ByLayer and ByBlock reserved. */
function aciOf(value: string | typeof BY_LAYER | typeof BY_BLOCK): number {
  if (value === BY_LAYER) return ACI_BYLAYER;
  if (value === BY_BLOCK) return ACI_BYBLOCK;
  return toAci(value);
}

/**
 * An entity's own linetype as the LTYPE table spells it, or null for inherited.
 *
 * ⚠ **UPPERCASED, and the table below is why.** R12 linetype names are
 * conventionally upper case and a reader matches group 6 against the table by
 * NAME — so `Hidden` on an entity and `HIDDEN` in the table is a reference to
 * something the file does not define, on a strict reader. Draft's own names are
 * mixed case (`STANDARD_LINETYPES`), so the case has to be applied in both
 * places or in neither, and the table already chose upper.
 */
const ltypeNameOf = (e: Entity): string | null =>
  e.linetype === BY_LAYER
    ? null
    : // ⛔ BYBLOCK is WRITTEN, as colour 0 always was: omitting it is ByLayer, and
      // a ByBlock part of a block then draws in its own layer's linetype for
      // whoever opens the file instead of its reference's (§7.4). It reaches
      // the LTYPE table too, as the reference application's own files carry a
    // `ByBlock` record.
      e.linetype === BY_BLOCK
      ? "BYBLOCK"
      : String(e.linetype).toUpperCase();

/**
 * Common entity header: type, layer, colour and linetype.
 *
 * ⚠ **R2000 adds four things and reorders nothing**: a handle, an owner, the
 * `AcDbEntity` subclass marker before the common groups and the type's own
 * marker after them. The R12 output is byte-identical to what it was.
 */
function head(
  w: DxfWriter,
  type: string,
  e: Entity,
  paperSpace = false,
  owner = MODEL_SPACE_HANDLE,
): void {
  w.push(0, type);
  if (w.wide) {
    w.push(5, w.handle()).push(330, owner).push(100, "AcDbEntity");
  }
  w.push(8, e.layerId || "0");
  const color = aciOf(e.color);
  if (color !== ACI_BYLAYER) w.push(62, color);
  const ltype = ltypeNameOf(e);
  if (ltype) w.push(6, ltype);
  /**
   * ⛔ Group 347 — the object's own MATERIAL (`docs/internal/MATERIALS_SCOPE.md` §8), where
   * the reference puts it: after the linetype, in `AcDbEntity`. Absent means
   * ByLayer, Draft's absent `material`, so an ordinary object's record is
   * unchanged. R2000-only: R12 has no OBJECTS section to point into.
   *
   * ⚠ An id the table does not hold is written WITHOUT one and reported — not
   * pointed at a neighbour's handle.
   */
  if (w.wide && e.material !== undefined) {
    const h = w.materialHandles.get(e.material);
    if (h) w.push(347, h);
    else w.materialMissing = true;
  }
  /**
   * ⚠⚠ **§7.4's group 60 — the entity is HIDDEN, and Draft wrote it nowhere.**
   *
   * The real drawings are 57% to 76% hidden entities, and every one of them left
   * Draft's exporter with no flag at all: **a consultant opening the DXF saw
   * everything the drafter had hidden**, in a drawing believed to have gone clean.
   *
   * ⚠ **Written only when set.** Absent means visible, so an ordinary drawing's
   * DXF is exactly what it was before this existed.
   *
   * ⚠ **Not version-gated**, unlike MTEXT and XLINE beside it: R12 has group 60
   * as well, so there is nothing to degrade and nothing for §13.2 to report.
   */
  if (e.hidden) w.push(60, 1);
  // Group 67 is R12's only notion of paper space, and R2000 keeps it.
  if (paperSpace) w.push(67, 1);
  if (w.wide) {
    // §7.1 stores an RGB, and R12 could only offer the nearest of 255 indices.
    // Group 420 is the exact value — written BESIDE 62 rather than instead of
    // it, so a reader that understands only the index still gets the near miss
    // rather than a default.
    const rgb = trueColorOf(e.color);
    if (rgb !== null) w.push(420, rgb);
    // The loss §13.2 reported on every drawing that set one.
    const lw = lineweightOf(e);
    if (lw !== null) w.push(370, lw);
    /**
     * §7.1's group 440 — the entity's own TRANSPARENCY, which Draft read and
     * wrote nowhere until this. A drawing that arrived with a half-transparent
     * watermark left again with an opaque one.
     *
     * ⚠ **Inside `w.wide`, unlike group 60 above.** 440 arrived with R2004 and
     * an R12 reader meeting it has no rule for it, so the R12 arm degrades — the
     * same line every other R2000-only group here is on, and the reason
     * `dxfExport.degraded.*` exists.
     *
     * ⚠ Written only for a LITERAL value or an explicit ByBlock. ByLayer is the
     * absent case for `trueColorOf`'s reason: the group would freeze an
     * inherited number at export, and a recipient changing the layer would find
     * the object no longer following it.
     */
    const transparency = transparencyWordOf(e);
    if (transparency !== null) w.push(440, transparency);
    const subclass = SUBCLASS[type];
    if (subclass) w.push(100, subclass);
  }
}

/**
 * The owner every model-space entity points at.
 *
 * A FIXED handle, because the `*Model_Space` block record has to exist before
 * any entity can name it and every entity names the same one. The three fixed
 * handles below are reserved out of the allocator's range for the same reason.
 */
const MODEL_SPACE_HANDLE = "1F";
const PAPER_SPACE_HANDLE = "20";
const ROOT_DICT_HANDLE = "21";

/**
 * A STYLE's extended font data flags — group `1071` under `1001 ACAD`.
 *
 * ⚠ `34` is not derived from anything: it is the base word the reference application
 * writes and **ezdxf 1.4.4's `set_extended_font_data` writes the same literal, commented
 * `unknown default flags`**. The two bits above it are named, and both were
 * confirmed from the other side — `Amalagtive_template.dxf`'s Haettenschweiler
 * style reads `33554466`, which is `34 + BOLD` on a heavy face.
 *
 * See the STYLE table for why the typeface lives here rather than in group 3.
 */
const STYLE_XDATA_FLAGS = 34;
const STYLE_XDATA_ITALIC = 0x1000000;
const STYLE_XDATA_BOLD = 0x2000000;

/**
 * An entity's colour as a 24-bit RGB, or null when it inherits.
 *
 * ⚠ Only for a LITERAL colour. `ByLayer` and `ByBlock` are not colours — they
 * are instructions to go and look somewhere else — and writing 420 for one
 * would freeze the inherited value at export, so a recipient changing the layer
 * would find the entity no longer followed it.
 */
function trueColorOf(value: string | typeof BY_LAYER | typeof BY_BLOCK): number | null {
  if (value === BY_LAYER || value === BY_BLOCK) return null;
  const m = /^#?([0-9a-f]{6})$/i.exec(String(value));
  return m ? parseInt(m[1], 16) : null;
}

/**
 * An entity's own transparency as group 440's 32-bit word, or null when it
 * inherits from its layer.
 *
 * ⚠ ByBlock is a WORD rather than an omission, and that difference is the whole
 * corpus: all 1,231 entity-level 440 groups in the three real drawings are
 * `0x01000000`. An exporter that treated ByBlock like ByLayer would drop every
 * one of them and the round trip would still look clean, because ByBlock and
 * ByLayer resolve to the same number in a drawing whose blocks are opaque.
 *
 * ⚠ **Exported for `dwgExport.ts` (2026-09-23)**, whose `ENC` carries this same
 * word behind flag `0x2000` — one answer to *"what word does this object's
 * transparency make?"* for both writers, as `mtextAttachment` is one answer
 * to where a text anchors.
 */
export function transparencyWordOf(e: Entity): number | null {
  // ⚠ NOT `t` — `noShadowedT.test.ts` forbids binding that name in a file that
  // imports the translator, and this file does.
  const own = e.transparency;
  if (own === undefined || own === BY_LAYER) return null;
  if (own === BY_BLOCK) return BY_BLOCK_TRANSPARENCY_WORD;
  return Number.isFinite(own) ? encodeTransparency(own) : null;
}

/** An entity's own lineweight in DXF's hundredths of a millimetre, or null. */
function lineweightOf(e: Entity): number | null {
  const lw = e.lineweight;
  if (lw === undefined || lw === null || lw === BY_LAYER) return null;
  // ⛔ ByBlock is −2, and WRITTEN — see `ltypeNameOf`'s note. It was dropped,
  // which is ByLayer on the reader's side.
  if (lw === BY_BLOCK) return -2;
  const mm = Number(lw);
  if (!Number.isFinite(mm)) return null;
  // DXF stores hundredths of a mm as an integer; -1 is ByLayer, -2 ByBlock, -3
  // default, and those are the values this function refuses to invent.
  return Math.round(mm * 100);
}

interface WriteContext {
  drawing: Drawing;
  /** Every block name the file holds, allocated once — `DxfBlockNames`. */
  blockNames: DxfBlockNames;
  /** The drafter's display units — a dimension style's numbers are written from them (`exportDxf`'s `units`). */
  units: UnitSettings;
  /** R2000's table handles a dimension's `DSTYLE` xdata names — see `writeTables`. Absent for R12. */
  tableRefs?: DxfTableRefs;
  dimStyle: (id: string) => DimStyle;
  textStyle: (id: string) => TextStyle;
  /** The style a TABLE resolves its cells through (spec.md §8.12). */
  tableStyle: (id: string) => TableStyle;
  formatMeasurement: (value: number, style: DimStyle, kind: "length" | "angle") => string;
  tolerance: number;
  acisSolids?: boolean;
  degraded: Set<string>;
  paperSpace: boolean;
  /**
   * §17.6's block records — one per parameter SET, so an instance that was
   * retuned exports at the size it is rather than at its definition's default.
   * See `componentRecords.ts`; the pre-pass is the same one dimensions need.
   */
  components: ComponentRecords;
  /**
   * §13.2's R2000 dimensions: entity id → the anonymous block holding its
   * picture. Absent for R12, and absent for the kinds that are not a DIMENSION
   * in DXF's sense (a leader, §8.13's centre mark and centreline).
   */
  dimBlocks?: Map<string, string>;
  /**
   * §7.5c's images: definition id → the `IMAGEDEF`'s DXF handle, and entity id →
   * its `IMAGEDEF_REACTOR`'s.
   *
   * ⚠⚠ **Allocated in a PRE-PASS for `dimBlocks`' reason, but the other way
   * round.** A dimension's block is written BEFORE the record that names it; an
   * `IMAGEDEF` is written AFTER, in OBJECTS. **Either way the handle has to
   * exist before the ENTITIES section is written**, because that is where the
   * `340` pointing at it is emitted.
   */
  imageDefHandles?: Map<string, string>;
  imageReactors?: Map<string, string>;
  /** The `MATERIAL` objects to write in OBJECTS — see `planMaterials`. */
  materials?: MaterialPlan;
}

/**
 * The `ACAD_MATERIAL` dictionary and every `MATERIAL` in it, handles allocated
 * before the ENTITIES section names any of them — `imageDefHandles`' reason.
 */
interface MaterialPlan {
  dict: string;
  byBlock: string;
  byLayer: string;
  /** The `Global` every LAYER without a material of its own names. */
  global: string;
  entries: { name: string; handle: string; acad: AcadMaterial }[];
}

/**
 * Draft's material table as DXF `MATERIAL` objects (`docs/internal/MATERIALS_SCOPE.md` §8).
 *
 * ⚠⚠ **The two reserved materials are ALWAYS written, and `Global` when the
 * table has none** — every drawing the reference application writes has all three,
 * `ByLayer` and `ByBlock` are what a reference says when it inherits, and ezdxf creates
 * the three on load when they are missing. A table material cannot take a reserved
 * name.
 *
 * ⚠⚠ **Names are made unique, and that is REPORTED.** A DXF keys materials by
 * name in a dictionary; a 3DM model keys them by UUID and holds five called
 * `White` (`v6_rhino_logo.3dm`). Case-insensitively, because the dictionary is.
 */
function planMaterials(w: DxfWriter, drawing: Drawing, losses: Set<MaterialLoss>, renamed: string[]): MaterialPlan {
  const taken = new Set([ACAD_BY_LAYER.toLowerCase(), ACAD_BY_BLOCK.toLowerCase()]);
  const entries: MaterialPlan["entries"] = [];
  for (const m of drawing.materials()) {
    const base = m.name.trim() || "Material";
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    if (name !== m.name) renamed.push(name);
    taken.add(name.toLowerCase());
    const handle = w.handle();
    w.materialHandles.set(m.id, handle);
    entries.push({ name, handle, acad: acadFromMaterial(m, name, losses) });
  }
  if (!taken.has(ACAD_GLOBAL.toLowerCase())) {
    entries.push({ name: ACAD_GLOBAL, handle: w.handle(), acad: acadMaterialDefaults(ACAD_GLOBAL) });
  }
  const global = entries.find((e) => e.name.toLowerCase() === ACAD_GLOBAL.toLowerCase())!.handle;
  const byBlock = w.handle();
  w.materialHandles.set(BY_BLOCK, byBlock);
  return { dict: w.handle(), byBlock, byLayer: w.handle(), global, entries };
}

/** An entity's elevation, or 0 — absent means the WCS XY plane (spec.md §16.1). */
const z = (e: Entity): number => e.elevation ?? 0;

/**
 * Group 39 is R12's THICKNESS, and it means exactly what §16.8 means: the
 * entity swept along its normal. Emitted only when non-zero, so a flat
 * drawing's DXF is byte-identical to what it was before 3D existed.
 */
const thickness = (w: DxfWriter, e: Entity): void => {
  if (e.thickness) w.push(39, e.thickness);
};

/**
 * Group 210 is the EXTRUSION DIRECTION, and it is the representation §16.1's
 * entity plane was chosen for (`plan.md` 4.10): DXF stores a planar entity's
 * coordinates in the plane its normal derives, by the arbitrary axis algorithm,
 * which is exactly what Draft stores. So the export is the three numbers and
 * nothing else — no conversion, no invented in-plane X, and a round trip that
 * cannot move a coordinate.
 *
 * Emitted only when the plane is NOT the plan, so a flat drawing's DXF is
 * byte-identical to what it was before planes existed — the same rule 39 above
 * follows, and the same one the field itself follows.
 */
const extrusion = (w: DxfWriter, e: Entity): void => {
  if (isOnWorldPlane(e)) return;
  const n = normalOf(e);
  w.push(210, n.x).push(220, n.y).push(230, n.z);
};

type TextLike = Extract<Entity, { type: "text" }>;

/**
 * The groups a TEXT, an ATTDEF and an ATTRIB all carry, written once.
 *
 * The three records differ only in what they add AFTER this — a tag and a
 * prompt, or a tag and a value — which is why the shared part is a function
 * rather than three copies that can drift apart by a group.
 */
function writeTextBody(
  w: DxfWriter,
  e: TextLike,
  ctx: WriteContext,
  at: Point = e.at,
  content: string = e.content.split("\n")[0],
): void {
  // ⚠ Caret-ENCODED — `dxfCaretEncode`, the half `dxfImport`'s decoder reads.
  w.point(10, at).push(40, e.height).push(1, dxfCaretEncode(content)).push(50, e.rotation * DEG);
  /**
   * ⚠ §7.4's STRETCH and LEAN, as the TEXT's own 41 and 51 — which is exactly
   * what those groups are: a per-entity width factor and oblique, ABSOLUTE, so
   * the style's are folded in first (`effectiveTextStyle`). Written only for a
   * text that carries either, so every other text's bytes are what they were.
   */
  if (e.stretch !== undefined || e.lean !== undefined) {
    const drawn = effectiveTextStyle(ctx.textStyle(e.styleId), e);
    w.push(41, drawn.widthFactor);
    if (drawn.obliqueAngle !== 0) w.push(51, drawn.obliqueAngle);
  }
  const hAlign = e.hAlign === "center" ? 1 : e.hAlign === "right" ? 2 : 0;
  const vAlign = textVAlignCode(e);
  if (hAlign) w.push(72, hAlign);
  /**
   * ⛔ A TEXT's vertical alignment is 73 HERE; an ATTDEF's and an ATTRIB's is
   * 74, in their own subclass after this body (`attributeVAlign`) — their 73
   * is the FIELD LENGTH. Written here for an attribute until 0.6.7, so ezdxf
   * read every Draft attribute as baseline-aligned.
   */
  if (vAlign && !e.tag) w.push(73, vAlign);
  // R12 requires the second alignment point whenever either code is used.
  if (hAlign || vAlign) w.point(11, at);
  w.push(7, ctx.textStyle(e.styleId).name);
}

/** Draft's vertical alignment as DXF's code: 0 baseline, 1 bottom, 2 middle, 3 top. */
function textVAlignCode(e: TextLike): number {
  return e.vAlign === "bottom" ? 1 : e.vAlign === "middle" ? 2 : e.vAlign === "top" ? 3 : 0;
}

/** An ATTDEF's or ATTRIB's group 74 — its vertical alignment, in its own subclass; see `writeTextBody`. */
function attributeVAlign(w: DxfWriter, e: TextLike): void {
  const v = textVAlignCode(e);
  if (v) w.push(74, v);
}

/**
 * §7.4's modes as R12's group 70 bits: 1 invisible, 2 constant, 4 verify,
 * 8 preset.
 *
 * Draft stores them as two fields because they are two axes (`entity.ts`), and
 * this is the one place that flattening back into bits is correct — the format
 * asks for bits.
 */
/**
 * MTEXT's attachment point, 1–9, or null when Draft's alignment has no MTEXT
 * equivalent.
 *
 * ⚠⚠ **`baseline` RETURNS NULL AND THAT IS THE WHOLE CARE IN THIS FUNCTION.**
 * MTEXT attaches by the text BLOCK's top, middle or bottom; Draft's `baseline`
 * anchors the FIRST LINE'S BASELINE, which sits inside the top line at a
 * distance no group code carries. **Writing it as Top would put every
 * baseline-anchored note about a line-height out**, and a note that arrives in
 * the wrong place is worse than one that arrives as separate lines.
 *
 * ⚠ The other three are EXACT against `textRenderer.ts`'s own arithmetic: `top`
 * puts the block's top at the anchor, `bottom` its bottom, and `middle` is
 * defined there as the average of the two.
 *
 * ⚠ Measured before choosing: **every multi-line text in both of the real
 * drawings is `bottom`** — 3 of 3 and 7 of 7, none `baseline`, none wrapped — so
 * the exact cases are the ones that actually occur.
 *
 * ⚠ **Exported for `dwgExport.ts` (2026-09-23)**, which writes the same MTEXT
 * record in a different container. One rule for *"can MTEXT anchor this?"* in
 * both writers, rather than two that can come to disagree about the same text.
 */
export function mtextAttachment(e: TextLike): number | null {
  const row = e.vAlign === "top" ? 0 : e.vAlign === "middle" ? 1 : e.vAlign === "bottom" ? 2 : null;
  if (row === null) return null;
  const column = e.hAlign === "center" ? 1 : e.hAlign === "right" ? 2 : 0;
  return row * 3 + column + 1;
}

/**
 * Draft's text as MTEXT's inline format.
 *
 * ⚠ `\\`, `{` and `}` are MTEXT's own control characters and have to be escaped
 * BEFORE the newlines become `\P`, or an escape would be escaped twice. A
 * drafter's note containing a brace is not a formatting instruction.
 *
 * ⚠ **Exported for `dwgExport.ts` (2026-09-23)** — a DWG MTEXT's string is this
 * same markup, and a second escaper is a second place to forget a brace.
 * ⚠⚠ **It writes no bold or italic without a font**: MTEXT carries `|b`/`|i`
 * only inside a `\f`, so a run that says only `bold` goes out plain. Both
 * writers REPORT that — `mtextRunLoses` in the DWG writer and
 * {@link mtextRunDropsEmphasis} here. ⚠ Underline IS written, as `\L`/`\l`,
 * since 2026-09-23 — see `runCodes`.
 */
export function mtextContent(content: string, runs?: readonly TextRun[]): string {
  const esc = (part: string): string =>
    part
      .replace(/\\/g, "\\\\")
      .replace(/\{/g, "\\{")
      .replace(/\}/g, "\\}")
      .replace(/\n/g, "\\P");
  if (!hasRuns(runs)) return esc(content);

  let out = "";
  for (const seg of segmentsIn(content, runs)) {
    const codes = runCodes(seg.format);
    // ⚠ The TEXT is escaped and then wrapped, never the other way round: these
    // braces are ours and must not be escaped by the pass that protects a
    // drafter's own.
    out += codes ? `{${codes}${esc(seg.text)}}` : esc(seg.text);
  }
  return out;
}

/**
 * §8.2's run as MTEXT's own codes, or "" when there is nothing to say.
 *
 * ⚠⚠ **`b` and `i` are emitted only when the run actually SAYS something about
 * them**, and that is a correctness point rather than tidiness. A run means
 * *"differ from the style here"*, so a run that mentions only a font, written
 * out as `\fArial|b0|i0|c0|p0;`, would tell a reader **not bold** — and if the
 * entity's style is bold, that silently un-bolds the text on the round trip.
 *
 * ⚠⚠ **The partial form's exposure is ONE operation, and stating it narrowly
 * matters more than the caveat.** Every `\f` in the real drawings states all four
 * fields, so **round-tripping those files never produces one**; a partial spec
 * can only come from a run Draft authored itself. The whole population is:
 *
 * > *a drafter formats text IN DRAFT, exports DXF, and sends it to a third party
 * > whose reader may or may not tolerate a partial spec.*
 *
 * ⚠ A bare *"not verified"* would invite the conclusion that the exporter is
 * suspect generally. It is not: this is one path, on Draft-authored formatting,
 * reaching one class of recipient.
 *
 * ⚠⚠ **And the obvious fix is refuted by the rule above, not merely unattractive:**
 * *always emit the full four fields and the question never arises* — but writing
 * the style's font into a run that only said "bold" PINS that font, and the run
 * stops tracking the style the day the style changes. **Same defect as `|b0`, a
 * different field.**
 *
 * ⚠ The witness condition, so this is falsifiable rather than merely open: **the
 * first third-party reader to reject a Draft-authored DXF carrying formatting.**
 * Until one does, this is unfalsifiable, which is a different thing from
 * untested.
 *
 * ⚠ `c` and `p` — charset and pitch — are written as 0 because Draft does not
 * model them. They are not a loss: they are font-file bookkeeping that the
 * family name already determines for a reader resolving by name.
 */
function runCodes(f: RunFormat): string {
  let out = "";
  if (f.font !== undefined) {
    const b = f.bold === undefined ? "" : `|b${f.bold ? 1 : 0}`;
    const i = f.italic === undefined ? "" : `|i${f.italic ? 1 : 0}`;
    out += `\\f${f.font}${b}${i}|c0|p0;`;
  }
  if (f.heightFactor !== undefined) out += `\\H${f.heightFactor}x;`;
  /**
   * ⛔⛔ **UNDERLINE WAS WRITTEN NOWHERE until 2026-09-23** — `\f` and `\H` were
   * the only codes, so an underlined run went out plain in DXF and in DWG
   * alike, and only the DWG writer said so. `\L` is MTEXT's own underline code
   * and `\l` its explicit off; `parseMText` has read both since §8.2, and
   * `ezdxf`'s `MTextParser` reads `{\L…}` as underlined (`dxfTextLosses.test.ts`).
   *
   * ⚠ `false` is WRITTEN, as `\l`, on `b0`'s rule above: a run saying *"not
   * underlined"* inside an underlined one is a statement, and dropping it would
   * underline what the drafter turned off. ⚠ No terminator — `\L` is a toggle,
   * and the enclosing braces end it, which is why it is safe after a `;`.
   */
  if (f.underline !== undefined) out += f.underline ? "\\L" : "\\l";
  return out;
}

/**
 * Does any of these runs say bold or italic WITHOUT a font — the one thing
 * {@link runCodes} cannot spell, because MTEXT carries `|b`/`|i` only inside a
 * `\f` that names a family?
 *
 * ⚠⚠ **Not written by inventing a family.** Writing the style's font into the
 * `\f` would PIN it — `runCodes`' own refutation — and an empty family is a
 * spelling no measured file uses. So it is reported, by both writers: the DWG
 * writer's `mtextRunLoses` is this function.
 */
export function mtextRunDropsEmphasis(runs: readonly TextRun[] | undefined): boolean {
  if (!runs) return false;
  return runs.some((r) => r.font === undefined && (r.bold !== undefined || r.italic !== undefined));
}

/**
 * An MTEXT record, which R2000 has and R12 does not.
 *
 * ⚠⚠ **This is what stops a multi-line note being SPLIT on a format that can
 * carry it.** The split is right for R12 and was firing for every version,
 * because the test was on the content and not on the version — among twenty
 * other decisions in this file that are gated on `w.wide`.
 *
 * ⚠ Group 1 takes at most 250 characters; the overflow goes in `3` groups
 * BEFORE it, which is DXF's order rather than the intuitive one.
 */
function writeMText(w: DxfWriter, e: TextLike, ctx: WriteContext, attachment: number): void {
  head(w, "MTEXT", e, ctx.paperSpace);
  w.point(10, e.at)
    .push(40, e.height)
    // 0 means "no wrap", which is what an unwrapped Draft text means.
    .push(41, e.wrapWidth ?? 0)
    .push(71, attachment);
  /**
   * ⚠ **Group 72 — the drawing direction — is deliberately NOT written.** Its
   * default is left-to-right, which is the only direction Draft has, so the
   * group would say nothing. ⚠⚠ And it is the group whose absence a reader
   * cannot get wrong: on a TEXT, `72` is the horizontal alignment, and a reader
   * that shares one path between the two records reads a drawing direction of 1
   * as "centred" and then looks for a group 11 that MTEXT does not have. **This
   * importer did exactly that until 2026-09-06.**
   */
  // ⚠ Caret-ENCODED, then chunked without parting a pair (`dxfMTextChunks`).
  const { chunks, last } = dxfMTextChunks(dxfCaretEncode(mtextContent(e.content, e.runs)));
  for (const chunk of chunks) w.push(3, chunk);
  w.push(1, last);
  w.push(7, ctx.textStyle(e.styleId).name).push(50, e.rotation * DEG);
}

/**
 * Does this text WRAP — a wrap width a TEXT record would drop?
 *
 * ⚠ `> 0`, not `!== undefined`: `textRenderer` wraps only on a positive width,
 * and `dxfImport` reads MTEXT's group 41 back only when it is positive, so a
 * stored 0 draws and round-trips exactly as no width does. Reporting it would
 * be a loss sentence about nothing.
 */
const wraps = (e: TextLike): boolean => (e.wrapWidth ?? 0) > 0;

function attFlags(e: TextLike): number {
  return (
    (e.attInvisible ? 1 : 0) |
    (e.attMode === "constant" ? 2 : 0) |
    (e.attMode === "verify" ? 4 : 0) |
    (e.attMode === "preset" ? 8 : 0)
  );
}

/**
 * A reference's attributes, in WORLD placement, each carrying the value THIS
 * reference gives it (§7.4).
 *
 * ⚠ **Invisible ones are included, where the draw walk drops them**, and the
 * difference is the point: `flattenBlockRef` answers "what is drawn" and an
 * invisible attribute is not — but it is still stored, still extracted by
 * `ATTEXT`, and still data a recipient's schedule needs. R12 says invisible with
 * a FLAG, so the file can carry what the screen does not show. The placement
 * comes from the same `refMatrix`/`transformEntityParts` pair the walk uses, so a
 * tag lands where its text lands.
 */
function attributesOf(ref: BlockRefEntity, ctx: WriteContext): TextLike[] {
  const def = ctx.drawing.block(ref.definitionId);
  if (!def) return [];
  const m = refMatrix(ref, def);
  const out: TextLike[] = [];
  for (const child of def.entities) {
    if (child.type !== "text" || !child.tag) continue;
    const valued: TextLike = { ...child, content: attributeValueOf(child, ref) };
    // A text is always ONE part — a stretch becomes its `stretch` and `lean`.
    out.push(...(transformEntityParts(valued, m) as TextLike[]));
  }
  return out;
}

/**
 * A real HATCH (spec.md §13.2's R2000 table).
 *
 * ⚠⚠ **This is a FILL, where the R12 path writes the fill's appearance.** R12
 * gets the clipped pattern spans — a file that looks identical and cannot be
 * restyled, because the lines are geometry now. R2000 gets the region and the
 * pattern that generates it, so a recipient can change the scale and angle and
 * the fill follows, which is the whole difference between exporting a hatch and
 * exporting a picture of one.
 *
 * ⚠ **Boundary paths are POLYLINE paths (type 2), not edge lists.** Draft's
 * loops are already point rings — §7.6's arrangement produces them — so a
 * polyline path is a copy where an edge list would be a conversion. Bit 1 marks
 * the first loop EXTERNAL and the rest are islands, which is what `islandMode`
 * is then read against.
 */
function writeHatch(w: DxfWriter, e: Extract<Entity, { type: "hatch" }>, ctx: WriteContext): void {
  const pattern = resolvePattern(e.patternName, {
    own: (n) => ctx.drawing.patternDefinition(n),
    libraryScale: ctx.drawing.patternUnitScale,
  });
  const solid = !pattern || !pattern.lines.length;
  /**
   * ⛔ A pattern NOBODY defines — not the drawing, not the library — goes out
   * SOLID, because a solid fill is what Draft draws for it (`hatchRenderer`).
   * That was always so and was never SAID: the name did not travel and nothing
   * reported it. The DWG writer's `hatchPatternMissing`, in this writer's
   * sentence form.
   */
  if (!pattern) ctx.degraded.add(t("dxfExport.degraded.hatchPatternMissing"));

  /**
   * ⛔⛔ **A solid fill's OWN colour is the HATCH's colour — groups 62 and 420.**
   * A DXF solid fill paints in the entity's colour; Draft paints `solidColor`
   * when it has one and the entity's colour when not (`hatchRenderer`). This
   * wrote the entity's colour regardless, so a red fill on a ByLayer hatch
   * arrived in its layer's colour — silently. Written in its place, the fill
   * arrives the colour it is drawn, exactly; what does not travel is the
   * entity colour it replaced, which a solid fill never shows.
   */
  const fillHex = e.gradient ? e.gradient.color1 : e.solidColor;
  const inked = solid && fillHex !== undefined ? ({ ...e, color: fillHex } as Entity) : e;
  head(w, "HATCH", inked, ctx.paperSpace);
  w.point(10, { x: 0, y: 0 }, z(e));
  w.push(210, 0).push(220, 0).push(230, 1);
  w.push(2, solid ? "SOLID" : e.patternName.toUpperCase());
  w.push(70, solid ? 1 : 0);
  // NOT associative: the boundary objects are not written as separate entities,
  // so claiming association would point a reader at sources that are not there.
  w.push(71, 0);
  w.push(91, e.loops.length);
  /**
   * ⛔⛔ **The path flags are how a reader applies group 75, so they come from
   * NESTING, not from the loop's place in the list.** Bit 1 is EXTERNAL and
   * bit 16 OUTERMOST: a reader draws `ignore` from the external paths alone and
   * `outer` from the external and outermost ones (ezdxf's `rendering_paths`
   * says so in as many words). This wrote bit 1 on the FIRST loop and nothing on
   * the rest — so under `outer` or `ignore` such a reader saw only the first
   * loop: a hatch listing its islands first (16 in `6200-004`) came out inside
   * out, and one covering separate areas (24 there) lost all but the first.
   *
   * ⚠ Measured on the corpus: every EXTERNAL path is at depth 0 and every
   * OUTERMOST one at depth 1, 77 and 32 of them, which is `loopDepths`' own
   * definition. The rule is `boundaryPathFlags`, which the DWG writer shares.
   */
  const flags = boundaryPathFlags(e.loops);
  for (let i = 0; i < e.loops.length; i++) {
    const loop = e.loops[i];
    // 2 = polyline path, a closed ring with no bulges, which is exactly what
    // the loops are; + external or outermost by depth.
    w.push(92, 2 | flags[i])
      .push(72, 0)
      .push(73, 1)
      .push(93, loop.length);
    for (const v of loop) w.push(10, v.x).push(20, v.y);
    // Source boundary objects: none, matching group 71 above.
    w.push(97, 0);
  }
  // §7.6's island mode, in DXF's spelling.
  w.push(75, e.islandMode === "outer" ? 1 : e.islandMode === "ignore" ? 2 : 0);
  w.push(76, 1);
  if (!solid && pattern) {
    w.push(52, e.patternAngle * DEG).push(41, e.patternScale).push(77, 0);
    w.push(78, pattern.lines.length);
    /**
     * ⛔⛔ **This used to write the LIBRARY form raw — `53 = l.angle` and
     * `45/46 = l.deltaX/deltaY`.** The reference application stores the RESOLVED instance
     * in WORLD axes: the family angle with the hatch's own `patternAngle` already added,
     * and the offset as a vector in x/y rather than along/perpendicular.
     *
     * Measured on the real drawings and confirmed against a library value —
     * `ANSI31` at 45° with spacing `0.125` is written by the reference application as
     * `46 = 0.0883883…`, which is `0.125/√2`. Draft wrote `0.125`. **So every
     * 45° pattern left here at √2 too fine a spacing, and at the wrong angle.**
     *
     * ⚠ **No test caught it because nothing ever read these groups back.** The
     * importer matched patterns by NAME, so a Draft→DXF→Draft round trip agreed
     * with itself while both halves disagreed with the format — `dxfHatchOracle`
     * checks the loops, which are a different question.
     */
    /**
     * ⛔⛔ **The base point carries the hatch's ORIGIN** (groups 43/44), which
     * `patternLinesToDxf` does not add. A pattern line is an infinite family
     * through its base point, so the base point is WHERE the pattern sits: Draft
     * draws each family through `patternOrigin` plus its own origin turned and
     * scaled (`generateLines`). This wrote the second term alone, so a hatch
     * whose origin had been moved arrived with its lines shifted back to the
     * world origin — the same pattern, visibly out of register with the
     * drawing, and nothing said. `dwgExport`'s `hatchDefinitionLines` already
     * added it; the two writers now agree.
     */
    for (const p of patternLinesToDxf(pattern.lines, e.patternAngle * DEG, e.patternScale)) {
      const v = Number(p.value);
      w.push(p.code, p.code === 43 ? v + e.patternOrigin.x : p.code === 44 ? v + e.patternOrigin.y : v);
    }
  }
  w.push(47, 0.01).push(98, 0);
}

/**
 * The dimension's PICTURE: the lines, arcs, arrowheads and text it resolves to.
 *
 * Shared, because both versions need exactly these entities in exactly this
 * form — R12 writes them into the drawing and R2000 writes them into the
 * anonymous block its DIMENSION record points at. Two copies would be two
 * chances for the exported picture to stop matching the one on screen.
 *
 * ⚠⚠ **And shared with the DWG writer since 2026-09-23**: the parts come from
 * `dimensionPicture.ts`, which `dwgExport.ts` draws its `*D` blocks from, so
 * a DXF and a DWG of one drawing draw its dimensions from the same list.
 * Moving the list there found this function writing every arrowhead as a
 * filled triangle whatever its kind — ticks, open arrows, dots and `none`
 * alike; each is now the shape Draft draws (see that file's table). A
 * closed-filled arrowhead was the same four corners it always was until
 * 2026-09-24, when it took the reference application's proportions — half as
 * wide, base first.
 *
 * ⚠ The TEXT carries its horizontal alignment and NOT its vertical one — no
 * group 73 — so a dimension's text, which Draft anchors by its bottom or its
 * middle, is placed by its baseline. Unchanged here; the DWG writer's MTEXT
 * carries both.
 */
function writeDimensionPicture(
  w: DxfWriter,
  e: Extract<Entity, { type: "dimension" }>,
  ctx: WriteContext,
): number {
  const picture = dimensionPicture(e, ctx);
  if (!picture) return 0;
  for (const part of picture.parts) {
    switch (part.kind) {
      case "line":
        head(w, "LINE", e, ctx.paperSpace);
        thickness(w, e);
        extrusion(w, e);
        w.point(10, part.a).point(11, part.b);
        break;
      case "arc":
        head(w, "ARC", e, ctx.paperSpace);
        thickness(w, e);
        extrusion(w, e);
        w.point(10, part.arc.center)
          .push(40, part.arc.radius)
          .push(50, part.arc.startAngle * DEG)
          .push(51, part.arc.endAngle * DEG);
        break;
      case "solid":
        // A filled shape becomes a SOLID, which is R12's only filled
        // primitive. A triangle's fourth corner repeats its third.
        head(w, "SOLID", e, ctx.paperSpace);
        w.point(10, part.corners[0])
          .point(11, part.corners[1])
          .point(12, part.corners[2])
          .point(13, part.corners[3]);
        break;
      case "text":
        head(w, "TEXT", e, ctx.paperSpace);
        w.point(10, part.text.at)
          .push(40, part.text.height)
          .push(1, dxfCaretEncode(part.text.content))
          .push(50, part.text.rotation * DEG)
          .push(72, part.text.hAlign === "center" ? 1 : part.text.hAlign === "right" ? 2 : 0)
          .point(11, part.text.at);
        break;
    }
  }
  return picture.parts.length;
}

/**
 * DXF's `70` dimension type for one of Draft's kinds, or null when the kind is
 * not a DIMENSION at all.
 *
 * ⚠ Null is a real answer for FOUR of the eleven. §8.11's leader measures nothing
 * and §8.13's two mark rather than measure — a DIMENSION record for any of them
 * would claim a measurement that does not exist, and a reader would show its
 * `<>` placeholder for a value the entity never had.
 *
 * ⚠⚠ **§8.14's arc length is the fourth, and for a different reason: there IS a
 * measurement, and DXF has nowhere honest to put it.** Its own `ARC_DIMENSION`
 * is a separate entity, not a group-70 code on this one, so every value here is
 * the wrong answer rather than an approximate one — 2 or 5 would say the number
 * is an ANGLE, and a reader would render a length in degrees. Null sends it down
 * the same path as the other three: the picture explodes, the drawing looks
 * identical, and §13.2's channel reports the record that was not written.
 *
 * ⚠ Answering null EXPLICITLY rather than by falling through the default, so
 * that this is a decision someone made and can find. The count above is the
 * thing most likely to rot here — it was "three of the nine" when arc length was
 * added, and nobody re-reads a number in prose the way they re-read a case.
 */
function dxfDimensionType(kind: string): number | null {
  switch (kind) {
    case "linear":
      return 0;
    case "aligned":
      return 1;
    /**
     * ⚠⚠ **5, ANGULAR 3-POINT — and it was 2 until 2026-10-02.** Type 2 is the
     * TWO-LINE angular dimension, whose 13/14 are the first line, 10/15 the
     * second and 16 the arc point; Draft stores a vertex and two legs, which is
     * the 3-point record's own fields, and wrote them under 2 with the 3-point
     * subclass marker. ezdxf 1.4.4's `add_angular_dim_3p` writes 37 (5 | 32).
     */
    case "angular":
      return 5;
    case "diameter":
      return 3;
    case "radial":
    /**
     * ⚠ §8.15's jogged radius takes 4 as well, and this is the OPPOSITE call to
     * the one `arclength` gets below — worth stating, because the two look like
     * the same situation and are not. There 2 or 5 would have asserted the number
     * was an ANGLE, which is false about the quantity. Here 4 asserts it is a
     * RADIUS, which is exactly true; what DXF cannot carry is the jog and the
     * centre override, and those are PICTURE. The picture goes in the anonymous
     * block this record points at, so a reader draws Draft's kinked leader and
     * reads Draft's radius. What is lost is only that the dimension stops being
     * re-editable AS a jogged one.
     */
    case "jogged":
      return 4;
    case "ordinate":
      return 6;
    case "arclength":
      return null;
    default:
      return null;
  }
}

/**
 * A DIMENSION record's definition points: its `70` type, which group each of
 * Draft's points goes in, and the ordinate's X flag — or null when the kind is
 * not a DIMENSION (`dxfDimensionType`) or its geometry is degenerate, in which
 * case the pre-pass names no block and the dimension explodes instead.
 *
 * ## ⛔⛔ THE SLOTS, 2026-10-02 — every one run through ezdxf 1.4.4's own builders
 *
 * Until 2026-10-02 this writer put `vertex ?? origin2` in 10 for EVERY kind,
 * the ordinate's datum in 13 and its feature in 14, and no X flag. Measured
 * against `add_linear_dim`, `add_aligned_dim`, `add_angular_dim_3p`,
 * `add_radius_dim`, `add_diameter_dim` and `add_ordinate_x_dim`/`_y_dim`, and
 * against all 124 real DIMENSIONs in `~/Dev/Test files/CAD/*.dxf`:
 *
 * | kind | 10 | 13 | 14 | 15 | was |
 * |---|---|---|---|---|---|
 * | linear, aligned | on the dimension line, at the SECOND extension line | `origin1` | `origin2` | | 10 was `origin2` — OFF the line, so Draft's own reader put the line through the second origin |
 * | angular (type 5) | `linePoint`, on the arc | the leg the sweep starts at | the leg it ends at | `vertex` | type 2, 10 the vertex |
 * | radius | the centre | | | `near` — where the arrowhead touches | 15 was `origin1` |
 * | diameter | `far` | | | `near`, the text's side | 10 was the CENTRE |
 * | ordinate | the datum (`origin2`) | the feature (`origin1`) | the leader's end (`linePoint`) | | 13 and 14 swapped, the leader end and the X flag never written |
 *
 * The same table as `dwgDimensionRecord` (`src/io/dwgExportDimensions.ts`,
 * `docs/formats/DWG_WRITER_GAPS.md` item 11): one dimension, one set of points, in either
 * format. ⚠ Two departures, each argued where it is made: the ANGULAR legs'
 * ORDER, and the JOGGED radius, which has no DWG record at all.
 *
 * ⚠ The 124 real linear dimensions put 10 at the second extension line, 124 of
 * 124; ezdxf's builders put it at the first. Both are on the line, which is all
 * a reader needs; the corpus decides.
 */
export function dxfDimensionPoints(
  e: Extract<Entity, { type: "dimension" }>,
): { type: number; p10: Point; p13?: Point; p14?: Point; p15?: Point; ordinateX?: boolean } | null {
  const type = dxfDimensionType(e.dimType);
  if (type === null) return null;
  switch (e.dimType) {
    case "linear":
    case "aligned": {
      const base = linearBaseline(e);
      if (!base) return null;
      return { type, p10: base.p2, p13: e.origin1, p14: e.origin2 };
    }
    case "angular": {
      const v = e.vertex;
      const legs = angularLegsCcw(e);
      if (!v || !legs) return null;
      /**
       * ⚠⚠ **The legs go out in COUNTER-CLOCKWISE order, which is not always
       * Draft's** — `angularLegsCcw`, which the DWG writer shares, says why: a
       * clockwise pick written in pick order read as its REFLEX in ezdxf, 90°
       * as 270°.
       *
       * ⚠ The price: Draft's reader takes 13 as `origin1`, so a dimension picked
       * clockwise comes back with its two legs exchanged. Same sweep, same
       * number, same picture — and a §8.4 association, which is Draft's own and
       * not written, is not there to care which is which.
       */
      return { type, p10: e.linePoint, p13: legs.first, p14: legs.second, p15: v };
    }
    case "radial": {
      const ray = radialRayEnds(e);
      if (!ray) return null;
      return { type, p10: ray.center, p15: ray.near };
    }
    /**
     * ⚠ §8.15's JOGGED radius goes out as a radius (see `dxfDimensionType`). Its
     * arrowhead is at `origin1` — the leader runs from the centre OVERRIDE to it
     * — so that, not `radialRayEnds`' placement ray, is where it touches.
     */
    case "jogged": {
      const v = e.vertex;
      if (!v || (v.x === e.origin1.x && v.y === e.origin1.y)) return null;
      return { type, p10: v, p15: e.origin1 };
    }
    case "diameter": {
      const ray = radialRayEnds(e);
      if (!ray) return null;
      return { type, p10: ray.far, p15: ray.near };
    }
    case "ordinate":
      // ⚠ An ordinate with no axis measures X, as `measureOrdinate` reads it.
      return { type, p10: e.origin2, p13: e.origin1, p14: e.linePoint, ordinateX: e.axis !== "vertical" };
    default:
      return null;
  }
}

/**
 * A real DIMENSION record, pointing at the block that holds its picture.
 *
 * ⚠ **Bit 32 says the block is anonymous** and bit 128 that the text position
 * was set by the user — both true here, since Draft places the text itself and
 * names the block `*D<n>`. **Bit 64 is an ordinate's X type** — set for
 * Draft's `horizontal`, which measures X.
 *
 * ⚠ **Not associative.** DXF's association is to the geometry the dimension
 * measures, expressed as handles Draft does not write; §8.4's association is
 * Draft's own and does not survive the file. The measurement, the picture and
 * the placement all do, which is what a recipient reads.
 *
 * ⚠ Which group holds which point is {@link dxfDimensionPoints}'s, and nowhere
 * else's.
 */
function writeDimensionRecord(
  w: DxfWriter,
  e: Extract<Entity, { type: "dimension" }>,
  ctx: WriteContext,
  blockName: string,
): void {
  // ⚠ The pre-pass named a block only where this is non-null.
  const p = dxfDimensionPoints(e)!;
  const style = resolveDimStyle(ctx.dimStyle(e.styleId), e.overrides, e.dimType);
  const g = dimensionGeometry(
    e,
    style,
    ctx.formatMeasurement(e.measurement, style, measurementKind(e)),
  );
  head(w, "DIMENSION", e, ctx.paperSpace);
  w.push(2, blockName)
    .point(10, p.p10, z(e))
    .point(11, g?.text.at ?? e.linePoint, z(e))
    .push(70, p.type | 32 | 128 | (p.ordinateX ? 64 : 0))
    .push(71, 5)
    .push(42, e.measurement)
    // ⚠ Its style's NAME as the DIMSTYLE table spells it (`dxfDimStyleRecords`).
    .push(3, dxfDimStyleName(ctx.drawing, e.styleId));
  if (e.textOverride) w.push(1, dxfCaretEncode(e.textOverride));
  switch (p.type) {
    case 0:
    case 1:
      w.push(100, "AcDbAlignedDimension")
        .point(13, p.p13!, z(e))
        .point(14, p.p14!, z(e));
      // A ROTATED dimension is an aligned one with an angle, and DXF spells the
      // relationship exactly that way: the second marker follows the first.
      // ⚠⚠ 50 is the angle the dimension MEASURES ALONG, and it was 0 for every
      // linear dimension until 2026-10-02 — so a VERTICAL one went out measuring
      // X, and came back through Draft's own reader as horizontal (`axis` is
      // read from this very group).
      if (p.type === 0) w.push(50, e.axis === "vertical" ? 90 : 0).push(100, "AcDbRotatedDimension");
      break;
    case 5:
      w.push(100, "AcDb3PointAngularDimension")
        .point(13, p.p13!, z(e))
        .point(14, p.p14!, z(e))
        .point(15, p.p15!, z(e));
      break;
    case 3:
      w.push(100, "AcDbDiametricDimension").point(15, p.p15!, z(e));
      break;
    case 4:
      w.push(100, "AcDbRadialDimension").point(15, p.p15!, z(e));
      break;
    case 6:
      w.push(100, "AcDbOrdinateDimension")
        .point(13, p.p13!, z(e))
        .point(14, p.p14!, z(e));
      break;
  }
  writeDimStyleOverrides(w, e, style, ctx);
}

/**
 * ⛔⛔ **A dimension's own overrides as `ACAD` `DSTYLE` xdata** (0.6.7) — where
 * the reference application keeps them, and what `dxfImport` reads back. Until
 * 0.6.7 they were baked into the `*D` picture alone, so a dimension edited in
 * another program was redrawn by its style and lost them.
 *
 * ⚠ `dimOverrideVars` decides WHICH variables, one list for this writer and the
 * DWG one: the difference between the DIMSTYLE record the dimension names and
 * the style it is drawn with — its overrides and its kind's sub-style.
 * ⚠ A text style or arrowhead block the tables did not write is left out rather
 * than pointed at nothing.
 */
function writeDimStyleOverrides(
  w: DxfWriter,
  e: Extract<Entity, { type: "dimension" }>,
  drawn: DimStyle,
  ctx: WriteContext,
): void {
  const refs = ctx.tableRefs;
  if (!refs) return;
  const pairs: [number, string | number][] = [];
  for (const v of dimOverrideVars(dxfRecordStyle(ctx.drawing, e.styleId), drawn, ctx.units)) {
    let value: [number, string | number] | null;
    switch (v.kind) {
      case "real":
        value = [1040, v.value];
        break;
      case "int":
        value = [1070, v.value];
        break;
      case "text":
        value = [1000, v.value];
        break;
      case "textStyle": {
        const handle = refs.textStyles.get(v.value);
        value = handle ? [1005, handle] : null;
        break;
      }
      case "arrow": {
        const handle = v.value === "closed-filled" ? "0" : refs.arrows.get(v.value);
        value = handle ? [1005, handle] : null;
        break;
      }
    }
    if (value) pairs.push([1070, v.code], value);
  }
  if (!pairs.length) return;
  w.push(1001, "ACAD").push(1000, "DSTYLE").push(1002, "{");
  for (const [code, value] of pairs) w.push(code, value);
  w.push(1002, "}");
}

/** Write one entity, exploding what R12 cannot express. */
function writeEntity(w: DxfWriter, e: Entity, ctx: WriteContext): number {
  /**
   * ⚠⚠ **§8.8's PER-SCALE NUDGE IS NOT WRITTEN, and this is where it is
   * reported rather than where it is decided.**
   *
   * The renderer and the plotter both reach a nudge through `drawing.displayed`;
   * **this writer does not call it**, measured. So a label a drafter moved clear
   * of a wall at one scale is exported at the point it was authored — the file
   * and the screen disagree about where it is, and without this sentence nothing
   * says so.
   *
   * ⚠ Reported at the head of `writeEntity` rather than in the three branches
   * that can carry one, so it cannot fall out of step with
   * `canOffsetPerScale` — a list here would be a second answer to a question
   * `annotative.ts` already answers.
   *
   * ⚠ Fires only when a nudge EXISTS. A §13.2 sentence reports what was lost;
   * one that fired on every annotative entity would be telling most drafters
   * about a loss that did not happen, which is how a channel stops being read.
   */
  if ((e as { scaleOffsets?: unknown[] }).scaleOffsets?.length) {
    ctx.degraded.add(t("dxfExport.degraded.annotativePositions"));
  }
  switch (e.type) {
    /**
     * §5.14's region exports as its BOUNDARY LOOPS, one closed polyline each.
     *
     * ⚠⚠ **DXF's own REGION is an ACIS body** — the geometry rides as encoded SAT
     * data in groups 1 and 3, a format Draft neither writes nor reads. There is
     * no group-code arrangement that would make a real REGION out of loops, so
     * writing one is not on the table at any level of effort here.
     *
     * ⚠ What arrives is therefore the right SHAPE and not the right KIND: every
     * boundary lands, holes included, and a reader draws exactly what Draft
     * draws. What is lost is that the area stops being one object with booleans
     * behind it. §13.2's channel says so rather than letting the recipient
     * discover it — the same call §8.14's arc length takes, and the opposite of
     * inventing a code that would assert something false.
     */
    case "region": {
      ctx.degraded.add(t("dxfExport.degraded.regions"));
      let n = 0;
      for (const loop of e.loops) {
        if (loop.length < 2) continue;
        n += writeEntity(w, { ...e, type: "polyline", vertices: loop, closed: true }, ctx);
      }
      return n;
    }
    case "point":
      // R12's POINT, which is one of the oldest entities in the format — so
      // unlike an xline there is nothing to degrade. PDMODE and PDSIZE are
      // header variables Draft does not write (§13.2 writes geometry, not the
      // receiving program's display settings), so the point arrives as a point
      // and the other program draws it its own way. That is the right loss: the
      // POSITION is the drawing content, the symbol is a preference.
      head(w, "POINT", e, ctx.paperSpace);
      thickness(w, e);
      extrusion(w, e);
      w.point(10, e.at, z(e));
      return 1;
    case "xline":
      /**
       * ⚠⚠ **R2000 HAS XLINE AND RAY, AND THIS DROPPED THEM ANYWAY.** Both
       * arrived with R13; R2000 is R15. The drop below is right for R12 and was
       * firing for every version, exactly as the MTEXT split was — **the second
       * loss in this file gated on nothing, found the same evening, in a case
       * whose own comment names R13 as the version that fixed it.**
       *
       * ⚠ `RAY` and `XLINE` are separate records and Draft's one entity covers
       * both: `ray` says which, sparsely, and the importer reads it back the
       * same way.
       */
      if (w.wide) {
        head(w, e.ray ? "RAY" : "XLINE", e, ctx.paperSpace);
        w.point(10, e.at).point(11, { x: e.dir.x, y: e.dir.y });
        return 1;
      }
      // R12 has no XLINE or RAY — both arrived with R13 — and there is no
      // finite stand-in: clipping one to the drawing's extents would hand the
      // receiving program an ordinary LINE where a construction line was, which
      // is real geometry appearing out of nothing. Dropped and REPORTED (§13.2),
      // which is the same answer a lineweight and a spline already get.
      ctx.degraded.add(
        t("dxfExport.degraded.xlines"),
      );
      return 0;
    /**
     * IMAGE — §7.5c's raster placement (DXF `AcDbRasterImage`).
     *
     * ## ⚠⚠ R12 CANNOT HOLD ONE AT ALL, AND R2000 CAN
     *
     * An `IMAGE` names its file through a `340` handle to an `IMAGEDEF` in the
     * OBJECTS section, and **R12 has no OBJECTS section** — no dictionary, no
     * handles to point with. So the loss stays real on R12 and is reported
     * there, and only there: the sentence used to say "on every version", which
     * stopped being true the moment this branch existed.
     *
     * ## ⚠⚠ THE INVERSE OF THE READ, AND THE PLACE IT CAN GO WRONG
     *
     * Codes `11`/`12` are PER PIXEL. The entity holds EDGE vectors — deliberately,
     * so that a placement whose file has gone still bounds and picks in the right
     * place — so the write divides by the pixel count the read multiplied by:
     *
     *     code 11 = u / size.width        code 12 = v / size.height
     *
     * ⚠ **The definition is REQUIRED here and is not required to draw**, which is
     * the one asymmetry in the design. A placement whose definition has vanished
     * cannot be written at all — there is no path to name and no pixel count to
     * divide by — so it degrades rather than emitting a record that points at
     * nothing.
     */
    case "image": {
      const def = ctx.drawing.imageDef(e.definitionId);
      const handle = ctx.imageDefHandles?.get(e.definitionId);
      /**
       * ⚠⚠ **TWO DEGRADATIONS, NOT ONE, because the REPAIRS DIFFER.** R12 has
       * nowhere to name an image file and the drafter's fix is one save-as away;
       * a placement whose definition is gone is a broken drawing and no version
       * would help. A single sentence covering both would name neither repair,
       * which is the whole point of §13.2's line.
       *
       * ⚠ `{files}` is a PATH on the R12 branch, where the definition exists and
       * simply cannot be written. On the orphan branch there is no path to give
       * — that is what "orphaned" means — so it names the definition the
       * placement points at. **That is a record identifier and not a file name**,
       * and it is the weakest sentence of the pair.
       */
      if (!w.wide) {
        if (def) ctx.degraded.add(t("dxfExport.degraded.imagesR12", { files: def.path }));
        else ctx.degraded.add(t("dxfExport.degraded.imagesOrphaned", { files: e.definitionId }));
        return 0;
      }
      if (!def || !handle) {
        ctx.degraded.add(t("dxfExport.degraded.imagesOrphaned", { files: e.definitionId }));
        return 0;
      }
      head(w, "IMAGE", e, ctx.paperSpace);
      w.push(100, "AcDbRasterImage").push(90, 0);
      w.point(10, e.at, z(e));
      w.push(11, e.u.x / def.size.width)
        .push(21, e.u.y / def.size.width)
        .push(31, 0)
        .push(12, e.v.x / def.size.height)
        .push(22, e.v.y / def.size.height)
        .push(32, 0);
      w.push(13, def.size.width).push(23, def.size.height);
      w.push(340, handle);
      /**
       * ⚠ Group 70's bit 1 is SHOW and bit 4 is "use clipping boundary". Bit 2
       * is "show when not aligned" and is set by every writer including ezdxf,
       * so it is set here — a reader that honours it would otherwise hide the
       * picture whenever the view is not square to it.
       */
      const clipped = e.clip !== undefined && e.clip.enabled;
      w.push(70, (e.shown ? 1 : 0) | 2 | (clipped ? 4 : 0));
      // ⚠⚠ `280` is the clip's ENABLED flag rather than "is there a boundary",
      // which is how the reader takes it — a drafter who clipped and switched
      // clipping off keeps the boundary through a round trip.
      w.push(280, clipped ? 1 : 0);
      w.push(281, e.brightness).push(282, e.contrast).push(283, e.fade);
      const reactor = ctx.imageReactors?.get(e.id);
      if (reactor) w.push(360, reactor);
      writeImageClip(w, e, def.size);
      return 1;
    }

    case "array":
      // EXPLODED on the way out. R12 has no associative array, and §6.10's
      // parametric history is Draft's own — so a reader gets the geometry it can
      // draw rather than a proxy it would drop. The associativity is lost, which
      // is what "degraded" means and why it is reported: a round trip through DXF
      // brings back items, not an array.
      ctx.degraded.add(t("dxfExport.degraded.arrays"));
      return ctx.drawing
        .arrayItems(e)
        .reduce((n, item) => n + writeEntity(w, item, ctx), 0);

    case "table": {
      // EXPLODED to LINEs and TEXTs, and this is the array's answer rather than a
      // new one. R12 predates the format's TABLE entity by two decades: `ACAD_TABLE`
      // is an R2005 object that needs a block record and a style dictionary to mean
      // anything, and neither exists in the format Draft writes (§13.2).
      //
      // The alternative would be to drop the entity, and that is the worse loss
      // by far: a schedule is READ, and a reader who gets lines and text can read
      // it. What is lost is that it is one object — editing a cell in the
      // receiving program will not move the grid — which is what "degraded"
      // means and why it is reported rather than left to be discovered.
      //
      // Through the ONE WALK and then recursively through this function, so a
      // cell is written by exactly the code a text entity is written by.
      ctx.degraded.add(t("dxfExport.degraded.tables"));
      const parts = tableParts(e, ctx.tableStyle(e.styleId), ctx.textStyle);
      return [...tableGridEntities(e, parts.lines), ...parts.texts].reduce(
        (n, part) => n + writeEntity(w, part, ctx),
        0,
      );
    }
    case "line":
      head(w, "LINE", e, ctx.paperSpace);
      thickness(w, e);
      extrusion(w, e);
      // The Z groups (30/31) carry the entity's elevation (spec.md §16.1). R12
      // has always had them, so an elevated drawing exports to a file every
      // reader already understands — no version bump, no degradation report.
      w.point(10, e.a, z(e)).point(11, e.b, z(e));
      return 1;

    case "circle":
      head(w, "CIRCLE", e, ctx.paperSpace);
      thickness(w, e);
      extrusion(w, e);
      w.point(10, e.center, z(e)).push(40, e.radius);
      return 1;

    case "arc":
      head(w, "ARC", e, ctx.paperSpace);
      thickness(w, e);
      extrusion(w, e);
      w.point(10, e.center, z(e)).push(40, e.radius);
      // ⚠ An ARC carries TWO subclass markers and this is the second: `AcDbArc`
      // comes after the radius, because the radius belongs to `AcDbCircle`.
      // `head` writes only the first, since only the first has a fixed place.
      if (w.wide) w.push(100, "AcDbArc");
      w
        // DXF arcs are always CCW from start to end, in DEGREES — the same
        // convention the kernel already stores, so no reversal is needed.
        .push(50, e.startAngle * DEG)
        .push(51, e.endAngle * DEG);
      return 1;

    case "spline": {
      if (w.wide) {
        // ⚠⚠ **The read/write asymmetry §13.2 named and did not fix.** Draft's
        // importer takes a SPLINE's fit points exactly, because they are what
        // §5.8 stores — and the writer was flattening those same fit points to a
        // polyline on the way out. R2000 has the entity, so the curve leaves as
        // the curve.
        //
        // Group 74 is the FIT POINT count and 11/21/31 the points themselves.
        // Flag 1024 says "fit points present"; a reader that wants control
        // points computes them, which is the direction that loses nothing —
        // §13.2's own rule that fit points win whenever present, applied to the
        // other half of the round trip.
        /**
         * ⚠⚠ **A control-vertex spline goes out as its CONTROL NET, and that is
         * the round trip closing.** Draft used to write fit points for every
         * spline because §5.8 had no other representation; a curve that arrived
         * as a NURBS was resampled on the way in and written as the resampling
         * on the way out, so a file that went through Draft came back a
         * different curve. Degree, knots, weights and controls are what the
         * file gave us, and they are what it gets back.
         */
        if (e.nurbs) {
          const n = e.nurbs;
          const rational = n.weights?.some((v) => v !== 1) ?? false;
          head(w, "SPLINE", e, ctx.paperSpace);
          extrusion(w, e);
          w.push(70, (e.closed ? 1 : 0) | 8 | (rational ? 4 : 0))
            .push(71, n.degree)
            .push(72, n.knots.length)
            .push(73, n.controls.length)
            .push(74, 0);
          for (const k of n.knots) w.push(40, k);
          // ⚠ Group 41 is written only for a RATIONAL spline. Emitting a column
          // of 1s is legal and is how a reader learns nothing; omitting it is
          // how it learns the weights are all one.
          if (rational) for (const v of n.weights ?? []) w.push(41, v);
          for (const cp of n.controls) w.point(10, cp, z(e));
          return 1;
        }
        const fit = splineOf(e as FitPointSpline).points;
        head(w, "SPLINE", e, ctx.paperSpace);
        extrusion(w, e);
        w.push(70, (e.closed ? 1 : 0) | 8 | 1024)
          .push(71, 3)
          .push(72, 0)
          .push(73, 0)
          .push(74, fit.length);
        for (const fp of fit) w.point(11, fp, z(e));
        return 1;
      }
      // R12 has no SPLINE either — that arrived with R14. Out as a POLYLINE,
      // faceted, and the loss reported: what returns through a round trip is a
      // tessellation with vertices, not a curve with fit points to drag.
      ctx.degraded.add(
        t("dxfExport.degraded.splines"),
      );
      const pts = splinePolyline(e, ctx.tolerance);
      // A closed spline's flatten returns to its first point; the DXF closed
      // flag draws that span itself, so emitting the repeat would put a
      // zero-length segment on every reader's screen.
      const verts = e.closed ? pts.slice(0, -1) : pts;
      head(w, "POLYLINE", e, ctx.paperSpace);
      thickness(w, e);
      extrusion(w, e);
      w.push(66, 1).point(10, { x: 0, y: 0 }, z(e)).push(70, e.closed ? 1 : 0);
      if (z(e)) w.push(38, z(e));
      for (const v of verts) {
        w.push(0, "VERTEX").push(8, e.layerId || "0");
        if (ctx.paperSpace) w.push(67, 1);
        w.point(10, v, z(e));
      }
      w.push(0, "SEQEND").push(8, e.layerId || "0");
      return 1;
    }

    case "ellipse": {
      if (w.wide) {
        // The comment below already said where this entity lives: R2000. Group
        // 11 is the major-axis endpoint RELATIVE TO THE CENTRE and 40 the
        // minor/major ratio, which §13.2 records as being exactly what §5.6
        // stores — so nothing is converted and nothing can be lost converting.
        // ⚠ **Nothing is converted here, and that is the point.** §13.2 says
        // DXF's form IS Draft's, and it is literal: `center`, `major` as a
        // vector from the centre, `ratio` as minor/major. A copy, so there is no
        // arithmetic in which precision could be lost.
        const el = ellipseOf(e);
        head(w, "ELLIPSE", e, ctx.paperSpace);
        extrusion(w, e);
        w.point(10, el.center, z(e))
          .point(11, el.major, 0)
          .push(40, el.ratio)
          // A full ellipse is the 0..2pi parameter range: DXF has no closed flag
          // for one, which is why §5.6 stores the absence of the params instead.
          .push(41, el.startParam ?? 0)
          .push(42, el.endParam ?? Math.PI * 2);
        return 1;
      }
      // R12 has NO ELLIPSE entity — it arrived with R2000 (group 40 is the ratio
      // there, and 11/21 the major axis vector). So this exports as a POLYLINE,
      // which every reader can draw, and reports the degradation: what comes
      // back through a round trip is a tessellation with vertices, not a curve
      // with a centre and axes.
      //
      // Faceted rather than approximated with bulged spans. Arc bulges could get
      // closer for fewer vertices, but a bulge is a CIRCULAR sweep, so a
      // bulge-fitted ellipse is a chain of circular arcs that is tangent-
      // discontinuous at every join — visibly wrong under a linetype or a wide
      // lineweight, which is precisely where a plotted curve is looked at.
      ctx.degraded.add(
        t("dxfExport.degraded.ellipses"),
      );
      const points = flattenEllipse(ellipseOf(e), ctx.tolerance);
      const closed = e.startParam === undefined || e.endParam === undefined;
      // A closed ellipse's flatten repeats its first point at the end; the DXF
      // closed flag draws that span itself, so emitting the repeat would put a
      // zero-length segment on every reader's screen.
      const verts = closed ? points.slice(0, -1) : points;
      head(w, "POLYLINE", e, ctx.paperSpace);
      thickness(w, e);
      extrusion(w, e);
      w.push(66, 1).point(10, { x: 0, y: 0 }, z(e)).push(70, closed ? 1 : 0);
      if (z(e)) w.push(38, z(e));
      for (const v of verts) {
        w.push(0, "VERTEX").push(8, e.layerId || "0");
        if (ctx.paperSpace) w.push(67, 1);
        w.point(10, v, z(e));
      }
      w.push(0, "SEQEND").push(8, e.layerId || "0");
      return 1;
    }

    case "polyline": {
      if (w.wide) {
        // ⚠ ONE record instead of a POLYLINE header, a VERTEX each and a SEQEND.
        // Group 90 is the vertex count, 70 bit 1 is closed, and the bulge rides
        // on the vertex as group 42 exactly as it did — so curved spans survive
        // the same way and this is smaller rather than different.
        head(w, "LWPOLYLINE", e, ctx.paperSpace);
        extrusion(w, e);
        w.push(90, e.vertices.length).push(70, e.closed ? 1 : 0);
        if (e.width) w.push(43, e.width);
        // Group 38 is the ELEVATION, which is where §16.1's z goes: an
        // LWPOLYLINE is planar by definition and has no per-vertex z.
        if (z(e)) w.push(38, z(e));
        for (const v of e.vertices) {
          w.push(10, v.x).push(20, v.y);
          if (v.bulge) w.push(42, v.bulge);
        }
        return 1;
      }
      // R12 has no LWPOLYLINE: a polyline is a POLYLINE header, one VERTEX per
      // point, and a SEQEND. Bulges ride on the vertex, so curved spans survive.
      head(w, "POLYLINE", e, ctx.paperSpace);
      thickness(w, e);
      extrusion(w, e);
      w.push(66, 1).point(10, { x: 0, y: 0 }, z(e)).push(70, e.closed ? 1 : 0);
      // Group 38 is R12's polyline ELEVATION, which readers use in preference
      // to the dummy header point above.
      if (z(e)) w.push(38, z(e));
      if (e.width) w.push(40, e.width).push(41, e.width);
      for (const v of e.vertices) {
        w.push(0, "VERTEX").push(8, e.layerId || "0");
        if (ctx.paperSpace) w.push(67, 1);
        w.point(10, v, z(e));
        if (v.bulge) w.push(42, v.bulge);
      }
      w.push(0, "SEQEND").push(8, e.layerId || "0");
      return 1;
    }

    case "text": {
      /**
       * ⚠⚠ **§8.2's FIELDS GO OUT AS THE TEXT THEY LAST SHOWED, and that is a
       * loss in a class of its own.** `content` holds the last evaluated value,
       * so the WORDS are right and a recipient sees exactly what the drafter
       * saw. **What does not go out is that they were ever fields** — DXF
       * carries them in an `ACAD_FIELD` dictionary plus `%<\AcVar ...>%` markup
       * that Draft does not write.
       *
       * ⚠ Every other `degraded.*` on this page describes something the
       * receiving program cannot REPRESENT — a solid's parametric definition, a
       * surface's exact geometry. **This one describes something Draft chose not
       * to WRITE**, and the asymmetry is what makes it unrecoverable: the
       * drafter keeps their field in their own `.amdr`, the recipient gets a
       * caption, and **a Draft that re-imports its own export has lost it
       * permanently.**
       *
       * ⚠⚠ Four lines below, §7.4's ATTDEF comment records the identical
       * failure for a different kind of field — *"the fact that it is a field at
       * all was dropped, so a definition arrived as a caption reading its own
       * default value"*. **That comment exists because somebody shipped this
       * once already.**
       */
      if (e.fields?.length) ctx.degraded.add(t("dxfExport.degraded.fields"));
      /**
       * ⛔⛔ **A STYLE'S UNDERLINE HAS NO HOME IN A DXF** — the STYLE record has
       * no underline group, and its `ACAD` xdata flags carry bold and italic
       * only (see the STYLE writer below). So a text in an underlined style
       * arrived plain, with nothing said, on every record this case writes.
       * The DWG writer has counted the same loss since it wrote text
       * (`textFormatting`); this one never did. Found 2026-09-23.
       *
       * ⚠ Reported rather than written as a `\L` over the whole text: that
       * would turn a STYLE's property into every text's own, and it would stop
       * following the style the day the drafter changed it — `runCodes`'
       * refutation of pinning a font, one field over.
       */
      if (ctx.textStyle(e.styleId).underline) ctx.degraded.add(t("dxfExport.degraded.styleUnderline"));
      // §7.4's ATTRIBUTE DEFINITION is R12's ATTDEF, not a TEXT. Written as one
      // because a TEXT is what it used to go out as: the tag, the modes and the
      // fact that it is a field at all were dropped, so a definition arrived in
      // the receiving program as a caption reading its own default value, and
      // every INSERT of it lost the value the drafter typed. R12 has had ATTDEF
      // since the format existed — there is nothing to degrade and nothing to
      // report, only a record to write.
      if (e.tag) {
        /**
         * ⚠ An ATTDEF is a TEXT underneath — `writeTextBody` — so it drops a
         * wrap width and runs exactly as the TEXT branch below does, and said
         * nothing about either until 2026-09-23.
         */
        if (hasRuns(e.runs)) ctx.degraded.add(t("dxfExport.degraded.textRuns"));
        if (wraps(e)) ctx.degraded.add(t("dxfExport.degraded.textWrap"));
        head(w, "ATTDEF", e, ctx.paperSpace);
        writeTextBody(w, e, ctx);
        /**
         * ⛔⛔ **THE SECOND SUBCLASS MARKER, AND IT WAS NEVER WRITTEN.** The
         * `SUBCLASS` table's comment says ATTDEF and ATTRIB *"push it
         * themselves"* — a description of an intention nobody implemented, and
         * the reason nobody noticed. `AcDbArc` is pushed; these two were not.
         *
         * ⚠⚠ Without it a conforming R2000 reader is still inside `AcDbText`
         * when group 2 arrives, so the TAG — the attribute's NAME — is never
         * seen. **And the consequence is not a missing name, it is a DELETED
         * RECORD**: `ezdxf` reports *"Missing mandatory tag attribute, entity
         * ATTDEF(#119) deleted"*. It repaired 154 of them on one real drawing,
         * 105 ATTDEF and 49 ATTRIB. **A title block is made of exactly these,
         * so a recipient who audits the file gets the frame and none of its
         * fields.**
         *
         * ⚠ Draft's own importer reads group 2 whatever subclass it is in, so
         * a round trip through Draft could never see this. It took an
         * independent reader on a real drawing.
         */
        if (w.wide) w.push(100, "AcDbAttributeDefinition");
        w.push(3, e.tag) // The prompt. Draft's tag IS its prompt (§7.4).
          .push(2, e.tag)
          .push(70, attFlags(e));
        attributeVAlign(w, e);
        return 1;
      }
      /**
       * ⚠⚠ **R2000 HAS MTEXT, AND THIS BRANCH DID NOT EXIST.** The split below
       * fired on the CONTENT with no version test, so a multi-line note was
       * broken into separate TEXT entities even on a format that carries it
       * whole — and the report blamed R12, which the drafter had not chosen.
       * Measured on `basement_v1.dxf`: 8 texts became 10 at R2000.
       *
       * ⚠ `baseline` still splits, because MTEXT cannot express it — see
       * `mtextAttachment`. An ATTDEF is excluded too: it is a placeholder with
       * a tag and a prompt, and MTEXT has neither.
       */
      /**
       * ⚠⚠ **`hasRuns` JOINS THE TEST, and without it §8.2's headline case goes
       * out unformatted.** The gate was *multi-line, on a format that can carry
       * it* — but **NOT FOR CONSTRUCTION is ONE LINE and carries a font**, and
       * the real title blocks are full of exactly that. A single-line formatted text
       * written as a plain TEXT loses every run silently.
       *
       * ⚠ Still `w.wide`: R12 has no MTEXT at all, so there the runs really are
       * unwritable, and the loss is reported below rather than hidden.
       */
      /**
       * ⛔⛔ **AND `wraps` JOINS IT, for the same reason `hasRuns` did.** A
       * one-line top/middle/bottom text with a wrap width went to TEXT, which
       * has no group for one, and the width was dropped with nothing said —
       * `dwgExport.ts`'s `emitText` recorded it as this writer's defect when
       * it sent every such text to MTEXT instead. MTEXT's group 41 IS the wrap
       * width (`writeMText`), and `dxfImport` reads it back. Fixed 2026-09-23.
       */
      const attachment =
        w.wide && (e.content.includes("\n") || hasRuns(e.runs) || wraps(e)) ? mtextAttachment(e) : null;
      if (attachment !== null) {
        /**
         * ⚠ The one run MTEXT's markup cannot spell — bold or italic with no
         * font — reported here, where the MTEXT path is decided, since the
         * `textRuns` sentence below is about the TEXT path and would be false
         * of this one: the fonts and sizes DID go out.
         */
        if (mtextRunDropsEmphasis(e.runs)) ctx.degraded.add(t("dxfExport.degraded.textEmphasis"));
        // ⚠ §7.4's stretch has no MTEXT group — 41 is the WRAP width here, not
        // TEXT's width factor — so a stretched note arrives at its style's
        // proportions, and says so.
        if (e.stretch !== undefined || e.lean !== undefined) ctx.degraded.add(t("dxfExport.degraded.textStretch"));
        writeMText(w, e, ctx, attachment);
        return 1;
      }

      /**
       * ⚠⚠ **§13.2: the runs are about to be dropped, and only this branch can
       * see it.** An R12 `TEXT` has no inline formatting at all, and an
       * MTEXT-capable file whose `mtextAttachment` came back null — an aligned
       * form MTEXT cannot express — lands here too. **The exporter is the last
       * place that still holds the runs**: a recipient opening the file sees plain
       * text, and nothing tells them it was ever otherwise.
       *
       * ⚠ Fires only when there ARE runs. A warning on every text is one a drafter
       * learns to skip, and 259 of the corpus's 356 have none.
       */
      if (hasRuns(e.runs)) {
        ctx.degraded.add(t("dxfExport.degraded.textRuns"));
      }
      /**
       * ⚠ The wrap width's two roads here are the runs' two: R12 has no MTEXT,
       * and an R2000 BASELINE text cannot be one. Either way a TEXT has no
       * group for it, and the text runs on as one line.
       */
      if (wraps(e)) ctx.degraded.add(t("dxfExport.degraded.textWrap"));
      /**
       * ⛔ A line LONGER than one DXF string can hold (0.6.7) — 255 characters
       * at R12, 2049 from R2000 (`DXF_MAX_STRING`), counted once caret-encoded —
       * is broken at spaces into lines that fit, written below it as a
       * multi-line text is, and REPORTED. A TEXT has no continuation group:
       * written whole, it was a record ezdxf reads and the format's own limit
       * forbids. ⚠ Shorter lines are written exactly as before.
       */
      const limit = w.wide ? DXF_MAX_STRING.r2000 : DXF_MAX_STRING.r12;
      const authored = e.content.split("\n");
      const lines = authored.flatMap((l) => dxfTextLines(l, limit));
      if (lines.length > authored.length) ctx.degraded.add(t("dxfExport.degraded.textTooLong", { limit }));
      head(w, "TEXT", e, ctx.paperSpace);
      // Newlines are not expressible in an R12 TEXT, so a multi-line entity
      // becomes several — see the note added to the report by the caller.
      writeTextBody(w, e, ctx, e.at, lines[0]);

      if (lines.length > 1) {
        /**
         * ⛔⛔ **THE VERSION DECIDES THE SENTENCE, and it did not until
         * 2026-09-08.** Both roads reach this split: R12, which has no MTEXT at
         * all, and R2000, whose MTEXT has no attachment point meaning
         * *baseline*. They reported the same line, so **an R2000 export told
         * the drafter "R12 has no MTEXT"** — a version they had not chosen.
         *
         * ⚠ The comment above this branch records that exact defect as fixed.
         * It was, for the case that can USE MTEXT; the case that cannot went on
         * blaming R12. *A fix applied to one branch reads as a fix applied.*
         *
         * ⚠⚠ The two are worth separating for more than accuracy: R12's limit
         * is the format's and the drafter can do nothing, while this one is
         * MTEXT's and they can export the text whole by changing its vertical
         * alignment. **The sentence that can be acted on says so.**
         */
        if (authored.length > 1) {
          ctx.degraded.add(
            t(w.wide ? "dxfExport.degraded.mtextBaseline" : "dxfExport.degraded.mtext"),
          );
        }
        let count = 1;
        for (let i = 1; i < lines.length; i++) {
          const dy = -i * e.height * 1.4;
          const at = {
            x: e.at.x - Math.sin(e.rotation) * dy,
            y: e.at.y + Math.cos(e.rotation) * dy,
          };
          head(w, "TEXT", e, ctx.paperSpace);
          writeTextBody(w, e, ctx, at, lines[i]);
          count++;
        }
        return count;
      }
      return 1;
    }

    case "blockref":
      // §7.5's clipping boundary is not written at ANY version. R12 has no form
      // for it; R2000 does — a SPATIAL_FILTER in OBJECTS, reached through an
      // extension dictionary on the INSERT (R14 onward) — and this writer
      // produces neither half. Exporting the reference UNCLIPPED is the only
      // honest choice — dropping it would lose the geometry, and baking the
      // clip would turn a reference into loose lines — so the whole of it goes
      // out and §13.2 says the boundary did not.
      // ⛔ The sentence said "R12 has no SPATIAL_FILTER" on EVERY export until
      // 2026-09-23, R2000 included: this branch has no `w.wide` arm, so its
      // reason cannot be a version's.
      if (e.clip?.enabled) {
        ctx.degraded.add(
          t("dxfExport.degraded.xclip"),
        );
      }
      head(w, "INSERT", e, ctx.paperSpace);
      // ⚠ **Group 66 says "ATTRIB records follow me", and it is the only thing
      // that makes a reference's attribute VALUES exist in the file** (§7.4).
      // Without it the INSERT was the whole record: `ATTEXT` could build a
      // schedule from a drawing whose DXF said nothing about a single value in
      // it, and no degradation note was written either, because nobody had
      // decided the loss — it just was not written. **§13.2's rule is exploded
      // or reported; this was neither.**
      const attribs = attributesOf(e, ctx);
      // §17.6: the record for THIS instance's parameters, which is the
      // definition's own when it sits at the defaults.
      w.push(2, ctx.blockNames.of(ctx.components.nameFor(e)))
        .point(10, e.at)
        .push(41, e.scale.x)
        .push(42, e.scale.y)
        /**
         * ⚠⚠ **Z takes X only when the placement is uniform.** Draft's
         * references are 2D (§16.1) and carry no Z factor, so this is a choice
         * rather than a value we hold. Writing `x` unconditionally would tell a
         * reader that a MIRROR (`-1, 1`) is also mirrored in Z, which it is not;
         * writing `1` unconditionally would flatten every uniform 2× reference
         * in the third axis, changing what a file that already round-trips says.
         * The conditional keeps the uniform case byte-identical to what Draft
         * wrote before the widening and gives the non-uniform case the only
         * honest answer available.
         */
        .push(43, e.scale.x === e.scale.y ? e.scale.x : 1)
        .push(50, e.rotation * DEG);
      if (attribs.length) {
        w.push(66, 1);
        for (const a of attribs) {
          head(w, "ATTRIB", a, ctx.paperSpace);
          writeTextBody(w, a, ctx);
          // ⚠ The second subclass marker — see the ATTDEF branch above for what
          // its absence cost. R12 has no subclass markers at all.
          if (w.wide) w.push(100, "AcDbAttribute");
          w.push(2, a.tag!).push(70, attFlags(a));
          attributeVAlign(w, a);
        }
        w.push(0, "SEQEND").push(8, e.layerId || "0");
      }
      return 1;

    case "surface": {
      // ⚠⚠ Written as faceted 3DFACEs, like a solid, and reported through its OWN
      // key rather than the solids one. `dxfExport.degraded.solids` says the
      // parametric definition is lost and it is "no longer editable as a solid" —
      // **false of a surface in both halves.** It is not a solid, and it has no
      // parametric definition; what it loses is the EXACT SURFACE. A cylinder of
      // a stated radius becomes triangles and nothing in the file says it was
      // ever a cylinder, which is a different thing for a recipient to be missing.
      ctx.degraded.add(t("dxfExport.degraded.surfaces"));
      /**
       * ⚠⚠ In the WORLD, through `surfaceWorldTriangles` — the one composition
       * of a surface's frame. This added `at` to each vertex and stopped there,
       * so a surface's ROTATION and ELEVATION never reached the file: a sheet
       * turned a quarter turn and raised 5 wrote its corners unturned and on
       * the ground (measured, 2026-10-06), and now its TILT would not either.
       */
      const tris = surfaceWorldTriangles(e);
      for (const tri of tris) {
        // ⚠ Through `head`, as every other record: each face carries the
        // surface's handle, colour, linetype, visibility and MATERIAL. It
        // wrote its layer alone until 2026-09-24, so a surface's own colour
        // and material were lost on every DXF export.
        head(w, "3DFACE", e, ctx.paperSpace);
        // ⚠ FOUR corners always, a triangle repeating its last — the same
        // documented degenerate-quad spelling the solid branch below uses, and
        // written the same way so the two cannot drift apart.
        for (let k = 0; k < 4; k++) {
          const q = tri[Math.min(k, 2)];
          w.push(10 + k, q.x).push(20 + k, q.y).push(30 + k, q.z);
        }
      }
      return tris.length;
    }

    case "solid": {
      if (w.wide && ctx.acisSolids) {
        const sat = writeAcisSat(e, ctx.tolerance);
        if (sat !== null) {
          head(w, "3DSOLID", e, ctx.paperSpace);
          w.push(100, "AcDbModelerGeometry").push(70, 1);
          for (const encodedLine of encodeSatDxfLines(sat)) {
            if (encodedLine.length <= 250) {
              w.push(1, encodedLine);
            } else {
              for (let pos = 0; pos < encodedLine.length; pos += 250) {
                const chunk = encodedLine.slice(pos, pos + 250);
                w.push(pos + 250 < encodedLine.length ? 3 : 1, chunk);
              }
            }
          }
          return 1;
        }
      }
      // R12 has no solid entity, so the body is written as faceted 3DFACEs —
      // §16.16's rule, and a format every reader already understands. The
      // PARAMETERS are what is lost: the receiving program gets six quads, not
      // a box it can re-dimension, which is exactly what §13.2 requires be
      // reported rather than silently dropped.
      ctx.degraded.add(
        t("dxfExport.degraded.solids"),
      );
      const faces = solidFacesOf(e, ctx.tolerance);
      for (const f of faces) {
        // ⚠ Through `head` — the surface branch above says why.
        head(w, "3DFACE", e, ctx.paperSpace);
        // R12's 3DFACE always carries FOUR corners. A triangle repeats its last
        // one, which is the documented way to say "this face has three sides" —
        // omitting the fourth group leaves readers with an undefined vertex.
        for (let k = 0; k < 4; k++) {
          const q = f[Math.min(k, f.length - 1)];
          w.push(10 + k, q.x).push(20 + k, q.y).push(30 + k, q.z);
        }
      }
      return faces.length;
    }

    case "dimension": {
      // ⚠⚠ R2000 has the real record, and the picture goes in an anonymous
      // BLOCK the record points at — which is what R12's own DIMENSION wanted
      // and could not have here, since the blocks are written before the
      // entities and nothing was collecting them. `dimensionBlocks` is that
      // pre-pass; a dimension it did not name (a leader, §8.13's centre mark and
      // centreline) still explodes, because none of those is a DIMENSION in
      // DXF's sense and forcing one would be a record claiming a measurement it
      // does not make.
      const blockName = ctx.dimBlocks?.get(e.id);
      if (w.wide && blockName) {
        writeDimensionRecord(w, e, ctx, blockName);
        return 1;
      }
      /**
       * ⚠⚠ **TWO LOSSES, AND THEY SHARED A SENTENCE ONLY BECAUSE NOBODY HAD
       * CHECKED THE SECOND VERSION.** At R12 there is no DIMENSION record at
       * all, so every dimension explodes. At R2000 the dimensions ARE written
       * and only leaders and centre marks reach here — because none of those is
       * a dimension in DXF's sense at any version.
       *
       * ⚠ The old single message said "dimensions were exploded" on an R2000
       * export where 161 became 34, and **34 is what SURVIVED as records.**
       */
      ctx.degraded.add(
        t(w.wide ? "dxfExport.degraded.dimensionsExploded" : "dxfExport.degraded.dimensions"),
      );
      return writeDimensionPicture(w, e, ctx);
    }

    case "hatch": {
      /**
       * ⛔⛔ **A MASK IS NOT WRITTEN** (§7.6a; review list 3.14). A mask paints
       * in paper, and a HATCH — solid or patterned — paints in ink: written
       * here it was a black bar across the sheet in the program that opened
       * the file, and a solid fill when Draft read its own DXF back. DXF's mask
       * is a WIPEOUT, which this writer does not write; the DWG writer skips
       * masks for the same reason (`hatchMask`). Said, at every version.
       */
      if (e.mask) {
        ctx.degraded.add(t("dxfExport.degraded.hatchMask"));
        return 0;
      }
      if (w.wide) {
        writeHatch(w, e, ctx);
        return 1;
      }
      // R12 has no HATCH at all. The pattern is already computed as clipped
      // spans for the screen, so exporting those lines gives a file that looks
      // identical everywhere — at the cost of the fill being geometry rather
      // than a pattern that can be restyled.
      //
      // ⚠ Resolves through the DRAWING first: a hatch naming a pattern the
      // drawing carries itself must export as its own lines, not fall through
      // to the solid-fan branch below because the shipped library has never
      // heard of the name.
      ctx.degraded.add(
        t("dxfExport.degraded.hatches"),
      );
      const region = loopsBounds(e.loops);
      if (!region) return 0;
      const pattern = resolvePattern(e.patternName, {
    own: (n) => ctx.drawing.patternDefinition(n),
    libraryScale: ctx.drawing.patternUnitScale,
  });
      let count = 0;
      // ⚠ The same two sentences and the same colour rule as `writeHatch`.
      if (!pattern) ctx.degraded.add(t("dxfExport.degraded.hatchPatternMissing"));
      const covered = islandLoops(e.loops, e.islandMode);

      if (!pattern || !pattern.lines.length) {
        // A solid fill becomes SOLID triangles across the outer loop — R12 has
        // no filled polygon, and a fan is the standard way to say one.
        //
        // ⚠ Every BOUNDARY — each loop nested in nothing — rather than
        // `loops[0]`, which in a hatch read from a file is often an island or
        // one of several separate regions (`loopDepths`).
        const fillHex = e.gradient ? e.gradient.color1 : e.solidColor;
        const inked = fillHex !== undefined ? ({ ...e, color: fillHex } as Entity) : e;
        const depths = loopDepths(covered);
        for (const loop of covered.filter((_, k) => depths[k] === 0)) {
          for (let i = 1; i + 1 < loop.length; i++) {
            head(w, "SOLID", inked, ctx.paperSpace);
            w.point(10, loop[0]).point(11, loop[i]).point(12, loop[i + 1]).point(13, loop[i + 1]);
            count++;
          }
        }
        if (depths.some((d) => d > 0)) {
          ctx.degraded.add(
            t("dxfExport.degraded.solidIslands"),
          );
        }
        return count;
      }

      const { lines } = generateLines(pattern, region, {
        scale: e.patternScale,
        angle: e.patternAngle,
        origin: e.patternOrigin,
      });
      for (const line of lines) {
        for (const span of clipToRegion(line, covered)) {
          for (const piece of applyDashes(span, line.dashes)) {
            const [a, b] = spanPoints(line, piece);
            head(w, "LINE", e, ctx.paperSpace);
      thickness(w, e);
      extrusion(w, e);
            w.point(10, a).point(11, b);
            count++;
          }
        }
      }
      return count;
    }

    case "underlay":
      // ⚠⚠ §7.5b: "an underlay has nowhere honest to go in DXF and is reported
      // as a loss, not approximated." DXF's own underlay records point at a file
      // BY PATH, so writing one would export a reference that resolves on this
      // machine and nowhere else — §13.2's "arrived intact and wrong", the
      // failure mode with no channel. Nothing is written, and the file is named.
      //
      // ⚠ Reported through `degraded` because it is the only channel this
      // exporter has; §7.5b calls it `skipped`, which is an IMPORT word here.
      // The distinction is real — everything else in that list was written in a
      // lesser form and this is not written at all — and it is with the PM.
      ctx.degraded.add(t("dxfExport.degraded.underlays", { files: e.source.path }));
      return 0;

    case "viewport":
      // R12 expresses a paper-space viewport as a VIEWPORT entity with extended
      // data no reader agrees on. Omitting it means a plotted sheet exports as
      // its geometry rather than as a live window, which is what a recipient
      // wants from an exchange file anyway.
      ctx.degraded.add(t("dxfExport.degraded.viewports"));
      return 0;
  }
}

/**
 * The DIMSTYLE records the table writes: every one of the drawing's styles,
 * `Standard` among them, with EVERY variable that has a group.
 *
 * ⚠⚠ **Every one, not only those that differ from a default — measured.** The
 * reference application omits a group equal to its own `Standard`'s, and
 * `dxfImport` reads an omission so; but ezdxf reads an omitted `DIMTAD` as 1,
 * its own default, and so read a centred style as above. A record that states
 * everything means one thing to every reader.
 *
 * ⚠ The VALUES are `dwgDimStyleValues`' — the DWG writer's mapping, one table
 * for both writers — at the DRAFTER's display units (`exportDxf`'s `units`,
 * 0.6.7; Draft's defaults before, so a following style's `DIMDEC` was always
 * the default's 4). They touch `DIMDEC` for a style that follows the drawing,
 * `DIMADEC`, and the number-format variables. ⚠ A TICK is written as `DIMTSZ`,
 * which needs no arrowhead block; since 0.6.7 the other kinds Draft draws name
 * the reference application's arrowhead BLOCKS (`ARROW_BLOCKS`), which the
 * tables and the BLOCKS section write — until then they went out as the closed
 * filled default, their picture in the `*D` block alone.
 */
function dxfDimStyleRecords(
  drawing: Drawing,
  refs: DxfTableRefs,
  units: UnitSettings,
): { name: string; groups: [number, string | number][]; followsDrawing: boolean }[] {
  const out: { name: string; groups: [number, string | number][]; followsDrawing: boolean }[] = [];
  for (const style of drawing.dimStyles()) {
    const name = dxfDimStyleName(drawing, style.id);
    if (out.some((r) => r.name === name)) continue;
    // ⚠ A tick is `DIMTSZ` in the shared table since 0.6.7 — the DWG writer's too.
    const { values, post } = dwgDimStyleValues(style, units);
    const groups: [number, string | number][] = [];
    if (post) groups.push([3, post]);
    for (const [field, , code] of DWG_DIMSTYLE_FIELDS) {
      // ⚠ 0 has no group; 69 and 70 collide with the record's own flags.
      if (code === 0 || code === 69 || code === 70) continue;
      // ⚠ Group 50 (`DIMJOGANG`) in DEGREES; §20.4.68's DWG field is radians — `acadDimGroupWritten`.
      const value = dwgCmcAci(values[field]!);
      groups.push([code, acadDimGroupWritten(code, value)]);
    }
    /**
     * ⛔ The handles (0.6.7): `DIMTXSTY` the text STYLE, `DIMBLK` the
     * arrowhead BLOCK — none for closed filled, and none for a tick, which is
     * `DIMTSZ` — and `DIMLDRBLK` the arrowhead its LEADERS draw, its leader
     * sub-style's or its own. ⚠ Without `DIMLDRBLK` a reader takes a leader's
     * arrowhead as closed filled, and Draft's own reader then gives a dotted
     * style a closed-filled leader sub-style it never had.
     */
    const text = refs.textStyles.get(style.textStyleId);
    if (text) groups.push([340, text]);
    const leader = refs.arrows.get(resolveDimStyle(style, undefined, "leader").arrow);
    if (leader) groups.push([341, leader]);
    const block = style.arrow === "tick" ? undefined : refs.arrows.get(style.arrow);
    if (block) groups.push([342, block]);
    groups.sort((a, b) => a[0] - b[0]);
    out.push({ name, groups, followsDrawing: style.decimalPlaces === null });
  }
  return out;
}

/** The style a dimension's DIMSTYLE record states — the first of its name's, as `dxfDimStyleRecords` writes one per name. */
function dxfRecordStyle(drawing: Drawing, id: string): DimStyle {
  const name = dxfDimStyleName(drawing, id);
  return drawing.dimStyles().find((s) => dxfDimStyleName(drawing, s.id) === name) ?? drawing.dimStyle(id);
}

/**
 * ⛔ The handles R2000's tables give what a DIMSTYLE record and a dimension's
 * `DSTYLE` name by handle (0.6.7): each text style's STYLE record, and each
 * arrowhead BLOCK's BLOCK_RECORD.
 */
interface DxfTableRefs {
  textStyles: Map<string, string>;
  arrows: Map<ArrowKind, string>;
}

/**
 * The arrowheads a BLOCK must say — `arrowBlocksUsed`, the rule both writers
 * share: each style's, and each written dimension's own where its `DSTYLE`
 * names one.
 */
function dxfArrowBlocksUsed(drawing: Drawing, units: UnitSettings): Set<BlockArrow> {
  const overrides: DimOverrideVar[] = [];
  for (const e of drawing.modelSpace().ordered()) {
    if (e.type !== "dimension") continue;
    const drawn = resolveDimStyle(drawing.dimStyle(e.styleId), e.overrides, e.dimType);
    overrides.push(...dimOverrideVars(dxfRecordStyle(drawing, e.styleId), drawn, units));
  }
  return arrowBlocksUsed(drawing.dimStyles(), overrides);
}

/**
 * One arrowhead BLOCK's contents, owned by its BLOCK_RECORD — `arrowBlockParts`,
 * the DWG writer's own list, on layer `0`, ByBlock colour and linetype.
 */
function writeArrowBlockContents(w: DxfWriter, arrow: BlockArrow, owner: string): void {
  const entity = (type: string, subclass: string) =>
    w.push(0, type).push(5, w.handle()).push(330, owner).push(100, "AcDbEntity")
      .push(8, "0").push(6, "ByBlock").push(62, 0).push(100, subclass);
  for (const part of arrowBlockParts(arrow)) {
    if (part.kind === "line") {
      entity("LINE", "AcDbLine").push(10, part.a[0]).push(20, part.a[1]).push(30, 0)
        .push(11, part.b[0]).push(21, part.b[1]).push(31, 0);
      continue;
    }
    entity("LWPOLYLINE", "AcDbPolyline").push(90, part.points.length).push(70, part.closed ? 1 : 0).push(43, part.width);
    for (const [x, y, bulge] of part.points) {
      w.push(10, x).push(20, y);
      if (bulge) w.push(42, bulge);
    }
  }
}

/** A style's name in the DIMSTYLE table: its own, or the first style of that name's when two share one. */
function dxfDimStyleName(drawing: Drawing, id: string): string {
  return drawing.dimStyle(id).name || "Standard";
}

/**
 * Open one TABLE, with the handle and subclass markers R2000 requires.
 *
 * ⚠ The table's OWN handle owns each of its records, so it is allocated here and
 * handed back — a record whose `330` points anywhere else is an orphan, and the
 * readers that care report the file as damaged rather than saying which record.
 */
function openTable(w: DxfWriter, name: string, count: number): string {
  w.push(0, "TABLE").push(2, name);
  const handle = w.wide ? w.handle() : "";
  if (w.wide) {
    w.push(5, handle).push(330, "0").push(100, "AcDbSymbolTable");
  }
  w.push(70, count);
  return handle;
}

/** One record inside a table: handle, owner, and the two subclass markers. Its handle, or `""` at R12. */
function tableRecord(w: DxfWriter, type: string, owner: string, subclass: string): string {
  w.push(0, type);
  if (!w.wide) return "";
  const handle = w.handle();
  w.push(5, handle)
    .push(330, owner)
    .push(100, "AcDbSymbolTableRecord")
    .push(100, subclass);
  return handle;
}

/** The TABLES section: layers, linetypes and text styles. */
function writeTables(
  w: DxfWriter,
  drawing: Drawing,
  components: ComponentRecords,
  degraded: Set<string>,
  /** The material plan, when materials are written — a LAYER's 347 names one. */
  materials: MaterialPlan | undefined,
  /** The drafter's display units — see `exportDxf`. */
  units: UnitSettings,
  /** Every block name the file holds — `DxfBlockNames`. */
  names: DxfBlockNames,
): DxfTableRefs {
  const refs: DxfTableRefs = { textStyles: new Map(), arrows: new Map() };
  w.push(0, "SECTION").push(2, "TABLES");

  // LTYPE first: a LAYER entry naming a linetype that has not been defined is
  // rejected outright by some readers.
  const linetypes = new Set<string>(["CONTINUOUS"]);
  for (const l of drawing.layers()) linetypes.add(l.linetype.toUpperCase());
  // ⚠ **AND EVERY ENTITY'S OWN OVERRIDE (§7.2), which this loop did not collect.**
  // The rule above is about a name the file uses without defining, and an entity
  // names one exactly as a layer does — so a line set to `Hidden` on a drawing
  // whose layers are all continuous wrote `6 HIDDEN` against a table that defined
  // CONTINUOUS alone. **The rule was right and applied to one of the two places
  // that needed it.** Block definitions included: an INSERT draws its
  // definition's entities, and they carry overrides too.
  /**
   * ⛔⛔ `modelSpace()`, NOT `drawing.all()` — which is `this.current.all()`, the
   * space whose TAB IS OPEN. The entity loop below walks model space, so
   * gathering the table from the active space meant that exporting while
   * looking at a SHEET wrote a file naming linetypes it never defined. The
   * comment above says such a file is rejected outright by some readers; the
   * ones that recover draw the line CONTINUOUS, silently. **The rule was
   * applied to two of the three places that needed it.**
   */
  for (const e of drawing.modelSpace().all()) {
    const name = ltypeNameOf(e);
    if (name) linetypes.add(name);
  }
  for (const def of drawing.blocks()) {
    for (const child of def.entities) {
      const name = ltypeNameOf(child);
      if (name) linetypes.add(name);
    }
  }

  let unwritable = 0;
  const ltypeTable = openTable(w, "LTYPE", linetypes.size);
  for (const name of linetypes) {
    tableRecord(w, "LTYPE", ltypeTable, "AcDbLinetypeTableRecord");
    /**
     * ⛔⛔ **THE DASHES ARE WRITTEN. UNTIL 2026-09-10 THEY WERE NOT, AND EVERY
     * DASHED LINE DRAFT EVER EXPORTED ARRIVED SOLID.**
     *
     * The note that stood here read: *"Pattern elements are not carried: the
     * receiving program substitutes its own definition for a standard name,
     * which is what a drafter wants."* Two things were wrong with it.
     *
     * ⚠⚠ **`73, 0` / `40, 0` IS NOT AN OMISSION — IT IS A DEFINITION THAT SAYS
     * SOLID.** The record is complete and valid and states that this linetype
     * has zero dash elements, so a reader honouring the file's own LTYPE table
     * draws it continuous. There is nothing left dangling for a receiving
     * program to notice and substitute for.
     *
     * ⚠⚠ **And it was written for EVERY name, not only the exotic ones.**
     * Measured with `ezdxf` 1.4.4 over a Draft export at R12 and R2000:
     * `CONTINUOUS`, `HIDDEN` and `GAS_LINE` all came back `dashes=[]`. **The
     * justification was not a rule that outgrew its class — it was never right
     * for any member of it**, `HIDDEN` included, and Draft has known `HIDDEN`'s
     * pattern all along.
     *
     * ⚠ *The instrument was proved before the negative was believed*: the same
     * ezdxf call pointed at `basement_v1.dxf` returns
     * `HIDDEN [0.25, -0.125]` — which is `STANDARD_LINETYPES`' own value, byte
     * for byte. A reader that reports no dashes for everything is exactly what a
     * broken reader reports.
     *
     * ⚠ §7.2's convention, unchanged from `.lin` and from Draft's own storage:
     * **49 positive is pen-down, negative is pen-up, zero is a dot**, in drawing
     * units at LTSCALE 1; `40` is the sum of their magnitudes. `74` is the
     * complex-element type and is written only where the format has it — R12
     * has no such group — and is always `0` here, because a linetype Draft can
     * hold carries no text or shape.
     *
     * ⛔ A name Draft has no definition for still writes `73, 0` / `40, 0`, and
     * that is now the honest answer rather than the universal one: **there is no
     * pattern to write.** `GAS_LINE` and its four siblings are refused on
     * IMPORT precisely so their dashes are not carried without their labels —
     * see `fileImport.echo.linetypeComplex` — so the writer has nothing.
     */
    const known = linetypeByName(name);
    const pattern = known?.pattern ?? [];
    /**
     * §7.2, §13.2. ⛔⛔ **REPORTED AT EXPORT, and it is a DIFFERENT FACT from
     * the import's `fileImport.echo.linetypeUndefined` rather than a repeat.**
     * The import says *this draws solid on your screen*; this says *this will
     * draw solid for whoever opens the file you are about to send*.
     *
     * ⚠⚠ **THE ARGUMENT AGAINST SAYING ANYTHING HERE, because it was nearly
     * decisive and the next person should meet it.** The importer already names
     * these linetypes, by name and by category, at the moment they arrive. An
     * export message tells the same person the same thing about the same six
     * layers one step later — and *a loss reported where it is not observable*
     * is a real failure mode this project has committed before.
     *
     * ⛔ **What defeats it is that the export and the import are not the same
     * SESSION.** A drawing carrying `GAS_LINE` is imported once, saved as
     * `.amdr`, and reopened next month by somebody else who then exports it.
     * No import echo ever fired for that person. **An echo that only fires in
     * the session that imported is a message the drafter who actually sends the
     * file may never see.**
     *
     * ⚠⚠ **AND THE POPULATION SHRANK BETWEEN THE TWO HALVES OF THIS WORK, which
     * is why this key is defensible and why a reader who does not know it will
     * think it unnecessary.** Before the dashes were written, the honest
     * sentence was *"every dashed layer you export arrives solid"* — thousands
     * of lines, and no import echo covers it because it is not an import loss
     * at all. After, the remaining loss is **six layers across 727**, and they
     * are exactly the ones the importer refused. *The message was designed
     * against the population that survived, not the one that motivated it.*
     *
     * ⚠ Fires on nothing at all for an ordinary drawing, which is the other
     * half of not crying wolf.
     */
    if (!known && name !== BY_LAYER.toUpperCase() && name !== BY_BLOCK.toUpperCase()) unwritable++;
    w.push(2, name)
      .push(70, 0)
      .push(3, name === "CONTINUOUS" ? "Solid line" : name)
      .push(72, 65)
      .push(73, pattern.length)
      .push(40, patternLength(pattern));
    for (const dash of pattern) {
      w.push(49, dash);
      // ⚠ R13 and later put an element-type code after every dash. Omitting it
      // there is a malformed record; writing it at R12 is a group the format
      // does not have.
      if (w.wide) w.push(74, 0);
    }
  }
  w.push(0, "ENDTAB");
  if (unwritable) degraded.add(tPlural("dxfExport.degraded.linetypeUndefined", unwritable));

  const layers = drawing.layers();
  let layerMaterialMissing = 0;
  const layerTable = openTable(w, "LAYER", layers.length);
  for (const l of layers) {
    tableRecord(w, "LAYER", layerTable, "AcDbLayerTableRecord");
    w.push(2, l.id)
      // A NEGATIVE colour index is how R12 says a layer is off. Frozen is flag 1.
      .push(70, (l.frozen ? 1 : 0) | (l.locked ? 4 : 0))
      .push(62, l.on ? toAci(l.color) : -toAci(l.color))
      .push(6, l.linetype.toUpperCase());
    if (w.wide) {
      // §7.1's layer colour as an exact RGB, beside the index, for the same
      // reason an entity carries both.
      const rgb = trueColorOf(l.color);
      if (rgb !== null) w.push(420, rgb);
      w.push(370, Math.round((l.lineweight ?? DEFAULT_LINEWEIGHT) * 100));
      // ⚠ MANDATORY in R2000: the plot-style handle. A LAYER record without one
      // is the single commonest reason a hand-written AC1015 file is rejected.
      w.push(390, "F");
      /**
       * ⛔ Group 347 — the layer's MATERIAL (`Layer.material`), where the reference
       * application puts it, after the plot style. Every layer of every real drawing
       * names one, `Global` by default, so absent writes `Global` — but only when the
       * file has materials at all: a drawing without them writes the record it
       * always did.
       *
       * ⚠ A layer naming a material the table does not hold gets `Global` and
       * is REPORTED (`layerMaterialMissing`), rather than a dangling handle.
       */
      if (materials) {
        const own = l.material === undefined ? undefined : w.materialHandles.get(l.material);
        if (l.material !== undefined && !own) layerMaterialMissing++;
        w.push(347, own ?? materials.global);
      } else if (l.material !== undefined) {
        layerMaterialMissing++;
      }
      /**
       * §7.1's LAYER transparency — XDATA, not a group, which is why it is
       * written here and not beside 370 in a `.push` chain.
       *
       * ⚠⚠ **The APPID has to exist or the record is rejected.** `1001` names
       * an application and R2000 requires it in the APPID table; the table
       * written above therefore carries `AcCmTransparency` whenever any layer
       * needs it. An xdata block naming an unregistered application is the
       * second commonest reason a hand-written AC1015 file will not open.
       *
       * ⚠ Written only for a layer that HAS one, so a drawing with no
       * transparency produces the bytes it always did.
       */
      if (l.transparency) {
        w.push(1001, "AcCmTransparency").push(1071, encodeTransparency(l.transparency));
      }
    }
  }
  w.push(0, "ENDTAB");
  if (layerMaterialMissing) degraded.add(tPlural("dxfExport.degraded.layerMaterialMissing", layerMaterialMissing));

  const styles = drawing.textStyles();
  const styleTable = openTable(w, "STYLE", styles.length);
  for (const s of styles) {
    const handle = tableRecord(w, "STYLE", styleTable, "AcDbTextStyleTableRecord");
    if (handle) refs.textStyles.set(s.id, handle);
    w.push(2, s.name)
      .push(70, 0)
      .push(40, s.height)
      .push(41, s.widthFactor)
      .push(50, s.obliqueAngle)
      .push(71, 0)
      .push(42, s.height || 2.5)
      /**
       * ⛔⛔ **GROUP 3 IS A FILE NAME, AND THIS WROTE `${family}.ttf` UNTIL
       * 2026-09-19** — so Draft's own default style went out as
       * `Helvetica Neue.ttf`, and a drafter who typed a generic got
       * `sans-serif.ttf`. **Neither names a file on any machine.** The note here
       * said *"a CSS stack has no filename, so the first family is used and the
       * receiver substitutes"*, which is true of the first half and was an
       * assumption about the second: nothing checked what a receiver does with a
       * filename that does not exist.
       *
       * ⚠⚠ **What real drawings write, counted across the corpus at
       * `~/Dev/Test files/CAD/`** — 24 STYLE records in the three real DXFs,
       * the reference application's own output:
       *
       * ```
       *   swissel.ttf    10     a real TTF file name
       *   txt             5     the shipped SHX, no extension at all
       *   (empty)         4     ← and every one of these is a TrueType style
       *   ltypeshp.shx    2
       *   Simplex.shx     2
       *   HATTEN.TTF      1
       * ```
       *
       * ⚠⚠ **THE TYPEFACE IS NOT IN GROUP 3 — IT IS IN XDATA.** Every TrueType
       * style in those files carries `1001 ACAD` / `1000 <typeface>` / `1071
       * <flags>`: `swissel.ttf` is paired with `Swis721 LtEx BT`, `HATTEN.TTF`
       * with `Haettenschweiler`. And `CZ TXT 11x17 H` — **the reference application's
       * own record** — has group 3 EMPTY with `1000 Haettenschweiler` beside it. That
       * is the exact shape written below, and it is why an empty group 3 is not a
       * gap: it says *"no file, the face is in the xdata"*, which is what Draft
       * actually knows.
       *
       * ⚠ `1071` is a flags word. `34` is the base — ezdxf 1.4.4's own
       * `set_extended_font_data` writes that same literal — with `0x1000000` for
       * italic and `0x2000000` for bold. Confirmed against the corpus from the
       * other side: the Haettenschweiler record reads `33554466`, which is
       * `34 + 0x2000000`, on a style whose face is the heavy one.
       *
       * ⚠ **Both versions, R12 included.** Extended entity data predates R12 and
       * a table record carries it: ezdxf writes this xdata into an `R12` file
       * and reads the family back out of it, measured both ways. So nothing is
       * lost at R12 and there is no degradation to report.
       */
      // ⚠ `primaryFamily`, shared with the plot's substitution note since
      // 2026-09-09 — that note printed the WHOLE stack for want of this line.
      .push(3, "")
      .push(4, "")
      .push(1001, "ACAD")
      .push(1000, primaryFamily(s.font))
      .push(1071, STYLE_XDATA_FLAGS + (s.italic ? STYLE_XDATA_ITALIC : 0) + (s.bold ? STYLE_XDATA_BOLD : 0));
  }
  w.push(0, "ENDTAB");

  if (w.wide) {
    // ⚠⚠ The BLOCK_RECORD table is R2000's, and it is what makes an owner
    // pointer resolvable. `*Model_Space` and `*Paper_Space` are FIXED handles
    // (see `MODEL_SPACE_HANDLE`) because every entity in the file names one of
    // them, and a handle allocated in sequence would move the moment anything
    // above it changed.
    const arrows = dxfArrowBlocksUsed(drawing, units);
    const arrowBlocks = ARROW_BLOCKS.filter(([kind]) => arrows.has(kind));
    const brTable = openTable(
      w,
      "BLOCK_RECORD",
      2 + drawing.blocks().length + components.extra.length + arrowBlocks.length,
    );
    for (const [name, handle] of [
      ["*Model_Space", MODEL_SPACE_HANDLE],
      ["*Paper_Space", PAPER_SPACE_HANDLE],
    ] as const) {
      w.push(0, "BLOCK_RECORD")
        .push(5, handle)
        .push(330, brTable)
        .push(100, "AcDbSymbolTableRecord")
        .push(100, "AcDbBlockTableRecord")
        .push(2, name)
        .push(70, 0);
    }
    for (const def of drawing.blocks()) {
      tableRecord(w, "BLOCK_RECORD", brTable, "AcDbBlockTableRecord");
      w.push(2, names.of(def.id)).push(70, 0);
    }
    // §17.6's parameter variants, which are block records like any other.
    for (const rec of components.extra) {
      tableRecord(w, "BLOCK_RECORD", brTable, "AcDbBlockTableRecord");
      w.push(2, names.of(rec.name)).push(70, 0);
    }
    // ⛔ The arrowhead blocks a DIMSTYLE or a `DSTYLE` names (0.6.7) — see `ARROW_BLOCKS`.
    for (const [kind, name] of arrowBlocks) {
      refs.arrows.set(kind, tableRecord(w, "BLOCK_RECORD", brTable, "AcDbBlockTableRecord"));
      w.push(2, name).push(70, 0);
    }
    w.push(0, "ENDTAB");

    /**
     * ⚠ A DIMENSION names its style by NAME (group 3), so the table has to
     * define it or the record points at nothing.
     *
     * ⛔⛔ **EVERY style, with its variables, since 0.6.7** — when the readers
     * began to IMPORT a file's styles. Until then this wrote one empty
     * `Standard` and every dimension named it: harmless while the readers
     * ignored styles, and from 0.6.7 an empty record would have read as the
     * reference application's `Standard` (0.18 text) and replaced Draft's own.
     * The picture is still each dimension's resolved style, in its `*D` block;
     * the record is what a receiving program — or Draft — re-derives from.
     */
    const dimStyles = dxfDimStyleRecords(drawing, refs, units);
    const dimTable = openTable(w, "DIMSTYLE", dimStyles.length);
    if (w.wide) w.push(100, "AcDbDimStyleTable").push(71, 0);
    for (const style of dimStyles) {
      w.push(0, "DIMSTYLE")
        .push(105, w.handle())
        .push(330, dimTable)
        .push(100, "AcDbSymbolTableRecord")
        .push(100, "AcDbDimStyleTableRecord")
        .push(2, style.name)
        .push(70, 0);
      for (const [code, value] of style.groups) w.push(code, value);
      /**
       * ⛔ A style that FOLLOWS the drawing's precision (0.6.7) — `DIMDEC`
       * above is what it resolves to; this says it was not fixed there. See
       * `DIMDEC_FOLLOWS_DRAWING`: the format has no such value, so it is
       * Draft's own xdata, which every other reader passes over.
       */
      if (style.followsDrawing) w.push(1001, DRAFT_XDATA_APP).push(1000, DIMDEC_FOLLOWS_DRAWING);
    }
    w.push(0, "ENDTAB");

    // APPID: `ACAD` must be defined, and a file that uses an xdata application
    // it never registered is refused.
    //
    // ⚠⚠ **`AcCmTransparency` is registered only when a layer uses it**, and
    // that is not tidiness: the comment directly above states the rule this
    // second entry exists to satisfy, and a drawing with no transparent layer
    // must keep producing the bytes it always did. The two halves — the xdata
    // in the LAYER record and the APPID here — are one change, and the half
    // that fails silently is this one: the reference application refuses the
    // file rather than dropping the group.
    const transparentLayers = layers.some((l) => l.transparency);
    // ⚠ And Draft's own, by the same rule: only when a DIMSTYLE carries its xdata.
    const draftXdata = dimStyles.some((s) => s.followsDrawing);
    const appTable = openTable(w, "APPID", 1 + (transparentLayers ? 1 : 0) + (draftXdata ? 1 : 0));
    tableRecord(w, "APPID", appTable, "AcDbRegAppTableRecord");
    w.push(2, "ACAD").push(70, 0);
    if (transparentLayers) {
      tableRecord(w, "APPID", appTable, "AcDbRegAppTableRecord");
      w.push(2, "AcCmTransparency").push(70, 0);
    }
    if (draftXdata) {
      tableRecord(w, "APPID", appTable, "AcDbRegAppTableRecord");
      w.push(2, DRAFT_XDATA_APP).push(70, 0);
    }
    w.push(0, "ENDTAB");
  }

  w.push(0, "ENDSEC");
  return refs;
}

/**
 * Export a drawing to DXF R12.
 *
 * Model space only: a layout is a sheet, and R12 carries paper space as a flag
 * on entities with no way to express the viewport that makes it meaningful. What
 * a recipient wants from an exchange file is the model.
 */
/**
 * One of R2000's two mandatory space blocks, empty.
 *
 * Empty is correct: the entities live in the ENTITIES section, and these exist
 * so that `330` on each of them names something. A reader builds the model space
 * from the section, not from this block.
 */
function writeSpaceBlock(w: DxfWriter, name: string, handle: string): void {
  w.push(0, "BLOCK")
    .push(5, w.handle())
    .push(330, handle)
    .push(100, "AcDbEntity")
    .push(8, "0")
    .push(100, "AcDbBlockBegin")
    .push(2, name)
    .push(70, 0)
    .point(10, { x: 0, y: 0 })
    .push(3, name)
    .push(1, "");
  w.push(0, "ENDBLK")
    .push(5, w.handle())
    .push(330, handle)
    .push(100, "AcDbEntity")
    .push(8, "0")
    .push(100, "AcDbBlockEnd");
}

/**
 * §7.5c's clip boundary, back into DXF's PIXEL space.
 *
 * ⚠ The inverse of the reader's normalisation, and it has to be exact or a round
 * trip walks the boundary by half a pixel each way:
 *
 *     x = s·W − 0.5          y = (1 − t)·H − 0.5
 *
 * ⚠⚠ **Always a POLYGON (`71 = 2`), even for a four-point loop.** `71 = 1` means
 * a rectangle stated as two opposite corners, and Draft's loop is four
 * independent points that a ROTATE or a grip drag may have made into any
 * quadrilateral. Writing four corners of a non-rectangle under the rectangle
 * flag would have a reader keep the first and third and silently square it off.
 *
 * ⚠ The first point is REPEATED to close it, which is what DXF's own polygons do
 * and what the reader strips on the way in.
 */
function writeImageClip(
  w: DxfWriter,
  e: ImageEntity,
  size: { width: number; height: number },
): void {
  const clip = e.clip;
  if (!clip || clip.loop.length < 3) return;
  w.push(71, 2).push(91, clip.loop.length + 1);
  for (const pt of [...clip.loop, clip.loop[0]]) {
    w.push(14, pt.x * size.width - 0.5).push(24, (1 - pt.y) * size.height - 0.5);
  }
}

/**
 * Every image placement this writer will actually emit — model space and block
 * definitions.
 *
 * ⚠ Blocks included for the reason the pre-pass gives: an image inside a title
 * block is placed by every INSERT of it, and a definition missed because the
 * drawing only ever places it indirectly leaves a `340` pointing at nothing.
 */
function allImagePlacements(drawing: Drawing): ImageEntity[] {
  const out: ImageEntity[] = [];
  const take = (es: Iterable<Entity>) => {
    for (const e of es) if (e.type === "image") out.push(e);
  };
  take(drawing.modelSpace().all());
  for (const b of drawing.blocks()) take(b.entities);
  // ⚠ NOT the layouts: this writer does not export sheet geometry at all, and
  // says so — `dxfExport.degraded.layouts` fires whenever a drawing has one.
  // Gathering images from a space nothing writes would allocate handles for
  // records that never appear and leave orphan definitions in OBJECTS.
  return out;
}

/**
 * R2000's OBJECTS section: the root dictionary and the entries a reader expects
 * to find in it.
 *
 * ⚠ Nothing here is drawing content, and that is exactly why it is easy to omit
 * and hard to notice. A file with no root dictionary loads in a tolerant reader
 * — Draft's own included — and is rejected by a strict one, so the failure
 * arrives at the recipient rather than at the writer (§13.2).
 */
function writeObjects(w: DxfWriter, drawing: Drawing, ctx: WriteContext): void {
  w.push(0, "SECTION").push(2, "OBJECTS");
  const named = w.handle();

  /**
   * ⚠⚠ **AN `IMAGEDEF` A READER CANNOT REACH IS AN IMAGE THAT VANISHES.** The
   * `340` on the entity is not enough on its own: the reference application finds
   * image definitions through `ACAD_IMAGE_DICT` in the root dictionary, and one that
   * is not listed there is unowned — purged on the next audit in a strict
   * reader while loading perfectly in a tolerant one, **Draft's own included.**
   * That is the failure mode this whole function's header was written about,
   * arriving at the recipient rather than at the writer.
   */
  const defs = [...(ctx.imageDefHandles ?? new Map())]
    .map(([id, handle]) => ({ def: drawing.imageDef(id), handle }))
    .filter((x): x is { def: ImageDefinition; handle: string } => x.def !== undefined);
  const imageDict = defs.length ? w.handle() : "";

  w.push(0, "DICTIONARY")
    .push(5, ROOT_DICT_HANDLE)
    .push(330, "0")
    .push(100, "AcDbDictionary")
    .push(281, 1)
    .push(3, "ACAD_GROUP")
    .push(350, named);
  if (imageDict) w.push(3, "ACAD_IMAGE_DICT").push(350, imageDict);
  const materials = ctx.materials;
  if (materials) w.push(3, "ACAD_MATERIAL").push(350, materials.dict);
  w.push(0, "DICTIONARY")
    .push(5, named)
    .push(330, ROOT_DICT_HANDLE)
    .push(100, "AcDbDictionary")
    .push(281, 1);

  if (imageDict) {
    /**
     * ⚠ Keyed by the file's own PATH, which is what ezdxf writes and what a
     * reader shows in its image manager. Two definitions cannot share a key, and
     * two definitions of one path cannot exist — `setImageDef` replaces by id
     * and the importer mints one row per file.
     */
    w.push(0, "DICTIONARY")
      .push(5, imageDict)
      .push(330, ROOT_DICT_HANDLE)
      .push(100, "AcDbDictionary")
      .push(281, 1);
    for (const { def, handle } of defs) w.push(3, def.path).push(350, handle);

    for (const { def, handle } of defs) {
      w.push(0, "IMAGEDEF")
        .push(5, handle)
        .push(330, imageDict)
        .push(100, "AcDbRasterImageDef")
        .push(90, 0)
        .push(1, def.path)
        // ⚠⚠ The PIXEL size, and the one number the placement's per-pixel
        // vectors are divided by. A definition written with the wrong size
        // scales every placement of it, and the entity would still bound and
        // pick correctly in Draft — the error only appears in the recipient's
        // program.
        .push(10, def.size.width)
        .push(20, def.size.height)
        // Default pixel size in drawing units. ezdxf writes 0.01 and nothing
        // reads it back; it exists because the record has the field.
        .push(11, 0.01)
        .push(21, 0.01)
        // ⚠ `280` is the file's LOADED state, which is a fact about the machine
        // that wrote it. Written as loaded because the alternative tells the
        // recipient their file is missing before they have tried to open it.
        .push(280, 1)
        .push(281, 0);
    }

    /**
     * ⚠⚠ **`IMAGEDEF_REACTOR` — one per PLACEMENT, and it is not decoration.**
     * It is how a reader knows a definition is still in use: an `IMAGEDEF` with
     * no reactor pointing at it reads as unreferenced, and the reference
     * application's PURGE will take it away **along with every picture on the
     * sheet**. The entity's `360` points here and this points back at the entity.
     */
    for (const e of allImagePlacements(drawing)) {
      const reactor = ctx.imageReactors?.get(e.id);
      if (!reactor) continue;
      w.push(0, "IMAGEDEF_REACTOR")
        .push(5, reactor)
        .push(330, ctx.imageDefHandles?.get(e.definitionId) ?? "")
        .push(100, "AcDbRasterImageDefReactor")
        .push(90, 2)
        .push(330, ctx.imageDefHandles?.get(e.definitionId) ?? "");
    }
  }

  /**
   * ⛔ `ACAD_MATERIAL` and its `MATERIAL`s — `docs/internal/MATERIALS_SCOPE.md` §8. Each is
   * owned by the dictionary and lists it as a reactor, the shape all three of
   * the reference application's own take in every real file measured.
   */
  if (materials) {
    const all = [
      { name: ACAD_BY_BLOCK, handle: materials.byBlock, acad: acadMaterialDefaults(ACAD_BY_BLOCK) },
      { name: ACAD_BY_LAYER, handle: materials.byLayer, acad: acadMaterialDefaults(ACAD_BY_LAYER) },
      ...materials.entries,
    ];
    w.push(0, "DICTIONARY")
      .push(5, materials.dict)
      .push(330, ROOT_DICT_HANDLE)
      .push(100, "AcDbDictionary")
      .push(281, 1);
    for (const m of all) w.push(3, m.name).push(350, m.handle);
    for (const m of all) {
      w.push(0, "MATERIAL")
        .push(5, m.handle)
        .push(102, "{ACAD_REACTORS")
        .push(330, materials.dict)
        .push(102, "}")
        .push(330, materials.dict)
        .push(100, "AcDbMaterial");
      // ⚠ Strings, not numbers: `dxfMaterialPairs` spells every real at full
      // precision (`exactDecimal`), which `push`'s nine decimals would undo.
      for (const [code, value] of dxfMaterialPairs(m.acad)) w.push(code, value);
    }
  }

  w.push(0, "ENDSEC");
}

export function exportDxf(
  drawing: Drawing,
  version: DxfVersion = DEFAULT_DXF_VERSION,
  /**
   * The drawing's base unit, read at the SAVE seam and passed in.
   *
   * ⚠ A `Drawing` does not carry one — units are a display and input setting the
   * shell owns (`drawing.ts`'s `formatMeasurement` note), so this module cannot
   * reach the store without becoming untestable without one. `saveFormats.ts`'s
   * STEP row reads its unit at exactly this seam and says why.
   *
   * ⚠⚠ **The default is `unitless` and it is NOT a fallback that hides.** A
   * caller that passes nothing gets a file that declares no unit — which is what
   * a bare `new Drawing(...)` fixture honestly is — and the export REPORTS it,
   * so the silent version of this defect cannot come back through the default.
   */
  unit: BaseUnit = "unitless",
  /**
   * ⛔ The drafter's DISPLAY units (0.6.7), read at the SAVE seam for `unit`'s
   * reason. A dimension style's numbers — `DIMDEC` above all, for a style that
   * follows the drawing's precision — and `$AUPREC` are written from them, as
   * the DWG writer always has (`DwgExportOptions.units`). ⚠ They were Draft's
   * DEFAULTS until 0.6.7, so a drawing at 3 places wrote every following
   * style as 4. Defaults for a caller with none, which is what a fixture is.
   */
  units: UnitSettings = DEFAULT_UNITS,
  options: { acisSolids?: boolean } = {},
): DxfExportResult {
  const w = new DxfWriter(version);
  const degraded = new Set<string>();

  /**
   * ⚠⚠ **R12 HAS NO TRUE COLOUR, AND THAT WENT UNREPORTED WHILE THE SMALLER
   * LINEWEIGHT LOSS DID NOT.**
   *
   * Every colour is written as the nearest of 255 palette indices. `#ff0000` is
   * index 1 exactly; **`#123456` is index 250, which is near-black** — so a
   * drafter's dark navy reaches a consultant as black with nothing said.
   *
   * ⚠ Fired only when a colour actually SHIFTS, not whenever R12 is chosen: a
   * drawing whose colours are all exact palette entries loses nothing, and
   * warning about it would teach the drafter to ignore the line that matters.
   * **§13.2's rule against a warning nobody can act on.**
   *
   * ⚠ A single pre-pass rather than a check at each write site, because `head`
   * has no report to write to and threading one through it would put this
   * decision in two places.
   */
  if (!w.wide) {
    /**
     * ⚠⚠ **A SENTINEL IS NOT A COLOUR, AND `ByBackground` IS THE ONE THAT
     * CATCHES YOU.** `ByLayer` and `ByBlock` are obvious; **layer 0's colour is
     * `ByBackground`**, which every drawing has — so a check that only excluded
     * the first two would have put this note on **every R12 export ever made**,
     * which is precisely the warning §13.2 says a drafter learns to ignore.
     *
     * ⚠ Tested by what `parseColor` can read rather than by a list of names, so
     * a fourth sentinel added later does not quietly become a false alarm.
     */
    const shifts = (c: string | undefined): boolean =>
      c !== undefined && parseColor(c) !== null && !isExactAci(c);
    // ⚠ Model space and block definitions, which is what this exporter writes.
    // A layout's own entities go out through the same `head` and would be worth
    // adding here the day paper space is exported as more than a viewport.
    const everyEntity = [
      ...drawing.modelSpace().ordered(),
      ...drawing.blocks().flatMap((b) => b.entities),
    ];
    if (drawing.layers().some((l) => shifts(l.color)) || everyEntity.some((e) => shifts(e.color))) {
      degraded.add(t("dxfExport.degraded.colorPalette"));
    }
  }

  const extents = drawing.modelSpace().extents({
    selectable: () => true,
    visible: (e) => drawing.visible(e),
    hits: () => false,
    touches: () => false,
  });

  // --- HEADER ---
  w.push(0, "SECTION").push(2, "HEADER");
  w.push(9, "$ACADVER").push(1, w.wide ? "AC1015" : "AC1009");
  w.push(9, "$INSBASE").point(10, { x: 0, y: 0 });
  w.push(9, "$EXTMIN").point(10, { x: extents?.minX ?? 0, y: extents?.minY ?? 0 });
  w.push(9, "$EXTMAX").point(10, { x: extents?.maxX ?? 0, y: extents?.maxY ?? 0 });
  /**
   * ⛔ The drawing's ANGLE PRECISION (0.6.7) — from the units every DIMSTYLE's
   * `DIMADEC` is written from (`dwgDimStyleValues`), so a reader can tell a
   * style that follows the drawing's precision, which Draft's are, from one
   * that does not (`dimStyleFromAcad`). R12 has the variable too.
   */
  w.push(9, "$AUPREC").push(70, displayUnitsCodes(units).AUPREC);
  /**
   * ⛔ And the drawing's NUMBER FORMAT (0.6.7), `$AUPREC`'s reason: every
   * DIMSTYLE's `DIMLUNIT`, `DIMZIN`, `DIMFRAC` and `DIMAUNIT` are written from
   * these (`dimNumberFormatFor`), so a reader can tell a style that prints as
   * the drawing does from one that does not. R12 has both.
   */
  w.push(9, "$LUNITS").push(70, displayUnitsCodes(units).LUNITS);
  w.push(9, "$AUNITS").push(70, displayUnitsCodes(units).AUNITS);
  if (w.wide) {
    // ⚠ `$HANDSEED` is not decoration: it tells a reader where to continue
    // allocating, and a file whose seed is below a handle it already uses hands
    // the next editor a collision. Written LAST-ish by value, from the
    // allocator itself, so it cannot drift from what was issued.
    w.push(9, "$HANDSEED").push(5, "FFFF");
    // Lineweights are only DISPLAYED when this is on, so a file that carries
    // group 370 and leaves it off looks exactly like the R12 output it replaced.
    w.push(9, "$LWDISPLAY").push(290, 1);
    // The drawing's own unit, and see `insUnitsCode` for what writing a constant
    // here cost. R12 is deliberately outside this block: the variable does not
    // exist before R13, and the loss is REPORTED below rather than written.
    w.push(9, "$INSUNITS").push(70, insUnitsCode(unit));
  }
  w.push(0, "ENDSEC");

  /**
   * ⚠ §17.6's PRE-PASS, and it is one for the reason the dimension pre-pass
   * below gives: DXF puts BLOCKS before ENTITIES, so a record an INSERT names
   * has to be named and written before the INSERT that names it. Here it must
   * run before `writeTables` as well, because BLOCK_RECORD declares a count.
   */
  const components = componentRecords(drawing);
  /**
   * ⛔ Every block name, once (0.6.7) — before the TABLES, whose BLOCK_RECORDs
   * name them, and the BLOCKS and INSERTs that follow. See `DxfBlockNames`.
   */
  // ⚠ The two spaces are not claimed: a drawing's `*` names all become `*U` (`DxfBlockNames`).
  const blockNames = new DxfBlockNames();
  if (w.wide) {
    const arrows = dxfArrowBlocksUsed(drawing, units);
    for (const [kind, name] of ARROW_BLOCKS) if (arrows.has(kind)) blockNames.claim(name);
  }
  for (const def of drawing.blocks()) blockNames.allocate(def.id, def.id);
  for (const rec of components.extra) blockNames.allocate(rec.name, rec.name);
  /**
   * The MATERIAL plan — before the TABLES, because a LAYER names its material
   * by handle (group 347) and the LAYER table is written first. Its handles
   * were allocated after the tables until layers carried materials (0.6.6),
   * so a drawing with materials numbers its later objects differently from
   * before; nothing reads handle order, and a drawing without materials
   * allocates exactly what it always did.
   */
  let materials: MaterialPlan | undefined;
  if (w.wide && drawing.materials().length) {
    const losses = new Set<MaterialLoss>();
    const renamed: string[] = [];
    materials = planMaterials(w, drawing, losses, renamed);
    // ⚠ Only what was THERE to lose: a DWG or DXF material holds openNURBS's
    // defaults in its 3DM-only fields, so it reports nothing here.
    if (losses.size) degraded.add(materialLossSentence("dxfExport.degraded.materials", losses));
    if (renamed.length) degraded.add(t("dxfExport.degraded.materialNames", { names: renamed.join(", ") }));
  } else if (drawing.materials().length) {
    degraded.add(t("dxfExport.degraded.materialsR12"));
  }
  const tableRefs = writeTables(w, drawing, components, degraded, materials, units, blockNames);

  const ctx: WriteContext = {
    drawing,
    blockNames,
    units,
    ...(w.wide ? { tableRefs } : {}),
    dimStyle: (id) => drawing.dimStyle(id),
    textStyle: (id) => drawing.textStyle(id),
    tableStyle: (id) => drawing.tableStyle(id),
    formatMeasurement: drawing.formatMeasurement,
    tolerance: 0.01,
    ...(options.acisSolids ? { acisSolids: true } : {}),
    degraded,
    paperSpace: false,
    components,
    materials,
  };

  // ⚠⚠ The PRE-PASS, and it has to be one: DXF puts BLOCKS before ENTITIES, so
  // the anonymous block a dimension points at must be named and written before
  // the record that names it. R12 needed no such thing because it wrote the
  // picture in place.
  if (w.wide) {
    const blocks = new Map<string, string>();
    for (const e of drawing.modelSpace().ordered()) {
      if (e.type !== "dimension" || e.consumedBy) continue;
      // ⚠ Not the kind alone: a dimension whose points are degenerate (an aligned
      // one between coincident origins, a radius of zero) has no record to write,
      // and explodes like a leader rather than going out with a guessed point.
      if (dxfDimensionPoints(e) === null) continue;
      // ⚠ From `DxfBlockNames`, which gives a drawing's own `*D1` another name.
      blocks.set(e.id, blockNames.anonymous("D"));
    }
    ctx.dimBlocks = blocks;

    /**
     * ⚠ Every space, not just model space: an image inside a block definition is
     * placed by every INSERT of it, and a definition skipped because the file
     * only ever places it indirectly would leave a `340` pointing at nothing.
     */
    const defHandles = new Map<string, string>();
    const reactors = new Map<string, string>();
    for (const e of allImagePlacements(drawing)) {
      const defId = e.definitionId;
      // ⚠⚠ ONE handle per DEFINITION and one per PLACEMENT. Ten placements of
      // one scan are one `IMAGEDEF` and ten reactors — allocating a definition
      // handle per entity would write ten identical records, and a reader that
      // reference-counts them would show ten copies of one file.
      if (!defHandles.has(defId) && drawing.imageDef(defId)) defHandles.set(defId, w.handle());
      if (defHandles.has(defId)) reactors.set(e.id, w.handle());
    }
    ctx.imageDefHandles = defHandles;
    ctx.imageReactors = reactors;
  }

  // --- BLOCKS ---
  w.push(0, "SECTION").push(2, "BLOCKS");
  if (w.wide) {
    // ⚠⚠ R2000 REQUIRES the two space blocks to exist, even empty. They are what
    // every entity's owner pointer resolves to, and a file without them is one
    // whose entities belong to nothing.
    writeSpaceBlock(w, "*Model_Space", MODEL_SPACE_HANDLE);
    writeSpaceBlock(w, "*Paper_Space", PAPER_SPACE_HANDLE);
    // ⛔ The arrowhead blocks the tables named (0.6.7), each owned by its record.
    for (const [kind, name] of ARROW_BLOCKS) {
      const owner = tableRefs.arrows.get(kind);
      if (!owner) continue;
      w.push(0, "BLOCK")
        .push(5, w.handle())
        .push(330, owner)
        .push(100, "AcDbEntity")
        .push(8, "0")
        .push(100, "AcDbBlockBegin")
        .push(2, name)
        .push(70, 0)
        .point(10, { x: 0, y: 0 })
        .push(3, name)
        .push(1, "");
      writeArrowBlockContents(w, kind, owner);
      w.push(0, "ENDBLK")
        .push(5, w.handle())
        .push(330, owner)
        .push(100, "AcDbEntity")
        .push(8, "0")
        .push(100, "AcDbBlockEnd");
    }
    // One anonymous block per dimension, holding the picture the record points
    // at. Flag 1 on group 70 is what "anonymous" means to a reader.
    for (const e of drawing.modelSpace().ordered()) {
      if (e.type !== "dimension") continue;
      const name = ctx.dimBlocks?.get(e.id);
      if (!name) continue;
      w.push(0, "BLOCK")
        .push(5, w.handle())
        .push(330, MODEL_SPACE_HANDLE)
        .push(100, "AcDbEntity")
        .push(8, "0")
        .push(100, "AcDbBlockBegin")
        .push(2, name)
        .push(70, 1)
        .point(10, { x: 0, y: 0 })
        .push(3, name)
        .push(1, "");
      writeDimensionPicture(w, e, ctx);
      w.push(0, "ENDBLK")
        .push(5, w.handle())
        .push(330, MODEL_SPACE_HANDLE)
        .push(100, "AcDbEntity")
        .push(8, "0")
        .push(100, "AcDbBlockEnd");
    }
  }
  for (const def of drawing.blocks()) {
    const name = blockNames.of(def.id);
    w.push(0, "BLOCK")
      .push(8, "0")
      .push(2, name)
      // ⚠ An anonymous name is written AS anonymous (flag 1) — `DxfBlockNames`.
      .push(70, name.startsWith("*") ? 1 : 0)
      .point(10, def.basePoint)
      .push(3, name);
    for (const child of def.entities) writeEntity(w, child, ctx);
    w.push(0, "ENDBLK").push(8, "0");
  }
  /**
   * §17.6. One record per parameter set a reference actually uses, holding what
   * the graph made at those values.
   *
   * ⚠⚠ Without these, a component retuned from its defaults exported at the
   * DEFINITION'S size — an INSERT naming a record whose geometry was built at
   * the defaults. A wrong dimension in a drawing somebody builds from is not a
   * degradation, and §13.2's rule is exploded or reported; that was neither.
   */
  for (const rec of ctx.components.extra) {
    const name = blockNames.of(rec.name);
    w.push(0, "BLOCK")
      .push(8, "0")
      .push(2, name)
      .push(70, 0)
      .point(10, rec.basePoint)
      .push(3, name);
    for (const child of rec.entities) writeEntity(w, child, ctx);
    w.push(0, "ENDBLK").push(8, "0");
  }
  w.push(0, "ENDSEC");

  // --- ENTITIES ---
  w.push(0, "SECTION").push(2, "ENTITIES");
  let entityCount = 0;
  /**
   * ⚠⚠ **PAINT ORDER, because in R12 that is the ONLY way to say it.**
   * `SORTENTSTABLE` is an R13+ object; R12 has no draw-order record at all, so a
   * reader draws entities in the order the file lists them. Writing storage
   * order instead would hand every R12 reader — and Draft's own importer, which
   * keeps record order when a file states no table — a drawing stacked
   * differently from the one on screen.
   *
   * ⚠ **Draft's own round trip is what makes this urgent.** `order` arrived on
   * 2026-08-13 and the importer reads DXF's; an export that dropped it would
   * lose stacking through Draft's own writer and reader, which is exactly how
   * ATTDEF broke — writer at both ends.
   *
   * ⚠ Not the same as `all()` even without DRAWORDER: storage order and paint
   * order diverge as soon as an entity is erased and restored, which is undo.
   *
   * ⚠⚠ **Teeth-checked, and WHICH tests fail is the point.** Reverting to
   * `all()` leaves an untouched drawing round-tripping perfectly and fails only
   * the two that matter — a drawing DRAWORDER has rearranged, and one that has
   * been erased and undone. A round-trip test on a freshly drawn fixture would
   * have proven nothing at all.
   */
  for (const e of drawing.modelSpace().ordered()) {
    // A CONSUMED profile is the solid's editable source, not drawing content
    // (spec.md §16.11) — exporting it would put a duplicate outline at the base
    // of every extrusion in a file that has no way to say what it is for.
    if (e.consumedBy) continue;
    entityCount += writeEntity(w, e, ctx);
  }
  w.push(0, "ENDSEC");

  if (w.wide) writeObjects(w, drawing, ctx);

  w.push(0, "EOF");

  if (w.materialMissing) degraded.add(t("dxfExport.degraded.materialMissing"));

  /**
   * ⚠⚠ `some(l => l.space.count > 0)`, not `.length` — the same gate the
   * lineweight report below already applies, and for the same stated reason: a
   * warning on every export is one a drafter stops reading.
   *
   * ⛔ And it WAS every export. `createDrawing()` adds "Sheet 1" before the
   * drafter touches anything, so this reported the loss of nothing on
   * essentially every DXF Draft has written. The guard meant to catch exactly
   * this could not see it, because it builds a bare `new Drawing(...)` rather
   * than the thing a drafter actually holds.
   */
  if (drawing.layouts().some((l) => l.space.count > 0)) {
    degraded.add(
      tPlural("dxfExport.degraded.layouts", drawing.layouts().length),
    );
  }

  /**
   * ⛔ §7.7's GROUPS are not written, and that is now SAID (review list 3.18).
   * The `ACAD_GROUP` dictionary below is written EMPTY at every version, so a
   * group came apart on export — its objects written loose — while every other
   * loss was listed. Model space and block definitions, which is what this
   * writer writes; a sheet's own objects are the `layouts` loss above.
   */
  if (
    [...drawing.modelSpace().ordered(), ...drawing.blocks().flatMap((b) => b.entities)].some(isGrouped)
  ) {
    degraded.add(t("dxfExport.degraded.groups"));
  }

  // LINEWEIGHT is lost, and silently until now. R12 has no group for it at all —
  // 370 arrived with R2000 — so neither the layer table above nor an entity's
  // own override can carry one, and writing 370 into an R12 file would be a lie
  // about the version rather than a fix.
  //
  // Reported ONLY when there is something to lose. A drawing that never set a
  // lineweight loses nothing, and a warning on every export is one a drafter
  // stops reading — which would cost them the warnings that matter.
  //
  // ⚠ **R12 ONLY, since 2026-08-30.** R2000 writes group 370 on the layer and on
  // the entity, so there is nothing to lose — and a report that fired anyway
  // would be this file telling a drafter it dropped something it had just
  // written. A warning that is wrong is worse than one that is noisy.
  const weighted =
    !w.wide &&
    (drawing.layers().some((l) => l.lineweight !== DEFAULT_LINEWEIGHT) ||
      [...drawing.modelSpace().all()].some((e) => e.lineweight !== BY_LAYER));
  if (weighted) {
    degraded.add(
      t("dxfExport.degraded.lineweights"),
    );
  }

  /**
   * §17.8: *"DXF export sees ordinary geometry — the graph does not survive, and
   * §13.2's lossy-degradation rule reports that, on its own line, ONLY WHEN A
   * DRAWING ACTUALLY HAS ONE."*
   *
   * ⚠ The condition is the whole sentence. Every other note here fires on
   * geometry that was actually written; a graph note on every export would tell
   * the great majority of drawings about a feature they do not use, which is how
   * a report people read becomes a report people skip.
   *
   * ⚠ The entities SURVIVE — they are ordinary geometry (§17.3) and export as
   * what they are. What is lost is the graph that made them, so a round trip
   * brings back circles rather than something that can still be retuned.
   */
  if (drawing.nodeGraph().nodes.length) {
    degraded.add(t("dxfExport.degraded.nodeGraph"));
  }

  /**
   * §17.6's COMPONENTS, reported separately because the loss is a different one.
   *
   * ⚠⚠ **A promoted graph leaves the drawing**, so a drawing full of components
   * has an EMPTY graph and the note above does not fire. The whole feature could
   * have exported with no report at all — which is what move semantics did to a
   * condition written when a graph could only live in one place.
   *
   * What is lost is not the geometry: every instance exports at its own size,
   * as its own record. What is lost is that they were the same component with a
   * number turned, so the receiving program gets blocks it cannot re-tune.
   */
  if (drawing.blocks().some((b) => b.graph)) {
    degraded.add(t("dxfExport.degraded.components"));
  }

  /**
   * §13.2 again, and the loss here is the UNIT rather than an entity.
   *
   * ⚠⚠ Two different facts, so two keys and never both at once:
   *
   * - **Unitless.** `$INSUNITS 0` is the honest code for a drawing that declares
   *   no unit, and it is still a loss at the RECIPIENT — their program inserts
   *   the file at whatever scale it assumes. The repair is a drafter's
   *   (`UNITS`), which is what makes it worth a line.
   * - **R12.** `$INSUNITS` does not exist before R13, so a millimetre drawing
   *   written as R12 carries no unit whatever this function knows. **ezdxf says
   *   the same thing out loud** — `ezdxf.new("R12")` prints *"Drawing units
   *   ($INSUNITS) are not exported for DXF R12"* — and the repair is one
   *   save-as, exactly as `imagesR12` next door.
   *
   * ⚠⚠ **Each arm is gated on a loss that actually happened**, which is the
   * lineweight note's rule — *"a drawing that never set a lineweight loses
   * nothing"* — applied to the unit. So **R12 + no declared unit says NOTHING**:
   * there was no unit to lose and no field to lose it from, and a warning there
   * would fire on every R12 export of an untouched drawing, which is how a
   * report people read becomes a report people skip.
   */
  if (w.wide) {
    if (unit === "unitless") degraded.add(t("dxfExport.degraded.unitless"));
  } else if (unit !== "unitless") {
    degraded.add(t("dxfExport.degraded.unitsR12", { unit: unitName(unit) }));
  }

  return {
    text: w.toString(),
    report: { degraded: [...degraded], entityCount },
  };
}

/** Bulge for a span, re-exported so the writer needs one geometry import. */
export { arcToBulge };
