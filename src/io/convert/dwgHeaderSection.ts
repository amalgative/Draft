/**
 * §9's `AcDb:Header` section — the drawing's header variables, READ and WRITTEN.
 *
 * ⚠⚠ **Draft has never parsed this section at all.** `docs/formats/DWG_WRITER_GAPS.md` §5
 * lists it as the largest of the eleven sections the reader skips: *"the
 * drawing's variables — units, extents, current layer, dimension settings.
 * 1,148 / 945 / 1,129 bytes. The single largest gap in this document."* A reader
 * can skip it; a writer cannot, because a DWG without it is not a drawing.
 *
 * ## ⛔⛔ WHAT WAS MEASURED
 *
 * `dwgHeaderSection.test.ts` decodes the `AcDb:Header` of the real drawings,
 * feeds the decode straight back into {@link writeDwgHeaderSection}, and
 * compares **the whole section, byte for byte, with what the drawings hold**. The
 * committed fixture carries four sections across **three generations** —
 * AC1024 (R2010), AC1027 (R2013), AC1032 (R2018) — **4,118 bytes**.
 *
 * ▶ And a probe ran this module, unchanged, over every drawing on this machine:
 * **21 of 21 `.dwg`/`.dwt` files re-encode byte-identically, 20,037 bytes.**
 * That figure is not in the committed test — the files are not in the
 * repository — and it is the reason the four in the fixture are a sample rather
 * than the evidence.
 *
 * ▶ And the decode itself is checked against a **second, independent oracle**:
 * the DXF twins of the same drawings, which list the same variables *by name in
 * text*. **203 variable names agree between the DWG decode and the DXF twin in
 * all three twinned pairs.** That is two formats, two writers, one drawing —
 * corroboration a round trip through Draft's own reader cannot supply.
 *
 * ## ⚠⚠ THE PART OF §9 THAT IS WRONG, AND HOW THE FILES SAID SO
 *
 * §9's prose describes the pre-R2007 shape. Four of its statements do not
 * survive contact with an R2010+ file, and each was corrected by a measurement:
 *
 * | §9 says | the files say | how it was caught |
 * |---|---|---|
 * | `RL` *size in bits* is **R2007 only** | present in R2010, R2013 and R2018 | without it `REQUIREDVERSIONS` decodes as 63,640 and the first `BD` as 7.26e115; with it they are 0 and 412148564080.0 — §9's own default |
 * | `TV MENUNAME` is **R13–R18 only** | present in R2010, R2013 and R2018 | every string after it was off by one: `DIMPOST` read `"."` where the twin says `"` and `FINGERPRINTGUID` read the plot-style path |
 * | the four trailing `BS` sit in the **data stream** | they sit **after the handle stream** | with them in the data stream the data ran 56 bits past where the string stream provably starts — in all three drawings, the same 56 |
 * | there are **four** trailing `BS` | **six** | four leaves 8 leftover bits in `6200-004 GUEST ROOM.dwg`, and 8 bits cannot be padding to a byte boundary |
 *
 * ⚠ The last row is the weakest of the four and is marked as such at
 * {@link DWG_HEADER_TRAILING_SHORTS}: the fifth and sixth are zero in 21 of 21
 * files, so their two-bit `10` codes are *bit-identical* to padding that happens
 * to read `1010`. What rules that reading out is arithmetic, not observation —
 * see the note there.
 *
 * ## The shape, as measured
 *
 * ```
 *    0 .. 15   start sentinel
 *   16 .. 19   RL  size of the data area in BYTES, counted from byte 24
 *   20 .. 23   RL  zero in all 21 files — §9: "might be part of a 64-bit size"
 *   24 ..      RL  size in BITS from bit 192 to the start of the handle stream ┐
 *              ..  the data stream — §9's variables, minus every TV and H      │ the
 *              ..  the string stream — every TV, in prescription order         │ area
 *              ..  §20.1's trailer: RS size, B 1                               │
 *              ..  the handle stream — every H, in prescription order          │
 *              ..  six BS                                                      │
 *              ..  padding to the byte boundary, with ONE bits                 ┘
 *              RS  CRC-16 over bytes 16 .. end of the area, seed 0xC0C1
 *              ..  end sentinel — the start sentinel bitwise NOT
 * ```
 *
 * ⚠⚠ **Three streams, and the boundaries between them are cross-checked rather
 * than assumed.** The data stream's end is where the string stream begins; the
 * string stream's end is where the handle stream begins; and the handle stream's
 * start is stated independently by the `RL` at bit 192. So the walk has two
 * agreements it did not have to have, and it has them in **21 of 21** files:
 * `192 + sizeInBits` lands exactly on the §20.1 trailer's last bit, and the
 * trailer's declared size equals the bits the strings actually consumed.
 *
 * ⚠ **The padding is ONE bits**, which is the same measured rule
 * `dwgClassesWriter.ts` records for §5.8 — 21 of 21 here, 1 to 4 bits each. A
 * writer that zero-padded would differ from the real files in one byte per
 * section and pass every round trip.
 *
 * ⛔ **R2010 and later only.** Below R2007 there is no string stream and the
 * `TV`s are written inline; §9's R13–R14 and pre-2004 rows are therefore **not
 * in {@link DWG_HEADER_FIELDS} at all** rather than sitting behind a gate that
 * nothing exercises. {@link dwgHeaderGeneration} refuses anything older.
 */
import { DwgBits } from "./dwgBits";
import { DwgBitWriter } from "./dwgBitWriter";
import { dwgSectionCrc } from "./dwgClassesWriter";
import { writeDwgTu } from "./dwgStringStream";

/** §9's opening sentinel, transcribed from the specification and measured. */
const START_SENTINEL = Uint8Array.of(
  0xcf, 0x7b, 0x1f, 0x23, 0xfd, 0xde, 0x38, 0xa9, 0x5f, 0x7c, 0x68, 0xb8, 0x4e, 0x6d, 0x33, 0x5f,
);

/**
 * The closing sentinel — the opening one bitwise NOT.
 *
 * ⚠ Derived rather than transcribed, as in `dwgClassesWriter.ts`: the
 * relationship is the thing that is true, and a second transcription is a second
 * place for a typo. §9 prints the literal bytes and the test asserts them
 * against the real files.
 */
const END_SENTINEL = START_SENTINEL.map((b) => ~b & 0xff);

/**
 * Where the data area begins — after the sentinel and the two `RL`s.
 * ⚠ R2010+; an R2007 header has one `RL` and begins at 20 (see the reader).
 */
const AREA_AT = 24;

/**
 * How many `BS` fields follow the handle stream.
 *
 * ⚠⚠ **§9 says four. Six is what the files carry, and the argument is
 * arithmetic.** §9's last row is *"R14+: BS unknown short (type 5/6 only) ×4 —
 * these do not seem to be required"*, and it places them in the data stream,
 * where they provably are not. Reading four after the handle stream leaves 5
 * leftover bits in 20 of the 21 files and **8 in `6200-004 GUEST ROOM.dwg`** —
 * and 8 bits cannot be padding to a byte boundary, because a stream already on
 * a boundary needs none. Reading six leaves 1 bit in 20 files and 4 in that one,
 * every leftover bit set, which is the same ONE-bit padding §5.8 uses.
 *
 * ⛔ **The honest residue: the fifth and sixth are zero in 21 of 21 files.** A
 * `BS` zero is the two bits `10`, so "six shorts, one pad bit" and "four shorts,
 * five pad bits reading `10101`" are the *same bits*. The reading here is chosen
 * because the alternative needs a spare byte in exactly one file and none in the
 * other twenty; **no file distinguishes them directly**, and one carrying a
 * non-zero fifth short would.
 */
export const DWG_HEADER_TRAILING_SHORTS = 6;

/** The generations this module reads and writes. */
/**
 * ⚠ `R2007` is READ-ONLY: {@link readDwgHeaderSection} accepts AC1021, and
 * {@link dwgHeaderGeneration} — the writer's door — still refuses it.
 */
export type DwgHeaderGeneration = "R2007" | "R2010" | "R2013" | "R2018";

/**
 * The generation of a six-byte DWG version string.
 *
 * ⛔ Refuses anything below AC1024. R2007 (AC1021) has the string stream but
 * **no file on this machine is one**, and R2004 and earlier have no string
 * stream at all — a different section, not a gated variant of this one.
 */
export function dwgHeaderGeneration(version: string): DwgHeaderGeneration {
  if (version === "AC1024") return "R2010";
  if (version === "AC1027") return "R2013";
  if (version === "AC1032") return "R2018";
  throw new Error(`the header section writer covers AC1024, AC1027 and AC1032, not ${version}`);
}

/** §9's field codes, restricted to the ones an R2010+ header actually uses. */
export type DwgHeaderFieldType =
  | "B"
  | "BS"
  | "BL"
  | "BLL"
  | "BD"
  | "RC"
  | "2RD"
  | "3BD"
  | "CMC"
  | "HANDSEED"
  | "TV"
  | "H";

/**
 * When a field is present.
 *
 * ⚠ Only two gates vary across R2010 / R2013 / R2018, so only two exist. §9's
 * `R2000+`, `R2004+`, `R2007+` and `R2010+` rows are all unconditionally true
 * here and carry no gate — a gate that is never false is untested code wearing
 * the costume of a decision.
 */
export type DwgHeaderGate = "r2010+" | "r2013+" | "cepsntype3";

/** One row of §9's prescription. */
export interface DwgHeaderField {
  readonly name: string;
  readonly type: DwgHeaderFieldType;
  readonly gate?: DwgHeaderGate;
}

const f = (name: string, type: DwgHeaderFieldType, gate?: DwgHeaderGate): DwgHeaderField =>
  gate === undefined ? { name, type } : { name, type, gate };

/**
 * §9's variable list for R2010+, in order.
 *
 * ⚠⚠ **The order IS the format.** There is no length, no tag and no delimiter
 * anywhere in this section: every value is found by counting bits from the one
 * before it. Two adjacent `BS`s swapped re-read perfectly and name two different
 * variables, which is why the test checks names against the DXF twins rather
 * than checking that the section round-trips.
 *
 * ⚠ Names that §9 does not name are `unknownBd1`, `unknownTv1`… — numbered in
 * the order they appear, **not** by any meaning. Where §9 states a default it is
 * quoted at the field, because a default that the corpus contradicts is the
 * cheapest possible sign that the walk has drifted.
 *
 * ⚠ `SIZEINBITS` is not here: the writer computes it and the reader consumes it
 * before this list starts. It is the one field whose value is a fact about the
 * section rather than a variable of the drawing.
 */
export const DWG_HEADER_FIELDS: readonly DwgHeaderField[] = [
  // ⚠ §9: "R2013+: BLL REQUIREDVERSIONS, default value 0, read only." Measured 0
  // in both AC1027 and AC1032; the DXF twins carry $REQUIREDVERSIONS 0.
  f("REQUIREDVERSIONS", "BLL", "r2013+"),
  // ⚠ §9's four unknown doubles. The first is 412148564080.0 in 21 of 21 files —
  // §9's own stated default, and the single best signal that bit 224 is right.
  f("unknownBd1", "BD"),
  f("unknownBd2", "BD"),
  f("unknownBd3", "BD"),
  f("unknownBd4", "BD"),
  // ⚠ §9's four unknown strings. Measured: the first is "m" and the rest empty,
  // in 21 of 21. Nothing here knows what "m" means.
  f("unknownTv1", "TV"),
  f("unknownTv2", "TV"),
  f("unknownTv3", "TV"),
  f("unknownTv4", "TV"),
  // ⚠ §9 gives defaults 24 and 0 for these two. Neither holds: the corpus
  // carries per-file values in the millions. They are file data, not constants.
  f("unknownBl1", "BL"),
  f("unknownBl2", "BL"),
  f("DIMASO", "B"),
  f("DIMSHO", "B"),
  f("PLINEGEN", "B"),
  f("ORTHOMODE", "B"),
  f("REGENMODE", "B"),
  f("FILLMODE", "B"),
  f("QTEXTMODE", "B"),
  f("PSLTSCALE", "B"),
  f("LIMCHECK", "B"),
  /** ⚠ §9: "R2004+: B Undocumented". 1 in 21 of 21; no DXF group answers to it. */
  f("unknownB1", "B"),
  f("USRTIMER", "B"),
  f("SKPOLY", "B"),
  f("ANGDIR", "B"),
  f("SPLFRAME", "B"),
  f("MIRRTEXT", "B"),
  f("WORLDVIEW", "B"),
  f("TILEMODE", "B"),
  f("PLIMCHECK", "B"),
  f("VISRETAIN", "B"),
  f("DISPSILH", "B"),
  /** ⚠ §9: "not present in DXF" — so the twin cannot check this one. */
  f("PELLIPSE", "B"),
  f("PROXYGRAPHICS", "BS"),
  f("TREEDEPTH", "BS"),
  f("LUNITS", "BS"),
  f("LUPREC", "BS"),
  f("AUNITS", "BS"),
  f("AUPREC", "BS"),
  f("ATTMODE", "BS"),
  f("PDMODE", "BS"),
  // ⚠ §9's three R2004+ unknown longs. Large and file-specific in the corpus.
  f("unknownBl3", "BL"),
  f("unknownBl4", "BL"),
  f("unknownBl5", "BL"),
  f("USERI1", "BS"),
  f("USERI2", "BS"),
  f("USERI3", "BS"),
  f("USERI4", "BS"),
  f("USERI5", "BS"),
  f("SPLINESEGS", "BS"),
  f("SURFU", "BS"),
  f("SURFV", "BS"),
  f("SURFTYPE", "BS"),
  f("SURFTAB1", "BS"),
  f("SURFTAB2", "BS"),
  f("SPLINETYPE", "BS"),
  f("SHADEDGE", "BS"),
  f("SHADEDIF", "BS"),
  f("UNITMODE", "BS"),
  f("MAXACTVP", "BS"),
  f("ISOLINES", "BS"),
  f("CMLJUST", "BS"),
  f("TEXTQLTY", "BS"),
  f("LTSCALE", "BD"),
  f("TEXTSIZE", "BD"),
  f("TRACEWID", "BD"),
  f("SKETCHINC", "BD"),
  f("FILLETRAD", "BD"),
  f("THICKNESS", "BD"),
  f("ANGBASE", "BD"),
  f("PDSIZE", "BD"),
  f("PLINEWID", "BD"),
  f("USERR1", "BD"),
  f("USERR2", "BD"),
  f("USERR3", "BD"),
  f("USERR4", "BD"),
  f("USERR5", "BD"),
  f("CHAMFERA", "BD"),
  f("CHAMFERB", "BD"),
  f("CHAMFERC", "BD"),
  f("CHAMFERD", "BD"),
  f("FACETRES", "BD"),
  f("CMLSCALE", "BD"),
  f("CELTSCALE", "BD"),
  /**
   * ⛔⛔ §9 gates this `R13-R18` — and it is present in R2010, R2013 and R2018.
   * Dropping it shifts every later string by one and the drift reads as data:
   * `DIMPOST` became `"."` (the twin's `$MENU`) and `FINGERPRINTGUID` became the
   * plot-style path. The twins settle it: `$MENU` is `"."` in all three.
   */
  f("MENUNAME", "TV"),
  f("TDCREATE_DAY", "BL"),
  f("TDCREATE_MS", "BL"),
  f("TDUPDATE_DAY", "BL"),
  f("TDUPDATE_MS", "BL"),
  // ⚠ §9's three R2004+ unknown longs, second group.
  f("unknownBl6", "BL"),
  f("unknownBl7", "BL"),
  f("unknownBl8", "BL"),
  f("TDINDWG_DAY", "BL"),
  f("TDINDWG_MS", "BL"),
  f("TDUSRTIMER_DAY", "BL"),
  f("TDUSRTIMER_MS", "BL"),
  f("CECOLOR", "CMC"),
  /**
   * ⚠ §9: *"The HANDSEED is not part of the handle stream, but of the normal
   * data stream"* — and it is not an `H` either: an 8-bit LENGTH, then that many
   * bytes, with no 4-bit code. Measured 0x606a728 in `basement.dwg` against
   * `$HANDSEED 606A754` in a twin saved three weeks later.
   */
  f("HANDSEED", "HANDSEED"),
  f("CLAYER", "H"),
  f("TEXTSTYLE", "H"),
  f("CELTYPE", "H"),
  f("CMATERIAL", "H"),
  f("DIMSTYLE", "H"),
  f("CMLSTYLE", "H"),
  f("PSVPSCALE", "BD"),
  f("PINSBASE", "3BD"),
  f("PEXTMIN", "3BD"),
  f("PEXTMAX", "3BD"),
  f("PLIMMIN", "2RD"),
  f("PLIMMAX", "2RD"),
  f("PELEVATION", "BD"),
  f("PUCSORG", "3BD"),
  f("PUCSXDIR", "3BD"),
  f("PUCSYDIR", "3BD"),
  f("PUCSNAME", "H"),
  f("PUCSORTHOREF", "H"),
  f("PUCSORTHOVIEW", "BS"),
  f("PUCSBASE", "H"),
  f("PUCSORGTOP", "3BD"),
  f("PUCSORGBOTTOM", "3BD"),
  f("PUCSORGLEFT", "3BD"),
  f("PUCSORGRIGHT", "3BD"),
  f("PUCSORGFRONT", "3BD"),
  f("PUCSORGBACK", "3BD"),
  f("INSBASE", "3BD"),
  f("EXTMIN", "3BD"),
  f("EXTMAX", "3BD"),
  f("LIMMIN", "2RD"),
  f("LIMMAX", "2RD"),
  f("ELEVATION", "BD"),
  f("UCSORG", "3BD"),
  f("UCSXDIR", "3BD"),
  f("UCSYDIR", "3BD"),
  f("UCSNAME", "H"),
  f("UCSORTHOREF", "H"),
  f("UCSORTHOVIEW", "BS"),
  f("UCSBASE", "H"),
  f("UCSORGTOP", "3BD"),
  f("UCSORGBOTTOM", "3BD"),
  f("UCSORGLEFT", "3BD"),
  f("UCSORGRIGHT", "3BD"),
  f("UCSORGFRONT", "3BD"),
  f("UCSORGBACK", "3BD"),
  f("DIMPOST", "TV"),
  f("DIMAPOST", "TV"),
  f("DIMSCALE", "BD"),
  f("DIMASZ", "BD"),
  f("DIMEXO", "BD"),
  f("DIMDLI", "BD"),
  f("DIMEXE", "BD"),
  f("DIMRND", "BD"),
  f("DIMDLE", "BD"),
  f("DIMTP", "BD"),
  f("DIMTM", "BD"),
  f("DIMFXL", "BD"),
  f("DIMJOGANG", "BD"),
  f("DIMTFILL", "BS"),
  f("DIMTFILLCLR", "CMC"),
  f("DIMTOL", "B"),
  f("DIMLIM", "B"),
  f("DIMTIH", "B"),
  f("DIMTOH", "B"),
  f("DIMSE1", "B"),
  f("DIMSE2", "B"),
  f("DIMTAD", "BS"),
  f("DIMZIN", "BS"),
  f("DIMAZIN", "BS"),
  f("DIMARCSYM", "BS"),
  f("DIMTXT", "BD"),
  f("DIMCEN", "BD"),
  f("DIMTSZ", "BD"),
  f("DIMALTF", "BD"),
  f("DIMLFAC", "BD"),
  f("DIMTVP", "BD"),
  f("DIMTFAC", "BD"),
  f("DIMGAP", "BD"),
  f("DIMALTRND", "BD"),
  f("DIMALT", "B"),
  f("DIMALTD", "BS"),
  f("DIMTOFL", "B"),
  f("DIMSAH", "B"),
  f("DIMTIX", "B"),
  f("DIMSOXD", "B"),
  f("DIMCLRD", "CMC"),
  f("DIMCLRE", "CMC"),
  f("DIMCLRT", "CMC"),
  f("DIMADEC", "BS"),
  f("DIMDEC", "BS"),
  f("DIMTDEC", "BS"),
  f("DIMALTU", "BS"),
  f("DIMALTTD", "BS"),
  f("DIMAUNIT", "BS"),
  f("DIMFRAC", "BS"),
  f("DIMLUNIT", "BS"),
  f("DIMDSEP", "BS"),
  f("DIMTMOVE", "BS"),
  f("DIMJUST", "BS"),
  f("DIMSD1", "B"),
  f("DIMSD2", "B"),
  f("DIMTOLJ", "BS"),
  f("DIMTZIN", "BS"),
  f("DIMALTZ", "BS"),
  f("DIMALTTZ", "BS"),
  f("DIMUPT", "B"),
  f("DIMATFIT", "BS"),
  f("DIMFXLON", "B"),
  // ⚠ §9: *"R2010+ Only"* — absent from an R2007 header, the first place
  // the real 2007 drawing made this gate false.
  f("DIMTXTDIRECTION", "B", "r2010+"),
  f("DIMALTMZF", "BD", "r2010+"),
  f("DIMALTMZS", "TV", "r2010+"),
  f("DIMMZF", "BD", "r2010+"),
  f("DIMMZS", "TV", "r2010+"),
  f("DIMTXSTY", "H"),
  f("DIMLDRBLK", "H"),
  f("DIMBLK", "H"),
  f("DIMBLK1", "H"),
  f("DIMBLK2", "H"),
  f("DIMLTYPE", "H"),
  f("DIMLTEX1", "H"),
  f("DIMLTEX2", "H"),
  f("DIMLWD", "BS"),
  f("DIMLWE", "BS"),
  // ⚠ The nine control objects, in §9's order. Measured: handles 1..10 with the
  // viewport-entity-header control absent, which is the R15-only row §9 gates.
  f("BLOCK_CONTROL", "H"),
  f("LAYER_CONTROL", "H"),
  f("STYLE_CONTROL", "H"),
  f("LINETYPE_CONTROL", "H"),
  f("VIEW_CONTROL", "H"),
  f("UCS_CONTROL", "H"),
  f("VPORT_CONTROL", "H"),
  f("APPID_CONTROL", "H"),
  f("DIMSTYLE_CONTROL", "H"),
  f("DICT_ACAD_GROUP", "H"),
  f("DICT_ACAD_MLINESTYLE", "H"),
  f("DICT_NAMED_OBJECTS", "H"),
  /** ⚠ §9: "not present in DXF" for both — the twins cannot check them. */
  f("TSTACKALIGN", "BS"),
  f("TSTACKSIZE", "BS"),
  f("HYPERLINKBASE", "TV"),
  f("STYLESHEET", "TV"),
  f("DICT_LAYOUTS", "H"),
  f("DICT_PLOTSETTINGS", "H"),
  f("DICT_PLOTSTYLES", "H"),
  f("DICT_MATERIALS", "H"),
  f("DICT_COLORS", "H"),
  f("DICT_VISUALSTYLE", "H"),
  /**
   * ⚠ §9: "R2013+: H UNKNOWN (hard pointer)". Measured: the AC1027 and AC1032
   * files carry **47** handles and the AC1024 file **46**, which is this one and
   * only this one — the gate is witnessed rather than assumed.
   */
  f("DICT_UNKNOWN_R2013", "H", "r2013+"),
  /**
   * ⚠⚠ §9 decomposes this long into CELWEIGHT, ENDCAPS, JOINSTYLE, LWDISPLAY,
   * XEDIT, EXTNAMES, PSTYLEMODE and OLESTARTUP. **It is stored whole and it is
   * written whole**, so the four bits §9 names nothing for survive a round trip:
   * the corpus carries `FLAGS = 0xa1d` in 21 of 21 files, and a writer that
   * rebuilt the long from eight decoded variables would have to invent them.
   *
   * ⛔⛔ **THE "EIGHTH DISAGREES" CLAIM THAT STOOD HERE IS WITHDRAWN — ALL EIGHT
   * AGREE.** It read: *"`FLAGS & 0x1F` is 29 in all three twinned drawings while
   * the twins say `$CELWEIGHT −1`, which is index 28 in `dwgLineweightMm`'s
   * enum. Decomposing here would bake that disagreement into the writer."*
   *
   * **There was no disagreement. `dwgLineweightMm`'s enum was wrong.** Measured
   * 2026-09-20 on the ENTITY side, where a twin can tell the sentinels apart —
   * 11,532 entities, four types, both generations — `BYLAYER` is **29** and
   * `BYBLOCK` is 30; see `DWG_LINEWEIGHT_BYLAYER` in `dwg.ts`. So `FLAGS & 0x1F
   * == 29` and `$CELWEIGHT -1` are **the same fact in two spellings**, and §9's
   * mask was right the whole time.
   *
   * ⚠⚠ **Three separate records here said "29, and the twins say −1" and not one
   * said what 29 MEANT** — this comment, `dwgHeaderFlags`'s docblock and the
   * pinned case in the test. *Three pins of one measurement read as three
   * corroborations of an answer.* The measurement was never in doubt; nothing
   * had asked the enum.
   */
  f("FLAGS", "BL"),
  f("INSUNITS", "BS"),
  f("CEPSNTYPE", "BS"),
  /**
   * ⛔ §9: "present only if CEPSNTYPE == 3". **`CEPSNTYPE` is 0 in 21 of 21
   * files**, so this handle has never been seen. It is here because §9 defines
   * it; nothing measured says it is right.
   */
  f("CPSNID", "H", "cepsntype3"),
  f("FINGERPRINTGUID", "TV"),
  f("VERSIONGUID", "TV"),
  f("SORTENTS", "RC"),
  f("INDEXCTL", "RC"),
  f("HIDETEXT", "RC"),
  f("XCLIPFRAME", "RC"),
  f("DIMASSOC", "RC"),
  f("HALOGAP", "RC"),
  f("OBSCUREDCOLOR", "BS"),
  f("INTERSECTIONCOLOR", "BS"),
  f("OBSCUREDLTYPE", "RC"),
  f("INTERSECTIONDISPLAY", "RC"),
  f("PROJECTNAME", "TV"),
  f("BLOCK_RECORD_PAPER_SPACE", "H"),
  f("BLOCK_RECORD_MODEL_SPACE", "H"),
  f("LTYPE_BYLAYER", "H"),
  f("LTYPE_BYBLOCK", "H"),
  f("LTYPE_CONTINUOUS", "H"),
  f("CAMERADISPLAY", "B"),
  f("unknownBl9", "BL"),
  f("unknownBl10", "BL"),
  f("unknownBd5", "BD"),
  f("STEPSPERSEC", "BD"),
  f("STEPSIZE", "BD"),
  f("DWFPREC3D", "BD"),
  f("LENSLENGTH", "BD"),
  f("CAMERAHEIGHT", "BD"),
  f("SOLIDHIST", "RC"),
  f("SHOWHIST", "RC"),
  f("PSOLWIDTH", "BD"),
  f("PSOLHEIGHT", "BD"),
  f("LOFTANG1", "BD"),
  f("LOFTANG2", "BD"),
  f("LOFTMAG1", "BD"),
  f("LOFTMAG2", "BD"),
  f("LOFTPARAM", "BS"),
  f("LOFTNORMALS", "RC"),
  f("LATITUDE", "BD"),
  f("LONGITUDE", "BD"),
  f("NORTHDIRECTION", "BD"),
  /**
   * ⚠ Signed. `DwgBits.bl()` sign-extends its raw-long branch, which is what
   * makes this agree: −8000 in all three twinned drawings against `$TIMEZONE
   * −8000`. Read unsigned it is 4,294,959,296 — a plausible number and wrong.
   */
  f("TIMEZONE", "BL"),
  f("LIGHTGLYPHDISPLAY", "RC"),
  f("TILEMODELIGHTSYNCH", "RC"),
  f("DWFFRAME", "RC"),
  f("DGNFRAME", "RC"),
  /** ⚠ §9: "B : unknown". 0 in 21 of 21; no DXF group answers to it. */
  f("unknownB2", "B"),
  f("INTERFERECOLOR", "CMC"),
  f("INTERFEREOBJVS", "H"),
  f("INTERFEREVPVS", "H"),
  f("DRAGVS", "H"),
  f("CSHADOW", "RC"),
  /** ⚠ §9's last data field: "BD : unknown". 0 in 21 of 21. */
  f("unknownBd6", "BD"),
];

/** §2.11's `CMC` as this section carries it. */
export interface DwgHeaderColor {
  /** §2.11: "color index (always 0)". ⚠ 0 in every colour in 21 of 21 files. */
  readonly index: number;
  /** §2.11's RGB long. ⚠ Unsigned — 0xC0000000 is the common value. */
  readonly rgb: number;
  /** §2.11: `&1` a colour name follows, `&2` a book name. ⚠ 0 in 21 of 21. */
  readonly flags: number;
  /** Present only when `flags & 1`. ⛔ No file to hand carries one. */
  readonly name?: string;
  /** Present only when `flags & 2`. ⛔ No file to hand carries one. */
  readonly book?: string;
}

/** §2.13's handle reference — the code says what it means, the value is the id. */
export interface DwgHeaderHandle {
  readonly code: number;
  readonly value: number;
}

/**
 * Anything a non-string, non-handle field can hold.
 *
 * ⚠ `2RD` is a pair and `3BD` a triple; both arrive as arrays, and their LENGTH
 * is what the writer uses to decide how many doubles to emit. A three-element
 * array in a `2RD` slot would write a double nothing reads back.
 */
export type DwgHeaderValue = number | readonly number[] | DwgHeaderColor;

/**
 * One decoded `AcDb:Header` section, in the three streams it is stored as.
 *
 * ⚠⚠ **Split by STREAM, not by meaning.** `CLAYER` is a handle and lives in
 * `handles`; `DIMPOST` is a string and lives in `strings`; both are listed in
 * {@link DWG_HEADER_FIELDS} among the data fields, because that is where §9
 * lists them and where their ORDER comes from. Merging the three would lose the
 * one fact the format needs: which stream each field is written into.
 */
export interface DwgHeaderSection {
  readonly generation: DwgHeaderGeneration;
  /** Every `B`/`BS`/`BL`/`BLL`/`BD`/`RC`/`2RD`/`3BD`/`CMC`/`HANDSEED` field. */
  readonly values: Readonly<Record<string, DwgHeaderValue>>;
  /** Every `TV`, keyed by field name. */
  readonly strings: Readonly<Record<string, string>>;
  /** Every `H`, keyed by field name. */
  readonly handles: Readonly<Record<string, DwgHeaderHandle>>;
  /** The {@link DWG_HEADER_TRAILING_SHORTS} `BS`s after the handle stream. */
  readonly trailingShorts: readonly number[];
  /** Bytes 20..23. ⚠ Zero in 21 of 21; §9 calls it part of a 64-bit size. */
  readonly unknownLong: number;
}

/** What a decode of a real section also measured — facts about the bytes. */
export interface DwgHeaderSectionMeasurements {
  /** The first `RL`: the data area's length in bytes, counted from byte 24. */
  readonly areaBytes: number;
  /** The `RL` at bit 192: bits from 192 to the first bit of the handle stream. */
  readonly sizeInBits: number;
  /** Bit position, within the section, where the data stream stops. */
  readonly dataEnd: number;
  /** How many bits the string stream's strings occupy. */
  readonly stringBits: number;
  /** The size §20.1's trailer declares. ⚠ Equal to `stringBits` in 21 of 21. */
  readonly declaredStringBits: number;
  /** Bit position where the handle stream starts. ⚠ `192 + sizeInBits`. */
  readonly handleStart: number;
  /** The padding bits between the last trailing short and the byte boundary. */
  readonly padding: readonly number[];
  /** The two CRC bytes the file holds, little-endian. */
  readonly crc: number;
}

/** Everything a decode yields — the section, and what was measured about it. */
export interface DwgHeaderDecode extends DwgHeaderSectionMeasurements {
  readonly section: DwgHeaderSection;
}

/** Whether a gated field is present in this section. */
function gatePasses(
  gate: DwgHeaderGate | undefined,
  generation: DwgHeaderGeneration,
  cepsntype: number | undefined,
): boolean {
  if (gate === undefined) return true;
  if (gate === "r2010+") return generation !== "R2007";
  // ⚠ Written `!== "R2010"` while R2010 was the oldest generation; an R2007
  // header would have passed it.
  if (gate === "r2013+") return generation === "R2013" || generation === "R2018";
  // ⛔ Never true in the corpus; see CPSNID's note.
  return cepsntype === 3;
}

/**
 * `TU` — a `BS` code-unit count then two bytes per unit, little-endian.
 *
 * ⚠ Deliberately local rather than a `DwgBitWriter` primitive, for the reason
 * `dwgClassesWriter.ts` gives: `TU` is never written where its field appears, so
 * putting it beside `bs()` would invite writing it there.
 */

/** A number off a value map, refusing the shapes that would silently misencode. */
function num(values: Readonly<Record<string, DwgHeaderValue>>, name: string): number {
  const v = values[name];
  if (typeof v !== "number") throw new Error(`header field ${name} is missing or not a number`);
  return v;
}

/** A point off a value map, with its length checked against the field's type. */
function point(
  values: Readonly<Record<string, DwgHeaderValue>>,
  name: string,
  want: number,
): readonly number[] {
  const v = values[name];
  if (!Array.isArray(v) || v.length !== want) {
    throw new Error(`header field ${name} needs ${want} coordinates`);
  }
  return v;
}

/** A colour off a value map. */
function color(values: Readonly<Record<string, DwgHeaderValue>>, name: string): DwgHeaderColor {
  const v = values[name];
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new Error(`header field ${name} is missing or not a color`);
  }
  return v as DwgHeaderColor;
}

/**
 * Which fields land in which stream, for one generation.
 *
 * ⚠ Computed from {@link DWG_HEADER_FIELDS} rather than listed again, so the
 * writer and the reader cannot disagree about the string or handle ORDER — which
 * is the disagreement that produces a section reading perfectly and naming every
 * variable wrongly.
 *
 * ⚠⚠ `CPSNID` depends on a value decoded earlier in the same walk, so this takes
 * `cepsntype`. A caller that passes the wrong one gets a handle stream one entry
 * long or short, and every handle after it displaced.
 */
export function dwgHeaderFieldsFor(
  generation: DwgHeaderGeneration,
  cepsntype: number,
): readonly DwgHeaderField[] {
  return DWG_HEADER_FIELDS.filter((field) => gatePasses(field.gate, generation, cepsntype));
}

/**
 * Writes §9's `AcDb:Header` section — sentinel to sentinel, CRC included.
 *
 * The returned bytes are the complete section, ready to be the payload of an
 * `AcDb:Header` section page. ⚠ **It does not compress**: §4.7 compression
 * belongs to the page, exactly as `dwgClassesWriter.ts` records.
 *
 * ⚠ Every field named in {@link DWG_HEADER_FIELDS} for the section's generation
 * must be present in `values`, `strings` or `handles`. There are no defaults —
 * a header variable this writer invented would be a drawing setting the drafter
 * did not choose, and §9's own stated defaults are contradicted by the corpus in
 * at least two places (`unknownBl1`, `unknownBl2`).
 */
export function writeDwgHeaderSection(section: DwgHeaderSection): Uint8Array {
  const { generation, values, strings, handles } = section;
  if (section.trailingShorts.length !== DWG_HEADER_TRAILING_SHORTS) {
    throw new Error(
      `the header carries ${DWG_HEADER_TRAILING_SHORTS} trailing shorts, ` +
        `not ${section.trailingShorts.length}`,
    );
  }
  const cepsntype = typeof values.CEPSNTYPE === "number" ? values.CEPSNTYPE : 0;
  const fields = dwgHeaderFieldsFor(generation, cepsntype);

  /**
   * ⚠ The body is written from bit 0 and the `RL` prepended afterwards, which
   * packs identically because that `RL` is a whole 32 bits — the same trick, and
   * the same caveat, as `writeDwgClasses`'s third `RL`.
   */
  const body = new DwgBitWriter();
  /** Strings in PRESCRIPTION order; the stream itself declares no order. */
  const streamStrings: string[] = [];
  /** Handles likewise — the handle stream has no names in it either. */
  const streamHandles: DwgHeaderHandle[] = [];

  for (const field of fields) {
    const { name, type } = field;
    switch (type) {
      case "B":
        body.b(num(values, name));
        break;
      case "BS":
        body.bs(num(values, name));
        break;
      case "BL":
        body.bl(num(values, name));
        break;
      case "BLL":
        body.bll(num(values, name));
        break;
      case "BD":
        body.bd(num(values, name));
        break;
      case "RC":
        body.rc(num(values, name));
        break;
      case "2RD": {
        const p = point(values, name, 2);
        body.rd(p[0]!);
        body.rd(p[1]!);
        break;
      }
      case "3BD": {
        const p = point(values, name, 3);
        body.bd(p[0]!);
        body.bd(p[1]!);
        body.bd(p[2]!);
        break;
      }
      case "CMC": {
        const c = color(values, name);
        body.bs(c.index);
        body.bl(c.rgb);
        body.rc(c.flags);
        // ⛔ Unwitnessed: `flags` is 0 in 21 of 21 files, so neither of these
        // strings has ever appeared in a real file where this code can see it.
        // §9 and §20.1 put them in the string stream at the colour's position;
        // nothing measured confirms that.
        if ((c.flags & 1) !== 0) streamStrings.push(c.name ?? "");
        if ((c.flags & 2) !== 0) streamStrings.push(c.book ?? "");
        break;
      }
      case "HANDSEED": {
        // ⚠ An 8-bit LENGTH and then the bytes, most significant first — not
        // §2.13's 4-bit code plus 4-bit length. Shortest form: no leading zeros.
        const seed = num(values, name);
        const bytes: number[] = [];
        let v = seed;
        while (v > 0) {
          bytes.unshift(v % 256);
          v = Math.floor(v / 256);
        }
        if (bytes.length > 0xff) throw new Error(`HANDSEED ${seed} needs more than 255 bytes`);
        body.rc(bytes.length);
        for (const byte of bytes) body.rc(byte);
        break;
      }
      case "TV": {
        const value = strings[name];
        if (value === undefined) throw new Error(`header string ${name} is missing`);
        streamStrings.push(value);
        break;
      }
      case "H": {
        const handle = handles[name];
        if (handle === undefined) throw new Error(`header handle ${name} is missing`);
        streamHandles.push(handle);
        break;
      }
    }
  }

  /** ⚠ The string stream starts exactly where the data stream stops. */
  const stringStart = body.position;
  for (const value of streamStrings) writeDwgTu(body, value);
  const stringBits = body.position - stringStart;
  /**
   * §20.1's trailer, one short and the end bit.
   *
   * ⛔ **Only the one-short form is witnessed here.** The largest header string
   * stream in the corpus is 3,004 bits, an order of magnitude below the 0x8000
   * boundary at which §20.1 switches to two shorts. `writeDwgStringStream` in
   * `dwgStringStream.ts` carries the two-short form and three real objects
   * exercise it; nothing in THIS section does, so rather than write a branch no
   * file here can check, a header that needs one is refused.
   */
  if (stringBits >= 0x8000) {
    throw new Error(
      `a header string stream of ${stringBits} bits needs the two-short size form, ` +
        `which no file on this machine exercises for this section`,
    );
  }
  body.rs(stringBits);
  body.b(1);

  /** ⚠ `32` for the `RL` the body is written after. This is the size in bits. */
  const sizeInBits = 32 + body.position;

  for (const handle of streamHandles) body.handle(handle.code, handle.value);
  for (const short of section.trailingShorts) body.bs(short);
  // ⚠⚠ ONE bits, not zero — 21 of 21 files, 1 to 4 bits each. See the file note.
  while (body.position % 8 !== 0) body.b(1);

  const bodyBytes = body.bytes();
  const areaBytes = 4 + bodyBytes.length;
  const out = new Uint8Array(AREA_AT + areaBytes + 2 + END_SENTINEL.length);
  out.set(START_SENTINEL, 0);
  const head = new DwgBitWriter();
  head.rl(areaBytes);
  head.rl(section.unknownLong);
  head.rl(sizeInBits);
  out.set(head.bytes(), START_SENTINEL.length);
  out.set(bodyBytes, AREA_AT + 4);

  // ⚠ From byte 16 — the two `RL`s and the whole area, and NEITHER sentinel.
  // Brute-forced against the real sections: all 65,536 seeds over four candidate
  // ranges leave seed 0xC0C1 from byte 16, which is what §9 states.
  const crc = dwgSectionCrc(out.subarray(START_SENTINEL.length, AREA_AT + areaBytes));
  const tail = new DwgBitWriter();
  tail.rs(crc);
  out.set(tail.bytes(), AREA_AT + areaBytes);
  out.set(END_SENTINEL, AREA_AT + areaBytes + 2);
  return out;
}

/**
 * ⛔ **An R2000 or R2004 header's LEADING fields** (AC1015, AC1018) — through
 * `PDMODE`, which holds the drawing's number format (`LUNITS`, `LUPREC`,
 * `AUNITS`, `AUPREC`): what a dimension style's number variables are held
 * against (`dimStyleFromAcad`). {@link readDwgHeaderSection} reads an R2007+
 * header only, and until fix/092 an older file's styles were held against the
 * format's defaults — decimal, precision 0 — and reported lost.
 *
 * ⚠⚠ **{@link DWG_HEADER_FIELDS} itself, walked with §9's two older forms**,
 * not a second list: before R2007 a string (`TV`) is IN the data stream as an
 * 8-bit `BS`-counted run, and so is a handle; R2000 carries a handle the later
 * versions do not (the current viewport, LibreDWG's `VX_TABLE_RECORD`, after
 * the two unknown longs) and lacks R2004's undocumented `B` after `LIMCHECK`.
 * Each field the walk passes is a check on the next: the library drawing's
 * R2000 and R2004 saves read every one of them equal to its R2018 save's,
 * 34 and 35 fields (`dwgHeaderBefore2007.test.ts`).
 *
 * ⚠ It stops at `PDMODE`: past it a version-dependent run this list does not
 * gate for R2000 begins, and nothing Draft reads needs it. `INSUNITS` is
 * therefore still unread before R2007 (a solid's unit assumes millimetres).
 *
 * @throws for any other version, and when the sentinel is absent.
 */
export function readDwgHeaderLeadingBefore2007(bytes: Uint8Array, version: string): Record<string, number> {
  if (version !== "AC1015" && version !== "AC1018") {
    throw new Error(`the R2000/R2004 header walk covers AC1015 and AC1018, not ${version}`);
  }
  for (let k = 0; k < START_SENTINEL.length; k++) {
    if (bytes[k] !== START_SENTINEL[k]) throw new Error("the header section does not open with the specified sentinel");
  }
  const r2000 = version === "AC1015";
  const data = new DwgBits(bytes);
  // ⚠ The sentinel, then the `RL` size — and the data at once: no unknown long, as R2007's.
  data.position = (START_SENTINEL.length + 4) * 8;
  const values: Record<string, number> = {};
  for (const { name, type, gate } of DWG_HEADER_FIELDS) {
    if (gate === "r2013+") continue;
    if (name === "unknownB1" && r2000) continue;
    switch (type) {
      case "B":
        values[name] = data.b();
        break;
      case "BS":
        values[name] = data.bs();
        break;
      case "BL":
        values[name] = data.bl();
        break;
      case "BD":
        values[name] = data.bd();
        break;
      case "TV":
        data.t();
        break;
      default:
        throw new Error(`the R2000/R2004 header walk met a ${type} before PDMODE, at ${name}`);
    }
    if (name === "unknownBl2" && r2000) data.handle();
    if (name === "PDMODE") return values;
  }
  throw new Error("the header field list has no PDMODE");
}

/**
 * Reads §9's `AcDb:Header` section — the exact inverse of
 * {@link writeDwgHeaderSection}.
 *
 * ⚠⚠ **Nothing in Draft consumed this section before.** It is here because a
 * writer that cannot be pointed at a real section cannot be checked against one:
 * the standard every other piece of this writer met is *decode a real section,
 * re-encode it, compare the bytes*, and this is the decoding half.
 *
 * ⚠ **This shares {@link DWG_HEADER_FIELDS} with the writer, and that is a
 * stated weakness.** A field read at the wrong bit and written back at the same
 * wrong bit cancels. What breaks the circle is not the round trip:
 *
 * 1. The data stream's end is pinned by the `RL` at bit 192, which this walk
 *    does not use while decoding — and it lands **exactly** on the string
 *    stream's first bit in 21 of 21 files.
 * 2. §20.1's trailer declares the string stream's length, and that equals the
 *    bits the strings consumed in 21 of 21.
 * 3. The handle stream's entry count is fixed by the prescription and the stream
 *    ends within a byte of the area in 21 of 21.
 * 4. **203 variable names agree with the DXF twins**, which no part of this code
 *    produced.
 *
 * @throws if the sentinel is absent — a section that did not decrypt or
 * decompress produces plausible numbers from every field, and refusing at the
 * sentinel is the only place that is cheap.
 */
export function readDwgHeaderSection(bytes: Uint8Array, version: string): DwgHeaderDecode {
  const generation: DwgHeaderGeneration = version === "AC1021" ? "R2007" : dwgHeaderGeneration(version);
  for (let k = 0; k < START_SENTINEL.length; k++) {
    if (bytes[k] !== START_SENTINEL[k]) {
      throw new Error("the header section does not open with the specified sentinel");
    }
  }
  const head = new DwgBits(bytes);
  head.position = START_SENTINEL.length * 8;
  const areaBytes = head.rl();
  /**
   * ⚠⚠ §9: the unknown long is *"R2010/R2013 (only present if the maintenance
   * version is greater than 3!) or R2018+"*. **An R2007 header has none**, so
   * its data begins four bytes earlier — at 20, not 24.
   */
  const r2007 = generation === "R2007";
  const unknownLong = r2007 ? 0 : head.rl();
  const areaAt = r2007 ? AREA_AT - 4 : AREA_AT;
  const areaEnd = (areaAt + areaBytes) * 8;

  const data = new DwgBits(bytes);
  data.position = areaAt * 8;
  const sizeInBits = data.rl();

  const values: Record<string, DwgHeaderValue> = {};
  const stringNames: string[] = [];
  const handleNames: string[] = [];
  /** ⚠ Recomputed as the walk reaches `CEPSNTYPE`; `CPSNID` is 24 fields later. */
  let cepsntype = 0;

  for (const field of DWG_HEADER_FIELDS) {
    if (!gatePasses(field.gate, generation, cepsntype)) continue;
    const { name, type } = field;
    switch (type) {
      case "B":
        values[name] = data.b();
        break;
      case "BS":
        values[name] = data.bs();
        break;
      case "BL":
        values[name] = data.bl();
        break;
      case "BLL":
        values[name] = data.bll();
        break;
      case "BD":
        values[name] = data.bd();
        break;
      case "RC":
        values[name] = data.rc();
        break;
      case "2RD":
        values[name] = data.rd2();
        break;
      case "3BD":
        values[name] = data.bd3();
        break;
      case "CMC": {
        const raw = data.cmc();
        // ⚠ `DwgBits.bl()` sign-extends, and an RGB long routinely has its top
        // bit set — 0xC0000000 is the common value. Stored unsigned.
        const c: DwgHeaderColor = { index: raw.index, rgb: raw.rgb >>> 0, flags: raw.flags };
        values[name] = c;
        if ((raw.flags & 1) !== 0) stringNames.push(`${name}.name`);
        if ((raw.flags & 2) !== 0) stringNames.push(`${name}.book`);
        break;
      }
      case "HANDSEED": {
        const length = data.rc();
        let seed = 0;
        for (let k = 0; k < length; k++) seed = seed * 256 + data.rc();
        values[name] = seed;
        break;
      }
      case "TV":
        stringNames.push(name);
        break;
      case "H":
        handleNames.push(name);
        break;
    }
    if (name === "CEPSNTYPE") cepsntype = num(values, name);
  }
  const dataEnd = data.position;

  const strings: Record<string, string> = {};
  for (const name of stringNames) strings[name] = data.tu();
  const stringBits = data.position - dataEnd;
  const declaredStringBits = data.bits16();
  const endBit = data.b();
  if (endBit !== 1) throw new Error("the end bit is clear in the header's string stream");
  const handleStart = data.position;

  const handles: Record<string, DwgHeaderHandle> = {};
  for (const name of handleNames) handles[name] = data.handle();
  const trailingShorts: number[] = [];
  for (let k = 0; k < DWG_HEADER_TRAILING_SHORTS; k++) trailingShorts.push(data.bs());
  const padding: number[] = [];
  while (data.position < areaEnd) padding.push(data.b());

  const crcAt = areaAt + areaBytes;
  const crc = bytes[crcAt]! | (bytes[crcAt + 1]! << 8);

  return {
    section: { generation, values, strings, handles, trailingShorts, unknownLong },
    areaBytes,
    sizeInBits,
    dataEnd,
    stringBits,
    declaredStringBits,
    handleStart,
    padding,
    crc,
  };
}

/**
 * §9's eight flag variables, unpacked from {@link DwgHeaderSection}'s `FLAGS`.
 *
 * ⚠⚠ **`celweight` is an INDEX and the other seven are booleans or small
 * enums.** Measured against the DXF twins: `lwdisplay`, `xedit`, `extnames`,
 * `pstylemode`, `olestartup`, `endcaps` and `joinstyle` agree with
 * `$LWDISPLAY`, `$XEDIT`, `$EXTNAMES`, `$PSTYLEMODE`, `$OLESTARTUP`,
 * `$ENDCAPS` and `$JOINSTYLE` in all three twinned drawings.
 *
 * ⛔⛔ **AND SO DOES `celweight` — the note that said it did not was wrong about
 * the ENUM, not about the mask.** `FLAGS & 0x1F` is 29 in **21 of 21** corpus
 * files (`FLAGS` is `0xa1d` in every one), and 29 is `BYLAYER`, which is what
 * `$CELWEIGHT -1` says. Settled 2026-09-20 from the entity side — the header
 * could never have settled it, because no file in the corpus carries a
 * CELWEIGHT other than the default. See `DWG_LINEWEIGHT_BYLAYER` in `dwg.ts`
 * for the measurement and `dwgEntityInk.test.ts` for the guard.
 *
 * ⚠ `celweightIndex` stays an INDEX rather than becoming millimetres here: the
 * whole point of the correction is that the index's meaning lives in one table,
 * and a second reading of it in the header would be the same number decoded
 * twice.
 */
export function dwgHeaderFlags(flags: number): {
  celweightIndex: number;
  endcaps: number;
  joinstyle: number;
  lwdisplay: boolean;
  xedit: boolean;
  extnames: boolean;
  pstylemode: boolean;
  olestartup: boolean;
} {
  return {
    celweightIndex: flags & 0x001f,
    endcaps: (flags & 0x0060) >>> 5,
    joinstyle: (flags & 0x0180) >>> 7,
    // ⚠ These two are NEGATED in §9 — the bit set means the variable is off.
    lwdisplay: (flags & 0x0200) === 0,
    xedit: (flags & 0x0400) === 0,
    extnames: (flags & 0x0800) !== 0,
    pstylemode: (flags & 0x2000) !== 0,
    olestartup: (flags & 0x4000) !== 0,
  };
}
