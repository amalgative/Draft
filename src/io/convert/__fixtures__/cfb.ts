/**
 * A minimal Compound File Binary WRITER, for the tests only.
 *
 * **Written from the specification rather than from `cfb.ts`**, and that is the
 * entire value of it: a reader tested against fixtures its own author hand-rolled
 * byte by byte tends to encode the author's misreading twice and pass. This
 * builder implements MS-CFB independently — allocation table, mini allocation
 * table, mini stream, directory tree — so a disagreement between the two is a
 * real finding.
 *
 * Deliberately limited to what the tests need: version 3, 512-byte sectors, a
 * single FAT sector (so at most 128 sectors, or about 64 KB of payload), and a
 * degenerate directory tree in which the root's children are chained through
 * their right-sibling pointers. Readers walk pointers rather than rebalancing, so
 * a chain is a legal if unlovely red-black tree.
 */

const SECTOR = 512;
const MINI_SECTOR = 64;
const MINI_CUTOFF = 4096;
const DIR_ENTRY = 128;

const FREESECT = 0xffff_ffff;
const ENDOFCHAIN = 0xffff_fffe;
const FATSECT = 0xffff_fffd;

const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export interface StreamSpec {
  /** Entry name. Nested storages are out of scope here — the tests do not need them. */
  name: string;
  data: Uint8Array;
}

/** UTF-16LE encode a string into a byte array. */
export function utf16le(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[i * 2] = c & 0xff;
    out[i * 2 + 1] = c >> 8;
  }
  return out;
}

/** UTF-16LE with a leading byte-order mark, as the RVT authoring application writes `BasicFileInfo`. */
export function utf16leBom(text: string): Uint8Array {
  const body = utf16le(text);
  const out = new Uint8Array(body.length + 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  out.set(body, 2);
  return out;
}

export function buildCfb(streams: StreamSpec[]): Uint8Array {
  // Streams below the cutoff live in the mini stream; the rest get their own
  // sector chains. A zero-length stream gets no allocation at all, which is what
  // the format requires and a case worth covering.
  const isMini = (s: StreamSpec) => s.data.length > 0 && s.data.length < MINI_CUTOFF;

  // --- the mini stream, and the mini FAT that indexes it ---
  const miniChunks: Uint8Array[] = [];
  const miniStart = new Map<string, number>();
  const miniFat: number[] = [];
  let miniSectorCount = 0;

  for (const s of streams) {
    if (!isMini(s)) continue;
    const need = Math.ceil(s.data.length / MINI_SECTOR);
    miniStart.set(s.name, miniSectorCount);
    for (let i = 0; i < need; i++) {
      miniFat.push(i === need - 1 ? ENDOFCHAIN : miniSectorCount + i + 1);
    }
    const padded = new Uint8Array(need * MINI_SECTOR);
    padded.set(s.data);
    miniChunks.push(padded);
    miniSectorCount += need;
  }

  const miniStreamBytes = concat(miniChunks);

  // --- sector allocation ---
  // Fixed positions for the three bookkeeping sectors keeps the header trivial.
  const FAT_SECTOR = 0;
  const DIR_SECTOR = 1;
  const MINIFAT_SECTOR = 2;
  let next = 3;

  const miniStreamSectorCount = Math.ceil(miniStreamBytes.length / SECTOR);
  const miniStreamStart = miniStreamSectorCount > 0 ? next : ENDOFCHAIN;
  next += miniStreamSectorCount;

  const bigStart = new Map<string, number>();
  const bigSectorCount = new Map<string, number>();
  for (const s of streams) {
    if (isMini(s) || s.data.length === 0) continue;
    const need = Math.ceil(s.data.length / SECTOR);
    bigStart.set(s.name, next);
    bigSectorCount.set(s.name, need);
    next += need;
  }

  const totalSectors = next;
  if (totalSectors > SECTOR / 4) {
    throw new Error(`fixture too large: ${totalSectors} sectors needs more than one FAT sector`);
  }

  // --- the FAT ---
  const fat = new Array<number>(SECTOR / 4).fill(FREESECT);
  fat[FAT_SECTOR] = FATSECT;
  fat[DIR_SECTOR] = ENDOFCHAIN;
  fat[MINIFAT_SECTOR] = ENDOFCHAIN;
  chainInto(fat, miniStreamStart, miniStreamSectorCount);
  for (const [name, start] of bigStart) chainInto(fat, start, bigSectorCount.get(name)!);

  // --- the directory ---
  // Entry 0 is the root; the streams follow and are chained right-sibling to
  // right-sibling, with the root's child pointing at the first.
  const entries: Uint8Array[] = [];
  entries.push(
    dirEntry({
      name: "Root Entry",
      type: 5,
      left: ENDOFCHAIN,
      right: ENDOFCHAIN,
      child: streams.length ? 1 : ENDOFCHAIN,
      start: miniStreamStart,
      size: miniStreamBytes.length,
    }),
  );

  streams.forEach((s, i) => {
    const start =
      s.data.length === 0 ? ENDOFCHAIN : isMini(s) ? miniStart.get(s.name)! : bigStart.get(s.name)!;
    entries.push(
      dirEntry({
        name: s.name,
        type: 2,
        left: ENDOFCHAIN,
        right: i + 2 <= streams.length ? i + 2 : ENDOFCHAIN,
        child: ENDOFCHAIN,
        start,
        size: s.data.length,
      }),
    );
  });

  const dirBytes = new Uint8Array(Math.ceil((entries.length * DIR_ENTRY) / SECTOR) * SECTOR);
  entries.forEach((e, i) => dirBytes.set(e, i * DIR_ENTRY));
  if (dirBytes.length > SECTOR) {
    throw new Error("fixture too large: the directory needs more than one sector");
  }

  // --- assemble ---
  const file = new Uint8Array(SECTOR * (totalSectors + 1));
  const view = new DataView(file.buffer);

  file.set(CFB_MAGIC, 0);
  view.setUint16(0x18, 0x003e, true); // minor version
  view.setUint16(0x1a, 3, true); // major version
  view.setUint16(0x1c, 0xfffe, true); // little-endian marker
  view.setUint16(0x1e, 9, true); // sector shift → 512
  view.setUint16(0x20, 6, true); // mini sector shift → 64
  view.setUint32(0x2c, 1, true); // one FAT sector
  view.setUint32(0x30, DIR_SECTOR, true);
  view.setUint32(0x38, MINI_CUTOFF, true);
  view.setUint32(0x3c, MINIFAT_SECTOR, true);
  view.setUint32(0x40, 1, true); // one mini FAT sector
  view.setUint32(0x44, ENDOFCHAIN, true); // no DIFAT sectors
  view.setUint32(0x48, 0, true);
  // DIFAT: entry 0 names the FAT sector, the rest are free.
  for (let i = 0; i < 109; i++) view.setUint32(0x4c + i * 4, i === 0 ? FAT_SECTOR : FREESECT, true);

  const at = (sector: number) => (sector + 1) * SECTOR;

  for (let i = 0; i < fat.length; i++) view.setUint32(at(FAT_SECTOR) + i * 4, fat[i], true);
  file.set(dirBytes, at(DIR_SECTOR));
  for (let i = 0; i < SECTOR / 4; i++) {
    view.setUint32(at(MINIFAT_SECTOR) + i * 4, miniFat[i] ?? FREESECT, true);
  }
  if (miniStreamSectorCount > 0) file.set(miniStreamBytes, at(miniStreamStart));
  for (const s of streams) {
    if (isMini(s) || s.data.length === 0) continue;
    file.set(s.data, at(bigStart.get(s.name)!));
  }

  return file;
}

function chainInto(fat: number[], start: number, count: number): void {
  if (count <= 0 || start === ENDOFCHAIN) return;
  for (let i = 0; i < count; i++) {
    fat[start + i] = i === count - 1 ? ENDOFCHAIN : start + i + 1;
  }
}

function dirEntry(spec: {
  name: string;
  type: number;
  left: number;
  right: number;
  child: number;
  start: number;
  size: number;
}): Uint8Array {
  const out = new Uint8Array(DIR_ENTRY);
  const view = new DataView(out.buffer);
  const name = utf16le(spec.name);
  if (name.length > 62) throw new Error(`fixture name too long: ${spec.name}`);
  out.set(name, 0);
  view.setUint16(0x40, name.length + 2, true); // includes the NUL terminator
  out[0x42] = spec.type;
  out[0x43] = 1; // black
  view.setUint32(0x44, spec.left, true);
  view.setUint32(0x48, spec.right, true);
  view.setUint32(0x4c, spec.child, true);
  view.setUint32(0x74, spec.start, true);
  view.setUint32(0x78, spec.size, true);
  view.setUint32(0x7c, 0, true); // high half of the 64-bit size
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
