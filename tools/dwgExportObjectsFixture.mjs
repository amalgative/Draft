/**
 * Rebuild `draft-fixtures/dwg-export-objects-real.json` — every real DWG object of
 * the ten types `src/io/dwgObjectWriters.ts` writes and `src/io/convert/` does
 * not, plus a sample of LINEs for the entity FRAME.
 *
 *     node tools/dwgExportObjectsFixture.mjs
 *
 * ⚠ Like `dwgTableFixture.mjs`, this needs `~/Dev/Test files/CAD/` and the gate
 * never runs it.
 *
 * ## ⚠⚠ THE WALK IS A SECOND IMPLEMENTATION, ON PURPOSE
 *
 * The container walk, the §4.7 decompression, the §23 object map and the §20.2
 * frame below are **copied verbatim from `tools/dwgTableFixture.mjs`**, which
 * copied them from `tools/dwgObjectFixture.mjs`. That is the point: a generator
 * that imported `dwg.ts` could only ever confirm the reader against itself, and
 * the copy is what makes a disagreement break the fixture instead of hiding.
 *
 * ## WHAT IS IN IT
 *
 * | type | why |
 * |---|---|
 * | `0x2a` DICTIONARY | the Named Object Dictionary and everything under it |
 * | `0x3c`/`0x3e`/`0x40`/`0x42`/`0x44` | the five control objects `writeDwgTableControl` refuses |
 * | `0x43` APPID | the record whose field list is two bits narrower than §20.4.66 |
 * | `0x50` ACDBPLACEHOLDER | the object with no fields of its own |
 * | `0x04` BLOCK / `0x05` ENDBLK | the pair that brackets every block definition |
 * | `0x13` LINE | **not for its geometry** — for `dwgAssembleEntity`'s frame |
 *
 * ⛔ Capped per file and per type, by COUNT and by SIZE, so the committed file
 * stays small. What was left out is written into the fixture so the test can say
 * what it did not see.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, extractPath, realName } from "../src/testing/privateRoot.ts";

const DIR = corpusPath();

/**
 * Six drawings, three versions, and one of them a template rather than a drawing.
 *
 * ⛔⛔ **`STL RECT TUBE.dwg` IS HERE FOR ONE FIELD.** Its DIMSTYLE CONTROL is the
 * only one in the 21-drawing corpus whose undocumented trailing-handle count is
 * **1** rather than 4. Without it the fixture would show a constant and the test
 * would be unable to tell "measured and varying" from "always four" — and a
 * writer that hardcoded 4 would pass.
 */
const FILES = [
  "basement.dwg",
  realName("6200-004 GUEST ROOM.dwg"),
  "Amalagtive_template.dwt",
  "blocks/AMALGATIVE_Arrow.dwg",
  "blocks/STL RECT TUBE.dwg",
  "title blocks/X-TBLK-24x36.dwg",
];

/** §20.3's codes for the types this fixture carries. */
const TYPES = {
  0x04: "BLOCK",
  0x05: "ENDBLK",
  0x13: "LINE",
  0x2a: "DICTIONARY",
  0x3c: "VIEW_CONTROL",
  0x3e: "UCS_CONTROL",
  0x40: "VPORT_CONTROL",
  0x42: "APPID_CONTROL",
  0x43: "APPID",
  0x44: "DIMSTYLE_CONTROL",
  0x50: "PLACEHOLDER",
};

/** ⛔ Per file and per type. The control objects are one each and never hit it. */
const PER_KIND_MAX = { DICTIONARY: 30, LINE: 30, BLOCK: 12, ENDBLK: 12, APPID: 12, PLACEHOLDER: 6 };

/** ⛔ By size alone. A huge DICTIONARY is a long entry list, which is repetition. */
const MAX_BYTES = 2048;

const keystream = (n) => {
  const out = new Uint8Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
    out[i] = (seed >>> 0x10) & 0xff;
  }
  return out;
};

/** §4.7. ⚠ Byte-for-byte `dwgObjectFixture.mjs`'s, which is checked against `dwg.ts`. */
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
  const info = inflate(b.subarray(sm.address + 20, sm.address + 20 + b.readUInt32LE(sm.address + 8)), b.readUInt32LE(sm.address + 4));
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
      list.push({ number: info.readUInt32LE(j), size: info.readUInt32LE(j + 4), offset: Number(info.readBigUInt64LE(j + 8)) });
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
  return { assemble };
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
  let at = 0;
  for (;;) {
    const size = (h[at] << 8) | h[at + 1];
    if (size === 2) {
      if (at + 4 !== h.length) throw new Error(`the map terminated at ${at} of ${h.length}, not at the end`);
      return rows;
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
 * §20.2's `MS` size and §2.12's type, read straight off an object's first bits.
 *
 * ⚠ Only these two. The fixture's job is to say WHERE each object starts and
 * ends and WHAT it is; deciding what its fields mean is the writer's and the
 * test's, and a generator that decoded them would be a third reader.
 */
function frame(bytes) {
  let bit = 0;
  const take = (n) => {
    let v = 0;
    for (let k = 0; k < n; k++) { v = (v << 1) | ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1); bit++; }
    return v >>> 0;
  };
  const ms = () => { let v = 0, sh = 0; for (;;) { const sv = take(8) | (take(8) << 8); v += (sv & 0x7fff) * 2 ** sh; if (!(sv & 0x8000)) return v; sh += 15; } };
  const mcRead = () => { let v = 0, sh = 0; for (;;) { const x = take(8); v += (x & 0x7f) * 2 ** sh; if (!(x & 0x80)) return v; sh += 7; } };
  const size = ms();
  mcRead();
  // ⛔⛔ **The origin is HERE — after the `MC` and BEFORE the type.** §20.2's
  // `MS` counts from this bit, and the type is inside the count. Measuring the
  // length from after the type instead makes every object two bytes too long,
  // which reads as a correct object with two spare bytes and puts the CRC two
  // bytes past where the test looks for it.
  const afterMc = bit;
  const pair = take(2);
  const type = pair === 0 ? take(8) : pair === 1 ? take(8) + 0x1f0 : take(8) | (take(8) << 8);
  return { type, length: afterMc / 8 + size };
}

/**
 * One DXF table, keyed by its group-2 name.
 *
 * ⚠ Only the FIRST occurrence of each group code inside a record is kept, which
 * is right for every field used here and would be wrong for an LTYPE's repeated
 * dash groups. The dash COUNT (group 73) is a single field and is enough.
 */

const files = [];
for (const name of FILES) {
  const b = readFileSync(DIR + name);
  const { assemble } = open(b);
  const objects = assemble("AcDb:AcDbObjects");
  const rows = objectMap(assemble("AcDb:Handles"));

  const items = [];
  const blobs = [];
  const seen = {};
  const dropped = {};
  let at = 0;
  for (const row of rows) {
    const { type, length } = frame(objects.subarray(row.offset, row.offset + 16));
    const kind = TYPES[type];
    if (kind === undefined) continue;
    seen[kind] = (seen[kind] ?? 0) + 1;
    const cap = PER_KIND_MAX[kind] ?? Infinity;
    if (items.filter((i) => i.kind === kind).length >= cap || length > MAX_BYTES) {
      dropped[kind] = (dropped[kind] ?? 0) + 1;
      continue;
    }
    // ⚠ `length + 2` — the object AND §20.2's two CRC bytes, so the test can
    // check the CRC as well as the body.
    blobs.push(objects.subarray(row.offset, row.offset + length + 2));
    items.push({ handle: row.handle, kind, at, length });
    at += length + 2;
  }

  files.push({
    file: name,
    version: b.subarray(0, 6).toString("latin1"),
    sha256: createHash("sha256").update(b).digest("hex"),
    /** ⚠ How many of each type the drawing HAS, against how many are carried. */
    seen,
    dropped,
    /**
     * ⚠⚠ The four bytes `AcDb:AcDbObjects` opens with, before the first object.
     * Identical in 21 of 21 drawings and named by nothing in the specification.
     */
    prologue: [...objects.subarray(0, 4)],
    firstOffset: Math.min(...rows.map((r) => r.offset)),
    items,
    blob: Buffer.concat(blobs).toString("base64"),
  });
}

writeFileSync(extractPath("dwg-export-objects-real.json"), `${JSON.stringify(files)}\n`);
console.log(
  files
    .map((f) => `${f.file} ${f.version}: ${f.items.length} objects, ${Object.entries(f.seen).map(([k, n]) => `${k} ${n}`).join(", ")}`)
    .join("\n"),
);
