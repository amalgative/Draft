import { importDxfPairs, type DxfImportResult, type DxfPair } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";
import { DXF_BINARY_SENTINEL } from "./convert/sniff";
import { CODE_PAGES } from "./dxfEncoding";
/** ⚠ Moved to `dxfEncoding.ts` (0.6.7), which the ipc layer can import without the importer. */
export { decodeTextDxf, textDxfEncoding } from "./dxfEncoding";

/**
 * Binary DXF (spec.md §13.2).
 *
 * ⚠⚠ **This is a TOKENISER and nothing else.** A binary DXF is not a second
 * format — it is the same group codes carrying the same values as an ASCII DXF,
 * written as bytes instead of as line pairs. The 22-byte sentinel, then, for
 * every group: the code, then a value whose WIDTH is decided by which range the
 * code falls in. `dxfImport.ts` understands every entity Draft supports and
 * knows nothing about line endings, so the only thing binary needed was a
 * different way to produce `DxfPair`s. Everything above `records()` is shared.
 *
 * ⚠⚠ **This file exists because Draft made the hole itself.** One external file
 * converter was the only converter that declared it could read `dxf-binary`,
 * and it was removed on licensing grounds; the format was then handed to an
 * external Bridge, which is a claim Draft cannot check. A drafter opening a
 * binary DXF got an error from a program that may not be installed. Reading it
 * here needs no converter, no licence and no second entity reader.
 *
 * ⛔⛔ **THE RANGE TABLE BELOW IS THE WHOLE RISK.** Nothing in the byte stream
 * says how long a value is: the code alone decides, so one wrong range boundary
 * consumes the wrong number of bytes and every group after it is garbage that
 * still parses. There is no checksum and no resynchronisation point. The
 * boundaries are therefore stated once, in one table, and pinned by a test that
 * reads a file THIS MODULE DID NOT WRITE — see `dxfBinary.test.ts`, whose
 * `ezdxf` fixture is the only thing here that a symmetric mistake in Draft's own
 * encoder could not hide.
 */

/**
 * ⚠⚠ **Two encodings of the group code, and the file does not announce which.**
 *
 * R13 and later write the code as a 2-byte little-endian integer. R12 and
 * earlier write it as ONE byte, with 255 as an escape meaning "the next two
 * bytes are the real code" — which is how R12 reaches the 1000-range extended
 * data codes at all. Getting this wrong desynchronises the stream at the very
 * first group, so it is decided structurally rather than guessed.
 */
export type CodeWidth = 1 | 2;

/** How the code width was established, for the report and for the tests. */
export type WidthEvidence = "structure" | "acadver" | "assumed";

/**
 * The codec the strings were read with: `utf-8` for R2007 and later, and
 * whatever `$DWGCODEPAGE` named before that (`windows-1252` overwhelmingly).
 *
 * ⚠ A plain `string` rather than a union of the fourteen code pages: this is
 * reported, never switched on, and a union would have to be kept in step with
 * a table whose whole purpose is to grow.
 */
export type DxfEncoding = string;

export interface BinaryDxfStream {
  pairs: DxfPair[];
  codeWidth: CodeWidth;
  widthEvidence: WidthEvidence;
  /** `$ACADVER`'s value, when the header carried one. */
  version: string | null;
  /** Which decoder the strings were read with. */
  encoding: DxfEncoding;
  /**
   * The offset decoding stopped at, when it stopped SHORT of the end.
   *
   * ⚠ A truncated file yields the groups that were whole and says where it ran
   * out, rather than throwing — the same posture `dxfImport` takes towards a
   * broken entity, and for the same reason: the person holding a damaged
   * drawing wants the part that survived.
   */
  truncatedAt: number | null;
}

/** What a group code's value looks like in the byte stream. */
export type ValueKind = "double" | "int16" | "int32" | "int64" | "bool" | "binary" | "string";

/** A half-open range of group codes, `lo` up to but not including `hi`. */
export interface ValueRange {
  kind: Exclude<ValueKind, "string">;
  lo: number;
  hi: number;
}

/**
 * ⛔⛔ **The group-code value types, and every boundary is load-bearing.**
 *
 * Taken from the DXF reference's "Group code value types" table and checked
 * group-for-group against `ezdxf` 1.4.4's `lldxf/types.py`, an independent
 * implementation validated against files the reference application wrote. The
 * ranges are half-open at the top in the same shape ezdxf states them, so the
 * two compare by eye.
 *
 * ⚠⚠ **ONE table, so disjointness is a property a test can CHECK.**
 *
 * An earlier shape had six separate lists and a function that tried them in
 * order. That works and it cannot be audited: with the answer decided by which
 * list is consulted first, a code appearing in two of them is invisible from
 * outside, and the behaviour would change silently the day somebody reordered
 * the branches. As one list, "no code is claimed twice" is a statement about
 * data, and `dxfBinary.test.ts` asserts it over the whole range.
 *
 * ⚠ `string` is not in here on purpose. It is the DEFAULT, not a range: any
 * code no row claims is a NUL-terminated string, which is the one value type
 * that carries its own length and therefore the only safe thing to do with a
 * code this table has never heard of.
 */
export const VALUE_RANGES: readonly ValueRange[] = [
  // ── Doubles, 8 bytes ────────────────────────────────────────────────
  { kind: "double", lo: 10, hi: 60 }, // point ordinates 10-39, then the scalar floats 40-59
  { kind: "double", lo: 110, hi: 150 }, // the three point groups R13 added, plus 140-149's scalars
  { kind: "double", lo: 210, hi: 240 }, // extrusion directions and the other 200-range vectors
  { kind: "double", lo: 460, hi: 470 }, // the reference's only float row above 450
  { kind: "double", lo: 1010, hi: 1060 }, // extended data: 1010-1039 points, 1040-1059 scalars
  // ── 16-bit integers, 2 bytes ────────────────────────────────────────
  { kind: "int16", lo: 60, hi: 80 }, // the flag and colour groups
  { kind: "int16", lo: 170, hi: 180 }, // the reference's 16-bit row
  /**
   * ⛔⛔ **270-289 is ONE range of 16-bit integers, not two.** 280-289 hold
   * byte-sized values and are widely described that way, and they are WRITTEN
   * as two bytes all the same. Read as one byte, every group after the first
   * `280` in the file shifts — and `280` is common, so the damage starts early
   * and looks like a corrupt drawing rather than like a decoding fault.
   * ezdxf spells this `range(270, 290)`, and the fixture proves it on real bytes.
   */
  { kind: "int16", lo: 270, hi: 290 }, // 270-279 and 280-289 are both written 2 bytes wide
  { kind: "int16", lo: 370, hi: 390 }, // lineweight and the plot-style rows
  { kind: "int16", lo: 400, hi: 410 }, // the reference's 16-bit row
  { kind: "int16", lo: 1060, hi: 1071 }, // extended data integers, stopping BELOW 1071
  // ── 32-bit integers, 4 bytes ────────────────────────────────────────
  { kind: "int32", lo: 90, hi: 100 }, // the counts and the 32-bit flags
  { kind: "int32", lo: 420, hi: 430 }, // true colour
  { kind: "int32", lo: 440, hi: 460 }, // 440-449 '32-bit integer' and 450-459 'Long', same width
  /**
   * ⚠⚠ **1071 alone, and it is the trap in this table.** It sits directly above
   * a 16-bit range and is 32 bits. Swept in with its neighbours, a stored 70000
   * reads back as 4464 — a plausible number, wrong, and four bytes of following
   * data eaten. Pinned by the fixture's XDATA, where 70000 is stored on purpose.
   */
  { kind: "int32", lo: 1071, hi: 1072 }, // the one extended-data code that is 32 bits
  // ── 64-bit integers, 8 bytes ────────────────────────────────────────
  { kind: "int64", lo: 160, hi: 170 }, // the whole of the 160-range and nothing else
  // ── Booleans, 1 byte ────────────────────────────────────────────────
  /**
   * ⚠ The narrowest range here and the easiest to widen by accident: 290-299 is
   * one byte, 270-289 below it is two, and 300 onwards is a string. Both
   * neighbours are a different width, so an off-by-one at either end
   * desynchronises immediately rather than degrading.
   */
  { kind: "bool", lo: 290, hi: 300 }, // boolean flags, one byte each
  // ── Length-prefixed byte chunks ─────────────────────────────────────
  /**
   * ⚠⚠ **The ONLY group whose length is in the file.** One length byte, then
   * that many bytes. An ASCII DXF writes the same chunk as hex text, so it is
   * converted to hex here: the readers above take strings, and hex is what they
   * would have been handed by the ASCII file.
   */
  { kind: "binary", lo: 310, hi: 320 }, // binary chunks, length-prefixed
  { kind: "binary", lo: 1004, hi: 1005 }, // the extended-data binary chunk
];

/**
 * The one place a code becomes a width. Exported so the test can sweep it, and
 * so nothing else in Draft can grow a second opinion about a boundary.
 */
export function valueKind(code: number): ValueKind {
  for (const r of VALUE_RANGES) {
    if (code >= r.lo && code < r.hi) return r.kind;
  }
  return "string";
}

const SENTINEL_LENGTH = DXF_BINARY_SENTINEL.length;

/** Does this file open with the binary DXF sentinel? */
export function isBinaryDxf(bytes: Uint8Array): boolean {
  if (bytes.length < SENTINEL_LENGTH) return false;
  for (let i = 0; i < SENTINEL_LENGTH; i++) {
    if (bytes[i] !== DXF_BINARY_SENTINEL.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Decide whether codes are one byte or two, from the shape of the first group.
 *
 * ⚠⚠ **Structural, and unambiguous.** A binary DXF opens with group 0 carrying
 * `SECTION`. Under 2-byte codes that is `00 00` then the text; under 1-byte
 * codes it is `00` then the text. So the byte immediately after the sentinel's
 * first zero is either the high half of the code (zero) or the `S` of
 * `SECTION` — and the two can never be confused, because an empty string value
 * for group 0 is not a thing any writer emits.
 *
 * ⚠ The `$ACADVER` fallback is ezdxf's method, kept for a file that opens with
 * something other than a section marker. It is a weaker test — it reads a
 * version and infers the encoding from it — so it is second, and which of the
 * two answered is reported rather than hidden.
 */
function detectCodeWidth(bytes: Uint8Array): { width: CodeWidth; evidence: WidthEvidence } {
  const at = SENTINEL_LENGTH;
  const says = (from: number): boolean => {
    const word = "SECTION";
    for (let i = 0; i < word.length; i++) {
      if (bytes[from + i] !== word.charCodeAt(i)) return false;
    }
    return bytes[from + word.length] === 0x00;
  };
  // Group 0 is one zero byte under 1-byte codes and two under 2-byte codes, so
  // WHERE `SECTION` starts is the answer. Both are checked rather than one
  // inferred, so a file matching neither falls through to the weaker test
  // instead of being assigned a width on the strength of a single zero.
  if (bytes[at] === 0x00) {
    if (says(at + 1)) return { width: 1, evidence: "structure" };
    if (bytes[at + 1] === 0x00 && says(at + 2)) return { width: 2, evidence: "structure" };
  }
  const version = scanAcadVer(bytes);
  if (version !== null) return { width: version <= "AC1009" ? 1 : 2, evidence: "acadver" };
  // R13 and later is what exists; a file that says nothing is far likelier to
  // be modern than to be a 1992 export.
  return { width: 2, evidence: "assumed" };
}

/**
 * `$ACADVER`'s value, found without knowing the code width yet.
 *
 * The header variable's name is a NUL-terminated string, then a group code of
 * one or two bytes, then the version as another NUL-terminated string. The
 * version always begins `A`, so the code's width is read off whether that byte
 * is an `A` — which is how this can run before the width is settled.
 */
function scanAcadVer(bytes: Uint8Array): string | null {
  const found = scanHeaderAscii(bytes, "$ACADVER", 6);
  return found !== null && /^AC\d{4}$/.test(found) ? found : null;
}

/**
 * A header variable's ASCII value, read BEFORE the code width is known.
 *
 * ⚠⚠ **This runs before anything else can, which is why it scans rather than
 * parses.** Both the code width and the string codec are decided from header
 * variables, and reading the header properly needs both — so these two are
 * found by searching for the variable's NAME, which is a NUL-terminated string
 * either way, and stepping over a group code whose width is inferred from
 * whether the byte after it is already the value's first character. ezdxf does
 * the same thing for the same reason.
 *
 * ⚠ Both values this is used for begin with a letter (`AC…`, `ANSI_…`), which
 * is what makes the one-byte-or-two question answerable here at all.
 */
function scanHeaderAscii(bytes: Uint8Array, variable: string, length: number): string | null {
  const name = `${variable}\0`;
  const limit = Math.min(bytes.length, 1024);
  for (let i = SENTINEL_LENGTH; i + name.length + length + 2 < limit; i++) {
    let hit = true;
    for (let j = 0; j < name.length; j++) {
      if (bytes[i + j] !== name.charCodeAt(j)) {
        hit = false;
        break;
      }
    }
    if (!hit) continue;
    // Past the name and its terminator, then past the group code: one byte if
    // the next is already a letter, two if it is not.
    let at = i + name.length + 1;
    if (bytes[at] < 0x41) at += 1;
    let out = "";
    for (let k = 0; k < length && bytes[at + k] !== undefined && bytes[at + k] !== 0; k++) {
      out += String.fromCharCode(bytes[at + k]);
    }
    return out;
  }
  return null;
}



/** The encoding `$DWGCODEPAGE` names, or null when it names nothing known. */
function scanCodePage(bytes: Uint8Array): string | null {
  // `ANSI_1252` and the rest are nine characters; a couple spare costs nothing.
  const said = scanHeaderAscii(bytes, "$DWGCODEPAGE", 12);
  if (said === null) return null;
  const digits = /(\d{3,4})\s*$/.exec(said.trim());
  return digits ? (CODE_PAGES[digits[1]] ?? null) : null;
}

/**
 * ⚠ R2007 (`AC1021`) is where DXF switched to UTF-8. Before it, strings are in
 * the code page `$DWGCODEPAGE` names, which in practice is always `ANSI_1252`
 * on the files a drafter here will be handed. Decoding the whole 0x80-0x9f
 * range wrongly would corrupt exactly the characters a European title block
 * uses, so the two decoders are chosen rather than one guessed.
 *
 * ⚠ **`encoding`, NOT `label`.** These name a CODEC and are compared, never
 * rendered — the same split `sniff.ts` records between `FormatId` and the text
 * a drafter reads. The field was called `label` first and `renderedFieldsHaveKeys`
 * was right to stop it: a `label` holding English is a string somebody forgot to
 * key, and the guard cannot tell one apart from an identifier wearing that name.
 */
function decoderFor(bytes: Uint8Array, version: string | null): {
  decoder: TextDecoder;
  encoding: DxfEncoding;
} {
  if (version === null || version >= "AC1021") {
    return { decoder: new TextDecoder("utf-8"), encoding: "utf-8" };
  }
  // ⚠ What the file SAYS first, and cp1252 only as the fallback the spec makes
  // it — the overwhelming majority of pre-R2007 files, but not all of them.
  const named = scanCodePage(bytes) ?? "windows-1252";
  try {
    return { decoder: new TextDecoder(named), encoding: named };
  } catch {
    // A runtime without this legacy encoding. Latin-1 agrees with cp1252
    // everywhere except 0x80-0x9f, which is better than failing the import —
    // and the REPORTED encoding stays the one that was asked for, so a caller
    // is not told the file was read in a codec it was not.
    return { decoder: new TextDecoder("latin1"), encoding: named };
  }
}

/**
 * ⚠⚠ **Doubles come back as text, and that is not a loss.** JavaScript's
 * `String` produces the SHORTEST representation that reads back as the same
 * 64-bit value, so `Number(String(d)) === d` for every finite double. The
 * readers above all call `Number()` on the value, so handing them text costs
 * nothing and keeps one reader instead of two.
 *
 * ⚠⚠ **Negative zero is spelled out, and the reason is AGREEMENT rather than
 * anything about the geometry.** `String(-0)` is `"0"`, so without this the
 * binary reader would hand `0` where the ASCII reader hands `-0` — because
 * `Number("-0.0")` is genuinely `-0`, and writers do emit `-0.0`. The whole
 * premise of this module is that the two encodings of one drawing import
 * IDENTICALLY, and that is the property this one line protects.
 *
 * ⚠ **Measured, not assumed.** An earlier version of this comment claimed the
 * sign distinguished a mirrored extrusion from an unmirrored one; that was a
 * guess and it is not checked anywhere. What IS checked is the agreement above.
 * None of the three real drawings contains a `-0`, so the corpus round trip
 * cannot see this — a mutant flattening it survived every one of them, which is
 * how the gap was found. The test that kills it builds the case directly.
 *
 * ⚠ A non-finite double is left as `Infinity` or `NaN` ON PURPOSE. `Number()`
 * reads both back as non-finite, which is exactly what `hasUnreadableNumber`
 * looks for — so a corrupt coordinate in a binary file is skipped and counted
 * by the same code that catches it in an ASCII one, rather than silently
 * becoming a zero.
 */
function formatDouble(d: number): string {
  if (Object.is(d, -0)) return "-0";
  return String(d);
}

const HEX = "0123456789ABCDEF";

function toHex(raw: Uint8Array): string {
  let out = "";
  for (const b of raw) out += HEX[b >> 4] + HEX[b & 0x0f];
  return out;
}

/**
 * Split a binary DXF into the (code, value) pairs the ASCII reader produces.
 *
 * Tolerant in the way the rest of this importer is: a stream that runs out
 * mid-value returns the groups that were complete and reports where it stopped.
 */
export function readBinaryDxfPairs(bytes: Uint8Array): BinaryDxfStream {
  const version = scanAcadVer(bytes);
  const { decoder, encoding } = decoderFor(bytes, version);
  const { width, evidence } = detectCodeWidth(bytes);
  const pairs: DxfPair[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length;
  let at = isBinaryDxf(bytes) ? SENTINEL_LENGTH : 0;
  let truncatedAt: number | null = null;

  /** Bytes present from `at`? A short read ends the stream rather than throwing. */
  const has = (n: number): boolean => at + n <= end;

  while (at < end) {
    const groupStart = at;
    let code: number;
    if (width === 1) {
      code = bytes[at];
      if (code === 0xff) {
        // R12's escape into the 2-byte codes, which is the only way it can
        // express extended data at all.
        if (!has(3)) {
          truncatedAt = groupStart;
          break;
        }
        code = view.getUint16(at + 1, true);
        at += 3;
      } else {
        at += 1;
      }
    } else {
      if (!has(2)) {
        truncatedAt = groupStart;
        break;
      }
      code = view.getUint16(at, true);
      at += 2;
    }

    const kind = valueKind(code);
    let value: string;
    if (kind === "binary") {
      if (!has(1)) {
        truncatedAt = groupStart;
        break;
      }
      const length = bytes[at];
      at += 1;
      if (!has(length)) {
        truncatedAt = groupStart;
        break;
      }
      value = toHex(bytes.subarray(at, at + length));
      at += length;
    } else if (kind === "double") {
      if (!has(8)) {
        truncatedAt = groupStart;
        break;
      }
      value = formatDouble(view.getFloat64(at, true));
      at += 8;
    } else if (kind === "int16") {
      if (!has(2)) {
        truncatedAt = groupStart;
        break;
      }
      value = String(view.getInt16(at, true));
      at += 2;
    } else if (kind === "int32") {
      if (!has(4)) {
        truncatedAt = groupStart;
        break;
      }
      value = String(view.getInt32(at, true));
      at += 4;
    } else if (kind === "int64") {
      if (!has(8)) {
        truncatedAt = groupStart;
        break;
      }
      // ⚠ Through `BigInt`, not `getFloat64`: a handle-sized integer above 2^53
      // would come back rounded, and these codes hold identifiers where the
      // last digit is the whole of the meaning.
      value = String(view.getBigInt64(at, true));
      at += 8;
    } else if (kind === "bool") {
      if (!has(1)) {
        truncatedAt = groupStart;
        break;
      }
      value = String(bytes[at]);
      at += 1;
    } else {
      // A NUL-terminated string. A missing terminator means the file ends
      // inside a value, which is a truncation and not a group.
      let stop = at;
      while (stop < end && bytes[stop] !== 0x00) stop++;
      if (stop >= end) {
        truncatedAt = groupStart;
        break;
      }
      value = decoder.decode(bytes.subarray(at, stop));
      at = stop + 1;
    }
    pairs.push({ code, value });
  }

  return { pairs, codeWidth: width, widthEvidence: evidence, version, encoding, truncatedAt };
}

/**
 * Import a binary DXF, through the SAME reader an ASCII one goes through.
 *
 * ⚠ Every loss channel, skip cause and unsupported count in the result is
 * `dxfImport`'s, because it is `dxfImport` that produced them. A binary file
 * reports exactly what its ASCII twin would.
 */
export function importBinaryDxf(bytes: Uint8Array, nextId: () => EntityId): DxfImportResult {
  return importDxfPairs(readBinaryDxfPairs(bytes).pairs, nextId);
}
