/**
 * The R2013+ **data storage section**, `AcDb:AcDsPrototype_1b` — where an
 * AC1027/AC1032 drawing keeps the ACIS model of every 3D solid, region, body
 * and surface.
 *
 * ## ⚠⚠ WHY THIS EXISTS: THE SOLID IS NOT IN ITS OWN OBJECT
 *
 * The format's REGION / 3DSOLID / BODY record carries its
 * ACIS data INLINE — an "ACIS empty" bit, a version, then SAT blocks or SAB
 * bytes. **Measured on the library model's `Library_sketch_01.dwg` (AC1032), none of its 749
 * solids and surfaces carries any.** Their own data opens directly with the
 * wireframe fields, and the objects are 53 or 54 bytes long; the ACIS models,
 * 749 of them, are here, keyed by the entity's HANDLE:
 *
 * ```
 * AcDb:AcDbObjects        962,250 bytes   (the whole drawing's objects)
 * AcDb:AcDsPrototype_1b 5,524,992 bytes   (749 SAB models + one thumbnail)
 * ```
 *
 * ## The layout, as measured — every offset below was read off that file
 *
 * The section is a little file of SEGMENTS. Its 0x80-byte header opens with
 * the signature `jard`, and at 0x20..0x33 gives the segment count and the
 * indices of the segments that matter (the `datidx`, `schidx`, `search` and
 * `prvsav` segments). Every segment opens with a 0x30-byte header —
 *
 * ```
 * +0x00  u16  0xD5AC
 * +0x02  6×u8 name: segidx datidx _data_ schidx schdat search blob01 prvsav
 * +0x08  u32  this segment's index
 * +0x10  u32  segment size
 * +0x24  u32  (`_data_` only) where the data items start, in 16-byte units
 * +0x28  8×   0x55 padding
 * ```
 *
 * - `segidx` (the header's offset, 0x80): from +0x30, one `{u64 offset, u32
 *   size}` per segment, by index.
 * - `datidx`: at +0x30 a `u32` entry count, and from +0x38 one `{u32 segment,
 *   u32 local offset, u32 schema}` per record — **this is the authoritative
 *   list**; a `_data_` segment can also hold a stale record from a previous
 *   save (the library model's file has one: a second copy of the thumbnail, not in the
 *   index).
 * - `_data_`: the entry a `datidx` row points at is `{u32 20, u32 1, u64
 *   handle, u32 data offset}`, at `segment + 0x30 + local offset`. The data is
 *   at `segment + 16 × (+0x24) + data offset`, as `{u32 length, bytes}`.
 * - **A length of `0xBB106BB1` is not a length**: the item is a reference into
 *   `blob01` segments — `{u64 total, u32 pages, u32 page record size}` then one
 *   record per page with the segment index at +16. Each `blob01` page's bytes
 *   are at `segment + 0x50`, sized by the `u64` at `segment + 0x48`. Two of
 *   the library model's surfaces are 427,149 bytes and take this route.
 *
 * ⚠ The vocabulary here (segments, `segidx`, `datidx`, `blob01`) is the
 * format's own for this section. **The offsets are the FILE's**, checked against
 * a second reading of it: every item this reads is either the drawing thumbnail
 * (a PNG) or a complete ACIS model that tokenizes to its own end marker, 749 of
 * 749.
 */

export interface DwgAcDsRecord {
  /** The handle of the object this record belongs to. */
  readonly handle: number;
  /** The `datidx` schema index — which kind of record this is, per drawing. */
  readonly schema: number;
  readonly data: Uint8Array;
}

const SEGMENT_SIGNATURE = 0xd5ac;
const SEGMENT_HEADER = 0x30;
const BLOB_REFERENCE = 0xbb106bb1;
/** The `jard` signature the section opens with, little-endian. */
const SECTION_SIGNATURE = 0x6472616a;

/**
 * Every record the data storage section indexes, or `null` if the section is
 * not laid out as measured.
 *
 * ⚠ **A bound check on every read**: this parses a structure from one drawing's
 * measurements, and a file laid out differently must produce `null` — or a
 * shorter list — never a record built from bytes that belong to something else.
 */
export function readDwgAcDs(section: Uint8Array): DwgAcDsRecord[] | null {
  if (section.length < 0x80) return null;
  const view = new DataView(section.buffer, section.byteOffset, section.byteLength);
  const u32 = (at: number): number | null => (at >= 0 && at + 4 <= section.length ? view.getUint32(at, true) : null);
  const u64 = (at: number): number | null => {
    if (at < 0 || at + 8 > section.length) return null;
    const hi = view.getUint32(at + 4, true);
    // ⚠ A section is at most a few hundred megabytes; a high word says the read is wrong.
    return hi === 0 ? view.getUint32(at, true) : null;
  };
  if (u32(0) !== SECTION_SIGNATURE) return null;
  const segidxAt = u32(0x18);
  const segmentCount = u32(0x20);
  const datidxIndex = u32(0x28);
  if (segidxAt === null || segmentCount === null || datidxIndex === null) return null;
  if (segmentCount > 4096) return null;

  const segments: { offset: number; size: number }[] = [];
  for (let i = 0; i < segmentCount; i++) {
    const at = segidxAt + SEGMENT_HEADER + 12 * i;
    const offset = u64(at);
    const size = u32(at + 8);
    if (offset === null || size === null) return null;
    segments.push({ offset, size });
  }
  const segment = (index: number, name: string): number | null => {
    const s = segments[index];
    if (!s || s.offset + SEGMENT_HEADER > section.length) return null;
    if (view.getUint16(s.offset, true) !== SEGMENT_SIGNATURE) return null;
    const got = String.fromCharCode(...section.subarray(s.offset + 2, s.offset + 8));
    return got === name ? s.offset : null;
  };

  const datidx = segment(datidxIndex, "datidx");
  if (datidx === null) return null;
  const count = u32(datidx + SEGMENT_HEADER);
  if (count === null || count > 1 << 20) return null;

  const out: DwgAcDsRecord[] = [];
  for (let i = 0; i < count; i++) {
    const row = datidx + SEGMENT_HEADER + 8 + 12 * i;
    const segIndex = u32(row);
    const local = u32(row + 4);
    const schema = u32(row + 8);
    if (segIndex === null || local === null || schema === null) return null;
    const data = segment(segIndex, "_data_");
    if (data === null) return null;
    const entry = data + SEGMENT_HEADER + local;
    if (u32(entry) !== 20) return null;
    const handle = u64(entry + 8);
    const itemOffset = u32(entry + 16);
    const dataStart = u32(data + 0x24);
    if (handle === null || itemOffset === null || dataStart === null) return null;
    const item = data + dataStart * 16 + itemOffset;
    const length = u32(item);
    if (length === null) return null;
    let bytes: Uint8Array | null;
    if (length === BLOB_REFERENCE) {
      bytes = blob(item + 4);
    } else {
      bytes = item + 4 + length <= section.length ? section.subarray(item + 4, item + 4 + length) : null;
    }
    if (!bytes) return null;
    out.push({ handle, schema, data: bytes });
  }
  return out;

  /** A record too large for a `_data_` segment, gathered from its `blob01` pages. */
  function blob(at: number): Uint8Array | null {
    const total = u64(at);
    const pages = u32(at + 8);
    const recordSize = u32(at + 12);
    if (total === null || pages === null || recordSize === null) return null;
    if (pages === 0 || pages > 4096 || recordSize < 20 || total > section.length) return null;
    const out = new Uint8Array(total);
    let filled = 0;
    for (let p = 0; p < pages; p++) {
      const segIndex = u32(at + 16 + p * recordSize + 16);
      if (segIndex === null) return null;
      const page = segment(segIndex, "blob01");
      if (page === null) return null;
      const size = u64(page + 0x48);
      if (size === null || page + 0x50 + size > section.length) return null;
      const take = Math.min(size, total - filled);
      out.set(section.subarray(page + 0x50, page + 0x50 + take), filled);
      filled += take;
    }
    return filled === total ? out : null;
  }
}
