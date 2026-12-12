import { Reader, startsWithBytes } from "./reader";
import { t } from "../../i18n/t";
import { CFB_MAGIC } from "./sniff";

/**
 * Compound File Binary — the OLE2 container (spec.md §13.2).
 *
 * **This is the one proprietary-adjacent format in this directory that is fully
 * documented**, and that fact is why it is written natively rather than shelled
 * out to. Microsoft publishes it as MS-CFB; it is a FAT filesystem in a file,
 * with 512- or 4096-byte sectors, a sector allocation table, a red-black
 * directory tree, and a second smaller allocation table for streams below the
 * cutoff. Nothing here is reverse-engineered.
 *
 * **Why Draft carries it at all**, when Draft has no use for a `.rvt`: because a
 * container reader is not a format reader, and the seam is Draft's by §17.1 of
 * Build's spec — "through the drafting sibling's existing translator". Reading
 * the streams out of an RVT file is the same operation as reading them out of a
 * pre-2013 SKP file or a DGN v8, and `plan.md` B2's rule is about
 * SEMANTICS: a Draft line must never learn it belongs to a wall. A byte range
 * lifted out of a FAT chain has no semantics to push anywhere.
 *
 * What this does NOT do is decode any stream's CONTENTS. That is each format's
 * own problem, and for RVT geometry it is a licence rather than a technique
 * (Build `plan.md` B10).
 */

/** Sector chain terminators, from MS-CFB §2.2. */
const MAX_REGULAR_SECTOR = 0xffff_fffa;
const END_OF_CHAIN = 0xffff_fffe;

const DIRECTORY_ENTRY_SIZE = 128;
/** The 109 DIFAT entries carried inline in the header. */
const HEADER_DIFAT_COUNT = 109;

export type CfbEntryType = "storage" | "stream" | "root";

export interface CfbEntry {
  /** The entry's own name, NOT a path — CFB names are scoped to their storage. */
  name: string;
  /** `/`-joined path from the root, which is what callers actually look things up by. */
  path: string;
  type: CfbEntryType;
  size: number;
}

export interface CfbFile {
  /** Major version: 3 (512-byte sectors) or 4 (4096-byte sectors). */
  version: number;
  entries: CfbEntry[];
  /** Read one stream's bytes by path, or null if it is absent or unreadable. */
  read(path: string): Uint8Array | null;
}

export interface CfbFailure {
  error: string;
}

export function isCfbFailure(v: CfbFile | CfbFailure): v is CfbFailure {
  return "error" in v;
}

/**
 * Parse a CFB container.
 *
 * Returns a failure OBJECT rather than throwing, and never throws on malformed
 * input — an RVT file is routinely hundreds of megabytes written by a program we
 * cannot inspect, and "this file's directory chain is circular" is a sentence to
 * show a person, not a stack trace. The same discipline `dxfImport.ts` follows
 * for a broken entity.
 */
export function readCfb(bytes: Uint8Array): CfbFile | CfbFailure {
  if (!startsWithBytes(bytes, CFB_MAGIC)) return { error: t("convert.cfb.notContainer") };

  const r = new Reader(bytes);
  const major = r.u16(0x1a);
  const sectorShift = r.u16(0x1e);
  const miniSectorShift = r.u16(0x20);
  const firstDirSector = r.u32(0x30);
  const miniCutoff = r.u32(0x38);
  const firstMiniFat = r.u32(0x3c);
  const miniFatCount = r.u32(0x40);
  const firstDifat = r.u32(0x44);
  const difatCount = r.u32(0x48);
  const fatCount = r.u32(0x2c);

  if (
    major === null || sectorShift === null || miniSectorShift === null || firstDirSector === null ||
    miniCutoff === null || firstMiniFat === null || miniFatCount === null || firstDifat === null ||
    difatCount === null || fatCount === null
  ) {
    return { error: t("convert.cfb.truncatedHeader") };
  }

  // The shift is a byte-count exponent and the only two legal values are 9 and
  // 12. Trusting an arbitrary one would turn a corrupt byte into a multi-gigabyte
  // allocation, so it is validated rather than used.
  if (sectorShift !== 9 && sectorShift !== 12) {
    return { error: t("convert.cfb.sectorSize", { shift: sectorShift }) };
  }
  if (miniSectorShift !== 6) {
    return { error: t("convert.cfb.miniSectorSize", { shift: miniSectorShift }) };
  }
  // ⚠ MS-CFB fixes the mini-stream cutoff at 0x1000 ("MUST be set to
  // 0x00001000"). It decides which allocation table a stream is read through,
  // so a corrupt one reads a small stream through the main FAT and returns
  // unrelated bytes rather than failing — refused like the two shifts above
  // (review list 6.7).
  if (miniCutoff !== 0x1000) {
    return { error: t("convert.cfb.miniCutoff", { cutoff: miniCutoff }) };
  }

  // Re-bound as plainly-typed numbers after the guard above. The fields are read
  // as `number | null`, and the guard narrows them HERE — but that narrowing does
  // not follow them into the closures and hoisted functions below, which see the
  // declared type instead. Re-binding is what carries the guard's conclusion in.
  const difatStart: number = firstDifat;
  const difatSectors: number = difatCount;
  const cutoff: number = miniCutoff;

  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniSectorShift;
  // Sector N begins one sector-size in, because sector 0 follows the header. For
  // a v4 file the header is still 512 bytes but the remainder of its 4096-byte
  // slot is reserved, so the same arithmetic holds for both versions.
  const sectorOffset = (sector: number) => (sector + 1) * sectorSize;
  const totalSectors = Math.max(0, Math.floor(bytes.length / sectorSize) - 1);

  const sectorBytes = (sector: number): Uint8Array | null =>
    sector >= totalSectors ? null : r.slice(sectorOffset(sector), sectorSize);

  const fat = readFat();
  if (!Array.isArray(fat)) return fat;

  /**
   * Walk a sector chain to a byte length, guarding against a cycle.
   *
   * The visited set is not defensive dressing: a chain that points back into
   * itself is exactly what a partially-overwritten file looks like, and without
   * the guard the loop below never ends. Bounding by the sector count as well
   * covers the case where the cycle is long enough to exhaust memory first.
   */
  const chain = (start: number, limit: number): number[] => {
    const out: number[] = [];
    const seen = new Set<number>();
    let s = start;
    while (s <= MAX_REGULAR_SECTOR && out.length < limit && !seen.has(s)) {
      seen.add(s);
      out.push(s);
      s = fat[s] ?? END_OF_CHAIN;
    }
    return out;
  };

  function readFat(): number[] | CfbFailure {
    // The DIFAT is the allocation table's OWN allocation table: 109 entries live
    // in the header, and anything beyond that is a chain of sectors each holding
    // one more run of FAT sector numbers plus a pointer to the next.
    const fatSectors: number[] = [];
    for (let i = 0; i < HEADER_DIFAT_COUNT; i++) {
      const s = r.u32(0x4c + i * 4);
      if (s === null || s > MAX_REGULAR_SECTOR) break;
      fatSectors.push(s);
    }

    let difat = difatStart;
    const seenDifat = new Set<number>();
    // Bounded by the DECLARED count and by the visited set, for the same reason
    // the stream chains are: a self-referential DIFAT is a real corruption.
    while (difat <= MAX_REGULAR_SECTOR && seenDifat.size <= difatSectors && !seenDifat.has(difat)) {
      seenDifat.add(difat);
      const sec = sectorBytes(difat);
      if (!sec) break;
      const sr = new Reader(sec);
      const perSector = sectorSize / 4 - 1;
      for (let i = 0; i < perSector; i++) {
        const s = sr.u32(i * 4);
        if (s === null || s > MAX_REGULAR_SECTOR) break;
        fatSectors.push(s);
      }
      difat = sr.u32(perSector * 4) ?? END_OF_CHAIN;
    }

    if (!fatSectors.length) return { error: t("convert.cfb.noAllocationTable") };

    const table: number[] = [];
    for (const s of fatSectors) {
      const sec = sectorBytes(s);
      if (!sec) continue;
      const sr = new Reader(sec);
      for (let i = 0; i < sectorSize / 4; i++) table.push(sr.u32(i * 4) ?? END_OF_CHAIN);
    }
    return table;
  }

  const miniFat: number[] = [];
  for (const s of chain(firstMiniFat, Math.max(miniFatCount, 1) + totalSectors)) {
    const sec = sectorBytes(s);
    if (!sec) continue;
    const sr = new Reader(sec);
    for (let i = 0; i < sectorSize / 4; i++) miniFat.push(sr.u32(i * 4) ?? END_OF_CHAIN);
  }

  /** Concatenate a sector chain and cut it to the stream's declared size. */
  const readChain = (start: number, size: number): Uint8Array | null => {
    if (size <= 0) return new Uint8Array(0);
    const needed = Math.ceil(size / sectorSize);
    const sectors = chain(start, needed);
    const out = new Uint8Array(needed * sectorSize);
    let at = 0;
    for (const s of sectors) {
      const sec = sectorBytes(s);
      if (!sec) break;
      out.set(sec, at);
      at += sectorSize;
    }
    // Truncated to what was actually READ, not to what was declared: a stream
    // whose chain ran off the end of a clipped file should hand back the bytes
    // that exist rather than a tail of zeros pretending to be data.
    return out.subarray(0, Math.min(size, at));
  };

  // Directory entries are themselves a stream, and its length is not recorded
  // anywhere — the chain's end is the end. `firstDirSector` walks it.
  const dirSectors = chain(firstDirSector, totalSectors);
  const dirBytes = new Uint8Array(dirSectors.length * sectorSize);
  {
    let at = 0;
    for (const s of dirSectors) {
      const sec = sectorBytes(s);
      if (!sec) break;
      dirBytes.set(sec, at);
      at += sectorSize;
    }
  }
  const dir = new Reader(dirBytes);
  const entryCount = Math.floor(dirBytes.length / DIRECTORY_ENTRY_SIZE);
  if (entryCount === 0) return { error: t("convert.cfb.noDirectory") };

  interface RawEntry {
    name: string;
    type: number;
    child: number;
    left: number;
    right: number;
    start: number;
    size: number;
  }

  const raw: (RawEntry | null)[] = [];
  for (let i = 0; i < entryCount; i++) {
    const base = i * DIRECTORY_ENTRY_SIZE;
    const type = dir.u8(base + 0x42);
    // Type 0 is an unallocated slot, which is ordinary rather than an error: a
    // directory sector is allocated whole and its unused entries are zeroed.
    if (type === null || (type !== 1 && type !== 2 && type !== 5)) {
      raw.push(null);
      continue;
    }
    raw.push({
      name: dir.utf16(base, 64) ?? "",
      type,
      left: dir.u32(base + 0x44) ?? END_OF_CHAIN,
      right: dir.u32(base + 0x48) ?? END_OF_CHAIN,
      child: dir.u32(base + 0x4c) ?? END_OF_CHAIN,
      start: dir.u32(base + 0x74) ?? END_OF_CHAIN,
      size: dir.u64(base + 0x78) ?? 0,
    });
  }

  const root = raw[0];
  if (!root || root.type !== 5) return { error: t("convert.cfb.noRootEntry") };

  // The mini stream is stored as an ordinary stream hanging off the ROOT entry,
  // and the mini FAT indexes into it. Read once, because every small stream in
  // the file is a slice of it.
  const miniStream = root.start <= MAX_REGULAR_SECTOR ? readChain(root.start, root.size) : null;

  const readMini = (start: number, size: number): Uint8Array | null => {
    // The size check comes FIRST, and the order is the whole content of this
    // line. A zero-length stream needs no mini stream to read it, and a container
    // whose ONLY small stream is empty has no mini stream at all — so guarding on
    // `miniStream` first turns "this stream is empty" into "this stream is
    // missing", which are different answers to different questions.
    if (size <= 0) return new Uint8Array(0);
    if (!miniStream) return null;
    const out = new Uint8Array(size);
    let at = 0;
    let s = start;
    const seen = new Set<number>();
    while (s <= MAX_REGULAR_SECTOR && at < size && !seen.has(s)) {
      seen.add(s);
      const from = s * miniSectorSize;
      const take = Math.min(miniSectorSize, size - at, Math.max(0, miniStream.length - from));
      if (take <= 0) break;
      out.set(miniStream.subarray(from, from + take), at);
      at += take;
      s = miniFat[s] ?? END_OF_CHAIN;
    }
    return out.subarray(0, at);
  };

  /**
   * Flatten the red-black directory tree into paths.
   *
   * Iterative with an explicit stack and a visited set, both for the same reason
   * as the chain guards: the sibling pointers are indices into a file, a cycle is
   * a plausible corruption, and recursion would also blow the stack on an RVT
   * file's genuinely large directory.
   */
  const entries: CfbEntry[] = [];
  const byPath = new Map<string, RawEntry>();
  const visited = new Set<number>();
  const stack: { index: number; prefix: string }[] = [];
  if (root.child <= MAX_REGULAR_SECTOR) stack.push({ index: root.child, prefix: "" });

  while (stack.length) {
    const { index, prefix } = stack.pop()!;
    if (visited.has(index)) continue;
    visited.add(index);
    const e = raw[index];
    if (!e) continue;

    const path = prefix ? `${prefix}/${e.name}` : e.name;
    entries.push({
      name: e.name,
      path,
      type: e.type === 1 ? "storage" : "stream",
      size: e.type === 2 ? e.size : 0,
    });
    if (e.type === 2) byPath.set(path, e);

    // Siblings share this entry's prefix; a child opens a new one.
    if (e.left <= MAX_REGULAR_SECTOR) stack.push({ index: e.left, prefix });
    if (e.right <= MAX_REGULAR_SECTOR) stack.push({ index: e.right, prefix });
    if (e.child <= MAX_REGULAR_SECTOR) stack.push({ index: e.child, prefix: path });
  }

  entries.sort((a, b) => a.path.localeCompare(b.path));

  return {
    version: major,
    entries,
    read(path: string): Uint8Array | null {
      const e = byPath.get(path);
      if (!e) return null;
      // The cutoff is what decides WHICH allocation table a stream lives in.
      // ⚠ It said "the format allows a writer to set it" — it does not: MS-CFB
      // fixes it at 4096, and a header naming anything else is refused above.
      return e.size < cutoff ? readMini(e.start, e.size) : readChain(e.start, e.size);
    },
  };
}

/**
 * Decode a stream that holds UTF-16LE text, tolerating a byte-order mark and an
 * odd trailing byte.
 *
 * The RVT `BasicFileInfo` stream is this: a UTF-16LE blob with a BOM, sometimes
 * embedded in surrounding binary, which is why the caller extracts lines from the
 * result rather than expecting it to be clean.
 */
export function decodeUtf16(bytes: Uint8Array): string {
  let start = 0;
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) start = 2;
  let out = "";
  for (let i = start; i + 1 < bytes.length; i += 2) {
    out += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
  }
  return out;
}
