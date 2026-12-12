import { DWG_DIMSTYLE_FIELDS, dwgLineweightMm, type DwgDimStyleValue } from "./convert/dwg";
import { acadDimGroupWritten } from "./dimGroupUnits";
import { resolveDimStyle, type ArrowKind, type DimStyle } from "../engine/scene/dimStyle";
import type { DimText } from "../engine/dimension/types";
import { displayUnitsCodes, metricFactor, type FootInchForm, type UnitSettings } from "../engine/units/units";
import { toAci } from "../engine/export/dxfColor";
import { LINE_SPACING } from "../engine/scene/textStyle";
import type { DimensionEntityFields, DimType } from "../engine/scene/dimension";
import { linearBaseline } from "../engine/dimension/linearGeometry";
import { radialRayEnds } from "../engine/dimension/radialGeometry";
import { angularLegsCcw } from "../engine/dimension/angularGeometry";
import {
  DWG_TYPE_DIMENSION_ALIGNED,
  DWG_TYPE_DIMENSION_ANGULAR_3PT,
  DWG_TYPE_DIMENSION_DIAMETER,
  DWG_TYPE_DIMENSION_LINEAR,
  DWG_TYPE_DIMENSION_ORDINATE,
  DWG_TYPE_DIMENSION_RADIUS,
  type DwgWriteDimensionBody,
} from "./convert/dwgEntityWriter4";

/**
 * **DIMENSIONS INTO A DWG — the choices, each one measured.** `dwgExport.ts`
 * does the writing; this is what it writes.
 *
 * ## ⚠⚠ THE CORPUS, 2026-09-23
 *
 * All 94 DIMSTYLE records and all 124 DIMENSIONs in the 21 drawings under
 * `~/Dev/Test files/CAD/`, decoded through `dwg.ts`'s readers before a field
 * was chosen, with every `*D` block's header and contents walked. **All 124
 * dimensions are LINEAR (§20.4.24)**; no aligned, angular, radius, diameter or
 * ordinate record exists, so only linear was written until 2026-10-02 — see
 * {@link dwgDimensionRecord} for the five written since, and their evidence.
 *
 * ⚠ Since 2026-10-02 one independent implementation has been consulted:
 * ACadSharp's (MIT) dimension reader and writer, as the check on
 * §20.4.23–§20.4.29's order — see {@link dwgDimensionRecord}.
 */

/** A `CMC` — §2.11's colour, as a DIMSTYLE stores it. */
export type DwgCmc = { index: number; rgb: number; flags: number };

/** §2.11's ByBlock marker in a `CMC` — `0xC1`, no index. */
export const DWG_CMC_BYBLOCK: DwgCmc = { index: 0, rgb: 0xc1000000, flags: 0 };

/**
 * **The reference `Standard` DIMSTYLE, every variable** — what a Draft style
 * does not decide is written as.
 *
 * ⚠⚠ Measured: the corpus holds three records named `Standard` (the template,
 * `basement.dwg`, `6200-004 GUEST ROOM.dwg`, AC1032 ×2 and AC1024) and they
 * agree on **every one** of these, 3 of 3 — and their three DXF twins write
 * nothing for any of them, which is how a DXF says "the default".
 */
export const DWG_STANDARD_DIMSTYLE: Readonly<Record<string, DwgDimStyleValue>> = {
  DIMSCALE: 1,
  DIMASZ: 0.18,
  DIMEXO: 0.0625,
  DIMDLI: 0.38,
  DIMEXE: 0.18,
  DIMRND: 0,
  DIMDLE: 0,
  DIMTP: 0,
  DIMTM: 0,
  DIMFXL: 1,
  DIMJOGANG: Math.PI / 4,
  DIMTFILL: 0,
  DIMTFILLCLR: DWG_CMC_BYBLOCK,
  DIMTOL: 0,
  DIMLIM: 0,
  DIMTIH: 1,
  DIMTOH: 1,
  DIMSE1: 0,
  DIMSE2: 0,
  DIMTAD: 0,
  DIMZIN: 0,
  DIMAZIN: 0,
  DIMARCSYM: 0,
  DIMTXT: 0.18,
  DIMCEN: 0.09,
  DIMTSZ: 0,
  DIMALTF: 25.4,
  DIMLFAC: 1,
  DIMTVP: 0,
  DIMTFAC: 1,
  DIMGAP: 0.09,
  DIMALTRND: 0,
  DIMALT: 0,
  DIMALTD: 2,
  DIMTOFL: 0,
  DIMSAH: 0,
  DIMTIX: 0,
  DIMSOXD: 0,
  DIMCLRD: DWG_CMC_BYBLOCK,
  DIMCLRE: DWG_CMC_BYBLOCK,
  DIMCLRT: DWG_CMC_BYBLOCK,
  DIMADEC: 0,
  DIMDEC: 4,
  DIMTDEC: 4,
  DIMALTU: 2,
  DIMALTTD: 2,
  DIMAUNIT: 0,
  DIMFRAC: 0,
  DIMLUNIT: 2,
  DIMDSEP: 46,
  DIMTMOVE: 0,
  DIMJUST: 0,
  DIMSD1: 0,
  DIMSD2: 0,
  DIMTOLJ: 1,
  DIMTZIN: 0,
  DIMALTZ: 0,
  DIMALTTZ: 0,
  DIMUPT: 0,
  DIMATFIT: 3,
  DIMFXLON: 0,
  DIMTXTDIRECTION: 0,
  DIMALTMZF: 100,
  DIMMZF: 100,
  DIMLWD: -2,
  DIMLWE: -2,
  UNKNOWN70: 0,
};

/** The DWG lineweight INDEX for a width in millimetres, or null when §20.4.1's list has no such width. */
export function dwgLineweightIndex(mm: number): number | null {
  for (let i = 0; i < 24; i++) {
    const width = dwgLineweightMm(i);
    if (width !== null && Math.abs(width - mm) < 1e-9) return i;
  }
  return null;
}

/**
 * A Draft colour as a `CMC`: `null` — "the dimension's own" — is ByBlock, the
 * value `Standard` stores for all three; anything else its nearest ACI, the
 * rule `layerColor` applies to every layer so a DWG and a DXF agree.
 */
export function dwgColorCmc(color: string | null): DwgCmc {
  return color === null ? DWG_CMC_BYBLOCK : { index: 0, rgb: (0xc3000000 | (toAci(color) & 0xff)) >>> 0, flags: 0 };
}

/**
 * A Draft style's losses, by reason — see `dwgExportDegraded`.
 *
 * ⚠ Counted per STYLE written, not per dimension: they are facts about the
 * style's record, which is what another CAD program redraws a dimension from
 * once it is edited there. The dimension's own picture is Draft's either way.
 */
export type DwgDimStyleLoss = "dimStyleTextDirection" | "dimStyleSubStyles" | "dimStyleLineweight";

/**
 * **One Draft dimension style as §20.4.68's variables.**
 *
 * ## ⚠⚠ WHAT MAPS, AND WHAT IS STANDARD'S
 *
 * | Draft | DWG | |
 * |---|---|---|
 * | `extensionOvershoot`, `extensionOffset` | `DIMEXE`, `DIMEXO` | the same lengths |
 * | `arrowSize`, `centerMarkSize` | `DIMASZ`, `DIMCEN` | |
 * | `textHeight`, `textGap` | `DIMTXT`, `DIMGAP` | |
 * | `baselineSpacing` | `DIMDLI` | §8.10's stack spacing IS the baseline increment |
 * | `textPlacement` | `DIMTAD` | above 1, centred 0 |
 * | `textHorizontal` | `DIMJUST` | centred 0, at the first extension line 1, at the second 2 |
 * | `linearTextHorizontal` | `DIMTIH` and `DIMTOH` | 1 horizontal, 0 aligned — `angularTextHorizontal` cannot differ; counted |
 * | `lineColor`, `textColor` | `DIMCLRD`/`DIMCLRE`, `DIMCLRT` | `null` is ByBlock, as `Standard`; see {@link dwgColorCmc} |
 * | `lineweight` | `DIMLWD`, `DIMLWE` | `null` is ByBlock (−2), as `Standard`; a width §20.4.1 lists in hundredths; any other counted |
 * | `prefix`, `suffix` | `DIMPOST` | `prefix<>suffix`, or the bare suffix — the corpus's own spelling, 44 of 94 |
 * | `decimalPlaces` and the drawing's units | `DIMLUNIT`, `DIMDEC`, `DIMTDEC`, `DIMZIN`, `DIMFRAC`, `DIMAUNIT`, `DIMADEC` | see below |
 * | `footInchForm` (feet-and-inches drawings) | `DIMLUNIT` 5 or 2, and `"` in `DIMPOST` | inches only — see {@link dimNumberFormatFor} |
 * | `showZeroFeet` (feet and inches) | `DIMZIN` 1 shown, 3 suppressed | fix/105 |
 * | `metricUnit` (metric drawings) | `DIMLFAC` | the drawing's unit to the style's — 0.1 for cm in a mm drawing; fix/105 |
 * | `fit` | `DIMATFIT` | both outside 0, arrows first 1, text first 2 — INFERRED; the corpus holds only 3 |
 * | always | `DIMSCALE` 1, `DIMLFAC` 1, `DIMRND` 0, `DIMTOFL` 1 | Draft's lengths are the drawing's, it rounds by precision alone, and it always draws the line between the extension lines |
 * | `arrow` | `DIMBLK` null — closed filled; a tick `DIMTSZ` at the arrow size; any other kind its named arrow BLOCK ({@link ARROW_BLOCKS}) | the BLOCK's handle, by the caller — both writers write the blocks |
 * | the leader sub-style's `arrow` | `DIMLDRBLK` | the same blocks, a tick's `_ARCHTICK` included |
 * | `textStyleId` | `DIMTXSTY` | the STYLE record, by the caller |
 * | `leaderLanding` | — | no DIMSTYLE variable; Draft's leaders are not written to DWG |
 * | `subStyles` | — | the format's `$0`…`$7` children are not written; counted |
 *
 * ⚠⚠ **The number format is DRAFT's formatter's, restated.** `formatLength`
 * prints decimal with `toFixed` — leading and trailing zeros kept, `DIMZIN`
 * 0 — and architectural and engineering always with both feet and inches,
 * `0'-6"` and `5'-0"`, which is `DIMZIN` 1. Its fractions are inline, `3 1/2`,
 * which is `DIMFRAC` 2 — the corpus's own 89 of 94 for its architectural and
 * fractional styles. `DIMDEC` is the drawing's `LUPREC` for the same format,
 * the style's own `decimalPlaces` in its place, `displayUnitsCodes`' rule.
 */
export function dwgDimStyleValues(
  style: DimStyle,
  units: UnitSettings,
): { values: Record<string, DwgDimStyleValue>; post: string; losses: DwgDimStyleLoss[] } {
  const losses: DwgDimStyleLoss[] = [];
  const display = displayUnitsCodes(
    style.decimalPlaces === null ? units : { ...units, decimalPlaces: style.decimalPlaces },
  );
  const format = dimNumberFormatFor(display.LUNITS, display.AUNITS, style.footInchForm, style.showZeroFeet);
  /**
   * ⚠ No arrowhead is a loss (0.6.7): a TICK is `DIMTSZ` at the arrow size,
   * and every other kind — and every leader's, `DIMLDRBLK` — is its named
   * BLOCK, which both writers write ({@link ARROW_BLOCKS}). Until fix/092 the
   * DWG writer wrote none, and counted `dimStyleArrow` here.
   */
  if (style.angularTextHorizontal !== style.linearTextHorizontal) losses.push("dimStyleTextDirection");
  if (style.subStyles && Object.keys(style.subStyles).length > 0) losses.push("dimStyleSubStyles");
  let lineweight = -2;
  if (style.lineweight !== null) {
    const index = dwgLineweightIndex(style.lineweight);
    if (index === null) losses.push("dimStyleLineweight");
    else lineweight = Math.round(dwgLineweightMm(index)! * 100);
  }
  const horizontal = style.linearTextHorizontal ? 1 : 0;
  const values: Record<string, DwgDimStyleValue> = {
    ...DWG_STANDARD_DIMSTYLE,
    DIMSCALE: 1,
    DIMASZ: style.arrowSize,
    DIMTSZ: style.arrow === "tick" ? style.arrowSize : 0,
    DIMEXO: style.extensionOffset,
    DIMDLI: style.baselineSpacing,
    DIMEXE: style.extensionOvershoot,
    DIMRND: 0,
    DIMTIH: horizontal,
    DIMTOH: horizontal,
    DIMTAD: style.textPlacement === "above" ? 1 : 0,
    DIMZIN: format.DIMZIN,
    DIMTXT: style.textHeight,
    DIMCEN: style.centerMarkSize,
    // ⛔ fix/105: a metric style's own unit IS a linear factor — 0.1 for
    // centimetres in a millimetre drawing. 1 for the drawing's own, as always.
    DIMLFAC: metricFactor(units, style.metricUnit),
    DIMGAP: style.textGap,
    DIMTOFL: 1,
    DIMCLRD: dwgColorCmc(style.lineColor),
    DIMCLRE: dwgColorCmc(style.lineColor),
    DIMCLRT: dwgColorCmc(style.textColor),
    DIMADEC: display.AUPREC,
    DIMDEC: display.LUPREC,
    DIMTDEC: display.LUPREC,
    // ⚠ §9's AUNITS 4 (surveyor) has no DIMAUNIT; its degrees are the nearest.
    DIMAUNIT: format.DIMAUNIT,
    DIMFRAC: format.DIMFRAC,
    DIMLUNIT: format.DIMLUNIT,
    DIMDSEP: 46,
    DIMJUST: style.textHorizontal === "at-first" ? 1 : style.textHorizontal === "at-second" ? 2 : 0,
    DIMATFIT: style.fit === "arrows-outside" ? 1 : style.fit === "text-outside" ? 2 : 0,
    DIMLWD: lineweight,
    DIMLWE: lineweight,
  };
  for (const [name] of DWG_DIMSTYLE_FIELDS) {
    if (values[name] === undefined) throw new Error(`the DIMSTYLE mapping left ${name} unset`);
  }
  /**
   * ⛔ An INCHES-ONLY style's inch mark (fix/098). Draft prints `66 1/2"`; the
   * reference application's fractional (`DIMLUNIT` 5) and decimal units print
   * no mark, so the mark is the post's — `"`, before the drafter's own suffix —
   * which is exactly how the corpus's own "Dim Inches" styles say it (`DIMPOST`
   * `"`). `dimStyleFromAcad` takes that leading mark back off.
   */
  const suffix = inchesOnly(style.footInchForm, display.LUNITS) ? `"${style.suffix}` : style.suffix;
  const post = style.prefix ? `${style.prefix}<>${suffix}` : suffix;
  return { values, post, losses };
}

/** Whether a style prints inches only in a drawing of these `LUNITS`: it chose inches, and the drawing is feet and inches (3 or 4). */
export const inchesOnly = (form: FootInchForm | undefined, lunits: number): boolean =>
  form === "inches" && (lunits === 3 || lunits === 4);

/**
 * ⛔ **The number format Draft's formatter prints, as a style's variables** —
 * from the drawing's `LUNITS`/`AUNITS` codes, which is all it depends on
 * (0.6.7, split out of `dwgDimStyleValues` so the READER can ask the same
 * question). See `dwgDimStyleValues`' note for why each value: `toFixed`'s
 * zeros kept (`DIMZIN` 0), feet and inches always both shown (`DIMZIN` 1),
 * inline fractions (`DIMFRAC` 2), and §9's surveyor `AUNITS` 4, which has no
 * `DIMAUNIT`, as degrees.
 *
 * ⚠ `dimStyleFromAcad` holds a style whose four variables are THIS for its
 * drawing's units — what Draft's writers write — and reports one that is not.
 */
export function dimNumberFormatFor(
  lunits: number,
  aunits: number,
  /**
   * ⛔ The style's choice in a feet-and-inches drawing (fix/098). Absent or
   * `feet-and-inches` is what this always answered. `inches` in an
   * ARCHITECTURAL drawing is fractional, `DIMLUNIT` 5 — the corpus's own
   * "Dim Inches" styles — and in an ENGINEERING one decimal, 2: the inches are
   * the drawing's fractions or decimals either way. In any other drawing it
   * changes nothing, as it changes nothing Draft prints there.
   */
  form?: FootInchForm,
  /**
   * ⛔ fix/105: a feet-and-inches style's `showZeroFeet`. `false` is `DIMZIN` 3
   * — zero feet suppressed, zero inches shown, the corpus's own feet-and-inches
   * styles exactly; absent or `true` is 1, what this always answered.
   */
  zeroFeet?: boolean,
): { DIMLUNIT: number; DIMZIN: number; DIMFRAC: number; DIMAUNIT: number } {
  const DIMAUNIT = aunits === 4 ? 0 : aunits;
  if (inchesOnly(form, lunits)) {
    const fractional = lunits === 4;
    return { DIMLUNIT: fractional ? 5 : 2, DIMZIN: 0, DIMFRAC: fractional ? 2 : 0, DIMAUNIT };
  }
  const feetAndInches = lunits === 3 || lunits === 4;
  const fractions = lunits === 4 || lunits === 5;
  return { DIMLUNIT: lunits, DIMZIN: feetAndInches ? (zeroFeet === false ? 3 : 1) : 0, DIMFRAC: fractions ? 2 : 0, DIMAUNIT };
}

/** One `DSTYLE` override: the variable's GROUP code and its value, typed as the xdata states it. */
export type DimOverrideVar =
  | { code: number; kind: "real"; value: number }
  | { code: number; kind: "int"; value: number }
  | { code: number; kind: "text"; value: string }
  /** `DIMTXSTY` (340): the text style's id — the writer states its STYLE record's handle. */
  | { code: number; kind: "textStyle"; value: string }
  /** `DIMBLK` (342): an arrowhead that needs a BLOCK — the writer states its record's handle, or none for closed filled. */
  | { code: number; kind: "arrow"; value: DimStyle["arrow"] };

/**
 * ⛔⛔ **A dimension's own overrides as the `DSTYLE` xdata the reference
 * application writes for them** (0.6.7) — `1070` group code, then the value —
 * one list for both writers, as {@link dwgDimStyleValues} is one table.
 *
 * ⚠⚠ **The DIFFERENCE between two of that table's rows**: the style the
 * dimension NAMES (`base`, as its DIMSTYLE record states it) and the style it
 * is DRAWN with (`drawn` — `resolveDimStyle` of its overrides and its kind's
 * sub-style). So a variable is written exactly when the record alone would
 * draw it differently, which is the format's own rule for `DSTYLE`, and what
 * `dimOverridesFromAcad` reads back. ⚠ The sub-style is included because the
 * writers do not write a style's `$0`…`$7` children: without it a dimension
 * whose kind draws differently would be redrawn by the parent alone.
 *
 * ⚠ What has no variable is not here: `leaderLanding`, and an angular text
 * direction that differs from the linear one (`dimStyleTextDirection`).
 */
export function dimOverrideVars(base: DimStyle, drawn: DimStyle, units: UnitSettings): DimOverrideVar[] {
  const a = dwgDimStyleValues(base, units);
  const b = dwgDimStyleValues(drawn, units);
  const out: DimOverrideVar[] = [];
  if (a.post !== b.post) out.push({ code: 3, kind: "text", value: b.post });
  for (const [name, kind, code] of DWG_DIMSTYLE_FIELDS) {
    if (code === 0) continue;
    const x = a.values[name]!;
    const y = b.values[name]!;
    if (kind === "CMC") {
      if (dwgCmcAci(x) !== dwgCmcAci(y)) out.push({ code, kind: "int", value: dwgCmcAci(y) });
    } else if (x !== y) {
      // ⚠ `DSTYLE` states a value as its DXF group does: group 50 in DEGREES (`acadDimGroupWritten`).
      out.push({ code, kind: kind === "BD" ? "real" : "int", value: acadDimGroupWritten(code, y as number) });
    }
  }
  if (base.textStyleId !== drawn.textStyleId) out.push({ code: 340, kind: "textStyle", value: drawn.textStyleId });
  /**
   * ⚠ `DIMBLK` only where a BLOCK says the difference: a tick is `DIMTSZ`,
   * above, and a reader takes `DIMTSZ` first. Back to closed filled from a
   * block is the null handle.
   */
  const blockOf = (arrow: DimStyle["arrow"]) => (arrow === "tick" ? "closed-filled" : arrow);
  if (drawn.arrow !== "tick" && blockOf(base.arrow) !== blockOf(drawn.arrow)) {
    out.push({ code: 342, kind: "arrow", value: drawn.arrow });
  }
  return out.sort((p, q) => p.code - q.code);
}

/** An arrowhead that is a BLOCK — every kind but closed filled, the format's null handle. */
export type BlockArrow = Exclude<ArrowKind, "closed-filled">;

/**
 * ⛔⛔ **The reference application's arrowhead BLOCKS** (0.6.7) — the names its
 * `DIMBLK` and `DIMLDRBLK` mean, which `dimStyleImport`'s `ARROWS` reads back.
 * Closed filled is the null handle and needs none. ONE table for both writers
 * (`dxf.ts` and `dwgExport.ts`), with {@link arrowBlockParts}, so the two
 * formats cannot come to draw an arrowhead differently.
 */
export const ARROW_BLOCKS: readonly (readonly [BlockArrow, string])[] = [
  ["open", "_OPEN"],
  ["dot", "_DOT"],
  ["none", "_NONE"],
  ["tick", "_ARCHTICK"],
];

/** `_OPEN`'s half-width at the tail — ezdxf's `DEFAULT_ARROW_ANGLE`. */
export const OPEN_ARROW_HALF_WIDTH = 0.16439898372402537;

/** One entity of an arrowhead BLOCK: a LINE, or an LWPOLYLINE whose points carry their bulges. */
export type ArrowBlockPart =
  | { kind: "line"; a: readonly [number, number]; b: readonly [number, number] }
  | { kind: "lwpolyline"; points: readonly (readonly [number, number, number])[]; closed: boolean; width: number };

/**
 * ⛔ **What each arrowhead BLOCK holds**, in order — drawn at unit size, tip at
 * the origin, pointing along +X, as a `DIMASZ` scales it; ByBlock colour and
 * linetype on every part, so the arrowhead takes its dimension's.
 *
 * - `_ARCHTICK` exactly as the reference application's own: an LWPOLYLINE of
 *   constant width 0.15 from (−0.5, −0.5) to (0.5, 0.5) — in the DXF twins,
 *   in `basement.dwg`'s own block and in the public library drawing's
 *   `_ArchTick` (`fixtures/dwg/library-final-model-AC1032.dwg`), which
 *   `dwgArrowBlocks.test.ts` holds the DWG writer's to, field by field.
 * - `_DOT`, `_OPEN` and `_NONE` as ezdxf 1.4.4 draws them
 *   (`ezdxf.render.arrows`), the corpus holding none: a dot is a closed
 *   two-vertex LWPOLYLINE of bulge 1 and width 0.5 — a filled disc of
 *   diameter 1 — with a tail LINE.
 */
export function arrowBlockParts(arrow: BlockArrow): readonly ArrowBlockPart[] {
  switch (arrow) {
    case "dot":
      return [
        { kind: "line", a: [-0.5, 0], b: [-1, 0] },
        { kind: "lwpolyline", points: [[-0.25, 0, 1], [0.25, 0, 1]], closed: true, width: 0.5 },
      ];
    case "open":
      return [
        {
          kind: "lwpolyline",
          points: [[-1, OPEN_ARROW_HALF_WIDTH, 0], [0, 0, 0], [-1, -OPEN_ARROW_HALF_WIDTH, 0]],
          closed: false,
          width: 0,
        },
        { kind: "line", a: [0, 0], b: [-1, 0] },
      ];
    case "tick":
      return [{ kind: "lwpolyline", points: [[-0.5, -0.5, 0], [0.5, 0.5, 0]], closed: false, width: 0.15 }];
    case "none":
      return [];
  }
}

/**
 * ⛔ **The arrowheads a BLOCK must say** — each style's (a tick's only for
 * its leaders: `DIMTSZ` draws its dimensions') and its leaders', and each
 * dimension's own where its `DSTYLE` names one ({@link dimOverrideVars}'s
 * `arrow` items). One rule for both writers, so neither writes a block
 * nothing names, nor names one it did not write.
 */
export function arrowBlocksUsed(styles: Iterable<DimStyle>, overrides: Iterable<DimOverrideVar>): Set<BlockArrow> {
  const used = new Set<ArrowKind>();
  for (const style of styles) {
    if (style.arrow !== "tick") used.add(style.arrow);
    used.add(resolveDimStyle(style, undefined, "leader").arrow);
  }
  for (const v of overrides) if (v.kind === "arrow") used.add(v.value);
  used.delete("closed-filled");
  return used as Set<BlockArrow>;
}

/** A DIMSTYLE colour as the ACI a DXF group states: ByBlock 0, ByLayer 256, else the index. */
export function dwgCmcAci(v: DwgDimStyleValue): number {
  if (typeof v === "number") return v;
  const marker = v.rgb >>> 24;
  return marker === 0xc1 ? 0 : marker === 0xc0 ? 256 : v.rgb & 0xff;
}

/**
 * §20.4.22's `Flags 1` for every dimension Draft writes — **10**.
 *
 * ⚠⚠ Measured over the 124: bit 3 is set on all 124 (§20.4.22 names only the
 * two low bits); bit 1 — *"same as bit 5 (32) of the 70"*, the block is this
 * dimension's alone — on 103; bit 0 — *"the OPPOSITE of bit 7 (128)"*, the
 * text at its default position — on 121. **Draft places the text itself**, so
 * bit 0 is CLEAR — the user-positioned text 3 of the 124 carry, and the `128`
 * `dxf.ts` writes for the same dimension — and a reader keeps the text where
 * Draft put it rather than recomputing it from the style. 8 + 2 + 0.
 */
export const DWG_DIMENSION_FLAGS1 = 10;

/**
 * Where a dimension's text is anchored, as the format stores it: the MIDDLE of
 * the text, and the attachment that says so.
 *
 * ⚠⚠ **124 of 124 real dimensions, and their 124 `*D`-block MTEXTs, use
 * attachment 5 — middle centre — at the dimension's text midpoint**, and every
 * one of those MTEXTs opens `\A1;`, MTEXT's own "centre vertically". Draft's
 * linear dimension text is anchored by its BOTTOM (text above the line) or
 * its MIDDLE (centred), and for Draft's text those differ by exactly half the
 * block: `textRenderer.ts` puts a one-line bottom-anchored text's baseline AT
 * its anchor and a middle-anchored one's `height / 2` below it, and a block of
 * `n` lines grows by `(n − 1)` line pitches. So the middle is computed EXACTLY
 * — no font metric enters — along the text's own up direction.
 *
 * ⚠ The horizontal half is kept, not converted: a left- or right-anchored
 * text (§8.5's text pushed outside, or at an extension line) would need its
 * width to find its centre, which Draft only estimates. So its attachment is
 * 4 or 6 — middle left or middle right — exact, and **unwitnessed**: every
 * real dimension's is 5. On the checklist.
 */
export function dwgDimensionTextAnchor(text: DimText): { attachment: number; midpoint: { x: number; y: number } } {
  const lines = text.content.split("\n").length;
  const half = (text.height + (lines - 1) * text.height * LINE_SPACING) / 2;
  const up = { x: -Math.sin(text.rotation), y: Math.cos(text.rotation) };
  const shift = text.vAlign === "bottom" ? half : text.vAlign === "top" ? -half : 0;
  const column = text.hAlign === "center" ? 1 : text.hAlign === "right" ? 2 : 0;
  // ⚠ Row 1 is the middle: 4, 5, 6 are middle left, centre, right.
  return {
    attachment: 3 + column + 1,
    midpoint: { x: text.at.x + up.x * shift, y: text.at.y + up.y * shift },
  };
}

/**
 * The DEFPOINTS layer a dimension's three definition points sit on.
 *
 * ⚠ Measured on the six corpus drawings that have one: named `DEFPOINTS`,
 * plot off, linetype `Continuous`, ACI 170 — 6 of 6. It is never plotted,
 * whatever its plot flag; the flag is written off as all six are.
 */
export const DWG_DEFPOINTS = { name: "DEFPOINTS", aci: 170 } as const;

/**
 * §20.3's DIMENSION type code for a Draft kind, or null for a kind no DWG
 * DIMENSION record holds.
 *
 * ⚠⚠ **Six kinds have a record; five do not, each for a reason:**
 * - **`arclength`** — the format's arc length dimension is `ARC_DIMENSION`, a
 *   class-based record, not one of the seven; writing it as an ANGULAR would
 *   assert its number is an angle.
 * - **`jogged`** — the format's jogged radius is `LARGE_RADIAL_DIMENSION`
 *   (§20.4.30), class-based too. ⚠ The DXF writer files it as a radius (type
 *   4) with its kink as picture; the DWG writer does not, as
 *   `docs/formats/DWG_WRITER_GAPS.md` item 11 planned.
 * - **`leader`, `centermark`, `centerline`** — not DIMENSIONs in either format.
 * - ⚠ **ANGULAR 2-LINE (§20.4.27) is never written**: Draft stores every
 *   angular dimension as a vertex and two points — the 3-point record's own
 *   fields — however it was picked.
 */
export function dwgDimensionType(dimType: DimType): number | null {
  switch (dimType) {
    case "linear":
      return DWG_TYPE_DIMENSION_LINEAR;
    case "aligned":
      return DWG_TYPE_DIMENSION_ALIGNED;
    case "angular":
      return DWG_TYPE_DIMENSION_ANGULAR_3PT;
    case "radial":
      return DWG_TYPE_DIMENSION_RADIUS;
    case "diameter":
      return DWG_TYPE_DIMENSION_DIAMETER;
    case "ordinate":
      return DWG_TYPE_DIMENSION_ORDINATE;
    default:
      return null;
  }
}

type XY = { x: number; y: number };
const at3 = (p: XY): [number, number, number] => [p.x, p.y, 0];

/**
 * **One Draft dimension's DIMENSION tail, its measurement, and the definition
 * points its `*D` block marks on DEFPOINTS** — or null when its kind has no
 * record (`dwgDimensionType`) or it has no geometry to point at.
 *
 * ## ⚠⚠ THE EVIDENCE, 2026-10-02 — none of the five new kinds has a real record behind it
 *
 * The 21-drawing corpus, the 12 drawings uploaded since and every DWG
 * fixture hold LINEAR dimensions only (scanned 2026-10-02: every DIMENSION in
 * 46 files is `0x15`). So each choice below rests on three things that are
 * NOT real files' bytes, and the checklist in `docs/formats/DWG_WRITER_GAPS.md` item 11 is
 * what settles it:
 * - **the field ORDER** — §20.4.23–§20.4.29, and the ACadSharp DWG reader and
 *   writer (MIT), which read and write every tail in the same order;
 * - **which point is which** — the DXF group each field is lettered with, and
 *   ezdxf 1.4.4's own builders (`add_radius_dim`, `add_diameter_dim`,
 *   `add_angular_dim_3p`, `add_ordinate_x_dim`), run 2026-10-02, which put the
 *   same quantity in the same group in every row below;
 * - **the unit** — an angle in RADIANS, as Draft stores it and as ACadSharp's
 *   angular `Measurement` returns it.
 *
 * | kind | record | 13 | 14 | 10 | 15 | other | DEFPOINTS |
 * |---|---|---|---|---|---|---|---|
 * | linear | §20.4.24 | `origin1` | `origin2` | on the line, at the second extension line | | rotation 0 or a quarter turn | 13, 14, 10 |
 * | aligned | §20.4.25 | `origin1` | `origin2` | `origin2` on the line — `linearBaseline`'s `p2` | | | 13, 14, 10 |
 * | angular | §20.4.26, 3-point | the leg Draft's sweep starts at | the leg it ends at — counter-clockwise, `angularLegsCcw` | `linePoint` — ON the arc, whose radius is its distance from the vertex | `vertex` | | 10, 13, 14, 15 |
 * | radial | §20.4.28 | | | the centre | the arrowhead's point on the curve — `radialRayEnds`' `near`, NOT `origin1` | leader length 0 | 10, 15 |
 * | diameter | §20.4.29 | | | the far end — `far` | `near`, the leader's and the text's side | leader length 0 | 15, 10 |
 * | ordinate | §20.4.23 | the feature (`origin1`) | the leader's end (`linePoint`) | the datum (`origin2`) | | `Flags 2` 1 for an X ordinate, else 0 | 10, 13, 14 |
 *
 * ⚠ **Unwitnessed choices, each on the checklist:**
 * - **the radius's 15-point is `near`**, where the arrowhead touches, so
 *   a reader redrawing from the record keeps Draft's leader direction; `origin1`
 *   only fixes the radius. ezdxf puts its arrowhead at the 15-point too.
 * - **leader length 0** on radius and diameter — ezdxf writes none, which is 0.
 *   The text is user-placed (`Flags 1` bit 0 clear), so the text midpoint
 *   decides where it is.
 * - ⛔ **an ordinate's measurement is written UNSIGNED.** Draft's is a signed
 *   coordinate (§8.9); ACadSharp's ordinate `Measurement` is a distance, and
 *   an ordinate is printed without a sign. The picture keeps Draft's minus
 *   sign until another program redraws it — counted, `dimensionOrdinateSign`.
 * - **the DEFPOINTS points are the record's own, in its own order** — the
 *   rule the 124 linear blocks keep (13, 14, 10 — 372 of 372), extended.
 * - `Flags 1` 10 on every kind, as on the 124 linear ones (`DWG_DIMENSION_FLAGS1`).
 */
export function dwgDimensionRecord(
  e: DimensionEntityFields,
): { body: DwgWriteDimensionBody; measurement: number; points: XY[] } | null {
  switch (e.dimType) {
    case "linear": {
      // ⚠ 124 of 124: the 10-point is on the line AND on the second extension line.
      const p10 = e.axis === "vertical" ? { x: e.linePoint.x, y: e.origin2.y } : { x: e.origin2.x, y: e.linePoint.y };
      return {
        body: {
          type: DWG_TYPE_DIMENSION_LINEAR,
          p13: at3(e.origin1),
          p14: at3(e.origin2),
          p10: at3(p10),
          extensionRotation: 0,
          rotation: e.axis === "vertical" ? Math.PI / 2 : 0,
        },
        measurement: e.measurement,
        points: [e.origin1, e.origin2, p10],
      };
    }
    case "aligned": {
      const base = linearBaseline(e);
      if (!base) return null;
      return {
        body: { type: DWG_TYPE_DIMENSION_ALIGNED, p13: at3(e.origin1), p14: at3(e.origin2), p10: at3(base.p2), extensionRotation: 0 },
        measurement: e.measurement,
        points: [e.origin1, e.origin2, base.p2],
      };
    }
    case "angular": {
      const v = e.vertex;
      const legs = angularLegsCcw(e);
      if (!v || !legs) return null;
      /**
       * ⚠⚠ **13 → 14 COUNTER-CLOCKWISE, from where Draft's sweep starts** —
       * not pick order, since 2026-10-02 (by ruling). A clockwise pick in
       * pick order reads as its REFLEX to any reader that measures 13 → 14
       * counter-clockwise, as ezdxf does; see `angularLegsCcw`, which the DXF
       * writer shares. Unwitnessed by the reference application either way.
       */
      return {
        body: { type: DWG_TYPE_DIMENSION_ANGULAR_3PT, p10: at3(e.linePoint), p13: at3(legs.first), p14: at3(legs.second), p15: at3(v) },
        measurement: e.measurement,
        points: [e.linePoint, legs.first, legs.second, v],
      };
    }
    case "radial": {
      const ray = radialRayEnds(e);
      if (!ray) return null;
      return {
        body: { type: DWG_TYPE_DIMENSION_RADIUS, p10: at3(ray.center), p15: at3(ray.near), leaderLength: 0 },
        measurement: e.measurement,
        points: [ray.center, ray.near],
      };
    }
    case "diameter": {
      const ray = radialRayEnds(e);
      if (!ray) return null;
      return {
        body: { type: DWG_TYPE_DIMENSION_DIAMETER, p15: at3(ray.near), p10: at3(ray.far), leaderLength: 0 },
        measurement: e.measurement,
        points: [ray.near, ray.far],
      };
    }
    case "ordinate":
      return {
        body: {
          type: DWG_TYPE_DIMENSION_ORDINATE,
          p10: at3(e.origin2),
          p13: at3(e.origin1),
          p14: at3(e.linePoint),
          // ⚠ §20.4.23: bit 0 is the 70-group's 64 — an X-type ordinate. Draft's
          // `horizontal`, and an ordinate with no axis, measures X.
          flags2: e.axis === "vertical" ? 0 : 1,
        },
        measurement: Math.abs(e.measurement),
        points: [e.origin2, e.origin1, e.linePoint],
      };
    default:
      return null;
  }
}
