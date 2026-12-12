/**
 * Rebuild `draft-fixtures/dwg-tables-real.json` — every SYMBOL TABLE object of five
 * real drawings, with the DXF twin's own account of the same tables.
 *
 *     node tools/dwgTableFixture.mjs
 *
 * ⚠ Like `dwgObjectFixture.mjs`, this is one of the few things that needs
 * `~/Dev/Test files/CAD/`, and the gate never runs it.
 *
 * ⚠⚠ **The container walk, the §4.7 decompression and the §23 map below are the
 * SECOND implementation, copied from `dwgObjectFixture.mjs` rather than
 * imported from `dwg.ts`.** A generator that used the reader could only ever
 * confirm the reader against itself; this way a disagreement breaks the fixture
 * and somebody finds out.
 *
 * ## ⚠⚠ WHAT THIS FIXTURE IS A SUBSET OF, SAID PLAINLY
 *
 * The layouts in `dwgTableObjects.ts` were measured against **all 21 drawings
 * in the corpus — 1,470 table objects** — by a scratchpad probe using this
 * exact walk. **This file carries five of those drawings and 1,194 of those
 * objects**, which is what a committed regression guard can afford:
 *
 * | drawing | version | why it is here |
 * |---|---|---|
 * | `basement.dwg` | AC1032 | DXF twin; 108 layers with real colours and flags |
 * | `6200-004 GUEST ROOM.dwg` | AC1024 | **the only R2010** — the version-gated bits |
 * | `Amalagtive_template.dwt` | AC1032 | a template rather than a drawing |
 * | `blocks/AMALGATIVE DETAIL layers.dwg` | AC1027 | 72 layers on the third version |
 * | `title blocks/X-TBLK-24x36.dwg` | AC1027 | 4 styles where most files have 3 |
 *
 * ⛔ **One exclusion, by size and nothing else: a BLOCK_HEADER over
 * `BLOCK_HEADER_MAX_BYTES` is left out.** 24 of the 263 in these five files are,
 * and they are large for one reason — a long run of owned-entity handles, which
 * is repetition rather than shape. Every other table object of every one of the
 * five is here. The count that was dropped is written into the fixture so the
 * test can say what it did not see.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, extractPath, realName } from "../src/testing/privateRoot.ts";

const DIR = corpusPath();

/**
 * ⚠ The twin is the INDEPENDENT side of the oracle: the layer names, colours,
 * linetype names and font names below come out of a text file the reference
 * application wrote in a different format, so neither side of the comparison
 * can be tuned into agreeing with the other.
 */
const FILES = [
  { dwg: "basement.dwg", dxf: "basement_v1.dxf" },
  { dwg: realName("6200-004 GUEST ROOM.dwg"), dxf: realName("6200-004 GUEST ROOM.dxf") },
  { dwg: "Amalagtive_template.dwt", dxf: "Amalagtive_template.dxf" },
  { dwg: "blocks/AMALGATIVE DETAIL layers.dwg", dxf: null },
  { dwg: "title blocks/X-TBLK-24x36.dwg", dxf: null },
];

/** ⛔ See the header — the one exclusion, and it is by size alone. */
const BLOCK_HEADER_MAX_BYTES = 2560;

/** §20.3's type codes for the eight table objects. ⚠ 0x36 and 0x37 are not tables. */
const TYPES = {
  0x30: "BLOCK_CONTROL",
  0x31: "BLOCK_HEADER",
  0x32: "LAYER_CONTROL",
  0x33: "LAYER",
  0x34: "STYLE_CONTROL",
  0x35: "STYLE",
  0x38: "LTYPE_CONTROL",
  0x39: "LTYPE",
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
function dxfTable(text, record, keep) {
  const raw = text.split("\n").map((l) => l.replace(/\r$/, ""));
  /**
   * ⛔⛔ **THE CODE IS TRIMMED AND THE VALUE IS NOT, AND THAT IS NOT FUSSINESS.**
   * DXF pads its group codes with leading spaces and writes its values
   * verbatim. `6200-004 GUEST ROOM.dxf` carries a linetype whose description
   * BEGINS with a space — `" Ex 6\"Water Line …"` — and a `trim()` over both
   * halves silently deletes it, at which point the DWG and the twin disagree
   * about a string neither of them got wrong. ⚠ `dwgObjectFixture.mjs` trims
   * both; it reads no descriptions, so nothing there has met this yet.
   */
  const lines = raw.map((l) => l.trim());
  const out = {};
  for (let i = 0; i + 1 < lines.length; i += 2) {
    if (lines[i] !== "0" || lines[i + 1] !== record) continue;
    const v = {};
    for (let j = i + 2; j + 1 < lines.length && lines[j] !== "0"; j += 2) {
      if (!(lines[j] in v)) v[lines[j]] = raw[j + 1];
    }
    if (v["2"] === undefined) continue;
    // ⚠ Named group codes only. Keeping every code triples the fixture and
    // most of what it would carry — handles, owner pointers, subclass markers
    // — is DXF's own bookkeeping rather than the table's content.
    const trimmed = {};
    for (const code of keep) if (code in v) trimmed[code] = v[code];
    out[v["2"]] = trimmed;
  }
  return out;
}

const files = [];
for (const entry of FILES) {
  const b = readFileSync(DIR + entry.dwg);
  const { assemble } = open(b);
  const objects = assemble("AcDb:AcDbObjects");
  const rows = objectMap(assemble("AcDb:Handles"));

  const items = [];
  const blobs = [];
  let at = 0;
  let droppedBlockHeaders = 0;
  let tableObjects = 0;
  for (const row of rows) {
    const { type, length } = frame(objects.subarray(row.offset, row.offset + 16));
    const kind = TYPES[type];
    if (kind === undefined) continue;
    tableObjects++;
    if (kind === "BLOCK_HEADER" && length > BLOCK_HEADER_MAX_BYTES) { droppedBlockHeaders++; continue; }
    // ⚠ `length + 2` — the object's own bytes AND §20.2's two CRC bytes, so the
    // test can check the CRC as well as the body.
    blobs.push(objects.subarray(row.offset, row.offset + length + 2));
    items.push({ handle: row.handle, kind, at, length });
    at += length + 2;
  }

  const twin = entry.dxf === null ? null : readFileSync(DIR + entry.dxf, "latin1");
  files.push({
    file: entry.dwg,
    version: b.subarray(0, 6).toString("latin1"),
    sha256: createHash("sha256").update(b).digest("hex"),
    twin: entry.dxf,
    tableObjects,
    droppedBlockHeaders,
    items,
    blob: Buffer.concat(blobs).toString("base64"),
    /** ⚠ The independent side. Absent for the two drawings with no twin. */
    twinTables:
      twin === null
        ? null
        : {
            layers: dxfTable(twin, "LAYER", ["6", "62", "70", "290", "370"]),
            ltypes: dxfTable(twin, "LTYPE", ["3", "40", "72", "73"]),
            styles: dxfTable(twin, "STYLE", ["3", "4", "40", "41", "42", "50", "70", "71"]),
            blocks: dxfTable(twin, "BLOCK_RECORD", ["70"]),
          },
  });
}

writeFileSync(extractPath("dwg-tables-real.json"), `${JSON.stringify(files)}\n`);
console.log(
  files
    .map(
      (f) =>
        `${f.file} ${f.version}: ${f.items.length} of ${f.tableObjects} table objects (${f.droppedBlockHeaders} oversized block headers left out)`,
    )
    .join("\n"),
);
