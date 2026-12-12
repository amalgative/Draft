/**
 * The two CRCs a DWG **writer** has to produce and Draft had never computed:
 * the per-object CRC of §20.1/§20.2, and the section CRC of §23's object map.
 *
 * ## ⛔⛔ DRAFT HAS READ DWG FOR MONTHS AND HAS NEVER COMPUTED EITHER
 *
 * Before this file, `grep -i crc src/io/convert/dwg.ts` returned **nothing**.
 * `readDwgObjectPreamble` takes the object's declared size and stops; the two
 * bytes after it were never looked at. `readDwgObjectMap` steps over the map's
 * section CRC with `at = end + 2` — it knows the bytes are there and what they
 * are for, and has never read one. That is legitimate for a reader, which may
 * presume bytes already on disk are good. **A writer cannot**: other CAD
 * programs check both, and a file with either wrong is rejected.
 *
 * ## The algorithm, and how it was established
 *
 * §2.14.1's CRC-16 — the reflected polynomial `0xA001`, LSB first, no output
 * reflection and no final XOR. (§2.14.1 states it as a 256-entry table; that
 * table's second entry is `0xC0C1`, which is what identifies the polynomial.)
 * Both CRCs use it, both are seeded `0xC0C1`, and the two differ **only in byte
 * order**:
 *
 * | | range | stored | matched |
 * |---|---|---|---|
 * | per-object CRC | the WHOLE object — MS size, MC handle-stream size, and data | **little**-endian | **38,004 / 38,004** |
 * | object-map section CRC | the whole section INCLUDING its big-endian size short | **big**-endian | **67 / 67** |
 *
 * across `basement.dwg` (AC1032), `6200-004 GUEST ROOM.dwg` (AC1024) and
 * `Amalagtive_template.dwt` (AC1032).
 *
 * ⚠⚠ **The byte orders really do disagree, and nothing but the files says so.**
 * §23.1 states the map's order out loud — *"most significant byte followed by
 * least significant byte"* — and §20 states no order for the object at all. The
 * object's is little-endian, measured; the big-endian reading scores **138 of
 * 38,004**, which is the rate at which a CRC-16 happens to be a palindrome.
 *
 * ## ⚠ How the search was run, and what the rivals scored
 *
 * The seed was never guessed. A CRC-16 is affine in its seed over GF(2), so for
 * any candidate algorithm and range **each sample names exactly one seed that
 * would reproduce its stored value**; the measurement is whether every sample
 * names the *same* one. 1,120 combinations were scored for the object CRC (40
 * algorithms — ten reflected and ten forward polynomials, each with and without
 * output reflection — by 14 ranges by 2 byte orders) and **8,480 for the map
 * CRC** (the same 40 algorithms by 106 ranges by 2 orders, the ranges sweeping
 * every start from four bytes before the section to six bytes into it and every
 * end within four bytes of the section's, plus whole-section and reversed
 * origins). **Exactly one combination was perfect in each search.** Named
 * rivals, scored over the full corpus:
 *
 * | rival | object CRC | map CRC |
 * |---|---|---|
 * | seed `0x0000` | 0 / 38,004 | 0 / 67 |
 * | seed `0xFFFF` | 0 / 38,004 | 0 / 67 |
 * | the other byte order | 138 / 38,004 | 0 / 67 |
 * | range starts after the MS size / after the size short | 0 / 38,004 | 0 / 67 |
 * | range starts after MS and MC | 4 / 38,004 | — |
 * | range includes the CRC bytes | — | 0 / 67 |
 * | CRC-16/CCITT, forward `0x1021` | 1 / 38,004 | 0 / 67 |
 * | CRC-16/IBM, forward `0x8005` | 2 / 38,004 | 0 / 67 |
 * | output reflected | 133 / 38,004 | 0 / 67 |
 * | seeded with the previous section's CRC | — | 3 / 67 |
 *
 * ⚠ The non-zero scores are all chance: 38,004 draws from a 16-bit space give
 * about 0.58 accidental hits, and the 138 and 133 are the palindrome and
 * bit-reversal fixed points rather than near misses. The 3/67 is an artefact of
 * the rival itself — the first section of each of the three files has no
 * predecessor, so it was seeded `0xC0C1` and agreed by construction.
 *
 * ## ⚠⚠ WHERE THE RANGE IS PINNED ONLY JUST — AND BY SIX SAMPLES
 *
 * `dwgClassesWriter.ts` records that two seed/range pairs can both fit, being
 * one function with a fixed prefix folded into the seed. That hazard is live
 * here and the corpus survives it **narrowly**:
 *
 * - **Map CRC.** Starting one byte later, at the size short's low byte, under
 *   the ONE fixed seed `0x5240` — which is `crc16(0xC0C1, [0x07])`, the high
 *   byte folded in — reproduces **61 of 67** sections. The six it misses are the
 *   three two-byte terminators and the three short final sections, the only ones
 *   whose size does not begin `0x07`. *A corpus of full-length sections alone
 *   would have left that wrong range scoring 100%*, which is why the fixture
 *   carries every section and samples none.
 *   ⚠ The seed must be a constant for this to be a rival at all: re-folding each
 *   section's own first byte reproduces all 67 and measures nothing, which the
 *   first draft of the test did.
 * - **Object CRC.** Starting after the MS field needs a seed that varies with
 *   the MS field's contents, so it cannot be folded — but it is **four objects
 *   in 38,004** whose MS runs to a second short that make the field's length
 *   vary at all. They are in the fixture by name.
 *
 * ▶ `0xC0C1` is reported rather than any folded equivalent for the same reason
 * `dwgClassesWriter.ts` reports it: §2.14 and §5 both state that seed, and the
 * ranges above are the ones that need no folding.
 */

/**
 * §2.14.1's seed — *"a starting value different from 0"*.
 *
 * ⚠ The same value `dwgClassesWriter.ts` brute-forced for the `AcDb:Classes`
 * section. Three unrelated structures in the format now agree on it: the class
 * section (1 sample per drawing), the object map (67 sections) and every object
 * (38,004).
 */
export const DWG_CRC_SEED = 0xc0c1;

/**
 * §2.14.1's CRC-16, table-free.
 *
 * ⚠ §2.14.1 gives this as a lookup of 256 sixteen-bit values. The table is the
 * reflected polynomial `0xA001` — entry 1 is `0xC0C1` — so this loop computes
 * the same function without checking 256 constants into the tree. Measured
 * against the table form on the whole corpus while this was derived.
 *
 * ⚠⚠ **`dwgClassesWriter.ts`'s `dwgSectionCrc` is a thin wrapper on this.**
 * It predates this file and reached the same arithmetic by a separate brute
 * force over the class section's four candidate ranges; since `fabbb596`
 * (2026-09-18) it holds no copy of its own and delegates here.
 *
 * ⛔ **The dependency runs ONE way.** This file is the primitive and imports
 * nothing at all — not the classes writer, not anything. The classes writer may
 * import it; it may never be imported by this file.
 *
 * `from` and `to` are byte indices into `bytes`; both CRCs below need subranges,
 * which is the one thing `dwgSectionCrc`'s whole-array signature cannot express.
 */
export function dwgCrc16(seed: number, bytes: Uint8Array, from = 0, to = bytes.length): number {
  let crc = seed & 0xffff;
  for (let i = from; i < to; i++) {
    crc ^= bytes[i]!;
    for (let bit = 0; bit < 8; bit++) {
      // ⚠ Reflected: LSB first. The unreflected 0x8005 spelling of the same
      // polynomial scores 2 of 38,004 — chance — and no seed rescues it.
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
  }
  return crc & 0xffff;
}

/**
 * The CRC of one object, as §20.1/§20.2's *"Size in bytes of object, not
 * including the CRC"* implies but never says.
 *
 * ⛔⛔ **`object` is the WHOLE object and the range starts at byte 0** — the MS
 * size field itself, then the R2010+ MC handle-stream size, then the data. The
 * size field is excluded from the *value* it declares and included in the *bytes
 * it is checksummed over*, and those two sentences are easy to conflate. Starting
 * after the size field instead scores **0 of 38,004**.
 *
 * ⚠ `object` must end exactly where the declared size ends and must NOT include
 * the two CRC bytes. Getting that end wrong is the failure this whole file is
 * downstream of: it was measured that the declared size counts from **after** the
 * MC field, not after the MS field, and a reader walking forward never notices
 * the difference.
 */
export function dwgObjectCrc(object: Uint8Array): number {
  return dwgCrc16(DWG_CRC_SEED, object, 0, object.length);
}

/**
 * The two bytes a writer appends after an object — **little-endian, low byte
 * first.**
 *
 * ⚠⚠ This exists so the order cannot be got wrong by a caller holding a number:
 * the object's CRC is stored little-endian and the object map's is stored
 * big-endian, and they are the same function seeded the same way. Measured, not
 * inferred; the specification states an order for the map and none for the object.
 */
export function dwgObjectCrcBytes(object: Uint8Array): Uint8Array {
  const crc = dwgObjectCrc(object);
  return Uint8Array.of(crc & 0xff, (crc >>> 8) & 0xff);
}

/**
 * The CRC of one object-map section — §23's *"CRC (most significant byte
 * followed by least significant byte)"*.
 *
 * ⛔⛔ **`section` must INCLUDE the big-endian size short it opens with.**
 * §23.1's pseudocode reads that short and then lists the rows, which invites a
 * writer to checksum only the rows; that scores **0 of 67**. Starting one byte
 * in is worse than wrong — see this file's header: it reproduces 61 of 67 under
 * a folded seed, so a smaller corpus would have called it right.
 *
 * ⚠ `section` must NOT include the two CRC bytes that follow it. It runs from
 * the size short through the section's last row byte — `size` bytes in total,
 * where `size` is the value the short itself declares.
 *
 * ⚠ The terminating section is `00 02` and is checksummed like any other: all
 * three drawings carry a real CRC over those two bytes, and it is part of the
 * 67 / 67.
 */
export function dwgObjectMapSectionCrc(section: Uint8Array): number {
  return dwgCrc16(DWG_CRC_SEED, section, 0, section.length);
}

/**
 * The two bytes a writer appends after an object-map section — **big-endian,
 * high byte first**, which §23.1 states and which is the opposite of the
 * object's.
 */
export function dwgObjectMapSectionCrcBytes(section: Uint8Array): Uint8Array {
  const crc = dwgObjectMapSectionCrc(section);
  return Uint8Array.of((crc >>> 8) & 0xff, crc & 0xff);
}
