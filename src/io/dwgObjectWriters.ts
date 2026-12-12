import { DwgBitWriter } from "./convert/dwgBitWriter";
import {
  dwgBitRun,
  writeDwgBitRun,
  writeDwgObjectType,
  type DwgBitRun,
} from "./convert/dwgStringStream";
import { writeDwgTableObject } from "./convert/dwgTableObjects";
import type { DwgWriteHandleRef, DwgWriteTableHead } from "./convert/dwgTableObjects";
import type { DwgWriteEed } from "./convert/dwgEntityWriter";
import { DWG_DIMSTYLE_FIELDS, DWG_TYPE_DIMSTYLE, type DwgDimStyleValue } from "./convert/dwg";
import { writeDwgMaterialFields } from "./dwgMaterial";
import type { MaterialLoss } from "./acadMaterial";
import type { WholeDwgMaterial } from "./dwgExportMaterials";
import { writeDwgCommon, type DwgWriteCommon } from "./convert/dwgEntityWriter";
import {
  writeDwgLayoutBody,
  writeDwgViewportBody,
  type DwgLayoutBody,
  type DwgLayoutRefs,
  type DwgViewportBody,
} from "./dwgLayout";

/**
 * The DWG objects `src/io/convert/` has no writer for, and the one piece of
 * arithmetic an ENTITY writer there cannot do for itself.
 *
 * ## ⛔⛔ WHY THIS FILE EXISTS AT ALL
 *
 * `dwgTableObjects.ts` writes LAYER, STYLE, LTYPE, BLOCK_HEADER and four of the
 * **nine** table control objects. `dwgEntityWriter*.ts` writes nine entity
 * records. Between them they cannot produce a drawing, because a drawing is not
 * a pile of entities: §9's header names **nine** control objects and **nine**
 * dictionaries, every entity is owned by a BLOCK_HEADER whose definition is
 * bracketed by a BLOCK and an ENDBLK, and the Named Object Dictionary is the
 * root everything else hangs from.
 *
 * ⚠⚠ **NOTHING IN `src/io/convert/` IS EDITED BY THIS FILE, AND THAT IS A
 * CONSTRAINT RATHER THAN A DESIGN.** Four private helpers there — the EED
 * writer, the table head, the leading references and the `runOf` wrapper — are
 * re-implemented below because they are not exported and that directory is
 * closed. `dwgTableObjects.ts` already carries one such duplicate and says why;
 * this is the second, and the same remedy applies: **each copy is tested against
 * real files' own bytes rather than against the other copy**, so the two cannot
 * agree with each other and be wrong together.
 *
 * ## The oracle
 *
 * Every record below is re-encoded from a real object and compared
 * **bit for bit** — `dwgObjectWriters.test.ts`, against `draft-fixtures/dwg-export-objects-real.json`.
 * A round trip through Draft's own reader would pass for a writer that emits a
 * legal spelling no real file uses.
 */

/* ------------------------------------------------------------------ *
 * §20.3's type codes the convert directory does not name
 * ------------------------------------------------------------------ */

/** §20.4.5's BLOCK — the entity that opens a block definition. */
export const DWG_TYPE_BLOCK = 0x04;
/** §20.4.6's ENDBLK — the entity that closes one. */
export const DWG_TYPE_ENDBLK = 0x05;
/** §20.4.44's DICTIONARY. */
export const DWG_TYPE_DICTIONARY = 0x2a;
/** §20.4.59's VIEW CONTROL. */
export const DWG_TYPE_VIEW_CONTROL = 0x3c;
/** §20.4.61's UCS CONTROL. */
export const DWG_TYPE_UCS_CONTROL = 0x3e;
/** §20.4.63's VPORT CONTROL. */
export const DWG_TYPE_VPORT_CONTROL = 0x40;
/** §20.4.66's APPID CONTROL. */
export const DWG_TYPE_APPID_CONTROL = 0x42;
/** §20.4.67's APPID. */
export const DWG_TYPE_APPID = 0x43;
/** §20.4.68's DIMSTYLE CONTROL. */
export const DWG_TYPE_DIMSTYLE_CONTROL = 0x44;
/** §20.4.85's ACDBPLACEHOLDER. */
export const DWG_TYPE_PLACEHOLDER = 0x50;
/** XRECORD — §20.3's fixed type 0x4F. */
export const DWG_TYPE_XRECORD = 0x4f;

/**
 * Every control object's type code, so a caller cannot invent a tenth table.
 *
 * ⚠ §20.3 also reserves `0x46` (VP ENT HDR CTRL) and `0x48` (GROUP). Neither is
 * a symbol table this writer produces and neither is listed here.
 */
export const DWG_CONTROL_TYPES = [
  0x30, // BLOCK CONTROL
  0x32, // LAYER CONTROL
  0x34, // STYLE CONTROL
  0x38, // LTYPE CONTROL
  DWG_TYPE_VIEW_CONTROL,
  DWG_TYPE_UCS_CONTROL,
  DWG_TYPE_VPORT_CONTROL,
  DWG_TYPE_APPID_CONTROL,
  DWG_TYPE_DIMSTYLE_CONTROL,
] as const;

/* ------------------------------------------------------------------ *
 * The four private helpers `dwgTableObjects.ts` does not export
 * ------------------------------------------------------------------ */

/**
 * §28's EED, written until a length of zero terminates it.
 *
 * ⚠ The third copy of six lines. See this file's header for why, and
 * `dwgTableObjects.ts`'s `writeEed` for the first restatement of the same note.
 */
function writeEed(w: DwgBitWriter, eed: readonly DwgWriteEed[]): void {
  for (const block of eed) {
    if (block.data.length === 0) {
      throw new Error("an EED block with no data would terminate the EED list");
    }
    w.bs(block.data.length);
    w.handle(block.appHandleCode, block.appHandle);
    for (const byte of block.data) w.rc(byte);
  }
  w.bs(0);
}

/** The four fields every non-entity object carries between its type and its own. */
function writeObjectHead(w: DwgBitWriter, head: DwgWriteTableHead, r2013Plus: boolean): void {
  w.handle(0, head.handle);
  writeEed(w, head.eed);
  w.bl(head.reactors);
  w.b(head.xdicMissing ? 1 : 0);
  if (r2013Plus) w.b(head.r2013Bit ? 1 : 0);
}

/** One §2.13 reference, with the code the caller chose rather than a derived one. */
function writeRef(w: DwgBitWriter, ref: DwgWriteHandleRef): void {
  w.handle(ref.code, ref.value);
}

/** What a record writer produces before the object frame closes over it. */
function runOf(write: (w: DwgBitWriter) => void): DwgBitRun {
  const w = new DwgBitWriter();
  write(w);
  return dwgBitRun(w);
}

/** The references every non-entity object opens its handle stream with. */
function writeLeadingRefs(
  w: DwgBitWriter,
  refs: DwgWriteObjectRefs,
  head: DwgWriteTableHead,
): void {
  writeRef(w, refs.owner);
  if (refs.reactorRefs.length !== head.reactors) {
    throw new Error(
      `the object declares ${head.reactors} reactors and supplies ${refs.reactorRefs.length} handles`,
    );
  }
  for (const ref of refs.reactorRefs) writeRef(w, ref);
  if ((refs.xdic !== null) === head.xdicMissing) {
    throw new Error(
      refs.xdic === null
        ? "the XDictionary flag says a handle is stored and none was supplied"
        : "the XDictionary flag says no handle is stored and one was supplied",
    );
  }
  if (refs.xdic !== null) writeRef(w, refs.xdic);
}

/** Handle-stream references every non-entity object begins with. */
export interface DwgWriteObjectRefs {
  /** The owning object — a control object's table, a dictionary's parent. */
  owner: DwgWriteHandleRef;
  /** ⚠ `head.reactors` of them. */
  reactorRefs: readonly DwgWriteHandleRef[];
  /** ⚠ Present exactly when `head.xdicMissing` is false. Hard owner, code 3. */
  xdic: DwgWriteHandleRef | null;
}

/* ------------------------------------------------------------------ *
 * Control objects — the five tables `dwgTableObjects.ts` refuses
 * ------------------------------------------------------------------ */

/** §20.4.59/61/63/66/68's control object, in the shape a writer needs. */
export interface DwgWriteControl extends DwgWriteObjectRefs {
  head: DwgWriteTableHead;
  /** One of {@link DWG_CONTROL_TYPES}. */
  type: number;
  /** §20.4.51's `Numentries`. ⚠ Must equal `entries.length`. */
  numEntries: number;
  /** The table's records, soft owner (code 2). */
  entries: readonly DwgWriteHandleRef[];
  /**
   * ⛔⛔ **DIMSTYLE CONTROL ONLY, AND §20.4.67 DOES NOT LIST IT.**
   *
   * The paragraph gives DIMSTYLE CONTROL the same three lines as APPID CONTROL
   * — a `BL` count and then the entries. **Every DIMSTYLE CONTROL measured has
   * an `RC` after the count and that many extra HARD POINTERS after the
   * entries**: 21 of 21 drawings, all three versions, the count 4 in twenty of
   * them and 1 in the twenty-first. So it is neither absent nor a constant.
   *
   * ⚠ **What they point AT is not established.** In one drawing they are the
   * four DIMSTYLE records again, by handle order, where the entries list the
   * same four in a different order; in a nine-entry table only four appear.
   * They are carried as supplied and **a fresh table writes none**, which is
   * self-consistent because the count is explicit — and is a CHOICE no measured
   * file corroborates, because no measured file has an empty one.
   *
   * ⛔ Must be empty for every control type but DIMSTYLE's.
   */
  moreHandles?: readonly DwgWriteHandleRef[];
}

/**
 * Writes one of the five control objects `writeDwgTableControl` refuses —
 * §20.4.59, §20.4.61, §20.4.63, §20.4.66, §20.4.68.
 *
 * ⚠⚠ **THE SHAPE IS THE SAME ONE `dwgTableObjects.ts` MEASURED ON THE OTHER
 * FOUR, AND THAT SAMENESS IS A MEASUREMENT RATHER THAN AN ANALOGY.** The
 * re-encoding test puts a real VIEW, UCS, VPORT, APPID and DIMSTYLE control
 * through this function and compares the bits; the one thing that differs
 * between tables — BLOCK CONTROL's and LINETYPE CONTROL's two hard-owner
 * references **outside** the entry count — belongs to those two types and is
 * refused here rather than being offered as an option nothing tests.
 *
 * ⛔ A control object has **no string stream at all**. An empty `TV` list would
 * write the present flag SET; `writeDwgStringStream` writes it clear.
 */
export function writeDwgControl(control: DwgWriteControl, r2013Plus: boolean): Uint8Array {
  if (!(DWG_CONTROL_TYPES as readonly number[]).includes(control.type)) {
    throw new Error(`0x${control.type.toString(16)} is not a symbol table control object`);
  }
  if (control.type === 0x30 || control.type === 0x38) {
    throw new Error(
      "BLOCK CONTROL and LINETYPE CONTROL own two handles outside their entry count; " +
        "writeDwgTableControl is the writer that carries them",
    );
  }
  if (control.entries.length !== control.numEntries) {
    throw new Error(
      `the control declares ${control.numEntries} entries and supplies ${control.entries.length} handles`,
    );
  }
  const more = control.moreHandles ?? [];
  if (control.type !== DWG_TYPE_DIMSTYLE_CONTROL && more.length > 0) {
    throw new Error(
      `only DIMSTYLE CONTROL carries handles after its entries; 0x${control.type.toString(16)} does not`,
    );
  }
  if (more.length > 0xff) {
    // ⚠ The count is an `RC`. 256 of them would be written as 0 and read as none.
    throw new Error(`a DIMSTYLE CONTROL with ${more.length} extra handles cannot state its count`);
  }
  const data = runOf((w) => {
    writeObjectHead(w, control.head, r2013Plus);
    w.bl(control.numEntries);
    if (control.type === DWG_TYPE_DIMSTYLE_CONTROL) w.rc(more.length);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, control, control.head);
    for (const ref of control.entries) writeRef(w, ref);
    for (const ref of more) writeRef(w, ref);
  });
  return writeDwgTableObject({ type: control.type, data, strings: [], handles });
}

/* ------------------------------------------------------------------ *
 * APPID
 * ------------------------------------------------------------------ */

/** §20.4.67's APPID — a registered application name. */
export interface DwgWriteAppId extends DwgWriteObjectRefs {
  head: DwgWriteTableHead;
  /** Group 2. ⚠ `ACAD` is the one every drawing has. */
  name: string;
  /** See `DwgWriteLayer.xrefIndexRaw` — the `BS` spelling, 0 or 256. */
  xrefIndexRaw: number;
  /**
   * §20.4.66's *"Unknown"* `RC`, group 71.
   *
   * ⚠ Carried rather than defaulted. It is 0 on every APPID measured, and a
   * writer that hardcoded 0 would be right about those and silent about the
   * day one is not.
   */
  unknownRc: number;
  /** Hard pointer. The APPID's only reference beyond the control and xdic. */
  xrefBlock: DwgWriteHandleRef;
}

/**
 * Writes one APPID — §20.4.66.
 *
 * ## ⛔⛔ TWO OF THE PARAGRAPH'S FIVE FIELDS ARE NOT IN THE FILES
 *
 * §20.4.66 lists `Entry name TV`, `64-flag B`, `xrefindex+1 BS`, `Xdep B` and
 * `Unknown RC` — one bit, two bits, one bit and eight, or **twelve** bits in the
 * data stream. Measured between the head and the string stream on **209 APPIDs
 * across 21 drawings and all three versions, the field is TEN bits wide and its
 * value is `1000000000` every single time.** Writing the twelve puts the string
 * stream two bits late and the name comes back as mojibake.
 *
 * ⚠⚠ **The WIDTH is measured; the SPLIT is a reading.** Ten bits is `BS` plus
 * `RC`, which is what this writes — and because every real APPID's ten bits are
 * zero, no file here can distinguish that from any other pair summing to ten.
 * **What displaces the string stream is the width, and the width is settled.**
 * `dwgTableObjects.ts` writes LAYER's `Xdep` bit and reproduces 848 layers, so
 * the missing bit is APPID's alone and not a rule about R2007+.
 */
export function writeDwgAppId(appId: DwgWriteAppId, r2013Plus: boolean): Uint8Array {
  const data = runOf((w) => {
    writeObjectHead(w, appId.head, r2013Plus);
    w.bs(appId.xrefIndexRaw);
    w.rc(appId.unknownRc);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, appId, appId.head);
    writeRef(w, appId.xrefBlock);
  });
  return writeDwgTableObject({
    type: DWG_TYPE_APPID,
    data,
    strings: [appId.name],
    handles,
  });
}

/* ------------------------------------------------------------------ *
 * DIMSTYLE
 * ------------------------------------------------------------------ */

/** §20.4.68's DIMSTYLE — a dimension style table record. */
export interface DwgWriteDimStyle extends DwgWriteObjectRefs {
  head: DwgWriteTableHead;
  /** Group 2. */
  name: string;
  /** `xrefindex+1` as stored — see `DwgWriteLayer.xrefIndexRaw`. 0 on 94 of 94. */
  xrefIndexRaw: number;
  /**
   * Every one of {@link DWG_DIMSTYLE_FIELDS}' variables, by name.
   *
   * ⛔ All of them and no others — a DIMSTYLE has no optional fields, so a
   * missing one would shift every field after it and an extra one would be a
   * variable nothing writes. {@link writeDwgDimStyle} refuses both.
   */
  values: Readonly<Record<string, DwgDimStyleValue>>;
  /** Groups 3 and 4 and the R2010+ sub-unit suffixes — the four `TV`s after the name. */
  post: string;
  altPost: string;
  altMzs: string;
  mzs: string;
  /** Hard pointers, code 5 — 94 of 94 for each of the nine, null or not. */
  xrefBlock: DwgWriteHandleRef;
  DIMTXSTY: DwgWriteHandleRef;
  DIMLDRBLK: DwgWriteHandleRef;
  DIMBLK: DwgWriteHandleRef;
  DIMBLK1: DwgWriteHandleRef;
  DIMBLK2: DwgWriteHandleRef;
  DIMLTYPE: DwgWriteHandleRef;
  DIMLTEX1: DwgWriteHandleRef;
  DIMLTEX2: DwgWriteHandleRef;
}

/**
 * Writes one DIMSTYLE — §20.4.68, R2010 and later.
 *
 * ## ⛔⛔ THE SHAPE IS {@link DWG_DIMSTYLE_FIELDS}, AND THE READER USES THE SAME LIST
 *
 * One list, so the reader and the writer cannot disagree about the ORDER —
 * and therefore a shared list is NOT evidence that the order is right. That
 * evidence is elsewhere and is not Draft's: all 94 real DIMSTYLEs re-encode
 * through this function bit for bit, and their decoded values agree with the
 * three DXF twins' DIMSTYLE records — `dwgDimStyle.test.ts`.
 *
 * ⚠ The head is the one every table record has; after it, `xrefindex+1` and
 * then the variables — **no `Xdep` bit**, which §20.4.68 lists and 0 of the
 * 94 carry (see `DWG_DIMSTYLE_FIELDS`).
 *
 * ⚠ Five strings, in this order: the name, `DIMPOST`, `DIMAPOST`, `DIMALTMZS`,
 * `DIMMZS` — 94 of 94. A `CMC` whose flags announce a colour or book name
 * would add strings nothing here has measured, so one is refused, the rule
 * `writeDwgLayer` applies.
 */
export function writeDwgDimStyle(style: DwgWriteDimStyle, r2013Plus: boolean): Uint8Array {
  const names = new Set(DWG_DIMSTYLE_FIELDS.map(([name]) => name));
  for (const key of Object.keys(style.values)) {
    if (!names.has(key)) throw new Error(`${key} is not one of the DIMSTYLE record's variables`);
  }
  for (const [name, kind] of DWG_DIMSTYLE_FIELDS) {
    const value = style.values[name];
    if (value === undefined) throw new Error(`the DIMSTYLE ${style.name} has no ${name}; every variable is stored`);
    if (kind === "CMC") {
      if (typeof value !== "object") throw new Error(`${name} is a CMC color, not ${value}`);
      if (value.flags !== 0) {
        throw new Error(`${name}'s color byte ${value.flags} adds names to the string stream that nothing here has measured`);
      }
    } else if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`${name} is a ${kind}, not ${JSON.stringify(value)}`);
    } else if (kind === "B" && value !== 0 && value !== 1) {
      throw new Error(`${name} is one bit; ${value} would be written as ${value & 1}`);
    } else if (kind === "BS" && (!Number.isInteger(value) || value < -0x8000 || value > 0xffff)) {
      throw new Error(`${name} is a bit short; ${value} does not fit`);
    }
  }
  const data = runOf((w) => {
    writeObjectHead(w, style.head, r2013Plus);
    w.bs(style.xrefIndexRaw);
    for (const [name, kind] of DWG_DIMSTYLE_FIELDS) {
      const value = style.values[name]!;
      if (kind === "CMC") {
        const cmc = value as { index: number; rgb: number; flags: number };
        w.bs(cmc.index);
        w.bl(cmc.rgb);
        w.rc(cmc.flags);
      } else if (kind === "BD") w.bd(value as number);
      else if (kind === "BS") w.bs(value as number);
      else w.b(value as number);
    }
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, style, style.head);
    for (const ref of [
      style.xrefBlock,
      style.DIMTXSTY,
      style.DIMLDRBLK,
      style.DIMBLK,
      style.DIMBLK1,
      style.DIMBLK2,
      style.DIMLTYPE,
      style.DIMLTEX1,
      style.DIMLTEX2,
    ]) {
      writeRef(w, ref);
    }
  });
  return writeDwgTableObject({
    type: DWG_TYPE_DIMSTYLE,
    data,
    strings: [style.name, style.post, style.altPost, style.altMzs, style.mzs],
    handles,
  });
}

/* ------------------------------------------------------------------ *
 * DICTIONARY
 * ------------------------------------------------------------------ */

/** §20.4.44's DICTIONARY — one named entry. */
export interface DwgWriteDictionaryEntry {
  /** The entry's name. ⚠ A `TV`, so it lands in the STRING stream. */
  name: string;
  /** The object it names. ⚠ In the HANDLE stream, paired by INDEX. */
  ref: DwgWriteHandleRef;
}

/** §20.4.44's DICTIONARY. */
export interface DwgWriteDictionary extends DwgWriteObjectRefs {
  head: DwgWriteTableHead;
  /** Group 281's cloning flag. ⚠ A `BS`. */
  cloning: number;
  /** Group 280's hard-owner flag. ⚠ A raw byte. */
  hardOwner: number;
  /**
   * The entries, in file order.
   *
   * ⚠⚠ **The names and the handles are in DIFFERENT STREAMS and pair by
   * INDEX** — `readDwgDictionary` says so and says what a reader taking both
   * from one stream gets. A writer has the same trap the other way round:
   * emitting the handles in a different order from the names produces a
   * dictionary in which every entry names the wrong object and every name and
   * every handle is individually valid.
   */
  entries: readonly DwgWriteDictionaryEntry[];
}

/**
 * Writes one DICTIONARY — §20.4.44.
 *
 * ⛔⛔ **AN EMPTY DICTIONARY HAS NO STRING STREAM AND THAT IS NOT AN ACCIDENT.**
 * `readDwgDictionary` reads the item count *before* the strings precisely so an
 * empty one decodes — 608 of one drawing's 3,357 are empty. `writeDwgStringStream`
 * writes the present flag clear for an empty list, which is the same shape, so
 * this needs no special case; it is recorded because the symmetry is the reason
 * there is none.
 */
export function writeDwgDictionary(dict: DwgWriteDictionary, r2013Plus: boolean): Uint8Array {
  const data = runOf((w) => {
    writeObjectHead(w, dict.head, r2013Plus);
    w.bl(dict.entries.length);
    w.bs(dict.cloning);
    w.rc(dict.hardOwner);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, dict, dict.head);
    for (const entry of dict.entries) writeRef(w, entry.ref);
  });
  return writeDwgTableObject({
    type: DWG_TYPE_DICTIONARY,
    data,
    strings: dict.entries.map((e) => e.name),
    handles,
  });
}

/* ------------------------------------------------------------------ *
 * ACDBPLACEHOLDER
 * ------------------------------------------------------------------ */

/**
 * §20.4.85's ACDBPLACEHOLDER — **the object with no fields of its own**.
 *
 * ⚠ It exists because §20.4.54's plot style reference has to point at
 * something: *"by default points to PLACEHOLDER with handle 0x0f"*. Every
 * drawing measured has exactly one and every layer that has not been given a
 * named plot style points at it.
 */
export interface DwgWritePlaceholder extends DwgWriteObjectRefs {
  head: DwgWriteTableHead;
}

/** Writes one ACDBPLACEHOLDER — head and references, and nothing between them. */
export function writeDwgPlaceholder(
  placeholder: DwgWritePlaceholder,
  r2013Plus: boolean,
): Uint8Array {
  const data = runOf((w) => writeObjectHead(w, placeholder.head, r2013Plus));
  const handles = runOf((w) => writeLeadingRefs(w, placeholder, placeholder.head));
  return writeDwgTableObject({ type: DWG_TYPE_PLACEHOLDER, data, strings: [], handles });
}

/* ------------------------------------------------------------------ *
 * XRECORD
 * ------------------------------------------------------------------ */

/** One XRECORD item: a DXF group code and a 16-bit integer value. */
export interface DwgWriteXRecordShort {
  /** ⚠ A code whose value DXF stores as a 16-bit integer — see {@link writeDwgXRecord}. */
  code: number;
  value: number;
}

/** The XRECORD, narrowed to the one kind of item this writer produces. */
export interface DwgWriteXRecord extends DwgWriteObjectRefs {
  head: DwgWriteTableHead;
  /** Group 280's cloning flag. ⚠ A `BS`, after the data bytes. */
  cloning: number;
  items: readonly DwgWriteXRecordShort[];
}

/**
 * The DXF group-code ranges whose value is a 16-bit integer (DXF reference,
 * *"Group code value types"*): 60–79, 170–179, 270–289, 370–389, 400–409 and
 * 1060–1070.
 */
const XRECORD_SHORT_CODES: readonly (readonly [number, number])[] = [
  [60, 79],
  [170, 179],
  [270, 289],
  [370, 389],
  [400, 409],
  [1060, 1070],
];

/**
 * Writes one XRECORD (type 0x4F) whose items are all 16-bit integers.
 *
 * The data stream is `BL` *Numdatabytes*, then that many bytes — each item an
 * `RS` group code and its value, little-endian — then the `BS` cloning flag.
 * The items are raw bytes, not `TV`s, so the string stream is empty.
 *
 * ⚠⚠ **NARROW ON PURPOSE.** A real, a string or a handle item is spelled
 * differently inside the data bytes, and the only XRECORDs this writer has a
 * reason to produce — the `*TILE` records in a textured MATERIAL's extension
 * dictionary (`dwgExportMaterials.ts`) — hold two shorts each. Anything else is
 * REFUSED rather than written in a spelling no test has held against a file.
 *
 * ⚠ Re-encoded bit for bit from the real files' own TILE records — 4 in the
 * library drawing, 18 in each re-save (`dwgExportMaterials.test.ts`).
 */
export function writeDwgXRecord(record: DwgWriteXRecord, r2013Plus: boolean): Uint8Array {
  const bytes: number[] = [];
  for (const { code, value } of record.items) {
    if (!XRECORD_SHORT_CODES.some(([lo, hi]) => code >= lo && code <= hi)) {
      throw new Error(`XRECORD group ${code} does not hold a 16-bit integer; only those are written`);
    }
    if (!Number.isInteger(value) || value < -0x8000 || value > 0xffff) {
      throw new Error(`XRECORD group ${code}'s value ${value} is not a 16-bit integer`);
    }
    bytes.push(code & 0xff, code >>> 8, value & 0xff, (value >>> 8) & 0xff);
  }
  const data = runOf((w) => {
    writeObjectHead(w, record.head, r2013Plus);
    w.bl(bytes.length);
    for (const b of bytes) w.rc(b);
    w.bs(record.cloning);
  });
  const handles = runOf((w) => writeLeadingRefs(w, record, record.head));
  return writeDwgTableObject({ type: DWG_TYPE_XRECORD, data, strings: [], handles });
}

/* ------------------------------------------------------------------ *
 * MATERIAL
 * ------------------------------------------------------------------ */

/** One MATERIAL object — a class object, so its type is the drawing's class number. */
export interface DwgWriteMaterial extends DwgWriteObjectRefs {
  head: DwgWriteTableHead;
  /** The class number the drawing's `AcDb:Classes` gives `MATERIAL` — 500 or more. */
  type: number;
  /**
   * ⛔⛔ **A `WholeDwgMaterial`, not an `AcadMaterial`.** Only
   * `wholeDwgMaterial` in `dwgExportMaterials.ts` makes one, and it makes one
   * only for a material this writer can put in a DWG ENTIRE — so a half-written
   * material is not a value this function can be handed.
   */
  material: WholeDwgMaterial;
}

/**
 * Writes one MATERIAL — the class object `dwgMaterial.ts` measures.
 *
 * The data stream is the object head and `writeDwgMaterialFields`' body; the
 * string stream its strings; the handle stream the owner (the `ACAD_MATERIAL`
 * dictionary), its reactors and its extension dictionary.
 *
 * ⛔ **Throws if the body reports a loss.** Unreachable through a
 * `WholeDwgMaterial` — a loss is exactly what stops one being made — so a
 * throw here is a defect in the gate, and a file with a half-written material
 * in it is the thing it refuses to produce.
 */
export function writeDwgMaterial(material: DwgWriteMaterial, r2013Plus: boolean): Uint8Array {
  if (material.type < 500) {
    throw new Error(`MATERIAL is a class object; type ${material.type} is not a class number`);
  }
  const losses = new Set<MaterialLoss>();
  let strings: string[] = [];
  const data = runOf((w) => {
    writeObjectHead(w, material.head, r2013Plus);
    strings = writeDwgMaterialFields(w, material.material, losses);
  });
  if (losses.size) {
    throw new Error(`a whole material reported ${[...losses].join(", ")} — the gate let a half material through`);
  }
  const handles = runOf((w) => writeLeadingRefs(w, material, material.head));
  return writeDwgTableObject({ type: material.type, data, strings, handles });
}

/* ------------------------------------------------------------------ *
 * LAYOUT
 * ------------------------------------------------------------------ */

/** §20.3's FIXED code for LAYOUT from R2004 on — never a class number. */
export const DWG_TYPE_LAYOUT = 0x52;

/** One LAYOUT — §20.4.84, every field. See `dwgLayout.ts`. */
export interface DwgWriteLayout extends DwgWriteObjectRefs {
  /**
   * ⚠ `head.r2013Bit` is the data-storage bit, which is set exactly when the
   * data storage section holds a record for this handle — `dwgLayout.ts`.
   */
  head: DwgWriteTableHead;
  body: DwgLayoutBody;
  refs: DwgLayoutRefs;
}

/**
 * Writes one LAYOUT. ⚠ **A FIXED type, `0x52`, with no class row** — the
 * reference application's four re-saves of Draft's DWGs register no `LAYOUT`
 * class and number their LAYOUTs `0x52`, and so do the library drawings that do
 * register one.
 */
export function writeDwgLayout(layout: DwgWriteLayout, r2013Plus: boolean): Uint8Array {
  let strings: string[] = [];
  const data = runOf((w) => {
    writeObjectHead(w, layout.head, r2013Plus);
    strings = writeDwgLayoutBody(w, layout.body, layout.refs.viewports.length);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, layout, layout.head);
    const r = layout.refs;
    for (const each of [r.plotView, r.visualStyle, r.paperSpaceBlock, r.lastActiveViewport, r.baseUcs, r.namedUcs]) {
      writeRef(w, each);
    }
    for (const each of r.viewports) writeRef(w, each);
  });
  return writeDwgTableObject({ type: DWG_TYPE_LAYOUT, data, strings, handles });
}

/** §20.3's code for VIEWPORT. */
export const DWG_TYPE_VIEWPORT = 0x22;

/**
 * Writes one VIEWPORT ENTITY — §20.4.38 — around §20.4.1's common data.
 *
 * ⚠ `handles` is the whole handle stream: §20.4.2's common references and then
 * `dwgViewportTail`'s, which the caller builds with `dwgEntityHandleRun`.
 */
export function writeDwgViewport(common: DwgWriteCommon, body: DwgViewportBody, handles: DwgBitRun): Uint8Array {
  if (common.type !== DWG_TYPE_VIEWPORT) {
    throw new Error(`writeDwgViewport was handed type 0x${common.type.toString(16)}`);
  }
  return dwgAssembleEntity(
    DWG_TYPE_VIEWPORT,
    (w, preamble) => {
      writeDwgCommon(w, { ...common, preamble }, true, true);
      writeDwgViewportBody(w, body);
    },
    [body.styleSheet],
    handles,
  );
}

/* ------------------------------------------------------------------ *
 * The entity frame
 * ------------------------------------------------------------------ */

/**
 * The bits of `run` from `start` onward, as a run of their own.
 *
 * ⚠ Bit by bit, because a run is not a whole number of bytes and `start` is
 * not a multiple of eight — the entity preamble this is used to strip is 26
 * bits wide. A byte-wise copy would lose up to seven bits and displace
 * everything after them.
 */
export function dwgRunFrom(run: DwgBitRun, start: number): DwgBitRun {
  if (start < 0 || start > run.bits) {
    throw new Error(`a run of ${run.bits} bits has no bit ${start}`);
  }
  const w = new DwgBitWriter();
  for (let k = start; k < run.bits; k++) {
    w.b(((run.bytes[k >> 3] ?? 0) >> (7 - (k & 7))) & 1);
  }
  return dwgBitRun(w);
}

/**
 * §20.2's preamble measured with placeholder sizes — `MS 0` then `MC 0`.
 *
 * ⚠ `ms(0)` is 16 bits and `mc(0)` is 8. Both are fixed by the value, not by the
 * writer, which is what makes the strip below exact rather than approximate.
 */
const PLACEHOLDER_PREAMBLE_BITS = 16 + 8;

/**
 * Assembles one ENTITY — §20.2's frame around a `dwgEntityWriter*.ts` record.
 *
 * ## ⛔⛔ THE TWO NUMBERS THOSE WRITERS TAKE AS GIVEN, COMPUTED
 *
 * `DwgWritePreamble` says it plainly: *"a full object writer computes both once
 * the handle stream is written — and that writer does not exist yet"*. This is
 * that writer. `writeDwgLine` and its nine siblings emit the `MS`, the `MC` and
 * the type themselves, so the only way to get at the DATA stream alone is to
 * run one with a preamble of known width and strip it.
 *
 * ▶ `write` is called **twice**: once with `{ sizeBytes: 0, handleStreamBits: 0 }`
 * to measure, and the measured bits are then re-framed by `writeDwgTableObject`,
 * which does the `MS`/`MC` arithmetic in the one place it already lives.
 *
 * ⚠⚠ **THE PAD IS ONES.** `writeDwgObject` pads with zeros and says so; measured
 * across three drawings, **22,323 of 22,928** real entities with a pad have one
 * that is all ones and none has one that is all zeros. `writeDwgTableObject` is
 * the frame that pads with ones — it is named for the tables it was measured on
 * and the rule it carries is the one the real files apply to entities too.
 *
 * ⛔ **The CRC is NOT here.** §20.2 puts two bytes after the object and the `MS`
 * excludes them; whatever assembles `AcDb:AcDbObjects` appends them.
 */
export function dwgAssembleEntity(
  type: number,
  write: (w: DwgBitWriter, preamble: { sizeBytes: number; handleStreamBits: number }) => void,
  strings: readonly string[],
  handles: DwgBitRun,
): Uint8Array {
  const typeProbe = new DwgBitWriter();
  writeDwgObjectType(typeProbe, type);
  const probe = new DwgBitWriter();
  write(probe, { sizeBytes: 0, handleStreamBits: 0 });
  const data = dwgRunFrom(
    dwgBitRun(probe),
    PLACEHOLDER_PREAMBLE_BITS + typeProbe.position,
  );
  return writeDwgTableObject({ type, data, strings, handles });
}

/* ------------------------------------------------------------------ *
 * BLOCK and ENDBLK
 * ------------------------------------------------------------------ */

/**
 * Writes §20.4.5's BLOCK — the entity a block definition opens with.
 *
 * ⚠ Its only field of its own is the definition's NAME, and on R2007+ that is a
 * `TV` in the string stream rather than bits in the data stream. A BLOCK is
 * otherwise nothing but §20.4.1's common entity data.
 *
 * ⚠⚠ **`*Model_Space` and `*Paper_Space` each have one**, which is why a
 * drawing with no blocks at all still contains two of these. `writeDwgBlockHeader`
 * requires the handle (`blockEntity`) and there is no way to omit it.
 */
export function writeDwgBlockEntity(
  writeCommon: (w: DwgBitWriter, preamble: { sizeBytes: number; handleStreamBits: number }) => void,
  name: string,
  handles: DwgBitRun,
): Uint8Array {
  return dwgAssembleEntity(DWG_TYPE_BLOCK, writeCommon, [name], handles);
}

/**
 * Writes §20.4.6's ENDBLK — the entity a block definition closes with.
 *
 * ⚠ **No fields and no strings.** Eleven bytes in every drawing measured, and
 * the eleven are the common entity data alone.
 */
export function writeDwgEndBlkEntity(
  writeCommon: (w: DwgBitWriter, preamble: { sizeBytes: number; handleStreamBits: number }) => void,
  handles: DwgBitRun,
): Uint8Array {
  return dwgAssembleEntity(DWG_TYPE_ENDBLK, writeCommon, [], handles);
}

/* ------------------------------------------------------------------ *
 * The objects section
 * ------------------------------------------------------------------ */

/**
 * The four bytes `AcDb:AcDbObjects` opens with, before the first object.
 *
 * ⚠⚠ **`ca 0d 00 00`, identical in 21 of 21 drawings** — AC1024, AC1027 and
 * AC1032 alike, from a 91 KB block to a 7 MB plan. Nothing in the specification
 * this was written from names it and **nothing here knows what it means**; the
 * object map's first offset is 4 in all 21, so the prologue is exactly this
 * wide. It is written because every real file has it.
 */
export const DWG_OBJECTS_SECTION_PROLOGUE: Uint8Array = new Uint8Array([0xca, 0x0d, 0x00, 0x00]);

/** Concatenates byte runs. */
export function dwgJoin(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Appends a run of bits to a writer. ⚠ Re-exported so callers need one import. */
export { writeDwgBitRun, dwgBitRun };
