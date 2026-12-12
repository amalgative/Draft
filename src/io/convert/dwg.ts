import { Reader } from "./reader";
import { aciToHex } from "../../engine/color/aciPalette";
import { t } from "../../i18n/t";
import { DwgBits } from "./dwgBits";

/**
 * The DWG file HEADER, read natively (spec.md §13.2, plan.md A10).
 *
 * **This reads the header and refuses the geometry, and the asymmetry is the
 * point.** A10 defers DWG because its body is bit-packed, per-version and
 * undocumented by the format owner — months of work on a binary that changes shape every
 * three releases. But the first few dozen bytes are none of those things: the
 * version signature is six ASCII characters, and the fields after it are a fixed
 * little-endian layout that is publicly documented and that has
 * been stable within each generation for twenty years.
 *
 * **What that buys is the difference between two error messages.** Without it,
 * handing Draft a DWG produces "unsupported format". With it, Draft says: this is
 * a 2018-or-later drawing (`AC1032`), it carries a preview image, its data is
 * not encrypted, and the converter you have installed handles this version — or
 * does not. §13.2's lossy-degradation rule is about telling the drafter what
 * happened, and a router that cannot name what it is holding cannot do that.
 *
 * ⚠⚠ **A10's DEFERRAL WAS REVERSED BY RULING ON 2026-09-05**, so the sentence that
 * stood here — *"going past the section locator is A10's decision to reopen"* —
 * has been reopened by the one entitled to reopen it. Draft is to read DWG
 * itself, because relying on a third party makes the experience worse for the
 * drafter. `spec.md` §13.2 and `plan.md` A10 now say so. (The external converter
 * this left as a FALLBACK was removed on 2026-10-19, by ruling.)
 *
 * **What that has changed in this file so far is the CONTAINER, and nothing
 * else.** `readDwgSystemHeader` decodes the R2004+ encrypted file header and
 * locates the section page map. **Nothing here parses an entity yet**, and the
 * remaining distance is not small: the object stream is bit-packed and
 * per-version, which is the cost A10 priced in months and which none of this
 * revises.
 *
 * ⚠⚠ **WHERE THE SPECIFICATION AND THE BYTES DO NOT SETTLE A RULE, SAY SO.** The
 * answer is never to guess one into place. The type-2 decompression is where a
 * stuck implementer reaches for someone else's decompressor, and it is the
 * reason this file locates the page map and deliberately stops there.
 */

/** The generation, which is what decides the header layout past byte 0x0C. */
export type DwgGeneration = "pre-r13" | "r13-r2000" | "r2004" | "r2007+" | "unknown";

export interface DwgSectionRecord {
  /** Record number: 0 header, 1 class definitions, 2 object map, 3 unknown, 4 R14 measurement. */
  id: number;
  offset: number;
  size: number;
}

export interface DwgHeader {
  /** The raw six-byte signature, e.g. `AC1032`. */
  signature: string;
  /** The release it names, or null for a signature this build has not seen. */
  release: string | null;
  generation: DwgGeneration;
  /** Maintenance release byte. Informational; writers disagree about it. */
  maintenance: number | null;
  /** The code page the file's strings are in, as the raw DWG index. */
  codepage: number | null;
  /**
   * Offset of the embedded preview/thumbnail, or null when there is none.
   *
   * Worth surfacing because it is the one piece of a DWG's CONTENT that is
   * reachable without parsing the body — a route to showing the drafter their
   * drawing before any converter is involved.
   */
  previewOffset: number | null;
  /** R2004+ security flags, or null on older files that have no such field. */
  securityFlags: number | null;
  /**
   * True when the file declares its data or its properties encrypted.
   *
   * Reported because no converter can help with it: an encrypted DWG needs its
   * password, and telling someone their converter failed when the file is
   * encrypted sends them to debug the wrong thing.
   */
  encrypted: boolean;
  /** Section locator records — R13 to R2000 only, where the layout is public. */
  sections: DwgSectionRecord[] | null;
}

/**
 * Signature to release name.
 *
 * `AC1032` covers 2018 onward because the format owner has not changed the DWG format
 * since — the file version and the product year stopped tracking each other, and
 * a table claiming `AC1032` means "2018" would misreport every file written
 * since.
 */
/**
 * ⚠⚠ **CANONICAL IN EVERY LANGUAGE — ruled 2026-08-26.**
 *
 * These are the format owner's own designations, read out of a table keyed by BYTE
 * SIGNATURE. They are not ours to restate, in the same category as the
 * converter product names and the magic-byte sentinels — so `convert.dwg.release`
 * substitutes `{release}` and translates nothing inside it.
 *
 * ⚠ **The cost is named rather than hidden:** `AC1032` is every DWG written
 * since 2018, so *"DWG AC1032 — 2018 and later."* is the most-seen line in this
 * directory and three of its words stay English in a French report. Splitting
 * the table into "designations" and "descriptions" was the alternative and was
 * refused: the rule would then be a judgement call per row, and the next person
 * adding a signature would have no mechanical way to know which side theirs
 * falls on.
 */
/**
 * The release designation for a byte signature — `"2004–2006"`, `"Release 14"`.
 *
 * ⚠ Exported so `dwgImport` can NAME the version in §13.2's untested-version
 * warning. The table stays private: a caller that needed the whole map would be
 * re-deciding which designations exist, which is the reader's business.
 */
export const dwgReleaseName = (version: string): string => RELEASES[version] ?? version;

const RELEASES: Record<string, string> = {
  "MC0.0": "pre-Release 1.0",
  "AC1.2": "Release 1.2",
  "AC1.40": "Release 1.40",
  "AC1.50": "Release 2.05",
  "AC2.10": "Release 2.10",
  "AC2.21": "Release 2.21",
  "AC2.22": "Release 2.22",
  AC1001: "Release 2.22",
  AC1002: "Release 2.5",
  AC1003: "Release 2.6",
  AC1004: "Release 9",
  AC1006: "Release 10",
  AC1009: "Release 11/12",
  AC1012: "Release 13",
  AC1014: "Release 14",
  AC1015: "2000–2002",
  AC1018: "2004–2006",
  AC1021: "2007–2009",
  AC1024: "2010–2012",
  AC1027: "2013–2017",
  AC1032: "2018 and later",
};

/**
 * The DXF/DWG version keyword each generation corresponds to, for driving a
 * converter's output-version argument.
 *
 * Keyed by generation rather than by signature because that is the granularity a
 * converter offers: a converter's `ACAD2000` writes anything `AC1015`, and there
 * is no separate keyword for 2001.
 */
const GENERATION_OF: Record<string, DwgGeneration> = {
  AC1012: "r13-r2000",
  AC1014: "r13-r2000",
  AC1015: "r13-r2000",
  AC1018: "r2004",
  AC1021: "r2007+",
  AC1024: "r2007+",
  AC1027: "r2007+",
  AC1032: "r2007+",
};

/** Security flag bits from the R2004+ header. */
const SECURITY_ENCRYPTED_DATA = 0x0001;
const SECURITY_ENCRYPTED_PROPERTIES = 0x0002;

/**
 * Read a DWG header, or null when the bytes are not a DWG at all.
 *
 * Never throws. The `Reader` returns null past the end, and every field here is
 * optional in the result type for exactly that reason: a DWG truncated by a
 * failed download still has a readable version, and that is the single most
 * useful thing to tell the person holding it.
 */
export function readDwgHeader(bytes: Uint8Array): DwgHeader | null {
  const r = new Reader(bytes);
  const signature = r.ascii(0, 6);
  if (signature === null) return null;
  if (!/^AC\d{4}$/.test(signature) && !/^AC\d\.\d\d?$/.test(signature) && !/^MC0\.0/.test(signature)) {
    return null;
  }

  const release = RELEASES[signature] ?? null;
  const generation = GENERATION_OF[signature] ?? (release ? "pre-r13" : "unknown");

  // Bytes 0x06–0x0A are zero padding in every generation; 0x0B is the
  // maintenance byte and 0x0D a four-byte seeker to the preview. These three
  // agree across R13 and later, which is why they are read before the switch.
  const maintenance = r.u8(0x0b);
  const previewSeeker = r.u32(0x0d);
  const codepage = r.u16(0x13);

  const modern = generation === "r13-r2000" || generation === "r2004" || generation === "r2007+";
  const securityFlags = generation === "r2004" || generation === "r2007+" ? r.u32(0x18) : null;

  return {
    signature,
    release,
    generation,
    maintenance: modern ? maintenance : null,
    // A codepage of 0 means "not stated", which is not the same as a codepage
    // whose index happens to be zero — the format has no index zero.
    codepage: modern && codepage !== null && codepage !== 0 ? codepage : null,
    previewOffset: modern && previewSeeker !== null && previewSeeker !== 0 ? previewSeeker : null,
    securityFlags,
    encrypted:
      securityFlags !== null &&
      (securityFlags & (SECURITY_ENCRYPTED_DATA | SECURITY_ENCRYPTED_PROPERTIES)) !== 0,
    sections: generation === "r13-r2000" ? readSectionLocator(r) : null,
  };
}

/**
 * The section locator table, present on R13 through R2000 (spec.md §13.2).
 *
 * Read for ONE reason: it is the cheapest possible check that a file is
 * structurally intact before a converter is asked to spend a minute on it. Each
 * record names an offset and a size, and a record pointing past the end of the
 * file means the DWG is truncated — which is a better message than whatever a
 * converter says when it fails halfway.
 *
 * R2004 and later replaced this with a compressed, and from R2007 an obfuscated,
 * system section. That is past A10's line, so it is not read and the field is
 * null rather than guessed at.
 */
function readSectionLocator(r: Reader): DwgSectionRecord[] | null {
  const count = r.u32(0x15);
  if (count === null) return null;
  // A sane upper bound. The real files carry 3 to 6; a corrupt length field
  // otherwise asks for an allocation the size of the count it happens to hold.
  if (count > 64) return null;

  const out: DwgSectionRecord[] = [];
  for (let i = 0; i < count; i++) {
    const base = 0x19 + i * 9;
    const id = r.u8(base);
    const offset = r.u32(base + 1);
    const size = r.u32(base + 5);
    if (id === null || offset === null || size === null) break;
    out.push({ id, offset, size });
  }
  return out;
}

/** True when a section record points outside the file — i.e. the DWG is truncated. */
export function dwgIsTruncated(header: DwgHeader, byteLength: number): boolean {
  if (!header.sections) return false;
  return header.sections.some((s) => s.offset + s.size > byteLength);
}

/**
 * Report lines describing a DWG, for the conversion report.
 *
 * Built as lines rather than a paragraph because §13.2 requires each loss on its
 * own line, and the command surface echoes them one at a time. A clean file
 * produces the version line and nothing else — a report that always has five
 * lines is one a drafter learns to skip.
 */
export function describeDwg(header: DwgHeader, byteLength: number): string[] {
  const out: string[] = [];
  // ⚠ `{release}` is the format owner's own release designation — "Release 14",
  // "2018 and later" — read out of a table keyed by byte signature. It is not
  // ours to translate, exactly as the converter product names are not.
  out.push(
    header.release
      ? t("convert.dwg.release", { signature: header.signature, release: header.release })
      : t("convert.dwg.unnamedRelease", { signature: header.signature }),
  );

  if (header.encrypted) {
    out.push(t("convert.dwg.encrypted"));
  }
  if (dwgIsTruncated(header, byteLength)) {
    out.push(t("convert.dwg.truncated"));
  }
  if (header.generation === "unknown") {
    out.push(t("convert.dwg.unknownSignature"));
  }
  return out;
}

/**
 * ⚠⚠ **THE R2004+ SYSTEM HEADER, WHICH IS ENCRYPTED AND IS NOT A SECRET.**
 *
 * From R2004 the section locator above is gone, replaced by a 0x6C-byte header at
 * offset 0x80 that is obfuscated with a fixed keystream. "Encrypted" overstates
 * it: the keystream depends on nothing in the file, so it is a constant sequence
 * and the same plaintext always produces the same bytes. `readDwgHeader`'s
 * `securityFlags` is the field that reports real encryption; this is not that,
 * and a file with no password still has this.
 *
 * ⚠ **R2007+ FILES STILL USE THE R2004 LAYOUT HERE**, which is the one thing in
 * this area that is not obvious and was measured rather than assumed. AC1024 and
 * AC1032 both decode with the R2004 scheme; the generation split matters for the
 * SECTION data, not for this header.
 */
const SYSTEM_HEADER_AT = 0x80;
const SYSTEM_HEADER_LENGTH = 0x6c;

/**
 * The keystream.
 *
 * A 32-bit LCG whose high-order byte is taken each step. `Math.imul` because the
 * multiply overflows 53 bits and `*` would silently lose the low bits that are
 * the entire point of an LCG.
 */
function systemKeystream(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let seed = 1;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
    out[i] = (seed >>> 0x10) & 0xff;
  }
  return out;
}

/** The signature the decode must produce. Getting this back IS the proof. */
export const DWG_SYSTEM_SIGNATURE = "AcFssFcAJMB";

/** Section page map pages identify themselves with this type. */
export const DWG_PAGE_MAP_TYPE = 0x41630e3b;

export interface DwgSystemHeader {
  /** `AcFssFcAJMB` when the decode is correct, and nothing else when it is not. */
  signature: string;
  /**
   * ⚠ **Reads PAST THE END OF THE FILE on all three real drawings**, by
   * 2057, 4155 and 1927 bytes — not a constant, so not a base this reader is
   * missing. Recorded rather than silently dropped.
   *
   * What is known: all three values are 32-BYTE ALIGNED while none of the three
   * file sizes are, and 32 is the `0x20` constant this same header carries at
   * 0x44. That is evidence for it addressing a padded or page-aligned space
   * rather than the file, and it is not an explanation — what occupies the gap
   * has not been established. **Do not use it as a bound.**
   */
  lastPageEndAddress: number;
  lastPageId: number;
  secondHeaderAddress: number;
  gapAmount: number;
  /** How many section pages the file declares. */
  pageAmount: number;
  pageMapId: number;
  /** Absolute offset of the section page map. The stored value is +0x100. */
  pageMapAddress: number;
  sectionMapId: number;
  pageArraySize: number;
  gapArraySize: number;
}

/**
 * Decode the R2004+ system header, or null when it is not there.
 *
 * Null rather than throwing, for `reader.ts`'s reason: this is someone else's
 * binary and a short file is an ordinary thing to be handed.
 */
export function readDwgSystemHeader(bytes: Uint8Array): DwgSystemHeader | null {
  const r = new Reader(bytes);
  if (!r.has(SYSTEM_HEADER_AT, SYSTEM_HEADER_LENGTH)) return null;
  const raw = r.slice(SYSTEM_HEADER_AT, SYSTEM_HEADER_LENGTH);
  if (!raw) return null;

  const key = systemKeystream(SYSTEM_HEADER_LENGTH);
  const plain = new Uint8Array(SYSTEM_HEADER_LENGTH);
  for (let i = 0; i < SYSTEM_HEADER_LENGTH; i++) plain[i] = raw[i]! ^ key[i]!;
  const d = new Reader(plain);

  const signature = d.ascii(0, 11) ?? "";
  if (signature !== DWG_SYSTEM_SIGNATURE) return null;

  const u32 = (at: number) => d.u32(at) ?? 0;
  const u64 = (at: number) => d.u64(at) ?? 0;

  return {
    signature,
    lastPageId: u32(0x28),
    lastPageEndAddress: u64(0x2c),
    secondHeaderAddress: u64(0x34),
    gapAmount: u32(0x3c),
    pageAmount: u32(0x40),
    pageMapId: u32(0x50),
    // ⚠ The stored value is relative; 0x100 is the documented base. Adding it
    // here rather than at each call site, because a caller that forgot would
    // read 256 bytes into the previous page and find a plausible-looking header.
    pageMapAddress: u64(0x54) + 0x100,
    sectionMapId: u32(0x5c),
    pageArraySize: u32(0x60),
    gapArraySize: u32(0x64),
  };
}

/** Section page map pages carry `DWG_PAGE_MAP_TYPE`; section map pages carry this. */
export const DWG_SECTION_MAP_TYPE = 0x4163003b;

/**
 * ⚠⚠ **TWENTY BYTES, NOT THIRTY-TWO, AND THIS WAS THE BLOCKER.**
 *
 * The five `int32` fields below are the whole header, and the compressed payload
 * begins immediately after them at `+20`. This module previously read the header
 * correctly and then looked for the payload at `+32`, which is why the earlier
 * decompression attempt "failed to reproduce the declared output length": it was
 * decompressing a stream that started twelve bytes into itself.
 *
 * ⚠ The twelve bytes it skipped are the beginning of the answer. At `+20`
 * `basement.dwg` reads `0e` — a literal run of `0e + 3 = 17` bytes — and those
 * seventeen bytes are **`01 00 00 00  a0 00 00 00  02 00 00 00  20 0c 00 00  03`**:
 * page 1 of size 160, page 2 of size 3104, and the first byte of page 3.
 */
export const DWG_SYSTEM_PAGE_HEADER_LENGTH = 20;

export interface DwgPageHeader {
  /** `DWG_PAGE_MAP_TYPE` or `DWG_SECTION_MAP_TYPE`. */
  type: number;
  decompressedSize: number;
  compressedSize: number;
  /**
   * ⚠ **2 in every page of all three real drawings** — page maps, section
   * maps and data pages alike. There is no uncompressed route into an R2004+
   * file, which is why the decompressor is the whole gate rather than an
   * optimisation.
   */
  compressionType: number;
  checksum: number;
  /** Where the compressed payload starts. Always `at + 20`. */
  payloadAt: number;
}

/**
 * The header of a system section page.
 *
 * ## ⚠⚠ WHAT IS ESTABLISHED, AND WHERE THIS STOPS
 *
 * The page map decompresses to **exactly `8 × pageAmount` bytes** — 872/109,
 * 2496/312, 776/97 across the three drawings, with no remainder — so it is a
 * table of `{ int32 pageNumber, int32 pageSize }` and `pageAmount` from the
 * system header is an independent check on any decode.
 *
 * ⚠ **And the first record is verified against the file rather than against the
 * decoder.** Page 1 decodes as 160 bytes long, the first page begins at 0x100,
 * and **0x1a0 — 0x100 + 160 — is where the next page header sits** in all three
 * files. A size that predicts where the following page starts is evidence; a
 * decompressor agreeing with its own declared length is not.
 *
 * ## ⚠⚠ THE GATE IS OPEN: `decompressDwgType2`
 *
 * **The compression is implemented, and the specification is what opened it.**
 * From the bytes alone this module had derived three of the rules —
 * `compressedBytes = ((opcode1 & 0xF0) >> 4) - 1`, the offset packing
 * `(opcode2 << 2) | ((opcode1 & 0x0C) >> 2)`, and the literal count in the low
 * two bits — and a parameter search over the rest satisfied none of the three
 * files.
 *
 * ⚠⚠ **It could not have.** The missing parts are **special cases rather than
 * parameters**: an opcode that terminates the stream, four further opcode
 * families, and a literal length whose high nibble means *"this byte is not a
 * length, it is the next opcode"*. **No widening of a sweep reaches a rule of
 * that shape** — which is why stopping was right rather than merely cautious.
 */
export function readDwgPageHeader(bytes: Uint8Array, at: number): DwgPageHeader | null {
  const r = new Reader(bytes);
  if (!r.has(at, DWG_SYSTEM_PAGE_HEADER_LENGTH)) return null;
  return {
    type: r.u32(at) ?? 0,
    decompressedSize: r.u32(at + 4) ?? 0,
    compressedSize: r.u32(at + 8) ?? 0,
    compressionType: r.u32(at + 12) ?? 0,
    checksum: r.u32(at + 16) ?? 0,
    payloadAt: at + DWG_SYSTEM_PAGE_HEADER_LENGTH,
  };
}

/**
 * ⚠⚠ **THE R2004 TYPE-2 DECOMPRESSION.**
 *
 * *"The DWG file format version 2004 compression is a variation on the LZ77
 * compression algorithm"* — a sliding window storing `(offset, length)` back
 * references. ⚠ **The length may exceed the offset**, which the specification
 * calls out as *"an important feature of this algorithm"*: the copy has to run
 * byte by byte and read what it has just written, so a run of four bytes at
 * offset 1 repeats one byte four times. A `copyWithin` would produce the wrong
 * bytes and would look right on any input where length ≤ offset.
 *
 * ## ⚠ Why this arrived late, and what a parameter search could never have found
 *
 * An earlier attempt derived three of these rules from the bytes alone —
 * `compressedBytes = ((opcode1 & 0xF0) >> 4) - 1`, the offset packing
 * `(opcode2 << 2) | ((opcode1 & 0x0C) >> 2)`, and the literal count in the low
 * two bits — and then failed, because the parts it could not see are **special
 * cases rather than parameters**: an opcode that terminates, four other opcode
 * families, and a literal length whose high nibble means *"this byte is not a
 * length at all, it is the next opcode"*. **No widening of a parameter sweep
 * reaches a rule of that shape**, which is why the search was stopped rather
 * than relaxed until something fitted.
 */
function literalLength(src: Uint8Array, at: { i: number }): number {
  const first = src[at.i];
  if (first === undefined) return 0;
  /**
   * ⚠⚠ **§4.7: "any bit set in the high nibble indicates that the literal
   * length is 0, and this byte is actually the next compression opcode".** So
   * the byte is NOT consumed here — reading it as a length would swallow an
   * opcode and desynchronise everything after it.
   */
  if ((first & 0xf0) !== 0) return 0;
  at.i++;
  if (first !== 0) return first + 3;
  // 0x00: start at 0x0F, then each further 0x00 adds 0xFF; a non-zero byte adds
  // itself and ends it. Three is added to the total, per the worked example.
  let total = 0x0f;
  for (;;) {
    const next = src[at.i++];
    if (next === undefined) return total + 3;
    if (next !== 0) return total + next + 3;
    total += 0xff;
  }
}

/** §4.7's Long Compression Offset: 0x00 accumulates 0xFF per zero byte. */
function longOffset(src: Uint8Array, at: { i: number }): number {
  const first = src[at.i++];
  if (first === undefined) return 0;
  if (first !== 0) return first;
  let total = 0xff;
  for (;;) {
    const next = src[at.i++];
    if (next === undefined) return total;
    if (next !== 0) return total + next;
    total += 0xff;
  }
}

/** §4.7's Two Byte Offset — the low two bits of the first byte are the litCount. */
function twoByteOffset(src: Uint8Array, at: { i: number }): { offset: number; litCount: number } {
  const first = src[at.i++] ?? 0;
  const second = src[at.i++] ?? 0;
  return { offset: (first >> 2) | (second << 6), litCount: first & 0x03 };
}

/**
 * Decompress a type-2 section page payload, or null if it does not decode.
 *
 * ⚠ Null rather than throwing, and null rather than a short buffer: a caller
 * that got fewer bytes than the header declared would have no way to know which
 * half of the page it was holding. **The declared length is the contract.**
 */
export function decompressDwgType2(src: Uint8Array, decompressedSize: number): Uint8Array | null {
  const out = new Uint8Array(decompressedSize);
  let n = 0;
  const at = { i: 0 };
  const literals = (count: number): boolean => {
    if (n + count > decompressedSize || at.i + count > src.length) return false;
    out.set(src.subarray(at.i, at.i + count), n);
    n += count;
    at.i += count;
    return true;
  };

  // ⚠ §4.7: "A compressed section starts with a Literal Length" — the first
  // byte is a length, not an opcode.
  if (!literals(literalLength(src, at))) return null;

  while (at.i < src.length && n < decompressedSize) {
    const opcode = src[at.i++]!;
    if (opcode === 0x11) break; // terminates the input stream
    let compressed: number;
    let offset: number;
    let litCount: number;
    if (opcode === 0x10) {
      compressed = longOffset(src, at) + 9;
      ({ offset, litCount } = twoByteOffset(src, at));
      offset += 0x3fff;
    } else if (opcode >= 0x12 && opcode <= 0x1f) {
      compressed = (opcode & 0x0f) + 2;
      ({ offset, litCount } = twoByteOffset(src, at));
      offset += 0x3fff;
    } else if (opcode === 0x20) {
      compressed = longOffset(src, at) + 0x21;
      ({ offset, litCount } = twoByteOffset(src, at));
    } else if (opcode >= 0x21 && opcode <= 0x3f) {
      compressed = opcode - 0x1e;
      ({ offset, litCount } = twoByteOffset(src, at));
    } else if (opcode >= 0x40) {
      compressed = ((opcode & 0xf0) >> 4) - 1;
      const second = src[at.i++] ?? 0;
      offset = (second << 2) | ((opcode & 0x0c) >> 2);
      litCount = opcode & 0x03;
    } else {
      // ⚠ 0x00–0x0F are "not used, because this would be mistaken for a Literal
      // Length". Reaching one means the stream is out of step, and guessing
      // from here would produce plausible bytes rather than an error.
      return null;
    }
    if (litCount === 0) litCount = literalLength(src, at);

    const from = n - offset - 1;
    if (from < 0 || n + compressed > decompressedSize) return null;
    // ⚠ Byte by byte, NOT a block copy: §4.7 permits length > offset, and the
    // overlap is the feature. `copyWithin` would be right on every input where
    // it does not matter and wrong where it does.
    for (let k = 0; k < compressed; k++) out[n + k] = out[from + k]!;
    n += compressed;
    if (!literals(litCount)) return null;
  }
  return n === decompressedSize ? out : null;
}

/** One row of the section page map: which page, how long, and where. */
export interface DwgPageEntry {
  /** ⚠ NEGATIVE for a gap — §4.4's "unused data". */
  number: number;
  size: number;
  /**
   * Where the page starts in the file.
   *
   * §4.4: *"0x100 for the first section, and for each subsequent section the
   * address is the previous section address plus the previous section size."*
   * ⚠ **This is Oracle 2 generalised** — the check that page 1's size of 160
   * predicts a page header at 0x1a0 is the first step of this running total.
   */
  address: number;
}

/**
 * The section page map, decompressed and decoded.
 *
 * ⚠⚠ **Three things this reader can be checked against, and they are not the
 * decoder agreeing with itself:**
 *
 * 1. The row count equals `pageAmount` from the system header — **two numbers
 *    from different parts of the file.**
 * 2. Page 1's size is 160, the first page begins at 0x100, **and 0x1a0 is where
 *    the next page header sits** in all three real drawings.
 * 3. The sizes sum to `lastPageEndAddress` **exactly**, in all three — which is
 *    what that field turned out to mean. It was recorded as an unexplained
 *    anomaly on 2026-09-06 ("reads past the end of the file… do not use it as a
 *    bound"), and the guess written down then — *"evidence for it addressing a
 *    padded or page-aligned space rather than the file"* — was right.
 */
export function readDwgPageMap(bytes: Uint8Array, at: number): DwgPageEntry[] | null {
  const header = readDwgPageHeader(bytes, at);
  if (!header || header.type !== DWG_PAGE_MAP_TYPE) return null;
  const payload = bytes.subarray(header.payloadAt, header.payloadAt + header.compressedSize);
  if (payload.length < header.compressedSize) return null;
  const plain = decompressDwgType2(payload, header.decompressedSize);
  if (!plain) return null;
  const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const out: DwgPageEntry[] = [];
  let address = 0x100;
  let i = 0;
  while (i + 8 <= plain.length) {
    const number = view.getInt32(i, true);
    const size = view.getInt32(i + 4, true);
    i += 8;
    /**
     * ⚠⚠ **A NEGATIVE PAGE NUMBER CARRIES SIXTEEN MORE BYTES, AND READING
     * FIXED 8-BYTE ROWS WOULD MISALIGN EVERYTHING AFTER THE FIRST ONE.**
     *
     * §4.4: a negative number *"represents a gap in the sections (unused
     * data)"*, and Parent / Left / Right / 0x00 follow the size.
     *
     * ⚠ **None of the three real drawings contains one** — zero gaps in all three
     * — so this was latent when the map first decoded and every oracle passed
     * anyway. **A file with a single gap would have produced a plausible map
     * with every row after it wrong**, which is the failure the record count
     * would not have caught either: the rows would still be there, just
     * shifted.
     */
    if (number < 0) i += 16;
    out.push({ number, size, address });
    address += Math.abs(size);
  }
  return out;
}

/** One data section, as §4.5's Section Info describes it. */
export interface DwgSection {
  /** `AcDb:Header`, `AcDb:Handles`, and the rest — §4.5's 64-byte name field. */
  name: string;
  /** Decompressed size of the whole section, across its pages. */
  size: number;
  /**
   * ⚠⚠ **THE DECOMPRESSED LENGTH OF A PAGE, AND IT IS NOT IN THE PAGE HEADER.**
   *
   * §4.5's *"Max Decompressed Size of a section page of this type (normally
   * 0x7400)"*. Every page of the section decompresses to exactly this, and the
   * section's own `size` says how much of the last one is real.
   *
   * ⚠ This field was read and thrown away in the first version, because §4.6's
   * table labels a page-header field *"Page Size (decompressed)"* and that
   * looked like the answer. **It is not**: measured across 512 data pages in
   * three drawings, that field equals the page's ON-DISK size every single time.
   */
  maxPageSize: number;
  /** 2 means compressed, 1 means not. */
  compressed: number;
  /** 0 = no, 1 = yes, 2 = unknown. */
  encrypted: number;
  pages: DwgSectionPage[];
}

/** One page of one section — an index into the page map, and where it lands. */
export interface DwgSectionPage {
  /** ⚠ An index into the SECTION PAGE MAP, not a file offset. */
  number: number;
  /** Compressed size of this page's data. */
  size: number;
  /** Where this page's bytes go in the decompressed section. */
  offset: number;
}

/** §4.5's fixed sizes, named so the arithmetic below reads as the table does. */
const SECTION_INFO_HEADER = 20;
const SECTION_DESCRIPTION = 0x20 + 64;
const SECTION_PAGE_ROW = 16;

/**
 * The data section map (§4.5's "Section Info"), decompressed and decoded.
 *
 * ⚠⚠ **The oracle here is that the names come out READABLE.** A wrong decode of
 * a 64-byte name field produces bytes, not `AcDb:Header` — and §4.5 lists the
 * names a 2004 file is expected to hold, so the decode can be checked against
 * the specification's own table rather than against itself.
 *
 * ⚠ `at` is the section map PAGE's address, which comes from the page map: the
 * system header names its id in `sectionMapId`, and `readDwgPageMap` gives the
 * address of every id. **Neither number is derived from the other.**
 */
export function readDwgSectionMap(bytes: Uint8Array, at: number): DwgSection[] | null {
  const header = readDwgPageHeader(bytes, at);
  if (!header || header.type !== DWG_SECTION_MAP_TYPE) return null;
  const payload = bytes.subarray(header.payloadAt, header.payloadAt + header.compressedSize);
  if (payload.length < header.compressedSize) return null;
  const plain = decompressDwgType2(payload, header.decompressedSize);
  if (!plain || plain.length < SECTION_INFO_HEADER) return null;

  const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const count = view.getUint32(0, true);
  const out: DwgSection[] = [];
  let i = SECTION_INFO_HEADER;
  for (let d = 0; d < count; d++) {
    if (i + SECTION_DESCRIPTION > plain.length) return null;
    const size = Number(view.getBigUint64(i, true));
    const pageCount = view.getUint32(i + 0x08, true);
    const maxPageSize = view.getUint32(i + 0x0c, true);
    const compressed = view.getUint32(i + 0x14, true);
    const encrypted = view.getUint32(i + 0x1c, true);
    // ⚠ A fixed 64-byte field, NUL-padded — trimmed at the first NUL rather
    // than by `trim()`, which would leave the padding in the string.
    const raw = plain.subarray(i + 0x20, i + 0x20 + 64);
    const end = raw.indexOf(0);
    const name = new TextDecoder("latin1").decode(end < 0 ? raw : raw.subarray(0, end));
    i += SECTION_DESCRIPTION;

    const pages: DwgSectionPage[] = [];
    for (let p = 0; p < pageCount; p++) {
      if (i + SECTION_PAGE_ROW > plain.length) return null;
      pages.push({
        number: view.getUint32(i, true),
        size: view.getUint32(i + 4, true),
        offset: Number(view.getBigUint64(i + 8, true)),
      });
      i += SECTION_PAGE_ROW;
    }
    out.push({ name, size, maxPageSize, compressed, encrypted, pages });
  }
  return out;
}

/** §4.6's data section page type. System pages use the two magics above. */
export const DWG_DATA_PAGE_TYPE = 0x4163043b;

/** §4.6's fixed 32-byte encrypted header on every data section page. */
export const DWG_DATA_PAGE_HEADER_LENGTH = 32;

export interface DwgDataPageHeader {
  type: number;
  sectionNumber: number;
  compressedSize: number;
  /** Where this page's bytes belong in the assembled section. */
  startOffset: number;
  /**
   * ⚠⚠ §4.6's table calls this *"Page Size (decompressed)"* and **in these files
   * it is the page's ON-DISK size** — 32-byte header, compressed data and
   * padding — matching the page map's row for the same page in **512 of 512**
   * pages across three drawings.
   *
   * ⚠ It is kept under a name that says what it measures rather than what the
   * table calls it. **The decompressed length comes from the section's
   * `maxPageSize`**, and reading this field as a decompression target produces a
   * stream that runs away — which is exactly what it did.
   */
  onDiskSize: number;
  payloadAt: number;
}

/**
 * ⚠⚠ **A DATA SECTION PAGE'S HEADER IS ENCRYPTED, AND THE KEY IS ITS OWN
 * ADDRESS.**
 *
 * §4.6: `secMask = 0x4164536b ^ offset`, then eight 32-bit words are XORed with
 * it. **So the same header at a different address decrypts differently** — which
 * is what makes a wrong page address produce garbage rather than a plausible
 * header, and is worth knowing when one does.
 *
 * ⚠ This is NOT the system header's obfuscation. That one uses a fixed LCG
 * keystream and protects nothing; this one is keyed on position. **Neither is
 * encryption in the sense `securityFlags` reports** — a file with no password
 * still has both.
 */
export function readDwgDataPageHeader(bytes: Uint8Array, at: number): DwgDataPageHeader | null {
  if (at < 0 || at + DWG_DATA_PAGE_HEADER_LENGTH > bytes.length) return null;
  const mask = (0x4164536b ^ at) >>> 0;
  const words = new Uint32Array(8);
  const view = new DataView(bytes.buffer, bytes.byteOffset + at, DWG_DATA_PAGE_HEADER_LENGTH);
  for (let j = 0; j < 8; j++) words[j] = (view.getUint32(j * 4, true) ^ mask) >>> 0;
  if (words[0] !== DWG_DATA_PAGE_TYPE) return null;
  return {
    type: words[0]!,
    sectionNumber: words[1]!,
    compressedSize: words[2]!,
    onDiskSize: words[3]!,
    startOffset: words[4]!,
    payloadAt: at + DWG_DATA_PAGE_HEADER_LENGTH,
  };
}

/**
 * Assemble one section's pages into the single logical stream §4.5 describes.
 *
 * ⚠⚠ **Two numbers from different places must agree, and they are the oracle:**
 * every page's `startOffset` in its own encrypted header must equal the offset
 * the SECTION MAP recorded for it. **The section map is compressed in one page
 * and the header is encrypted in another**, so agreement is not self-consistency.
 *
 * ⚠ §4.5's ZERO PAGES fall out rather than needing a rule: *"If a page contains
 * zeroes only, that page is not written to file."* The buffer is allocated at the
 * section's declared size and pages are placed at their offsets, so a gap stays
 * zero because nothing wrote to it.
 *
 * ⚠ Returns null on any disagreement rather than a partial stream. A section
 * assembled from most of its pages is not a smaller drawing — it is a stream
 * that will decode into nonsense somewhere nobody can predict.
 */
export function assembleDwgSection(
  bytes: Uint8Array,
  pages: readonly DwgPageEntry[],
  section: DwgSection,
): Uint8Array | null {
  const out = new Uint8Array(section.size);
  const byNumber = new Map(pages.map((p) => [p.number, p]));
  for (const page of section.pages) {
    const entry = byNumber.get(page.number);
    if (!entry) return null;
    const header = readDwgDataPageHeader(bytes, entry.address);
    if (!header) return null;
    // ⚠ THE ORACLE, checked rather than trusted: the section map and the page's
    // own encrypted header must place it identically.
    if (header.startOffset !== page.offset) return null;
    if (header.startOffset >= out.length) return null;

    const payload = bytes.subarray(header.payloadAt, header.payloadAt + header.compressedSize);
    if (payload.length < header.compressedSize) return null;
    /**
     * ⚠ §4.5: `Compressed` is 1 for no and 2 for yes. An uncompressed page is
     * copied straight in — and it is not hypothetical: `AcDb:AppInfo`,
     * `AcDb:Preview` and `AcDb:SummaryInfo` are all 1 in the real drawings.
     */
    /**
     * ⚠⚠ **The target is the SECTION's max page size, not anything in this
     * page's header.** Every page decompresses to exactly `maxPageSize`; the
     * section's own size says how much of the last one is real, and the rest is
     * padding that never reaches the stream.
     */
    const plain =
      section.compressed === 2
        ? decompressDwgType2(payload, section.maxPageSize)
        : payload.subarray(0, Math.min(payload.length, section.maxPageSize));
    if (!plain) return null;
    // ⚠ Only as much as the section still has room for — the final page of a
    // section shorter than one page is mostly padding.
    const take = Math.min(plain.length, out.length - header.startOffset);
    out.set(plain.subarray(0, take), header.startOffset);
  }
  return out;
}

/**
 * One row of the object map: where an object lives inside `AcDb:AcDbObjects`.
 *
 * ⚠ `offset` is an offset into the ASSEMBLED objects section — §23.2: *"offsets
 * are not absolute file addresses, but are instead offsets into the
 * AcDb:Objects logical section"*. An R15 reader's absolute addresses would be
 * meaningless here, because the section does not exist contiguously in the file.
 */
export interface DwgObjectLocation {
  /** The object's handle. Unique within the drawing, and how objects refer. */
  handle: number;
  /** Byte offset into the assembled `AcDb:AcDbObjects` section. */
  offset: number;
}

/**
 * ⚠ §23.1 says *"each section is cut off at a maximum length of 2032"* and the
 * largest size declared across the three real drawings is **2035**.
 *
 * ✅ **ANSWERED 2026-09-18 by writing the section back, and it is none of the
 * three readings this note used to offer.** 2032 is a **floor the last row steps
 * over**, not a ceiling: a row is added while the declared size — the two-byte
 * size short included — is still under 2032, and the row that crosses is written
 * anyway. That is why real sizes are 2032–2035 rather than a flat 2032.
 *
 * ⚠ Pinned from both sides in `dwgObjectMapWriter.test.ts`: the largest size any
 * section reached BEFORE its last row is 2031, and the smallest a full section
 * finished at is 2032 — so the constant lies in (2031, 2032], exactly one value.
 * Scored by section bytes across all 67: 2031 → 10, **2032 → 67**, 2033 → 12.
 *
 * ⚠⚠ The rival that nearly won was a different SHAPE rather than a different
 * number — *"add the row only if it fits under a ceiling"* — and it scored 45/67,
 * including **32 of 36 on one whole file** before drifting. Boundaries cascade, so
 * a file-level pass/fail or a sample of sections would have confirmed it.
 *
 * This remains a loose sanity bound HERE, because a reader should not refuse a
 * file over it; the writer is where the rule is enforced.
 *
 * ⚠⚠ **The check that the walk is correct is that it lands exactly on the
 * terminator.** §23.1 ends the run at *"the last empty (except the CRC)
 * section"*, and in all three files the final four bytes are `00 02` followed
 * by a CRC — so a correct stride consumes the section to the byte and a wrong
 * one cannot. A cap tuned until it passed would have proved nothing.
 */
const OBJECT_MAP_MAX_SECTION = 4096;

/**
 * The object map — §23, the table that says where every object is.
 *
 * ⚠⚠ **The map is the only thing that knows where an object starts — but the
 * reason given here was too strong, and is corrected.**
 *
 * What was measured before this was written is true: taking the first object's
 * size and stepping by it lands on a plausible size three or four times and then
 * on nonsense, in all three real files. The CONCLUSION drawn from it — that
 * objects "do not lie end to end" — does not follow, and a 2026-09-18 survey
 * refuted it. They do lie end to end; that stride was simply wrong. It omitted
 * the 2-byte CRC after each object and counted from the wrong side of the `MC`.
 *
 * ⚠ Verified independently from the object map: every offset is unique, the first
 * object begins at byte 4 after a 4-byte prologue, and the offsets tile the
 * section — 7 to 22 gaps over 4096 across 10,094 to 21,341 objects.
 *
 * ▶ None of which changes what this function is for. A walk needs the prologue,
 * the exact stride and every object to be undamaged; the map needs none of those.
 * **It stays the only supported route**, and the correction is recorded because a
 * wrong reason invites someone to re-derive it and reach a different answer.
 *
 * The structure is a run of sections, each opening with its own length as a
 * **big-endian** short — the one big-endian number in a format that is
 * otherwise little-endian everywhere — and closing with a CRC. Within a
 * section, handle and offset arrive as differences from the previous row, so
 * **a single mis-read row moves every object after it**, which is why the
 * handles being ascending is worth asserting rather than assuming.
 *
 * Returns `null` if the map does not terminate the way §23.1 says it does.
 */
export function readDwgObjectMap(data: Uint8Array): DwgObjectLocation[] | null {
  const locations: DwgObjectLocation[] = [];
  const bits = new DwgBits(data);
  let handle = 0;
  let offset = 0;
  let at = 0;

  while (at + 2 <= data.length) {
    // ⚠ BIG-endian, unlike every other number in the container.
    const size = (data[at]! << 8) | data[at + 1]!;
    if (size < 2 || size > OBJECT_MAP_MAX_SECTION || at + size + 2 > data.length) return null;
    // §23.1: the run ends at "the last empty (except the CRC) section". ⚠ It
    // must be the LAST thing in the section — a terminator reached early means
    // the stride drifted onto a `00 02` that happened to be inside a row.
    if (size === 2) return at + 4 === data.length ? locations : null;

    const end = at + size;
    bits.position = (at + 2) * 8;
    /**
     * ⚠⚠ **The running totals restart at every section**, so each section is
     * independently decodable. §23.1's pseudocode sets *"last handle"* and
     * *"last loc"* to zero ONCE, above the loop — **and the files disagree**:
     * `basement.dwg`'s section 1 opens with 103,735 and 1,867,338, which are
     * the totals section 0 finished on rather than deltas from them. Carrying
     * the totals across doubles every value from the second section onward,
     * which is how this was found: 599 rows pointing at real objects, then
     * 9,495 pointing past the end of the section.
     */
    handle = 0;
    offset = 0;
    while (bits.position < end * 8) {
      handle += bits.mc(); // ⚠ unsigned: §2.6, handles only ever increase
      offset += bits.mcs(); // ⚠ signed: §23.1, "location offsets can be negative"
      locations.push({ handle, offset });
    }
    at = end + 2; // the section, then its CRC
  }
  return null;
}

/**
 * The preamble every object opens with — §20.2's first three items.
 *
 * ⚠ `dataAt` is a BIT position, not a byte one: the object's data begins
 * wherever the type code happened to end, which is rarely a byte boundary.
 */
export interface DwgObjectPreamble {
  /** §20.2: *"Size of object, not including the CRC"*, in bytes. */
  size: number;
  /** §20.3's object type. Values from 500 up index the drawing's class list. */
  type: number;
  /** Bit offset, relative to `at`, where the object's own data starts. */
  dataAt: number;
}

/** §5.8's sentinel, which opens the `AcDb:Classes` section. */
const DWG_CLASSES_SENTINEL = [
  0x8d, 0xa1, 0xc4, 0xb8, 0xc4, 0xa9, 0xf8, 0xc5, 0xc0, 0xdc, 0xf4, 0x5f, 0xe7, 0xcf, 0xb6, 0x8a,
];

/** One row of §5.8's class list. */
export interface DwgClass {
  /**
   * ⚠⚠ **This is §20.3's TYPE CODE.** An object whose preamble reports a type
   * of 500 or more is naming a row of this list rather than one of the fixed
   * types, which is why nothing above 499 could be read at all until now.
   */
  number: number;
  /** *"ObjectDBX Classes"* for almost every built-in class. */
  appName: string;
  /** `AcDbLayout`, `AcDbMLeader` — the name a reader recognises. */
  cppClassName: string;
  /** `LAYOUT`, `MULTILEADER` — the name the DXF uses for the same thing. */
  dxfName: string;
  /** §5.8: `0x1F2` produces ENTITIES, `0x1F3` produces OBJECTS. */
  itemClassId: number;
  wasAZombie: boolean;
  proxyFlags: number;
}

/**
 * Reads §5.8's `AcDb:Classes` section — the list that gives every object type
 * code at or above 500 a name.
 *
 * ## ⚠⚠ Why this was blocked, and what actually blocked it
 *
 * A first attempt read the three names INLINE and drifted after nine records:
 * the budget is about 78 bits per record and reading the strings in the data
 * stream consumed nearly 100. §5.8 says it in its opening line — *"It contains
 * a new string stream for unicode string"* — and the field list marks them `TU`
 * without saying where `TU` lives. **The blocker was one sentence of prose above
 * the table, not the table.**
 *
 * ## The layout, as measured rather than as written
 *
 * §5.8 lists the header as sentinel, `RL` data size, `RL` total bits, `BL`
 * maximum class number, `B`. **Three files disagree with that: there are THREE
 * `RL`s**, the middle one zero in every file, and the bit size is the third.
 * Reading two puts the `BL` 32 bits early and gives a maximum class number in
 * the millions. The records then start at bit 259 in all three drawings.
 *
 * ⚠ **The string stream begins exactly where the data stream ends.** There is no
 * offset to compute and no trailing size to find: read every record's fixed
 * fields, and the cursor is standing on the first name. §20.1's backwards
 * mechanism does NOT apply here — it was tried first, and located a stream whose
 * contents decode to nothing.
 *
 * ## ⚠ The oracles, because a plausible class list is worse than none
 *
 * Four, and all four hold on all three drawings:
 *
 * 1. **Class numbers are consecutive from 500** to the maximum the header
 *    states — 287, 283 and 287 rows with not a gap in any of them.
 * 2. **Every `itemClassId` is `0x1F2` or `0x1F3`** and nothing else, which is
 *    the whole of §5.8's stated range for that field.
 * 3. **Every one of the 857 names is printable ASCII.** A stream located one bit
 *    out produces UTF-16 that is not.
 * 4. ⚠⚠ **The numbers PREDICT THE OBJECT MAP.** `MULTILEADER` resolves to 514
 *    (`0x202`), and `6200-004 GUEST ROOM.dwg` holds 116 objects of type `0x202`
 *    against 117 `MULTILEADER` records in its DXF twin. **That is the check that
 *    matters**: the other three say the read is self-consistent, and only this
 *    one says it is about the drawing.
 */
export function readDwgClasses(section: Uint8Array, version = "AC1032"): Map<number, DwgClass> | null {
  if (section.length < 32) return null;
  if (!DWG_CLASSES_SENTINEL.every((v, i) => section[i] === v)) return null;
  if (!dwgFormatOf(version).r2004) return readDwgClassesR2000(section);
  if (!dwgFormatOf(version).r2007) return readDwgClassesR2004(section);

  const head = new DwgBits(section.subarray(16));
  head.rl(); // size of the class data area, in bytes
  /**
   * ⚠⚠ **The middle `RL` is R2010+, and an R2007 file does not have it.**
   * §10.2 names it — *"R2010+ (only present if the maintenance version is
   * greater than 3!)"*, *"possibly the high 32 bits of a 64-bit size"* — which
   * is why §5.8, the R2007 chapter, lists only two. The real 2007 drawing agrees:
   * `b3 0b 00 00` then `97 5d 00 00`, 2,995 bytes and 23,959 bits, with no zero
   * between them. Read on AC1021, the zero consumed the bit count and the
   * maximum class number came out in the millions.
   */
  if (dwgIsR2010Plus(version)) head.rl(); // ⚠ Zero in all three R2010+ drawings.
  head.rl(); // total size, in bits
  const maxClassNumber = head.bl();
  head.b();
  /** ⚠ 259 in all three drawings — but derived, never assumed. */
  const dataStart = 16 * 8 + head.position;
  const count = maxClassNumber - 499;
  // ⚠ A drawing with no classes is possible; a negative or absurd count is a
  // misread header, and reading 2.6 million records is how that presents.
  if (count < 0 || count > 10_000) return null;

  const data = new DwgBits(section);
  data.position = dataStart;
  const rows: Omit<DwgClass, "appName" | "cppClassName" | "dxfName">[] = [];
  for (let i = 0; i < count; i++) {
    const number = data.bs();
    const proxyFlags = data.bs();
    const wasAZombie = data.b() === 1;
    const itemClassId = data.bs();
    data.bl(); // number of objects created of this type
    data.bl(); // DWG version
    data.bl(); // maintenance release version
    data.bl(); // unknown
    data.bl(); // unknown (normally 0)
    rows.push({ number, proxyFlags, wasAZombie, itemClassId });
  }
  if (data.exhausted) return null;

  /**
   * ⚠ **The names start HERE**, at the bit the data stream stopped on. Three
   * per row, in §5.8's order — application, C++ class, DXF name — and reading
   * them in any other order swaps `AcDbLayout` for `LAYOUT`, both of which are
   * strings and neither of which would look wrong.
   */
  const strings = new DwgBits(section);
  strings.position = data.position;
  const out = new Map<number, DwgClass>();
  for (const row of rows) {
    const appName = strings.tu();
    const cppClassName = strings.tu();
    const dxfName = strings.tu();
    if (strings.exhausted) return null;
    out.set(row.number, { ...row, appName, cppClassName, dxfName });
  }
  return out;
}

/**
 * §10.1's class list as R13–R2000 write it: after the sentinel an `RL` size,
 * then class records until the area is used up — `BS` number, `BS` version,
 * three inline `TV` names, the zombie `B`, the item class `BS`. No count and no
 * maximum: the size is the only bound.
 */
function readDwgClassesR2000(section: Uint8Array): Map<number, DwgClass> | null {
  const bits = new DwgBits(section);
  bits.position = 16 * 8;
  const size = bits.rl();
  const end = (20 + size) * 8;
  if (size < 0 || end > section.length * 8) return null;
  const out = new Map<number, DwgClass>();
  // ⚠ A record is at least 2+2+2·3+1+2 bits; stopping short of that leaves
  // the area's padding unread rather than read as a class.
  while (bits.position + 13 <= end) {
    const number = bits.bs();
    const proxyFlags = bits.bs(); // §10.1: "version – in R14, becomes a flag"
    const appName = bits.t();
    const cppClassName = bits.t();
    const dxfName = bits.t();
    const wasAZombie = bits.b() === 1;
    const itemClassId = bits.bs();
    if (bits.position > end) return null;
    out.set(number, { number, proxyFlags, appName, cppClassName, dxfName, wasAZombie, itemClassId });
  }
  return out;
}

/**
 * §10.2's class list as R2004 writes it — **a different record**, not a gated
 * variant: the header is `RL` size, `BS` maximum class number, two `RC` zeros
 * and a `B`; each class carries its three names INLINE as 8-bit `TV`s between
 * the proxy flags and the zombie bit.
 *
 * ⚠ The oracles are the four `readDwgClasses` names, and one more: the real 2004
 * drawing's classes must carry the numbers AND names of the same model's 2018
 * save (`dwgR2004Import.test.ts`).
 */
function readDwgClassesR2004(section: Uint8Array): Map<number, DwgClass> | null {
  const bits = new DwgBits(section);
  bits.position = 16 * 8;
  bits.rl(); // size of the class data area
  const maxClassNumber = bits.bs();
  bits.rc(); // 0
  bits.rc(); // 0
  bits.b(); // true
  const count = maxClassNumber - 499;
  if (count < 0 || count > 10_000) return null;
  const out = new Map<number, DwgClass>();
  for (let i = 0; i < count; i++) {
    const number = bits.bs();
    const proxyFlags = bits.bs();
    const appName = bits.t();
    const cppClassName = bits.t();
    const dxfName = bits.t();
    const wasAZombie = bits.b() === 1;
    const itemClassId = bits.bs();
    // ⚠⚠ FIVE `BL`s, as §5.8 (R2007) has them — NOT §10.2's `BL, BS, BS, BL,
    // BL`. The two read alike for small values (a `BS` and a `BL` both spend
    // `01` + 8 bits below 256), so nine classes agree either way and the tenth,
    // MLEADERSTYLE with a maintenance number of 286, is where §10.2 drifts.
    // Measured on the real 2004 drawing: all 32 classes, ending on the area's
    // last byte, only with five `BL`s.
    for (let k = 0; k < 5; k++) bits.bl();
    if (bits.exhausted) return null;
    out.set(number, { number, proxyFlags, appName, cppClassName, dxfName, wasAZombie, itemClassId });
  }
  return out;
}

/**
 * ⚠⚠ **THREE VERSION QUESTIONS THAT READ ALIKE, SIDE BY SIDE — BECAUSE THE
 * WRONG ONE HAS BEEN USED TWICE AND THE FILE IMPORTED BOTH TIMES.**
 *
 * ```
 *              AC1024   AC1027   AC1032
 *              R2010    R2013    R2018
 *  R2010Plus     yes      yes      yes
 *  R2013Plus      NO      yes      yes
 *  R2018Plus      NO       NO      yes
 * ```
 *
 * ⚠ **Every drawing to hand is AC1032 or AC1024**, so in practice these are
 * "all three true" or "only the first true" — and a predicate picked at random
 * is right on two thirds of the corpus. **That is what makes the mistake
 * survivable long enough to ship.**
 *
 * ⚠⚠ **The two that were got wrong, and what each cost:**
 *
 * - §20.4.1's `Has DS binary data` bit is **R2013+**, read as R2010+ — an
 *   `AC1024` drawing imported with 6,283 entities, every count correct and
 *   every coordinate wrong.
 * - §20.4.4's `Attribute type` byte is **R2018+**, read on R2010 — every
 *   ATTRIB and ATTDEF in that same drawing returned null, and the 272 attribute
 *   values rode on block references whose own count never changed, so the
 *   totals matched and the drawing arrived unlabelled.
 *
 * ⚠ **Neither failed loudly. Both produced a complete, plausible drawing**, and
 * the second survived the repair of the first, the completeness oracle, and
 * every entity count that had been checked. **When a field is version-gated,
 * read WHICH version off the specification line — never off what the reader
 * happens to be handed.**
 */
/**
 * ⚠⚠ **R2010 changed the object preamble in TWO places at once**, and a reader
 * that misses either produces types that look like types.
 *
 * §20.2 inserts `MC : Size in bits of the handle stream` before the type, and
 * §2.12 changes the type from a plain bit short to a bit pair followed by one
 * or two bytes. **Measured on `basement.dwg` (AC1032): reading it the pre-2010
 * way gives 329 distinct type codes of which 250 of 10,094 are below 100 —
 * plausible-looking numbers, none of them right.** Reading it correctly gives
 * 9,158 of 10,094 below 100, and the counts then match the DXF twin exactly.
 *
 * ⚠ `AC1024` is R2010 and `AC1032` is R2018; `AC1018` (R2004) is NOT R2010+.
 */
export const dwgIsR2010Plus = (version: string): boolean =>
  version === "AC1024" || version === "AC1027" || version === "AC1032";

/**
 * ⚠⚠ **R2013+ IS A SEPARATE QUESTION FROM R2010+, AND CONFLATING THEM BROKE
 * EVERY COORDINATE IN AN R2010 FILE.**
 *
 * §20.4.1 puts a `Has DS binary data` bit after the XDictionary flag for R2013
 * and later. `AC1024` is R2010 and does not have it; `AC1027` (R2013) and
 * `AC1032` (R2018) do. **One bit, and without the distinction an R2010 drawing
 * imports with every count correct and every coordinate wrong** — see
 * `readDwgCommonEntity`.
 */
export const dwgIsR2013Plus = (version: string): boolean =>
  version === "AC1027" || version === "AC1032";

/**
 * ⚠⚠ **AND R2018+ IS A THIRD QUESTION, WHICH COST EVERY ATTRIBUTE IN AN R2010
 * DRAWING.**
 *
 * §20.4.4 puts ATTRIB's `Attribute type` byte behind **R2018+**, not R2010+.
 * `readDwgAttribute` read it unconditionally, justified by a comment saying the
 * reader is *"only ever handed R2010+ files"* — **which is true and is about a
 * different version.** On `AC1024` there is no such byte: the reader consumed
 * the one after it, compared the wrong value against 1, and returned null for
 * every ATTRIB and ATTDEF in the file.
 *
 * ⚠ **The cost was invisible in every count that had been checked.** 81 ATTDEFs
 * showed up as `unreadable`, but the 272 attribute values sat on BLOCK
 * REFERENCES — 52 of them, every title block field, every drawing number — and
 * a blockref with no attributes is still a blockref, so the entity totals
 * matched and the drawing came in blank where it should have been labelled.
 *
 * ⚠⚠ **Third instance of one mistake**: `dwgIsR2010Plus`, `dwgIsR2013Plus` and
 * now this are three different questions that read alike, and each time the
 * wrong one was used the file still imported. **"The reader only sees R2010+"
 * is never the answer to "which versions have this field".**
 */
export const dwgIsR2018Plus = (version: string): boolean => version === "AC1032";

/**
 * ⛔⛔ **THE OBJECT FORMAT, AS THE THREE QUESTIONS AN R2004–R2007 FILE SPLITS.**
 *
 * The readers took one boolean, `r2010Plus`, and it answered two different
 * questions that agree on every R2010+ file and disagree on a 2007 one:
 *
 * | | AC1018 R2004 | AC1021 R2007 | AC1024+ R2010 |
 * |---|---|---|---|
 * | `r2007` — strings in a UTF-16 string stream (§20.1); material and shadow flags (§20.2); §20.4.22's flip arrows | no | **yes** | yes |
 * | `r2010` — the preamble's `MC` handle-stream size and bit-pair type (§2.12), no `RL`; visual-style bits; `BLL` image size; §20.4.22's version byte | no | **no** | yes |
 *
 * A 2007 object is R2007+ in its FIELDS and pre-R2010 in its PREAMBLE, so no
 * single boolean can read it. ⚠ `r2004` is here for the R2000 files that come
 * next: R2004+ adds the `XDic missing` bit and the `ENC` entity colour.
 *
 * ⚠⚠ `true` and `false` remain accepted and mean what they always meant —
 * R2010+ and R2004 — so the 10,000 tests written against them are unchanged.
 * **Every reader NAMES the parameter `fmt` and reads it through
 * {@link dwgFormat}; none tests it for truthiness**, because an object is
 * always truthy and `if (fmt)` would read every 2007 file as R2010.
 */
export interface DwgObjectFormat {
  /** R2004+ (AC1018 and later). */
  r2004: boolean;
  /** R2007+ (AC1021 and later): string stream, material/shadow flags. */
  r2007: boolean;
  /** R2010+ (AC1024 and later): the `MC`/bit-pair preamble, visual styles. */
  r2010: boolean;
}

/** `true` = R2010+, `false` = R2004, or the format itself. */
export type DwgFormatArg = boolean | DwgObjectFormat;

/** Normalise a reader's `fmt` argument. */
export function dwgFormat(arg: DwgFormatArg): DwgObjectFormat {
  if (typeof arg !== "boolean") return arg;
  return arg ? { r2004: true, r2007: true, r2010: true } : { r2004: true, r2007: false, r2010: false };
}

/** The object format a six-byte version string names. */
export function dwgFormatOf(version: string): DwgObjectFormat {
  const r2010 = dwgIsR2010Plus(version);
  const r2007 = r2010 || version === "AC1021";
  return { r2004: r2007 || version === "AC1018", r2007, r2010 };
}

/**
 * ⛔ **Whether Draft's reader has been CHECKED against a real drawing of this
 * version** — not whether it tries. Each of these was imported against the same
 * model saved as 2018 and matched it (`docs/formats/DWG_R2007.md`): AC1015 (the library
 * model's 2000 save), AC1018 (2004), AC1021 (2007), and R2010+ long before.
 */
export const dwgReaderVerified = (version: string): boolean => version === "AC1015" || dwgFormatOf(version).r2004;

/** What §20.1/§20.2's preamble says about an object's extent. */
export interface DwgObjectHead {
  /** §20.1's `MS`: bytes, not counting the CRC. */
  size: number;
  type: number;
  /** ABSOLUTE bit position where the handle stream begins — §20.1's "endbit". */
  handlesAt: number;
  /** ABSOLUTE bit position one past the object's last bit. */
  objectEnd: number;
}

/**
 * Reads an object's size, type and — R2000–R2007 — its `RL` from `bits`,
 * which must stand at the object's first bit. Leaves `bits` at the handle.
 *
 * ⚠⚠ **Where the handle stream begins is found TWO different ways**, and both
 * live here so no reader re-derives either:
 *
 * - **R2010+:** from the END. `size × 8` bits counted from after the `MC`,
 *   minus the `MC`'s handle-stream size (measured on 21 drawings; see
 *   `readDwgStringStream`).
 * - **R2000–R2007:** from the `RL` after the type — *"Size of object data in
 *   bits (number of bits before the handles), or the 'endbit'"* — **counted
 *   from after the `MS`**. Measured on the real 2007 drawing: from there, the
 *   string stream of every LAYER and LTYPE sampled names the layer (`0`,
 *   `Residential`, `Commercial` …) and linetype (`ByBlock`, `Continuous` …);
 *   counted from the object's first bit instead, none does.
 *
 * ⚠ Before this, a pre-R2010 object read NO `RL` at all and put the handle
 * stream at the object's END — both written from the document for R2004 and
 * never met by a file.
 */
export function readDwgObjectHead(bits: DwgBits, fmt: DwgFormatArg): DwgObjectHead | null {
  const v = dwgFormat(fmt);
  const size = bits.ms();
  if (size <= 0) return null;
  const origin = bits.position;
  if (v.r2010) {
    const handleStreamBits = bits.mc(); // ⚠ 0x40 is NOT a sign here
    const from = bits.position;
    /**
     * §2.12. ⚠ The bit pair is not a length: `1` means *"read the following
     * byte and add 0x1f0"*, which is how the two proxy types (0x1f2, 0x1f3)
     * reach a one-byte encoding.
     */
    const pair = bits.bb();
    const type = pair === 0 ? bits.rc() : pair === 1 ? bits.rc() + 0x1f0 : bits.rs() & 0xffff;
    const objectEnd = from + size * 8;
    return { size, type, handlesAt: objectEnd - handleStreamBits, objectEnd };
  }
  // §2.12: *"Until R2007, the object type was a bit short."*
  const type = bits.bs();
  const endbit = bits.rl();
  return { size, type, handlesAt: origin + endbit, objectEnd: origin + size * 8 };
}

/** Reads §20.2's preamble at a byte offset given by the object map. */
export function readDwgObjectPreamble(
  data: Uint8Array,
  at: number,
  fmt: DwgFormatArg,
): DwgObjectPreamble | null {
  if (at < 0 || at >= data.length) return null;
  const bits = new DwgBits(data.subarray(at));
  /**
   * ⚠ Only the size's own plausibility is checked here, NOT that the object
   * fits: the caller holds the assembled section and knows its length, and a
   * caller reading preambles out of a side table has neither. `dwgObjectMap`'s
   * twin test does that bound check itself, against the section size.
   */
  const head = readDwgObjectHead(bits, fmt);
  if (!head) return null;
  return { size: head.size, type: head.type, dataAt: bits.position };
}

/**
 * **§20.4.1's lineweight ENUM, in millimetres — or `null` for "look elsewhere".**
 *
 * ⛔⛔ **DWG stores an INDEX where DXF stores hundredths of a millimetre**, and
 * that difference is why `common.lineweight` was read from every entity since
 * this reader was written and applied to none of them. Measured 2026-09-09:
 * **6,247 of 6,247 entities in `basement.dwg` arrived `ByLayer`** while its DXF
 * twin carries **3,016 explicit widths** — so every per-entity width in every
 * DWG Draft has ever read was lost.
 *
 * ⚠⚠ **The values are the format's standard lineweight list, and they are the
 * SAME NUMBERS DXF group 370 uses** — 0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40,
 * 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211 in hundredths. That
 * is what makes this checkable rather than recalled: `dxfImport.inkOf` divides
 * group 370 by 100, this table divides the same list by 100, **and the DXF twin
 * of the same drawing then has to agree entity for entity.** It does — see
 * `dwgEntityInk.test.ts`.
 *
 * ⚠ `applyDwgLayer` refused to guess this table and said so: *"inventing the
 * table from memory would put a plausible wrong width on"* every line. It is not
 * invented here either — it is asserted against a file.
 *
 * ⛔⛔ **THE SENTINELS ARE 29, 30 AND 31 — NOT 28, 29 AND 30, WHICH IS WHAT
 * THIS DOCBLOCK SAID FOR A DAY AND NOTHING COULD CONTRADICT.** Measured
 * 2026-09-20 across the three twinned drawings, per entity type, against the
 * twins' group 370:
 *
 * | file | LINE | ARC | LWPOLYLINE | INSERT |
 * |---|---|---|---|---|
 * | `basement` | 4×1005 29×965 30×320 | 4×20 29×418 | 4×210 29×407 | 29×68 30×162 |
 * | `6200-004 GUEST ROOM` | 4×4020 29×563 30×12 | 4×80 29×138 | 4×840 29×848 | 29×303 30×6 |
 * | `Amalagtive_template` | 4×1005 29×192 30×12 | 4×20 29×53 | 4×210 29×147 | 29×12 30×6 |
 *
 * and the twins, cell for cell: **index 4 ↔ `370 15`, index 29 ↔ group 370
 * ABSENT (`BYLAYER`, −1), index 30 ↔ `370 -2` (`BYBLOCK`).** Twelve cells,
 * 11,532 entities, AC1024 and AC1032, every count exact. ⚠ `BYLWDEFAULT` (31)
 * is the one the corpus does NOT witness — no entity in any of the three twins
 * carries group 370 `-3` — so **31 is inferred from the two that are measured
 * and from the field's width**, and is labelled as inference at
 * {@link DWG_LINEWEIGHT_BYLWDEFAULT}.
 *
 * ⚠⚠ **A 5-BIT FIELD IS WHY IT IS 29/30/31 AND NOT 24/25/26.** §9 masks the
 * header's `CELWEIGHT` with `0x001F`, so the enum's domain is 0–31 and the three
 * sentinels sit at the TOP of it with 24–28 carrying no WIDTH — not immediately
 * after the 24 widths. ⛔ That is the shape a reader guessing from the list's
 * length gets wrong, and this repository guessed it.
 *
 * ⚠ **"Carries no width" is not "names nothing."** 28 is observed in real
 * drawings; see the withdrawal directly below.
 *
 * ⛔⛔ **"24–28 NAME NOTHING" IS WITHDRAWN — 28 IS IN REAL DRAWINGS.**
 * That sentence stood here for an hour. Measured 2026-09-20 over the BLOCK and
 * ENDBLK records of all 21 corpus files, which are entity-type records and
 * carry §20.4.1's lineweight `RC` like any other:
 *
 * | record | count | index |
 * |---|---|---|
 * | `*Model_Space` BLOCK | 21 | **29** |
 * | `*Paper_Space` BLOCK | 23 | **29** |
 * | every other BLOCK | 262 | **29** |
 * | `_ARCHTICK` BLOCK | 21 | **28** |
 * | ENDBLK | 306 / 21 | **29** / **28** |
 *
 * **`_ARCHTICK` — and only `_ARCHTICK` — carries 28, in 21 files of 21**, with
 * its ENDBLK. That is a property of one block, not an accident of one file.
 *
 * ⛔ **And nothing can say what it means.** DXF writes **no group 370 on BLOCK
 * or ENDBLK at all** — checked across all three twins, 506 such records, zero
 * 370s. *The oracle that settled 29 and 30 is structurally silent here*, so 28
 * is an observation with no reading.
 *
 * ⚠⚠ **This does not touch 29 or 30**, which are measured against the twin on
 * 11,532 DRAWN entities. It touches {@link DWG_LINEWEIGHT_BYLWDEFAULT}, whose
 * inference is now weaker than it was written — see there.
 *
 * ⚠ Anything the table cannot name is still `null`: **a byte this table cannot
 * name is a misread, not a hairline** — and `null` is now also the honest
 * answer for a byte that is real and unread.
 */
const DWG_LINEWEIGHTS_HUNDREDTHS = [
  0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200,
  211,
] as const;

/**
 * **§20.4.1's `BYLAYER` lineweight index — 29, measured, not recalled.**
 *
 * ⚠⚠ Named rather than written `29` at each site, because **every consumer of
 * this number is a place that used to hold a wrong one**: `dwgLineweightMm`'s
 * docblock said 28, and `dwgExport`'s entity default said **0, which is a real
 * width (0.00 mm) and not a sentinel at all.**
 *
 * ⚠ Its witness is {@link DWG_LINEWEIGHTS_HUNDREDTHS}'s table above and
 * `dwgEntityInk.test.ts`, which re-runs that measurement against the twins.
 */
export const DWG_LINEWEIGHT_BYLAYER = 29;

/** §20.4.1's `BYBLOCK` lineweight index — 30, measured; see the table above. */
export const DWG_LINEWEIGHT_BYBLOCK = 30;

/**
 * §20.4.1's `BYLWDEFAULT` lineweight index — 31.
 *
 * ⛔⛔ **INFERRED, AND A RIVAL ARRANGEMENT NOW HAS THE ONLY WITNESS.** 29 and 30
 * are each pinned by an exact per-type count against a DXF twin; **nothing in
 * the corpus carries entity group 370 `-3`**, so this rested on the other two
 * sitting at the top of a 5-bit field with `-3` the remaining value.
 *
 * ⚠⚠ **Then 28 turned up in real output** — `_ARCHTICK`'s BLOCK and ENDBLK, 21
 * files of 21, see the table above. So a sentinel block of **28/29/30 meaning
 * `BYLWDEFAULT`/`BYLAYER`/`BYBLOCK`** fits every measurement this repository
 * has, exactly as well as 29/30/31 does, **and it is the one with an observed
 * 28 in it while 31 has been seen nowhere.** *The rival is now better
 * evidenced than the incumbent.*
 *
 * ⛔ **31 is kept rather than swapped, and deliberately.** Swapping would trade
 * one unwitnessed guess for another that is merely more fashionable this hour —
 * `_ARCHTICK` having a DEFAULT lineweight is a guess about a block nobody has
 * inspected, not a reading of it. **What settles it is a drawing with an entity
 * set to Default and a DXF twin**, which is the same file the corpus has never
 * had.
 *
 * ⚠ Nothing depends on which is right: `dwgLineweightMm` answers `null` for 28
 * and 31 alike, no writer emits either, and the only consumer is the test that
 * pins this constant. **Said here so the next reader knows the coin is still in
 * the air** — *a number that follows from two measurements is not a third
 * measurement*, and one that a later observation argues against is less than
 * that.
 */
export const DWG_LINEWEIGHT_BYLWDEFAULT = 31;

/** §20.4.1's lineweight byte as millimetres, or `null` when it names no width. */
export function dwgLineweightMm(index: number): number | null {
  const hundredths = DWG_LINEWEIGHTS_HUNDREDTHS[index];
  return hundredths === undefined ? null : hundredths / 100;
}

/**
 * **§20.4.1's index as DXF group 370 spells it** — hundredths, or −1/−2/−3.
 *
 * ⚠⚠ **NOT A SECOND TABLE. It is derived** from `dwgLineweightMm` and the three
 * constants above, so the two formats' spellings cannot drift apart: change the
 * widths or move a sentinel and this moves with them. *The whole defect this
 * function exists after was one table's sentinels being named in prose in four
 * places and measured in none.*
 *
 * ⚠ `null` for an index this table cannot name — 24–28 and anything above 31.
 * ⚠⚠ For **28** that is *no reading*, not *no meaning*: it is in real
 * drawings on `_ARCHTICK`, 21 files of 21, and DXF writes no group 370 on BLOCK
 * or ENDBLK at all, so this function is structurally unable to spell it. See
 * the withdrawal on `DWG_LINEWEIGHTS_HUNDREDTHS`.
 *
 * ⛔ **Its consumers are the two cross-format oracles**, `dwgEntityInk.test.ts`
 * and `dwgHeaderSection.test.ts`, and it is written here rather than in either
 * of them because *both* need it and a copy in each is the shape that failed.
 * **It is not on any import or export path** — Draft never writes a DXF from a
 * DWG — and that is said out loud so it is not mistaken for a wired producer.
 */
export function dwgLineweightToDxf370(index: number): number | null {
  if (index === DWG_LINEWEIGHT_BYLAYER) return -1;
  if (index === DWG_LINEWEIGHT_BYBLOCK) return -2;
  if (index === DWG_LINEWEIGHT_BYLWDEFAULT) return -3;
  const mm = dwgLineweightMm(index);
  return mm === null ? null : Math.round(mm * 100);
}

/**
 * **What §20.4.1's two linetype-flag bits say, when they say it without a handle.**
 *
 * ⛔⛔ **Per-entity linetype was not read at all.** `basement.dwg` has **169
 * entities flagged CONTINUOUS and 51 naming a linetype by handle** — 50 of them
 * `HIDDEN`, which is exactly what its DXF twin reports — and every one of them
 * arrived `ByLayer`. A hidden line on a continuous layer drew solid.
 *
 * ⚠ The four codes are §20.4.1's: `0` ByLayer, `1` ByBlock, `2` Continuous, `3`
 * a handle in the object's handle stream. **`0` and `3` return `null` for
 * different reasons** — the first because ByLayer is Draft's own default and
 * writing it would be an override meaning "no override", the second because the
 * answer is not in these two bits at all and only the caller has the table.
 * *Returning null for both is right and the reasons must not be merged.*
 */
export function dwgLinetypeFlagName(flags: number): string | null {
  if (flags === 1) return "ByBlock";
  if (flags === 2) return "Continuous";
  return null;
}

/** §20.4.1's linetype code meaning *"the name is behind a handle"*. */
export const DWG_LTYPE_BY_HANDLE = 3;

/**
 * **An entity's own colour as a hex string, or `null` for "look elsewhere".**
 *
 * ⚠⚠ Mirrors `dxfImport.inkOf` deliberately, in both rules: an explicit RGB
 * beats a palette index, and **256 (`ByLayer`) and 0 (`ByBlock`) are not
 * COLOURS** — they mean look at the layer or the block. A DWG and its DXF twin
 * cannot come out different colours if the two readers apply the same two
 * rules, and `dwgEntityInk.test.ts` is what says they do.
 *
 * ⛔ **`null` is "not a colour", NOT "ByLayer"** — this said both meant
 * something *"Draft does natively"*, and the caller left the field absent for
 * both, which is ByLayer. ByBlock is now set by the caller (`dwgImport.ts`),
 * which is where the entity is; this function still answers only colours.
 */
export function dwgEntityColour(index: number, rgb: number | null): string | null {
  // ⚠ RGB FIRST: §2.11 sets 0x8000 when an explicit true colour follows, and an
  // exact colour beats a palette entry — `inkOf`'s 420-over-62 rule, one format
  // over.
  if (rgb !== null) return `#${(rgb & 0xffffff).toString(16).padStart(6, "0")}`;
  /**
   * ⚠⚠ **REDUNDANT TODAY AND KEPT ON PURPOSE — a mutation proved it inert.**
   * Deleting this line kills no test, because `aciToHex` already answers `null`
   * for both 0 and 256: they are outside the 1–255 palette. **But that is a fact
   * about the PALETTE'S RANGE, and 256 = ByLayer / 0 = ByBlock are facts about
   * the FORMAT.** Leaning on the first to express the second is an unstated
   * dependency — a palette that ever gained an entry at 256 would silently turn
   * every ByLayer entity into a colour.
   *
   * ⚠ So the dependency is PINNED instead of assumed: `dwgEntityInk.test.ts`
   * asserts `aciToHex(0)` and `aciToHex(256)` are null, and that test fails the
   * day this line stops being redundant. *A guard that cannot be killed is
   * either pointless or leaning on something — say which.*
   */
  if (index === 256 || index === 0) return null;
  return aciToHex(index);
}

/** §20.4.1's common entity data — the fields every entity carries. */
export interface DwgCommonEntity {
  /** §20.3's type code. */
  type: number;
  /** ⚠ The entity's own handle. It must equal the one the object map gave it. */
  handle: number;
  /** ACI index, or the RGB if the colour was a complex one. */
  color: number;
  rgb: number | null;
  /**
   * §2.11's TRANSPARENCY word, present only when the `ENC` set flag `0x2000`.
   *
   * ⚠⚠ **`enc()` has decoded this since it was written and the caller's object
   * literal had no slot for it** — the fourth producer-with-no-consumer this
   * reader has produced, after the layer table's ink, §20.2's invisibility and
   * the entity's own ink, and found the same way. `dwgEntityWriter.ts` names it
   * as the field *"`readDwgCommonEntity` throws away"*; this is that hole
   * closed.
   *
   * ⚠ It is the RAW word, not a fraction — byte 3 is a flag and byte 0 is an
   * alpha. `decodeTransparency` in `engine/color/transparency.ts` is the one
   * place that knows the layout, shared with the DXF path so a drawing and its
   * twin cannot disagree.
   *
   * ⚠ **332 of `basement.dwg`'s 2,290 LINEs carry one, and 16 of 40 on a file
   * two generations older** — so this is present in both generations, not an
   * R2018 novelty.
   */
  transparency: number | null;
  ltypeScale: number;
  invisible: boolean;
  lineweight: number;
  /**
   * §20.4.1's *"Graphic present Flag"*, and what follows it is **not** a plain
   * length-prefixed blob — the row points at *"the section on Proxy Entity
   * Graphics"*.
   *
   * ⚠ Returned rather than only consumed, because the question *"does this bit
   * ever read 1?"* is the only way to tell a format fact from a reading error,
   * and a caller cannot ask it otherwise. **Wanting a value a function does not
   * return is a reason to change the function, not to write a second one** —
   * which is a lesson this file cost a day to learn.
   */
  hasGraphics: boolean;
  /** Chapter 28's EED blocks, by APPID handle; absent when the entity has none. */
  eed?: DwgEedBlock[];
  /**
   * ⚠ What the HANDLE STREAM contains. §20.4.2's list is almost entirely
   * conditional, and every condition is a flag from the data stream — so the
   * handle stream cannot be read without these, and they are carried rather
   * than re-derived.
   */
  refs: {
    /** §20.4.1's entmode. 0 means an owner handle is present. */
    entmode: number;
    reactors: number;
    /** 1 means NO xdictionary handle is stored. */
    xdicMissing: boolean;
    /**
     * R13–R2000 only: §20.4.1's `Nolinks` was 0, so §20.4.2's PREVIOUS and NEXT
     * entity handles sit between the xdictionary and the layer. Absent (false)
     * on R2004+, which has no such bit.
     */
    links?: boolean;
    /** §2.11's 0x4000 — an AcDbColor handle follows in the handle stream. */
    colorBook: boolean;
    /** 3 means a handle is stored; anything else is a named default. */
    ltypeFlags: number;
    plotstyleFlags: number;
    materialFlags: number;
    visualStyles: [boolean, boolean, boolean];
  };
}

/** One application's EED: the APPID's handle and its data items' bytes. */
export interface DwgEedBlock {
  app: number;
  data: Uint8Array;
}

/**
 * Chapter 28's EED data items as the DXF codes they are written as (`1000` +
 * the item's own code) — a string, a brace (`"{"`/`"}"`), a number, or a
 * handle in hex — or null when the bytes run out mid-item.
 *
 * ⚠ A string is `RS` length then UTF-16 from R2007, and `RC` length, `RS` code
 * page and bytes before it — the version is the caller's.
 */
export function dwgEedItems(data: Uint8Array, r2007Plus: boolean): { code: number; value: string | number }[] | null {
  const out: { code: number; value: string | number }[] = [];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 0;
  const need = (n: number) => at + n <= data.length;
  while (at < data.length) {
    const code = data[at++]!;
    switch (code) {
      case 0: {
        if (r2007Plus) {
          if (!need(2)) return null;
          const n = view.getUint16(at, true);
          at += 2;
          if (!need(n * 2)) return null;
          let text = "";
          for (let k = 0; k < n; k++) text += String.fromCharCode(view.getUint16(at + k * 2, true));
          at += n * 2;
          out.push({ code: 1000, value: text });
        } else {
          if (!need(3)) return null;
          const n = data[at]!;
          at += 3;
          if (!need(n)) return null;
          let text = "";
          for (let k = 0; k < n; k++) text += String.fromCharCode(data[at + k]!);
          at += n;
          out.push({ code: 1000, value: text });
        }
        break;
      }
      case 2:
        if (!need(1)) return null;
        out.push({ code: 1002, value: data[at++] === 0 ? "{" : "}" });
        break;
      case 3:
      case 5: {
        if (!need(8)) return null;
        let hex = "";
        for (let k = 0; k < 8; k++) hex += data[at + k]!.toString(16).padStart(2, "0");
        at += 8;
        out.push({ code: 1000 + code, value: hex.replace(/^0+(?=.)/, "").toUpperCase() });
        break;
      }
      case 4: {
        if (!need(1)) return null;
        const n = data[at++]!;
        if (!need(n)) return null;
        at += n;
        out.push({ code: 1004, value: n });
        break;
      }
      case 10:
      case 11:
      case 12:
      case 13:
        if (!need(24)) return null;
        out.push({ code: 1000 + code, value: view.getFloat64(at, true) });
        at += 24;
        break;
      case 40:
      case 41:
      case 42:
        if (!need(8)) return null;
        out.push({ code: 1000 + code, value: view.getFloat64(at, true) });
        at += 8;
        break;
      case 70:
        if (!need(2)) return null;
        out.push({ code: 1070, value: view.getInt16(at, true) });
        at += 2;
        break;
      case 71:
        if (!need(4)) return null;
        out.push({ code: 1071, value: view.getInt32(at, true) });
        at += 4;
        break;
      default:
        return null;
    }
  }
  return out;
}

/**
 * Reads §20.4.1's common entity data, leaving `bits` at the entity's own fields.
 *
 * ⚠⚠ **THREE THINGS IN THE DOCUMENT ARE WRONG OR EASY TO READ WRONG HERE, AND
 * ALL THREE PRODUCE COORDINATES RATHER THAN ERRORS.**
 *
 * 1. **`RL : Size of object data in bits` is R2000–R2007 ONLY.** §20.2 lists it
 *    under *"R2000+ Only"*; §20.1 gets it right. On an R2010+ file the extra 32
 *    bits displace everything, and the first field to notice is the entity's own
 *    handle — which is how this was caught: **0 of 10,094 handles matched the
 *    object map with the RL, and 10,094 of 10,094 without it.**
 * 2. ⚠⚠ **§20.4.1's R2013+ "Has DS binary data" bit is NOT PRESENT** in
 *    `basement.dwg`, which is `AC1032` — R2018, well past R2013 — **and which
 *    does carry an `AcDb:AcDsPrototype_1b` section**. Measured, not explained:
 *    with the bit read, 0 of 2,290 lines decode; without it, all 2,290 decode
 *    to the exact endpoints their DXF twin records. The control is kept in the
 *    test so the claim stays falsifiable.
 * 3. §20.2's three R2010+ visual-style bits ARE present, though §20.4.1 omits
 *    them. Three bits either way is the difference between a coordinate and a
 *    number near 10^106.
 */
export function readDwgCommonEntity(
  bits: DwgBits,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): DwgCommonEntity | null {
  const v = dwgFormat(fmt);
  // ⚠ NO `RL` on R2010+, and ⚠⚠ an `RL` on R2000–R2007 — see (1) above and
  // `readDwgObjectHead`, which reads both the one way.
  const head = readDwgObjectHead(bits, v);
  if (!head) return null;
  const type = head.type;
  const self = bits.handle();
  if (self.code !== 0) return null;

  /**
   * Chapter 28's EED: *"|Length|Application handle|Data items|"*, repeating
   * *"until a length of zero is found"*. ⚠ 1,767 of this drawing's 2,290 lines
   * carry EED, so skipping the whole entity when it is present — as a first
   * draft did — would have discarded three quarters of the geometry while
   * looking like it worked.
   */
  /**
   * ⚠ KEPT since 0.6.7, application by application — a dimension's `DSTYLE`
   * overrides live here (`dwgEedItems`). Copied out because the items are not
   * byte-aligned in the stream.
   */
  const eed: DwgEedBlock[] = [];
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    const app = bits.handle().value;
    const data = new Uint8Array(length);
    for (let k = 0; k < length; k++) data[k] = bits.rc();
    eed.push({ app, data });
  }

  // §20.2's graphic image, sized BLL on R2010+ and RL before it.
  const hasGraphics = bits.b() === 1;
  if (hasGraphics) {
    const length = v.r2010 ? bits.bll() : bits.rl();
    if (length < 0 || length > 1 << 26) return null;
    for (let k = 0; k < length; k++) bits.rc();
  }

  const entmode = bits.bb();
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  const xdicMissing = dwgFormat(fmt).r2004 ? bits.b() === 1 : false /* §20.1: R2004+ */;
  /**
   * ⚠⚠ **§20.4.1's R2013+ `Has DS binary data` bit — and `Nolinks` is NOT
   * PRESENT AT ALL.**
   *
   * The section lists three bits here: `XDic Missing` (R2004+), `Has DS binary
   * data` (R2013+) and `Nolinks` (common). **Measured across three drawings, an
   * `AC1032` file needs two and an `AC1024` file needs one** — which is the
   * xdic bit plus the DS bit where the version has it, and no `Nolinks` in
   * either. §20.4.1 half-says so itself: *"For R2004+ this always has value 1
   * (links are not used)"*.
   *
   * ⚠ **This was read as `xdic` + `Nolinks` for a day.** That gives the right
   * bit COUNT for R2018 and the wrong one for R2010, so `basement.dwg` verified
   * on 2,290 endpoints while `6200-004 GUEST ROOM.dwg` produced 6,283 entities
   * with every count right and every coordinate wrong. **A right answer with a
   * wrong reason survives every oracle here, and then decides the next file.**
   */
  if (r2013Plus) bits.b();
  /**
   * ⚠⚠ **R2000 is not R2004 here, twice.** §20.4.1's `Nolinks` bit is present
   * (*"For R2004+ this always has value 1"* — and R2004+ files do not carry it,
   * measured above), and the colour is §2.11's R15 `CMC`: a bare `BS` index, not
   * the `ENC` word with its RGB and transparency flags.
   */
  const links = !v.r2004 && bits.b() === 0;
  const color = v.r2004 ? bits.enc() : { index: bits.bs(), rgb: null, transparency: null, book: false };
  const ltypeScale = bits.bd();
  const ltypeFlags = bits.bb();
  const plotstyleFlags = bits.bb();
  let materialFlags = 0;
  let visualStyles: [boolean, boolean, boolean] = [false, false, false];
  // ⚠⚠ TWO gates, not one: material and shadow are R2007+, the visual
  // styles R2010+. A 2007 entity has the first pair and not the second.
  if (v.r2007) {
    materialFlags = bits.bb();
    bits.rc(); // shadow flags
  }
  if (v.r2010) visualStyles = [bits.b() === 1, bits.b() === 1, bits.b() === 1];
  const invisible = (bits.bs() & 1) === 1;
  const lineweight = bits.rc();
  return {
    type,
    handle: self.value,
    ...(eed.length ? { eed } : {}),
    color: color.index,
    rgb: color.rgb,
    transparency: color.transparency,
    ltypeScale,
    invisible,
    hasGraphics,
    lineweight,
    refs: {
      entmode,
      reactors,
      xdicMissing,
      links,
      colorBook: color.book,
      ltypeFlags,
      plotstyleFlags,
      materialFlags,
      visualStyles,
    },
  };
}

/** §20.4.21's LINE. */
export interface DwgLine {
  start: [number, number, number];
  end: [number, number, number];
  thickness: number;
  extrusion: [number, number, number];
}

/**
 * Reads one LINE — §20.4.21, R2000+ form.
 *
 * ⚠ The end point is stored as three `DD`s **defaulting to the start point's
 * components**, which is why a wall's second endpoint costs four bytes and not
 * eight. A reader that treated the default as 0 would put one end of every
 * axis-aligned line at the origin, and the drawing would still look like a
 * drawing from far enough away.
 */
export function readDwgLine(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; line: DwgLine; dataEnd: number } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x13) return null;
  // ⚠ R2000+: one bit says both Z's are zero and then neither is stored.
  const flatZ = bits.b() === 1;
  const sx = bits.rd();
  const ex = bits.dd(sx);
  const sy = bits.rd();
  const ey = bits.dd(sy);
  const sz = flatZ ? 0 : bits.rd();
  const ez = flatZ ? 0 : bits.dd(sz);
  const line = { start: [sx, sy, sz] as [number, number, number], end: [ex, ey, ez] as [number, number, number], thickness: bits.bt(), extrusion: bits.be() };
  return { common, line, dataEnd: bits.position };
}

/** §20.4.18's ARC. ⚠ Angles are RADIANS here; the DXF prints degrees. */
export interface DwgArc {
  center: [number, number, number];
  radius: number;
  startAngle: number;
  endAngle: number;
  thickness: number;
  extrusion: [number, number, number];
}

/** Reads one ARC — §20.4.18. */
export function readDwgArc(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; arc: DwgArc; dataEnd: number } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x11) return null;
  /**
   * ⚠ The order is centre, radius, thickness, extrusion, THEN the two angles —
   * the thickness and extrusion sit in the middle of the geometry rather than
   * after it, as they do in LINE. Reading the angles straight after the radius
   * gives two plausible angles from the wrong bits.
   */
  const center = bits.bd3();
  const radius = bits.bd();
  const thickness = bits.bt();
  const extrusion = bits.be();
  const arc = { center, radius, thickness, extrusion, startAngle: bits.bd(), endAngle: bits.bd() };
  return { common, arc, dataEnd: bits.position };
}

/** §20.4.85's LWPLINE — DXF's LWPOLYLINE. */
export interface DwgLwPolyline {
  /** §20.4.85's group 70 flag word, which decides which fields are present at all. */
  flag: number;
  points: [number, number][];
  bulges: number[];
  widths: [number, number][];
  constWidth: number;
  elevation: number;
  thickness: number;
  extrusion: [number, number, number];
}

/**
 * Reads one LWPOLYLINE — §20.4.85.
 *
 * ⚠⚠ **Almost every field in this entity is conditional on the flag word**, and
 * the conditions are not in flag-bit order: the record stores `4` (const width),
 * then `8` (elevation), then `2` (thickness), then `1` (normal), then the vertex
 * count, then `16`, `1024` and `32`. **Reading the flags in numerical order
 * would consume the same number of bits in the common case and the wrong ones
 * whenever more than one is set.**
 */
export function readDwgLwPolyline(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; polyline: DwgLwPolyline; dataEnd: number } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x4d) return null;

  const flag = bits.bs();
  const constWidth = (flag & 4) !== 0 ? bits.bd() : 0;
  const elevation = (flag & 8) !== 0 ? bits.bd() : 0;
  const thickness = (flag & 2) !== 0 ? bits.bd() : 0;
  const extrusion: [number, number, number] = (flag & 1) !== 0 ? bits.bd3() : [0, 0, 1];
  const numPoints = bits.bl();
  if (numPoints < 0 || numPoints > 1 << 22) return null;
  const numBulges = (flag & 16) !== 0 ? bits.bl() : 0;
  // §20.4.85: *"R2010+: If (flag & 1024) vertexIdCount"*.
  const numVertexIds = dwgFormat(fmt).r2010 && (flag & 1024) !== 0 ? bits.bl() : 0;
  const numWidths = (flag & 32) !== 0 ? bits.bl() : 0;
  if ([numBulges, numVertexIds, numWidths].some((n) => n < 0 || n > 1 << 22)) return null;

  /**
   * ⚠⚠ R2000+ stores the FIRST vertex raw and every one after it as a pair of
   * `DD`s **defaulting to the PREVIOUS vertex**, not to the first. A polyline is
   * a chain of small steps, which is exactly what that encoding is for — and a
   * reader that defaulted to the first point would draw a star from vertex one
   * instead of a run of walls.
   */
  const points: [number, number][] = [];
  if (numPoints > 0) {
    let [x, y] = bits.rd2();
    points.push([x, y]);
    for (let i = 1; i < numPoints; i++) {
      x = bits.dd(x);
      y = bits.dd(y);
      points.push([x, y]);
    }
  }
  const bulges: number[] = [];
  for (let i = 0; i < numBulges; i++) bulges.push(bits.bd());
  for (let i = 0; i < numVertexIds; i++) bits.bl();
  const widths: [number, number][] = [];
  for (let i = 0; i < numWidths; i++) widths.push(bits.bd2());

  return {
    common,
    polyline: { flag, points, bulges, widths, constWidth, elevation, thickness, extrusion },
    dataEnd: bits.position,
  };
}

/** §20.4.40's SPLINE. */
export interface DwgSpline {
  /** §20.4.40: *"2 for fitpts only, 1 for ctrlpts/knots"*. */
  scenario: number;
  degree: number;
  rational: boolean;
  closed: boolean;
  periodic: boolean;
  knots: number[];
  controlPoints: [number, number, number][];
  weights: number[];
  fitPoints: [number, number, number][];
  /**
   * ⚠ Scenario 2 only: §20.4.40's beginning and ending tangent VECTORS,
   * *"(normalized)"*. **Draft stores tangents as angles**, so the conversion is
   * the importer's — and a zero vector means the curve has no tangent
   * constraint at that end rather than one pointing along +X.
   */
  startTangent: [number, number, number];
  endTangent: [number, number, number];
}

/**
 * Reads one SPLINE — §20.4.40.
 *
 * ⚠⚠ **A spline's control points can be right while its knots are wrong and the
 * curve still looks like a curve.** So this reader is checked structurally
 * before it is checked against the twin: for a B-spline,
 * **`numknots === numctrlpts + degree + 1`**, an identity the DXF cannot
 * confirm because the DXF prints knots too and both sides could be read the
 * same wrong way.
 *
 * ⚠ `r2013Plus` gates §20.4.40's two extra `BL`s. It is a SEPARATE question
 * from the version string: `basement.dwg` is `AC1032` — R2018 — and does not
 * carry §20.4.1's R2013 flag bit. **What the file does is the authority, and the
 * knot identity is what settles it here.**
 */
export function readDwgSpline(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; spline: DwgSpline; dataEnd: number } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x24) return null;

  let scenario = bits.bl();
  let r2013Closed = false;
  if (r2013Plus) {
    const splineFlags = bits.bl();
    const knotParameter = bits.bl();
    /**
     * ⚠⚠ **R2013 OVERRIDES THE SCENARIO THE STREAM JUST STATED.** §20.4.40:
     * *"The scenario flag becomes 1 if the knot parameter is Custom or has no
     * fit data, otherwise 2."*
     *
     * ⚠ In `basement.dwg` **all 1,769 splines say scenario 1**, and 16 of them
     * mean 2: their knot parameter is Chord and their flags carry *"method fit
     * points"*. Believing the stated value gave those 16 **222 knots and ZERO
     * control points** — a shape that is not a spline at all, and the only
     * reason it was caught is that the knot identity was checked before any
     * coordinate was compared.
     *
     * ⚠ Their DXF twins carry 15 knots and 11 control points as well as 9 fit
     * points, because the exporting application writes the derived curve into
     * DXF. **The DWG stores only the fit points. That is the two formats holding
     * different things, not a reader losing something.**
     */
    if ((knotParameter === 15 /* Custom */) || (splineFlags & 1) === 0) scenario = 1;
    else scenario = 2;
    // ⚠ §20.4.40: "Is closed = 4. At this point the regular spline flags closed
    // bit is made equal to this bit." Scenario 1 overwrites it below from its
    // own field; scenario 2 has no such field and this is the only source.
    r2013Closed = (splineFlags & 4) !== 0;
  }
  const degree = bits.bl();
  if (degree < 1 || degree > 32) return null;

  let rational = false;
  let closed = r2013Closed;
  let periodic = false;
  let numKnots = 0;
  let numControl = 0;
  let numFit = 0;
  let weighted = false;

  let startTangent: [number, number, number] = [0, 0, 0];
  let endTangent: [number, number, number] = [0, 0, 0];
  if (scenario === 2) {
    bits.bd(); // fit tolerance
    startTangent = bits.bd3();
    endTangent = bits.bd3();
    numFit = bits.bl();
  } else if (scenario === 1) {
    rational = bits.b() === 1;
    closed = bits.b() === 1;
    periodic = bits.b() === 1;
    bits.bd(); // knot tolerance
    bits.bd(); // control tolerance
    numKnots = bits.bl();
    numControl = bits.bl();
    // ⚠ §20.4.40: *"Seems to be an echo of the 4 bit on the flag"* — it is what
    // says whether a weight follows each control point.
    weighted = bits.b() === 1;
  } else {
    return null;
  }
  if ([numKnots, numControl, numFit].some((n) => n < 0 || n > 1 << 22)) return null;

  const knots: number[] = [];
  for (let i = 0; i < numKnots; i++) knots.push(bits.bd());
  const controlPoints: [number, number, number][] = [];
  const weights: number[] = [];
  for (let i = 0; i < numControl; i++) {
    controlPoints.push(bits.bd3());
    if (weighted) weights.push(bits.bd());
  }
  const fitPoints: [number, number, number][] = [];
  for (let i = 0; i < numFit; i++) fitPoints.push(bits.bd3());

  return {
    common,
    spline: {
      scenario,
      degree,
      rational,
      closed,
      periodic,
      knots,
      controlPoints,
      weights,
      fitPoints,
      startTangent,
      endTangent,
    },
    dataEnd: bits.position,
  };
}

/**
 * **Every handle an object names, resolved to an absolute handle.**
 *
 * ⛔⛔ **A LAYER's LINETYPE lives here and nowhere else**, and until 2026-09-09
 * nothing read it: **every layer of every DWG Draft imported was `Continuous`**,
 * so a HIDDEN layer drew solid. `basement.dwg`'s twin says 52 of its 108 layers
 * are hidden, dashed, centre or phantom.
 *
 * ⚠⚠ **The ORDER of §20.4.54's handle list is deliberately NOT relied on.** The
 * prescription is parent, reactors, xdictionary, external-ref block, plotstyle,
 * material, linetype — several of them conditional on flags, and getting the
 * conditions wrong yields a plausible handle that names the wrong object. **So
 * this returns them all and the caller resolves by what they POINT AT**: only an
 * LTYPE record is in the linetype table, so the lookup cannot pick the wrong
 * one. Measured on 666 layers across two drawings: every one resolved, and every
 * name agrees with the DXF twin.
 *
 * ⚠ §2.13's relative codes are resolved against `self` — 6 is *self + 1*, 8 is
 * *self − 1*, and 0xA/0xC carry an offset. A reader taking the raw value would
 * get absolute handles right and relative ones silently wrong.
 *
 * ⚠⚠ **THOSE FOUR BRANCHES ARE UNEXERCISED BY THIS CORPUS, and a mutation says
 * so** — reading code 6 raw kills no test. Measured 2026-09-09 over 666 layers:
 * the only codes present are **3, 4 and 5, all absolute**, and the linetype
 * resolves through code 5 every time. They are implemented because §2.13 defines
 * them and other object types do use them, **not because anything here proves
 * them right.** *Written down so their survival is not read as coverage.*
 *
 * ⚠ The handle stream is located exactly as `readDwgStringStream` locates the
 * string stream, including the one-byte subtlety that note records: the size
 * counts from AFTER the R2010+ handle-stream-size field.
 */
export function dwgObjectHandles(data: Uint8Array, fmt: DwgFormatArg, self: number): number[] {
  const frame = readDwgObjectHead(new DwgBits(data), fmt);
  if (!frame) return [];
  const { objectEnd, handlesAt: start } = frame;
  if (start < 0 || objectEnd > data.length * 8) return [];
  const bits = new DwgBits(data);
  bits.position = start;
  const out: number[] = [];
  // ⚠ A handle is at least 8 bits (4 code + 4 length); stopping short of that
  // avoids reading a partial one off the end of the stream.
  while (bits.position + 8 <= objectEnd) {
    const h = bits.handle();
    const abs =
      h.code >= 2 && h.code <= 5
        ? h.value
        : h.code === 6
          ? self + 1
          : h.code === 8
            ? self - 1
            : h.code === 0xa
              ? self + h.value
              : h.code === 0xc
                ? self - h.value
                : null;
    if (abs !== null && abs > 0) out.push(abs);
  }
  return out;
}

/**
 * Positions a reader at the start of an object's STRING STREAM — §20.1, R2007+.
 *
 * ⚠⚠ **Every unicode string in an R2007+ object lives at the far end of the
 * object, not where its field appears in the prescription.** §20.1: *"All
 * unicode strings in this object are located in the 'string stream', and should
 * be read from this stream, even though the location of the TV type fields in
 * the object descriptions list these fields in among the normal object data."*
 *
 * The layout, backwards from where the handle stream begins:
 *
 * ```
 *   ... string data ... | 16-bit size | 1-bit present flag | handle stream ...
 * ```
 *
 * ⚠ §20.1 describes this as decrementing by *"16 bytes"* and reading a short at
 * *"endbit – 128 (bits)"*. **Measured: the short sits 17 bits before the end of
 * the pre-handles section, not 128** — checked against 96 layer names this
 * drawing's DXF twin also carries, all 96 of which read correctly this way and
 * none of which read correctly the other.
 *
 * ⚠⚠ **AND THE OBJECT'S SIZE IS MEASURED FROM AFTER THE HANDLE-STREAM-SIZE
 * FIELD.** §20.4.1 calls the `MS` *"Entity length (not counting itself or
 * CRC)"* and says nothing about the R2010+ `MC` that follows it — but the count
 * starts after that too. **The error is exactly one byte and it put the string
 * stream 8 bits out, which reported "no string stream present" for most objects
 * and garbled unicode for the rest.**
 *
 * Returns a reader positioned at the first string, or `null` if the object
 * carries no string stream.
 */
export function readDwgStringStream(data: Uint8Array, fmt: DwgFormatArg): DwgBits | null {
  return readDwgStringStreamSpan(data, fmt)?.bits ?? null;
}

/**
 * {@link readDwgStringStream}, and where the strings END — the bit the size
 * word sits at, one past the last string.
 *
 * ⚠ For a record whose string COUNT is not fixed by anything in its body:
 * MATERIAL holds seven in the reference application's own drawings and two in
 * its re-saves of Draft's (`dwgMaterial.ts`), and a reader that assumed seven
 * read the next thing as text. Reading to `end` takes what is there.
 */
export function readDwgStringStreamSpan(data: Uint8Array, fmt: DwgFormatArg): { bits: DwgBits; end: number } | null {
  // ⚠ The object's end counts from after the R2010+ `MC`. See above, and
  // `readDwgObjectHead`, which also finds R2007's end from its `RL`.
  const frame = readDwgObjectHead(new DwgBits(data), fmt);
  if (!frame) return null;
  const { objectEnd, handlesAt: endbit } = frame;
  if (endbit < 17 || objectEnd > data.length * 8) return null;

  const at = (bit: number): DwgBits => {
    const reader = new DwgBits(data);
    reader.position = bit;
    return reader;
  };
  if (at(endbit - 1).b() !== 1) return null;

  const sizeAt = endbit - 17;
  let stringBits = at(sizeAt).bits16();
  let start: number;
  if ((stringBits & 0x8000) !== 0) {
    // §20.1's two-short form, for a string stream longer than 32,767 bits.
    const highAt = sizeAt - 16;
    stringBits = (stringBits & 0x7fff) | (at(highAt).bits16() << 15);
    start = highAt - stringBits;
  } else {
    start = sizeAt - stringBits;
  }
  if (start < 0 || start >= endbit) return null;
  return { bits: at(start), end: start + stringBits };
}

/**
 * ⛔⛔ **§2's `TV`, read WHERE THE PRESCRIPTION PUTS IT — for both formats.**
 *
 * R2007+ moved every `TV` to the string stream (`TU`, read in field order from
 * the object's far end); R2004 and earlier write it INLINE, as §2's `T` — an
 * 8-bit string in the drawing's codepage — at the field's own position in the
 * data stream. The readers were written for R2007+ and read their strings after
 * the data, from the stream; **a 2004 object read that way loses its strings and
 * reads every field after the first `TV` from the wrong bit.**
 *
 * So each reader calls `tv()` AT the field, in prescription order: before R2007
 * that consumes the field from `bits`; from R2007 it takes the stream's next
 * string, which is the same string, because the stream holds them in that order.
 *
 * ⚠ `present` is false only for an R2007+ object with no string stream, which
 * some readers refuse and others read as empty — their choice, unchanged.
 *
 * ⚠ `T` decodes as `latin1`, which the WHATWG encoding standard defines as
 * windows-1252 — codepage 30, what every one of the real drawings declares.
 */
export interface DwgTextSource {
  tv(): string;
  present: boolean;
}

export function dwgTextSource(data: Uint8Array, fmt: DwgFormatArg, bits: DwgBits): DwgTextSource {
  if (!dwgFormat(fmt).r2007) return { present: true, tv: () => bits.t() };
  const stream = readDwgStringStream(data, fmt);
  return { present: stream !== null, tv: () => (stream ? stream.tu() : "") };
}

/**
 * A table record's entry name — the first `TV` after §20.1's common object data,
 * in every table record §20.4 lists (LTYPE, LAYER, STYLE, BLOCK HEADER …).
 *
 * Null when the object does not parse, or is R2007+ with no string stream.
 */
export function readDwgEntryName(data: Uint8Array, fmt: DwgFormatArg, r2013Plus: boolean): string | null {
  const v = dwgFormat(fmt);
  const bits = new DwgBits(data);
  if (!readDwgObjectHead(bits, v)) return null;
  if (bits.handle().code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  if (v.r2004) bits.b(); // XDic missing — §20.1: R2004+
  if (r2013Plus) bits.b(); // Has DS binary data — §20.1: R2013+
  const text = dwgTextSource(data, v, bits);
  return text.present ? text.tv() : null;
}

/** §20.4.46's MTEXT. */
export interface DwgMText {
  insertion: [number, number, number];
  extrusion: [number, number, number];
  xAxis: [number, number, number];
  rectWidth: number;
  rectHeight: number;
  height: number;
  /** §20.4.46 group 71 — where the text block hangs off the insertion point. */
  attachment: number;
  /** Group 72 — drawing direction, NOT an alignment. */
  drawingDirection: number;
  /** ⚠ The whole text as one string, read from the string stream. */
  text: string;
}

/**
 * Reads one MTEXT — §20.4.46.
 *
 * ⚠ The numeric fields come from the data stream in prescription order; **the
 * text comes from the string stream**, where it is the first string. Both are
 * read from the same object bytes, from two different places.
 */
export function readDwgMText(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; mtext: DwgMText } | null {
  const r2007Plus = dwgFormat(fmt).r2007;
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x2c) return null;

  const insertion = bits.bd3();
  const extrusion = bits.bd3();
  const xAxis = bits.bd3();
  const rectWidth = bits.bd();
  // ⚠ R2007+ only. On an older file this field is absent and everything after
  // it shifts by however many bits a BD took.
  const rectHeight = r2007Plus ? bits.bd() : 0;
  const height = bits.bd();
  const attachment = bits.bs();
  const drawingDirection = bits.bs();
  bits.bd(); // extents height — undocumented, and not in DXF
  bits.bd(); // extents width

  /**
   * ⚠⚠ On R2007+ the `TV` here is a placeholder: the characters are in the
   * string stream. `readDwgStringStream` finds them; **`bits` is not advanced
   * over them, because in the data stream there is nothing to advance over.**
   */
  // ⚠ Before R2007 the text is an 8-bit `T` in place — §2's `TV`.
  const strings = r2007Plus ? readDwgStringStream(data, fmt) : null;
  const text = strings ? strings.tu() : r2007Plus ? "" : bits.t();

  return {
    common,
    mtext: { insertion, extrusion, xAxis, rectWidth, rectHeight, height, attachment, drawingDirection, text },
  };
}

/**
 * Positions a reader at an object's OBJECT-SPECIFIC handles — §20.4.2.
 *
 * ⚠⚠ **The handle stream is the third stream in an object**, after the data
 * stream and the string stream, and it begins where the data stream's declared
 * bit count says it does. §20.4.2's list before the object's own handles is
 * almost entirely conditional, and **every condition is a flag read from the
 * data stream** — which is why `readDwgCommonEntity` carries them out.
 *
 * ⚠ A miscount here is not a wrong number, it is a wrong OBJECT: handles are
 * how a drawing refers to itself, so an INSERT that reads one handle too early
 * places a real block that is not the one the drafter chose.
 */
export interface DwgEntityHandles {
  /** Positioned at the entity's OWN handles, past §20.4.2's common ones. */
  bits: DwgBits;
  /**
   * ⚠ The entity's LAYER, which §20.4.2 places among the common handles and
   * every entity has. **Returned rather than skipped**: it is the one common
   * handle an importer always needs, and a caller that had to re-derive the
   * conditionals to reach it would be reimplementing this function.
   */
  layer: number;
  /**
   * The entity's EXTENSION DICTIONARY, or undefined when it has none.
   *
   * ⚠⚠ **Returned rather than skipped, because it is the door to everything an
   * entity carries that is not a field of the entity** — §7c's xref clip hangs
   * off it through `ACAD_FILTER` → `SPATIAL`, and so does every other per-entity
   * extension. **It was consumed and discarded here since this function was
   * written**, which is the same shape as §20.2's invisibility bit: read all
   * along, and nothing ever asked.
   */
  xdictionary: number | undefined;
}

export function readDwgEntityHandles(
  data: Uint8Array,
  fmt: DwgFormatArg,
  common: DwgCommonEntity,
): DwgEntityHandles | null {
  // ⚠ Same origin as the string stream: `readDwgObjectHead`.
  const v = dwgFormat(fmt);
  const start = readDwgObjectHead(new DwgBits(data), v)?.handlesAt ?? -1;
  if (start < 0 || start >= data.length * 8) return null;
  const bits = new DwgBits(data);
  bits.position = start;

  const { refs } = common;
  // ⚠ §20.4.1: entmode 0 is the case where an owner handle IS present. The
  // other values say the entity belongs to model or paper space, which needs no
  // handle because it is implied.
  if (refs.entmode === 0) bits.handle();
  for (let i = 0; i < refs.reactors; i++) bits.handle();
  let xdictionary: number | undefined;
  if (!refs.xdicMissing) {
    const h = bits.handle();
    /**
     * ⚠ Codes 6/8/A/C are relative to the entity's OWN handle; 2/3/4/5 absolute.
     *
     * ⚠⚠ The first version of this wrote `self` for the entity's handle, and
     * `self` is a GLOBAL — it typechecked as `Window` and would have compiled
     * anywhere the DOM lib is absent. **A bare identifier that happens to be a
     * global is the one kind of typo the compiler cannot always catch.**
     */
    const own = common.handle;
    xdictionary =
      h.code === 6 ? own + 1
      : h.code === 8 ? own - 1
      : h.code === 0xa ? own + h.value
      : h.code === 0xc ? own - h.value
      : h.value;
  }
  // §20.4.2: *"R13-R2000 Only: previous/next handles present if Nolinks is 0"*.
  if (refs.links) {
    bits.handle();
    bits.handle();
  }
  if (refs.colorBook) bits.handle();
  const layer = bits.handle().value; // LAYER — always present
  if (refs.ltypeFlags === 3) bits.handle();
  if (v.r2007 && refs.materialFlags === 3) bits.handle(); // §20.4.2: R2007+
  if (refs.plotstyleFlags === 3) bits.handle();
  if (v.r2010) for (const present of refs.visualStyles) if (present) bits.handle(); // R2010+
  return { bits, layer, xdictionary };
}

/** §20.4.9's INSERT — a block reference. */
export interface DwgInsert {
  insertion: [number, number, number];
  scale: [number, number, number];
  rotation: number;
  extrusion: [number, number, number];
  /** §20.4.9's group 66: 1 if ATTRIBs follow. */
  hasAttributes: boolean;
  /** R2004+: how many ATTRIBs this INSERT owns. */
  ownedCount: number;
  /**
   * ⚠⚠ The handle of the BLOCK HEADER this places. **Without it an INSERT is a
   * transform with no referent**, and the 6,046 records inside this drawing's
   * blocks stay unreachable.
   */
  blockHeader: number;
  /** The ATTRIBs this INSERT owns, in order, as handles. */
  attributes: number[];
}

/**
 * Reads one INSERT — §20.4.9.
 *
 * ⚠⚠ **The scale is stored in four different shapes and a two-bit code says
 * which.** §20.4.9: `11` means (1,1,1) with nothing stored at all; `10` means
 * one raw double used for all three; `01` means X is 1.0 and Y and Z are `DD`s
 * defaulting to 1.0; `00` means X raw and Y and Z `DD`s **defaulting to X, not
 * to 1**. A reader that treated the code as a count would still produce a scale,
 * and a block scaled 1:1 would come out at whatever the next field happened to
 * be.
 */
export function readDwgInsert(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; insert: DwgInsert } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x07) return null;

  const insertion = bits.bd3();
  let scale: [number, number, number];
  switch (bits.bb()) {
    case 3:
      scale = [1, 1, 1];
      break;
    case 1: {
      // ⚠ X is 1.0 and is NOT stored; Y and Z default to 1.0, not to X.
      const y = bits.dd(1);
      scale = [1, y, bits.dd(1)];
      break;
    }
    case 2: {
      const x = bits.rd();
      scale = [x, x, x];
      break;
    }
    default: {
      const x = bits.rd();
      const y = bits.dd(x);
      scale = [x, y, bits.dd(x)];
      break;
    }
  }
  const rotation = bits.bd();
  const extrusion = bits.bd3();
  const hasAttributes = bits.b() === 1;
  const ownedCount = hasAttributes ? bits.bl() : 0;
  if (ownedCount < 0 || ownedCount > 1 << 20) return null;

  const handles = readDwgEntityHandles(data, fmt, common);
  if (!handles) return null;
  const blockHeader = handles.bits.handle().value;
  const attributes: number[] = [];
  for (let i = 0; i < ownedCount; i++) attributes.push(handles.bits.handle().value);

  return {
    common,
    insert: { insertion, scale, rotation, extrusion, hasAttributes, ownedCount, blockHeader, attributes },
  };
}

/** §20.4.3's TEXT, and the shared part of ATTRIB and ATTDEF. */
export interface DwgText {
  insertion: [number, number];
  alignment: [number, number];
  elevation: number;
  height: number;
  rotation: number;
  oblique: number;
  widthFactor: number;
  thickness: number;
  extrusion: [number, number, number];
  generation: number;
  hAlign: number;
  vAlign: number;
  /** The characters. ⚠ From the string stream on R2007+. */
  value: string;
}

/**
 * Reads §20.4.3's R2000+ TEXT body, leaving `bits` after the alignment fields.
 *
 * ⚠⚠ **`DataFlags` is a byte in which every bit REMOVES a field.** Eight
 * optional doubles, and the common case — a horizontal label at the default
 * width factor — stores almost none of them. A reader that ignored the byte
 * would consume 200 bits that are not there, and it would still return a
 * position, a height and an angle.
 *
 * ⚠ The flags are inverted: a field is present when its bit is **clear**.
 */
function readDwgTextBody(bits: DwgBits, tv: () => string = () => ""): DwgText {
  const flags = bits.rc();
  const elevation = (flags & 0x01) === 0 ? bits.rd() : 0;
  const insertion = bits.rd2();
  // ⚠ The alignment point defaults to the INSERTION point, not to the origin.
  const alignment: [number, number] =
    (flags & 0x02) === 0 ? [bits.dd(insertion[0]), bits.dd(insertion[1])] : [insertion[0], insertion[1]];
  const extrusion = bits.be();
  const thickness = bits.bt();
  const oblique = (flags & 0x04) === 0 ? bits.rd() : 0;
  const rotation = (flags & 0x08) === 0 ? bits.rd() : 0;
  const height = bits.rd();
  const widthFactor = (flags & 0x10) === 0 ? bits.rd() : 1;
  // ⚠ The text value sits here in the prescription: inline before R2007, the
  // stream's first string after — `dwgTextSource`.
  const value = tv();
  const generation = (flags & 0x20) === 0 ? bits.bs() : 0;
  const hAlign = (flags & 0x40) === 0 ? bits.bs() : 0;
  const vAlign = (flags & 0x80) === 0 ? bits.bs() : 0;
  return {
    value,
    insertion,
    alignment,
    elevation,
    height,
    rotation,
    oblique,
    widthFactor,
    thickness,
    extrusion,
    generation,
    hAlign,
    vAlign,
  };
}

/**
 * Reads one TEXT — §20.4.3: the common entity data, the body ATTRIB and ATTDEF
 * share, and one string.
 *
 * ⛔⛔ **THERE WAS NO TEXT READER UNTIL 2026-09-23, because there is no TEXT in
 * the corpus** — 0 of 38,004 objects across the three main drawings, which use
 * MTEXT for every note. Every TEXT in any other DWG was counted as unmapped.
 * It was written when `dwgExport.ts` began writing TEXT, so that the writer's
 * output could be read back at all.
 *
 * ⚠⚠ **SO THIS AND `writeDwgText` ARE ONE READING OF §20.4.3, NOT TWO.** The
 * BODY is anchored to real files' bits — `readDwgTextBody` decodes the real
 * ATTRIB and ATTDEF bodies `dwgEntityWriter2.test.ts` re-encodes exactly — but the
 * FRAMING, *"the common data, the body, and nothing else, then the value as the
 * first string"*, is the specification's word on both sides. A reader and a
 * writer agreeing on it is not evidence for it; the reference application
 * opening the sample is.
 */
export function readDwgText(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; text: DwgText } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x01) return null;
  // ⚠ The value is the FIRST string, as it is for ATTRIB — see below.
  const text = dwgTextSource(data, fmt, bits);
  if (!text.present) return null;
  return { common, text: readDwgTextBody(bits, text.tv) };
}

/** §20.4.4's ATTRIB and §20.4.5's ATTDEF. */
export interface DwgAttribute extends DwgText {
  /** §20.4.4's group 2 — the name the value answers to. */
  tag: string;
  /** ATTDEF only: §20.4.5's group 3. */
  prompt: string;
  /** §20.4.4's group 70. */
  flags: number;
  /**
   * §20.4.4's R2018+ attribute type: 1 single line, 2 multi-line ATTRIB,
   * 4 multi-line ATTDEF.
   */
  attributeType: number;
  /** A multi-line attribute's text: its embedded MTEXT's, as MTEXT markup (0.6.7). Absent for a single-line one. */
  mtext?: string;
  /**
   * ⚠ A multi-line attribute whose bit fields did not land on §20.1's boundary
   * — its `flags` are then 0, not read. See `readDwgAttribute`.
   */
  flagsUnread?: boolean;
}

/**
 * Reads an ATTRIB (§20.4.4) or ATTDEF (§20.4.5).
 *
 * ⚠⚠ **A multi-line attribute embeds an entire MTEXT object inside itself** —
 * §20.4.4: *"Here all fields of an embedded MTEXT object are written, starting
 * from the Entmode"*. Read since 0.6.7 by `readDwgMultilineAttribute`: its
 * strings for certain, its flags only when the walk lands on §20.1's boundary.
 */
export function readDwgAttribute(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  r2018Plus: boolean,
): { common: DwgCommonEntity; attribute: DwgAttribute } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common) return null;
  const isDefinition = common.type === 0x03;
  if (common.type !== 0x02 && !isDefinition) return null;

  const av = dwgFormat(fmt);
  /**
   * ⚠⚠ **The strings are read IN PRESCRIPTION ORDER**: TEXT's value inside the
   * body, then ATTRIB's tag, then ATTDEF's prompt — inline before R2007, off
   * the string stream after, and in that order either way. **Reading them in
   * any other order swaps a tag for a value and both are text**, which is the
   * one wrong answer that reads as right.
   */
  const text = dwgTextSource(data, av, bits);
  if (!text.present) return null;
  const body = readDwgTextBody(bits, text.tv);
  if (av.r2010) bits.rc(); // version — §20.4.4: R2010+
  /**
   * ⚠⚠ **R2018+ ONLY — see `dwgIsR2018Plus`.** §20.4.4 gates this byte on
   * R2018+, and reading it on an R2010 file consumes the first byte of what
   * follows and nulls every ATTRIB and ATTDEF in the drawing.
   *
   * ⚠ Absent means SINGLE LINE: §20.4.4's multi-line forms arrived WITH the
   * byte, so a file too old to carry it cannot contain one.
   */
  const attributeType = r2018Plus ? bits.rc() : 1;
  if (attributeType !== 1) return readDwgMultilineAttribute(data, fmt, bits, text, common, body, isDefinition, attributeType);

  const tag = text.tv();
  bits.bs(); // field length — §20.4.4 calls it unused
  const flags = bits.rc();
  if (av.r2007) bits.b(); // lock position — §20.4.4: R2007+
  if (isDefinition && av.r2010) bits.rc(); // §20.4.5's version byte — R2010+
  const prompt = isDefinition ? text.tv() : "";

  return { common, attribute: { ...body, tag, prompt, flags, attributeType } };
}

/**
 * ⛔ **A MULTI-LINE attribute** (§20.4.4, R2018+; 0.6.7) — read as the DXF
 * reader reads one: its text is its EMBEDDED MTEXT's, as MTEXT markup.
 *
 * ⚠⚠ **No drawing on this machine holds one**, so what is read is ordered by
 * how much is certain:
 * - **The strings are certain.** R2007+ keeps every string of an object in its
 *   string stream, in field order — the TEXT body's own value (the first line),
 *   the embedded MTEXT's text, the tag, an ATTDEF's prompt — and §20.4.4 and
 *   LibreDWG's `dwg.spec` agree on that order. So the text and the tag do not
 *   depend on walking the embedded object's bits.
 * - **The flags are not.** They follow the embedded MTEXT, whose field list is
 *   §20.4.46's from "the Entmode" — and LibreDWG's list disagrees with the
 *   specification's around its end. So the walk below (§20.4.4/§20.4.46 as
 *   printed) is CHECKED: its last bit must land on §20.1's boundary, where the
 *   string stream begins. If it does not, the flags are 0 and `flagsUnread`
 *   says so — a plausible wrong flag is the one answer that reads as right.
 */
function readDwgMultilineAttribute(
  data: Uint8Array,
  fmt: DwgFormatArg,
  bits: DwgBits,
  text: DwgTextSource,
  common: DwgCommonEntity,
  body: DwgText,
  isDefinition: boolean,
  attributeType: number,
): { common: DwgCommonEntity; attribute: DwgAttribute } | null {
  const v = dwgFormat(fmt);
  if (!v.r2007) return null;
  const mtext = text.tv();
  const tag = text.tv();
  const prompt = isDefinition ? text.tv() : "";
  let flags = 0;
  let flagsUnread = true;
  try {
    // §20.4.1's common entity data, from the entmode, for the embedded MTEXT.
    bits.bb(); // entmode
    const reactors = bits.bl();
    if (reactors < 0 || reactors > 1 << 16) throw new Error("reactors");
    bits.b(); // xdic missing
    bits.b(); // has DS data — R2013+
    bits.enc(); // colour
    bits.bd(); // linetype scale
    bits.bb(); // linetype flags
    bits.bb(); // plot style flags
    bits.bb(); // material flags
    bits.rc(); // shadow flags
    bits.b(); // full visual style
    bits.b(); // face visual style
    bits.b(); // edge visual style
    bits.bs(); // invisibility
    bits.rc(); // lineweight
    // §20.4.46's MTEXT.
    bits.bd3(); // insertion
    bits.bd3(); // extrusion
    bits.bd3(); // x-axis
    bits.bd(); // rect width
    bits.bd(); // rect height — R2007+
    bits.bd(); // text height
    bits.bs(); // attachment
    bits.bs(); // drawing direction
    bits.bd(); // extents height
    bits.bd(); // extents width
    bits.bs(); // linespacing style
    bits.bd(); // linespacing factor
    bits.b(); // unknown
    const background = bits.bl();
    if (background & 0x11) {
      bits.bl(); // background scale — §20.4.46 prints BL
      bits.cmc();
      bits.bl();
    }
    const notAnnotative = bits.b() === 1;
    if (notAnnotative) {
      bits.bs(); // version
      bits.b(); // default flag
      bits.bl(); // attachment
      bits.bd3(); // x-axis
      bits.bd3(); // insertion
      for (let i = 0; i < 4; i++) bits.bd(); // rect width/height, extents width/height
      const columns = bits.bs();
      if (columns !== 0) {
        const count = bits.bl();
        bits.bd();
        bits.bd();
        const auto = bits.b() === 1;
        bits.b();
        if (!auto && columns === 2) for (let i = 0; i < count; i++) bits.bd();
      }
    }
    // §20.4.4's multi-line tail.
    const annotative = bits.bs();
    if (annotative > 0) {
      for (let i = 0; i < annotative; i++) bits.rc();
      bits.bs();
    }
    bits.bs(); // unknown (73)
    const read = bits.rc();
    bits.b(); // lock position
    if (isDefinition) bits.rc(); // §20.4.5's version byte
    const boundary = readDwgStringStream(data, fmt)?.position;
    if (boundary !== undefined && bits.position === boundary && read <= 15) {
      flags = read;
      flagsUnread = false;
    }
  } catch {
    // ⚠ The walk ran off the record: flags unread, the strings still stand.
  }
  return {
    common,
    attribute: { ...body, tag, prompt, flags, attributeType, mtext, ...(flagsUnread ? { flagsUnread: true } : {}) },
  };
}

/** §20.4.84's LAYOUT — a sheet, its page setup and its plot settings. */
export interface DwgLayout {
  /** Group 1. The name on the tab: "Basement", "A-101". */
  name: string;
  /** Group 1 of the embedded PLOTSETTINGS — the named page setup, often empty. */
  pageSetupName: string;
  /** Group 2 — the printer or configuration file. */
  printerConfig: string;
  /** Group 4 — the paper's NAME, e.g. `ARCH D (36.00 x 24.00 Inches)`. */
  paperSize: string;
  /** Group 7 — the plot style table this sheet plots through. */
  styleSheet: string;
  /**
   * ⚠⚠ Groups 44 and 45, **in millimetres and stated PORTRAIT** — the same
   * convention `dxfImport.ts` records for the DXF's `AcDbLayout`. A landscape
   * ARCH D sheet states 609.6 × 914.4, not 914.4 × 609.6.
   */
  paperWidth: number;
  paperHeight: number;
  /** Group 71 — the order the tabs appear in. */
  tabOrder: number;
  /** Group 70. */
  flags: number;
  /**
   * ⚠⚠ §20.4.84's groups 10 and 11 — the sheet's limits **in the drawing's own
   * units**, unlike `paperWidth`/`paperHeight`, which are millimetres always.
   */
  limits: { minX: number; minY: number; maxX: number; maxY: number };
  /**
   * ⚠⚠ §20.4.84's group 72 — what `paperWidth` and `paperHeight` are MEASURED
   * IN: **0 inches, 1 millimetres, 2 pixels.** Without it those two numbers are
   * unitless, and a units error is the one silent wrong answer in this format —
   * every length out by a factor with nothing on screen to say so.
   */
  paperUnits: number;
  /**
   * ⚠⚠ §20.4.84's group 73 — **0 none, 1 = 90° counter-clockwise, 2 = 180°,
   * 3 = 270°.** This is why a portrait `279.4 × 431.8` prints as a landscape
   * `17 × 11`: **the sheet is not transposed, it is ROTATED**, and the rotation
   * is stated rather than inferable from which number is larger.
   */
  plotRotation: number;
  /**
   * ⚠⚠ §20.4.84's group 330 — the `*Paper_Space` BLOCK HEADER this sheet's
   * geometry lives in, or `*Model_Space` for the Model tab.
   *
   * ⚠ **From the HANDLE stream, not the data stream.** §20.4.84 lists it in the
   * same table as the paper size, under a heading that says `Handle refs` — and
   * §9.9's lesson is that a field table says what the fields are and not where
   * they live. Reading it inline would consume the sheet's extents.
   */
  paperSpaceBlock: number | null;
}

/**
 * Reads §20.4.84's LAYOUT.
 *
 * ⚠⚠ **This is a CLASS-LIST type**, so its type code is whatever the drawing's
 * §5.8 list assigns — 502 in all three real drawings, but that is a fact about those
 * files and not about the format. **Resolve the code through `readDwgClasses`;
 * never hard-code 502.**
 *
 * ⚠ **An OBJECT, so §20.1's layout applies rather than §20.2's**: no entmode, no
 * colour, no layer. `readDwgCommonEntity` would read a colour and a linetype
 * that are not there.
 *
 * ⚠ **The five strings come out of the string stream in PRESCRIPTION ORDER** —
 * page setup, printer, paper size, style sheet, then the layout's own name.
 * **The name is LAST**, which is the opposite of every table object in this
 * reader, and taking the first string gives a page setup name where a sheet name
 * belongs. Both are strings and both are plausible.
 *
 * ⚠ §20.4.84's `Plot view name` is R13–R2000 only and is not read: this reader
 * is handed R2010+ files, which is the version question this field actually
 * turns on. See `dwgIsR2010Plus`, and see the three-predicate table above for
 * why that sentence is written out rather than assumed.
 */
export function readDwgLayout(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  typeCode: number,
): { layout: DwgLayout; handle: number } | null {
  const bits = new DwgBits(data);
  const type = readDwgObjectHead(bits, fmt)?.type ?? -1;
  if (type !== typeCode) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  const xdicMissing = dwgFormat(fmt).r2004 ? bits.b() === 1 : false /* §20.1: R2004+ */; // XDictionary-missing flag
  // ⚠⚠ §20.1's R2013+ `Has DS binary data` bit — see `readDwgBlockHeader`,
  // where the same omission had been shifting block base points by one bit.
  if (r2013Plus) bits.b();

  // §20.4.84's embedded PLOTSETTINGS. Its TVs through `dwgTextSource`: inline
  // before R2007, the stream after, in this order either way.
  const lv = dwgFormat(fmt);
  const text = dwgTextSource(data, lv, bits);
  if (!text.present) return null;
  const pageSetupName = text.tv();
  const printerConfig = text.tv();
  bits.bs(); // plot layout flags (70)
  bits.bd(); // left margin
  bits.bd(); // bottom margin
  bits.bd(); // right margin
  bits.bd(); // top margin
  const paperWidth = bits.bd(); // 44, millimetres
  const paperHeight = bits.bd(); // 45, millimetres
  const paperSize = text.tv();
  bits.bd2(); // plot origin (46, 47)
  /**
   * ⚠⚠ **THE TWO FIELDS THAT SAY WHAT THE PAPER SIZE MEANS, AND THEY WERE BEING
   * THROWN AWAY THREE LINES ABOVE THE SIZE THAT NEEDS THEM.**
   *
   * `paperUnits` is §20.4.84's group 72 and `plotRotation` its group 73. Without
   * them a reader has two numbers and no idea whether they are millimetres or
   * inches, or which way round the sheet is — and the temptation is to divide by
   * 25.4 and swap, which is right for a corpus of three imperial landscape
   * drawings and is not a rule.
   *
   * ⚠ **`279.4 × 431.8` against a twin's `17.0 × 11.0` is not a transposition.**
   * It is a portrait size plus a rotation, and the rotation is a field.
   */
  const paperUnits = bits.bs(); // 72 — 0 inches, 1 millimetres, 2 pixels
  const plotRotation = bits.bs(); // 73 — 0 none, 1 = 90° CCW, 2 = 180°, 3 = 270°
  bits.bs(); // plot type (74)
  bits.bd2(); // window min (48, 49)
  bits.bd2(); // window max (140, 141)
  if (!lv.r2004) bits.t(); // §20.4.84: "R13-R2000 Only: Plot view name T" — inline
  bits.bd(); // real world units (142)
  bits.bd(); // drawing units (143)
  const styleSheet = text.tv();
  bits.bs(); // scale type (75)
  bits.bd(); // scale factor (147)
  bits.bd2(); // paper image origin (148, 149)
  if (lv.r2004) {
    bits.bs(); // shade plot mode (76)
    bits.bs(); // shade plot resolution level (77)
    bits.bs(); // shade plot custom DPI (78)
  }

  // §20.4.84's own fields.
  const name = text.tv();
  const tabOrder = bits.bl(); // 71
  const flags = bits.bs(); // 70
  bits.bd3(); // ucs origin (13)
  /**
   * ⚠⚠ **§20.4.84's groups 10 and 11, AND THEY ARE IN THE DRAWING'S OWN UNITS.**
   *
   * `paperWidth`/`paperHeight` are millimetres always — §20.4.84 says so in the
   * field description itself — so turning them into a `PaperSize` needs the
   * drawing's unit setting, which lives in a header variable this reader does
   * not parse. **These two do not.** They are the sheet's own limits in whatever
   * the drawing measures in, which is exactly what Draft's paper sizes want.
   *
   * ⚠ `dxfImport.ts` reached the same fields for a different reason: it used
   * them to CROSS-CHECK the millimetre pair and the rotation, *"11.00 × 8.50
   * against a stated 8.50 × 11.00"*. Here they are the primary answer and the
   * millimetres are the cross-check.
   *
   * ⚠ **RAW doubles, not `BD`.**
   */
  const [limMinX, limMinY] = bits.rd2(); // limmin (10)
  const [limMaxX, limMaxY] = bits.rd2(); // limmax (11)
  bits.bd3(); // insertion point (12)
  bits.bd3(); // ucs x axis (16)
  bits.bd3(); // ucs y axis (17)
  bits.bd(); // elevation (146)
  bits.bs(); // orthographic view type (76)
  bits.bd3(); // extmin (14)
  bits.bd3(); // extmax (15)
  /**
   * ⚠ §20.4.84's R2004+ `Viewport count` — ✅ **SETTLED 2026-10-02: it is a
   * `BL`, not the `RL` the table says.** Read as an `RL` it came back as
   * 17,079,716 on a sheet with two viewports, and this note said *"something
   * between `Extmax` and here is not what the table says"*. Nothing was: the
   * field itself is the wrong width. As a `BL`, all 26 LAYOUTs in the ten
   * AC1032 drawings land exactly on their string stream, and the handle stream
   * holds exactly that many viewport references after the eight it always does
   * (`dwgLayout.ts`, `dwgExportLayouts.test.ts`). Still not returned: Draft's
   * sheets find their viewports from the object map.
   */
  if (lv.r2004) bits.bl();

  /**
   * §20.4.84's handle stream, in its order: parent, reactors, the extension
   * dictionary, the plot view (R2004+), the visual style (R2007+), and then the
   * one this reader wants — group 330, the sheet's own block record.
   *
   * ⚠ Everything before it is skipped rather than returned, because a handle
   * skipped in the wrong number is a handle read from the wrong place, and the
   * count is the only thing keeping this aligned.
   */
  const handles = new DwgBits(data);
  const hsStart = readDwgObjectHead(new DwgBits(data), fmt)?.handlesAt ?? -1;
  let paperSpaceBlock: number | null = null;
  if (hsStart >= 0 && hsStart < data.length * 8) {
    handles.position = hsStart;
    handles.handle(); // parent
    for (let i = 0; i < reactors; i++) handles.handle();
    if (!xdicMissing) handles.handle();
    if (dwgFormat(fmt).r2004) handles.handle(); // R2004+ plot view
    if (dwgFormat(fmt).r2007) handles.handle(); // §20.4.84: R2007+ visual style
    const block = handles.handle();
    if (!handles.exhausted && block.value > 0) paperSpaceBlock = block.value;
  }

  return {
    handle: self.value,
    layout: {
      name,
      pageSetupName,
      printerConfig,
      paperSize,
      styleSheet,
      paperWidth,
      paperHeight,
      tabOrder,
      flags,
      limits: { minX: limMinX, minY: limMinY, maxX: limMaxX, maxY: limMaxY },
      paperUnits,
      plotRotation,
      paperSpaceBlock,
    },
  };
}

/**
 * Reads §20.4.51's BLOCK CONTROL — the object that says which `*Paper_Space` is
 * **the** paper space.
 *
 * ⚠⚠ **This is the only thing that can answer it.** §20.4.1's entmode 1 means
 * *"the owner is the paper space, implied"* — and a drawing with two sheets has
 * TWO block headers named `*Paper_Space`, byte for byte, with no suffix.
 * **`*Paper_Space0` is the DXF exporter's invention**, exactly as
 * `*U18` is for anonymous blocks, and this reader already records that for `*U`.
 *
 * ⚠ So the name cannot distinguish them, the tab order is a guess, and the
 * lowest handle is a fit. §20.4.51 states it outright instead: *"numentries
 * handles of blockheaders in the file (soft owner), **then `*MODEL_SPACE` and
 * `*PAPER_SPACE`** (hard owner)"* — the last two handles of the handle stream,
 * in that order.
 *
 * ⚠ `Numentries` *"doesn't count `*MODEL_SPACE` and `*PAPER_SPACE`"*, which is
 * what makes the last two reachable by counting forward rather than by seeking
 * backwards from an end this reader would have to find.
 */
export function readDwgBlockControl(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { modelSpace: number; paperSpace: number } | null {
  const bits = new DwgBits(data);
  const type = readDwgObjectHead(bits, fmt)?.type ?? -1;
  if (type !== 0x30) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  const xdicMissing = dwgFormat(fmt).r2004 ? bits.b() === 1 : false /* §20.1: R2004+ */;
  if (r2013Plus) bits.b(); // §20.1's R2013+ object bit — see `readDwgBlockHeader`
  const entries = bits.bl();
  if (entries < 0 || entries > 1 << 16) return null;

  const start = readDwgObjectHead(new DwgBits(data), fmt)?.handlesAt ?? -1;
  if (start < 0 || start >= data.length * 8) return null;
  const handles = new DwgBits(data);
  handles.position = start;
  handles.handle(); // NULL owner
  for (let i = 0; i < reactors; i++) handles.handle();
  if (!xdicMissing) handles.handle();
  for (let i = 0; i < entries; i++) handles.handle();
  const modelSpace = handles.handle().value;
  const paperSpace = handles.handle().value;
  if (handles.exhausted || !modelSpace || !paperSpace) return null;
  return { modelSpace, paperSpace };
}

/** §20.4.11's VERTEX (2D) and §20.4.12's VERTEX (3D). */
export interface DwgVertex {
  /** §20.4.11's group 70. ⚠ A raw byte — *"NOT bit-pair-coded"*. */
  flags: number;
  point: [number, number, number];
  startWidth: number;
  endWidth: number;
  bulge: number;
  tangent: number;
}

/**
 * Reads a VERTEX — §20.4.11 (2D) or §20.4.12 (3D).
 *
 * ⚠⚠ **A NEGATIVE START WIDTH IS NOT A WIDTH.** §20.4.11: *"If it's negative,
 * use the abs val for start AND end widths (and note that no end width will be
 * present). This is a compression trick."* **So the sign of one field decides
 * whether the next field exists** — read it as a width and everything after it
 * in the vertex is displaced, including the bulge that decides whether the
 * segment is straight.
 *
 * ⚠ §20.4.11 also warns that a 2D vertex's Z *"SEEMS TO ALWAYS BE 0.0"* and the
 * real elevation lives on the owning POLYLINE. That is left to the caller, which
 * is the only thing that knows the owner.
 */
export function readDwgVertex(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; vertex: DwgVertex; dataEnd: number } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common) return null;
  const is3d = common.type === 0x0b;
  if (common.type !== 0x0a && !is3d) return null;

  const flags = bits.rc();
  const point = bits.bd3();
  if (is3d) {
    return { common, vertex: { flags, point, startWidth: 0, endWidth: 0, bulge: 0, tangent: 0 }, dataEnd: bits.position };
  }
  const width = bits.bd();
  // ⚠ The sign is the flag. See above.
  const startWidth = width < 0 ? -width : width;
  const endWidth = width < 0 ? -width : bits.bd();
  const bulge = bits.bd();
  if (dwgFormat(fmt).r2010) bits.bl(); // vertex id — §20.4.11: R2010+
  const vertex = { flags, point, startWidth, endWidth, bulge, tangent: bits.bd() };
  return { common, vertex, dataEnd: bits.position };
}

/** §20.4.16's 2D POLYLINE and §20.4.17's 3D POLYLINE. */
export interface DwgPolyline {
  /** ⚠ 2D stores this as a `BS`; 3D stores TWO raw bytes meaning other things. */
  flags: number;
  curveType: number;
  startWidth: number;
  endWidth: number;
  thickness: number;
  elevation: number;
  extrusion: [number, number, number];
  /** The VERTEX handles this polyline owns, in order. */
  vertices: number[];
  /** The SEQEND that closes it. */
  seqend: number;
}

/**
 * Reads a POLYLINE — §20.4.16 (2D) or §20.4.17 (3D).
 *
 * ⚠⚠ **The vertices are not in the polyline.** They are separate objects, owned
 * by handle, listed in the polyline's HANDLE stream and terminated by a SEQEND —
 * which is why a DXF record count and an entity count cannot agree, and why 84
 * VERTEX and 45 SEQEND records exist in a drawing with 38 polylines.
 *
 * ⚠ **The two forms share a type name and almost nothing else.** 2D opens with
 * two `BS`s and carries widths, thickness, elevation and extrusion; 3D opens
 * with two raw bytes that §20.4.17 says are *"NOT DIRECTLY"* the DXF groups they
 * are labelled with, and carries no geometry at all.
 */
export function readDwgPolyline(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; polyline: DwgPolyline } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common) return null;
  const is3d = common.type === 0x10;
  if (common.type !== 0x0f && !is3d) return null;

  let flags = 0;
  let curveType = 0;
  let startWidth = 0;
  let endWidth = 0;
  let thickness = 0;
  let elevation = 0;
  let extrusion: [number, number, number] = [0, 0, 1];
  if (is3d) {
    curveType = bits.rc(); // §20.4.17's splined flags
    flags = bits.rc(); // §20.4.17's closed flag
  } else {
    flags = bits.bs();
    curveType = bits.bs();
    startWidth = bits.bd();
    endWidth = bits.bd();
    thickness = bits.bt();
    elevation = bits.bd();
    extrusion = bits.be();
  }
  const owned = bits.bl();
  if (owned < 0 || owned > 1 << 20) return null;

  const handles = readDwgEntityHandles(data, fmt, common);
  if (!handles) return null;
  const vertices: number[] = [];
  for (let i = 0; i < owned; i++) vertices.push(handles.bits.handle().value);
  return {
    common,
    polyline: {
      flags,
      curveType,
      startWidth,
      endWidth,
      thickness,
      elevation,
      extrusion,
      vertices,
      seqend: handles.bits.handle().value,
    },
  };
}

/**
 * Where an object's DATA stream must end — §20.1.
 *
 * ⚠⚠ **THE COMPLETENESS ORACLE.** The data stream runs to one bit before the
 * handle stream, and that last bit is §20.1's *"String stream present bit (last
 * bit in pre-handles section)"*. So a reader that has consumed **every** field
 * of an entity finishes at exactly this position — no earlier, no later.
 *
 * ⚠ This catches what a value comparison cannot: **a field whose value is
 * always zero in a given drawing is verified by its POSITION here and by
 * nothing else.** Every vertex in the real drawing has bulge 0, so comparing
 * bulges against the twin proves only that both sides read zero; landing on the
 * last bit proves the bulge was read from the right place.
 *
 * ⚠ Returns `null` if the object's own header does not parse.
 */
export function dwgDataStreamEnd(data: Uint8Array, fmt: DwgFormatArg): number | null {
  const endbit = readDwgObjectHead(new DwgBits(data), fmt)?.handlesAt ?? 0;
  return endbit > 0 ? endbit - 1 : null;
}

/** §20.4.22's common dimension data — shared by all seven DIMENSION records. */
export interface DwgDimensionCommon {
  extrusion: [number, number, number];
  /** §20.4.22's group 11 — where the text sits, in the entity's own plane. */
  textMidpoint: [number, number];
  elevation: number;
  /** ⚠ §20.4.22: *"NOT the 70 group, but helps define it."* */
  flags: number;
  /** Group 1. Empty when the dimension shows its measured value. */
  userText: string;
  textRotation: number;
  horizontalDirection: number;
  insertScale: [number, number, number];
  insertRotation: number;
  attachment: number;
  linespacingStyle: number;
  linespacingFactor: number;
  /** ⚠ Group 42 — the value the dimension actually measured. */
  measurement: number;
  /** Group 12. */
  insertionPoint: [number, number];
}

/** §20.4.24's LINEAR and §20.4.25's ALIGNED dimension. */
export interface DwgDimension extends DwgDimensionCommon {
  /** The two points being measured. */
  first: [number, number, number];
  second: [number, number, number];
  /** Group 10 — the dimension line's location. */
  definition: [number, number, number];
  extensionRotation: number;
  /** ⚠ LINEAR only; an ALIGNED dimension has no rotation of its own. */
  rotation: number;
}

/**
 * Reads a LINEAR (§20.4.24) or ALIGNED (§20.4.25) dimension.
 *
 * ⚠⚠ **§20.4.22's common dimension data is shared by SEVEN record types** the
 * way the common entity data is shared by everything — so getting it right once
 * buys ordinate, linear, aligned, both angular forms, radius and diameter.
 *
 * ⚠ **This returns `null` for the other five** rather than reading a linear
 * dimension's fields out of an angular one; `readDwgDimensionRecord` reads all
 * seven, and is what `importDwg` reads those five with since 0.6.7.
 *
 * ⚠ **`Flags 1` is not the DXF's group 70** — §20.4.22 says so explicitly, and
 * describes the 70 as assembled from three separate things. It is carried
 * unmodified rather than converted, because a converted value would be this
 * reader's opinion rather than the file's content. Same hazard as
 * §20.4.85's `Flag BS 70`.
 */
export function readDwgDimension(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): {
  common: DwgCommonEntity;
  dimension: DwgDimension;
  /** The DIMSTYLE's absolute handle — `dwgDimensionStyleHandle`. */
  dimStyle: number | null;
  dataEnd: number;
  /** ⚠ §20.1's string stream — its string data plus its 16-bit size field. */
  stringStreamBits: number;
} | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common) return null;
  const linear = common.type === 0x15;
  const aligned = common.type === 0x16;
  if (!linear && !aligned) return null;

  const dv = dwgFormat(fmt);
  if (dv.r2010) bits.rc(); // §20.4.22's version byte — *"R2010:"*
  const extrusion = bits.bd3();
  const textMidpoint = bits.rd2();
  const elevation = bits.bd();
  const flags = bits.rc();
  // ⚠ `User text` is a TV — inline before R2007, the stream after.
  const userText = dwgTextSource(data, dv, bits).tv();
  const textRotation = bits.bd();
  const horizontalDirection = bits.bd();
  const insertScale: [number, number, number] = [bits.bd(), bits.bd(), bits.bd()];
  const insertRotation = bits.bd();
  const attachment = bits.bs();
  const linespacingStyle = bits.bs();
  const linespacingFactor = bits.bd();
  const measurement = bits.bd();
  if (dv.r2007) {
    bits.b(); // unknown (R2007+)
    bits.b(); // flip arrow 1
    bits.b(); // flip arrow 2
  }
  const insertionPoint = bits.rd2();

  const first = bits.bd3();
  const second = bits.bd3();
  const definition = bits.bd3();
  const extensionRotation = bits.bd();
  // ⚠ ALIGNED stops here; LINEAR carries one more angle.
  const rotation = linear ? bits.bd() : 0;


  /**
   * ⚠⚠ **THESE BITS ARE §20.1's STRING STREAM, AND THEY USED TO BE CALLED
   * `undocumentedTailBits`.**
   *
   * §20.4.24 ends a LINEAR dimension at `Dim rot` and goes straight to the
   * handle data, so the bits after it read as a mystery tail: *"18 further bits
   * before the handle stream, byte-for-byte identical in all 84 dimensions —
   * `100000001000000000`"*. ⚠ **A constant cannot be matched to a varying
   * field**, and one drawing's 84 dimensions all have empty user text.
   *
   * ⛔ **Measured across three record types, 21 drawings and three format
   * versions: 313 of 313 objects have a tail of exactly `string data + 16`**,
   * the 16 being §20.1's size field. The arithmetic is exact at every length —
   * user text `""` gives 18, `"EQ"` gives 58, a 24-character note gives 410 —
   * and the `18` was the empty case all along.
   *
   * ⚠ `dwgDataStreamEnd` is the last bit BEFORE the handle stream, and for a
   * record carrying `TV` fields the string data sits in between. Nothing about
   * this reader's traversal was wrong; only the name was.
   *
   * ⚠⚠ **It is still a COMPLETENESS report, which is the point of keeping it.**
   * A caller asserting `dataEnd + stringStreamBits === dwgDataStreamEnd` is
   * asking whether the data stream was read to the end, and a traversal that
   * skipped or invented a field makes this number stop being the string stream.
   */
  const end = dwgDataStreamEnd(data, fmt);
  const stringStreamBits = end === null ? 0 : Math.max(0, end - bits.position);

  return {
    common,
    stringStreamBits,
    dimStyle: dwgDimensionStyleHandle(data, fmt, common),
    dimension: {
      extrusion,
      textMidpoint,
      elevation,
      flags,
      userText,
      textRotation,
      horizontalDirection,
      insertScale,
      insertRotation,
      attachment,
      linespacingStyle,
      linespacingFactor,
      measurement,
      insertionPoint,
      first,
      second,
      definition,
      extensionRotation,
      rotation,
    },
    dataEnd: bits.position,
  };
}

/**
 * §20.4.22's first common HANDLE — `H 3 DIMSTYLE (hard pointer)`, after the
 * entity's own — as an absolute handle, or null when the handle stream does not
 * parse. Both DIMENSION readers' (`readDwgDimension`, `readDwgDimensionRecord`).
 */
export function dwgDimensionStyleHandle(data: Uint8Array, fmt: DwgFormatArg, common: DwgCommonEntity): number | null {
  return dwgEntityHandleAt(data, fmt, common, 0);
}

/**
 * §20.4.47's LEADER: `H 340 associated annotation`, then `H 2 DIMSTYLE` — the
 * style is the SECOND handle after the entity's own. Checked against the
 * reference application's DXF twins, LEADER by LEADER (`leaderStyles.test.ts`).
 */
export function dwgLeaderStyleHandle(data: Uint8Array, fmt: DwgFormatArg, common: DwgCommonEntity): number | null {
  return dwgEntityHandleAt(data, fmt, common, 1);
}

/** The `index`-th handle after §20.4.2's common entity handles, as an absolute handle. */
function dwgEntityHandleAt(data: Uint8Array, fmt: DwgFormatArg, common: DwgCommonEntity, index: number): number | null {
  const handles = readDwgEntityHandles(data, fmt, common);
  if (!handles) return null;
  for (let k = 0; k < index; k++) handles.bits.handle();
  const h = handles.bits.handle();
  const own = common.handle;
  // ⚠ Codes 6/8/A/C are relative to the entity's OWN handle; 2/3/4/5 absolute.
  return h.code === 6 ? own + 1
    : h.code === 8 ? own - 1
    : h.code === 0xa ? own + h.value
    : h.code === 0xc ? own - h.value
    : h.value;
}

/**
 * §20.4.22's common dimension data, EVERY field — the four `readDwgDimension`
 * consumes and drops included, so a record can be compared whole with what a
 * writer put in it.
 */
export interface DwgDimensionRecordCommon {
  /** §20.4.22's R2010 `RC 280`. 0 below R2010, where it is absent. */
  versionByte: number;
  extrusion: [number, number, number];
  textMidpoint: [number, number];
  elevation: number;
  /** ⚠ `Flags 1` — NOT the DXF's group 70. */
  flags1: number;
  userText: string;
  textRotation: number;
  horizontalDirection: number;
  insertScale: [number, number, number];
  insertRotation: number;
  attachment: number;
  linespacingStyle: number;
  linespacingFactor: number;
  measurement: number;
  /**
   * §20.4.22's R2007+ bits — read on R2007+, as `readDwgDimension` gates them.
   * ⚠ Until 0.6.7 this reader gated them on R2010+, the writer's gate; every
   * caller passed an R2010+ format, so nothing read an R2007 record wrong.
   */
  unknownBit: boolean;
  flipArrow1: boolean;
  flipArrow2: boolean;
  insertionPoint: [number, number];
}

/**
 * §20.4.23–§20.4.29's seven tails, each in its OWN order — ordinate 10, 13, 14;
 * linear and aligned 13, 14, 10; angular 3-point 10, 13, 14, 15; angular
 * 2-line a `2RD` 16 then 13, 14, 15, 10; radius 10, 15; diameter 15, 10.
 */
export type DwgDimensionRecordBody =
  | { type: 0x14; p10: [number, number, number]; p13: [number, number, number]; p14: [number, number, number]; flags2: number }
  | {
      type: 0x15;
      p13: [number, number, number];
      p14: [number, number, number];
      p10: [number, number, number];
      extensionRotation: number;
      rotation: number;
    }
  | {
      type: 0x16;
      p13: [number, number, number];
      p14: [number, number, number];
      p10: [number, number, number];
      extensionRotation: number;
    }
  | {
      type: 0x17;
      p10: [number, number, number];
      p13: [number, number, number];
      p14: [number, number, number];
      p15: [number, number, number];
    }
  | {
      type: 0x18;
      p16: [number, number];
      p13: [number, number, number];
      p14: [number, number, number];
      p15: [number, number, number];
      p10: [number, number, number];
    }
  | { type: 0x19; p10: [number, number, number]; p15: [number, number, number]; leaderLength: number }
  | { type: 0x1a; p15: [number, number, number]; p10: [number, number, number]; leaderLength: number };

/**
 * **Any of §20.3's seven DIMENSION records, read whole** — 2026-10-02, with the
 * writer's six new kinds.
 *
 * ⚠⚠ **`importDwg` reads LINEAR and ALIGNED through `readDwgDimension`, and
 * the other five through THIS** — since 0.6.7, mapped by
 * `dimensionFromDefinition`, the DXF reader's own mapping. Until then this
 * one only READ, so a Draft-written record could be checked field by field
 * against what was put in it, and the five were counted unmapped on import.
 * The completeness oracle (`dataEnd + stringStreamBits === dwgDataStreamEnd`)
 * still says the tail was read from the right bits.
 *
 * ⚠ The order of every tail is §20.4.23–§20.4.29's, and the ACadSharp DWG
 * reader and writer (MIT) read and write each one in the same order — an
 * independent implementation, not a copy: its radius `Leader len`, which
 * §20.4.28 letters `D`, is a `BD` there as here.
 *
 * ⚠ `dimStyle` is §20.4.22's first common HANDLE — `H 3 DIMSTYLE (hard
 * pointer)` — resolved to an absolute handle; null when the handle stream does
 * not parse. ⚠ Draft does not map a file's dimension styles on import, from
 * either format: every imported dimension takes Draft's default style.
 */
export function readDwgDimensionRecord(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): {
  common: DwgCommonEntity;
  /** The DIMSTYLE's absolute handle, or null when the handle stream does not parse. */
  dimStyle: number | null;
  dimension: DwgDimensionRecordCommon;
  body: DwgDimensionRecordBody;
  dataEnd: number;
  stringStreamBits: number;
} | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common) return null;
  const type = common.type;
  if (type < 0x14 || type > 0x1a) return null;
  const dv = dwgFormat(fmt);
  const versionByte = dv.r2010 ? bits.rc() : 0;
  const extrusion = bits.bd3();
  const textMidpoint = bits.rd2();
  const elevation = bits.bd();
  const flags1 = bits.rc();
  const userText = dwgTextSource(data, dv, bits).tv();
  const textRotation = bits.bd();
  const horizontalDirection = bits.bd();
  const insertScale: [number, number, number] = [bits.bd(), bits.bd(), bits.bd()];
  const insertRotation = bits.bd();
  const attachment = bits.bs();
  const linespacingStyle = bits.bs();
  const linespacingFactor = bits.bd();
  const measurement = bits.bd();
  /**
   * ⚠ §20.4.22's *"R2007+"*, as `readDwgDimension` gates them since it read
   * its first AC1021 drawing, and as ACadSharp's reader does. ⚠ The WRITER
   * gates them on R2010+ (`writeDwgDimensionCommonData`), which is the same
   * thing for the only version it writes, AC1032.
   */
  const unknownBit = dv.r2007 ? bits.b() === 1 : false;
  const flipArrow1 = dv.r2007 ? bits.b() === 1 : false;
  const flipArrow2 = dv.r2007 ? bits.b() === 1 : false;
  const insertionPoint = bits.rd2();
  let body: DwgDimensionRecordBody;
  switch (type) {
    case 0x14:
      body = { type, p10: bits.bd3(), p13: bits.bd3(), p14: bits.bd3(), flags2: bits.rc() };
      break;
    case 0x15:
      body = { type, p13: bits.bd3(), p14: bits.bd3(), p10: bits.bd3(), extensionRotation: bits.bd(), rotation: bits.bd() };
      break;
    case 0x16:
      body = { type, p13: bits.bd3(), p14: bits.bd3(), p10: bits.bd3(), extensionRotation: bits.bd() };
      break;
    case 0x17:
      body = { type, p10: bits.bd3(), p13: bits.bd3(), p14: bits.bd3(), p15: bits.bd3() };
      break;
    case 0x18:
      body = { type, p16: bits.rd2(), p13: bits.bd3(), p14: bits.bd3(), p15: bits.bd3(), p10: bits.bd3() };
      break;
    case 0x19:
      body = { type, p10: bits.bd3(), p15: bits.bd3(), leaderLength: bits.bd() };
      break;
    default:
      body = { type: 0x1a, p15: bits.bd3(), p10: bits.bd3(), leaderLength: bits.bd() };
      break;
  }
  const end = dwgDataStreamEnd(data, fmt);
  const dataEnd = bits.position;
  const dimStyle = dwgDimensionStyleHandle(data, fmt, common);
  return {
    common,
    dimStyle,
    dimension: {
      versionByte,
      extrusion,
      textMidpoint,
      elevation,
      flags1,
      userText,
      textRotation,
      horizontalDirection,
      insertScale,
      insertRotation,
      attachment,
      linespacingStyle,
      linespacingFactor,
      measurement,
      unknownBit,
      flipArrow1,
      flipArrow2,
      insertionPoint,
    },
    body,
    dataEnd,
    stringStreamBits: end === null ? 0 : Math.max(0, end - dataEnd),
  };
}

/**
 * The six small entity types, each a short prescription on top of the common
 * entity data — §20.4.20, §20.4.31, §20.4.35, §20.4.39, §20.4.42 and §20.4.43.
 *
 * ⚠ Only the fields each prescription lists. Which are populated depends on
 * `type`, and the completeness oracle is what proves the rest were consumed.
 */
export interface DwgSimpleEntity {
  /** CIRCLE, POINT, RAY/XLINE start, ELLIPSE centre. */
  point: [number, number, number];
  /** RAY/XLINE direction, ELLIPSE semi-major axis. Both WCS. */
  vector: [number, number, number];
  radius: number;
  /** ELLIPSE: minor/major ratio. */
  axisRatio: number;
  /** ELLIPSE: eccentric anomalies, radians. POINT: its X-axis angle in `start`. */
  start: number;
  end: number;
  thickness: number;
  elevation: number;
  extrusion: [number, number, number];
  /** SOLID's four corners, in the entity's own plane. */
  corners: [number, number][];
}

const EMPTY_SIMPLE: DwgSimpleEntity = {
  point: [0, 0, 0],
  vector: [0, 0, 0],
  radius: 0,
  axisRatio: 0,
  start: 0,
  end: 0,
  thickness: 0,
  elevation: 0,
  extrusion: [0, 0, 1],
  corners: [],
};

/**
 * Reads CIRCLE, POINT, SOLID, ELLIPSE, RAY or XLINE.
 *
 * ⚠⚠ **`RAY` and `XLINE` differ only by type code** — §20.4.43 is one line:
 * *"Same as RAY (40) — except for type code."* They are kept distinct because
 * they are not the same thing to a drafter: a ray is bounded at one end.
 *
 * ⚠ **SOLID's corners are 2D with a separate elevation**, and its thickness
 * comes FIRST, before any geometry — the opposite of CIRCLE, where thickness
 * follows the radius. Field order is per-prescription and not a family habit.
 *
 * ⚠ §20.4.39 warns that an ELLIPSE's centre and semi-major axis are **WCS**
 * *"even though an ellipse is planar and has an extrusion vector"*, so they are
 * not in the entity's own plane the way SOLID's corners are.
 */
export function readDwgSimpleEntity(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; entity: DwgSimpleEntity; dataEnd: number } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common) return null;
  const entity: DwgSimpleEntity = { ...EMPTY_SIMPLE, corners: [] };

  switch (common.type) {
    case 0x12: // CIRCLE
      entity.point = bits.bd3();
      entity.radius = bits.bd();
      entity.thickness = bits.bt();
      entity.extrusion = bits.be();
      break;
    case 0x1b: // POINT
      entity.point = bits.bd3();
      entity.thickness = bits.bt();
      entity.extrusion = bits.be();
      // ⚠ §20.4.31's group 50 — the X-axis angle, not a rotation of the point.
      entity.start = bits.bd();
      break;
    case 0x1f: // SOLID
      entity.thickness = bits.bt();
      entity.elevation = bits.bd();
      for (let k = 0; k < 4; k++) entity.corners.push(bits.rd2());
      entity.extrusion = bits.be();
      break;
    case 0x23: // ELLIPSE
      entity.point = bits.bd3();
      entity.vector = bits.bd3();
      // ⚠ A plain 3BD, not a BE: §20.4.39 lists the extrusion uncompressed.
      entity.extrusion = bits.bd3();
      entity.axisRatio = bits.bd();
      entity.start = bits.bd();
      entity.end = bits.bd();
      break;
    case 0x28: // RAY
    case 0x29: // XLINE
      entity.point = bits.bd3();
      entity.vector = bits.bd3();
      break;
    default:
      return null;
  }
  return { common, entity, dataEnd: bits.position };
}

/** §20.4.38's VIEWPORT — a window onto model space, placed in a layout. */
export interface DwgViewport {
  center: [number, number, number];
  width: number;
  height: number;
  viewTarget: [number, number, number];
  viewDirection: [number, number, number];
  twistAngle: number;
  viewHeight: number;
  lensLength: number;
  viewCenter: [number, number];
  circleZoom: number;
  /**
   * §9's PER-VIEWPORT LAYER FREEZE — how many layers this viewport hides.
   *
   * ⛔⛔ **SETTLED 2026-09-10. THE FIELD IS WHAT IT SAYS IT IS — and both the
   * "21 freezes" claim AND the retraction that followed it were wrong, in
   * opposite directions.**
   *
   * It reads **11 / 5 / 5** across the corpus. That was first reported as
   * *"21 per-viewport layer freezes"*, then withdrawn as *"not a frozen-layer
   * count at all"*. **Neither. It is the length of the frozen-layer handle
   * list, and that list contains NULL entries.**
   *
   * Reading `frozenLayerCount` handles from the entity's own-handle stream and
   * resolving each against the object map:
   *
   * | file | count | null slots | real LAYER handles |
   * |---|---|---|---|
   * | `6200-004 GUEST ROOM.dwg` | 11 | 5 | **6** |
   * | `Amalagtive_template.dwt` | 5 | 5 | **0** |
   * | `Amalagtive_template.dwt` | 5 | 5 | **0** |
   *
   * **5 + 6 = 11 and 5 + 0 = 5.** The count is exact; the reader is aligned;
   * the list is simply sparse.
   *
   * ⛔ **AND THE CROSS-FORMAT ORACLE RESOLVES IT COMPLETELY.** Of the six layer
   * handles in `8800`, **exactly ONE — `X-4000-001 MASONRY|-SLAB ON GRADE` —
   * exists in the DXF twin's 553-layer table, and it is precisely the layer the
   * twin marks frozen** with its single group 331. The other five are named
   * `-XTBLK @ 16`, `-XTBLK @ 4`, `A-ANNO-NOTE-DARK @ 4`, `A-ANNO-SYMB @ 16` and
   * `TBLK-TEXT-252 @ 4` — and **zero of the DXF's 553 layers contain an `@` at
   * all.** They exist only in the DWG. The template's twin says zero frozen
   * layers and its two viewports hold zero real handles. *Every number agrees
   * once the nulls and the DWG-only layers are accounted for.*
   *
   * ⚠⚠ **So the drafter-facing figure is ONE**, not twenty-one — one layer
   * frozen in one viewport in the whole corpus. *A count of slots is not a count
   * of layers*, and the original error was reading a list length as a fact about
   * the drawing without once resolving what the list contained.
   *
   * ⚠ The retraction over-corrected because it inferred from a DISAGREEMENT
   * (11 vs 1) that the field was misidentified, when the disagreement was
   * entirely explained by five nulls and five DWG-only layers. **Two wrong
   * readings of one number, and what settled it was neither argument but
   * dereferencing the handles** — the thing neither the count nor the DXF could
   * say on its own.
   *
   * ⛔ **This gap therefore HAS an oracle after all, a one-layer one**: any
   * reader carrying per-viewport freezes must produce exactly
   * `X-4000-001 MASONRY|-SLAB ON GRADE` for `8800`'s viewport and nothing for
   * the template's two. ⚠ It must skip null handles and layers absent from the
   * drawing, or it reports six where a drafter sees one.
   *
   * ⚠ Still unbuilt, and `dxfImport` does not carry it either, so it remains a
   * gap on BOTH readers rather than a DWG asymmetry.
   */
  frozenLayerCount: number;
  statusFlags: number;
  renderMode: number;
  styleSheet: string;
}

/**
 * Reads a VIEWPORT — §20.4.38.
 *
 * ⚠ The longest prescription met so far, and almost all of it is view state
 * rather than geometry: what a layout window is LOOKING at. **The four fields a
 * drafter positions — centre, width, height and view centre — are the first
 * three and the twelfth**, and everything between them has to be consumed
 * exactly or the twelfth is wrong.
 */
export function readDwgViewport(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): {
  common: DwgCommonEntity;
  viewport: DwgViewport;
  dataEnd: number;
  /** ⚠ §20.1's string stream — the same thing a DIMENSION reports. See below. */
  stringStreamBits: number;
} | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x22) return null;

  const center = bits.bd3();
  const width = bits.bd();
  const height = bits.bd();
  const viewTarget = bits.bd3();
  const viewDirection = bits.bd3();
  const twistAngle = bits.bd();
  const viewHeight = bits.bd();
  const lensLength = bits.bd();
  bits.bd(); // front clip Z
  bits.bd(); // back clip Z
  bits.bd(); // snap angle
  const viewCenter = bits.rd2();
  bits.rd2(); // snap base
  bits.rd2(); // snap spacing
  bits.rd2(); // grid spacing
  const circleZoom = bits.bs();
  const vv = dwgFormat(fmt);
  if (vv.r2007) bits.bs(); // grid major (R2007+)
  const frozenLayerCount = bits.bl();
  if (frozenLayerCount < 0 || frozenLayerCount > 1 << 20) return null;
  const statusFlags = bits.bl();
  // ⚠ `Style Sheet` is a TV — inline before R2007, the stream after.
  const vText = dwgTextSource(data, vv, bits);
  const styleSheet = vText.tv();
  const renderMode = bits.rc();
  bits.b(); // UCS at origin
  bits.b(); // UCS per viewport
  bits.bd3(); // UCS origin
  bits.bd3(); // UCS X axis
  bits.bd3(); // UCS Y axis
  bits.bd(); // UCS elevation
  bits.bs(); // UCS ortho view type
  bits.bs(); // ShadePlot mode (R2004+)
  if (vv.r2007) {
    bits.b(); // use default lights (R2007+)
    bits.rc(); // default lighting type
    bits.bd(); // brightness
    bits.bd(); // contrast
    bits.cmc(); // ambient light colour
  }
  /**
   * ⚠⚠ **THE SAME EIGHTEEN BITS AS A DIMENSION, AND NOW NAMED** — §20.1's
   * string stream. `Style Sheet` is a `TV` and it is empty on all four of these
   * viewports, so the stream is a `BS 0` (2 bits) and its 16-bit size field:
   * **exactly 18**, the same arithmetic that gives a dimension with empty user
   * text 18 and one with a 24-character note 410.
   *
   * ⚠ The old note reasoned that *"two unrelated prescriptions sharing an
   * identical undocumented tail makes it a property of the format rather than
   * of either type"*. **That was right, and understated**: it is a property of
   * §20.1, which every object obeys. It also observed that *"eleven other
   * entity types end exactly on the data stream with no tail at all"* — ⚠ **not
   * re-measured here**, and worth asking of any reader that reports a zero
   * while its record carries a `TV`.
   */
  const end = dwgDataStreamEnd(data, fmt);
  const stringStreamBits = end === null ? 0 : Math.max(0, end - bits.position);
  return {
    common,
    stringStreamBits,
    viewport: {
      center,
      width,
      height,
      viewTarget,
      viewDirection,
      twistAngle,
      viewHeight,
      lensLength,
      viewCenter,
      circleZoom,
      frozenLayerCount,
      statusFlags,
      renderMode,
      styleSheet,
    },
    dataEnd: bits.position,
  };
}

/** §20.4.47's LEADER. */
export interface DwgLeader {
  /** §20.4.47: 0 MTEXT, 1 TOLERANCE, 2 INSERT, 3 none. */
  annotationType: number;
  pathType: number;
  points: [number, number, number][];
  origin: [number, number, number];
  extrusion: [number, number, number];
  xDirection: [number, number, number];
  boxHeight: number;
  boxWidth: number;
  hooklineOnXDirection: boolean;
  arrowheadOn: boolean;
}

/**
 * Reads a LEADER — §20.4.47.
 *
 * ⚠⚠ **This prescription ends in fields the specification calls `Unknown`** —
 * a `BS` and two `B`s for R2000+, with no names and no meanings. They are
 * consumed rather than named, and **the completeness oracle is the only thing
 * that says the count is right**: there is nothing in the DXF to compare them
 * against, by construction.
 */
export function readDwgLeader(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { common: DwgCommonEntity; leader: DwgLeader; dataEnd: number } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x2d) return null;

  bits.b(); // §20.4.47: "Always seems to be 0."
  const annotationType = bits.bs();
  const pathType = bits.bs();
  const count = bits.bl();
  if (count < 0 || count > 1 << 20) return null;
  const points: [number, number, number][] = [];
  for (let i = 0; i < count; i++) points.push(bits.bd3());
  const origin = bits.bd3();
  const extrusion = bits.bd3();
  const xDirection = bits.bd3();
  bits.bd3(); // offset to block insertion point — §20.4.47 calls it unused
  bits.bd3(); // endpoint projection (R14+)
  const boxHeight = bits.bd();
  const boxWidth = bits.bd();
  const hooklineOnXDirection = bits.b() === 1;
  const arrowheadOn = bits.b() === 1;
  /**
   * ⚠⚠ **§20.4.47's three R2000+ `Unknown` fields are NOT present here.** The
   * prescription ends with a `BS` and two `B`s, unnamed and unexplained; reading
   * them overshoots the data stream by exactly 20 bits on both of this
   * drawing's leaders, and omitting them lands on it exactly.
   *
   * ⚠ There is nothing in the DXF to compare them against — they have no
   * meaning to compare — **so the completeness oracle is the only instrument
   * that could have decided this either way.**
   */

  return {
    common,
    leader: {
      annotationType,
      pathType,
      points,
      origin,
      extrusion,
      xDirection,
      boxHeight,
      boxWidth,
      hooklineOnXDirection,
      arrowheadOn,
    },
    dataEnd: bits.position,
  };
}

/** §20.4.94's SPATIAL_FILTER — the boundary an xref is clipped to. */
export interface DwgSpatialFilter {
  /** The boundary in the DEFINITION's own coordinates, 2D. */
  boundary: [number, number][];
  /** §20.4.94's `Dispbound` — group 71, whether the clip is active. */
  displayed: boolean;
  /**
   * §20.4.94's two 4×3 matrices, column-major, twelve doubles each.
   *
   * ⚠⚠ **Returned rather than skipped, because `boundary` is UNUSABLE without
   * them** — it is in neither the definition's space nor the world's, measured
   * both ways, and *a record does not carry an inverse transform unless
   * something needs converting.*
   */
  inverseBlockTransform: number[];
  clipBoundTransform: number[];
}

/** §20.4.48's MULTILEADER — the leaders only. */
export interface DwgMLeader {
  /**
   * One entry per LEADER_LINE: its points, with the root's connection point
   * last, and the LANDING its root declares.
   *
   * ⚠ The landing is the root's, repeated on each of its lines — one note with
   * two arrows has one shoulder. Carried per line rather than per root because
   * that is the shape the importer builds in, and a second nesting level here
   * would exist only to be flattened at the one call site.
   */
  leaders: { points: [number, number][]; landing: number }[];
  /**
   * **The note itself — the words on the end of the leader.**
   *
   * ⛔⛔ **116 leaders imported with NO TEXT**, against 122 of 163 carrying it in
   * the DXF twin: `PEMKO 369-DP`, `GLAZING TAPE`, `3/16" CAULKING`,
   * `1"x1/4" FLAT BAR`. **A leader pointing at something with nothing written on
   * it** — the arrow arrived and the annotation did not.
   *
   * ⚠⚠ **Taken from the STRING STREAM, not from §20.4.86's content block**,
   * which is what this reader's own note said was needed: *"the content block
   * sits past the leaders and is not read yet."* True, and it turned out not to
   * be necessary — R2007+ moves every string in an object to the stream at its
   * far end, so the note is reachable without walking the block that contains
   * it. **The cheaper route existed because of a rule this file already knew.**
   *
   * ⚠ The FIRST string, measured across all 116: it is the annotation every
   * time, and what follows is the stream running into other data. The count and
   * every value are checked against the twin — see `dwgMLeaderText.test.ts`.
   */
  text: string;
  /** §20.4.86/§20.4.48's properties past the leaders, R2010+ (0.6.7) — see `readDwgMLeader`. */
  properties?: DwgMLeaderProperties;
}

/**
 * Reads §20.4.48's MULTILEADER: its leader geometry, its note, and (0.6.7) the
 * properties its leaders draw with.
 *
 * ## ⚠⚠ THE PREFIX WAS THE WHOLE PROBLEM, AND IT WAS NOT THIS RECORD'S FAULT
 *
 * This record sat unread for months behind a *"5,658 bits of graphics"* run-up
 * that no offset explained. **It was `BLL`'s length prefix** — see `dwgBits.ts`
 * — and once the graphics were skipped correctly the entity's first field reads
 * `BS = 2`, exactly the version its own DXF states.
 *
 * ## ⚠⚠ TWO PLACES THE SPECIFICATION DOES NOT MATCH THE FILE
 *
 * §20.4.86 says its context begins with `AcDbAnnotScaleObjectContextData`,
 * which resolves through §20.4.71 to §20.4.89's `BS` version, `B`, `B`.
 * **There is no such preamble here** — the leader-root count follows the
 * entity's version directly.
 *
 * ⛔⛔ **The per-leader-line tail IS §20.4.86's** (0.6.7) — `BS` type, `CMC`
 * colour, `BL` weight, `BD` arrow size, `BL` overrides, the two handles in the
 * handle stream — **and the BREAKS before it are a count of groups**: `BL`
 * break-info count, then per group a `BL` segment index, a `BL` pair count
 * and the pairs. ⚠ This reader read the three `BL`s unconditionally and then
 * "`BS` and two bits", documented as measured on all 116 records against the
 * overall scale — and it DID land there, because all 116 tails are identical
 * (count 0, type 1, ByBlock, weight −2, size 0, flags 0), so a wrong walk of
 * the same width fits every one of them. **A population of identical
 * records is one record.** Settled by NAMED values instead: read this way,
 * every field from here to the end of the entity — the line's ByBlock colour,
 * the context's scale, text height and arrow size, the entity's override
 * flags, colours, weight, arrow size and content type — equals what the DXF
 * twin states, on all 120 records of the three twins (`leaderStyles.test.ts`).
 *
 * ## ⛔ AND PAST THE LEADERS (0.6.7): the context's text, the entity's properties
 *
 * The rest of §20.4.86's context — scale, base, text height, arrow size,
 * landing gap, the text or block content — and §20.4.48's own properties:
 * override flags, leader type and colour, weight, landing, arrow, content
 * type, text colour. `properties` holds what Draft's leaders use; its handles
 * (style, arrow, text style) are `dwgMLeaderHandles`'. ⚠ R2010+ only: an
 * R2007 MULTILEADER has the arrowhead and block-label lists §20.4.48 gates on
 * R2007, and no drawing here holds one — `properties` is absent there rather
 * than read in a shape nobody has seen.
 */
export function readDwgMLeader(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  typeCode: number,
): { common: DwgCommonEntity; mleader: DwgMLeader } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== typeCode) return null;

  // ⚠ §20.4.48's version, and the file says 2 — the same number its DXF twin
  // writes in group 270. It is the proof the data stream starts here.
  /**
   * ⚠⚠ **R2010+ ONLY** — §20.4.48: *"R2010+ BS 270 Version"*, and §20.4.86's
   * leader-line block and root attachment direction are *"R2010"* too. An
   * R2007 multileader has none of the three. ⚠ **Written from the
   * specification: no 2007 drawing on this machine holds a MULTILEADER** (the
   * library model has the class and no instance), so the R2007 branch is unmet.
   */
  const mv = dwgFormat(fmt);
  if (mv.r2010 && bits.bs() !== 2) return null;

  const roots = bits.bl();
  if (roots < 0 || roots > 8) return null;
  const leaders: { points: [number, number][]; landing: number }[] = [];
  /** Leader lines read — each puts two handles (linetype, arrow) before the content's. */
  let lineCount = 0;

  for (let r = 0; r < roots; r++) {
    bits.b(); // content valid
    bits.b(); // undocumented; conventionally written true
    const connection = bits.bd3();
    bits.bd3(); // direction
    const breaks = bits.bl();
    if (breaks < 0 || breaks > 1 << 12) return null;
    for (let i = 0; i < breaks; i++) {
      bits.bd3();
      bits.bd3();
    }
    bits.bl(); // leader index
    /**
     * ⛔⛔ **THE LANDING, read since this parser was written and DISCARDED.**
     * It is the horizontal shoulder the note sits on, and the DXF twin carries
     * it on **127 of 127** leaders — `{ leaderLanding: 12 }` — while this path
     * gave every one of them nothing. **The fourth producer-with-no-consumer in
     * this importer**, and the cheapest: the value was already on the wire and
     * one `bits.bd()` away from being kept.
     *
     * ⚠ It belongs to the ROOT, not to a line: one note with two arrows has one
     * shoulder, so every leader line built from this root carries the same
     * figure — which is exactly what the DXF path does with it.
     */
    const landing = bits.bd();
    const lines = bits.bl();
    if (lines < 0 || lines > 1 << 10) return null;

    for (let l = 0; l < lines; l++) {
      const count = bits.bl();
      if (count < 0 || count > 1 << 16) return null;
      const points: [number, number][] = [];
      for (let i = 0; i < count; i++) {
        const p = bits.bd3();
        points.push([p[0], p[1]]);
      }
      // ⚠ A COUNT of break groups, each a segment index and its pairs — see the header.
      const infos = bits.bl();
      if (infos < 0 || infos > 1 << 12) return null;
      for (let k = 0; k < infos; k++) {
        bits.bl(); // segment index
        const pairs = bits.bl();
        if (pairs < 0 || pairs > 1 << 12) return null;
        for (let i = 0; i < pairs; i++) {
          bits.bd3();
          bits.bd3();
        }
      }
      bits.bl(); // leader line index
      if (mv.r2010) {
        lineCount++;
        bits.bs(); // leader type
        bits.cmc(); // line colour
        bits.bl(); // line weight
        bits.bd(); // arrow size
        bits.bl(); // override flags
      }
      /**
       * ⚠⚠ **The connection point is the far end of every line.** Measured:
       * all 125 leader lines across all 116 records carry exactly ONE point,
       * so a line alone is an arrowhead with no direction. The root's
       * connection point — where the leader meets its content — is the other
       * end, and without it there is no leader to draw.
       */
      if (points.length) points.push([connection[0], connection[1]]);
      leaders.push({ points, landing });
    }
    if (mv.r2010) bits.bs(); // attachment direction — §20.4.86: R2010
  }
  /**
   * ⚠⚠ **The note, from the STRING STREAM.** See `DwgMLeader.text`: R2007+ puts
   * every string in an object at its far end, so the annotation is reachable
   * without walking §20.4.86's content block — which this reader still does not
   * parse, and no longer has to in order to say what the leader says.
   *
   * ⚠ A stream that will not read leaves the text EMPTY rather than failing the
   * whole record: a leader with no words is a state §8.11 already allows, and it
   * is what this reader produced for every multileader until now.
   */
  const strings = readDwgStringStream(data, fmt);
  const text = strings ? strings.tu() : "";
  const properties = mv.r2010 ? readDwgMLeaderProperties(bits, fmt, r2013Plus, lineCount) : undefined;
  return { common, mleader: { leaders, text, ...(properties ? { properties } : {}) } };
}

/** §20.4.48's MULTILEADER properties Draft's leaders use — see `readDwgMLeader`. */
export interface DwgMLeaderProperties {
  /** The context's text height, arrow size and landing gap (§20.4.86's 41, 140, 145). */
  textHeight: number;
  arrowSize: number;
  landingGap: number;
  /** The content is a BLOCK, which a Draft leader cannot carry. */
  blockContent: boolean;
  /** Group 90: which of the style's properties this leader overrides. */
  overrideFlags: number;
  /** Groups 91 and 92 as the DXF states them — a raw colour (`acadRawColour`). */
  lineColor: number;
  textColor: number;
  /** Group 171: hundredths of a millimetre, or −1/−2/−3. */
  lineweight: number;
  /** How many handles come before the entity's own five: the lines' two each, and the content's one. */
  handlesBefore: number;
}

/**
 * The context past the leader roots, then the entity's properties — §20.4.86
 * and §20.4.48 in their order, R2010+ (the caller's gate). `null` when the walk
 * ends somewhere a field cannot be.
 */
function readDwgMLeaderProperties(
  bits: DwgBits,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  lineCount: number,
): DwgMLeaderProperties | null {
  const v = dwgFormat(fmt);
  try {
    bits.bd(); // overall scale
    bits.bd3(); // content base
    const textHeight = bits.bd();
    const arrowSize = bits.bd();
    const landingGap = bits.bd();
    bits.bs(); // left attachment
    bits.bs(); // right attachment
    bits.bs(); // text align type
    bits.bs(); // attachment type
    const hasText = bits.b() === 1;
    let hasBlock = false;
    if (hasText) {
      if (!v.r2007) bits.t(); // the label — in the string stream from R2007
      bits.bd3(); // normal
      bits.bd3(); // location
      bits.bd3(); // direction
      bits.bd(); // rotation
      bits.bd(); // boundary width
      bits.bd(); // boundary height
      bits.bd(); // line spacing factor
      bits.bs(); // line spacing style
      bits.cmc(); // text colour (the context's)
      bits.bs(); // alignment
      bits.bs(); // flow direction
      bits.cmc(); // background colour
      bits.bd(); // background scale
      bits.bl(); // background transparency
      bits.b(); // background fill
      bits.b(); // background mask
      bits.bs(); // column type
      bits.b(); // height automatic
      bits.bd(); // column width
      bits.bd(); // column gutter
      bits.b(); // column flow reversed
      const columns = bits.bl();
      if (columns < 0 || columns > 1 << 12) return null;
      for (let i = 0; i < columns; i++) bits.bd();
      bits.b(); // word break
      bits.b(); // unknown
    } else {
      hasBlock = bits.b() === 1;
      if (hasBlock) {
        bits.bd3();
        bits.bd3();
        bits.bd3();
        bits.bd();
        bits.cmc();
        for (let i = 0; i < 16; i++) bits.bd();
      }
    }
    bits.bd3(); // base point
    bits.bd3(); // base direction
    bits.bd3(); // base vertical
    bits.b(); // normal reversed
    bits.bs(); // top attachment
    bits.bs(); // bottom attachment
    // §20.4.48's own properties.
    const overrideFlags = bits.bl();
    bits.bs(); // leader type
    const lineColor = bits.cmc().rgb | 0;
    const lineweight = bits.bl() | 0;
    bits.b(); // landing enabled
    bits.b(); // dog-leg enabled
    bits.bd(); // landing distance
    bits.bd(); // arrow size
    bits.bs(); // content type
    bits.bs(); // left attachment
    bits.bs(); // right attachment
    bits.bs(); // text angle type
    bits.bs(); // text alignment
    const textColor = bits.cmc().rgb | 0;
    bits.b(); // text frame
    bits.cmc(); // block colour
    bits.bd3(); // block scale
    bits.bd(); // block rotation
    bits.bs(); // block connection
    bits.b(); // annotative
    bits.bs(); // attachment direction
    bits.bs(); // top attachment
    bits.bs(); // bottom attachment
    if (r2013Plus) bits.b(); // text extended
    if (![textHeight, arrowSize, landingGap].every(Number.isFinite)) return null;
    return {
      textHeight,
      arrowSize,
      landingGap,
      blockContent: hasBlock,
      overrideFlags,
      lineColor,
      textColor,
      lineweight,
      handlesBefore: 2 * lineCount + (hasText || hasBlock ? 1 : 0),
    };
  } catch {
    return null;
  }
}

/**
 * A MULTILEADER's own handles, past the common ones: §20.4.48's style (340),
 * arrowhead (342) and text style (343) — after the leader lines' two each and
 * the content's one (`properties.handlesBefore`). Absolute, or null.
 */
export function dwgMLeaderHandles(
  data: Uint8Array,
  fmt: DwgFormatArg,
  common: DwgCommonEntity,
  properties: DwgMLeaderProperties,
): { style: number | null; arrow: number | null; textStyle: number | null } {
  const at = (k: number) => dwgEntityHandleAt(data, fmt, common, properties.handlesBefore + k);
  // 0 the style, 1 the leader linetype, 2 the arrowhead, 3 the text style, 4 the block style.
  return { style: at(0), arrow: at(2), textStyle: at(3) };
}

/** §20.4.80's IMAGE — and a WIPEOUT is one, which is why this is not named for either. */
export interface DwgImage {
  /** The insertion point: the image's lower-left corner in world space. */
  insert: [number, number, number];
  /**
   * ⚠⚠ `uvec` and `vvec` are **PER PIXEL**, not per image. A WIPEOUT is 1 × 1
   * pixel so the two coincide there — and that coincidence is exactly what made
   * the DXF importer's `case "WIPEOUT"` able to use them as whole-image edges.
   * **`size` is what separates the cases**, so it is returned rather than
   * assumed, and a caller that ignores it is correct only by luck.
   */
  u: [number, number, number];
  v: [number, number, number];
  /** Image size in PIXELS. `[1, 1]` for every wipeout. */
  size: [number, number];
  /** Bit-coded display properties: 1 show, 2 show unaligned, 4 clip, 8 transparent. */
  displayProps: number;
  /**
   * ⚠ Clipping ON/OFF — and OFF means *mask the whole image rectangle*, not
   * *no mask*. Reading it as "nothing" silently drops the mask entirely.
   */
  clipping: boolean;
  brightness: number;
  contrast: number;
  fade: number;
  /** R2010+: 0 = clip outside the boundary, 1 = inside. False before R2010. */
  clipInside: boolean;
  /** §20.4.80's `clipbndtype`: 1 = rectangle stated as opposite corners, 2 = polygon. */
  boundaryType: number;
  /** The clip boundary, in the image's own pixel space with Y running DOWN. */
  boundary: [number, number][];
}

/**
 * ⛔⛔ **THE `IMAGEDEF` HANDLE IS DELIBERATELY NOT RETURNED, and the first draft
 * of this reader returned it wrong.**
 *
 * It was read from `readDwgEntityHandles`' `xdictionary` — which is the
 * EXTENSION dictionary, a different handle entirely. The real one is the first
 * of the entity's own handles, resolved against its own handle by §20.4.2's
 * relative codes.
 *
 * ⚠⚠ **It is left out rather than corrected, because it cannot be CHECKED.**
 * A wipeout's imagedef points at a built-in white pixel and is of no
 * use to a mask, and there is no `IMAGE` anywhere in the corpus to verify the
 * handle against. **A field nobody can test, in a reader that otherwise has a
 * free oracle, is the one part that would look finished** — which is the whole
 * argument of `dwgImageWitness.test.ts`. It goes in with the specimen.
 */

/**
 * Reads §20.4.80's IMAGE — **which is also what a WIPEOUT is.**
 *
 * ## ⚠⚠ ONE READER, BECAUSE THEY ARE ONE RECORD
 *
 * A `WIPEOUT` subclasses `AcDbRasterImage` and carries the identical field
 * layout; what differs is only that its image is a 1 × 1 white pixel and that
 * a CAD program draws it as a mask. **Writing two readers would be writing the
 * same bit walk twice and letting them drift** — and the DXF side already proves
 * the shape is shared, since `case "WIPEOUT"` and `case "IMAGE"` read the same
 * group codes and differ only in how they scale them.
 *
 * ⚠ Both are CLASS types, so the type code is per drawing and is passed in
 * rather than compared against a constant — the same argument `readDwgSortEntsTable`
 * and `readDwgSpatialFilter` take, and for the same reason.
 */
export function readDwgImage(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  typeCode: number,
): { common: DwgCommonEntity; image: DwgImage } | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== typeCode) return null;

  bits.bl(); // class version — informational; writers disagree about it.
  const insert = bits.bd3();
  const u = bits.bd3();
  const v = bits.bd3();
  const size = bits.rd2();
  const displayProps = bits.bs();
  const clipping = bits.b() === 1;
  const brightness = bits.rc();
  const contrast = bits.rc();
  const fade = bits.rc();
  /**
   * ⚠⚠ **R2010+ ONLY — and reading it unconditionally costs one bit that
   * shifts every field after it.** The corpus holds both an AC1032 and an
   * AC1024 drawing, so a reader that got this wrong would work on one file and
   * silently misplace the boundary on the other. `dwgIsR2010Plus` is the same
   * predicate every other reader here takes.
   */
  const clipInside = dwgFormat(fmt).r2010 ? bits.b() === 1 : false; // §20.4.95: R2010+
  const boundaryType = bits.bs();

  const boundary: [number, number][] = [];
  if (boundaryType === 1) {
    // ⚠ A rectangle stated as two OPPOSITE CORNERS, not a two-point polygon —
    // which would be a degenerate loop enclosing nothing.
    boundary.push(bits.rd2(), bits.rd2());
  } else {
    const count = bits.bl();
    if (count < 0 || count > 1 << 16) return null;
    for (let i = 0; i < count; i++) boundary.push(bits.rd2());
  }

  return {
    common,
    image: {
      insert,
      u,
      v,
      size,
      displayProps,
      clipping,
      brightness,
      contrast,
      fade,
      clipInside,
      boundaryType,
      boundary,
    },
  };
}

/**
 * Reads a SPATIAL_FILTER — §20.4.94, *"used to clip external references"*.
 *
 * ⚠ **`Numpts` of 2 is a RECTANGLE stated as opposite corners**, not a
 * two-point boundary that encloses nothing — the same convention §20.4.80's
 * image clip uses, and 36 of `6200-004`'s 36 filters are that shape.
 *
 * ⚠⚠ **The front and back clip distances are CONDITIONAL** — `Frontdist` is
 * present only when `Frontclipon` is 1, and likewise for the back. Reading them
 * unconditionally shifts both twelve-double matrices and everything after.
 * **This is the shape that broke the multileader isthmus**, where a missing
 * `BL Column sizes count` announced itself at the following field.
 */
export function readDwgSpatialFilter(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  typeCode: number,
): DwgSpatialFilter | null {
  const bits = new DwgBits(data);
  const type = readDwgObjectHead(bits, fmt)?.type ?? -1;
  if (type !== typeCode) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  if (dwgFormat(fmt).r2004) bits.b(); // XDictionary-missing flag — §20.1: R2004+
  if (r2013Plus) bits.b();

  const count = bits.bs();
  if (count < 2 || count > 1 << 12) return null;
  const boundary: [number, number][] = [];
  // ⚠ `2RD`, a RAW pair — not `2BD`. The spec says so and the values prove it.
  for (let i = 0; i < count; i++) boundary.push(bits.rd2());
  bits.bd3(); // extrusion
  bits.bd3(); // clip bound origin
  const displayed = bits.bs() !== 0;
  const frontOn = bits.bs() !== 0;
  if (frontOn) bits.bd();
  const backOn = bits.bs() !== 0;
  if (backOn) bits.bd();
  const inverseBlockTransform: number[] = [];
  for (let i = 0; i < 12; i++) inverseBlockTransform.push(bits.bd());
  const clipBoundTransform: number[] = [];
  for (let i = 0; i < 12; i++) clipBoundTransform.push(bits.bd());
  /**
   * ⛔⛔ **THE TWO 4×3 MATRICES ARE NOT READ, AND THAT MAKES `boundary`
   * UNUSABLE AS IT STANDS.** An earlier version of this comment claimed Draft's
   * clip is in the definition's own coordinates *"which is what `boundary`
   * carries"*. **Measured, and it is false.**
   *
   * | | |
   * |---|---|
   * | ⛔ definition space | `PEMKO 369DP`'s geometry spans `x −0.3…0.0, y −0.2…0.2`; its boundary is at `744, −189` |
   * | ⛔ world space | **nine** placements of that block, at nine different insertion points, share ONE boundary |
   *
   * ⚠⚠ **So it is a third space, and §20.4.94's *"inverse block transformation
   * matrix"* is what defines it** — a record does not carry an inverse transform
   * unless something needs converting.
   *
   * ⚠ Blocks whose placements carry DIFFERENT boundaries (`plan`, 4 of them) are
   * not evidence against this: `block.ts` says outright that *"two references to
   * one site plan can show two different parts of it"*. **The nine that AGREE
   * are the load-bearing observation.**
   *
   * ## ⚠⚠ SETTLED: `inverseBlockTransform`, READ AS THREE ROWS OF FOUR
   *
   * §20.4.94 calls it *"double[4][3], column major order"*, and **the reading
   * that works is three rows of four** — `x' = m0·x + m1·y + m3`. The other
   * reading puts `PEMKO 369DP`'s boundary at `−141,882`.
   *
   * **Verified against a STATED extent, not a plausible one:** transformed, that
   * block's boundary is `x −0.25…0.0, y −0.2…0.2` against its own geometry's
   * `x −0.3…0.0, y −0.2…0.2`. **Across all 36 filters: 31 of 31 verifiable land
   * inside their block's extent.**
   *
   * ⛔ **The other 5 are XREFS** — flag `70 = 12`, with paths like
   * `..\4000 masonry\4000-001 MASONRY.dwg`. **Their geometry is in another
   * file, so their extent is empty and the test cannot be applied.** They are
   * unverifiable rather than failing — and since §20.4.94 exists *"to clip
   * external references"*, **the canonical case is exactly the one this corpus
   * cannot check.**
   *
   * ⚠ `clipBoundTransform` is the IDENTITY on these records, so it is not the
   * one to apply. That is measured on this corpus and not a claim about the
   * format.
   */
  return { boundary, displayed, inverseBlockTransform, clipBoundTransform };
}

/** §20.4.44's DICTIONARY — *"a list of pairs of string/objhandle"*. */
export interface DwgDictionary {
  /** Entry name → the handle it names. */
  entries: Map<string, number>;
}

/**
 * Reads a DICTIONARY — §20.4.44, type `0x2a`.
 *
 * ## ⚠⚠ THE CAPABILITY, NOT A DETAIL OF WHATEVER NEEDED IT FIRST
 *
 * **6,980 dictionary objects across the three real drawings and this reader had
 * never read one.** Four separate losses hang off this single mechanism:
 *
 * | | |
 * |---|---|
 * | `ACAD_IMAGE_DICT` | **the only route to a DWG's image definitions** — without it the image feature has no DWG door at all |
 * | `ACAD_FILTER` → `SPATIAL` | §7c's xref clipping, 36 references arriving whole |
 * | the layout dictionary | §9's sheets |
 * | the plot-settings dictionary | named page setups |
 *
 * ## ⚠ THE TWO HALVES ARE IN DIFFERENT STREAMS — `SORTENTSTABLE`'s SHAPE EXACTLY
 *
 * The NAMES are `TV`s, so on R2007+ they live in the string stream; the
 * HANDLES are in the handle stream. **They pair by INDEX**, and a reader taking
 * both from one stream gets names and handles that are individually valid and
 * collectively wrong — *the same trap §20.4.93 shouts about, in a record that
 * does not shout.*
 */
export function readDwgDictionary(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): DwgDictionary | null {
  const bits = new DwgBits(data);
  const type = readDwgObjectHead(bits, fmt)?.type ?? -1;
  if (type !== 0x2a) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  const xdicMissing = dwgFormat(fmt).r2004 ? bits.b() === 1 : false /* §20.1: R2004+ */;
  if (r2013Plus) bits.b();

  const count = bits.bl();
  if (count < 0 || count > 1 << 16) return null;
  bits.bs(); // 281 cloning flag
  bits.rc(); // 280 hard-owner flag

  /**
   * ⚠⚠ **An EMPTY dictionary is valid and has no string stream**, so asking for
   * one returns null and the whole record would be refused. **608 of this
   * drawing's 3,357 dictionaries are empty** — 18%, and the first version of
   * this reader dropped every one of them while reporting the other 2,749 as a
   * success. The count is read BEFORE the strings for exactly this reason.
   */
  const names: string[] = [];
  if (count > 0) {
    const r2007 = dwgFormat(fmt).r2007;
    const strings = r2007 ? readDwgStringStream(data, fmt) : bits;
    if (!strings) return null;
    for (let i = 0; i < count; i++) names.push(r2007 ? strings.tu() : strings.t());
  }

  const end = dwgDataStreamEnd(data, fmt);
  if (end === null) return null;
  const hb = new DwgBits(data);
  hb.position = end + 1;
  const resolve = (h: { code: number; value: number }): number =>
    h.code === 6
      ? self.value + 1
      : h.code === 8
        ? self.value - 1
        : h.code === 0xa
          ? self.value + h.value
          : h.code === 0xc
            ? self.value - h.value
            : h.value;
  hb.handle(); // parenthandle
  for (let i = 0; i < reactors; i++) hb.handle();
  if (!xdicMissing) hb.handle();

  const entries = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const handle = resolve(hb.handle());
    // ⚠ Paired by INDEX with the names above — see the header.
    if (names[i]) entries.set(names[i], handle);
  }
  return { entries };
}

/** §20.4.93's SORTENTSTABLE — §6.11's draw order, as the DWG stores it. */
export interface DwgSortEntsTable {
  /** The block whose entities this orders — model space, or a sheet's block. */
  owner: number;
  /** Entity handle → the handle it sorts BY. Absent means sort by its own. */
  keys: Map<number, number>;
}

/**
 * Reads a SORTENTSTABLE — §20.4.93.
 *
 * ## ⚠⚠ THE TWO HALVES ARE IN DIFFERENT STREAMS, AND THE SPEC SHOUTS ABOUT IT
 *
 * §20.4.93 says the sort handles are *"CODE 0, i.e. part of the main bit stream,
 * **not of the handle bit stream!**"* — its own exclamation mark. The ENTITY
 * handles are in the handle stream, and the two lists are paired by INDEX.
 *
 * ⚠ So a reader that took both from one stream would produce pairs that are
 * individually valid handles and collectively nonsense — **every entity given
 * another entity's depth**, which draws a plausible picture in the wrong order.
 *
 * ⚠⚠ **Draw order survives a DXF import and was lost on a DWG one**, so the same
 * drawing came out differently depending on which door it entered by, and a
 * hatch drawn over its own boundary looked like Draft's fault.
 */
export function readDwgSortEntsTable(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
  typeCode: number,
): DwgSortEntsTable | null {
  const bits = new DwgBits(data);
  const type = readDwgObjectHead(bits, fmt)?.type ?? -1;
  if (type !== typeCode) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  // §20.1's EED, a run of length-prefixed blocks closed by a zero length.
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  const xdicMissing = dwgFormat(fmt).r2004 ? bits.b() === 1 : false /* §20.1: R2004+ */;
  // ⚠ §20.1's R2013+ `Has DS binary data` bit — the omission that was shifting
  // block base points by one bit. Same trap, same place in the prologue.
  if (r2013Plus) bits.b();

  const count = bits.bl();
  if (count < 0 || count > 1 << 20) return null;
  const sorts: number[] = [];
  for (let i = 0; i < count; i++) sorts.push(bits.handle().value);

  const end = dwgDataStreamEnd(data, fmt);
  if (end === null) return null;
  const hb = new DwgBits(data);
  hb.position = end + 1;

  const resolve = (h: { code: number; value: number }): number =>
    h.code === 6
      ? self.value + 1
      : h.code === 8
        ? self.value - 1
        : h.code === 0xa
          ? self.value + h.value
          : h.code === 0xc
            ? self.value - h.value
            : h.value;

  hb.handle(); // parenthandle
  for (let i = 0; i < reactors; i++) hb.handle();
  if (!xdicMissing) hb.handle();
  const owner = resolve(hb.handle());

  const keys = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const entity = resolve(hb.handle());
    // ⚠ Paired by INDEX with the data stream's list — see the header.
    if (entity) keys.set(entity, sorts[i] ?? entity);
  }
  return { owner, keys };
}

/** §20.4.52's BLOCK HEADER — a block definition's record. */
export interface DwgBlockHeader {
  name: string;
  basePoint: [number, number, number];
  anonymous: boolean;
  hasAttributes: boolean;
  isXref: boolean;
  xrefOverlaid: boolean;
  /**
   * ⚠ §20.4.52's R2000+ `Loaded Bit`: **0 indicates loaded for an xref**, so
   * this field is the raw bit INVERTED and reads as its name.
   *
   * ⚠⚠ **IT MEANS UNLOADED, NOT UNRESOLVED — measured 2026-09-20.** Every one
   * of the corpus's 8 references contributed xref-dependent layers to its host
   * (78 to 135 each), so all 8 were FOUND AND READ at save time; the four that
   * read `false` are **UNLOADED** references — symbol tables kept, geometry not
   * drawn, *a state the drafter chose.* ⛔ `dwgImport` therefore does NOT map
   * this onto `XrefSource.status`, whose two values report on Draft's own read
   * attempt. See §7f and `dwgBlockHeaderAlignment.test.ts`, which pins the split.
   *
   * ⛔⛔ **`dwgTableObjects.ts` HAS A `loaded` OF THE OPPOSITE POLARITY.** Its
   * field is the RAW bit, because it writes one — same name, same `boolean`,
   * and therefore **structurally assignable**. Nothing crosses today: the
   * exporter writes `loaded: false` on blocks that are never xrefs. ⚠ The first
   * DWG WRITE of a drawing that HAS references is where a spread from this
   * record into that one would invert the bit and say nothing.
   */
  loaded: boolean;
  /**
   * §20.4.52's R2004+ `Xref pname` — *"Xref pathname. That's right: DXF 1 AND
   * 3!"*, the specification's own exclamation.
   *
   * ⚠⚠ **The SECOND string in the stream**, after the entry name. Empty for an
   * ordinary block, which is how it reads on the 120 of 125 that are not
   * references — **so an empty value here is a fact and not a failure.**
   */
  xrefPath: string;
  /**
   * Bit offset of §20.4.52's flag run — the `xrefindex` that opens it.
   *
   * ⚠ Diagnostic, kept because this run's alignment is what was wrong, and a
   * caller cannot search for the offset otherwise. The flags here now AGREE
   * with the `Xref pname` beside them — see the reader.
   */
  flagsAt: number;
}

/**
 * Reads a BLOCK HEADER — §20.4.52.
 *
 * ⚠⚠ **This is a non-entity OBJECT, so §20.1's layout applies rather than
 * §20.2's**: no entmode, no colour, no layer, and its handle stream opens with
 * a parent handle rather than an owner. **`readDwgCommonEntity` would read a
 * colour and a linetype that are not there** and put the owned-entity list
 * about eighty bits out.
 *
 * ⚠ Three of its four strings — the name, the xref path and the description —
 * live in the string stream, so the data stream steps over none of them.
 *
 * ⚠ `Insert Count` is *"a sequence of zero or more non-zero RC's, followed by a
 * terminating 0"*, and its LENGTH — not its values — says how many insert
 * handles appear at the end of the handle stream. **A count encoded as the
 * number of bytes it took to write.**
 */
export function readDwgBlockHeader(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { header: DwgBlockHeader; handle: number } | null {
  const bits = new DwgBits(data);
  const type = readDwgObjectHead(bits, fmt)?.type ?? -1;
  if (type !== 0x31) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  if (dwgFormat(fmt).r2004) bits.b(); // XDictionary-missing flag — §20.1: R2004+
  /**
   * ⚠⚠ **§20.1's R2013+ `Has DS binary data` bit — AND IT WAS MISSING HERE.**
   *
   * The per-object tables in §20.4 do not list it; §20.2's entity table does,
   * and objects carry it too. Reading a `AC1032` BLOCK_HEADER without it puts
   * every field after the flags one bit out.
   *
   * ⚠ **`docs/formats/DWG_READER.md` recorded "all 127 base points are sane" and that was
   * wrong**: 91 of 127 were, and 121 are with this bit. The other 36 were
   * plausible small numbers, which is why nobody looked again.
   *
   * ⛔⛔ **THE ARGUMENT THAT ORIGINALLY SETTLED IT IS WITHDRAWN.** It was a
   * cross-file identity: `_ARCHTICK` reading `32.502, 1, 0` in both
   * `basement.dwg` (AC1032) and `6200-004 GUEST ROOM.dwg` (AC1024) only with
   * this bit on one side and not the other. ⚠ **That identity never held.** The
   * same block read `32.502, 1, 2.57e-289` in those two, `-8.43e-80, 0, 2.26`
   * in `Amalagtive_template.dwt` and `5.39e-228, 1, 2.48e77` in the two AC1027
   * files — *three different answers, and the third component was never `0`*.
   * The two-file agreement was real and the conclusion drawn from it was luck:
   * both of those files happened to be misaligned the SAME way, by the two
   * spare bits removed below.
   *
   * ⚠⚠ **The bit is still right, on evidence that is not this reader's.**
   * `writeDwgBlockHeader` re-encodes 231 real block headers to identical bytes
   * with exactly this version gate, across AC1024, AC1027 and AC1032; and
   * `dwgLayout.test.ts` drives the same bit BOTH ways on every drawing, where
   * the wrong choice gives a 0 × 0 mm paper size. **A gate proved by two files
   * agreeing is a gate proved by nothing** — see `readDwgLayer`'s table, which
   * has 21 AC1027 files free to break the boundary and none doing so.
   */
  if (r2013Plus) bits.b();

  /**
   * ⛔⛔⛔ **TWO BITS THIS READER CONSUMED THAT A BLOCK_HEADER DOES NOT CARRY,
   * AND THEY PUT EVERY FIELD FROM HERE ON TWO BITS LATE.**
   *
   * §20.4.52 opens a table record with `64-flag B`, `xrefindex+1 BS`, `Xdep B`.
   * **A real BLOCK_HEADER carries only the `BS`.** The other two were:
   *
   * 1. ⚠ **`64-flag` — read TWICE.** The prologue above already consumes
   *    §20.1's XDictionary-missing flag; §20.4.52's `64-flag` is that same bit
   *    under the per-record table's name, and it was spent again here.
   *    {@link readDwgLayer} spends it once for both and has been right all
   *    along — **this record is the one that double-counted.**
   * 2. ⚠ **`Xdep` — a LAYER carries it and a BLOCK_HEADER does not.**
   *    `writeDwgLayer` writes it; `writeDwgBlockHeader` does not; both re-encode
   *    real objects to identical bytes. It is a per-record difference the
   *    specification's shared preamble does not show.
   *
   * | reading | of 231 real non-xref block headers |
   * |---|---|
   * | `64-flag`, `BS`, `Xdep` — as shipped | **227** base points were not the origin |
   * | drop `Xdep` only | **231** were not the origin |
   * | drop the `64-flag` only | **226** were not the origin |
   * | **drop both — this** | **0** were not the origin |
   *
   * ⚠ **Removing ONE bit is not a partial fix, it is a different wrong answer**,
   * which is why "off by a bit" was never enough to act on.
   *
   * ## ⚠⚠ THREE CONFIRMATIONS, AND NONE OF THEM IS THIS READER
   *
   * 1. ⛔ **`writeDwgBlockHeader` re-encodes all 231 to the IDENTICAL BYTES**
   *    from this field list, over five drawings in three versions. A byte-exact
   *    round trip leaves no room for two spare bits in the data stream.
   * 2. ⛔ **The corpus's own DXF exports say the origin — read by `ezdxf`, not by
   *    anything here.** `basement_v1.dxf` 125 BLOCKs, `6200-004 GUEST ROOM.dxf`
   *    98, `Amalagtive_template.dxf` 30: **253 of 253 have base point
   *    `(0, 0, 0)`**, which is exactly what this now reads.
   * 3. ⚠⚠ **A FIELD THAT WAS UNREADABLE BECOMES CORRECT, AGAINST THAT SAME
   *    ORACLE.** `DWG_READER` §7f recorded `Blkisxref` reading **false** on all
   *    five of `6200-004`'s references and **true** on a `*U` anonymous block
   *    with no path. With these two bits gone: `isXref` is set on exactly 8 of
   *    the corpus's 239 block headers, `Xref pname` is non-empty on exactly the
   *    same 8, and **they disagree on none**. `ezdxf` names the same five
   *    references in `6200-004` and splits them **4 overlay, 1 attach** —
   *    `xrefOverlaid` agrees on all five, by name, and on `basement`'s one.
   *    *That contradiction WAS this misalignment.*
   *
   * ## ⛔⛔ THE RIGHT ANSWER WAS FOUND ONCE AND REJECTED ON A BAD METRIC
   *
   * §7f's search reached *"all five modes correct AND `*U` clean"* and threw it
   * out because the base points collapsed to the origin — *"the vacuity trap"*,
   * scored on **DISTINCTNESS falling from 28 to 4**. ⚠ **Distinctness is only a
   * metric if the answer is distinct**, and 253 DXF blocks say it is not. The
   * collapse was the correct answer being measured as a failure.
   *
   * ⚠⚠ **And the seventh constraint that clinched the rejection was itself a
   * misreading.** `_ARCHTICK`'s *"cross-file identity"* `32.502, 1, 0` never
   * held: under the old traversal that one block read `32.502, 1, 2.57e-289` in
   * two drawings, `-8.43e-80, 0, 2.26` in a third and `5.39e-228, 1, 2.48e77`
   * in the other two — **three different answers, and the third component was
   * never `0`.** Two of the five agreed because both were misaligned the same
   * way. *Agreement between two instruments reading the same thing wrongly is
   * not corroboration.* It is `[0, 0, 0]` in all five now, which IS an identity.
   */
  /**
   * ⚠⚠ **Before R2007 the entry name is HERE, inline** — §20.4.52's first
   * field — and §20.4.52's `64-flag` and `Xdep` bits are present around the
   * xref index. R2007+ has neither bit (measured on the corpus, above); an
   * R2004 file does, per the specification, and the real 2004 drawing is what
   * says so: without them no block name or base point matches its 2018 save.
   */
  const bv = dwgFormat(fmt);
  const inlineName = bv.r2007 ? "" : bits.t();
  if (!bv.r2007) bits.b(); // 64-flag
  const flagsAt = bits.position;
  bits.bs(); // xrefindex + 1
  if (!bv.r2007) bits.b(); // Xdep
  const anonymous = bits.b() === 1;
  const hasAttributes = bits.b() === 1;
  const isXref = bits.b() === 1;
  const xrefOverlaid = bits.b() === 1;
  // ⚠ §20.4.52: "0 indicates loaded for an xref" — the sense is inverted.
  const loaded = bits.b() === 0;
  if (bv.r2004) bits.bl(); // owned object count (§20.4.52: R2004+) — ⚠ see below, not read
  const basePoint = bits.bd3();

  /**
   * ⚠⚠ **§20.4.52's OWNED-ENTITY LIST IS STILL NOT READ — BUT THE OLD REASON
   * FOR NOT READING IT WAS A SYMPTOM OF THE TWO SPARE BITS, NOT A FINDING.**
   *
   * ⛔ This note used to say *"`Insert Count` runs away"* — that reading it as
   * §20.4.52's *"sequence of zero or more non-zero RC's, followed by a
   * terminating 0"* consumed 39, 55, 151 and once a thousand bytes, and that
   * the owned count before it *"comes out 0 for almost every block"*. **Both
   * were the misalignment above.** With it gone the run terminates on every
   * block in the corpus — `dwgTableObjects.test.ts` measures a longest run of
   * 168 bytes followed by exactly 168 soft pointers, which is the encoding the
   * old note called not understood. *A field that runs away is evidence about
   * the cursor, not about the field.*
   *
   * ⚠ **The list stays unread because nothing needs it, which is a different
   * claim.** §20.4.1's entmode 0 means *"the owner relative handle reference is
   * present"*, so **every in-block entity names its own owner** — see
   * {@link readDwgEntityOwner}. Measured: all 2,186 in-block lines resolve to a
   * BLOCK HEADER that way, with no exceptions. A second route to the same fact,
   * with no consumer, is a second thing to keep right.
   *
   * ⚠ **So this reader still STOPS at the base point.** The insert count, the
   * preview bitmap and the R2007+ trio are left unread; the xref path comes off
   * the string stream below rather than from here.
   *
   * **The measurement that would retire the gap is unchanged and now cheap**:
   * walk the owned list and assert it agrees, block for block, with what
   * {@link readDwgEntityOwner} reports from the other end.
   */
  const strings = bv.r2007 ? readDwgStringStream(data, fmt) : null;
  /**
   * ⚠ Both strings come off the same reader in field order — the entry name
   * first, then the xref path. **Reading the path from a fresh stream would give
   * the name twice**, which is the shape that looks like a working field.
   * ⚠ Before R2007 both are inline: the name above, the path right here.
   */
  const name = bv.r2007 ? (strings ? strings.tu() : "") : inlineName;
  const xrefPath = bv.r2007 ? (strings && !strings.exhausted ? strings.tu() : "") : bits.t();
  return {
    handle: self.value,
    header: {
      name,
      xrefPath,
      flagsAt,
      basePoint,
      anonymous,
      hasAttributes,
      isXref,
      xrefOverlaid,
      loaded,
    },
  };
}

/**
 * The object that OWNS an entity — §20.4.1's entmode 0 and §2.13's offset codes.
 *
 * ⚠⚠ **An in-block entity names its owner and a model-space one does not.**
 * §20.4.1: entmode `00` is *"The owner relative handle reference is present"*;
 * `01` and `10` are paper and model space, which need no handle because the
 * space is implied. So this returns `null` for a top-level entity, and that is
 * an answer rather than a failure.
 *
 * ⚠ The handle is usually stored as an OFFSET from the entity's own — §2.13's
 * codes `0x6` (+1), `0x8` (−1), `0xA` (+offset) and `0xC` (−offset). **A reader
 * that took the stored value at face value would resolve `0xA` to the offset
 * itself**, which is a small number and therefore a real object near the start
 * of the drawing: a block reference pointing at a table record.
 */
export function readDwgEntityOwner(
  data: Uint8Array,
  fmt: DwgFormatArg,
  self: number,
  common: DwgCommonEntity,
): number | null {
  if (common.refs.entmode !== 0) return null;
  const start = dwgDataStreamEnd(data, fmt);
  if (start === null) return null;
  const bits = new DwgBits(data);
  bits.position = start + 1;
  const owner = bits.handle();
  switch (owner.code) {
    case 0x6:
      return self + 1;
    case 0x8:
      return self - 1;
    case 0xa:
      return self + owner.value;
    case 0xc:
      return self - owner.value;
    default:
      return owner.value;
  }
}

/** An ACIS model stored INSIDE its own 3DSOLID/REGION/BODY/surface object. */
export type DwgInlineAcis =
  | { kind: "sab"; bytes: Uint8Array }
  /**
   * §20.4.41's version 1: SAT text, STILL ENCODED — the blocks joined, each
   * character as stored. ⚠ Decoding is `acisSat.ts`'s `decodeSatCipher`, not
   * §20.4.41's prose: the prose says `0x9F − c` for 0x20–0x7E, and the DXF
   * work measured space and newline as NOT encoded (only 33–126 are).
   */
  | { kind: "sat"; encoded: string };

/**
 * ⛔⛔ **§20.4.41's ACIS data, read from the object itself — where every R2004
 * and R2007 solid keeps its model.**
 *
 * R2013+ moved the models to `AcDb:AcDsPrototype_1b` (`dwgAcDs.ts`); before
 * that they follow the common entity data: *"ACIS Empty bit, Unknown bit,
 * Version BS"*, then for version 2 *"Immediately following will be an acis
 * file… No length is given. SAB files will end with
 * End\x0E\x02of\x0E\x04ACIS\x0D\x04data"*.
 *
 * ⚠ Measured: all 749 ACIS objects in the real 2007 drawing and all 819 in the
 * 2004 one are version 2, `ACIS BinaryFile` — SAB, which `acisSab.ts` already
 * reads. Version 1 (SAT text in length-prefixed blocks, enciphered) is joined
 * here and handed on still encoded; see {@link DwgInlineAcis}.
 *
 * ⚠ The bytes are NOT byte-aligned in the object — the common entity data
 * ends wherever it ends — so they are read through `rc()`, never sliced.
 *
 * `bits` must stand just after `readDwgCommonEntity`, over an object of
 * `byteLength` bytes. Null when the object says
 * it is empty, names another version, or the SAB never reaches its end marker.
 */
export function readDwgInlineAcis(bits: DwgBits, byteLength: number): DwgInlineAcis | null {
  if (bits.b() === 1) return null; // ACIS empty bit
  bits.b(); // unknown bit
  const version = bits.bs();
  if (version === 2) {
    // Enough for the largest model in either drawing (≈ 430 kB) and then some;
    // a stream with no end marker is refused rather than read to the file's end.
    const limit = Math.max(0, Math.min(1 << 26, (byteLength * 8 - bits.position) >> 3));
    const out = new Uint8Array(limit);
    const tail = [0x0e, 0x04, 0x41, 0x43, 0x49, 0x53, 0x0d, 0x04, 0x64, 0x61, 0x74, 0x61]; // …ACIS\x0D\x04data
    const asm = [0x0e, 0x03, 0x41, 0x53, 0x4d, 0x0d, 0x04, 0x64, 0x61, 0x74, 0x61]; // …ASM\x0D\x04data
    const endsWith = (n: number, t: number[]) => n >= t.length && t.every((c, k) => out[n - t.length + k] === c);
    for (let n = 0; n < limit; ) {
      out[n++] = bits.rc();
      if (out[n - 1] === 0x61 && (endsWith(n, tail) || endsWith(n, asm))) return { kind: "sab", bytes: out.slice(0, n) };
    }
    return null;
  }
  if (version === 1) {
    // §20.4.41: *"following 2 items repeat until Block Size is 0"*.
    let encoded = "";
    for (let size = bits.bl(); size > 0; size = bits.bl()) {
      if (size > 1 << 26 || bits.exhausted) return null;
      for (let k = 0; k < size; k++) encoded += String.fromCharCode(bits.rc());
    }
    return bits.exhausted ? null : { kind: "sat", encoded };
  }
  return null;
}

/** One segment of a §20.4.75 hatch boundary path. */
export type DwgHatchSegment =
  | { kind: "line"; a: [number, number]; b: [number, number] }
  | { kind: "arc"; center: [number, number]; radius: number; start: number; end: number; ccw: boolean }
  | {
      kind: "ellipse";
      center: [number, number];
      major: [number, number];
      ratio: number;
      start: number;
      end: number;
      ccw: boolean;
    }
  | {
      kind: "spline";
      degree: number;
      /** `isrational` — the weights are present, interleaved, one per control point. */
      rational: boolean;
      periodic: boolean;
      knots: number[];
      controls: [number, number][];
      /** Empty unless {@link rational}. */
      weights: number[];
      /** §20.4.75's R2010+ block; empty before R2010. */
      fitPoints: [number, number][];
      /** R2010+; a ZERO pair is "not given", and so is the pair's absence below R2010. */
      startTangent: [number, number];
      endTangent: [number, number];
    };

/** One boundary path — §20.4.75's group 92 and what follows it. */
export interface DwgHatchPath {
  /** §20.4.75's path flag. ⚠ Bit 1 (`2`) means the path is a POLYLINE. */
  flag: number;
  /** A non-polyline path's segments, in order. */
  segments: DwgHatchSegment[];
  /** A polyline path's vertices, with bulges. */
  polyline: { x: number; y: number; bulge: number }[];
  closed: boolean;
}

/** §20.4.75's HATCH. */
export interface DwgHatch {
  /** Group 2 — `SOLID` for a solid fill, otherwise a pattern name. */
  name: string;
  solidFill: boolean;
  associative: boolean;
  gradient: boolean;
  elevation: number;
  /** §20.4.75's group 75: 0 odd parity, 1 outermost, 2 whole area. */
  style: number;
  patternType: number;
  angle: number;
  scale: number;
  paths: DwgHatchPath[];
  /**
   * §20.4.75's pattern definition lines — the same numbers DXF carries as groups
   * 53 / 43,44 / 45,46 / 49.
   *
   * ⚠⚠ **These were already being READ and thrown away.** The loop existed to
   * advance the bit stream past them, so the cost of keeping them is a variable.
   * Without this a drawing imported from DXF carries its own patterns and the
   * SAME drawing imported from DWG does not — one file, two doors, different
   * fidelity, and nothing would say so.
   *
   * ⛔ Like DXF's, this is the INSTANCE: `angle` here has the hatch's own
   * `angle` above already added, and `offset` is a world-axis vector rather than
   * along/perpendicular. `dxfHatchPattern.ts` normalises both.
   */
  definition: {
    angle: number;
    origin: [number, number];
    offset: [number, number];
    dashes: number[];
  }[];
}

/**
 * Reads a HATCH — §20.4.75.
 *
 * ⚠⚠ **This needs no class list.** §20.3 names HATCH in its non-fixed list AND
 * gives it the fixed code `0x4E` in the same table; this drawing uses the fixed
 * one. **The record is an ordinary prescription** — long, but no more research
 * than a SPLINE.
 *
 * ⚠ **A path is either a run of typed SEGMENTS or a polyline, and one bit
 * decides which.** §20.4.75: the segment list is present only `if (!(pathflag &
 * 2))`. A reader that always read segments would take a polyline's vertex count
 * as a segment count and then a coordinate as a segment type.
 *
 * ⚠ The gradient block at the front is R2004+ and **variable-length**: seven
 * fields plus four per gradient colour plus a name. It is consumed rather than
 * kept — Draft has no gradient fill — but it has to be consumed exactly, since
 * every boundary in the record sits after it.
 */
export function readDwgHatch(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): {
  common: DwgCommonEntity;
  hatch: DwgHatch;
  dataEnd: number;
  /** ⚠ §20.1's string stream — its string data plus its 16-bit size field. */
  stringStreamBits: number;
} | null {
  const bits = new DwgBits(data);
  const common = readDwgCommonEntity(bits, fmt, r2013Plus);
  if (!common || common.type !== 0x4e) return null;

  // R2004+ gradient block — §20.4.75 gates ALL of it, the name included, so an
  // R2000 hatch begins at the elevation.
  const hv = dwgFormat(fmt);
  const hText = dwgTextSource(data, hv, bits);
  let gradient = false;
  if (hv.r2004) {
    gradient = bits.bl() !== 0;
    bits.bl(); // reserved
    bits.bd(); // gradient angle
    bits.bd(); // gradient shift
    bits.bl(); // single-colour gradient
    bits.bd(); // gradient tint
    const colours = bits.bl();
    if (colours < 0 || colours > 1 << 16) return null;
    for (let i = 0; i < colours; i++) {
      bits.bd(); // unknown double
      bits.bs(); // unknown short
      bits.bl(); // RGB
      bits.rc(); // ignored colour byte
    }
    // ⚠ The gradient NAME is a TV — inline before R2007, the stream after.
    hText.tv(); // the gradient name
  }

  const elevation = bits.bd();
  bits.bd3(); // extrusion
  const hatchName = hText.tv();
  const solidFill = bits.b() === 1;
  const associative = bits.b() === 1;
  const numPaths = bits.bl();
  if (numPaths < 0 || numPaths > 1 << 20) return null;

  const paths: DwgHatchPath[] = [];
  let anyPixel = false;
  let boundaryHandles = 0;
  for (let p = 0; p < numPaths; p++) {
    const flag = bits.bl();
    if ((flag & 4) !== 0) anyPixel = true;
    const path: DwgHatchPath = { flag, segments: [], polyline: [], closed: false };
    if ((flag & 2) === 0) {
      const count = bits.bl();
      if (count < 0 || count > 1 << 20) return null;
      for (let i = 0; i < count; i++) {
        switch (bits.rc()) {
          case 1:
            path.segments.push({ kind: "line", a: bits.rd2(), b: bits.rd2() });
            break;
          case 2: {
            const center = bits.rd2();
            const radius = bits.bd();
            const start = bits.bd();
            const end = bits.bd();
            path.segments.push({ kind: "arc", center, radius, start, end, ccw: bits.b() === 1 });
            break;
          }
          case 3: {
            const center = bits.rd2();
            const major = bits.rd2();
            const ratio = bits.bd();
            const start = bits.bd();
            const end = bits.bd();
            path.segments.push({ kind: "ellipse", center, major, ratio, start, end, ccw: bits.b() === 1 });
            break;
          }
          case 4: {
            const degree = bits.bl();
            const rational = bits.b() === 1;
            const periodic = bits.b() === 1;
            const numKnots = bits.bl();
            const numControls = bits.bl();
            if ([numKnots, numControls].some((n) => n < 0 || n > 1 << 20)) return null;
            const knots: number[] = [];
            for (let k = 0; k < numKnots; k++) knots.push(bits.bd());
            const controls: [number, number][] = [];
            const weights: number[] = [];
            for (let k = 0; k < numControls; k++) {
              controls.push(bits.rd2());
              if (rational) weights.push(bits.bd());
            }
            // ⚠ R2010+ adds fit points after the control net — §20.4.75's "R24".
            // ⚠ KEPT since 2026-10-18: a boundary spline stated by fit points
            // alone is evaluated from them (`hatchEdges.ts`).
            const fitPoints: [number, number][] = [];
            let startTangent: [number, number] = [0, 0];
            let endTangent: [number, number] = [0, 0];
            if (dwgFormat(fmt).r2010) {
              const numFit = bits.bl();
              if (numFit < 0 || numFit > 1 << 20) return null;
              for (let k = 0; k < numFit; k++) fitPoints.push(bits.rd2());
              startTangent = bits.rd2();
              endTangent = bits.rd2();
            }
            path.segments.push({
              kind: "spline", degree, rational, periodic, knots, controls, weights, fitPoints, startTangent, endTangent,
            });
            break;
          }
          default:
            return null;
        }
      }
    } else {
      const bulges = bits.b() === 1;
      path.closed = bits.b() === 1;
      const count = bits.bl();
      if (count < 0 || count > 1 << 20) return null;
      for (let i = 0; i < count; i++) {
        const [x, y] = bits.rd2();
        path.polyline.push({ x, y, bulge: bulges ? bits.bd() : 0 });
      }
    }
    boundaryHandles += bits.bl();
    paths.push(path);
  }

  const style = bits.bs();
  const patternType = bits.bs();
  let angle = 0;
  let scale = 1;
  const definition: DwgHatch["definition"] = [];
  if (!solidFill) {
    angle = bits.bd();
    scale = bits.bd();
    bits.b(); // double hatch
    const lines = bits.bs();
    if (lines < 0 || lines > 1 << 16) return null;
    for (let i = 0; i < lines; i++) {
      // ⚠ These four reads were here already, to step the stream past the
      // definition. Keeping what they return is the whole change.
      const lineAngle = bits.bd();
      const origin = bits.bd2();
      const offset = bits.bd2();
      const dashes = bits.bs();
      if (dashes < 0 || dashes > 1 << 16) return null;
      const lengths: number[] = [];
      for (let d = 0; d < dashes; d++) lengths.push(bits.bd());
      definition.push({ angle: lineAngle, origin, offset, dashes: lengths });
    }
  }
  if (anyPixel) bits.bd(); // pixel size
  const seeds = bits.bl();
  if (seeds < 0 || seeds > 1 << 20) return null;
  for (let i = 0; i < seeds; i++) bits.rd2();
  void boundaryHandles;

  /**
   * ⚠⚠ **BITS AFTER §20.4.75's LAST FIELD THAT VARY WITH THE PATTERN — AND THE
   * VARIATION IS WHAT NAMED THEM.** 212 on this drawing's STEEL and SOLID
   * hatches, **228 on its ANSI37 ones**, 468 on `CMU_SOLIDER_STACKED_C`.
   *
   * ⛔ **They are §20.1's string stream**, and a HATCH has two `TV`s: the
   * gradient name and the pattern name. `"LINEAR"` is 106 bits and `"STEEL"` 90,
   * and `106 + 90 + 16` is 212; `"ANSI37"` is 106, and `106 + 106 + 16` is 228.
   * **Measured on all 185 hatches in the corpus, exact every time**, alongside
   * 124 dimensions and four viewports — 313 of 313.
   *
   * ⚠⚠ **The old note called this *"structure rather than a constant"* and
   * guessed *"most likely more of the pattern definition than §20.4.75 lists"*.
   * The structure was real and the guess was wrong.** ⚠ What made it findable
   * was that it VARIED: *"the first draft of the test pinned it at 212 and
   * failed on the twelfth hatch"*. A DIMENSION's 84 empty user texts held the
   * same number still across every one of them, and **a constant matches any
   * explanation offered for it** — the dimension note predicted exactly that.
   *
   * ⚠ **The geometry was never affected**: all 19 boundaries match the DXF twin
   * on every one of their 183 points.
   */
  const end = dwgDataStreamEnd(data, fmt);
  const stringStreamBits = end === null ? 0 : Math.max(0, end - bits.position);

  /**
   * ⚠⚠ **THE HATCH NAME IS THE SECOND STRING, NOT THE FIRST.** §20.4.75 puts a
   * `Gradient Name` TV before it, so the stream holds the gradient's name first
   * — `"LINEAR"` in every one of this drawing's hatches, which is the usual
   * default gradient and reads exactly like a plausible pattern name. **Taking
   * the first string gives 19 hatches all called LINEAR**, and the DXF says
   * STEEL, SOLID and ANSI37.
   */
  return {
    common,
    stringStreamBits,
    hatch: {
      name: hatchName,
      solidFill,
      associative,
      gradient,
      elevation,
      style,
      patternType,
      angle,
      scale,
      paths,
      definition,
    },
    dataEnd: bits.position,
  };
}

/** §20.4.54's LAYER. */
export interface DwgLayer {
  name: string;
  /*
   * ⛔⛔ **`xdep` WAS REMOVED 2026-09-24 — there is no such bit in the record.**
   * It read "clear on all 108 layers of `basement.dwg`, including all 18 xref
   * layers, while the DXF twin sets bit 16 on six" — because the bit it read
   * was the first bit of `Values`' `BS` code, which is 0 for every value the
   * corpus holds. See the note at the read in `readDwgLayer`.
   */
  /**
   * ⚠ *"subtract one from this value when read. After that, -1 indicates that
   * this reference did not come from an xref"* — otherwise it indexes the block
   * header of the xref it came from.
   *
   * ⚠⚠ **This field WORKS and is the one that identifies an xref layer.** In
   * `basement.dwg` it is **−1 on all 90 ordinary layers and 255 on all 18** with
   * the `xref|layer` form — exactly §20.4.54's stated semantics, which also
   * validates the surrounding read.
   *
   * ⚠ But 255 is a SENTINEL rather than an index: the file stores the same
   * value for layers from all three references, so it says *"from an xref"* and
   * not *"from which one"*.
   */
  xrefIndex: number;
  frozen: boolean;
  on: boolean;
  locked: boolean;
  plotting: boolean;
  /** `(Values & 0x03E0) >> 5` — the lineweight ENUM index (31 = `BYLWDEFAULT`), not a width. */
  lineweight: number;
  /**
   * The ACI colour index — §20.4.54's group 62.
   *
   * ⚠ Taken from the `CMC`'s RGB long rather than its index, because §2.11 says
   * the index *"(always 0)"* and this file agrees on all 108 layers. The long
   * is `0xC30000xx`, where `0xC3` marks an ACI colour and `xx` is the index.
   */
  color: number;
  /**
   * Which of §2.11's markers the `CMC` actually carried.
   *
   * ⚠⚠ `unknown` means **this record did not parse**, and a consumer must treat
   * every other field on it as unread — see the note at the assignment. It is
   * not a colour that happens to be unusual.
   *
   * ⚠⚠ **This REPLACED a `trueColor: boolean` rather than joining it.** For one
   * commit both existed, and a mutant reverting `trueColor` to its old meaning
   * SURVIVED — because the two were then the same fact spelled twice and the
   * consumer only read one. *Two fields expressing one truth is a guard that
   * cannot be tested*, which the mutation run said before anybody noticed.
   */
  colorKind: "aci" | "rgb" | "unknown";
  /**
   * §20.4.54's `Values` word, raw and unmasked.
   *
   * ⚠⚠ **Exposed so a guard can sweep every bit against the twin instead of
   * checking the one bit the reader already believes.** `plotting` was wrong for
   * weeks behind a test that asserted `rec.plotting`, which can only ever
   * confirm the mask it was given; `frozen` was wrong behind a test that asked a
   * file with no frozen layers. **A derived boolean cannot refute its own mask.**
   */
  values: number;
}

/**
 * Reads a LAYER — §20.4.54.
 *
 * ⚠ A non-entity object, so §20.1's layout applies: no entmode, no colour
 * flags, and its name is the first string in the string stream.
 *
 * ⚠⚠ **`On` is stored as a bit AND conventionally as a negative colour.**
 * §20.4.54 says the format owner's normal policy is not to report it as such
 * but to negate the colour when the layer is off. Both are read; a reader trusting only
 * the colour's sign would call every layer on.
 */
export function readDwgLayer(
  data: Uint8Array,
  fmt: DwgFormatArg,
  /**
   * ⛔⛔ **THE THIRD VERSION QUESTION, AND THIS READER DID NOT ASK IT — so every
   * field of an R2010 LAYER body was read one bit late, and AC1024's whole layer
   * table was unreadable.**
   *
   * ⚠⚠ **`dwgIsR2013Plus` HAS SAID SO SINCE IT WAS WRITTEN**, in this file, a
   * few screens up: *"§20.4.1 puts a `Has DS binary data` bit after the
   * XDictionary flag for R2013 and later. AC1024 is R2010 and does not have
   * it."* It was applied to `readDwgCommonEntity` after that bit broke every
   * coordinate in an R2010 drawing, **and never to this record.** *A fix applied
   * to one reader is not applied to the pattern* — the same sentence this file
   * already carries about the DXF importer's layer ink.
   *
   * ⚠ Measured across the corpus 2026-09-09, by asking at what displacement the
   * `CMC` lands with §2.11's invariants AND `Values` VARIES between layers — a
   * constant `Values` is a misread that satisfies the colour test downstream,
   * which is how a wrong answer looked like a lock for a day:
   *
   * | version | files | layers | displacement |
   * |---|---|---|---|
   * | AC1024 (R2010) | 1 | 558 | **one bit earlier** |
   * | AC1027 (R2013) | 2 | 144 | 0 |
   * | AC1032 (R2018) | 2 | 186 | 0 |
   *
   * **The boundary falls exactly at R2013 from both sides**, with 21 AC1027
   * files present to break it and none doing so. ⚠ The `7` after `Values` was
   * PREDICTED from the control before the search rather than fitted after it, so
   * only the displacement was free — one number — and 553 of 553 colours then
   * agree with an independently produced DXF.
   */
  r2013Plus: boolean,
): { layer: DwgLayer; handle: number } | null {
  const bits = new DwgBits(data);
  const type = readDwgObjectHead(bits, fmt)?.type ?? -1;
  if (type !== 0x33) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    bits.handle();
    for (let k = 0; k < length; k++) bits.rc();
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  /**
   * **ONE BIT HERE, AND ONLY FROM R2013 ON — see `r2013Plus` for the measurement.**
   *
   * ⚠⚠ **It is NAMED for what was measured rather than for what it probably
   * is.** The version boundary is certain: R2010 does not carry this bit and
   * R2013/R2018 do, across five files and 888 layers. **Which field it is, is
   * not** — §20.4.1 puts both an XDictionary-missing flag (R2004+) and a
   * `Has DS binary data` bit (R2013+) around here, and the corpus can only see
   * their SUM. Calling it one of them in a comment would be the same kind of
   * claim as the seven unnamed bits below, which cost this record a day.
   *
   * ⚠ Consumed and discarded either way: nothing in Draft reads a data store,
   * and an XDictionary is followed by handles this reader does not walk.
   */
  if (r2013Plus) bits.b();

  // ⚠ Before R2007 the entry name is inline here, and §20.4.54's `Xdep` bit
  // follows the xref index — see `readDwgBlockHeader` for both.
  // ⚠⚠ And an R2004 layer DOES carry §20.1's XDic-missing bit before the name,
  // which the R2010 layers measured above do not: without it the real 2004 layer
  // names read from one bit early and come out as noise.
  const yv = dwgFormat(fmt);
  if (yv.r2004 && !yv.r2007) bits.b(); // XDic missing — R2004 (not R2000, which predates it)
  const inlineName = yv.r2007 ? "" : bits.t();
  bits.b(); // the 64 bit of group 70
  const xrefIndex = bits.bs() - 1;
  if (!yv.r2007) bits.b(); // Xdep
  /**
   * ⛔⛔ **NO `Xdep` BIT, AND `Values` IS ONE WHOLE `BS` WITH THE `CMC` STRAIGHT
   * AFTER IT.** Corrected 2026-09-24 on the real drawing
   * `2007_libaray_plans_sections_hero.dwg` (AC1032), whose layers `1` and `2`
   * drew WHITE where the reference application draws them red and yellow.
   *
   * ⛔ **What this read until then:** an `Xdep` bit here, `Values` one bit late,
   * then *"seven bits §20.4.54 does not list"* before the colour. **Those seven
   * bits were the rest of `Values`.** `0x03F0` — plot on, lineweight
   * `BYLWDEFAULT` — is a raw-short `BS` (`00` + 16 bits); read one bit late its
   * code looks like `01` (a byte), the byte is the low byte shifted, and the
   * high byte's `0000011` is left over. **The `CMC` still landed in the right
   * place**, so every colour and every flag (shifted by one) agreed with the
   * DXF twins — on every layer whose lineweight is the default.
   *
   * ⚠⚠ **It lands wrong as soon as `Values`' low byte has bit 7 clear** — a
   * layer with its own lineweight, `0x0110` on layer `2` (plot, lineweight index
   * 8). The misread `BS` then takes 16 bits instead of 8, the `CMC` is read 8
   * bits late, its marker is not `0xC3`, and `applyDwgLayer` declines the whole
   * record: layer `2` got `BY_BACKGROUND` and every ByLayer object on it — the
   * elevation's trees and the façade's `NET` hatch — drew white or grey. The
   * layers whose low byte happened to have bit 7 set parsed, but with `Values`
   * reading 0 or 256, so **they arrived NOT PLOTTING.**
   *
   * ⚠ **Measured, not fitted** — on every LAYER in the 20 corpus DWGs and the hero
   * file (813), the corrected read gives a well-formed `CMC` (index 0, marker
   * `0xC3`, colour byte 0) on **813 of 813**; the old read on 805. Where both
   * parse, **805 of 805 colours agree** and all 773 corpus layers keep the same
   * frozen/locked/plot. **And the lineweight window now reads 31 —
   * `BYLWDEFAULT` — on all 773 corpus layers**, whose twins say `370 -3` on
   * every one: the question the old `lineweight` note ended on (*"which five
   * bits of `Values` read 31"*) is answered by §20.4.54's own mask. The hero
   * drawing's layers read indices 1–10, real per-layer widths.
   *
   * ⚠ `Xdep` being absent is the same finding `dwgTableObjects.ts` records for
   * LTYPE and BLOCK HEADER and `readDwgStyle` for STYLE: R2007+ table records
   * carry no bit between `xrefindex+1` and the next field. LAYER was the one
   * that looked like it carried one, because `Values` absorbed the difference.
   */
  const values = bits.bs();
  /**
   * ⚠ R2000's `CMC` is §2.11's R15 form — a bare `BS` index, negative when the
   * layer is off — and R2004+'s carries the colour in an RGB long whose high
   * byte says ACI (0xC3) or true colour (0xC2). The R2000 index is put in the
   * R2004 form so one rule below reads both. ⚠ The sign (off) is dropped, as
   * R2004+'s `on` is: `on` is `true` for every version this reader handles.
   */
  const colour = yv.r2004 ? bits.cmc() : { index: 0, rgb: (0xc3000000 | (Math.abs(bits.bs()) & 0xff)) >>> 0, flags: 0 };
  const strings = yv.r2007 ? readDwgStringStream(data, fmt) : null;
  return {
    handle: self.value,
    layer: {
      name: yv.r2007 ? (strings ? strings.tu() : "") : inlineName,
      xrefIndex,
      /**
       * ⛔⛔⛔ **2026-09-24: FROZEN IS BIT 0 AND LOCKED IS BIT 3 — §20.4.54's
       * own positions — and every "one bit later" below was the read, not the
       * format.** `Values` was being read one bit late (see the `Xdep` note at
       * the read); corrected, the sweep's winners move down one bit each and
       * land exactly on the specification: frozen 1, frozen-in-new-viewports 4,
       * locked 8, plot 16, lineweight `0x03E0`. The history below is kept
       * because its measurements stand; only the bit NUMBERS it names are
       * those of the misread word.
       *
       * ⛔⛔ **FROZEN IS BIT 1 AND LOCKED IS BIT 4 — both were displaced by one,
       * exactly as `plotting` and `lineweight` were, and for the same reason.**
       *
       * ⚠⚠ **THE WHOLE `Values` FIELD IS ONE BIT LATER THAN §20.4.54's ORDER.**
       * The spec lists frozen, on, frozen-in-new-viewports, locked, plot, then
       * five lineweight bits — bits 0&ndash;9. Measured, this file puts them at
       * **1, 2, 3, 4, 5 and 6&ndash;10**. `plotting` and `lineweight` were
       * corrected to their displaced positions on 2026-09-09; *the two flags
       * below were left at the spec's positions in the same record*, so the
       * displacement was half-applied for a day. **A fix is not applied to the
       * pattern** — the sentence this file already carries twice.
       *
       * ⚠⚠ **Measured 2026-09-10 by sweeping all 16 bits against the twins'
       * group 70**, `dwgLayerFlagSweep.test.ts`, on the file that can tell them
       * apart:
       *
       * | flag | layers with it | best bit | score | runner-up |
       * |---|---|---|---|---|
       * | frozen | 9 / 553 | **bit 1** | **553/553** | 544 (constant false) |
       * | frozen-in-new-vp | 2 / 553 | **bit 3** | **553/553** | 551 |
       * | locked | 12 / 553 | **bit 4** | **553/553** | 541 |
       *
       * ⛔ **What shipped read `frozen` from bit 0 and `locked` from bit 3**, so
       * every frozen layer arrived visible, every locked layer arrived unlocked,
       * and *bit 3 is frozen-in-new-viewports* &mdash; the two layers carrying it
       * arrived locked instead.
       *
       * ⚠⚠ **The residuals predicted this before the sweep ran, which is why it
       * is a finding rather than a fit.** `locked` scored 539/553, and 553-539
       * is **14 = the 12 locked layers missed PLUS the 2 frozen-in-new-viewport
       * layers falsely reported locked**. A merely broken flag misses 12. The
       * same arithmetic gives basement's 1 exactly (1 locked, 0 vpfrz). *A
       * composite residual that comes out right names the field it collided
       * with*, and only then was the sweep run to confirm it directly.
       *
       * ⚠ Frozen-in-new-viewports is read here as evidence and is **not carried
       * into the drawing**: nothing in Draft models it, and inventing a field
       * under a feature freeze to hold a fact no consumer wants is how the
       * `trueColor`/`colorKind` pair got made. The sweep guards it regardless.
       */
      frozen: (values & 0x01) !== 0,
      locked: (values & 0x08) !== 0,
      /**
       * ⛔⛔ **`plotting` IS BIT 5 (`0x20`). `on` IS STILL NOT READ.**
       *
       * ⚠⚠ **AND THE REASON THIS SAT UNSOLVED WAS THE EXTRACT, NOT THE CORPUS.**
       * The note that stood here read *"every layer in BOTH twins is on and
       * plotting — 553/553 and 96/96 — so every bit that happens to be constant
       * scores 100%, and twelve of them do."* **The second half is sound and the
       * premise was false.** `tools/dwgObjectFixture.mjs` captured DXF groups 70
       * and 62 and *not group 290*, which is written only when a layer does NOT
       * plot — so absent read as true and every layer looked plottable.
       * **`basement_v1.dxf` has three non-plotting layers and
       * `6200-004 GUEST ROOM.dxf` has fourteen**: `DEFPOINTS`, `-NPLT`,
       * `-XLINES` and their xref-qualified forms, which is ordinary drafting
       * practice rather than an exotic case. *The corpus could distinguish all
       * along; the thing reading it could not.*
       *
       * ⚠ It was re-examined because it was pointed out that every .dwg file
       * provided was written by the reference application itself — against
       * my own claim that this was blocked on a file nobody had. **It was
       * blocked on a field nobody extracted.**
       *
       * ⚠⚠ **Measured, not fitted.** Sweeping all 16 bits against the twin's
       * group 290: **bit 5 set == plots, 96/96.** The runner-up is bit 4 at
       * 4/96 — which is `values & 16`, *the bit this reader used to ship* — and
       * every other bit is constant across the file and scores nothing. The
       * three non-plotting layers all carry `Values = 192`: bits 6 and 7 set,
       * bit 5 clear. `dwgLayerPlot.test.ts` re-runs the whole sweep as a guard,
       * on BOTH files, so a second version cannot quietly disagree.
       *
       * ⛔ **`on` stays unread and stays defaulted true.** Both twins have ZERO
       * off layers — 0 of 96 and 0 of 553 — so the original objection still
       * holds for it exactly as written: *a fixture that cannot distinguish will
       * confirm whichever bit you propose.* §20.4.54 offers a rule that is not a
       * bit at all — the format owner's normal policy, it says, is to negate the
       * colour when the layer is off rather than report it as such — and that is the
       * likeliest answer and still unverified. **It needs a drawing with a
       * switched-off layer, and unlike `plotting` that is a genuine absence.**
       *
       * ⚠⚠ **STILL BLOCKED, BUT NO LONGER UNDETERMINED — the slot is bit 2.**
       * Re-checked 2026-09-10: `basement_v1.dxf`, `6200-004 GUEST ROOM.dxf` and
       * `Amalagtive_template.dxf` carry **zero** negative group 62 between them,
       * across 727 layers, so the original objection holds and no bit can be
       * scored here. *That was verified against the DXFs rather than inherited
       * from the note above* — the plot flag sat blocked for a day on a premise
       * nobody re-read.
       *
       * ⚠ The neighbourhood is known: §20.4.54's order is frozen, on,
       * frozen-in-new-viewports, locked, plot, and **four of those five are
       * measured at 1, 3, 4 and 5** (see below), leaving bit 2 as the only
       * unclaimed position in a contiguous run.
       *
       * ⛔⛔ **AND THE OBVIOUS READING OF THAT PREDICTION IS REFUTED. Measured
       * 2026-09-10 across ALL 21 drawings in the corpus — 848 LAYER objects, not
       * the 3 files anyone had extracted: BIT 2 IS CLEAR ON ALL 848.** Distinct
       * `values` over the whole corpus are `{192, 208, 210, 224, 226, 232, 240,
       * 242}`.
       *
       * So, precisely:
       *
       * - bit 2 **cannot** be `on` in the set-means-on sense. That reading would
       *   make **every layer of every drawing arrive OFF** — which is exactly
       *   the defect that already shipped here once, `values & 2` scoring 0/96
       *   and switching off every layer of every DWG Draft ever imported;
       * - it **is** consistent with bit 2 meaning OFF (set means off), which no
       *   file in the corpus exercises;
       * - or `on` is not at bit 2 at all, in which case the corpus is silent.
       *
       * ⚠⚠ **The prediction was not wrong to write down. It was wrong to leave
       * in a form whose obvious implementation is the catastrophic one.** *A
       * prediction is not neutral — it is a recommendation to whoever reads it
       * next*, and "four of five are known, just take the fifth" is what a
       * hurried reader does with the old wording.
       *
       * ⚠ **A SECOND channel was checked and is also silent**, and it needs no
       * DXF twin: §20.4.54's own convention is to *negate the colour* when a
       * layer is off, which is checkable inside the DWG. **Every CMC in all 21
       * files is `0xC3`-marked ACI, 848 of 848, zero anomalies.** ⛔ Do NOT add
       * the colour-sign read as a feature on the strength of that — there is
       * still no witness, and a reader with no witness is how both of this
       * record's catastrophes got in.
       *
       * ⛔ `blocks/AMALGATIVE DETAIL layers.dwg` — the file literally named for
       * layers, 72 of them, never extracted by anything — was the best remaining
       * candidate and carries only `{192, 224}`. **It distinguishes nothing.**
       *
       * ⛔ **It is still not read, and that is deliberate. One DWG with a
       * switched-off layer and its DXF twin settles it**; nothing in this corpus
       * can, and that is now a statement about 21 files rather than 3.
       *
       * ⚠ 2026-09-24, with `Values` read at its true position: "bit 2" above is
       * the word's bit **1** — §20.4.54's *"on (2 bit)"* slot — and it is clear
       * on every layer of the hero drawing too, all of them on. Still no
       * witness of an OFF layer, so still not read.
       */
      on: true,
      plotting: (values & 0x10) !== 0,
      /**
       * ⛔⛔⛔ **2026-09-24: `(values & 0x03E0) >> 5`, §20.4.54's own mask, and it
       * reads 31 — `BYLWDEFAULT` — on all 773 corpus layers.** Everything below
       * was measured on a word read one bit late (see the `Xdep` note at the
       * read), where §20.4.54's bits 5–9 sat at 6–10 and `BYLWDEFAULT`'s
       * `11111` had its top bits cut off into *"seven unnamed bits"*. The
       * question the note ends on is answered. Still not carried onto the
       * layer by `applyDwgLayer`; that is now a decision, not a block.
       *
       * ⛔⛔ **BITS 6&ndash;10, NOT 5&ndash;9 — and the old mask was reading the plot
       * flag as this field's low bit.**
       *
       * ⚠⚠ **The twin STATES it, which is what settled the displacement without
       * a second theory.** Group 370 is `-3` on every layer of both drawings, so
       * whatever the DWG field is, *it must be constant.* Under the old mask it
       * reads `{6, 7}` &mdash; two values for one lineweight, in both files. Under
       * this one it reads `{3}` in both. **A field that must not vary and does
       * is a mask that is wrong**, and it points to the same displacement the
       * plot flag does, from the opposite direction.
       *
       * ⛔⛔ **AND THE MAPPING IS NOW REFUTED RATHER THAN MERELY UNESTABLISHED.**
       * The note that stood here read: *"Both twins carry only `-3` (default),
       * so `3` is the enum for 'default'."* **`3` is not the enum for default.**
       * Measured 2026-09-20 on the ENTITY side against the same twins' group
       * 370 — see {@link DWG_LINEWEIGHT_BYLAYER} and the table above it — the
       * enum is 0–23 widths and 29/30/31 for `BYLAYER`/`BYBLOCK`/`BYLWDEFAULT`.
       * **Index 3 is 0.13 mm.** So this field reading a constant `3` on all 848
       * layers, in drawings whose twins say `370 -3` on every layer, is not the
       * enum's `BYLWDEFAULT` — and **NO five-bit window of `Values` is**, at any
       * shift. Swept 2026-09-20 over all 848 layers of all 21 files, whose eight
       * distinct `Values` are `{192, 208, 210, 224, 226, 232, 240, 242}`:
       *
       * | window | reads | window | reads |
       * |---|---|---|---|
       * | bits 3–7 | `{24, 26, 28, 29, 30}` | bits 6–10 | `{3}` |
       * | bits 4–8 | `{12, 13, 14, 15}` | bits 7–11 | `{1}` |
       * | bits 5–9 | `{6, 7}` | bits 8–12 and up | `{0}` |
       *
       * **31 appears nowhere.** A layer whose twin says `-3` therefore does not
       * store `-3` as this enum's index in this word — so either `Values` is not
       * where a layer's lineweight lives in these files, or LAYER spells the
       * default differently from an entity. *Neither is decided here.*
       *
       * ⚠⚠ **Which means the displacement argument above proves less than it
       * says.** *"A field that must not vary and does is a mask that is wrong"*
       * is sound, and `{3}` beating `{6, 7}` does show the old mask was worse.
       * But a mask that is CONSTANT is not thereby RIGHT — every mask over bits
       * 6 and 7 is constant here, because those two bits are set on all 848
       * layers. **The twins could only ever rule masks out.**
       *
       * ⛔ So `lineweight` here is a field whose bits are not identified, kept
       * because something must consume them, and **`applyDwgLayer` does not
       * carry it** — for a reason that has now changed: not "there is no table"
       * (there is one, measured), but "this is not the table's index". *Still a
       * drawing with real per-layer lineweights, and now with a sharper thing to
       * ask of it: which five bits of `Values` read 31.*
       */
      lineweight: (values & 0x03e0) >> 5,
      /**
       * §2.11's CMC marker, as an ENUMERATION rather than an assumption.
       *
       * ⛔⛔ **THIS READ `trueColor: (rgb >>> 24) !== 0xC3` — "anything that is
       * not the ACI marker is a true colour" — AND THAT IS A CLAIM ABOUT
       * EXTERNAL DATA.** This repository's 2026-09-08 audit put a discriminator
       * on exactly this shape: *a claim backed by a TYPE held every time; a
       * claim about what a FILE contains was wrong both times.* This is the
       * third.
       *
       * ⚠⚠ **What it cost, found 2026-09-09 the moment a consumer existed.**
       * On `6200-004 GUEST ROOM.dwg` (**AC1024**) this record **did not parse
       * THEN** — every layer read back `on: false` and colours that were the
       * same bytes rotated.
       *
       * ⚠⚠ **Past tense as of 2026-09-18**, and it was written in the present
       * for nine days after it stopped being true: `r2013Plus` was threaded
       * into `readDwgLayer` later on 2026-09-09 and that file now reads 558
       * layers with 64 distinct colours. **Fourth copy of the same retracted
       * claim found in one sweep** — after `dwgImport.ts`'s guard comment,
       * `dwgLayerInk.test.ts`'s block title and `siblingRepoNames.test.ts`'s
       * registry entry. *The instance you fix is not the family, and a
       * historical note left in the present tense quietly becomes a false one.*
       *
       * ⚠ Under the old line the garbage long failed the `0xC3` test,
       * was therefore called a TRUE COLOUR, and was painted verbatim. **A
       * drawing whose every layer is off and mis-coloured is worse than one
       * that is uniformly white**, which is what the importer produced before
       * it read this record at all.
       *
       * ⚠ The reader's evidence base was ONE FILE of ONE VERSION — its own note
       * said *"constant 0000011 on all 108 layers of `basement.dwg`"* (bits
       * that turned out to be `Values`' high byte, 2026-09-24), which is
       * **AC1032**. `dwgLayer.test.ts` agrees with the DXF twin on 96 of 96
       * there and says nothing about any other version. *A sample that has
       * never contained the construct cannot speak for it.*
       *
       * ⚠ So `unknown` is the honest third answer, and the importer declines
       * the whole record on it rather than the colour alone: if the marker is
       * not one of the two §2.11 defines, the bits before it are not the flags
       * either.
       */
      colorKind: (colour.rgb >>> 24) === 0xc3 ? "aci" : (colour.rgb >>> 24) === 0xc2 ? "rgb" : "unknown",
      values,
      color: (colour.rgb >>> 24) === 0xc3 ? colour.rgb & 0xff : colour.rgb & 0xffffff,
    },
  };
}

/* ------------------------------------------------------------------ *
 * DIMSTYLE — §20.4.68
 * ------------------------------------------------------------------ */

/** §20.3's fixed type code for a DIMSTYLE table record — 69 decimal. */
export const DWG_TYPE_DIMSTYLE = 0x45;

/** How one DIMSTYLE variable is spelled in the data stream. */
export type DwgDimStyleKind = "BD" | "BS" | "B" | "CMC";

/**
 * §20.4.68's variables, **in data-stream order, for R2010 and later** — the
 * name, its spelling, and the DXF group code the same value carries in a DXF
 * DIMSTYLE record (0 where DXF has none).
 *
 * ## ⚠⚠ MEASURED, NOT COPIED — 94 of 94 records, 21 drawings, three versions
 *
 * Every DIMSTYLE in the corpus (AC1024 ×6, AC1027 ×69, AC1032 ×19), decoded
 * 2026-09-23 with §20.1's completeness boundary as the oracle: a traversal
 * with this list ends EXACTLY where the object's string stream begins, 94 of
 * 94, and the string stream holds exactly FIVE strings, 94 of 94 (the name,
 * `DIMPOST`, `DIMAPOST`, `DIMALTMZS`, `DIMMZS`) — three, four or six land on
 * none. Two readings of §20.4.68 did not survive that:
 *
 * - ⛔ **§20.4.68 lists an `Xdep` bit after `xrefindex+1`, and there is none.**
 *   Reading it puts all 94 one bit late (0 of 94 land); without it 94 of 94
 *   land. It is the same absence `writeDwgStyle` and `writeDwgAppId` record for
 *   STYLE and APPID. §20.4.68's `64-flag` is §20.1's XDictionary-missing flag,
 *   already read in the head.
 * - ⚠ **The three colours are `CMC`s, not the `BS`s §20.4.68 letters.** `CMC`
 *   — `BS` index, `BL` RGB, `RC` flags, §9's own spelling of the same
 *   variables in the header — hits the boundary, and every decoded colour then
 *   agrees with the DXF twin's groups 176–178.
 *
 * ⚠ The ORDER is §9's header order for the same variables (`dwgHeaderSection.ts`,
 * measured separately against the header section): §20.4.68's R2000+ list
 * with `DIMFXL`…`DIMTFILLCLR` and `DIMARCSYM` in their R2007 places and the
 * R2010 trio before `DIMLWD`. §20.4.68 prints `DIMALTMZF`, `DIMALTMZS`,
 * `DIMMZF`, `DIMMZS`; the two `T`s are in the string stream, so only the two
 * `BD`s occupy the data stream.
 *
 * ⚠ The values agree with the three DXF twins' DIMSTYLE records on all 25 of
 * their styles, every group each twin writes and the default for every group
 * it omits — `dwgDimStyle.test.ts`.
 */
export const DWG_DIMSTYLE_FIELDS: readonly (readonly [name: string, kind: DwgDimStyleKind, group: number])[] = [
  ["DIMSCALE", "BD", 40],
  ["DIMASZ", "BD", 41],
  ["DIMEXO", "BD", 42],
  ["DIMDLI", "BD", 43],
  ["DIMEXE", "BD", 44],
  ["DIMRND", "BD", 45],
  ["DIMDLE", "BD", 46],
  ["DIMTP", "BD", 47],
  ["DIMTM", "BD", 48],
  ["DIMFXL", "BD", 49],
  ["DIMJOGANG", "BD", 50],
  ["DIMTFILL", "BS", 69],
  ["DIMTFILLCLR", "CMC", 70],
  ["DIMTOL", "B", 71],
  ["DIMLIM", "B", 72],
  ["DIMTIH", "B", 73],
  ["DIMTOH", "B", 74],
  ["DIMSE1", "B", 75],
  ["DIMSE2", "B", 76],
  ["DIMTAD", "BS", 77],
  ["DIMZIN", "BS", 78],
  ["DIMAZIN", "BS", 79],
  ["DIMARCSYM", "BS", 90],
  ["DIMTXT", "BD", 140],
  ["DIMCEN", "BD", 141],
  ["DIMTSZ", "BD", 142],
  ["DIMALTF", "BD", 143],
  ["DIMLFAC", "BD", 144],
  ["DIMTVP", "BD", 145],
  ["DIMTFAC", "BD", 146],
  ["DIMGAP", "BD", 147],
  ["DIMALTRND", "BD", 148],
  ["DIMALT", "B", 170],
  ["DIMALTD", "BS", 171],
  ["DIMTOFL", "B", 172],
  ["DIMSAH", "B", 173],
  ["DIMTIX", "B", 174],
  ["DIMSOXD", "B", 175],
  ["DIMCLRD", "CMC", 176],
  ["DIMCLRE", "CMC", 177],
  ["DIMCLRT", "CMC", 178],
  ["DIMADEC", "BS", 179],
  ["DIMDEC", "BS", 271],
  ["DIMTDEC", "BS", 272],
  ["DIMALTU", "BS", 273],
  ["DIMALTTD", "BS", 274],
  ["DIMAUNIT", "BS", 275],
  ["DIMFRAC", "BS", 276],
  ["DIMLUNIT", "BS", 277],
  ["DIMDSEP", "BS", 278],
  ["DIMTMOVE", "BS", 279],
  ["DIMJUST", "BS", 280],
  ["DIMSD1", "B", 281],
  ["DIMSD2", "B", 282],
  ["DIMTOLJ", "BS", 283],
  ["DIMTZIN", "BS", 284],
  ["DIMALTZ", "BS", 285],
  ["DIMALTTZ", "BS", 286],
  ["DIMUPT", "B", 288],
  /** ⚠ §20.4.68's `DIMFIT BS 287`; a DXF writes the same value as `DIMATFIT`, group 289. */
  ["DIMATFIT", "BS", 289],
  ["DIMFXLON", "B", 290],
  ["DIMTXTDIRECTION", "B", 295],
  ["DIMALTMZF", "BD", 0],
  ["DIMMZF", "BD", 0],
  ["DIMLWD", "BS", 371],
  ["DIMLWE", "BS", 372],
  /** §20.4.68's `Unknown B 70` — *"seems to set the 0-bit (1) of the 70-group"*. 0 on 94 of 94. */
  ["UNKNOWN70", "B", 0],
];

/** One DIMSTYLE variable's value: a number, or §2.11's `CMC` for the three colours and the fill. */
export type DwgDimStyleValue = number | { index: number; rgb: number; flags: number };

/** A §2.13 reference exactly as the file spells it. */
export interface DwgRawRef {
  code: number;
  value: number;
}

/**
 * §20.4.68's DIMSTYLE, read VERBATIM — every field a writer needs to put the
 * same bits back, including the ones nothing in Draft consumes.
 *
 * ⚠ `values` is keyed by {@link DWG_DIMSTYLE_FIELDS}' names and holds every
 * one of them; a DIMSTYLE has no optional variables on R2010+.
 */
export interface DwgDimStyle {
  name: string;
  /** Group 3 — text around the measurement; `<>` stands for it. */
  post: string;
  /** Group 4 — the alternate units' `DIMPOST`. */
  altPost: string;
  /** R2010+ `DIMALTMZS` and `DIMMZS` — the sub-unit suffixes. */
  altMzs: string;
  mzs: string;
  /** `xrefindex+1`, the `BS` as stored. 0 on 94 of 94. */
  xrefIndexRaw: number;
  values: Record<string, DwgDimStyleValue>;
  /** §28's EED blocks, verbatim. */
  eed: { app: DwgRawRef; data: number[] }[];
  /** The R2013+ bit after the XDictionary flag. 0 on all 88 R2013+ records. */
  r2013Bit: boolean;
  xdicMissing: boolean;
  refs: {
    control: DwgRawRef;
    reactors: DwgRawRef[];
    xdic: DwgRawRef | null;
    xrefBlock: DwgRawRef;
    /** Group 340 — the text STYLE. */
    DIMTXSTY: DwgRawRef;
    DIMLDRBLK: DwgRawRef;
    DIMBLK: DwgRawRef;
    DIMBLK1: DwgRawRef;
    DIMBLK2: DwgRawRef;
    DIMLTYPE: DwgRawRef;
    DIMLTEX1: DwgRawRef;
    DIMLTEX2: DwgRawRef;
  };
}

/**
 * Reads one DIMSTYLE — §20.4.68 — or `null`.
 *
 * ⛔ **R2010 and later only**, which is the whole corpus: R2007 has no
 * `DIMTXTDIRECTION`/`DIMALTMZF`/`DIMMZF` and R2000/R2004 none of the R2007
 * fields either, and no file of either has been measured. A `null` says so
 * rather than a record read in the wrong shape.
 *
 * ⚠ `dataEnd` and `stringStart` are returned so a caller can hold §20.1's
 * completeness boundary: they are equal on every real record.
 */
export function readDwgDimStyle(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { handle: number; dimStyle: DwgDimStyle; dataEnd: number; stringStart: number } | null {
  if (!dwgFormat(fmt).r2010) return null;
  const bits = new DwgBits(data);
  const size = bits.ms();
  if (size <= 0) return null;
  const handleStreamBits = bits.mc();
  // ⚠ From HERE: §20.2's size counts from after the handle-stream `MC`.
  const objectEnd = bits.position + size * 8;
  const pair = bits.bb();
  const type = pair === 0 ? bits.rc() : pair === 1 ? bits.rc() + 0x1f0 : bits.rs() & 0xffff;
  if (type !== DWG_TYPE_DIMSTYLE) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  const eed: DwgDimStyle["eed"] = [];
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    const app = bits.handle();
    const payload: number[] = [];
    for (let k = 0; k < length; k++) payload.push(bits.rc());
    eed.push({ app, data: payload });
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  const xdicMissing = dwgFormat(fmt).r2004 ? bits.b() === 1 : false /* §20.1: R2004+ */;
  const r2013Bit = r2013Plus ? bits.b() === 1 : false;
  const xrefIndexRaw = bits.bs();
  const values: Record<string, DwgDimStyleValue> = {};
  for (const [name, kind] of DWG_DIMSTYLE_FIELDS) {
    values[name] = kind === "BD" ? bits.bd() : kind === "BS" ? bits.bs() : kind === "B" ? bits.b() : bits.cmc();
  }
  const dataEnd = bits.position;

  const strings = readDwgStringStream(data, fmt);
  if (!strings) return null;
  const stringStart = strings.position;
  const name = strings.tu();
  const post = strings.tu();
  const altPost = strings.tu();
  const altMzs = strings.tu();
  const mzs = strings.tu();

  const handles = new DwgBits(data);
  handles.position = objectEnd - handleStreamBits;
  const control = handles.handle();
  const reactorRefs: DwgRawRef[] = [];
  for (let k = 0; k < reactors; k++) reactorRefs.push(handles.handle());
  const xdic = xdicMissing ? null : handles.handle();
  const next = (): DwgRawRef => handles.handle();
  const refs: DwgDimStyle["refs"] = {
    control,
    reactors: reactorRefs,
    xdic,
    xrefBlock: next(),
    DIMTXSTY: next(),
    DIMLDRBLK: next(),
    DIMBLK: next(),
    DIMBLK1: next(),
    DIMBLK2: next(),
    DIMLTYPE: next(),
    DIMLTEX1: next(),
    DIMLTEX2: next(),
  };
  return {
    handle: self.value,
    dataEnd,
    stringStart,
    dimStyle: { name, post, altPost, altMzs, mzs, xrefIndexRaw, values, eed, r2013Bit, xdicMissing, refs },
  };
}

/** §20.4.68's variables that exist only from R2007, and only from R2010. */
const DIMSTYLE_R2007_ONLY = new Set(["DIMFXL", "DIMJOGANG", "DIMTFILL", "DIMTFILLCLR", "DIMARCSYM", "DIMFXLON"]);
const DIMSTYLE_R2010_ONLY = new Set(["DIMTXTDIRECTION", "DIMALTMZF", "DIMMZF"]);

/**
 * Reads one DIMSTYLE — §20.4.68 — from an R2000, R2004 or R2007 file, or
 * `null`. `readDwgDimStyle` is the R2010+ form, measured bit for bit; this is
 * the same list with §20.4.68's version gates.
 *
 * ⚠ What differs before R2010, each from §20.4.68 and §20.1:
 * - the object head carries an `RL` and a `BS` type (`readDwgObjectHead`);
 * - the name, `DIMPOST` and `DIMAPOST` are `TV`s INLINE before R2007 —
 *   the name before the flags, the two posts before `DIMSCALE` — and in the
 *   string stream from R2007, with no `DIMMZS` pair before R2010;
 * - the R2007 fields (`DIMFXL`…`DIMTFILLCLR`, `DIMARCSYM`, `DIMFXLON`) and the
 *   R2010 ones (`DIMTXTDIRECTION`, `DIMALTMZF`, `DIMMZF`) are absent — they
 *   are left out of `values`, which a reader takes as the default;
 * - a colour is a `CMC` of `BS`, `BL` and `RC` from R2004 and a bare `BS`
 *   index before it (§2.11);
 * - the handle stream has no linetype references before R2007.
 *
 * ⚠⚠ The `64-flag` and `Xdep` bits: R2010+ has neither (see
 * `DWG_DIMSTYLE_FIELDS`); `dwgDimStylePre2010Flags` says which versions do.
 */
export function readDwgDimStyleBefore2010(
  data: Uint8Array,
  fmt: DwgFormatArg,
  flags: { flag64: boolean; xdep: boolean } = dwgDimStylePre2010Flags(fmt),
): { handle: number; dimStyle: DwgDimStyle; dataEnd: number; handlesAt: number; stringEnd: number | null } | null {
  const v = dwgFormat(fmt);
  if (v.r2010) return null;
  const bits = new DwgBits(data);
  const head = readDwgObjectHead(bits, v);
  if (!head || head.type !== DWG_TYPE_DIMSTYLE) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  const eed: DwgDimStyle["eed"] = [];
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    const app = bits.handle();
    const payload: number[] = [];
    for (let k = 0; k < length; k++) payload.push(bits.rc());
    eed.push({ app, data: payload });
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  const xdicMissing = v.r2004 ? bits.b() === 1 : false;
  const strings = v.r2007 ? readDwgStringStream(data, fmt) : null;
  if (v.r2007 && !strings) return null;
  const tv = () => (strings ? strings.tu() : bits.t());
  const name = tv();
  if (flags.flag64) bits.b();
  const xrefIndexRaw = bits.bs();
  if (flags.xdep) bits.b();
  const post = tv();
  const altPost = tv();
  const values: Record<string, DwgDimStyleValue> = {};
  for (const [field, kind] of DWG_DIMSTYLE_FIELDS) {
    if (DIMSTYLE_R2010_ONLY.has(field) || (!v.r2007 && DIMSTYLE_R2007_ONLY.has(field))) continue;
    values[field] =
      kind === "BD"
        ? bits.bd()
        : kind === "BS"
          ? bits.bs()
          : kind === "B"
            ? bits.b()
            : v.r2004
              ? bits.cmc()
              : (() => {
                  // ⚠ Spelled as R2004+ spells the same colour, so the two compare.
                  const index = bits.bs();
                  const rgb = index === 0 ? 0xc1000000 : index === 256 ? 0xc0000000 : (0xc3000000 | (index & 0xff)) >>> 0;
                  return { index: 0, rgb: rgb | 0, flags: 0 };
                })();
  }
  const dataEnd = bits.position;
  const handles = new DwgBits(data);
  handles.position = head.handlesAt;
  const control = handles.handle();
  const reactorRefs: DwgRawRef[] = [];
  for (let k = 0; k < reactors; k++) reactorRefs.push(handles.handle());
  const xdic = xdicMissing ? null : handles.handle();
  const none: DwgRawRef = { code: 5, value: 0 };
  const next = (): DwgRawRef => handles.handle();
  const xrefBlock = next();
  const DIMTXSTY = next();
  const DIMLDRBLK = next();
  const DIMBLK = next();
  const DIMBLK1 = next();
  const DIMBLK2 = next();
  const refs: DwgDimStyle["refs"] = {
    control,
    reactors: reactorRefs,
    xdic,
    xrefBlock,
    DIMTXSTY,
    DIMLDRBLK,
    DIMBLK,
    DIMBLK1,
    DIMBLK2,
    DIMLTYPE: v.r2007 ? next() : none,
    DIMLTEX1: v.r2007 ? next() : none,
    DIMLTEX2: v.r2007 ? next() : none,
  };
  return {
    handle: self.value,
    dataEnd,
    handlesAt: head.handlesAt,
    stringEnd: strings ? strings.position : null,
    dimStyle: { name, post, altPost, altMzs: "", mzs: "", xrefIndexRaw, values, eed, r2013Bit: false, xdicMissing, refs },
  };
}

/**
 * Which of §20.4.68's `64-flag` and `Xdep` bits a version carries — MEASURED,
 * not read off the page: both in R2000 and R2004, neither in R2007, as R2010+
 * has neither. Every DIMSTYLE of `fixtures/dwg/library-final-model-AC1015.dwg`
 * and `-AC1018.dwg` (4 + 4) lands on §20.1's boundary with both and with no
 * other choice, and every one in the private R2007 drawing (3) with neither —
 * and all of them then agree with the same drawing saved as R2018, value for
 * value (`dimStyleImport.test.ts`).
 */
export function dwgDimStylePre2010Flags(fmt: DwgFormatArg): { flag64: boolean; xdep: boolean } {
  const both = !dwgFormat(fmt).r2007;
  return { flag64: both, xdep: both };
}

/* ------------------------------------------------------------------ *
 * STYLE — §20.4.56, the text style
 * ------------------------------------------------------------------ */

/** One §20.4.56 STYLE record, every field a text style holds. */
export interface DwgTextStyle {
  name: string;
  /** Group 70's 1 bit — a linetype's SHAPE file, not a text style. ⚠ The FIRST of the two bits. */
  shapeFile: boolean;
  /** Group 70's 4 bit. */
  vertical: boolean;
  fixedHeight: number;
  widthFactor: number;
  /** RADIANS. */
  obliqueAngle: number;
  /** Group 71, a raw byte: 2 backwards, 4 upside down. */
  generation: number;
  /** Group 3 — a FILE name: `txt`, `swissel.ttf`. */
  fontName: string;
  /** Group 4. */
  bigFontName: string;
  /** §28's EED blocks — the TrueType family is the `ACAD` one's 1000 (`acadFontXdata`). */
  eed: { app: number; data: Uint8Array }[];
}

/**
 * Reads one STYLE — §20.4.56 — at any version from R2000, or `null`.
 *
 * ⚠ The R2010+ field order is `writeDwgStyle`'s, which
 * `dwgTableObjects.test.ts` re-encodes bit for bit from real records. Before
 * R2010 the name and the two font names are `TV`s INLINE before R2007 (the name
 * after the head, the fonts after the last height) and in the string stream
 * from R2007, and the `64-flag` and `Xdep` bits around `xrefindex+1` follow
 * `dwgDimStylePre2010Flags` — measured on DIMSTYLE, and held here by the same
 * cross-version files (`textStyleImport.test.ts`).
 */
export function readDwgTextStyle(
  data: Uint8Array,
  fmt: DwgFormatArg,
  r2013Plus: boolean,
): { handle: number; style: DwgTextStyle; dataEnd: number } | null {
  const v = dwgFormat(fmt);
  const bits = new DwgBits(data);
  const head = readDwgObjectHead(bits, v);
  if (!head || head.type !== 0x35) return null;
  const self = bits.handle();
  if (self.code !== 0) return null;
  const eed: DwgTextStyle["eed"] = [];
  for (let length = bits.bs(); length !== 0; length = bits.bs()) {
    if (length < 0 || length > 1 << 20) return null;
    const app = bits.handle().value;
    const payload = new Uint8Array(length);
    for (let k = 0; k < length; k++) payload[k] = bits.rc();
    eed.push({ app, data: payload });
  }
  const reactors = bits.bl();
  if (reactors < 0 || reactors > 1 << 16) return null;
  if (v.r2004) bits.b(); // XDic missing — §20.1: R2004+
  if (r2013Plus) bits.b(); // Has DS binary data — §20.1: R2013+
  const strings = v.r2007 ? readDwgStringStream(data, fmt) : null;
  if (v.r2007 && !strings) return null;
  const tv = () => (strings ? strings.tu() : bits.t());
  const flags = v.r2010 ? { flag64: false, xdep: false } : dwgDimStylePre2010Flags(fmt);
  const name = tv();
  if (flags.flag64) bits.b();
  bits.bs(); // xrefindex+1
  if (flags.xdep) bits.b();
  /**
   * ⚠⚠ **The SHAPE-FILE bit comes FIRST — measured, against §20.4.56's
   * order**, which lists `vertical` before it. Every file read sets the first
   * bit on exactly one record: the nameless one whose font is `ltypeshp.shx`,
   * the linetypes' shape file (in the private twins, the xref's copy of it too,
   * which their DXF saves leave out) — and no DXF twin has a vertical style.
   * Read in the page's order, that record was a vertical TEXT style.
   * `writeDwgStyle` names the two bits in the page's order and writes both
   * clear, so it is unaffected.
   */
  const shapeFile = bits.b() === 1;
  const vertical = bits.b() === 1;
  const fixedHeight = bits.bd();
  const widthFactor = bits.bd();
  const obliqueAngle = bits.bd();
  const generation = bits.rc();
  bits.bd(); // last height used
  const fontName = tv();
  const bigFontName = tv();
  return {
    handle: self.value,
    dataEnd: bits.position,
    style: { name, shapeFile, vertical, fixedHeight, widthFactor, obliqueAngle, generation, fontName, bigFontName, eed },
  };
}

/** A TEXT's, ATTRIB's, ATTDEF's or MTEXT's STYLE — §20.4.3/4/5/46: the first handle after the common ones. */
export function dwgTextStyleHandle(data: Uint8Array, fmt: DwgFormatArg, common: DwgCommonEntity): number | null {
  return dwgEntityHandleAt(data, fmt, common, 0);
}
