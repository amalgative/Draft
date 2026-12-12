/**
 * Rebuild `draft-fixtures/dwg-object-crc-real.json` — the two CRCs a DWG writer has to
 * produce and Draft had never computed: the **per-object** CRC of §20.1/§20.2,
 * and the **section** CRC of §23's object map.
 *
 *     node tools/dwgObjectCrcFixture.mjs
 *
 * ⚠ Like `dwgObjectFixture.mjs`, this is one of the few things that needs
 * `~/Dev/Test files/CAD/`, and the gate never runs it. The fixture it writes is
 * what the suite reads, so `npm test` is green on a machine without the files.
 *
 * ## ⚠⚠ THE CONTAINER WALK HERE IS A SECOND IMPLEMENTATION, ON PURPOSE
 *
 * The §4.7 decompression, the page map, the section map and the §23 object map
 * below are copied from `dwgObjectFixture.mjs`, which was itself written without
 * reference to `dwg.ts`. A generator that imported the reader could only confirm
 * the reader against itself; this way a disagreement breaks the fixture and
 * someone finds out.
 *
 * ## ⛔ WHAT THE FIXTURE CARRIES, AND WHY EACH PART IS THERE
 *
 * | part | selection | why |
 * |---|---|---|
 * | `handles` | the WHOLE `AcDb:Handles` section, all three files | the map CRC's range is pinned by the SHORT sections; a sample would drop them |
 * | `objects` | an arithmetic sample — see `SELECTION` | 38,004 objects are 13.7 MB; the whole corpus is verified here, at generation time |
 *
 * ⚠⚠ **The object sample is a sample and the map sections are not**, and that
 * asymmetry is deliberate. Measured while deriving this: the range
 * `[section start + 1, section end)` reproduces **61 of 67** map CRCs under a
 * folded seed, and the six it misses are the three two-byte terminators and the
 * three short final sections. A fixture holding only full-length sections would
 * have left a wrong range scoring 100%.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, extractPath, realName } from "../src/testing/privateRoot.ts";

const DIR = corpusPath();
const FILES = ["basement.dwg", realName("6200-004 GUEST ROOM.dwg"), "Amalagtive_template.dwt"];
const OUT = extractPath("dwg-object-crc-real.json");

/**
 * ⚠ **Arithmetic, not judgement** — no object was chosen for passing.
 *
 * The stride is a prime so it cannot lock onto any period in the map order. The
 * two extra rules exist because a stride alone would almost certainly miss the
 * only structural variant that pins the CRC's starting byte: **four objects in
 * 38,004 carry an MS size field longer than one short**, and they are the whole
 * evidence that the CRC starts at the size field rather than after it.
 */
const SELECTION = {
  /**
   * ⚠ 149 rather than something smaller for a measured reason: the four long-MS
   * objects below are **52,847, 52,847, 52,847 and 52,737 bytes** — 281 KB of
   * base64 on their own — because an MS needs a second short only past 32,768.
   * They are not negotiable, so the stride pays for them.
   */
  stride: 149,
  alsoEveryLongMs: true,
  alsoShortest: true,
  /** ⚠ The true longest object is 52,847 bytes; checking it in would be 70 KB of
   *  base64 for a length that pins nothing — a table-driven CRC-16 has no
   *  accumulator that a long input can overflow. The whole corpus, up to that
   *  52,847-byte object, is verified below at generation time instead. */
  alsoLongestUnder: 8192,
};

const keystream = (n) => {
  const out = new Uint8Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
    out[i] = (seed >>> 0x10) & 0xff;
  }
  return out;
};

/** §4.7, written independently of `dwg.ts` — byte for byte `dwgObjectFixture.mjs`'s. */
function inflate(src, dstLen) {
  const out = Buffer.alloc(dstLen);
  let n = 0, i = 0;
  const litLen = () => {
    const b = src[i];
    if (b & 0xf0) return 0;
    i++;
    if (b !== 0) return b + 3;
    let t = 0x0f;
    for (;;) { const x = src[i++]; if (x !== 0) return t + x + 3; t += 0xff; }
  };
  const longOff = () => {
    const b = src[i++];
    if (b !== 0) return b;
    let t = 0xff;
    for (;;) { const x = src[i++]; if (x !== 0) return t + x; t += 0xff; }
  };
  const two = () => { const f = src[i++], s2 = src[i++]; return [(f >> 2) | (s2 << 6), f & 3]; };
  const lits = (c) => { src.copy(out, n, i, i + c); n += c; i += c; };
  lits(litLen());
  while (i < src.length && n < dstLen) {
    const op = src[i++];
    if (op === 0x11) break;
    let cb, off, lc;
    if (op === 0x10) { cb = longOff() + 9; [off, lc] = two(); off += 0x3fff; }
    else if (op >= 0x12 && op <= 0x1f) { cb = (op & 0x0f) + 2; [off, lc] = two(); off += 0x3fff; }
    else if (op === 0x20) { cb = longOff() + 0x21; [off, lc] = two(); }
    else if (op >= 0x21 && op <= 0x3f) { cb = op - 0x1e; [off, lc] = two(); }
    else if (op >= 0x40) { cb = ((op & 0xf0) >> 4) - 1; const o2 = src[i++]; off = (o2 << 2) | ((op & 0x0c) >> 2); lc = op & 3; }
    else throw new Error(`unused opcode 0x${op.toString(16)}`);
    if (lc === 0) lc = litLen();
    const from = n - off - 1;
    for (let k = 0; k < cb; k++) out[n + k] = out[from + k];
    n += cb;
    lits(lc);
  }
  if (n !== dstLen) throw new Error(`inflate produced ${n} of ${dstLen}`);
  return out;
}

/** The container: system header, page map, section map, assembled sections. */
function open(b) {
  const key = keystream(0x6c);
  const plain = Buffer.from(Uint8Array.from(b.subarray(0x80, 0x80 + 0x6c), (x, i) => x ^ key[i]));
  if (plain.subarray(0, 11).toString("latin1") !== "AcFssFcAJMB") {
    throw new Error("system header did not decrypt — refusing to write a fixture");
  }
  const pageMapAddress = Number(plain.readBigUInt64LE(0x54)) + 0x100;
  const sectionMapId = plain.readUInt32LE(0x5c);

  const pm = inflate(
    b.subarray(pageMapAddress + 20, pageMapAddress + 20 + b.readUInt32LE(pageMapAddress + 8)),
    b.readUInt32LE(pageMapAddress + 4),
  );
  const pages = new Map();
  let address = 0x100;
  for (let i = 0; i + 8 <= pm.length; ) {
    const number = pm.readInt32LE(i);
    const size = pm.readInt32LE(i + 4);
    i += 8;
    if (number < 0) i += 16;
    pages.set(number, { address, size: Math.abs(size) });
    address += Math.abs(size);
  }

  const sm = pages.get(sectionMapId);
  const info = inflate(
    b.subarray(sm.address + 20, sm.address + 20 + b.readUInt32LE(sm.address + 8)),
    b.readUInt32LE(sm.address + 4),
  );
  const sections = new Map();
  const count = info.readUInt32LE(0);
  let j = 20;
  for (let d = 0; d < count; d++) {
    const size = Number(info.readBigUInt64LE(j));
    const pageCount = info.readUInt32LE(j + 0x08);
    const maxPageSize = info.readUInt32LE(j + 0x0c);
    const compressed = info.readUInt32LE(j + 0x14);
    const raw = info.subarray(j + 0x20, j + 0x20 + 64);
    const end = raw.indexOf(0);
    const name = raw.subarray(0, end < 0 ? 64 : end).toString("latin1");
    j += 0x20 + 64;
    const list = [];
    for (let q = 0; q < pageCount; q++) {
      list.push({
        number: info.readUInt32LE(j),
        size: info.readUInt32LE(j + 4),
        offset: Number(info.readBigUInt64LE(j + 8)),
      });
      j += 16;
    }
    sections.set(name, { size, maxPageSize, compressed, pages: list });
  }

  const assemble = (name) => {
    const s = sections.get(name);
    const out = Buffer.alloc(s.size);
    for (const page of s.pages) {
      const at = pages.get(page.number).address;
      const mask = (0x4164536b ^ at) >>> 0;
      const word = (k) => (b.readUInt32LE(at + k * 4) ^ mask) >>> 0;
      if (word(0) !== 0x4163043b) throw new Error(`${name}: page header did not decrypt at ${at}`);
      const compressedSize = word(2);
      const startOffset = word(4);
      if (startOffset !== page.offset) throw new Error(`${name}: the section map and the page disagree`);
      const payload = b.subarray(at + 32, at + 32 + compressedSize);
      const flat = s.compressed === 2 ? inflate(payload, s.maxPageSize) : payload.subarray(0, s.maxPageSize);
      flat.copy(out, startOffset, 0, Math.min(flat.length, out.length - startOffset));
    }
    return out;
  };
  return { assemble, sections };
}

/** §2.6's modular chars — unsigned, and the signed form the locations need. */
function mc(buf, at, signed) {
  let value = 0;
  let shift = 0;
  for (let k = 0; k < 8; k++) {
    const byte = buf[at++];
    if (byte & 0x80) { value += (byte & 0x7f) * 2 ** shift; shift += 7; continue; }
    if (signed && byte & 0x40) return [-(value + (byte & 0x3f) * 2 ** shift), at];
    value += (byte & (signed ? 0x3f : 0x7f)) * 2 ** shift;
    return [value, at];
  }
  return [value, at];
}

/** §23, a second time. ⚠ The totals restart at every section. */
function objectMap(h) {
  const rows = [];
  const sections = [];
  let at = 0;
  for (;;) {
    const size = (h[at] << 8) | h[at + 1];
    sections.push({ at, size, crc: (h[at + size] << 8) | h[at + size + 1] });
    if (size === 2) {
      if (at + 4 !== h.length) throw new Error(`the map terminated at ${at} of ${h.length}, not at the end`);
      return { rows, sections };
    }
    let handle = 0;
    let offset = 0;
    let i = at + 2;
    while (i < at + size) {
      let d;
      [d, i] = mc(h, i, false); handle += d;
      [d, i] = mc(h, i, true); offset += d;
      rows.push({ handle, offset });
    }
    at += size + 2;
    if (at + 2 > h.length) throw new Error("the map ran off the end without a terminator");
  }
}

/**
 * One object's bytes — the MS size, the R2010+ MC handle-stream size, and the
 * declared payload.
 *
 * ⚠⚠ **The declared size is measured from after the MC field, not after the
 * size field**, so both preambles are consumed before the size is added. This is
 * `dwgObjectFixture.mjs`'s note and it matters twice as much here: the CRC's
 * range ends exactly where this ends, so an off-by-one truncation would move the
 * CRC bytes and nothing downstream would look wrong.
 */
function objectBytes(objects, offset) {
  let value = 0;
  let shift = 0;
  let i = offset;
  for (;;) {
    const short = objects.readUInt16LE(i);
    i += 2;
    value += (short & 0x7fff) * 2 ** shift;
    if ((short & 0x8000) === 0) break;
    shift += 15;
  }
  while (objects[i++] & 0x80);
  return { bytes: objects.subarray(offset, i + value), msLen: msLength(objects, offset) };
}

function msLength(objects, offset) {
  let i = offset;
  for (;;) { const short = objects.readUInt16LE(i); i += 2; if ((short & 0x8000) === 0) return i - offset; }
}

/**
 * §2.14.1's CRC-16, table-free.
 *
 * ⚠ The table in §2.14.1 is the reflected CRC-16 with polynomial `0xA001` — its
 * second entry IS `0xC0C1` — so this loop and that table are the same function.
 * Written out rather than pasted so the generator shares no code with
 * `dwgClassesWriter.ts`'s `dwgSectionCrc`, which uses the same polynomial.
 */
function crc16(seed, bytes, from, to) {
  let crc = seed & 0xffff;
  for (let i = from; i < to; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc & 0xffff;
}

const SEED = 0xc0c1;

const out = [];
let totalObjects = 0;
let totalSections = 0;
let longest = 0;

for (const name of FILES) {
  const b = readFileSync(DIR + name);
  const { assemble, sections } = open(b);
  const handles = assemble("AcDb:Handles");
  const objects = assemble("AcDb:AcDbObjects");
  const { rows, sections: mapSections } = objectMap(handles);

  /**
   * ⛔⛔ **THE WHOLE CORPUS IS GATED HERE, not only the sample that is checked
   * in.** If either CRC is wrong for any object or any section in any file, this
   * throws and no fixture is written.
   */
  for (const s of mapSections) {
    const got = crc16(SEED, handles, s.at, s.at + s.size);
    if (got !== s.crc) {
      throw new Error(`${name}: map section at ${s.at} — computed 0x${got.toString(16)}, file has 0x${s.crc.toString(16)}`);
    }
  }
  totalSections += mapSections.length;

  const byOffset = [...rows].sort((a, b) => a.offset - b.offset);
  const all = byOffset.map((r) => {
    const { bytes, msLen } = objectBytes(objects, r.offset);
    const end = r.offset + bytes.length;
    return { handle: r.handle, offset: r.offset, msLen, bytes, crc: objects[end] | (objects[end + 1] << 8) };
  });
  for (const o of all) {
    const got = crc16(SEED, o.bytes, 0, o.bytes.length);
    if (got !== o.crc) {
      throw new Error(`${name}: object 0x${o.handle.toString(16)} — computed 0x${got.toString(16)}, file has 0x${o.crc.toString(16)}`);
    }
    longest = Math.max(longest, o.bytes.length);
  }
  totalObjects += all.length;

  // ---- the sample, by the arithmetic rule at SELECTION ----
  const picked = new Map();
  for (let i = 0; i < all.length; i += SELECTION.stride) picked.set(all[i].offset, all[i]);
  if (SELECTION.alsoEveryLongMs) for (const o of all) if (o.msLen > 2) picked.set(o.offset, o);
  if (SELECTION.alsoShortest) {
    const s = all.reduce((m, o) => (o.bytes.length < m.bytes.length ? o : m));
    picked.set(s.offset, s);
  }
  const under = all.filter((o) => o.bytes.length <= SELECTION.alsoLongestUnder);
  if (under.length > 0) {
    const l = under.reduce((m, o) => (o.bytes.length > m.bytes.length ? o : m));
    picked.set(l.offset, l);
  }
  const sample = [...picked.values()].sort((a, b) => a.offset - b.offset);

  out.push({
    name,
    version: b.subarray(0, 6).toString("latin1"),
    sha256: createHash("sha256").update(b).digest("hex"),
    /** Every object in the drawing, whether or not it is in `objects` below. */
    objectCount: all.length,
    longestObject: all.reduce((m, o) => Math.max(m, o.bytes.length), 0),
    /** ⚠ The whole `AcDb:Handles` section — every map section, none sampled. */
    handles: handles.toString("base64"),
    mapSections: mapSections.map((s) => ({ at: s.at, size: s.size, crc: s.crc })),
    objects: sample.map((o) => ({
      handle: o.handle,
      offset: o.offset,
      msLen: o.msLen,
      crc: o.crc,
      bytes: o.bytes.toString("base64"),
    })),
  });
  console.log(`${name}: ${all.length} objects (${sample.length} sampled), ${mapSections.length} map sections — all verified`);
}

writeFileSync(OUT, JSON.stringify(out, null, 0));
console.log(`verified ${totalObjects} objects and ${totalSections} map sections; longest object ${longest} bytes`);
