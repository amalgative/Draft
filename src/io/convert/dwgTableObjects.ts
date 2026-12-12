/**
 * DWG's SYMBOL TABLES, WRITTEN — §20.4.51 to §20.4.58's four control objects and
 * their four record types.
 *
 * ⚠⚠ **This is what stands between "Draft can assemble a DWG container" and
 * "Draft can save a drawing".** An entity's handle stream points at a LAYER; a
 * block reference points at a BLOCK_HEADER; a text style points at a STYLE.
 * Every entity `dwgEntityWriter.ts` can write would otherwise point at nothing.
 *
 * ## ⛔ THE SECTION NUMBERS ARE NOT THE TYPE CODES, AND BOTH GET QUOTED
 *
 * The published specification numbers these paragraphs **§20.4.51–§20.4.58**
 * and puts the *internal type code* in the heading's parentheses. So
 * `BLOCK CONTROL (48)` is paragraph 20.4.51 and type 0x30, and a note citing
 * "§20.4.48" for BLOCK_CONTROL is quoting the type code as a paragraph. The
 * mapping used here, measured against 21 drawings:
 *
 * | record | paragraph | type |
 * |---|---|---|
 * | BLOCK CONTROL | 20.4.51 | 0x30 (48) |
 * | BLOCK HEADER | 20.4.52 | 0x31 (49) |
 * | LAYER CONTROL | 20.4.53 | 0x32 (50) |
 * | LAYER | 20.4.54 | 0x33 (51) |
 * | SHAPEFILE (STYLE) CONTROL | 20.4.55 | 0x34 (52) |
 * | SHAPEFILE (STYLE) | 20.4.56 | 0x35 (53) |
 * | LINETYPE CONTROL | 20.4.57 | 0x38 (56) |
 * | LTYPE | 20.4.58 | 0x39 (57) |
 *
 * ⚠ 0x36 and 0x37 are not table types — the codes are not contiguous, and a
 * writer that assumed they were would put LTYPE_CONTROL at 0x36.
 *
 * ## ⛔⛔ A TABLE OBJECT IS AN OBJECT, NOT AN ENTITY
 *
 * `writeDwgCommon` writes §20.4.1's entity data — entmode, the `ENC` colour,
 * the linetype scale, the lineweight byte. **None of that exists here.** What a
 * table object carries between its own handle and its own fields is four
 * things and no more, measured on all 1,470 table objects in the corpus:
 *
 * ```
 *   H self (code 0) | EED ... | BL reactors | B xdicMissing | B (R2013+ only)
 * ```
 *
 * ⚠⚠ **The R2013+ bit is real and it is not optional.** AC1024 does not carry
 * it and AC1027/AC1032 do — the same boundary `dwgIsR2013Plus` draws and the
 * same one `readDwgLayer` was corrected to after AC1024's whole layer table
 * came out unreadable. Measured here on **1,470 objects across 21 drawings**:
 * every AC1027/AC1032 object carries it and every one of the 290 that do reads
 * **0**. Getting the gate wrong displaces every field after it.
 *
 * ⚠ The first of the two is the XDictionary-missing flag, and that is not a
 * guess: it correlates with the presence of a code-3 (hard owner) handle in the
 * handle stream on **848 of 848 LAYERs**, both ways, in all three versions.
 *
 * ## ⛔⛔ THE HANDLE STREAM IS PADDED WITH **ONE** BITS
 *
 * ⚠⚠ **Measured, not assumed, and the opposite of what this repository's other
 * writers do.** `writeDwgObject` pads with zeros — correctly, because the
 * entity corpus hands it a handle run that already contains the pad. Dissected
 * afresh here, the bits between the last handle and the object's byte boundary
 * are **`1` in every one of the 1,470 table objects**, in runs of 1 to 7 bits.
 * Padding with zeros would change a byte of most objects in the file.
 *
 * ▶ {@link writeDwgTableObject} therefore appends the pad to the handle run
 * itself and then goes through `writeDwgObject` unchanged, so the `MS`/`MC`
 * arithmetic — the one-byte subtlety that file already carries — has exactly
 * one implementation.
 *
 * ## ⚠⚠ WHERE THE SPECIFICATION AND THE FILES DISAGREE, THE FILES WIN
 *
 * Three of the four record types carry **one bit fewer** between
 * `xrefindex+1` and the next non-bit field than §20.4.52/56/58 list, and the
 * bit that is absent is `Xdep` in each case. Measured:
 *
 * | record | bits the paragraph lists | bits measured | objects |
 * |---|---|---|---|
 * | LAYER | Xdep | **0** — corrected 2026-09-24, see `DwgWriteLayer.values` | 848 |
 * | SHAPEFILE | Xdep, Vertical, shape file | **2** | 82 |
 * | LTYPE | Xdep | **0** | 129 |
 * | BLOCK HEADER | Xdep + 5 | **5** | 319 |
 *
 * ⚠ **BLOCK HEADER's five are identified rather than counted.** Bit 0 is set on
 * 155 records and every one of them is named `*D…` or `*U…` — an anonymous
 * block — while `*Model_Space` and `*Paper_Space` have it clear, so bit 0 is
 * `Anonymous`. Bit 2 is set on exactly the 8 records whose names carry an xref
 * pathname, so bit 2 is `Blkisxref`. That is §20.4.52's order with `Xdep`
 * removed, confirmed from both ends of the run.
 *
 * ⛔ **No claim is made about WHY.** The count is a measurement; "R2007+ dropped
 * Xdep" would be a rationale, and a rationale is not a measurement. What the
 * writer needs is the count, and the count is pinned by 1,378 objects landing
 * exactly on §20.1's string-stream boundary.
 *
 * ## ⚠ What is NOT written here, and why
 *
 * ⛔ **An xref BLOCK_HEADER is refused.** The 8 in the corpus decode into two
 * further shapes, neither of which the other 319 share, and nothing here can
 * tell which is the rule. Draft cannot author one; {@link writeDwgBlockHeader}
 * throws rather than guessing.
 *
 * ⛔ **A LAYER whose `CMC` carries a colour name or book name is refused.** All
 * 848 real layers write the colour byte 0; the two `TV`s that byte would add to
 * the string stream have never been seen and their order is not measured.
 */

import { DwgBitWriter } from "./dwgBitWriter";
import type { DwgWriteEed } from "./dwgEntityWriter";
import {
  dwgBitRun,
  writeDwgBitRun,
  writeDwgObject,
  writeDwgObjectType,
  writeDwgStringStream,
  type DwgBitRun,
  type DwgObjectParts,
} from "./dwgStringStream";

/** §20.4.51's BLOCK CONTROL. ⚠ 48 decimal — the heading's number, not the paragraph's. */
export const DWG_TYPE_BLOCK_CONTROL = 0x30;
/** §20.4.52's BLOCK HEADER. */
export const DWG_TYPE_BLOCK_HEADER = 0x31;
/** §20.4.53's LAYER CONTROL. */
export const DWG_TYPE_LAYER_CONTROL = 0x32;
/** §20.4.54's LAYER. */
export const DWG_TYPE_LAYER = 0x33;
/** §20.4.55's SHAPEFILE CONTROL — the text STYLE table's control object. */
export const DWG_TYPE_STYLE_CONTROL = 0x34;
/** §20.4.56's SHAPEFILE — one text style. */
export const DWG_TYPE_STYLE = 0x35;
/** ⚠ §20.4.57's LINETYPE CONTROL is 0x38, NOT 0x36: the codes skip two. */
export const DWG_TYPE_LTYPE_CONTROL = 0x38;
/** §20.4.58's LTYPE. */
export const DWG_TYPE_LTYPE = 0x39;

/**
 * §2.13's handle reference — a four-bit code and a value.
 *
 * ⚠⚠ **The code is carried, never derived.** A real file writes the same
 * logical reference as code `4` (soft pointer) in one object and as code `8`,
 * `0xa` or `0xc` — the relative forms, *"reference handle minus one"* and the
 * two offset forms — in the next. **Measured: 55 of 82 STYLE records and 54 of
 * 129 LTYPE records reach their control object by a relative code**, so a
 * writer that emitted code 4 everywhere would be legal and would not reproduce
 * a single one of those objects.
 */
export interface DwgWriteHandleRef {
  /** §2.13's four-bit code. 2 soft owner, 3 hard owner, 4 soft pointer, 5 hard pointer. */
  code: number;
  value: number;
}

/**
 * What every table object carries between its type and its own fields.
 *
 * ⚠ This is deliberately NOT `DwgWriteCommon`. An object has no entmode, no
 * `ENC`, no linetype scale and no lineweight; sharing the entity structure
 * would invite a writer to fill those in.
 */
export interface DwgWriteTableHead {
  /** The object's own handle, §2.13 code 0. ⚠ Must match the object map's. */
  handle: number;
  /** §28's blocks, in file order. ⚠ 998 of the corpus's 1,470 table objects carry EED. */
  eed: readonly DwgWriteEed[];
  /**
   * §20.4.51's `Numreactors`.
   *
   * ⛔ **Zero on all 1,470 table objects in the corpus**, so the `BL` spelling
   * is exercised only at 0 and the reactor handles below have never been
   * written by a real file here. `BS` and `BL` differ only at 0 and 256, and 0
   * is precisely where they differ — a writer using `bs()` here would produce
   * identical bytes for every object in the corpus and the wrong bytes at 256.
   */
  reactors: number;
  /** §20.4.51's XDic Missing Flag. ⚠ 1 means NO xdictionary handle is stored. */
  xdicMissing: boolean;
  /**
   * The one bit R2013 and later add after the XDictionary flag.
   *
   * ⚠⚠ **Named for its position rather than its meaning.** §20.4.1 puts a
   * *"Has DS binary data"* bit here for entities and the table paragraphs list
   * nothing at all; the corpus can only see that AC1027 and AC1032 carry one
   * bit that AC1024 does not, and that it is **0 on all 290** objects that have
   * it. Calling it `hasDsBinaryData` would be a claim the files do not make.
   */
  r2013Bit: boolean;
}

/** Handle-stream references every table object begins and may end with. */
interface DwgWriteTableRefs {
  /** The control object, or for a control object the root owner. */
  owner: DwgWriteHandleRef;
  /** ⚠ `head.reactors` of them, and the corpus has none. */
  reactorRefs: readonly DwgWriteHandleRef[];
  /** ⚠ Present exactly when `head.xdicMissing` is false. Hard owner, code 3. */
  xdic: DwgWriteHandleRef | null;
}

/**
 * §20.4.51/53/55/57's control object — the four are one record with one
 * difference, and the difference is what follows the entries.
 */
export interface DwgWriteTableControl extends DwgWriteTableRefs {
  head: DwgWriteTableHead;
  type: number;
  /**
   * The `BL` the paragraph calls `Numentries`.
   *
   * ⛔⛔ **IT IS NOT `entries.length + trailing.length`, AND THE PARAGRAPHS SAY
   * SO IN WORDS.** BLOCK CONTROL: *"Doesn't count \*MODEL_SPACE and
   * \*PAPER_SPACE."* LINETYPE CONTROL: *"Doesn't count BYBLOCK and BYLAYER even
   * though they both have entries."* LAYER CONTROL: *"Counts layer 0, too."*
   *
   * ⚠ Measured on `basement.dwg`, which settles it without reading the words:
   * 127 BLOCK_HEADER objects, `Numentries` **125**, and **128** handles in the
   * stream — 1 null owner + 125 + 2. The linetype control has 11 LTYPEs,
   * `Numentries` **9** and 12 handles. **The arithmetic only closes if the
   * trailing pair is excluded from the count and included in the stream.**
   *
   * ⚠ It is also not `entries.length` in general: `6200-004 GUEST ROOM.dwg`'s
   * layer control declares **563** and owns **563** handles while only 558
   * LAYER objects exist. Five entries point at nothing, and that is the file as
   * it was written. The count is therefore taken from the caller and only
   * checked against the list it is a count OF.
   */
  numEntries: number;
  /** The table's records, soft owner (code 2). ⚠ Must number `numEntries`. */
  entries: readonly DwgWriteHandleRef[];
  /**
   * BLOCK CONTROL's `*Model_Space` and `*Paper_Space`, and LINETYPE CONTROL's
   * `BYLAYER` and `BYBLOCK` — **hard owner (code 3), after the entries, and
   * outside `numEntries`**.
   *
   * ⚠ Empty for LAYER CONTROL and SHAPEFILE CONTROL. 21 of each measured.
   */
  trailing: readonly DwgWriteHandleRef[];
}

/** §20.4.54's LAYER, as a writer needs it. */
export interface DwgWriteLayer extends DwgWriteTableRefs {
  head: DwgWriteTableHead;
  /** Group 2 — the layer's name, and the object's only string. */
  name: string;
  /**
   * §20.4.54's `xrefindex+1`, **as the `BS` spells it**.
   *
   * ⚠ Measured over 848 layers the field takes exactly two values, `0` and
   * `256`, which are `BS`'s two two-bit codes. Both are two bits, so the choice
   * is not a size question — and subtracting one to store `-1` and adding it
   * back would turn 256 into 255 and cost the file its shortest form.
   */
  xrefIndexRaw: number;
  /**
   * §20.4.54's `Values` — frozen 1, on 2, frozen-in-new-viewports 4, locked 8,
   * plot 16, and the lineweight ENUM index in `0x03E0` — one whole `BS`, with
   * the `CMC` directly after it.
   *
   * ⛔⛔ **Until 2026-09-24 this record was modelled as `Xdep` B + `Values` BS +
   * seven unnamed bits**, and every real layer's `Values` then read one bit
   * later than §20.4.54's order, with the colour after it. That model is the
   * same BITS as this one whenever `Values`' low byte has bit 7 set — true of
   * all 848 corpus layers, whose lineweight is `BYLWDEFAULT` (`0x03E0`) — so it
   * re-encoded them byte-for-byte and passed. **It is not the same bits for a
   * layer with its own lineweight**, where the reader built on it misplaced the
   * colour: the hero drawing's yellow layer `2` drew white. There is no
   * `Xdep` bit; the "seven unnamed bits" were `Values`' high byte.
   *
   * ▶ **`DWG_LAYER_LINEWEIGHT_DEFAULT` (`0x03E0`) is what a new layer carries**
   * — the lineweight window every one of the 848 corpus layers shows.
   */
  values: number;
  /** §2.11's `CMC`. ⚠ `flags` must be 0 — see the file header. */
  color: { index: number; rgb: number; flags: number };
  /** Hard pointer. NULL (0) on 356 of 848; a real handle on the rest. */
  xrefBlock: DwgWriteHandleRef;
  /**
   * §20.4.54's group 390.
   *
   * ⚠ *"by default points to PLACEHOLDER with handle 0x0f"* — and the default
   * is a minority: 75 of 848 layers point at `0x0f` and the rest name a named
   * plot style of their own. **A writer that hardcoded the default would be
   * right about the ones nobody had touched.**
   */
  plotStyle: DwgWriteHandleRef;
  /** §20.4.54's group 347, R2007+. */
  material: DwgWriteHandleRef;
  /** §20.4.54's group 6. */
  linetype: DwgWriteHandleRef;
  /**
   * §20.4.54's *"Unknown handle (hard pointer). Always seems to be NULL."*
   *
   * ⛔⛔ **R2013+ ONLY, and that is measured rather than read.** All 290 layers
   * in AC1027 and AC1032 carry five trailing hard pointers of which the last is
   * NULL on every one; all 558 in AC1024 carry **four**, and the fourth is a
   * real linetype handle rather than a null. So the field that R2010 lacks is
   * this one and not the material — which is the opposite of what §20.4.54's
   * *"R2007+"* marker on the material would suggest. Pass `null` for R2010.
   */
  unknownRef: DwgWriteHandleRef | null;
}

/**
 * `Values`' lineweight window reading 31 — `BYLWDEFAULT` — which every one of
 * the 848 corpus layers carries, and which Draft writes on every layer because
 * it writes no layer lineweight (`dwgExport` notes `layerLineweight` instead).
 */
export const DWG_LAYER_LINEWEIGHT_DEFAULT = 0x03e0;

/** §20.4.56's SHAPEFILE — one text style. */
export interface DwgWriteStyle extends DwgWriteTableRefs {
  head: DwgWriteTableHead;
  /** Group 2. */
  name: string;
  /** See {@link DwgWriteLayer.xrefIndexRaw}. ⚠ 0 or 256 on all 82. */
  xrefIndexRaw: number;
  /** Group 1's 1 bit. */
  vertical: boolean;
  /** Group 1's 4 bit — *"if a shape file rather than a font"*. */
  shapeFile: boolean;
  /** Group 40. */
  fixedHeight: number;
  /** Group 41. */
  widthFactor: number;
  /** Group 50, RADIANS. */
  obliqueAngle: number;
  /** Group 71. ⚠ A raw byte — *"not bit-pair coded"*. */
  generation: number;
  /** Group 42. */
  lastHeight: number;
  /** Group 3 — `txt`, `swissel.ttf`, `ltypeshp.shx`. */
  fontName: string;
  /** Group 4. ⚠ Empty on all 82 in the corpus. */
  bigFontName: string;
  /** Hard pointer. The style's only reference beyond the control and xdic. */
  xrefBlock: DwgWriteHandleRef;
}

/** One repetition of §20.4.58's 49…74 data. */
export interface DwgWriteLtypeDash {
  /** Group 49. */
  length: number;
  /** Group 75. */
  complexShapecode: number;
  /** Group 44. ⚠ `RD`, not `BD` — a raw double even when it is 0. */
  xOffset: number;
  /** Group 45. */
  yOffset: number;
  /** Group 46. */
  scale: number;
  /** Group 50. */
  rotation: number;
  /** Group 74, bit coded. ⚠ 2 means `complexShapecode` is a shape index. */
  shapeFlag: number;
}

/** §20.4.58's LTYPE. */
export interface DwgWriteLtype extends DwgWriteTableRefs {
  head: DwgWriteTableHead;
  /** Group 2. */
  name: string;
  /** Group 3. ⚠ A string, and therefore in the string stream — not inline. */
  description: string;
  /** See {@link DwgWriteLayer.xrefIndexRaw}. */
  xrefIndexRaw: number;
  /** Group 40. */
  patternLength: number;
  /** Group 72. ⚠ *"Always 'A'"* — 65 on all 129 measured. */
  alignment: number;
  dashes: readonly DwgWriteLtypeDash[];
  /**
   * §20.4.58's R2007+ strings area — **512 bytes, or nothing**.
   *
   * ⛔⛔ **The rule is a property of the DASHES, not of this field.** The area
   * is written *"if the 0x02 bit is set on any ShapeFlag value above.
   * Otherwise no data is present."* Measured: **5 of 129** LTYPEs carry it, and
   * they are exactly the 5 with a `shapeFlag & 2`. Writing it unconditionally
   * adds 4,096 bits to 124 objects; omitting it truncates 5.
   *
   * ⚠ 512, not 256: 256 is the R2004-and-earlier size, and choosing it lands
   * the string stream 2,048 bits early on all five.
   */
  textArea: readonly number[] | null;
  /** Hard pointer. */
  xrefBlock: DwgWriteHandleRef;
  /** Group 340 — *"shapefile for dash/shape (1 each)"*, hard pointer. */
  shapeRefs: readonly DwgWriteHandleRef[];
}

/** §20.4.52's BLOCK HEADER. */
export interface DwgWriteBlockHeader extends DwgWriteTableRefs {
  head: DwgWriteTableHead;
  /** Group 2. ⚠ `*Model_Space` and `*Paper_Space` are two of these. */
  name: string;
  /** See {@link DwgWriteLayer.xrefIndexRaw}. */
  xrefIndexRaw: number;
  /** Group 1's 1 bit. ⚠ Set on 155 records, all named `*D…` or `*U…`. */
  anonymous: boolean;
  /** Group 1's 2 bit. */
  hasAttributes: boolean;
  /** ⛔ Group 1's 4 bit. Refused — see the file header. */
  isXref: boolean;
  /** Group 1's 8 bit. */
  xrefOverlaid: boolean;
  /** §20.4.52's R2000+ `Loaded Bit`. ⚠ 0 on all 319 non-xref records. */
  loaded: boolean;
  /** Group 10. */
  basePoint: readonly [number, number, number];
  /** Group 1 AND 3. ⚠ Empty on every non-xref block. */
  xrefPathName: string;
  /**
   * §20.4.52's `Insert Count` — *"a sequence of zero or more non-zero RC's,
   * followed by a terminating 0 RC"*.
   *
   * ⛔⛔ **THE RUN IS A UNARY COUNT AND ITS LENGTH IS WHAT MATTERS**, not the
   * bytes: *"the total number of these indicates how many insert handles will
   * be present."* One record in the corpus writes **168** of them and another
   * 72. A writer that emitted a single byte holding the count would produce a
   * BLOCK_HEADER claiming one INSERT and a handle stream holding 168.
   *
   * ⚠ Carried as the bytes rather than as a number because they are not all 1:
   * re-encoding requires the values the file holds.
   */
  insertCounts: readonly number[];
  /** Group 4. */
  description: string;
  /** Group 310's bytes, sized by a `BL`. ⚠ Empty is the common case. */
  preview: readonly number[];
  /** Group 70, R2007+. */
  insertUnits: number;
  /** Group 280, R2007+. */
  explodable: boolean;
  /** Group 281, R2007+. ⚠ A raw byte. */
  blockScaling: number;
  /** Hard pointer. NULL on every record measured. */
  nullRef: DwgWriteHandleRef;
  /** The BLOCK entity that opens the definition, hard owner. */
  blockEntity: DwgWriteHandleRef;
  /** R2004+: one hard owner per owned entity. ⚠ Must number `ownedObjectCount`. */
  owned: readonly DwgWriteHandleRef[];
  /** The ENDBLK entity, hard owner. */
  endBlock: DwgWriteHandleRef;
  /** One soft pointer per byte of {@link insertCounts}. */
  inserts: readonly DwgWriteHandleRef[];
  /** Group 340's layout, hard pointer. */
  layout: DwgWriteHandleRef;
}

/**
 * §28's EED, written until a length of zero terminates it.
 *
 * ⚠ A second implementation of `dwgEntityWriter.ts`'s `writeEed`, which is not
 * exported, and the two must stay identical. It is six lines and the shared
 * alternative is editing a file another session is live on; the test asserts
 * this one against real EED blocks on 383 table objects rather than against the
 * other copy.
 */
function writeEed(w: DwgBitWriter, eed: readonly DwgWriteEed[]): void {
  for (const block of eed) {
    if (block.data.length === 0) {
      // ⛔ A zero-length block IS the terminator, so writing one would truncate
      // every block after it while producing a file that parses.
      throw new Error("an EED block with no data would terminate the EED list");
    }
    w.bs(block.data.length);
    w.handle(block.appHandleCode, block.appHandle);
    for (const byte of block.data) w.rc(byte);
  }
  w.bs(0);
}

/**
 * The four fields every table object carries between its type and its own.
 *
 * ⚠ The object's own handle takes §2.13 code 0, exactly as an entity's does,
 * and `readDwgLayer` refuses anything else — so writing another code would
 * produce a table Draft cannot read back.
 */
function writeTableHead(w: DwgBitWriter, head: DwgWriteTableHead, r2013Plus: boolean): void {
  w.handle(0, head.handle);
  writeEed(w, head.eed);
  w.bl(head.reactors);
  w.b(head.xdicMissing ? 1 : 0);
  if (r2013Plus) w.b(head.r2013Bit ? 1 : 0);
}

/** One §2.13 reference, with the code the file used rather than a derived one. */
function writeRef(w: DwgBitWriter, ref: DwgWriteHandleRef): void {
  w.handle(ref.code, ref.value);
}

/**
 * The references every table object opens its handle stream with.
 *
 * ⚠⚠ **The xdictionary handle is present exactly when the flag is clear**, and
 * the two are in different streams — the flag near the front of the data and
 * the handle near the front of the handles. A writer that set the flag and
 * wrote the handle anyway would shift every reference after it by one, which
 * for a LAYER means its linetype is read out of its plot style.
 */
function writeLeadingRefs(w: DwgBitWriter, refs: DwgWriteTableRefs, head: DwgWriteTableHead): void {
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

/**
 * Assembles one table object — §20.2's frame with §20.4's **ONE-bit pad**.
 *
 * ⚠⚠ **This is the only thing here that `writeDwgObject` cannot do unchanged.**
 * That function ends the object with zero bits, which is right for the entity
 * corpus it was measured on because the runs it is handed already contain the
 * pad. Dissected directly, a table object's pad is ones — 1,470 of 1,470.
 *
 * ▶ So the pad is computed here, appended to the HANDLE run, and the frame is
 * then `writeDwgObject`'s: its own pad comes out zero because the body is
 * already whole, and the `MS`/`MC` arithmetic stays in one place.
 *
 * ⚠ The `MS` and the `MC` are therefore derived rather than supplied, which is
 * the opposite of `DwgWritePreamble`. A table object's length is knowable from
 * its own parts; an entity's was not, only because that writer never held the
 * handle stream.
 */
export function writeDwgTableObject(parts: DwgObjectParts): Uint8Array {
  const probe = new DwgBitWriter();
  writeDwgObjectType(probe, parts.type);
  writeDwgBitRun(probe, parts.data);
  writeDwgStringStream(probe, parts.strings);
  const pad = (8 - ((probe.position + parts.handles.bits) & 7)) & 7;

  const padded = new DwgBitWriter();
  writeDwgBitRun(padded, parts.handles);
  for (let k = 0; k < pad; k++) padded.b(1);
  return writeDwgObject({ ...parts, handles: dwgBitRun(padded) });
}

/** What a record writer produces before the frame closes over it. */
function runOf(write: (w: DwgBitWriter) => void): DwgBitRun {
  const w = new DwgBitWriter();
  write(w);
  return dwgBitRun(w);
}

/**
 * Writes one of the four control objects — §20.4.51, §20.4.53, §20.4.55,
 * §20.4.57.
 *
 * ⚠⚠ **The four differ in exactly two things and neither is a field**: the type
 * code, and whether two hard-owner references follow the entries. Everything
 * else — the head, the `BL` count, the null owner, the soft-owner entries, the
 * absent string stream — is identical on all 84 control objects in the corpus.
 *
 * ⛔ A control object has **no string stream at all**, and that is a measured
 * rule rather than a consequence of having no name: §20.1's present flag is
 * clear on all 84, and `writeDwgStringStream` writes that one bit for an empty
 * list. An empty `TV` would write the flag SET and a `BS` zero code.
 */
export function writeDwgTableControl(control: DwgWriteTableControl, r2013Plus: boolean): Uint8Array {
  const { head, type } = control;
  if (
    type !== DWG_TYPE_BLOCK_CONTROL &&
    type !== DWG_TYPE_LAYER_CONTROL &&
    type !== DWG_TYPE_STYLE_CONTROL &&
    type !== DWG_TYPE_LTYPE_CONTROL
  ) {
    throw new Error(`writeDwgTableControl was handed type 0x${type.toString(16)}`);
  }
  if (control.entries.length !== control.numEntries) {
    throw new Error(
      `the control declares ${control.numEntries} entries and supplies ${control.entries.length} handles`,
    );
  }
  // ⚠ The pair is a property of the TYPE, so a BLOCK_CONTROL without its two
  // spaces — or a LAYER_CONTROL with two extra references — is refused here
  // rather than producing a table a reader walks off the end of.
  const wantsTrailing = type === DWG_TYPE_BLOCK_CONTROL || type === DWG_TYPE_LTYPE_CONTROL;
  if (wantsTrailing && control.trailing.length !== 2) {
    throw new Error(
      `type 0x${type.toString(16)} owns two handles outside its entry count, not ${control.trailing.length}`,
    );
  }
  if (!wantsTrailing && control.trailing.length !== 0) {
    throw new Error(`type 0x${type.toString(16)} has no handles outside its entry count`);
  }

  const data = runOf((w) => {
    writeTableHead(w, head, r2013Plus);
    w.bl(control.numEntries);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, control, head);
    for (const ref of control.entries) writeRef(w, ref);
    for (const ref of control.trailing) writeRef(w, ref);
  });
  return writeDwgTableObject({ type, data, strings: [], handles });
}

/**
 * Writes one LAYER — §20.4.54.
 *
 * ⛔⛔ **THE `CMC` IS NOT THE `ENC` AN ENTITY CARRIES.** §2.11 gives the entity
 * colour a `BS` whose high byte holds three flags and an optional `BL`; this
 * one is a `BS` index, an **always-present** `BL`, and a byte. Writing an
 * entity's colour here costs 32 bits and puts the layer's flags in its RGB.
 */
export function writeDwgLayer(layer: DwgWriteLayer, r2013Plus: boolean): Uint8Array {
  if (layer.color.flags !== 0) {
    throw new Error(
      `a layer color byte of ${layer.color.flags} adds names to the string stream that nothing here has measured`,
    );
  }
  if ((layer.unknownRef !== null) !== r2013Plus) {
    throw new Error(
      r2013Plus
        ? "R2013 and later store a trailing NULL handle on every layer"
        : "R2010 stores four trailing handles on a layer, not five",
    );
  }
  const data = runOf((w) => {
    writeTableHead(w, layer.head, r2013Plus);
    w.bs(layer.xrefIndexRaw);
    // ⚠ No `Xdep` bit — see `DwgWriteLayer.values`.
    w.bs(layer.values);
    w.bs(layer.color.index);
    w.bl(layer.color.rgb);
    w.rc(layer.color.flags);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, layer, layer.head);
    writeRef(w, layer.xrefBlock);
    writeRef(w, layer.plotStyle);
    writeRef(w, layer.material);
    writeRef(w, layer.linetype);
    if (layer.unknownRef !== null) writeRef(w, layer.unknownRef);
  });
  return writeDwgTableObject({
    type: DWG_TYPE_LAYER,
    data,
    strings: [layer.name],
    handles,
  });
}

/**
 * Writes one text style — §20.4.56.
 *
 * ⚠ Three strings, and their order is the field list's: the entry name, then
 * the font name, then the big font name. **There is no count and no delimiter**
 * in the string stream, so a writer that put the font first would produce a
 * style whose name is `txt`.
 */
export function writeDwgStyle(style: DwgWriteStyle, r2013Plus: boolean): Uint8Array {
  const data = runOf((w) => {
    writeTableHead(w, style.head, r2013Plus);
    w.bs(style.xrefIndexRaw);
    w.b(style.vertical ? 1 : 0);
    w.b(style.shapeFile ? 1 : 0);
    w.bd(style.fixedHeight);
    w.bd(style.widthFactor);
    w.bd(style.obliqueAngle);
    // ⚠ A raw byte. The paragraph says so in words — "not bit-pair coded" —
    // because every neighbour of it is a `BD`.
    w.rc(style.generation);
    w.bd(style.lastHeight);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, style, style.head);
    writeRef(w, style.xrefBlock);
  });
  return writeDwgTableObject({
    type: DWG_TYPE_STYLE,
    data,
    strings: [style.name, style.fontName, style.bigFontName],
    handles,
  });
}

/** The size of §20.4.58's R2007+ strings area, when a dash carries a shape. */
export const DWG_LTYPE_TEXT_AREA_BYTES = 512;

/**
 * Writes one linetype — §20.4.58.
 *
 * ⛔⛔ **A DASH IS NOT ALL `BD`s.** The two offsets are `RD` — eight raw bytes
 * each, even when they are 0.0, which they are on every simple dash in the
 * corpus. `BD`'s zero code is two bits, so writing them as `BD` shortens every
 * dashed linetype in the file by 124 bits per dash and displaces the string
 * stream of each.
 */
export function writeDwgLtype(ltype: DwgWriteLtype, r2013Plus: boolean): Uint8Array {
  const needsArea = ltype.dashes.some((dash) => (dash.shapeFlag & 2) !== 0);
  if (needsArea !== (ltype.textArea !== null)) {
    throw new Error(
      needsArea
        ? "a dash carries a shape, so the linetype needs its strings area"
        : "no dash carries a shape, so the linetype must not write a strings area",
    );
  }
  if (ltype.textArea !== null && ltype.textArea.length !== DWG_LTYPE_TEXT_AREA_BYTES) {
    throw new Error(
      `the strings area is ${DWG_LTYPE_TEXT_AREA_BYTES} bytes, not ${ltype.textArea.length}`,
    );
  }
  if (ltype.dashes.length > 0xff) {
    // ⚠ The count is an `RC`. 256 dashes would be written as 0 and read as none.
    throw new Error(`a linetype with ${ltype.dashes.length} dashes cannot state its own count`);
  }
  const data = runOf((w) => {
    writeTableHead(w, ltype.head, r2013Plus);
    w.bs(ltype.xrefIndexRaw);
    w.bd(ltype.patternLength);
    w.rc(ltype.alignment);
    w.rc(ltype.dashes.length);
    for (const dash of ltype.dashes) {
      w.bd(dash.length);
      w.bs(dash.complexShapecode);
      w.rd(dash.xOffset);
      w.rd(dash.yOffset);
      w.bd(dash.scale);
      w.bd(dash.rotation);
      w.bs(dash.shapeFlag);
    }
    if (ltype.textArea !== null) for (const byte of ltype.textArea) w.rc(byte);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, ltype, ltype.head);
    writeRef(w, ltype.xrefBlock);
    for (const ref of ltype.shapeRefs) writeRef(w, ref);
  });
  return writeDwgTableObject({
    type: DWG_TYPE_LTYPE,
    data,
    strings: [ltype.name, ltype.description],
    handles,
  });
}

/**
 * Writes one block header — §20.4.52. **Every drawing has at least two:
 * `*Model_Space` and `*Paper_Space`.**
 *
 * ⛔⛔ **An xref block is REFUSED rather than written.** The 8 in the corpus do
 * not share this field list — 4 decode with two fewer bits after the flags and
 * 4 with a different preview arrangement — and nothing measured says which is
 * the rule or whether there is one. A silently wrong xref BLOCK_HEADER is a
 * drawing that opens with a missing reference, which looks like a drawing.
 */
export function writeDwgBlockHeader(block: DwgWriteBlockHeader, r2013Plus: boolean): Uint8Array {
  if (block.isXref) {
    throw new Error("an externally referenced block header has a field list nothing here verified");
  }
  if (block.inserts.length !== block.insertCounts.length) {
    throw new Error(
      `the insert run is ${block.insertCounts.length} bytes long and ${block.inserts.length} handles follow it`,
    );
  }
  if (block.insertCounts.some((byte) => byte === 0)) {
    // ⛔ A zero byte IS the terminator, so one inside the run truncates it and
    // leaves the remaining insert handles unclaimed at the end of the stream.
    throw new Error("a zero byte inside the insert run would terminate it early");
  }
  const data = runOf((w) => {
    writeTableHead(w, block.head, r2013Plus);
    w.bs(block.xrefIndexRaw);
    w.b(block.anonymous ? 1 : 0);
    w.b(block.hasAttributes ? 1 : 0);
    w.b(block.isXref ? 1 : 0);
    w.b(block.xrefOverlaid ? 1 : 0);
    w.b(block.loaded ? 1 : 0);
    w.bl(block.owned.length);
    w.bd3(block.basePoint);
    for (const byte of block.insertCounts) w.rc(byte);
    w.rc(0);
    w.bl(block.preview.length);
    for (const byte of block.preview) w.rc(byte);
    w.bs(block.insertUnits);
    w.b(block.explodable ? 1 : 0);
    w.rc(block.blockScaling);
  });
  const handles = runOf((w) => {
    writeLeadingRefs(w, block, block.head);
    writeRef(w, block.nullRef);
    writeRef(w, block.blockEntity);
    for (const ref of block.owned) writeRef(w, ref);
    writeRef(w, block.endBlock);
    for (const ref of block.inserts) writeRef(w, ref);
    writeRef(w, block.layout);
  });
  return writeDwgTableObject({
    type: DWG_TYPE_BLOCK_HEADER,
    data,
    strings: [block.name, block.xrefPathName, block.description],
    handles,
  });
}
