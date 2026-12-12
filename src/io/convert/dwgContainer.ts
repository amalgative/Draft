/**
 * The R2004+ DWG **container**, in the writing direction — the last layer
 * between a pile of finished sections and a file on disk.
 *
 * ## ⛔⛔ WHAT THIS CLOSES
 *
 * `dwgHeaderSection.ts`, `dwgClassesWriter.ts`, `dwgEntityWriter.ts` and the bit
 * writer all produce SECTION CONTENTS. **Nothing in the tree produced a FILE**:
 * the 0x100 bytes at the front, the obfuscated system header, the two system
 * pages that index everything, the encrypted per-page headers, and the second
 * copy of the system header the file ends with. That is this module.
 *
 * ## The layout, measured across three drawings and read out of §4.1–§4.6
 *
 * ```
 * 0x000 .. 0x07F   file header            §4.1 — version, codepage, four addresses
 * 0x080 .. 0x0EB   system header          §4.1's 0x6C bytes, XOR the magic sequence
 * 0x0EC .. 0x0FF   magic sequence[0xEC..0x100]     §4.1: "copied from the magic
 *                                                   number sequence, starting at
 *                                                   0x100 - 0x14"
 * 0x100 ..         data section pages     §4.6 — 32-byte encrypted header each
 *                  section map page       §4.3 — 20-byte header, compressed
 *                  section page map page  §4.3 — 20-byte header, compressed
 *                  system header, again   §4.1 — byte-identical to the copy at 0x80
 * ```
 *
 * ## ⚠⚠ FOUR THINGS THE SURVEY DID NOT HAVE, MEASURED HERE
 *
 * **1. The page padding is the magic number sequence, not zeros and not ones.**
 * `docs/formats/DWG_WRITER_GAPS.md` §4.1 measured the page padding's LENGTHS across 512 data
 * pages and said plainly *"what the padding bytes contain is not established"*.
 * They are the first *n* bytes of the same LCG keystream that obfuscates the
 * system header — §4.3 and §4.6 both say so in one sentence, and the files agree
 * in **479 of 479 padded data pages**, every padding length from 1 to 31,
 * identical across AC1024 and AC1032.
 *
 * ⚠ This is the one place the standing warning is wrong in its specifics and
 * right in its lesson. Three agents found ONE-bit padding today in three
 * different places; a fourth guess of "ones here too" would have been wrong, and
 * so would zeros. **The instruction was to measure, and measuring is what
 * produced an answer neither guess contains.**
 *
 * **2. A system page ends with a second 20-byte header chunk.** §4.3: *"After
 * the compressed data there is second header chunk, but fields decompressed
 * size, compressed size and checksum are set to zero."* Present in **6 of 6**
 * system pages, carrying its page's own type and a compression type of 2. It
 * appears in no interface Draft has and `readDwgPageHeader` never looks past the
 * payload, so nothing here had seen it.
 *
 * **3. The file header's four unexplained longs are ADDRESSES, and they all
 * point at page payloads.** `docs/formats/DWG_WRITER_GAPS.md` §2.3 captured 0x2C and 0x30 as
 * varying per file and flagged them as *"the failure mode with no symptom"*.
 * They are the same shape as the two the specification does name: 0x20 is the
 * summary info page's payload and 0x0D is the preview page's, and 0x2C and 0x30
 * are `AcDb:AppInfo`'s and `AcDb:AppInfoHistory`'s — **page address + 0x20, 3 of
 * 3 files, 12 of 12 addresses.**
 *
 * **4. §4.6's field table is one long out of step with the files.** It names
 * 0x10 Start Offset, 0x14 header checksum, 0x18 data checksum, 0x1C unknown. The
 * files put the header checksum at 0x18 and the data checksum at 0x1C — 512 of
 * 512 — which is `dwgChecksum.ts`'s finding read the other way round: the start
 * offset is a 64-bit field spanning 0x10–0x17, and its high half is zero in every
 * page measured. This module writes the full 64 bits.
 *
 * ## ⛔ WHAT IS NOT PROVED, AND MUST NOT BE REPORTED AS IF IT WERE
 *
 * Every byte-level claim above is a comparison against real files' bytes.
 * **None of it is evidence that the reference application OPENS a file this
 * module writes.** The
 * end-to-end check available here is Draft's own reader, and a reader and a
 * writer can be wrong together — which is precisely why the tests compare
 * re-encoded bytes to real ones rather than round-tripping through `dwg.ts`.
 */

import { compressDwgType2 } from "./dwgCompress";
import { dwgDataPageChecksums, dwgSystemPageChecksum } from "./dwgChecksum";
import { DWG_DATA_PAGE_TYPE, DWG_PAGE_MAP_TYPE, DWG_SECTION_MAP_TYPE } from "./dwg";

/* ------------------------------------------------------------------ *
 * The magic number sequence
 * ------------------------------------------------------------------ */

/**
 * §4.1's magic number sequence — a 32-bit LCG whose high-order byte is taken
 * each step.
 *
 * ⚠⚠ **It is THREE different things in one file, and that is why it lives
 * here rather than in any one of them:** the XOR keystream for the system
 * header, the 0x14 bytes the file header ends with at 0x100 - 0x14, and the fill
 * for every page's padding. `dwg.ts` has a private copy for the first use only.
 *
 * ⚠ `Math.imul`, because the multiply overflows 53 bits and `*` would silently
 * lose the low bits that are the whole point of an LCG.
 */
export function dwgMagicSequence(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let seed = 1;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
    out[i] = (seed >>> 0x10) & 0xff;
  }
  return out;
}

/** §4.3 and §4.6: *"Each section page must start on a 0x20 byte boundary."* */
export const DWG_PAGE_ALIGNMENT = 0x20;

/** How many bytes of padding a page of `used` bytes needs to reach the boundary. */
export function dwgPagePaddingLength(used: number): number {
  return (DWG_PAGE_ALIGNMENT - (used % DWG_PAGE_ALIGNMENT)) % DWG_PAGE_ALIGNMENT;
}

/**
 * The padding a page of `used` bytes carries, from the start of the sequence.
 *
 * ⚠⚠ **NOT zeros and NOT one-bits.** `DwgBitWriter.bytes()` zero-pads and three
 * separate places in this format pad with ones; page padding is neither. §4.3:
 * *"filled with as many bytes as needed from the magic number sequence"*, and
 * the files agree in 479 of 479 padded pages — every run of length *n* is the
 * first *n* bytes of the sequence, so it always restarts rather than continuing
 * from where the previous page left off.
 */
export function dwgPagePadding(used: number): Uint8Array {
  return dwgMagicSequence(dwgPagePaddingLength(used));
}

/** The file header's total length, and where the system header sits inside it. */
export const DWG_FILE_HEADER_LENGTH = 0x100;
const SYSTEM_HEADER_AT = 0x80;
const SYSTEM_HEADER_LENGTH = 0x6c;

/* ------------------------------------------------------------------ *
 * Little-endian scribbling
 * ------------------------------------------------------------------ */

/** A fixed-size little-endian buffer. Every field in a DWG container is one. */
class Words {
  readonly bytes: Uint8Array;
  private readonly view: DataView;

  constructor(length: number) {
    this.bytes = new Uint8Array(length);
    this.view = new DataView(this.bytes.buffer);
  }

  u32(at: number, value: number): void {
    this.view.setUint32(at, value >>> 0, true);
  }

  /**
   * ⚠ A 64-bit field written as two longs rather than through `BigInt`.
   *
   * The high half is what the reader truncates away and what a writer must still
   * produce; splitting it here keeps `Number.MAX_SAFE_INTEGER` out of the
   * arithmetic and makes the high word visible at the call site, which is where
   * the 512-of-512 measurement that it is zero belongs.
   */
  u64(at: number, value: number): void {
    this.u32(at, value >>> 0);
    this.u32(at + 4, Math.floor(value / 0x1_0000_0000));
  }

  ascii(at: number, text: string): void {
    for (let i = 0; i < text.length; i++) this.bytes[at + i] = text.charCodeAt(i) & 0xff;
  }
}

/** Concatenate, because every level of this format is "a header then a payload". */
function join(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * The 0x6C system header
 * ------------------------------------------------------------------ */

/**
 * §4.1's 2004 File Header Data — the 0x6C bytes at 0x80, and again at the end.
 *
 * ⚠ Every field the specification names is here, including the four the reader
 * decodes and drops and the three tree-node gaps it never reaches. A writer that
 * emits no gap leaves those zero, and **zero is all three files have**, so their
 * non-zero form is not knowable from this corpus.
 */
export interface DwgSystemHeaderFields {
  /** §4.4's highest page number in the file — the section page map's own id. */
  lastPageId: number;
  /** Sum of every page's declared size. ⚠ Excludes the 0x100 base. */
  lastPageEndAddress: number;
  /** Where the repeated copy of these 0x6C bytes starts. */
  secondHeaderAddress: number;
  gapAmount: number;
  /** How many rows the section page map carries — data pages plus the two system pages. */
  pageAmount: number;
  pageMapId: number;
  /** ⚠ ABSOLUTE. The stored long is this minus 0x100, as `readDwgSystemHeader` adds it back. */
  pageMapAddress: number;
  sectionMapId: number;
  pageArraySize: number;
  gapArraySize: number;
  /** §4.1's three gap-tree fields. Zero in all three drawings; zero unless a gap is written. */
  rootTreeNodeGap?: number;
  leftTreeNodeGap?: number;
  rightTreeNodeGap?: number;
}

/** The signature the decode must produce — `readDwgSystemHeader` refuses anything else. */
const SYSTEM_SIGNATURE = "AcFssFcAJMB";

/**
 * §2.14.2's CRC-32 table — IEEE, reflected.
 *
 * ⚠ `src/io/zipStore.ts` exports the same function for ZIP local headers, and it
 * is the pinned-and-tested implementation the survey cross-checked against. It
 * is NOT imported here: `zipStore` pulls in the translator and the whole archive
 * writer, and a converter module that drags a ZIP writer into its import graph
 * is the shape of dependency that bites later. Eleven lines, and the test checks
 * both against the same three real headers.
 */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

/** §2.14.2's CRC-32, seed zero — which is this init and this final XOR. */
export function dwgCrc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC32_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * The system header's PLAINTEXT 0x6C bytes, CRC-32 included.
 *
 * ⚠⚠ §4.1 on the CRC: *"the CRC calculation is done including the 4 CRC bytes
 * that are initially zero"* — so it covers all 0x6C bytes with the field left
 * at zero, and the value is written afterwards. Computing it over 0x00–0x68
 * instead scores 0 on all three files.
 */
export function writeDwgSystemHeaderPlain(fields: DwgSystemHeaderFields): Uint8Array {
  const w = new Words(SYSTEM_HEADER_LENGTH);
  w.ascii(0x00, SYSTEM_SIGNATURE);
  // 0x0B is the twelfth byte of a 12-byte string field and stays zero.
  w.u32(0x0c, 0);
  w.u32(0x10, SYSTEM_HEADER_LENGTH);
  w.u32(0x14, 0x04);
  w.u32(0x18, fields.rootTreeNodeGap ?? 0);
  w.u32(0x1c, fields.leftTreeNodeGap ?? 0);
  w.u32(0x20, fields.rightTreeNodeGap ?? 0);
  // §4.1: an unknown long, conventionally 1. All three drawings hold 1.
  w.u32(0x24, 1);
  w.u32(0x28, fields.lastPageId);
  w.u64(0x2c, fields.lastPageEndAddress);
  w.u64(0x34, fields.secondHeaderAddress);
  w.u32(0x3c, fields.gapAmount);
  w.u32(0x40, fields.pageAmount);
  w.u32(0x44, 0x20);
  w.u32(0x48, 0x80);
  w.u32(0x4c, 0x40);
  w.u32(0x50, fields.pageMapId);
  // ⚠ The stored value is relative to 0x100; the reader adds it back.
  w.u64(0x54, fields.pageMapAddress - DWG_FILE_HEADER_LENGTH);
  w.u32(0x5c, fields.sectionMapId);
  w.u32(0x60, fields.pageArraySize);
  w.u32(0x64, fields.gapArraySize);
  w.u32(0x68, dwgCrc32(w.bytes));
  return w.bytes;
}

/**
 * XOR the 0x6C bytes with the magic sequence — its own inverse, so this both
 * obfuscates and deobfuscates.
 *
 * ⚠ "Encrypted" overstates it and `dwg.ts` says so: the keystream depends on
 * nothing in the file. It protects nothing and it is not optional.
 */
export function dwgObfuscateSystemHeader(plain: Uint8Array): Uint8Array {
  const key = dwgMagicSequence(plain.length);
  const out = new Uint8Array(plain.length);
  for (let i = 0; i < plain.length; i++) out[i] = plain[i]! ^ key[i]!;
  return out;
}

/** The system header as it appears on disk, at 0x80 and again at the end. */
export function writeDwgSystemHeader(fields: DwgSystemHeaderFields): Uint8Array {
  return dwgObfuscateSystemHeader(writeDwgSystemHeaderPlain(fields));
}

/* ------------------------------------------------------------------ *
 * §4.1's file header, bytes 0x00 to 0x100
 * ------------------------------------------------------------------ */

/**
 * The first 0x100 bytes, of which `readDwgHeader` reads about thirty.
 *
 * ⚠⚠ **The four address fields are the dangerous ones**, and they are the reason
 * this takes addresses rather than sections: each points at a page's PAYLOAD —
 * the page's own address plus the 0x20-byte data-page header — and a wrong
 * address here is read as a valid preview or a valid summary block somewhere
 * else in the file. ⚠ Zero means "not present", which is what the specification
 * says for the VBA project address and what the files hold for it.
 */
export interface DwgFileHeaderFields {
  /** Six characters. `AC1032` is the target; the table in `dwg.ts` names the rest. */
  signature: string;
  /** §4.1's maintenance release version. 0x00 in both AC1032 files, 0xCD in the AC1024 one. */
  maintenance: number;
  /** §4.1's byte 0x0C — *"0x00, 0x01, or 0x03"*. All three drawings hold 3. */
  unknownByte?: number;
  /** The writing application's version: 0x21 in the AC1032 files, 0x1F in the AC1024 one. */
  applicationVersion: number;
  applicationMaintenance: number;
  /** The DWG code page index. All three drawings hold 30. */
  codepage: number;
  /** §4.1: 0x0001 encrypts data, 0x0002 encrypts properties. Zero is the only value this can write. */
  securityFlags?: number;
  /**
   * ⚠ §4.1's *"3 0x00 bytes"* at 0x15, which the AC1024 drawing does not honour.
   *
   * Both AC1032 files hold zeros; `6200-004 GUEST ROOM.dwg` holds `00 1F 69` —
   * its own application version and maintenance byte, repeated. One file is not
   * a rule, so the default follows the specification and this exists so a real
   * header can be reproduced exactly.
   */
  reserved15?: readonly [number, number, number];
  /** Payload address of the `AcDb:Preview` page, or 0. */
  previewAddress: number;
  /** Payload address of the `AcDb:SummaryInfo` page, or 0. */
  summaryInfoAddress: number;
  /** ⚠ Payload address of the `AcDb:AppInfo` page — §4.1 calls 0x2C onward zero bytes. */
  appInfoAddress?: number;
  /** ⚠ Payload address of the `AcDb:AppInfoHistory` page — likewise undocumented. */
  appInfoHistoryAddress?: number;
  vbaProjectAddress?: number;
  /**
   * ⚠⚠ **The four longs at 0x34, 0x38, 0x3C and 0x40 that nothing explains.**
   *
   * §4.1's table says 0x2C onward is zero bytes; the real AC1032 files hold
   * `0x203, 0x1AB, 0x179, 0x179` there and the AC1024 one holds `0x2, 0, 0, 0`.
   * They are **captured and not explained** — none is an address, a size or a
   * count that anything else in the file agrees with — so the default is the
   * specification's zero and this field exists to reproduce a real file rather
   * than to be used.
   */
  unexplained?: readonly [number, number, number, number];
  /** The obfuscated 0x6C bytes, from `writeDwgSystemHeader`. */
  systemHeader: Uint8Array;
}

/**
 * ⚠⚠ **§4.1's TABLE ENDS AT 0x2C AND THE REAL FILES DO NOT.**
 *
 * *"0x2C — 0x54 — 0x00 bytes"* is the R2004 layout, and it is what the
 * specification describes. Both AC1032 drawings carry six more longs there and
 * the AC1024 one carries three, so the field is generation-dependent and the
 * specification's zeros are a legal subset rather than the whole truth.
 *
 * Two of the six are now identified — see `appInfoAddress` above. The remaining
 * four (0x34, 0x38, 0x3C, 0x40, holding 0x203/0x1AB/0x179/0x179 in the AC1032
 * files and 0x2/0/0/0 in the AC1024 one) are **captured and not explained**, so
 * they default to zero: writing a number whose meaning is unknown is worse than
 * writing the zero the specification sanctions.
 */
export function writeDwgFileHeader(fields: DwgFileHeaderFields): Uint8Array {
  if (fields.signature.length !== 6) {
    throw new Error(`a DWG signature is six characters, not ${fields.signature.length}`);
  }
  if (fields.systemHeader.length !== SYSTEM_HEADER_LENGTH) {
    throw new Error(
      `the system header is ${SYSTEM_HEADER_LENGTH} bytes, not ${fields.systemHeader.length}`,
    );
  }

  const w = new Words(DWG_FILE_HEADER_LENGTH);
  w.ascii(0x00, fields.signature);
  w.bytes[0x0b] = fields.maintenance & 0xff;
  w.bytes[0x0c] = (fields.unknownByte ?? 3) & 0xff;
  w.u32(0x0d, fields.previewAddress);
  w.bytes[0x11] = fields.applicationVersion & 0xff;
  w.bytes[0x12] = fields.applicationMaintenance & 0xff;
  w.bytes[0x13] = fields.codepage & 0xff;
  w.bytes[0x14] = (fields.codepage >>> 8) & 0xff;
  const reserved = fields.reserved15 ?? [0, 0, 0];
  reserved.forEach((value, i) => (w.bytes[0x15 + i] = value & 0xff));
  w.u32(0x18, fields.securityFlags ?? 0);
  w.u32(0x1c, 0);
  w.u32(0x20, fields.summaryInfoAddress);
  w.u32(0x24, fields.vbaProjectAddress ?? 0);
  w.u32(0x28, SYSTEM_HEADER_AT);
  w.u32(0x2c, fields.appInfoAddress ?? 0);
  w.u32(0x30, fields.appInfoHistoryAddress ?? 0);
  const unexplained = fields.unexplained ?? [0, 0, 0, 0];
  unexplained.forEach((value, i) => w.u32(0x34 + i * 4, value));

  w.bytes.set(fields.systemHeader, SYSTEM_HEADER_AT);
  /*
   * §4.1: "The next 0x14 bytes will be copied from the magic number sequence,
   * starting at 0x100 - 0x14. These 0x14 bytes are present in the file header at
   * the beginning of the file, but not at the copy at the end of the file."
   *
   * ⚠ Read as an INDEX into the sequence rather than as a length: it is the
   * sequence's own bytes 0xEC to 0x100, not its first twenty. The twenty bytes
   * are identical in all three drawings and match the sequence at that index and
   * at no other — which is what distinguishes the two readings.
   */
  const tail = SYSTEM_HEADER_AT + SYSTEM_HEADER_LENGTH;
  w.bytes.set(dwgMagicSequence(DWG_FILE_HEADER_LENGTH).subarray(tail), tail);
  return w.bytes;
}

/* ------------------------------------------------------------------ *
 * §4.3's system pages
 * ------------------------------------------------------------------ */

/** The 20-byte header §4.3 puts at the front of a system page, and again at its end. */
export const DWG_SYSTEM_PAGE_HEADER_LENGTH = 20;

/** One system page: a type, the payload it carries, and how long that was. */
export interface DwgSystemPageInput {
  /** `DWG_PAGE_MAP_TYPE` or `DWG_SECTION_MAP_TYPE`. */
  type: number;
  /** How many bytes `compressed` decodes to. */
  decompressedSize: number;
  /** The type-2 stream. ⚠ Supplied rather than compressed here, so a test can pass a real file's own. */
  compressed: Uint8Array;
}

/** §4.3's five longs, with the checksum computed over them and the payload. */
export function writeDwgSystemPageHeader(page: DwgSystemPageInput): Uint8Array {
  const w = new Words(DWG_SYSTEM_PAGE_HEADER_LENGTH);
  w.u32(0x00, page.type);
  w.u32(0x04, page.decompressedSize);
  w.u32(0x08, page.compressed.length);
  // §4.3: "Compression type (0x02)". `dwg.ts` records 2 in every page of all
  // three drawings — there is no uncompressed route into an R2004+ file.
  w.u32(0x0c, 2);
  w.u32(0x10, dwgSystemPageChecksum(w.bytes, page.compressed));
  return w.bytes;
}

/**
 * §4.3's trailing chunk: the page's own type, and zeros where the three
 * measured fields go.
 *
 * ⚠⚠ **Draft had never seen this.** `readDwgPageHeader` stops at the payload, so
 * the twenty bytes after it are in no interface and in no survey. §4.3 names
 * them, and they are present in 6 of 6 system pages — with a compression type of
 * 2, which the specification does not say and the files do.
 */
export function writeDwgSystemPageTrailer(type: number): Uint8Array {
  const w = new Words(DWG_SYSTEM_PAGE_HEADER_LENGTH);
  w.u32(0x00, type);
  w.u32(0x0c, 2);
  return w.bytes;
}

/**
 * A complete system page: header, payload, trailing chunk, padding.
 *
 * ⚠ The returned length is always a multiple of 0x20, which is what the page
 * map must declare for it.
 */
export function writeDwgSystemPage(page: DwgSystemPageInput): Uint8Array {
  const body = join([
    writeDwgSystemPageHeader(page),
    page.compressed,
    writeDwgSystemPageTrailer(page.type),
  ]);
  return join([body, dwgPagePadding(body.length)]);
}

/* ------------------------------------------------------------------ *
 * §4.6's data pages
 * ------------------------------------------------------------------ */

/** §4.6's fixed 32-byte encrypted header. */
export const DWG_DATA_PAGE_HEADER_LENGTH = 32;

/** One data section page: where it lands, which section it belongs to, and its bytes. */
export interface DwgDataPageInput {
  /**
   * ⚠⚠ **The page's absolute address, and it is part of the ciphertext.** §4.6
   * masks all eight words with `0x4164536B ^ offset`, so the same header written
   * at a different address is different bytes — and a page moved without
   * re-encoding its header decodes to garbage rather than to a wrong number.
   */
  address: number;
  /** §4.5's Section Id for the section this page belongs to. */
  sectionNumber: number;
  /** Where this page's decompressed bytes belong in the assembled section. */
  startOffset: number;
  /** The page's on-disk payload — a type-2 stream, or raw bytes for an uncompressed section. */
  compressed: Uint8Array;
}

/** §4.6's mask. Exported because a decoder and an encoder must not each have their own. */
export function dwgDataPageMask(address: number): number {
  return (0x4164536b ^ address) >>> 0;
}

/**
 * The 32 bytes as they appear on disk — checksums chained, then obfuscated.
 *
 * ⛔⛔ **THE TWO CHECKSUMS ARE ORDERED AND BOTH ORDERS LOOK FINE.**
 * `dwgChecksum.ts` carries the measurement: the DATA checksum is computed first,
 * over the payload with seed zero, and it then seeds the HEADER checksum. Swap
 * them and both fields hold plausible 32-bit numbers and the file is refused with
 * nothing to point at.
 *
 * ⚠ The checksums are over the PLAINTEXT header. Obfuscation is the last step,
 * so the value does not depend on where the page happened to land — even though
 * the ciphertext does.
 */
export function writeDwgDataPageHeader(page: DwgDataPageInput, onDiskSize: number): Uint8Array {
  const w = new Words(DWG_DATA_PAGE_HEADER_LENGTH);
  w.u32(0x00, DWG_DATA_PAGE_TYPE);
  w.u32(0x04, page.sectionNumber);
  w.u32(0x08, page.compressed.length);
  w.u32(0x0c, onDiskSize);
  /*
   * ⚠⚠ §4.6's table calls 0x10 a four-byte Start Offset and then names the
   * header checksum at 0x14 and the data checksum at 0x18. The files put the
   * checksums one long later — 512 of 512 — so 0x10 is a 64-bit field and its
   * high half is what §4.6 has no room for. Zero in every page measured, which
   * is every file under 4 GB.
   */
  w.u64(0x10, page.startOffset);
  /*
   * ⛔⛔ **THE DATA CHECKSUM GOES IN BEFORE THE HEADER CHECKSUM IS ASKED FOR,
   * AND THIS COST AN HOUR.**
   *
   * `dwgDataPageChecksums` zeroes 0x18 and then sums the WHOLE 32 bytes — so
   * 0x1C is part of its own input. Its only caller until now was its test, which
   * hands it a finished header read off a disk, where 0x1C is already populated;
   * a writer has no finished header, and the natural single call sums a header
   * whose 0x1C is still zero. **Every other field matched and only that one long
   * was wrong**, which is the failure the test suite for the checksums could not
   * have seen: it never constructs a header, it only reads them.
   *
   * ⚠ Hence two calls. The first is for its `data` alone; the second is the one
   * whose `header` is kept. The first result's `header` is deliberately unused.
   */
  w.u32(0x1c, dwgDataPageChecksums(w.bytes, page.compressed).data);
  const checksums = dwgDataPageChecksums(w.bytes, page.compressed);
  w.u32(0x18, checksums.header);
  w.u32(0x1c, checksums.data);

  const mask = dwgDataPageMask(page.address);
  const view = new DataView(w.bytes.buffer);
  for (let j = 0; j < 8; j++) view.setUint32(j * 4, (view.getUint32(j * 4, true) ^ mask) >>> 0, true);
  return w.bytes;
}

/** A complete data page: encrypted header, payload, padding to the 0x20 boundary. */
export function writeDwgDataPage(page: DwgDataPageInput): Uint8Array {
  const used = DWG_DATA_PAGE_HEADER_LENGTH + page.compressed.length;
  const padding = dwgPagePadding(used);
  return join([writeDwgDataPageHeader(page, used + padding.length), page.compressed, padding]);
}

/* ------------------------------------------------------------------ *
 * §4.4's section page map
 * ------------------------------------------------------------------ */

/** One row: a page number and the size that also fixes the next page's address. */
export interface DwgPageMapRow {
  /** ⚠ NEGATIVE for §4.4's gap, which this module never writes. */
  number: number;
  size: number;
}

/**
 * The page map's payload, before compression.
 *
 * ⚠ **A gap row carries sixteen more bytes and is refused rather than written.**
 * All three drawings have zero gaps, so the gap-tree fields have no observed
 * non-zero form anywhere in this corpus — a writer that emits one would be
 * guessing four fields at once, and a gapless file needs none of them.
 */
export function writeDwgPageMapPayload(rows: readonly DwgPageMapRow[]): Uint8Array {
  const w = new Words(rows.length * 8);
  rows.forEach((row, i) => {
    if (row.number < 0) {
      throw new Error("a gap row in the section page map is not written by this module");
    }
    w.u32(i * 8, row.number);
    w.u32(i * 8 + 4, row.size);
  });
  return w.bytes;
}

/* ------------------------------------------------------------------ *
 * §4.5's section map
 * ------------------------------------------------------------------ */

/** §4.5's default max decompressed page size, and the value on every compressed section. */
export const DWG_MAX_PAGE_SIZE = 0x7400;

/** One row of a description's local page map. */
export interface DwgSectionMapPageRow {
  /** An index into the section page map, not a file offset. */
  number: number;
  /** This page's compressed, on-disk payload length. */
  size: number;
  /** Where the page's decompressed bytes belong in the section. */
  offset: number;
}

/** One §4.5 description — a named section, or the nameless first one. */
export interface DwgSectionMapDescription {
  /** ⚠ At most 64 bytes, NUL-padded. The first description's name is empty. */
  name: string;
  /** The section's whole decompressed length. */
  size: number;
  /** Every page of the section decompresses to exactly this. */
  maxPageSize: number;
  /** §4.5: 1 = no, 2 = yes. */
  compressed: number;
  /** §4.5: 0 = no, 1 = yes, 2 = unknown. */
  encrypted: number;
  pages: readonly DwgSectionMapPageRow[];
}

/** §4.5's 64-byte name field. */
const SECTION_NAME_LENGTH = 64;
/** §4.5's per-description fixed part, before the name. */
const SECTION_DESCRIPTION_FIXED = 0x20;

/**
 * ⚠⚠ **The nameless, zero-page first description is structural.**
 *
 * All three drawings declare **14** descriptions for **13** sections, and §4.5
 * says so: *"The first section (empty section) is numbered 0, consecutive
 * sections are numbered descending from (the number of sections – 1) down to
 * 1."* A writer that emits one description per section produces a map other
 * readers count differently, and nothing in Draft's reader would notice.
 *
 * ⚠ **The ids are therefore not the caller's to choose** — they are a function
 * of position, and they run backwards. That is why this takes an ordered list and
 * assigns them: an id passed in per description would be a second place for the
 * same fact to be wrong, and the order is what the format actually fixes.
 * Measured: 42 of 42 descriptions across the three files follow it exactly.
 */
export function writeDwgSectionMapPayload(
  descriptions: readonly DwgSectionMapDescription[],
): Uint8Array {
  if (descriptions.length === 0) {
    throw new Error("the section map needs at least the nameless first description");
  }
  if (descriptions[0]!.name !== "") {
    throw new Error("the first section map description is the nameless one, and it has a name");
  }

  const head = new Words(20);
  head.u32(0x00, descriptions.length);
  head.u32(0x04, 2);
  head.u32(0x08, DWG_MAX_PAGE_SIZE);
  head.u32(0x0c, 0);
  // §4.5: an unknown long, conventionally NumDescriptions. So do all three files.
  head.u32(0x10, descriptions.length);

  const parts: Uint8Array[] = [head.bytes];
  descriptions.forEach((d, index) => {
    const name = new TextEncoder().encode(d.name);
    if (name.length >= SECTION_NAME_LENGTH) {
      throw new Error(`the section name ${d.name} does not fit in 64 bytes with its terminator`);
    }
    const fixed = new Words(SECTION_DESCRIPTION_FIXED + SECTION_NAME_LENGTH);
    fixed.u64(0x00, d.size);
    fixed.u32(0x08, d.pages.length);
    fixed.u32(0x0c, d.maxPageSize);
    // §4.5 calls this unknown; it is 1 in every description of all three files.
    fixed.u32(0x10, 1);
    fixed.u32(0x14, d.compressed);
    // The id, descending from count - 1 down to 1, with 0 for the nameless one.
    fixed.u32(0x18, index === 0 ? 0 : descriptions.length - index);
    fixed.u32(0x1c, d.encrypted);
    fixed.bytes.set(name, SECTION_DESCRIPTION_FIXED);
    parts.push(fixed.bytes);

    for (const page of d.pages) {
      const row = new Words(16);
      row.u32(0x00, page.number);
      row.u32(0x04, page.size);
      row.u64(0x08, page.offset);
      parts.push(row.bytes);
    }
  });
  return join(parts);
}

/* ------------------------------------------------------------------ *
 * The whole file
 * ------------------------------------------------------------------ */

/** One section handed to the assembler: a name and its finished bytes. */
export interface DwgFileSection {
  /** `AcDb:Header`, `AcDb:Classes`, and the rest. */
  name: string;
  /** The section's decompressed contents, whole. */
  data: Uint8Array;
  /** Default true. An uncompressed section's pages carry raw bytes. */
  compressed?: boolean;
  /** §4.5's encrypted field. Default 0. */
  encrypted?: number;
  /** Default `DWG_MAX_PAGE_SIZE` for a compressed section. */
  maxPageSize?: number;
}

/** What `writeDwgFile` needs beyond the sections themselves. */
export interface DwgFileOptions {
  /** `AC1032` for the target generation. */
  signature: string;
  /**
   * ⚠ Sections in the order §4.5 lists them, which is also the order their ids
   * count down from. The nameless first description is supplied by the writer.
   */
  sections: readonly DwgFileSection[];
  maintenance?: number;
  applicationVersion?: number;
  applicationMaintenance?: number;
  codepage?: number;
}

/**
 * §4.4: *"Section pages are numbered consecutively. The system section pages are
 * the last pages, with a gap of 1 between the page numbers for the data sections
 * and system sections."*
 *
 * ⚠ **The files say TWO, not one.** In all three the highest data page is *n*,
 * the section map is *n + 3* and the section page map is *n + 4*, leaving
 * *n + 1* and *n + 2* absent from a map that contains every other id. The
 * measurement is followed rather than the sentence, and the gap is a named
 * constant because nothing observable distinguishes the two: the missing ids are
 * referenced by nothing, so either produces a self-consistent file.
 */
const SYSTEM_PAGE_NUMBER_GAP = 2;

/** §4.5's fixed sizes again, for the real files' rounding of an uncompressed page. */
const UNCOMPRESSED_PAGE_GRANULARITY = 0x80;

/** ⚠ Every page of a section decompresses to exactly `maxPageSize`, tail included. */
function pageChunk(data: Uint8Array, at: number, maxPageSize: number): Uint8Array {
  const chunk = new Uint8Array(maxPageSize);
  chunk.set(data.subarray(at, at + maxPageSize));
  return chunk;
}

/**
 * Assemble a complete R2004+ DWG from finished section contents.
 *
 * ## ⛔⛔ WHAT THIS IS AND IS NOT EVIDENCE OF
 *
 * Every layer below is checked against real files' bytes. **This function is
 * not**, and cannot be: the original writer's page ORDER, its choice of which
 * sections to emit, and its over-allocation of the last page are its own, and a
 * file with a different but self-consistent set of those choices is only known
 * to be legal by opening it in the reference application. What can be said is
 * narrower and is what the test says: Draft's own reader walks the result and
 * recovers the sections.
 *
 * ## The one circularity, and how it is broken
 *
 * The section page map holds a row for **itself**, so its own declared size is
 * an input to the payload it compresses. It is broken by length rather than by
 * iteration: the payload is `8 x rowCount` bytes whatever the values are, and
 * `compressDwgType2` is literal-only, so the compressed length is a function of
 * the payload's LENGTH alone. The map is built once with a placeholder, measured,
 * then rebuilt — and the two compressed lengths are asserted equal, because the
 * day a matcher lands in `dwgCompress.ts` that assumption stops holding and this
 * is where it must fail loudly rather than emit a map that is one byte wrong.
 */
export function writeDwgFile(options: DwgFileOptions): Uint8Array {
  if (options.sections.length === 0) throw new Error("a DWG with no sections is not a file");

  /* ---- 1. cut every section into pages, and lay them out from 0x100 ---- */
  interface Laid {
    page: DwgDataPageInput;
    bytes: Uint8Array;
    number: number;
  }
  const laid: Laid[] = [];
  const descriptions: DwgSectionMapDescription[] = [
    { name: "", size: 0, maxPageSize: DWG_MAX_PAGE_SIZE, compressed: 2, encrypted: 0, pages: [] },
  ];
  /** Payload addresses the file header wants, filled in as the pages are laid. */
  const payloadAddressOf = new Map<string, number>();

  let address = DWG_FILE_HEADER_LENGTH;
  let pageNumber = 1;
  for (const section of options.sections) {
    const compressed = section.compressed ?? true;
    const maxPageSize =
      section.maxPageSize ??
      (compressed
        ? DWG_MAX_PAGE_SIZE
        : Math.max(
            UNCOMPRESSED_PAGE_GRANULARITY,
            Math.ceil(section.data.length / UNCOMPRESSED_PAGE_GRANULARITY) *
              UNCOMPRESSED_PAGE_GRANULARITY,
          ));
    const rows: DwgSectionMapPageRow[] = [];
    /*
     * ⚠⚠ **A zero-length section gets ZERO pages, and the reader is why.**
     * `assembleDwgSection` allocates the section at its declared size and then
     * refuses any page whose `startOffset` is not inside it — so a page at
     * offset 0 of a zero-byte section fails the `>= out.length` test and the
     * whole section decodes as null. The nameless first description has the
     * same shape in all three drawings: size 0, page count 0.
     */
    const pageCount = Math.ceil(section.data.length / maxPageSize);

    for (let p = 0; p < pageCount; p++) {
      const offset = p * maxPageSize;
      const chunk = pageChunk(section.data, offset, maxPageSize);
      const payload = compressed ? compressDwgType2(chunk) : chunk;
      const page: DwgDataPageInput = {
        address,
        // ⚠ The section number is the §4.5 id, which counts DOWN from the end of
        // the description list. It is computed once, below, from position.
        sectionNumber: 0,
        startOffset: offset,
        compressed: payload,
      };
      const bytes = writeDwgDataPage(page);
      if (p === 0) payloadAddressOf.set(section.name, address + DWG_DATA_PAGE_HEADER_LENGTH);
      laid.push({ page, bytes, number: pageNumber });
      rows.push({ number: pageNumber, size: payload.length, offset });
      address += bytes.length;
      pageNumber++;
    }

    descriptions.push({
      name: section.name,
      size: section.data.length,
      maxPageSize,
      compressed: compressed ? 2 : 1,
      encrypted: section.encrypted ?? 0,
      pages: rows,
    });
  }

  /* ---- 2. the section numbers are positional, so re-encode the headers ---- */
  let laidAt = 0;
  descriptions.forEach((d, index) => {
    const id = index === 0 ? 0 : descriptions.length - index;
    for (let p = 0; p < d.pages.length; p++) {
      const entry = laid[laidAt++]!;
      entry.page.sectionNumber = id;
      entry.bytes = writeDwgDataPage(entry.page);
    }
  });

  /* ---- 3. the section map page ---- */
  const sectionMapPayload = writeDwgSectionMapPayload(descriptions);
  const sectionMapPage = writeDwgSystemPage({
    type: DWG_SECTION_MAP_TYPE,
    decompressedSize: sectionMapPayload.length,
    compressed: compressDwgType2(sectionMapPayload),
  });
  // ⚠ The section map page lands at `address` — the page map is the one whose
  // address the system header has to carry, so it is the only one named.
  const sectionMapId = pageNumber + SYSTEM_PAGE_NUMBER_GAP;
  const pageMapAddress = address + sectionMapPage.length;
  const pageMapId = sectionMapId + 1;

  /* ---- 4. the section page map, which contains its own row ---- */
  const rows: DwgPageMapRow[] = laid.map((l) => ({ number: l.number, size: l.bytes.length }));
  rows.push({ number: sectionMapId, size: sectionMapPage.length });
  rows.push({ number: pageMapId, size: 0 });

  const measure = compressDwgType2(writeDwgPageMapPayload(rows));
  /*
   * ⚠⚠ The last page's declared size covers the second copy of the system
   * header, which the original writer puts INSIDE that page's extent — 3 of 3
   * — and then ends the file. So the declared size is reached by nothing on
   * disk, which is §4.3's "the page table over-runs the file" measured from the
   * other side.
   */
  const pageMapUsed =
    DWG_SYSTEM_PAGE_HEADER_LENGTH + measure.length + DWG_SYSTEM_PAGE_HEADER_LENGTH;
  const pageMapDeclared =
    pageMapUsed +
    SYSTEM_HEADER_LENGTH +
    dwgPagePaddingLength(pageMapUsed + SYSTEM_HEADER_LENGTH);
  rows[rows.length - 1] = { number: pageMapId, size: pageMapDeclared };

  const pageMapPayload = writeDwgPageMapPayload(rows);
  const pageMapCompressed = compressDwgType2(pageMapPayload);
  if (pageMapCompressed.length !== measure.length) {
    throw new Error(
      "the section page map changed length when its own size was filled in, so its row is wrong",
    );
  }
  const pageMapPage = join([
    writeDwgSystemPageHeader({
      type: DWG_PAGE_MAP_TYPE,
      decompressedSize: pageMapPayload.length,
      compressed: pageMapCompressed,
    }),
    pageMapCompressed,
    writeDwgSystemPageTrailer(DWG_PAGE_MAP_TYPE),
  ]);

  /* ---- 5. the system header, which every address above feeds ---- */
  const secondHeaderAddress = pageMapAddress + pageMapPage.length;
  const systemHeader = writeDwgSystemHeader({
    lastPageId: pageMapId,
    lastPageEndAddress: rows.reduce((sum, r) => sum + r.size, 0),
    secondHeaderAddress,
    gapAmount: 0,
    pageAmount: rows.length,
    pageMapId,
    pageMapAddress,
    sectionMapId,
    pageArraySize: pageMapId,
    gapArraySize: 0,
  });

  const fileHeader = writeDwgFileHeader({
    signature: options.signature,
    maintenance: options.maintenance ?? 0,
    applicationVersion: options.applicationVersion ?? 0x21,
    applicationMaintenance: options.applicationMaintenance ?? 0,
    codepage: options.codepage ?? 30,
    previewAddress: payloadAddressOf.get("AcDb:Preview") ?? 0,
    summaryInfoAddress: payloadAddressOf.get("AcDb:SummaryInfo") ?? 0,
    appInfoAddress: payloadAddressOf.get("AcDb:AppInfo") ?? 0,
    appInfoHistoryAddress: payloadAddressOf.get("AcDb:AppInfoHistory") ?? 0,
    systemHeader,
  });

  return join([
    fileHeader,
    ...laid.map((l) => l.bytes),
    sectionMapPage,
    pageMapPage,
    // ⚠ §4.1: the repeated header is the 0x6C bytes ALONE — the 0x14 magic bytes
    // that follow the first copy are not repeated, and the file ends here.
    systemHeader,
  ]);
}
