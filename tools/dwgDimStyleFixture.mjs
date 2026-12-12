/**
 * Rebuild `draft-fixtures/dwg-dimstyles-real.json` — **every** DIMSTYLE record in the
 * twenty-one drawings under `~/Dev/Test files/CAD/` (94 of them), as whole
 * objects with their CRCs, and the DIMSTYLE records of the three DXF twins.
 *
 *     node tools/dwgDimStyleFixture.mjs
 *
 * ⚠ Needs the corpus; the gate never runs it. `src/io/dwgDimStyle.test.ts`
 * reads what it writes.
 *
 * ## ⚠⚠ THE WALK IS A SECOND IMPLEMENTATION, ON PURPOSE
 *
 * The container walk, the §4.7 decompression, the §23 object map and the §20.2
 * frame below are **copied verbatim from `tools/dwgExportObjectsFixture.mjs`**,
 * which copied them from `tools/dwgTableFixture.mjs`. A generator that imported
 * `dwg.ts` could only confirm the reader against itself. It decodes nothing
 * past the type code: deciding what the fields mean is the reader's and the
 * test's job.
 *
 * ## The twins
 *
 * `basement_v1.dxf`, `6200-004 GUEST ROOM.dxf` and `Amalagtive_template.dxf`
 * are the reference application's own DXF of three of the drawings. Their
 * DIMSTYLE records carry each style's variables by DXF group code — **only the
 * ones that differ from its defaults**, which is what makes the `Standard`
 * record, whose twin lists nothing but its name and text style, the statement
 * of those defaults. Every group of every record is kept, keyed by the record's
 * handle (group 105).
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, extractPath, realName } from "../src/testing/privateRoot.ts";

const DIR = corpusPath();

/** Every `.dwg`/`.dwt` under the corpus, by path relative to it — matched by extension, not listed. */
const FILES = (() => {
  const out = [];
  const walk = (rel) => {
    for (const n of readdirSync(DIR + rel)) {
      const p = rel + n;
      if (statSync(DIR + p).isDirectory()) walk(`${p}/`);
      else if (/\.dw[gt]$/i.test(n)) out.push(p);
    }
  };
  walk("");
  return out.sort();
})();

/** The DXF twins, by the drawing they are the twin of. */
const TWINS = {
  "basement.dwg": "basement_v1.dxf",
  [realName("6200-004 GUEST ROOM.dwg")]: realName("6200-004 GUEST ROOM.dxf"),
  "Amalagtive_template.dwt": "Amalagtive_template.dxf",
};

/** §20.3's code for a DIMSTYLE record. */
const DIMSTYLE = 0x45;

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
 * ⚠ Groups from the record's `AcDbDimStyleTableRecord` marker to the next
 * `0`, EED (1000 and up) excluded. The handle is group 105 — a DIMSTYLE's own
 * handle code, where every other table record uses 5.
 */
function twinDimStyles(text) {
  const lines = text.split(/\r?\n/);
  const out = {};
  for (let i = 0; i + 1 < lines.length; i += 2) {
    if (lines[i].trim() !== "0" || lines[i + 1].trim() !== "DIMSTYLE") continue;
    let handle = null;
    const groups = {};
    let inRecord = false;
    for (let j = i + 2; j + 1 < lines.length; j += 2) {
      const code = Number(lines[j].trim());
      const value = lines[j + 1].trim();
      if (code === 0) break;
      if (code === 105) handle = value.toLowerCase();
      if (code === 100 && value === "AcDbDimStyleTableRecord") { inRecord = true; continue; }
      if (!inRecord || code >= 1000) continue;
      groups[code] = value;
    }
    if (handle !== null) out[handle] = groups;
  }
  return out;
}

const files = [];
let total = 0;
for (const name of FILES) {
  const b = readFileSync(DIR + name);
  const { assemble } = open(b);
  const objects = assemble("AcDb:AcDbObjects");
  const rows = objectMap(assemble("AcDb:Handles"));
  const items = [];
  const blobs = [];
  let at = 0;
  for (const row of rows) {
    const { type, length } = frame(objects.subarray(row.offset, row.offset + 16));
    if (type !== DIMSTYLE) continue;
    // ⚠ `length + 2` — the object AND §20.2's two CRC bytes.
    blobs.push(objects.subarray(row.offset, row.offset + length + 2));
    items.push({ handle: row.handle, at, length });
    at += length + 2;
  }
  total += items.length;
  const twin = TWINS[name] ?? null;
  files.push({
    file: name,
    version: b.subarray(0, 6).toString("latin1"),
    sha256: createHash("sha256").update(b).digest("hex"),
    items,
    blob: Buffer.concat(blobs).toString("base64"),
    twin,
    twinDimStyles: twin ? twinDimStyles(readFileSync(DIR + twin, "latin1")) : null,
  });
}

writeFileSync(
  extractPath("dwg-dimstyles-real.json"),
  `${JSON.stringify({
    note:
      "EVERY DIMSTYLE record from the twenty-one .dwg/.dwt files under ~/Dev/Test files/CAD/, as whole objects " +
      "with their CRCs, and the DIMSTYLE records of the three DXF twins by handle and group code. " +
      "Rebuilt by tools/dwgDimStyleFixture.mjs; read by src/io/dwgDimStyle.test.ts.",
    total,
    files,
  })}\n`,
);
console.log(`${total} DIMSTYLE records in ${files.length} drawings`);
for (const f of files) {
  console.log(`${f.file} ${f.version}: ${f.items.length}${f.twin ? `, twin ${Object.keys(f.twinDimStyles).length}` : ""}`);
}
