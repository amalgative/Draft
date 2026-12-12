/**
 * §23's `AcDb:Handles` section — the object map — **WRITTEN**.
 *
 * ## ⛔⛔ NOTHING IN DRAFT HAS EVER WRITTEN THIS, AND NOTHING ELSE CAN STAND IN
 *
 * `readDwgObjectMap` in `dwg.ts` reads it and says why it matters: *"the map is
 * not an index for convenience; it is the only thing that knows where an object
 * starts."* There is no fallback scan — an object's bytes carry a size and a
 * type but nothing that says *"an object begins here"*, so a DWG whose map is
 * missing, short, or wrongly framed is not a damaged drawing, it is not a
 * drawing. This file is the other half of the read.
 *
 * ## What this produces, and where it stops
 *
 * The **decompressed** section payload: a run of sections, then the terminator.
 * §23.2 says R2018 wraps exactly these bytes in the standard 32-byte section
 * header and compresses them, with offsets measured from the start of the
 * `AcDb:AcDbObjects` logical section rather than from the start of the file.
 * That wrapping — compression, paging, the page checksum — belongs to the
 * container writer and is deliberately **not** done here; `dwgCompress.ts` and
 * `dwgChecksum.ts` are the pieces it needs. What this file guarantees is that
 * the bytes handed over are byte-for-byte what the real files hold for the same
 * rows.
 *
 * ## ⚠⚠ THE PACKING RULE, WHICH IS THE PART NOBODY HAD MEASURED
 *
 * §23.1 gives the row encoding and the framing shape and then says, in one
 * sentence with no subject: *"Note that each section is cut off at a maximum
 * length of 2032."* `dwg.ts` records that the files disagree with the obvious
 * reading — *"the largest size declared across the three real drawings is 2035 …
 * whether 2032 counts the data, or the data and the size short, or is simply
 * approximate, the document does not say"*. **It is none of those three.** The
 * rule that reproduces all 67 sections of the corpus byte-identically is:
 *
 * > A row is added while the section's declared size — **the two-byte size short
 * > included** — is still **under 2032**. The row that crosses the line is
 * > written anyway, so the finished section is 2032 bytes plus the overshoot of
 * > its last row.
 *
 * So 2032 is a **floor that the last row steps over**, not a ceiling that
 * nothing may exceed. That is what makes the sizes 2032–2035 rather than a flat
 * 2032, and it is why a writer that refuses to exceed 2032 is wrong.
 *
 * ▶ **The corpus pins the number to exactly 2032 and nothing else.** The largest
 * size any section reached *before* its last row is **2031**, and the smallest
 * size any full section finished at is **2032**, so the threshold K in
 * *"add while size < K"* satisfies 2031 < K ≤ 2032. Measured: K = 2031 scores
 * 10/67 sections, K = 2033 scores 12/67, K = 2032 scores **67/67**.
 *
 * ⚠ **The rival is not the neighbouring number, it is the other SHAPE of rule.**
 * *"Add the row only if it fits under a ceiling L"* — never overshooting — is a
 * different rule that the section sizes alone cannot refute: every finished
 * section is ≤ 2033 bytes and the next row, encoded as a delta from **zero**
 * because the totals restart, is always ≥ 6 bytes past the end, so any L in
 * 2033–2035 looks consistent section by section. It is refuted only because the
 * boundaries **cascade**: under a fits-under rule the row that was rejected here
 * is encoded in the next section as a delta from zero rather than from its
 * neighbour, every later boundary shifts, and the whole file diverges. The best
 * fits-under ceiling scores **45 of 67**, and it reaches 32/36 on one file
 * before drifting — *a file-count oracle, or a sample of sections, would have
 * called it right*.
 *
 * ## ⚠ WHAT THE CORPUS CANNOT PIN
 *
 * - **A row cap at 678 or above is invisible.** The fullest section in the three
 *   drawings holds **678** rows and only one does; a cap of 677 scores 62/67, a
 *   cap of 678, 679 or 1024 all score 67/67 because nothing ever reaches them.
 *   If the original writer also stops at a row count, this one would only
 *   differ from it on a drawing whose handle and offset deltas are smaller
 *   than any in the corpus. **One section in 64 is the entire evidence on this
 *   axis.**
 * - **The maximum for the size short itself.** `dwg.ts` uses 4096 as a loose
 *   sanity bound; nothing here ever approaches it, so nothing measures it.
 * - **The empty drawing.** No real file has a map with no rows, so the
 *   bare-terminator output below is reasoned, not measured.
 *
 * ## ⚠ The two encodings, which differ and must
 *
 * §2.6's modular char, and the handle and the location do **not** use the same
 * one: handles are unsigned (`mc`) and location offsets are signed (`mcs`, §23.1
 * — *"location offsets can be negative"*). They are not interchangeable and the
 * corpus says so out loud: **4,038 of the 38,004 rows carry a negative location
 * delta**, and decoding them unsigned puts the largest offset 332 to 1,048 times
 * past the end of the objects section it is supposed to index.
 */

import type { DwgObjectLocation } from "./dwg";
import { DwgBitWriter } from "./dwgBitWriter";
import { dwgObjectMapSectionCrcBytes } from "./dwgObjectCrc";

/**
 * §23.1's *"maximum length of 2032"*, read as the floor the last row steps over.
 *
 * ⚠ Counts the two-byte size short. A section is closed once its declared size
 * reaches this, so finished sections are 2032 up to 2032 plus one row.
 */
export const DWG_OBJECT_MAP_SECTION_LIMIT = 2032;

/** The size short and the CRC, neither of which is a row. */
const SIZE_SHORT_BYTES = 2;

/**
 * One row — the handle delta then the location delta, §23.1's pair.
 *
 * ⛔ `mc` for the handle and `mcs` for the location. Swapping them is not a
 * rounding error: `mcs` spends bit 6 of the final byte on a sign, so a handle
 * delta of 64 written signed reads back as −0.
 */
export function dwgObjectMapRowBytes(handleDelta: number, offsetDelta: number): Uint8Array {
  const row = new DwgBitWriter();
  row.mc(handleDelta);
  row.mcs(offsetDelta);
  return row.bytes();
}

/**
 * The rows of one section, framed: the big-endian size short, the rows, the CRC.
 *
 * ⚠⚠ **The size short is BIG-endian** — the one big-endian number in a format
 * that is little-endian everywhere else. §23.1 says so; writing it the other way
 * around scores 0 of 67 sections.
 *
 * ⚠ **The running totals start at zero here**, which is what makes a section
 * independently decodable and is the single most consequential thing in this
 * file. §23.1's pseudocode zeroes them once above the loop, and the files
 * disagree; `dwg.ts` records how that was caught from the reading side. From the
 * writing side it is quieter and worse — carrying the totals across still
 * produces a file that walks, with every row from the second section onward
 * pointing at nothing. Measured: 5 of 67 sections survive it, which are the
 * first section of each drawing and the three terminators.
 */
export function dwgObjectMapSectionBytes(rows: readonly DwgObjectLocation[]): Uint8Array {
  let handle = 0;
  let offset = 0;
  const encoded: Uint8Array[] = [];
  let rowBytes = 0;
  for (const row of rows) {
    const bytes = dwgObjectMapRowBytes(row.handle - handle, row.offset - offset);
    encoded.push(bytes);
    rowBytes += bytes.length;
    handle = row.handle;
    offset = row.offset;
  }

  const size = SIZE_SHORT_BYTES + rowBytes;
  if (size > 0xffff) {
    throw new Error(`an object map section of ${size} bytes cannot declare its own size`);
  }

  const section = new Uint8Array(size + 2);
  section[0] = (size >>> 8) & 0xff;
  section[1] = size & 0xff;
  let at = SIZE_SHORT_BYTES;
  for (const bytes of encoded) {
    section.set(bytes, at);
    at += bytes.length;
  }
  // ⚠ The CRC covers the size short and the rows, and NOT itself — the range
  // `dwgObjectCrc.ts` measured at 67 of 67 and warns is only just pinned.
  section.set(dwgObjectMapSectionCrcBytes(section.subarray(0, size)), size);
  return section;
}

/**
 * §23.1's *"last empty (except the CRC) section"* — `00 02` and its CRC.
 *
 * ⚠ It carries a real CRC over those two bytes in all three drawings; it is not
 * a bare sentinel and `readDwgObjectMap` will reject a map that ends without it.
 */
export function dwgObjectMapTerminatorBytes(): Uint8Array {
  return dwgObjectMapSectionBytes([]);
}

/**
 * The packing rule, exposed on its own so it can be asserted against the real
 * files' own section boundaries rather than only through the finished bytes.
 *
 * ⚠ The decision reads the size **already written**, never the length of the row
 * about to be written. That is the whole difference between this and the
 * fits-under rival documented at the top of the file.
 */
export function packDwgObjectMap(
  rows: readonly DwgObjectLocation[],
): readonly (readonly DwgObjectLocation[])[] {
  const sections: DwgObjectLocation[][] = [];
  let at = 0;
  while (at < rows.length) {
    const section: DwgObjectLocation[] = [];
    let size = SIZE_SHORT_BYTES;
    let handle = 0;
    let offset = 0;
    // ⚠ `size < LIMIT`, not `size + next <= LIMIT`. The row that crosses 2032 is
    // written into this section, which is why real sections run to 2035.
    while (at < rows.length && size < DWG_OBJECT_MAP_SECTION_LIMIT) {
      const row = rows[at]!;
      size += dwgObjectMapRowBytes(row.handle - handle, row.offset - offset).length;
      handle = row.handle;
      offset = row.offset;
      section.push(row);
      at++;
    }
    sections.push(section);
  }
  return sections;
}

/**
 * ⚠ Refused rather than repaired.
 *
 * A caller holding rows out of order has a bug upstream of here, and sorting
 * them quietly would hide it while leaving the duplicate handle — two objects
 * claiming one handle — in the drawing. `mc` would throw on a negative delta
 * anyway; this says which row and why.
 *
 * ⚠ Handle 0 is the null handle and no object has it. A first row of handle 0
 * would encode a delta of zero, which is legal `mc` and unreadable as a row.
 */
function checkRows(rows: readonly DwgObjectLocation[]): void {
  let previous = 0;
  for (let i = 0; i < rows.length; i++) {
    const { handle, offset } = rows[i]!;
    if (!Number.isSafeInteger(handle) || handle <= 0) {
      throw new Error(`object map row ${i} has handle ${handle}; handles are positive integers`);
    }
    if (handle <= previous) {
      throw new Error(
        `object map row ${i} has handle ${handle} after ${previous}; ` +
          `rows go in increasing handle order`,
      );
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new Error(
        `object map row ${i} has location ${offset}; a location is a non-negative ` +
          `offset, and it is the DELTA between two of them that may be negative`,
      );
    }
    previous = handle;
  }
}

/**
 * The whole `AcDb:Handles` payload: every row, packed and framed, then the
 * terminator.
 *
 * ⚠ `rows` must be in increasing handle order — the order real files hold and the
 * order §2.6 requires, since *"handles in the object map are always in
 * increasing order"* is what lets the delta be unsigned. Refused if it is not.
 *
 * ⚠ `offset` is measured the way the target version measures it: an absolute
 * file address before R2004, an offset into the assembled `AcDb:AcDbObjects`
 * section for R2004 and later (§23.2). This file does not know which, and does
 * not need to; the caller that assembles the objects section does.
 */
export function writeDwgObjectMap(rows: readonly DwgObjectLocation[]): Uint8Array {
  checkRows(rows);
  const sections = packDwgObjectMap(rows).map((section) => dwgObjectMapSectionBytes(section));
  sections.push(dwgObjectMapTerminatorBytes());

  let total = 0;
  for (const section of sections) total += section.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const section of sections) {
    out.set(section, at);
    at += section.length;
  }
  return out;
}
