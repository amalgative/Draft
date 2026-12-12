/**
 * Rebuild `draft-fixtures/dwg-objects-real.json` — the OBJECT MAP and, for the one
 * drawing that has a DXF twin, every object's preamble.
 *
 *     node tools/dwgObjectFixture.mjs
 *
 * ⚠ Like `dwgHeaderFixture.mjs`, this is the only thing that needs
 * `~/Dev/Test files/CAD/`, and the gate never runs it.
 *
 * ⚠⚠ **Everything here is implemented a SECOND time — the container walk, the
 * §4.7 decompression, the multi-page assembly, the §23 map, the §2 bit codes.**
 * A generator that imported `dwg.ts` could only ever confirm the reader against
 * itself; this way a disagreement breaks the fixture and someone finds out.
 *
 * ## ⚠⚠ THE FIXTURES ARE NOT GATED BY THE TESTS THAT USE THEM
 *
 * **Measured, not suspected.** `objectBytes` below truncated every object by
 * one or two bytes for a full day — it added the declared size to the wrong
 * origin — and **the tests for LINE, ARC, LWPOLYLINE and SPLINE passed
 * identically before and after the correction.** 2,290 lines, 438 arcs, 617
 * polylines and 1,769 splines, all verified against truncated objects, and all
 * correct anyway.
 *
 * ⚠ That is not reassurance, it is a **coverage statement**: those readers walk
 * FORWARD and never reach the object's end, so they are structurally incapable
 * of noticing a truncation in either direction. **Only the string stream reads
 * backwards from the end, and it is the only reason this was ever found.**
 *
 * ⚠⚠ **So if you add a forward-reading type here, its test will not tell you
 * whether the bytes it was given are the right bytes.** Add something that
 * depends on the object's true end — a string, or the handle stream — or accept
 * that the fixture is trusted rather than checked.
 *
 * ⚠⚠ **The DXF census is not read by any DWG code at all.** It is a plain
 * text scan of `basement_v1.dxf` counting `0`/name pairs, and it is the reason
 * this fixture is worth its size: the DWG's type counts have to match a number
 * that came out of a different file, in a different format, by a different path.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, extractPath, realName } from "../src/testing/privateRoot.ts";

const DIR = corpusPath();
const FILES = ["basement.dwg", realName("6200-004 GUEST ROOM.dwg"), "Amalagtive_template.dwt"];

/**
 * ⚠⚠ **ALL THREE HAVE DXF TWINS, and this list is THREE files where the corpus
 * is TWENTY-ONE.** The note that stood at `TWIN` called `basement.dwg` *"the one
 * drawing with a twin"*. It is not: `6200-004 GUEST ROOM.dxf` and
 * `Amalagtive_template.dxf` sit beside their originals in the same directory.
 *
 * ⛔⛔ **"THE CORPUS CANNOT ANSWER IT" AND "THE THREE FILES ANYONE EXTRACTED
 * CANNOT ANSWER IT" ARE DIFFERENT SENTENCES**, and this record has already cost
 * a day on that distinction — the layer plot flag was declared unattributable
 * because the extract captured DXF groups 70 and 62 and not 290, while the
 * corpus held 3 and 14 counterexamples the whole time. The other eighteen
 * drawings (`blocks/`, `title blocks/`) have never been opened by anything here.
 *
 * ## ⚠ What `Amalagtive_template` CAN and CANNOT answer — measured 2026-09-10
 *
 * It was promoted to a twin and then deliberately NOT wired into the layer flag
 * sweep, because measuring it first showed it would add nothing:
 *
 * | question | what it holds |
 * |---|---|
 * | frozen | **0** of 78 layers |
 * | locked | **0** |
 * | `on` | **0** off — no negative group 62 |
 * | plot | 3 non-plotting — corroborates, does not extend |
 * | lineweight mapping | group 370 is `-3` on all 78, like both others |
 * | drawing-local linetypes | **0** |
 *
 * ⚠ It is **AC1032, the same version as `basement.dwg`**, so it adds no version
 * coverage either. *It distinguishes nothing that `basement.dwg` does not
 * already distinguish* — cheap corroboration of two things already settled, and
 * not a new instrument. Written down so the next session does not spend an
 * afternoon discovering that.
 *
 * ⛔ **The three open questions still need a FILE, and none of these is it:**
 * a layer switched OFF with its DXF twin (for §20.4.54's `on`, still hardcoded
 * true); a drawing with real per-layer lineweights (for `dwgLineweightMm`'s
 * table); and an AC1018 or AC1021 — the corpus has AC1024 ×1, AC1027 ×18,
 * AC1032 ×2 and neither of those two versions at all.
 *
 * ## ⛔⛔ ALL 21 HAVE NOW BEEN WALKED, AND THE ANSWER CAME OUT OF THE OTHER 18
 *
 * **2026-09-10, Draft PM.** This walk was copied into a scratchpad probe and
 * pointed at every `.dwg`/`.dwt` under the corpus recursively: **21 files walk
 * cleanly, 0 failures, 848 LAYER objects decoded.** That settled `on` — bit 2
 * is clear on all 848 and not one layer carries a negated colour — and it is
 * recorded at the field in `dwg.ts`, not here.
 *
 * ⚠⚠ **EIGHTEEN OF THEM ARE AC1027, A VERSION WITH NO FIXTURE ANYWHERE IN THIS
 * REPOSITORY, and the reader handled every one without complaint.** That is
 * free corroboration nobody had taken: `dwgIsR2013Plus`'s boundary was measured
 * on 2 AC1027 files and 18 more agree with it.
 *
 * ⚠ Kept as a note rather than turned into a fixture: adding 18 files' object
 * maps here would multiply this fixture's size for a version whose behaviour
 * two files already pin. **What the note buys is the sentence "the reader has
 * met 21 files", which nothing else in the repository can say.**
 */
const TWIN = { dwg: "basement.dwg", dxf: "basement_v1.dxf" };
/** Enough for MS + MC + OT under any encoding those three use. */
const PREAMBLE = 12;

const keystream = (n) => {
  const out = new Uint8Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
    out[i] = (seed >>> 0x10) & 0xff;
  }
  return out;
};

/**
 * §4.7. ⚠ Byte-for-byte the implementation in `dwgHeaderFixture.mjs`, which was
 * written independently of `dwg.ts` and is checked against it by that fixture.
 */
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
 * ⚠⚠ Every LINE in the DXF, by handle, with its endpoints. **This is the twin's
 * side of the geometry oracle** — group codes 5, 10/20/30 and 11/21/31, read
 * straight out of the text with no DWG code anywhere near it.
 */
function dxfEntities(text, name) {
  const lines = text.split("\n").map((l) => l.trim());
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    if (lines[i] !== "0" || lines[i + 1] !== name) continue;
    const first = {};
    const repeated = [];
    for (let j = i + 2; j + 1 < lines.length && lines[j] !== "0"; j += 2) {
      repeated.push([lines[j], lines[j + 1]]);
      if (!(lines[j] in first)) first[lines[j]] = lines[j + 1];
    }
    out.push({ first, repeated });
  }
  return out;
}

function dxfLines(text) {
  const lines = text.split("\n").map((l) => l.trim());
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    if (lines[i] !== "0" || lines[i + 1] !== "LINE") continue;
    const v = {};
    for (let j = i + 2; j + 1 < lines.length && lines[j] !== "0"; j += 2) {
      if (!(lines[j] in v)) v[lines[j]] = lines[j + 1];
    }
    out.push({
      handle: parseInt(v["5"], 16),
      start: [+(v["10"] ?? 0), +(v["20"] ?? 0), +(v["30"] ?? 0)],
      end: [+(v["11"] ?? 0), +(v["21"] ?? 0), +(v["31"] ?? 0)],
    });
  }
  return out;
}

/** Every `0`/name pair in the DXF's ENTITIES and BLOCKS sections. */
function dxfCensus(text) {
  const lines = text.split("\n").map((l) => l.trim());
  const counts = {};
  let section = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const [code, value] = [lines[i], lines[i + 1]];
    if (code === "2" && lines[i - 1] === "SECTION") section = value;
    if (code !== "0") continue;
    if (value === "ENDSEC") { section = null; continue; }
    if (section !== "ENTITIES" && section !== "BLOCKS") continue;
    if (value === "SECTION" || value === "BLOCK" || value === "ENDBLK") continue;
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

const out = FILES.map((name) => {
  const b = readFileSync(DIR + name);
  const { assemble, sections } = open(b);
  const handles = assemble("AcDb:Handles");
  const objects = assemble("AcDb:AcDbObjects");
  const rows = objectMap(handles);
  const isTwin = name === TWIN.dwg;
  return {
    name,
    version: b.subarray(0, 6).toString("latin1"),
    sha256: createHash("sha256").update(b).digest("hex"),
    /** ⚠ The ASSEMBLED handles section — real bytes, so the reader runs on real input. */
    handles: handles.toString("base64"),
    objectsLength: sections.get("AcDb:AcDbObjects").size,
    /** Counted by the walk above, which shares no code with `dwg.ts`. */
    rows: rows.length,
    firstRows: rows.slice(0, 8),
    lastRow: rows[rows.length - 1],
    maxOffset: rows.reduce((m, r) => Math.max(m, r.offset), 0),
    /**
     * ⚠⚠ Twin only: the first 12 bytes at every object, in map order, so a test
     * can read every object's size and type WITHOUT the 2.7 MB objects section.
     */
    preambles: isTwin
      ? Buffer.concat(rows.map((r) => objects.subarray(r.offset, r.offset + PREAMBLE))).toString("base64")
      : null,
    preambleBytes: isTwin ? PREAMBLE : null,
    twin: isTwin ? { file: TWIN.dxf, census: dxfCensus(readFileSync(DIR + TWIN.dxf, "latin1")) } : null,
    /** ⚠ Kept aside for the geometry fixture below, not written to this one. */
    _objects: isTwin ? objects : null,
    _rows: isTwin ? rows : null,
  };
});

/**
 * ⚠⚠ The GEOMETRY fixture: every LINE object's own bytes, and the endpoints its
 * DXF twin records for the same handle.
 *
 * ⚠ The bytes are the whole object, so the test decodes real geometry rather
 * than checking a recorded answer — and the expectation comes out of a different
 * file in a different format. **Neither side can be tuned into agreeing with the
 * other.**
 */
/** The object type alone, read independently of `dwg.ts`. */
function splineHeadType(bytes) {
  let bit = 0;
  const take = (n) => { let v = 0; for (let k = 0; k < n; k++) { v = (v << 1) | ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1); bit++; } return v >>> 0; };
  for (;;) { const sv = take(8) | (take(8) << 8); if (!(sv & 0x8000)) break; }
  while (take(8) & 0x80);
  const pair = take(2);
  if (pair === 0) return take(8);
  if (pair === 1) return take(8) + 0x1f0;
  const a = take(8), b = take(8);
  return (a | (b << 8)) & 0xffff;
}

/**
 * ⚠ A SECOND, independent read of just enough of a SPLINE to gate the knot
 * identity: the common entity data is skipped by locating the entity-specific
 * start the same way `dwg.ts` does, but written here separately.
 */
function splineHead(bytes) {
  let bit = 0;
  const take = (n) => { let v = 0; for (let k = 0; k < n; k++) { v = (v << 1) | ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1); bit++; } return v >>> 0; };
  const rs = () => { const a = take(8), b = take(8); return ((a | (b << 8)) << 16) >> 16; };
  const rl = () => { const a = take(8), b = take(8), c = take(8), d = take(8); return (a | (b << 8) | (c << 16) | (d << 24)) | 0; };
  const bs = () => { const c = take(2); return c === 0 ? rs() : c === 1 ? take(8) : c === 2 ? 0 : 256; };
  const bl = () => { const c = take(2); return c === 0 ? rl() : c === 1 ? take(8) : 0; };
  const bd = () => { const c = take(2); if (c === 1) return 1; if (c === 2) return 0; const b8 = new Uint8Array(8); for (let k = 0; k < 8; k++) b8[k] = take(8); return new DataView(b8.buffer).getFloat64(0, true); };
  const mc = () => { let v = 0, sh = 0; for (;;) { const b = take(8); v += (b & 0x7f) * 2 ** sh; if (!(b & 0x80)) return v; sh += 7; } };
  const ms = () => { let v = 0, sh = 0; for (;;) { const sv = take(8) | (take(8) << 8); v += (sv & 0x7fff) * 2 ** sh; if (!(sv & 0x8000)) return v; sh += 15; } };
  const handle = () => { take(4); const n = take(4); for (let k = 0; k < n; k++) take(8); };
  ms(); mc();
  const pair = take(2);
  if (pair === 0) take(8); else if (pair === 1) take(8); else rs();
  handle();
  for (let n = bs(); n !== 0; n = bs()) { handle(); for (let k = 0; k < n; k++) take(8); }
  if (take(1) === 1) { let len = 0, sh = 0; const c = take(3) & 7; for (let k = 0; k < c; k++) { len += take(8) * 2 ** sh; sh += 8; } for (let k = 0; k < len; k++) take(8); }
  take(2); bl(); take(1); take(1);
  const raw = bs() & 0xffff;
  if (raw & 0x8000) bl();
  if (raw & 0x2000) bl();
  bd(); take(2); take(2); take(2); take(8); take(1); take(1); take(1);
  bs(); take(8);
  let scenario = bl();
  const flags1 = bl();
  const knotParam = bl();
  scenario = knotParam === 15 || (flags1 & 1) === 0 ? 1 : 2;
  const degree = bl();
  if (scenario === 2) return { scenario, degree, numKnots: 0, numControl: 0 };
  take(1); take(1); take(1); bd(); bd();
  return { scenario, degree, numKnots: bl(), numControl: bl() };
}

/**
 * One object's bytes.
 *
 * ⚠⚠ **The declared size is measured from after the R2010+ handle-stream-size
 * field, not after the size field itself** — so both preambles are consumed
 * before the size is added. Getting this wrong truncates every object by one or
 * two bytes, which no reader notices until one tries to find the STRING STREAM,
 * because that is the only thing that reads backwards from the object's end.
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
  // The MC handle-stream size: whole bytes, so the cursor stays byte-aligned.
  while (objects[i++] & 0x80);
  return objects.subarray(offset, i + value);
}

{
  const twinRow = out.find((r) => r.twin);
  const byHandle = new Map(twinRow._rows.map((r) => [r.handle, r.offset]));
  const wanted = dxfLines(readFileSync(DIR + TWIN.dxf, "latin1"));
  const blobs = [];
  const index = [];
  let at = 0;
  for (const line of wanted) {
    const offset = byHandle.get(line.handle);
    if (offset === undefined) throw new Error(`DXF LINE ${line.handle.toString(16)} is not in the DWG's object map`);
    const bytes = objectBytes(twinRow._objects, offset);
    blobs.push(bytes);
    index.push({ handle: line.handle, at, length: bytes.length, start: line.start, end: line.end });
    at += bytes.length;
  }
  /**
   * ⚠ ARC and LWPOLYLINE, the same way. **The DXF prints ARC angles in DEGREES
   * and the DWG stores RADIANS**, so the conversion is recorded here as the
   * twin's own numbers and done in the test, where it is visible.
   */
  const arcs = [];
  const arcBlobs = [];
  let arcAt = 0;
  for (const e of dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "ARC")) {
    const handle = parseInt(e.first["5"], 16);
    const offset = byHandle.get(handle);
    if (offset === undefined) throw new Error(`DXF ARC ${handle.toString(16)} is not in the object map`);
    const bytes = objectBytes(twinRow._objects, offset);
    arcBlobs.push(bytes);
    arcs.push({
      handle,
      at: arcAt,
      length: bytes.length,
      center: [+(e.first["10"] ?? 0), +(e.first["20"] ?? 0), +(e.first["30"] ?? 0)],
      radius: +e.first["40"],
      startDegrees: +e.first["50"],
      endDegrees: +e.first["51"],
    });
    arcAt += bytes.length;
  }

  const plines = [];
  const plineBlobs = [];
  let plineAt = 0;
  for (const e of dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "LWPOLYLINE")) {
    const handle = parseInt(e.first["5"], 16);
    const offset = byHandle.get(handle);
    if (offset === undefined) throw new Error(`DXF LWPOLYLINE ${handle.toString(16)} is not in the object map`);
    const bytes = objectBytes(twinRow._objects, offset);
    plineBlobs.push(bytes);
    // ⚠ Vertices are REPEATED group codes, so they come from the ordered list
    // rather than the first-wins map: a polyline is its 10/20 pairs in order.
    const pts = [];
    for (const [code, value] of e.repeated) {
      if (code === "10") pts.push([+value, 0]);
      else if (code === "20" && pts.length) pts[pts.length - 1][1] = +value;
    }
    plines.push({
      handle,
      at: plineAt,
      length: bytes.length,
      flag: +(e.first["70"] ?? 0),
      count: +(e.first["90"] ?? 0),
      elevation: +(e.first["38"] ?? 0),
      points: pts,
    });
    plineAt += bytes.length;
  }

  /**
   * ⚠⚠ SPLINE — and here the fixture has to be a SAMPLE, which is said out loud.
   *
   * This drawing's 1,769 splines carry about 43 control points each. Checking in
   * every object would be **2.4 MB of base64 and a quarter of a million expected
   * numbers**, so the fixture carries a stated subset: **all 16 of the scenario-2
   * splines, plus every 22nd of the other 1,753.**
   *
   * ⚠ **The selection rule is arithmetic, not judgement** — no spline was chosen
   * for passing. And the generator below asserts the knot identity on **all
   * 1,769** and refuses to write the fixture otherwise, so the full population is
   * gated at generation time even though the checked-in test covers the sample.
   */
  const splineRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "SPLINE").map((e) => {
    const control = [];
    const knots = [];
    const fit = [];
    for (const [code, value] of e.repeated) {
      if (code === "10") control.push([+value, 0, 0]);
      else if (code === "20" && control.length) control[control.length - 1][1] = +value;
      else if (code === "30" && control.length) control[control.length - 1][2] = +value;
      else if (code === "40") knots.push(+value);
      else if (code === "11") fit.push([+value, 0, 0]);
      else if (code === "21" && fit.length) fit[fit.length - 1][1] = +value;
      else if (code === "31" && fit.length) fit[fit.length - 1][2] = +value;
    }
    return { handle: parseInt(e.first["5"], 16), degree: +e.first["71"], control, knots, fit };
  });

  const splineBlobs = [];
  const splines = [];
  let splineAt = 0;
  let scenarioTwo = 0;
  let identityHeld = 0;
  let seenOne = 0;
  for (const row of splineRows) {
    const offset = byHandle.get(row.handle);
    if (offset === undefined) throw new Error(`DXF SPLINE ${row.handle.toString(16)} is not in the object map`);
    const bytes = objectBytes(twinRow._objects, offset);
    // ⚠ Read the header here too, independently, to decide the sample and to
    // gate the identity on every one of the 1,769.
    const head = splineHead(bytes);
    const twoish = head.scenario === 2;
    if (twoish) scenarioTwo++;
    if (twoish || head.numKnots === head.numControl + head.degree + 1) identityHeld++;
    else throw new Error(`SPLINE ${row.handle.toString(16)} breaks numknots = numctrl + degree + 1`);
    const take = twoish || seenOne++ % 22 === 0;
    if (!take) continue;
    splineBlobs.push(bytes);
    splines.push({ handle: row.handle, at: splineAt, length: bytes.length, degree: row.degree, control: row.control, knots: row.knots, fit: row.fit });
    splineAt += bytes.length;
  }
  /**
   * ⚠⚠ MTEXT and LAYER — the STRING STREAM's fixture.
   *
   * ⚠ The layers are here because they are what LOCATED the stream: this
   * drawing's DXF names all 96 of them, and a layer's name is the first string
   * in its object. **A string read from the wrong offset still produces text**,
   * so the locator needed strings whose value was known in advance.
   */
  const layerRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "LAYER")
    .filter((e) => e.first["5"] && e.first["2"])
    .map((e) => ({ handle: parseInt(e.first["5"], 16), name: e.first["2"] }));
  const layerBlobs = [];
  const layers = [];
  let layerAt = 0;
  for (const row of layerRows) {
    const offset = byHandle.get(row.handle);
    if (offset === undefined) continue;
    const bytes = objectBytes(twinRow._objects, offset);
    layerBlobs.push(bytes);
    layers.push({ handle: row.handle, at: layerAt, length: bytes.length, name: row.name });
    layerAt += bytes.length;
  }

  const mtextRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "MTEXT").map((e) => {
    // ⚠ DXF splits MTEXT into 250-character `3` groups with the tail in `1`.
    let text = "";
    for (const [code, value] of e.repeated) if (code === "3" || code === "1") text += value;
    return {
      handle: parseInt(e.first["5"], 16),
      text,
      insertion: [+(e.first["10"] ?? 0), +(e.first["20"] ?? 0), +(e.first["30"] ?? 0)],
      height: +(e.first["40"] ?? 0),
      attachment: +(e.first["71"] ?? 0),
      drawingDirection: +(e.first["72"] ?? 0),
    };
  });
  const mtextBlobs = [];
  const mtexts = [];
  let mtextAt = 0;
  for (const row of mtextRows) {
    const offset = byHandle.get(row.handle);
    if (offset === undefined) throw new Error(`DXF MTEXT ${row.handle.toString(16)} is not in the object map`);
    const bytes = objectBytes(twinRow._objects, offset);
    mtextBlobs.push(bytes);
    mtexts.push({ ...row, at: mtextAt, length: bytes.length });
    mtextAt += bytes.length;
  }
  /**
   * ⚠⚠ BLOCKS — INSERT, the BLOCK HEADERs they point at, and their attributes.
   *
   * ⚠ The block headers are here because **an INSERT without its referent is a
   * transform with no meaning**: the chain that has to work is INSERT -> handle
   * stream -> BLOCK HEADER -> that object's string stream -> the block's name,
   * which the DXF also records. Three streams and two objects for one string.
   */
  const insertRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "INSERT").map((e) => ({
    handle: parseInt(e.first["5"], 16),
    blockName: e.first["2"] ?? "",
    insertion: [+(e.first["10"] ?? 0), +(e.first["20"] ?? 0), +(e.first["30"] ?? 0)],
    scale: [+(e.first["41"] ?? 1), +(e.first["42"] ?? 1), +(e.first["43"] ?? 1)],
    rotationDegrees: +(e.first["50"] ?? 0),
    hasAttributes: +(e.first["66"] ?? 0) === 1,
  }));
  const insertBlobs = [];
  const inserts = [];
  let insertAt = 0;
  const headerBlobs = [];
  const headers = {};
  let headerAt = 0;
  for (const row of insertRows) {
    const offset = byHandle.get(row.handle);
    if (offset === undefined) throw new Error(`DXF INSERT ${row.handle.toString(16)} is not in the object map`);
    const bytes = objectBytes(twinRow._objects, offset);
    insertBlobs.push(bytes);
    inserts.push({ ...row, at: insertAt, length: bytes.length });
    insertAt += bytes.length;
  }
  // Every BLOCK HEADER in the drawing, so a wrong handle lands on a real object
  // rather than on nothing — a miss has to be a WRONG name, not a missing one.
  for (const row of twinRow._rows) {
    const bytes = objectBytes(twinRow._objects, row.offset);
    // type 0x31 = BLOCK HEADER, read from the preamble the same way as above.
    if (splineHeadType(bytes) !== 0x31) continue;
    headers[row.handle] = { at: headerAt, length: bytes.length };
    headerBlobs.push(bytes);
    headerAt += bytes.length;
  }

  const attrRows = [];
  for (const name of ["ATTRIB", "ATTDEF"]) {
    for (const e of dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), name)) {
      attrRows.push({
        handle: parseInt(e.first["5"], 16),
        kind: name,
        value: e.first["1"] ?? "",
        tag: e.first["2"] ?? "",
        prompt: e.first["3"] ?? "",
        insertion: [+(e.first["10"] ?? 0), +(e.first["20"] ?? 0)],
        height: +(e.first["40"] ?? 0),
        rotationDegrees: +(e.first["50"] ?? 0),
        flags: +(e.first["70"] ?? 0),
      });
    }
  }
  const attrBlobs = [];
  const attributes = [];
  let attrAt = 0;
  for (const row of attrRows) {
    const offset = byHandle.get(row.handle);
    if (offset === undefined) throw new Error(`DXF ${row.kind} ${row.handle.toString(16)} is not in the object map`);
    const bytes = objectBytes(twinRow._objects, offset);
    attrBlobs.push(bytes);
    attributes.push({ ...row, at: attrAt, length: bytes.length });
    attrAt += bytes.length;
  }
  /**
   * ⚠ VERTEX, POLYLINE and SEQEND — the three classes that are PARTS of other
   * records, and the reason a record count and an entity count cannot agree.
   */
  const vertexRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "VERTEX").map((e) => ({
    handle: parseInt(e.first["5"], 16),
    point: [+(e.first["10"] ?? 0), +(e.first["20"] ?? 0), +(e.first["30"] ?? 0)],
    startWidth: +(e.first["40"] ?? 0),
    endWidth: +(e.first["41"] ?? 0),
    bulge: +(e.first["42"] ?? 0),
    flags: +(e.first["70"] ?? 0),
  }));
  const polyRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "POLYLINE").map((e) => ({
    handle: parseInt(e.first["5"], 16),
    flags: +(e.first["70"] ?? 0),
    curveType: +(e.first["75"] ?? 0),
    startWidth: +(e.first["40"] ?? 0),
    endWidth: +(e.first["41"] ?? 0),
    elevation: +(e.first["30"] ?? 0),
  }));
  const pack = (rows) => {
    const blobs = [];
    const out = [];
    let cursor = 0;
    for (const row of rows) {
      const offset = byHandle.get(row.handle);
      if (offset === undefined) throw new Error(`${row.handle.toString(16)} is not in the object map`);
      const bytes = objectBytes(twinRow._objects, offset);
      blobs.push(bytes);
      out.push({ ...row, at: cursor, length: bytes.length });
      cursor += bytes.length;
    }
    return { objects: Buffer.concat(blobs).toString("base64"), rows: out };
  };
  const vertexPack = pack(vertexRows);
  const polyPack = pack(polyRows);
  // ⚠ Every SEQEND handle in the drawing, so the accounting below is checkable:
  // 45 SEQENDs = one per POLYLINE plus one per INSERT that owns attributes.
  const seqends = twinRow._rows
    .filter((r) => splineHeadType(objectBytes(twinRow._objects, r.offset)) === 0x06)
    .map((r) => r.handle);
  /**
   * ⚠ The small types, each a short prescription on the common entity data.
   * `kind` is carried so the test knows which fields the DXF record even has —
   * a SOLID has four corners and no radius, an ELLIPSE has a ratio and no
   * thickness, and comparing the absent ones would compare zero to zero.
   */
  const simpleRows = [];
  for (const kind of ["CIRCLE", "POINT", "SOLID", "ELLIPSE", "RAY", "XLINE"]) {
    for (const e of dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), kind)) {
      simpleRows.push({ handle: parseInt(e.first["5"], 16), kind, groups: e.first });
    }
  }
  const simplePack = pack(simpleRows);
  writeFileSync(
    extractPath("dwg-simple-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, objects: simplePack.objects, entities: simplePack.rows })}\n`,
  );
  console.log(`simple: ${simplePack.rows.length}`);

  /**
   * ⚠⚠ THE IMPORT FIXTURE: the 104 MODEL-SPACE lines, every layer name by
   * handle, and what Draft's DXF importer produces for the same 104.
   *
   * ⚠ A three-megabyte drawing cannot be checked in, so the standing test
   * covers the SEAM — object bytes to a Draft entity — and not the container.
   * The container is covered by `dwgPageMap.test.ts` on real bytes.
   */
  const layerHandles = {};
  for (const row of twinRow._rows) {
    const bytes = objectBytes(twinRow._objects, row.offset);
    if (splineHeadType(bytes) !== 0x33) continue;
    layerHandles[row.handle] = bytes.toString("base64");
  }
  const modelLineRows = [];
  for (const row of twinRow._rows) {
    const bytes = objectBytes(twinRow._objects, row.offset);
    if (splineHeadType(bytes) !== 0x13) continue;
    modelLineRows.push({ handle: row.handle, offset: row.offset });
  }
  const blockObjects = {};
  for (const row of twinRow._rows) {
    const bytes = objectBytes(twinRow._objects, row.offset);
    if (splineHeadType(bytes) !== 0x31) continue;
    blockObjects[row.handle] = bytes.toString("base64");
  }
  /**
   * ⚠ The DXF's BLOCKS section, per definition: how many LINE records each one
   * holds. **Named blocks are comparable by name; anonymous ones are not** —
   * the DXF's `*U18` numbering is the reference application's invention at
   * export time and the DWG calls all of them `*U`. So the anonymous ones are
   * carried as a multiset of counts, which is the strongest claim that survives
   * the naming.
   */
  const blockCensus = {};
  {
    const text = readFileSync(DIR + TWIN.dxf, "latin1").split("\n").map((l) => l.trim());
    let current = null;
    for (let i = 0; i + 1 < text.length; i += 2) {
      if (text[i] !== "0") continue;
      if (text[i + 1] === "BLOCK") {
        for (let j = i + 2; j + 1 < text.length && text[j] !== "0"; j += 2) {
          if (text[j] === "2") { current = text[j + 1]; blockCensus[current] ??= 0; break; }
        }
      } else if (text[i + 1] === "ENDBLK") current = null;
      else if (current !== null && text[i + 1] === "LINE") blockCensus[current]++;
    }
  }

  const linePack = pack(modelLineRows.map((r) => ({ handle: r.handle })));
  /**
   * ⚠⚠ The expectation is a PLAIN TEXT SCAN of the DXF's ENTITIES section, not
   * Draft's DXF importer. **The importer is an implementation with its own
   * defects**, and if the two disagree the DXF path is not automatically right —
   * so the oracle is the file, the way it has been all day.
   */
  const dxfText = readFileSync(DIR + TWIN.dxf, "latin1").split("\n").map((l) => l.trim());
  const expected = [];
  let section = null;
  for (let i = 0; i + 1 < dxfText.length; i += 2) {
    if (dxfText[i] === "2" && dxfText[i - 1] === "SECTION") section = dxfText[i + 1];
    if (dxfText[i] !== "0") continue;
    if (dxfText[i + 1] === "ENDSEC") { section = null; continue; }
    if (section !== "ENTITIES" || dxfText[i + 1] !== "LINE") continue;
    const g = {};
    for (let j = i + 2; j + 1 < dxfText.length && dxfText[j] !== "0"; j += 2) if (!(dxfText[j] in g)) g[dxfText[j]] = dxfText[j + 1];
    expected.push({ handle: parseInt(g["5"], 16), a: [+g["10"], +g["20"]], b: [+g["11"], +g["21"]], layer: g["8"] });
  }
  writeFileSync(
    extractPath("dwg-import-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, layerObjects: layerHandles, lineObjects: linePack.objects, lines: linePack.rows, expected, blockObjects, blockCensus })}\n`,
  );
  console.log(`import: ${linePack.rows.length} lines, ${Object.keys(layerHandles).length} layer objects, ${expected.length} expected model-space lines, ${Object.keys(blockObjects).length} block headers, ${Object.keys(blockCensus).length} DXF blocks`);

  /**
   * ⚠ HATCH, with the twin's own boundary points. **A HATCH's group 10 is the
   * ELEVATION point first, then boundary vertices, then SEED points** — so the
   * expectation is built by walking the record's structure (91 starts the
   * boundaries, 98 starts the seeds) rather than by collecting every 10.
   * Collecting them all gives a first point of (0,0) on every hatch.
   */
  /** ⚠ Every LAYER object, plus the twin's own group-70 flags for each name. */
  const allLayerRows = [];
  for (const row of twinRow._rows) {
    const bytes = objectBytes(twinRow._objects, row.offset);
    if (splineHeadType(bytes) !== 0x33) continue;
    allLayerRows.push({ handle: row.handle });
  }
  const layerPack2 = pack(allLayerRows);
  const dxfLayerFlags = {};
  for (const e of dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "LAYER")) {
    // ⚠⚠ **GROUP 290 IS THE PLOT FLAG, and it was never captured** — which is
    // why `plotting` was written off as unattributable. The claim in the reader
    // read "every layer in both twins is on and plotting"; the twins say
    // otherwise. **basement has three non-plotting layers and GUEST ROOM has
    // fourteen** — DEFPOINTS, -NPLT, -XLINES and their xref-qualified forms,
    // which is ordinary drafting practice rather than an exotic case.
    // *The corpus could distinguish all along; this extract could not.*
    // ⚠ Absent means 1: group 290 is written only when false.
    if (e.first["2"])
      dxfLayerFlags[e.first["2"]] = {
        flags: +(e.first["70"] ?? 0),
        color: +(e.first["62"] ?? 0),
        plot: +(e.first["290"] ?? 1),
        lw: +(e.first["370"] ?? -3), // ⚠ hundredths of a mm; -3 = ByLayer/default
      };
  }
  writeFileSync(
    extractPath("dwg-layers-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, objects: layerPack2.objects, layers: layerPack2.rows, twinFlags: dxfLayerFlags })}\n`,
  );
  console.log(`layers: ${layerPack2.rows.length} objects, ${Object.keys(dxfLayerFlags).length} in the DXF table`);

  const hatchRows = [];
  for (const e of dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "HATCH")) {
    const points = [];
    let started = false;
    let inSeeds = false;
    for (const [code, value] of e.repeated) {
      if (code === "91") { started = true; continue; }
      if (code === "98") { inSeeds = true; continue; }
      if (!started || inSeeds) continue;
      if (code === "10") points.push([+value, 0]);
      else if (code === "20" && points.length) points[points.length - 1][1] = +value;
    }
    hatchRows.push({
      handle: parseInt(e.first["5"], 16),
      name: e.first["2"] ?? "",
      solid: +(e.first["70"] ?? 0) === 1,
      paths: +(e.first["91"] ?? 0),
      points,
    });
  }
  const hatchPack = pack(hatchRows);
  writeFileSync(
    extractPath("dwg-hatches-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, objects: hatchPack.objects, hatches: hatchPack.rows })}\n`,
  );
  console.log(`hatches: ${hatchPack.rows.length}`);

  const viewportRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "VIEWPORT").map((e) => ({
    handle: parseInt(e.first["5"], 16),
    center: [+(e.first["10"] ?? 0), +(e.first["20"] ?? 0), +(e.first["30"] ?? 0)],
    width: +(e.first["40"] ?? 0),
    height: +(e.first["41"] ?? 0),
    viewCenter: [+(e.first["12"] ?? 0), +(e.first["22"] ?? 0)],
    viewHeight: +(e.first["45"] ?? 0),
  }));
  const leaderRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "LEADER").map((e) => {
    const points = [];
    for (const [code, value] of e.repeated) {
      if (code === "10") points.push([+value, 0, 0]);
      else if (code === "20" && points.length) points[points.length - 1][1] = +value;
      else if (code === "30" && points.length) points[points.length - 1][2] = +value;
    }
    return { handle: parseInt(e.first["5"], 16), points, pathType: +(e.first["72"] ?? 0), annotationType: +(e.first["73"] ?? 0) };
  });
  const viewportPack = pack(viewportRows);
  const leaderPack = pack(leaderRows);
  writeFileSync(
    extractPath("dwg-viewports-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, viewportObjects: viewportPack.objects, viewports: viewportPack.rows, leaderObjects: leaderPack.objects, leaders: leaderPack.rows })}\n`,
  );
  console.log(`viewports: ${viewportPack.rows.length}, leaders: ${leaderPack.rows.length}`);

  const dimRows = dxfEntities(readFileSync(DIR + TWIN.dxf, "latin1"), "DIMENSION").map((e) => ({
    handle: parseInt(e.first["5"], 16),
    definition: [+(e.first["10"] ?? 0), +(e.first["20"] ?? 0), +(e.first["30"] ?? 0)],
    first: [+(e.first["13"] ?? 0), +(e.first["23"] ?? 0), +(e.first["33"] ?? 0)],
    second: [+(e.first["14"] ?? 0), +(e.first["24"] ?? 0), +(e.first["34"] ?? 0)],
    textMidpoint: [+(e.first["11"] ?? 0), +(e.first["21"] ?? 0)],
    measurement: +(e.first["42"] ?? 0),
    attachment: +(e.first["71"] ?? 0),
    userText: e.first["1"] ?? "",
    rotationDegrees: +(e.first["50"] ?? 0),
  }));
  const dimPack = pack(dimRows);
  writeFileSync(
    extractPath("dwg-dimensions-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, objects: dimPack.objects, dimensions: dimPack.rows })}\n`,
  );
  console.log(`dimensions: ${dimPack.rows.length}`);

  writeFileSync(
    extractPath("dwg-vertices-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, vertexObjects: vertexPack.objects, vertices: vertexPack.rows, polylineObjects: polyPack.objects, polylines: polyPack.rows, seqends })}\n`,
  );
  console.log(`vertices: ${vertexPack.rows.length}, polylines: ${polyPack.rows.length}, seqends: ${seqends.length}`);

  writeFileSync(
    extractPath("dwg-blocks-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, insertObjects: Buffer.concat(insertBlobs).toString("base64"), inserts, headerObjects: Buffer.concat(headerBlobs).toString("base64"), headers, attributeObjects: Buffer.concat(attrBlobs).toString("base64"), attributes })}\n`,
  );
  console.log(`blocks: ${inserts.length} inserts, ${Object.keys(headers).length} block headers, ${attributes.length} attributes`);

  writeFileSync(
    extractPath("dwg-strings-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, layerObjects: Buffer.concat(layerBlobs).toString("base64"), layers, mtextObjects: Buffer.concat(mtextBlobs).toString("base64"), mtexts })}\n`,
  );
  console.log(`strings: ${layers.length} layers, ${mtexts.length} mtexts`);

  writeFileSync(
    extractPath("dwg-splines-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, population: splineRows.length, scenarioTwo, identityHeld, objects: Buffer.concat(splineBlobs).toString("base64"), splines })}\n`,
  );
  console.log(`splines: ${splineRows.length} in the drawing, ${splines.length} in the fixture, identity held on ${identityHeld}`);

  writeFileSync(
    extractPath("dwg-arcs-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, objects: Buffer.concat(arcBlobs).toString("base64"), arcs })}\n`,
  );
  writeFileSync(
    extractPath("dwg-polylines-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, objects: Buffer.concat(plineBlobs).toString("base64"), polylines: plines })}\n`,
  );
  console.log(`arcs: ${arcs.length}, polylines: ${plines.length}`);

  writeFileSync(
    extractPath("dwg-lines-real.json"),
    `${JSON.stringify({ file: TWIN.dwg, twin: TWIN.dxf, version: twinRow.version, objects: Buffer.concat(blobs).toString("base64"), lines: index })}\n`,
  );
  console.log(`lines: ${index.length}, ${at} bytes of object`);
}

for (const r of out) { delete r._objects; delete r._rows; }
/**
 * ⚠⚠ THE R2010 REGRESSION FIXTURE.
 *
 * `6200-004 GUEST ROOM.dwg` is `AC1024`, and it is the only R2010 drawing to
 * hand. §20.4.1's version bit was caught here by the internal oracle alone —
 * §20.1's rule that an object's data stream ends one bit before its handle
 * stream — because this file had no DXF twin at the time.
 *
 * ⚠ A handful of LINEs is enough for THAT bit: it is in the COMMON entity data,
 * so every type inherits it and one type witnesses it.
 *
 * ⚠⚠ **IT HAS A TWIN NOW** — one was exported — **and the LINEs were not
 * enough for the SECOND version defect.** §20.4.4's attribute type byte is
 * R2018+, was read on R2010, and nulled every ATTRIB and ATTDEF in this file:
 * 81 definitions and **272 attribute values across 52 block references**, which
 * is every title block field in the drawing. **Nothing in the line fixture
 * could see it**, because the bug is in a type the fixture did not contain and
 * the loss rode on block references whose own count never changed.
 *
 * So the fixture now carries ATTRIBs and ATTDEFs as well, with the tags and
 * values the twin states.
 */
{
  const b = readFileSync(DIR + realName("6200-004 GUEST ROOM.dwg"));
  const { assemble } = open(b);
  const objects = assemble("AcDb:AcDbObjects");
  const rows = objectMap(assemble("AcDb:Handles"));
  const blobs = [];
  const index = [];
  let cursor = 0;
  for (const row of rows) {
    const bytes = objectBytes(objects, row.offset);
    if (splineHeadType(bytes) !== 0x13) continue;
    blobs.push(bytes);
    index.push({ handle: row.handle, at: cursor, length: bytes.length });
    cursor += bytes.length;
    if (index.length >= 40) break;
  }
  /**
   * ⚠ ATTRIBs and ATTDEFs from the same file, with what the twin says they
   * hold. **Ordered by handle on both sides and matched by POSITION**, because a
   * DXF ATTRIB carries no handle this generator can align on — §1.2's per-handle
   * rule is met on the DWG side and the DXF side is a multiset comparison.
   */
  const attrBlobs = [];
  const attrs = [];
  let attrAt = 0;
  for (const row of rows) {
    const bytes = objectBytes(objects, row.offset);
    const type = splineHeadType(bytes);
    if (type !== 0x02 && type !== 0x03) continue;
    attrBlobs.push(bytes);
    attrs.push({ handle: row.handle, at: attrAt, length: bytes.length, type });
    attrAt += bytes.length;
  }
  /**
   * ⚠⚠ **LAYERS FROM THE R2010 FILE — the second witness, and it is the whole
   * point of adding it.** `basement.dwg` is AC1032 and had 96 layers with three
   * non-plotting; this drawing has 553 with FOURTEEN. A bit attributed on one
   * file is a sample. It also carries group 370, so the lineweight field's mask
   * can be checked against a twin that states it rather than inferred.
   */
  const layerBlobs = [];
  const layerIdx = [];
  let layerAt = 0;
  for (const row of rows) {
    const bytes = objectBytes(objects, row.offset);
    if (splineHeadType(bytes) !== 0x33) continue;
    layerBlobs.push(bytes);
    layerIdx.push({ handle: row.handle, at: layerAt, length: bytes.length });
    layerAt += bytes.length;
  }
  const twinText = readFileSync(DIR + realName("6200-004 GUEST ROOM.dxf"), "latin1");
  const r2010LayerFlags = {};
  for (const e2 of dxfEntities(twinText, "LAYER")) {
    if (e2.first["2"])
      r2010LayerFlags[e2.first["2"]] = {
        flags: +(e2.first["70"] ?? 0),
        color: +(e2.first["62"] ?? 0),
        plot: +(e2.first["290"] ?? 1),
        lw: +(e2.first["370"] ?? -3),
      };
  }
  const twinTags = (name) =>
    dxfEntities(twinText, name)
      .map((e) => ({ tag: e.first["2"] ?? "", value: e.first["1"] ?? "" }))
      .sort((x, y) => (x.tag + x.value).localeCompare(y.tag + y.value));

  writeFileSync(
    extractPath("dwg-r2010-real.json"),
    `${JSON.stringify({ file: realName("6200-004 GUEST ROOM.dwg"), twin: realName("6200-004 GUEST ROOM.dxf"), version: b.subarray(0, 6).toString("latin1"), objects: Buffer.concat(blobs).toString("base64"), lines: index, attributeObjects: Buffer.concat(attrBlobs).toString("base64"), attributes: attrs, twinAttribs: twinTags("ATTRIB"), twinAttdefs: twinTags("ATTDEF"), layerObjects: Buffer.concat(layerBlobs).toString("base64"), layers: layerIdx, twinLayers: r2010LayerFlags })}\n`,
  );
  console.log(`r2010: ${index.length} LINEs, ${attrs.length} ATTRIB/ATTDEF, ${layerIdx.length} LAYERs (${Object.keys(r2010LayerFlags).length} in the twin) from an AC1024 drawing`);
}

/**
 * ⚠⚠ THE CLASS LIST FIXTURE — §5.8's `AcDb:Classes` section, whole.
 *
 * All three drawings, because this is the section that decides what every
 * object type code at or above 500 MEANS, and two of today's three worst
 * defects were version-dependent reads that one witness could not have caught.
 * `AC1024` and `AC1032` are both here; there is no `AC1027` in the corpus and
 * the fixture says so by not containing one.
 *
 * ⚠ The whole section rather than a window: the names live at the far end of
 * it, after every record's fixed fields, so a truncated section cannot be read
 * at all. ~87 KB each, which is a quarter of `dwg-polylines-real.json`.
 *
 * ⚠ The expected counts come from the DXF twins where a twin exists, so the
 * class NUMBERS can be checked against object counts rather than only against
 * themselves.
 */
{
  const rows = [];
  for (const name of ["basement.dwg", realName("6200-004 GUEST ROOM.dwg"), "Amalagtive_template.dwt"]) {
    const b = readFileSync(DIR + name);
    const { assemble } = open(b);
    const classes = assemble("AcDb:Classes");
    const objects = assemble("AcDb:AcDbObjects");
    const map = objectMap(assemble("AcDb:Handles"));
    // How many objects of each type the OBJECT MAP holds, so a resolved class
    // number can be checked against the drawing rather than against itself.
    const census = {};
    for (const row of map) {
      const bytes = objectBytes(objects, row.offset);
      const t = splineHeadType(bytes);
      if (t >= 500) census[t] = (census[t] ?? 0) + 1;
    }
    rows.push({
      file: name,
      version: b.subarray(0, 6).toString("latin1"),
      section: classes.toString("base64"),
      highTypeCensus: census,
    });
  }
  writeFileSync(extractPath("dwg-classes-real.json"), `${JSON.stringify(rows)}\n`);
  console.log(
    `classes: ${rows.map((r) => `${r.file} ${r.version} ${r.section.length}b64`).join(", ")}`,
  );
}

/**
 * ⚠⚠ THE LAYOUT FIXTURE — §20.4.84's sheets, with what the DXF twin says.
 *
 * Every one of the real drawings has a twin, so this is a FIELD-BY-FIELD oracle
 * rather than a total to match: a name, a paper size in millimetres and a tab
 * order per sheet, all three of which a wrong read gets wrong differently.
 *
 * ⚠ The block base points ride along for the same reason. `readDwgBlockHeader`
 * was missing §20.1's R2013+ object bit and nothing measured it against the
 * twin — `docs/formats/DWG_READER.md` recorded "all 127 base points are sane" and 91 of them
 * were, which is what a plausibility check buys you.
 */
{
  const rows = [];
  for (const [name, twin] of [
    ["basement.dwg", "basement_v1.dxf"],
    [realName("6200-004 GUEST ROOM.dwg"), realName("6200-004 GUEST ROOM.dxf")],
    ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
  ]) {
    const b = readFileSync(DIR + name);
    const { assemble } = open(b);
    const objects = assemble("AcDb:AcDbObjects");
    const map = objectMap(assemble("AcDb:Handles"));
    const blobs = [];
    const index = [];
    let at = 0;
    for (const row of map) {
      const bytes = objectBytes(objects, row.offset);
      if (splineHeadType(bytes) !== 0x52) continue;
      blobs.push(bytes);
      index.push({ handle: row.handle, at, length: bytes.length });
      at += bytes.length;
    }
    /**
     * ⚠ What the twin states, per SHEET — parsed from whole `LAYOUT` records.
     *
     * ⚠⚠ A first pass keyed on the `AcDbPlotSettings` marker and returned 20
     * sheets for a drawing with 3: the other 17 are NAMED PAGE SETUPS, which
     * carry the same subclass and no tab order. **A marker that appears in two
     * kinds of record is not a selector**, and the count was the only thing that
     * said so.
     *
     * ⚠ The layout's NAME is group 1 of `AcDbLayout`; group 1 of
     * `AcDbPlotSettings` is the PAGE SETUP name and is empty in these files.
     * Both are strings, and taking the wrong one gives every sheet the name "".
     */
    const text = readFileSync(DIR + twin, "latin1");
    const lines = text.split("\n").map((l) => l.trim());
    const sheets = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      if (lines[i] !== "0" || lines[i + 1] !== "LAYOUT") continue;
      let sub = "";
      const plot = {};
      const lay = {};
      for (let j = i + 2; j + 1 < lines.length && lines[j] !== "0"; j += 2) {
        if (lines[j] === "100") {
          sub = lines[j + 1];
          continue;
        }
        const into = sub === "AcDbLayout" ? lay : plot;
        if (!(lines[j] in into)) into[lines[j]] = lines[j + 1];
      }
      sheets.push({
        /**
         * ⚠ `AcDbLayout`'s OWN limits, groups 10/11 — the sheet size in the
         * drawing's units, which is the field the DWG side is compared against.
         * Comparing the same field in both files is §1.1: the millimetre pair
         * would need a conversion applied to one side and not the other.
         */
        limMinX: lay["10"] === undefined ? null : Number(lay["10"]),
        limMinY: lay["20"] === undefined ? null : Number(lay["20"]),
        limMaxX: lay["11"] === undefined ? null : Number(lay["11"]),
        limMaxY: lay["21"] === undefined ? null : Number(lay["21"]),
        name: lay["1"] ?? "",
        paperWidth: plot["44"] === undefined ? null : Number(plot["44"]),
        paperHeight: plot["45"] === undefined ? null : Number(plot["45"]),
        paperSize: plot["4"] ?? "",
        styleSheet: plot["7"] ?? "",
        tabOrder: lay["71"] === undefined ? null : Number(lay["71"]),
        flags: lay["70"] === undefined ? null : Number(lay["70"]),
      });
    }
    /**
     * ⚠⚠ §20.4.51's BLOCK CONTROL, and every SPACE block header by handle.
     *
     * A drawing with two sheets holds two block headers named `*Paper_Space`,
     * byte for byte, with no suffix — `*Paper_Space0` is the reference
     * application's invention at DXF-export time. **So the name cannot say
     * which one §20.4.1's entmode 1 means**, and BLOCK CONTROL's last two
     * handles can.
     */
    let control = "";
    const headerBlobs = [];
    const headerIndex = [];
    let hAt = 0;
    for (const row of map) {
      const bytes = objectBytes(objects, row.offset);
      const t = splineHeadType(bytes);
      if (t === 0x30 && !control) control = bytes.toString("base64");
      if (t !== 0x31) continue;
      /**
       * ⚠ Every block header, and their NAMES are not extracted here. This
       * generator reimplements the container deliberately so that a
       * generator/reader disagreement breaks the fixture — but a name needs
       * `readDwgBlockHeader`'s string stream, and hand-copying that would be a
       * THIRD implementation of a shipped one. §1.1's second clause: before
       * reimplementing anything, grep for an export. The test names them.
       */
      headerBlobs.push(bytes);
      headerIndex.push({ handle: row.handle, at: hAt, length: bytes.length });
      hAt += bytes.length;
    }
    rows.push({
      file: name,
      twin,
      version: b.subarray(0, 6).toString("latin1"),
      objects: Buffer.concat(blobs).toString("base64"),
      layouts: index,
      twinSheets: sheets,
      blockControl: control,
      blockHeaders: Buffer.concat(headerBlobs).toString("base64"),
      blockHeaderIndex: headerIndex,
    });
  }
  writeFileSync(extractPath("dwg-layouts-real.json"), `${JSON.stringify(rows)}\n`);
  console.log(
    `layouts: ${rows.map((r) => `${r.file} ${r.layouts.length} objects / ${r.twinSheets.length} twin sheets`).join(", ")}`,
  );
}

writeFileSync(extractPath("dwg-objects-real.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(out.map((r) => `${r.name}: ${r.rows} rows, max offset ${r.maxOffset}/${r.objectsLength}`).join("\n"));
