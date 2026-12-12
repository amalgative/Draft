/**
 * Rebuild `draft-fixtures/dwg-attributes-real.json` — the ATTRIB, ATTDEF, SEQEND,
 * ELLIPSE and SOLID fixture `src/io/convert/dwgEntityWriter5.test.ts` reads.
 *
 *     node tools/dwgAttributeFixture.mjs draft-fixtures/dwg-attributes-real.json
 *
 * **Every** record of those five types from the twenty-one drawings under
 * `~/Dev/Test files/CAD/` — 507 ATTRIB, 363 ATTDEF, 103 SEQEND, 24 SOLID and
 * 8 ELLIPSE — as whole objects, with the numbers their DXF twins record for the
 * same handles.
 *
 * ⚠⚠ The container walk, the §23 map and the §2 bit codes are implemented a
 * SECOND time here (copied from tools/dwgMTextSplineFixture.mjs, which took them
 * from tools/dwgObjectFixture.mjs, itself written independently of dwg.ts) so a
 * disagreement breaks the fixture.
 *
 * ⛔ This refuses to write the file unless every one of the 1,005 records'
 * decode lands EXACTLY on its own boundary — the start of the string stream for
 * an attribute, §20.1's data-stream end for the other three. An attribute that
 * stopped at the data-stream end would be 44 to 740 bits past its body.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, realName } from "../src/testing/privateRoot.ts";

// ── the container walk, copied verbatim from tools/dwgMTextSplineFixture.mjs ──
const keystream = (n) => {
  const out = new Uint8Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
    out[i] = (seed >>> 0x10) & 0xff;
  }
  return out;
};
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
function headType(bytes) {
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

/** ⚠ A SECOND §2 bit reader — shares nothing with `dwgBits.ts`. */
function reader(bytes) {
  let bit = 0;
  const take = (n) => { let v = 0; for (let k = 0; k < n; k++) { v = (v << 1) | ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1); bit++; } return v >>> 0; };
  const rc = () => take(8);
  const rs = () => { const a = take(8), b = take(8); return ((a | (b << 8)) << 16) >> 16; };
  const rl = () => { const a = take(8), b = take(8), c = take(8), d = take(8); return (a | (b << 8) | (c << 16) | (d << 24)) | 0; };
  const rd = () => { const b8 = new Uint8Array(8); for (let k = 0; k < 8; k++) b8[k] = take(8); return new DataView(b8.buffer).getFloat64(0, true); };
  const b1 = () => take(1);
  const bb = () => take(2);
  const bs = () => { const c = bb(); return c === 0 ? rs() : c === 1 ? take(8) : c === 2 ? 0 : 256; };
  const bl = () => { const c = bb(); return c === 0 ? rl() : c === 1 ? take(8) : 0; };
  const bll = () => { const n = take(3); let v = 0; for (let k = 0; k < n; k++) v += take(8) * 2 ** (8 * k); return v; };
  const bd = () => { const c = bb(); return c === 1 ? 1 : c === 2 ? 0 : rd(); };
  const bd3 = () => [bd(), bd(), bd()];
  const bt = () => (b1() === 1 ? 0 : bd());
  const be = () => (b1() === 1 ? [0, 0, 1] : bd3());
  const dd = (fallback) => {
    const c = bb();
    if (c === 0) return fallback;
    const eight = new Uint8Array(8);
    const view = new DataView(eight.buffer);
    view.setFloat64(0, fallback, true);
    if (c === 1) { for (let k = 0; k < 4; k++) eight[k] = rc(); }
    else if (c === 2) { const b4 = rc(), b5 = rc(); for (let k = 0; k < 4; k++) eight[k] = rc(); eight[4] = b4; eight[5] = b5; }
    else { for (let k = 0; k < 8; k++) eight[k] = rc(); }
    return view.getFloat64(0, true);
  };
  const mcr = () => { let v = 0, sh = 0; for (;;) { const x = take(8); v += (x & 0x7f) * 2 ** sh; if (!(x & 0x80)) return v; sh += 7; } };
  const ms = () => { let v = 0, sh = 0; for (;;) { const sv = take(8) | (take(8) << 8); v += (sv & 0x7fff) * 2 ** sh; if (!(sv & 0x8000)) return v; sh += 15; } };
  const handle = () => { take(4); const n = take(4); let v = 0; for (let k = 0; k < n; k++) v = v * 256 + take(8); return v; };
  return {
    get bit() { return bit; }, set bit(v) { bit = v; },
    take, rc, rs, rl, rd, b1, bb, bs, bl, bll, bd, bd3, bt, be, dd, mc: mcr, ms, handle,
    bits16: () => take(8) | (take(8) << 8),
  };
}

function skipCommon(r, r2010, r2013) {
  r.ms(); if (r2010) r.mc();
  if (r2010) { const p = r.bb(); if (p === 2 || p === 3) r.rs(); else r.rc(); } else r.bs();
  r.handle();
  for (let n = r.bs(); n !== 0; n = r.bs()) { r.handle(); for (let k = 0; k < n; k++) r.rc(); }
  if (r.b1() === 1) { const len = r2010 ? r.bll() : r.rl(); for (let k = 0; k < len; k++) r.rc(); }
  r.bb(); r.bl(); r.b1(); if (r2013) r.b1();
  const raw = r.bs() & 0xffff; if (raw & 0x8000) r.bl(); if (raw & 0x2000) r.bl();
  r.bd(); r.bb(); r.bb();
  if (r2010) { r.bb(); r.rc(); r.b1(); r.b1(); r.b1(); }
  r.bs(); r.rc();
}

/** §20.1: where the string DATA begins, and where the data stream must stop. */
function streamStart(bytes, r2010) {
  const h = reader(bytes);
  const size = h.ms(); if (size <= 0) return null;
  const hs = r2010 ? h.mc() : 0;
  const endbit = h.bit + size * 8 - hs;
  const at = (x) => { const r = reader(bytes); r.bit = x; return r; };
  if (endbit < 17 || at(endbit - 1).b1() !== 1) return null;
  const sizeAt = endbit - 17;
  let sb = at(sizeAt).bits16();
  if (sb & 0x8000) { const ha = sizeAt - 16; sb = (sb & 0x7fff) | (at(ha).bits16() << 15); return { start: ha - sb, form: "long" }; }
  return { start: sizeAt - sb, form: "short" };
}
function dataStreamEnd(bytes, r2010) {
  const h = reader(bytes);
  const size = h.ms(); if (size <= 0) return null;
  const hs = r2010 ? h.mc() : 0;
  return h.bit + size * 8 - hs - 1;
}
// ── end of the copied walk ──

const DIR = corpusPath();
const TWINS = {
  "basement.dwg": "basement_v1.dxf",
  [realName("6200-004 GUEST ROOM.dwg")]: realName("6200-004 GUEST ROOM.dxf"),
  "Amalagtive_template.dwt": "Amalagtive_template.dxf",
};

const R2010 = (v) => v === "AC1024" || v === "AC1027" || v === "AC1032";
const R2013 = (v) => v === "AC1027" || v === "AC1032";
const R2018 = (v) => v === "AC1032";

const ATTRIB = 0x02, ATTDEF = 0x03, SEQEND = 0x06, SOLID = 0x1f, ELLIPSE = 0x23;
const KIND = { [ATTRIB]: "ATTRIB", [ATTDEF]: "ATTDEF", [SEQEND]: "SEQEND", [SOLID]: "SOLID", [ELLIPSE]: "ELLIPSE" };

/** §20.4.3's TEXT body, a second time. ⚠ Every SET `DataFlags` bit REMOVES a field. */
function readTextBody(r) {
  const f = r.rc();
  const elevation = (f & 0x01) === 0 ? r.rd() : 0;
  const insertion = [r.rd(), r.rd()];
  const alignment = (f & 0x02) === 0 ? [r.dd(insertion[0]), r.dd(insertion[1])] : [...insertion];
  const extrusion = r.be();
  const thickness = r.bt();
  const oblique = (f & 0x04) === 0 ? r.rd() : 0;
  const rotation = (f & 0x08) === 0 ? r.rd() : 0;
  const height = r.rd();
  const widthFactor = (f & 0x10) === 0 ? r.rd() : 1;
  const generation = (f & 0x20) === 0 ? r.bs() : 0;
  const hAlign = (f & 0x40) === 0 ? r.bs() : 0;
  const vAlign = (f & 0x80) === 0 ? r.bs() : 0;
  return { dataFlags: f, elevation, insertion, alignment, extrusion, thickness, oblique, rotation, height, widthFactor, generation, hAlign, vAlign };
}

/** §20.4.4 and §20.4.5, a second time — the framing around the TEXT body. */
function readAttribute(bytes, version, isDefinition) {
  const r = reader(bytes);
  skipCommon(r, R2010(version), R2013(version));
  const body = readTextBody(r);
  const bodyEnd = r.bit;
  const versionByte = R2010(version) ? r.rc() : 0;
  const attributeType = R2018(version) ? r.rc() : 1;
  if (attributeType !== 1) return { multiline: true, attributeType };
  const fieldLength = r.bs();
  const flags = r.rc();
  const lockPosition = r.b1();
  const versionByte2 = isDefinition ? r.rc() : 0;
  const strings = streamStart(bytes, R2010(version));
  const sr = strings ? reader(bytes) : null;
  let value = "", tag = "", prompt = "";
  if (sr) {
    sr.bit = strings.start;
    const tu = () => { const n = sr.bs(); let s = ""; for (let k = 0; k < n; k++) s += String.fromCharCode(sr.rc() | (sr.rc() << 8)); return s; };
    value = tu(); tag = tu(); if (isDefinition) prompt = tu();
  }
  return {
    multiline: false, body, bodyEnd, versionByte, attributeType, fieldLength, flags, lockPosition, versionByte2,
    end: r.bit,
    want: strings ? strings.start : dataStreamEnd(bytes, R2010(version)),
    hasStream: strings !== null,
    streamForm: strings ? strings.form : "none",
    stringsEnd: sr ? sr.bit : null,
    stringsWant: strings ? dataStreamEnd(bytes, R2010(version)) - 16 : null,
    value, tag, prompt,
  };
}

/** §20.4.8's SEQEND, a second time — the common entity data and nothing else. */
function readSeqend(bytes, version) {
  const r = reader(bytes);
  skipCommon(r, R2010(version), R2013(version));
  return { end: r.bit, want: dataStreamEnd(bytes, R2010(version)), hasStream: streamStart(bytes, R2010(version)) !== null };
}

/** §20.4.35's SOLID, a second time. ⚠ The thickness comes FIRST, before any geometry. */
function readSolid(bytes, version) {
  const r = reader(bytes);
  skipCommon(r, R2010(version), R2013(version));
  const thickness = r.bt();
  const elevation = r.bd();
  const corners = [];
  for (let k = 0; k < 4; k++) corners.push([r.rd(), r.rd()]);
  const extrusion = r.be();
  return { thickness, elevation, corners, extrusion, end: r.bit, want: dataStreamEnd(bytes, R2010(version)), hasStream: streamStart(bytes, R2010(version)) !== null };
}

/** §20.4.39's ELLIPSE, a second time. ⚠ The extrusion is a plain 3BD, not a BE. */
function readEllipse(bytes, version) {
  const r = reader(bytes);
  skipCommon(r, R2010(version), R2013(version));
  const center = r.bd3();
  const majorAxis = r.bd3();
  const extrusion = r.bd3();
  const axisRatio = r.bd();
  const startAngle = r.bd();
  const endAngle = r.bd();
  return { center, majorAxis, extrusion, axisRatio, startAngle, endAngle, end: r.bit, want: dataStreamEnd(bytes, R2010(version)), hasStream: streamStart(bytes, R2010(version)) !== null };
}

// ── the DXF twins ───────────────────────────────────────────────────────────
function dxfRecords(text, wanted) {
  const lines = text.split("\n");
  const out = [];
  let cur = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    const value = lines[i + 1].replace(/\r$/, "");
    if (code === "0") { if (cur) out.push(cur); cur = wanted.has(value.trim()) ? { name: value.trim(), groups: [] } : null; continue; }
    if (cur) cur.groups.push([code, value]);
  }
  if (cur) out.push(cur);
  return out;
}
function first(rec, code) { const g = rec.groups.find((x) => x[0] === code); return g ? g[1].replace(/\r$/, "") : undefined; }

const files = [];
const walk = (d) => { for (const e of readdirSync(d).sort()) { const p = d + e; if (statSync(p).isDirectory()) walk(p + "/"); else if (/\.(dwg|dwt)$/i.test(e)) files.push(p); } };
walk(DIR);

const out = [];
const census = {};
const corpus = { objects: 0, ATTRIB: 0, ATTDEF: 0, SEQEND: 0, SOLID: 0, ELLIPSE: 0, multiline: 0 };
const branches = {
  attributeLockSet: 0, attributeLockClear: 0,
  attributeNonZeroFlags: 0, attributeNonZeroFieldLength: 0,
  attributeNonZeroVersion: 0, attributeNonZeroVersion2: 0,
  attributeR2018TypeByte: 0, attributeNoStringStream: 0, attributeLongStringStream: 0,
  attributeDataFlags: {},
  seqendWithStringStream: 0,
  solidNonZeroThickness: 0, solidNonZeroElevation: 0, solidNonDefaultExtrusion: 0,
  ellipseNonDefaultExtrusion: 0, ellipseFullSweep: 0,
};

for (const path of files) {
  const name = path.slice(DIR.length);
  const b = readFileSync(path);
  let c;
  try { c = open(b); } catch (e) { console.error("SKIP", name, e.message); continue; }
  const version = b.subarray(0, 6).toString("latin1");
  const objects = c.assemble("AcDb:AcDbObjects");
  const rows = objectMap(c.assemble("AcDb:Handles"));

  const twinName = TWINS[name];
  const twin = { ATTRIB: new Map(), ATTDEF: new Map(), SOLID: new Map(), ELLIPSE: new Map(), SEQEND: new Set() };
  if (twinName) {
    const text = readFileSync(DIR + twinName, "latin1");
    for (const rec of dxfRecords(text, new Set(["ATTRIB", "ATTDEF", "SOLID", "ELLIPSE", "SEQEND"]))) {
      const handle = parseInt((first(rec, "5") ?? "0").trim(), 16);
      if (rec.name === "SEQEND") { twin.SEQEND.add(handle); continue; }
      if (rec.name === "ATTRIB" || rec.name === "ATTDEF") {
        twin[rec.name].set(handle, {
          tag: (first(rec, "2") ?? ""),
          value: (first(rec, "1") ?? ""),
          prompt: rec.name === "ATTDEF" ? (first(rec, "3") ?? "") : "",
          flags: Number((first(rec, "70") ?? "0").trim()),
          height: Number((first(rec, "40") ?? "0").trim()),
          rotation: Number((first(rec, "50") ?? "0").trim()),
          widthFactor: Number((first(rec, "41") ?? "1").trim()),
          oblique: Number((first(rec, "51") ?? "0").trim()),
          generation: Number((first(rec, "71") ?? "0").trim()),
          insertion: [first(rec, "10"), first(rec, "20")].map((x) => Number((x ?? "0").trim())),
          /**
           * ⚠⚠ Group 11, the SECOND alignment point — the DWG's alignment
           * point, and the one group 10 is derived from when 72 or 74 is
           * non-zero. See the fixture note and the test that measures it.
           */
          alignment: first(rec, "11") === undefined ? null : [first(rec, "11"), first(rec, "21")].map((x) => Number((x ?? "0").trim())),
          hAlign: Number((first(rec, "72") ?? "0").trim()),
          vAlign: Number((first(rec, "74") ?? "0").trim()),
        });
        continue;
      }
      if (rec.name === "SOLID") {
        const g = (code) => Number((first(rec, code) ?? "0").trim());
        twin.SOLID.set(handle, {
          corners: [[g("10"), g("20")], [g("11"), g("21")], [g("12"), g("22")], [g("13"), g("23")]],
          elevation: g("30"),
          thickness: g("39"),
        });
        continue;
      }
      const g = (code) => Number((first(rec, code) ?? "0").trim());
      twin.ELLIPSE.set(handle, {
        center: [g("10"), g("20"), g("30")],
        majorAxis: [g("11"), g("21"), g("31")],
        axisRatio: g("40"),
        startAngle: g("41"),
        endAngle: g("42"),
        extrusion: [Number((first(rec, "210") ?? "0").trim()), Number((first(rec, "220") ?? "0").trim()), Number((first(rec, "230") ?? "1").trim())],
      });
    }
  }

  const stat = { objects: rows.length, ATTRIB: 0, ATTDEF: 0, SEQEND: 0, SOLID: 0, ELLIPSE: 0, multiline: 0 };
  const blobs = [];
  const records = [];
  let at = 0;
  for (const row of rows) {
    const bytes = objectBytes(objects, row.offset);
    const type = headType(bytes);
    const kind = KIND[type];
    if (!kind) continue;
    const hex = row.handle.toString(16);
    let decoded;
    if (type === ATTRIB || type === ATTDEF) {
      decoded = readAttribute(bytes, version, type === ATTDEF);
      if (decoded.multiline) {
        // ⚠ Recorded rather than written: §20.4.4's multi-line form embeds a
        // whole MTEXT and neither dwg.ts nor the writer implements it.
        stat.multiline++; corpus.multiline++;
        continue;
      }
      if (decoded.end !== decoded.want) {
        throw new Error(`${name} ${kind} ${hex} ended at ${decoded.end}, its string stream at ${decoded.want}`);
      }
      if (decoded.stringsEnd !== decoded.stringsWant) {
        throw new Error(`${name} ${kind} ${hex} holds more strings than its prescription names`);
      }
      branches.attributeDataFlags[decoded.body.dataFlags] = (branches.attributeDataFlags[decoded.body.dataFlags] ?? 0) + 1;
      if (decoded.lockPosition) branches.attributeLockSet++; else branches.attributeLockClear++;
      if (decoded.flags !== 0) branches.attributeNonZeroFlags++;
      if (decoded.fieldLength !== 0) branches.attributeNonZeroFieldLength++;
      if (decoded.versionByte !== 0) branches.attributeNonZeroVersion++;
      if (decoded.versionByte2 !== 0) branches.attributeNonZeroVersion2++;
      if (R2018(version)) branches.attributeR2018TypeByte++;
      if (!decoded.hasStream) branches.attributeNoStringStream++;
      if (decoded.streamForm === "long") branches.attributeLongStringStream++;
    } else if (type === SEQEND) {
      decoded = readSeqend(bytes, version);
      if (decoded.end !== decoded.want) throw new Error(`${name} SEQEND ${hex} ended at ${decoded.end}, the data stream at ${decoded.want}`);
      if (decoded.hasStream) branches.seqendWithStringStream++;
    } else if (type === SOLID) {
      decoded = readSolid(bytes, version);
      if (decoded.end !== decoded.want) throw new Error(`${name} SOLID ${hex} ended at ${decoded.end}, the data stream at ${decoded.want}`);
      if (decoded.thickness !== 0) branches.solidNonZeroThickness++;
      if (decoded.elevation !== 0) branches.solidNonZeroElevation++;
      if (decoded.extrusion.join() !== "0,0,1") branches.solidNonDefaultExtrusion++;
    } else {
      decoded = readEllipse(bytes, version);
      if (decoded.end !== decoded.want) throw new Error(`${name} ELLIPSE ${hex} ended at ${decoded.end}, the data stream at ${decoded.want}`);
      if (decoded.extrusion.join() !== "0,0,1") branches.ellipseNonDefaultExtrusion++;
      if (Math.abs(decoded.endAngle - decoded.startAngle - 2 * Math.PI) < 1e-12) branches.ellipseFullSweep++;
    }
    stat[kind]++;
    corpus[kind]++;
    blobs.push(bytes);
    const record = { handle: row.handle, kind, type, at, length: bytes.length, twin: twin[kind] instanceof Map ? (twin[kind].get(row.handle) ?? null) : null };
    if (kind === "SEQEND") record.twin = twinName ? (twin.SEQEND.has(row.handle) ? { present: true } : null) : null;
    records.push(record);
    at += bytes.length;
  }
  corpus.objects += rows.length;
  census[name] = stat;
  if (records.length === 0) { console.error(name, version, "none"); continue; }
  out.push({
    name, version, sha256: createHash("sha256").update(b).digest("hex"),
    twin: twinName ?? null,
    twinSeqends: twinName ? twin.SEQEND.size : null,
    objects: Buffer.concat(blobs).toString("base64"),
    records,
  });
  console.error(name, version, JSON.stringify(stat));
}

writeFileSync(process.argv[2], JSON.stringify({
  note:
    "EVERY ATTRIB (2), ATTDEF (3), SEQEND (6), SOLID (31) and ELLIPSE (35) from the twenty-one .dwg/.dwt files " +
    "under ~/Dev/Test files/CAD/, as WHOLE objects: each blob is [object map offset, object end) of its file's " +
    "AcDb:AcDbObjects section, CRC excluded. Rebuilt by tools/dwgAttributeFixture.mjs. The container walk, the 23 " +
    "object map, the 2 bit codes and all five entity prescriptions are implemented a SECOND time in the generator, " +
    "which shares no code with dwg.ts and refuses to write this file unless every record's decode lands exactly on " +
    "its own boundary -- the START OF THE STRING STREAM for an attribute, the data-stream end for the other three. " +
    "`twin` is what the drawing's own DXF export says for the same handle, and is null for the eighteen drawings " +
    "with no twin. `branches` counts, over the whole corpus, how many records take each branch a writer has to " +
    "choose; a zero there is a branch no real file exercises.",
  corpus, branches, census, files: out,
}));
console.error("corpus", JSON.stringify(corpus));
console.error("branches", JSON.stringify(branches));
