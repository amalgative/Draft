/**
 * Rebuild `draft-fixtures/dwg-dim-hatch-real.json` — the DIMENSION and HATCH fixture
 * `src/io/convert/dwgEntityWriter4.test.ts` reads.
 *
 *     node tools/dwgDimHatchFixture.mjs draft-fixtures/dwg-dim-hatch-real.json
 *
 * **Every** DIMENSION and **every** HATCH in the twenty-one drawings under
 * `~/Dev/Test files/CAD/` — 124 and 185 — as whole objects, with the numbers
 * their DXF twins record for the same handles.
 *
 * ⚠⚠ The container walk, the §23 map and the §2 bit codes are implemented a
 * SECOND time here (copied from tools/dwgMTextSplineFixture.mjs, itself a copy
 * of tools/dwgObjectFixture.mjs's walk, written independently of dwg.ts) so a
 * disagreement breaks the fixture.
 *
 * ⛔⛔ **THE GATE THIS GENERATOR IMPOSES IS THE STRING-STREAM START, NOT THE
 * DATA-STREAM END.** Both of these records carry `TV` fields — a DIMENSION's
 * user text, a HATCH's gradient name and pattern name — so on R2007+ their data
 * stream stops where the string data begins, several hundred bits before
 * §20.1's last pre-handles bit. `readDwgDimension` and `readDwgHatch` measure
 * against the later mark and report the difference as *"undocumented tail
 * bits"*; **every one of those bits is the string stream**, and this generator
 * refuses to write the fixture unless all 309 objects land exactly on the
 * string data's first bit. See the note in `dwgEntityWriter4.ts`.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, realName } from "../src/testing/privateRoot.ts";


// ── the container walk, copied verbatim from tools/dwgObjectFixture.mjs ──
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
// ── end of the copied walk ──

const DIR = corpusPath();
const TWINS = {
  "basement.dwg": "basement_v1.dxf",
  [realName("6200-004 GUEST ROOM.dwg")]: realName("6200-004 GUEST ROOM.dxf"),
  "Amalagtive_template.dwt": "Amalagtive_template.dxf",
};

const files = [];
const walk = (d) => {
  for (const e of readdirSync(d).sort()) {
    const p = d + e;
    if (statSync(p).isDirectory()) walk(p + "/");
    else if (/\.(dwg|dwt)$/i.test(e)) files.push(p);
  }
};
walk(DIR);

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
  const bd2 = () => [bd(), bd()];
  const bd3 = () => [bd(), bd(), bd()];
  const rd2 = () => [rd(), rd()];
  const mc = () => { let v = 0, sh = 0; for (;;) { const x = take(8); v += (x & 0x7f) * 2 ** sh; if (!(x & 0x80)) return v; sh += 7; } };
  const ms = () => { let v = 0, sh = 0; for (;;) { const sv = take(8) | (take(8) << 8); v += (sv & 0x7fff) * 2 ** sh; if (!(sv & 0x8000)) return v; sh += 15; } };
  const handle = () => { take(4); const n = take(4); let v = 0; for (let k = 0; k < n; k++) v = v * 256 + take(8); return v; };
  return {
    get bit() { return bit; }, set bit(v) { bit = v; },
    take, rc, rs, rl, rd, rd2, b1, bb, bs, bl, bll, bd, bd2, bd3, mc, ms, handle,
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

/** §20.1: where the string DATA begins — the mark BOTH of these records stop at. */
function streamStart(bytes, r2010) {
  const h = reader(bytes);
  const size = h.ms(); if (size <= 0) return null;
  const hs = r2010 ? h.mc() : 0;
  const endbit = h.bit + size * 8 - hs;
  const at = (x) => { const r = reader(bytes); r.bit = x; return r; };
  if (endbit < 17 || at(endbit - 1).b1() !== 1) return null;
  const sizeAt = endbit - 17;
  let sb = at(sizeAt).bits16();
  if (sb & 0x8000) { const ha = sizeAt - 16; sb = (sb & 0x7fff) | (at(ha).bits16() << 15); return { start: ha - sb, end: sizeAt, form: "long" }; }
  return { start: sizeAt - sb, end: sizeAt, form: "short" };
}

const R2010 = (v) => v === "AC1024" || v === "AC1027" || v === "AC1032";
const R2013 = (v) => v === "AC1027" || v === "AC1032";

/** §20.4.22 and §20.4.23–§20.4.29, a second time — the WHOLE record. */
function readDimension(bytes, version, type) {
  const r = reader(bytes);
  const r2010 = R2010(version), r2013 = R2013(version);
  skipCommon(r, r2010, r2013);
  const o = { type };
  if (r2010) o.versionByte = r.rc();
  o.extrusion = r.bd3();
  o.textMidpoint = r.rd2();
  o.elevation = r.bd();
  o.flags1 = r.rc();
  o.textRotation = r.bd();
  o.horizontalDirection = r.bd();
  o.insertScale = r.bd3();
  o.insertRotation = r.bd();
  o.attachment = r.bs();
  o.linespacingStyle = r.bs();
  o.linespacingFactor = r.bd();
  o.measurement = r.bd();
  if (r2010) { o.unknownBit = r.b1(); o.flipArrow1 = r.b1(); o.flipArrow2 = r.b1(); }
  o.insertionPoint = r.rd2();
  switch (type) {
    case 0x14: o.p10 = r.bd3(); o.p13 = r.bd3(); o.p14 = r.bd3(); o.flags2 = r.rc(); break;
    case 0x15: o.p13 = r.bd3(); o.p14 = r.bd3(); o.p10 = r.bd3(); o.extRotation = r.bd(); o.rotation = r.bd(); break;
    case 0x16: o.p13 = r.bd3(); o.p14 = r.bd3(); o.p10 = r.bd3(); o.extRotation = r.bd(); break;
    case 0x17: o.p10 = r.bd3(); o.p13 = r.bd3(); o.p14 = r.bd3(); o.p15 = r.bd3(); break;
    case 0x18: o.p16 = r.rd2(); o.p13 = r.bd3(); o.p14 = r.bd3(); o.p15 = r.bd3(); o.p10 = r.bd3(); break;
    case 0x19: o.p10 = r.bd3(); o.p15 = r.bd3(); o.leaderLength = r.bd(); break;
    case 0x1a: o.p15 = r.bd3(); o.p10 = r.bd3(); o.leaderLength = r.bd(); break;
    default: throw new Error(`type 0x${type.toString(16)} is not a DIMENSION`);
  }
  o.end = r.bit;
  const g = streamStart(bytes, r2010);
  if (!g) throw new Error("a DIMENSION with no string stream");
  o.want = g.start;
  o.stringForm = g.form;
  const sr = reader(bytes); sr.bit = g.start;
  const n = sr.bs(); let s = "";
  for (let k = 0; k < n; k++) s += String.fromCharCode(sr.rc() | (sr.rc() << 8));
  o.userText = s;
  o.stringsEnd = sr.bit;
  o.stringsWant = g.end;
  return o;
}

/** §20.4.75, a second time — the WHOLE record. */
function readHatch(bytes, version) {
  const r = reader(bytes);
  const r2010 = R2010(version), r2013 = R2013(version);
  skipCommon(r, r2010, r2013);
  const o = {};
  o.isGradient = r.bl();
  o.reserved = r.bl();
  o.gradientAngle = r.bd();
  o.gradientShift = r.bd();
  o.singleColor = r.bl();
  o.gradientTint = r.bd();
  const nc = r.bl();
  o.gradientColors = [];
  for (let i = 0; i < nc; i++) o.gradientColors.push({ value: r.bd(), unknownShort: r.bs(), rgb: r.bl(), ignoredByte: r.rc() });
  o.elevation = r.bd();
  o.extrusion = r.bd3();
  o.solidFill = r.b1() === 1;
  o.associative = r.b1() === 1;
  const np = r.bl();
  o.paths = [];
  let anyPixel = false;
  for (let p = 0; p < np; p++) {
    const flag = r.bl();
    if (flag & 4) anyPixel = true;
    const path = { flag, segments: null, polyline: null, boundaryHandles: 0 };
    if (!(flag & 2)) {
      const n = r.bl();
      path.segments = [];
      for (let i = 0; i < n; i++) {
        const t = r.rc();
        if (t === 1) path.segments.push({ kind: "line", a: r.rd2(), b: r.rd2() });
        else if (t === 2) path.segments.push({ kind: "arc", center: r.rd2(), radius: r.bd(), start: r.bd(), end: r.bd(), ccw: r.b1() === 1 });
        else if (t === 3) path.segments.push({ kind: "ellipse", center: r.rd2(), majorEnd: r.rd2(), ratio: r.bd(), start: r.bd(), end: r.bd(), ccw: r.b1() === 1 });
        else if (t === 4) {
          const degree = r.bl(), rational = r.b1() === 1, periodic = r.b1() === 1;
          const nk = r.bl(), ncp = r.bl();
          const knots = []; for (let k = 0; k < nk; k++) knots.push(r.bd());
          const controlPoints = [], weights = [];
          for (let k = 0; k < ncp; k++) { controlPoints.push(r.rd2()); if (rational) weights.push(r.bd()); }
          const seg = { kind: "spline", degree, rational, periodic, knots, controlPoints, weights, fitPoints: [], startTangent: [0, 0], endTangent: [0, 0] };
          if (r2010) {
            const nf = r.bl();
            for (let k = 0; k < nf; k++) seg.fitPoints.push(r.rd2());
            seg.startTangent = r.rd2(); seg.endTangent = r.rd2();
          }
          path.segments.push(seg);
        } else throw new Error(`hatch path segment type ${t}`);
      }
    } else {
      const bulgesPresent = r.b1() === 1, closed = r.b1() === 1, n = r.bl();
      const vertices = [];
      for (let i = 0; i < n; i++) { const x = r.rd(), y = r.rd(); vertices.push({ x, y, bulge: bulgesPresent ? r.bd() : 0 }); }
      path.polyline = { bulgesPresent, closed, vertices };
    }
    path.boundaryHandles = r.bl();
    o.paths.push(path);
  }
  o.style = r.bs();
  o.patternType = r.bs();
  o.pattern = null;
  if (!o.solidFill) {
    const angle = r.bd(), scale = r.bd(), doubleHatch = r.b1() === 1;
    const nl = r.bs(); const definition = [];
    for (let i = 0; i < nl; i++) {
      const lineAngle = r.bd(), origin = r.bd2(), offset = r.bd2();
      const nd = r.bs(); const dashes = [];
      for (let d = 0; d < nd; d++) dashes.push(r.bd());
      definition.push({ angle: lineAngle, origin, offset, dashes });
    }
    o.pattern = { angle, scale, doubleHatch, definition };
  }
  o.anyPixel = anyPixel;
  o.pixelSize = anyPixel ? r.bd() : 0;
  const ns = r.bl();
  o.seeds = [];
  for (let i = 0; i < ns; i++) o.seeds.push(r.rd2());
  o.end = r.bit;
  const g = streamStart(bytes, r2010);
  if (!g) throw new Error("a HATCH with no string stream");
  o.want = g.start;
  o.stringForm = g.form;
  const sr = reader(bytes); sr.bit = g.start;
  const str = () => { const n = sr.bs(); let s = ""; for (let k = 0; k < n; k++) s += String.fromCharCode(sr.rc() | (sr.rc() << 8)); return s; };
  o.gradientName = str();
  o.name = str();
  o.stringsEnd = sr.bit;
  o.stringsWant = g.end;
  return o;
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
    if (cur) cur.groups.push([code, value.trim()]);
  }
  if (cur) out.push(cur);
  return out;
}
const first = (rec, code) => { const g = rec.groups.find((x) => x[0] === code); return g ? g[1] : undefined; };
const num = (rec, code) => { const v = first(rec, code); return v === undefined ? null : Number(v); };
const point3 = (rec, a, b, c) => { const v = first(rec, a); return v === undefined ? null : [Number(v), Number(first(rec, b)), Number(first(rec, c))]; };

/**
 * ⚠⚠ The DXF boundary section is read IN ORDER, because group 72 means *"edge
 * type"* inside a segment path and *"bulges present"* inside a polyline one —
 * exactly the ambiguity the DWG's path flag decides, read a second way.
 */
function dxfHatchBoundary(rec) {
  const g = rec.groups;
  let i = g.findIndex((x) => x[0] === "91");
  if (i < 0) return null;
  const numPaths = Number(g[i][1]);
  i++;
  const paths = [];
  for (let p = 0; p < numPaths; p++) {
    while (i < g.length && g[i][0] !== "92") i++;
    if (i >= g.length) return null;
    const flag = Number(g[i][1]); i++;
    const path = { flag, polyline: (flag & 2) !== 0, count: 0, edgeTypes: [] };
    if (path.polyline) {
      while (i < g.length && g[i][0] !== "93") i++;
      path.count = Number(g[i][1]); i++;
      let seen = 0;
      while (i < g.length && seen < path.count) { if (g[i][0] === "10") seen++; i++; }
    } else {
      while (i < g.length && g[i][0] !== "93") i++;
      path.count = Number(g[i][1]); i++;
      let seen = 0;
      while (i < g.length && seen < path.count) {
        if (g[i][0] === "72") { path.edgeTypes.push(Number(g[i][1])); seen++; }
        i++;
      }
    }
    while (i < g.length && g[i][0] !== "97") i++;
    path.boundaryHandles = i < g.length ? Number(g[i][1]) : null;
    i++;
    paths.push(path);
  }
  return { numPaths, paths };
}

const out = [];
const census = {};
const add = (s, k, v = 1) => { s[k] = (s[k] ?? 0) + v; };
const bump = (s, k, key) => { s[k] = s[k] ?? {}; s[k][key] = (s[k][key] ?? 0) + 1; };

for (const path of files) {
  const name = path.slice(DIR.length);
  const b = readFileSync(path);
  let c;
  try { c = open(b); } catch (e) { console.error("SKIP", name, e.message); continue; }
  const version = b.subarray(0, 6).toString("latin1");
  const objects = c.assemble("AcDb:AcDbObjects");
  const rows = objectMap(c.assemble("AcDb:Handles"));

  const twinName = TWINS[name];
  const twinDim = new Map();
  const twinHatch = new Map();
  if (twinName) {
    const text = readFileSync(DIR + twinName, "latin1");
    for (const rec of dxfRecords(text, new Set(["DIMENSION", "HATCH"]))) {
      const handle = parseInt(first(rec, "5") ?? "0", 16);
      if (rec.name === "DIMENSION") {
        twinDim.set(handle, {
          versionByte: num(rec, "280"),
          block: first(rec, "2") ?? null,
          dimstyle: first(rec, "3") ?? null,
          p10: point3(rec, "10", "20", "30"),
          p13: point3(rec, "13", "23", "33"),
          p14: point3(rec, "14", "24", "34"),
          textMidpoint: [Number(first(rec, "11")), Number(first(rec, "21"))],
          attachment: num(rec, "71"),
          measurement: num(rec, "42"),
          userText: first(rec, "1") ?? "",
          rotationDegrees: num(rec, "50"),
          extRotationDegrees: num(rec, "52"),
          flags70: num(rec, "70"),
          bits: [num(rec, "73"), num(rec, "74"), num(rec, "75")],
        });
      } else {
        twinHatch.set(handle, {
          name: first(rec, "2") ?? null,
          solid: num(rec, "70"),
          associative: num(rec, "71"),
          style: num(rec, "75"),
          patternType: num(rec, "76"),
          angleDegrees: num(rec, "52"),
          scale: num(rec, "41"),
          double: num(rec, "77"),
          numDefLines: num(rec, "78"),
          numSeeds: num(rec, "98"),
          pixelSize: num(rec, "47"),
          isGradient: num(rec, "450"),
          gradientName: first(rec, "470") ?? null,
          boundary: dxfHatchBoundary(rec),
        });
      }
    }
  }

  const dimBlobs = [], dimensions = []; let dAt = 0;
  const hatchBlobs = [], hatches = []; let hAt = 0;
  const stat = { objects: rows.length, dimension: 0, hatch: 0 };
  for (const row of rows) {
    const bytes = objectBytes(objects, row.offset);
    const type = splineHeadType(bytes);
    if (type >= 0x14 && type <= 0x1a) {
      const d = readDimension(bytes, version, type);
      add(stat, "dimension");
      bump(stat, "dimensionTypes", `0x${type.toString(16)}`);
      if (d.end !== d.want) throw new Error(`${name} DIMENSION ${row.handle.toString(16)} ended at ${d.end}, the string data at ${d.want}`);
      add(stat, "dimensionComplete");
      if (d.stringsEnd !== d.stringsWant) throw new Error(`${name} DIMENSION ${row.handle.toString(16)} holds more than one string`);
      if (d.userText !== "") add(stat, "dimensionUserText");
      if (d.unknownBit) add(stat, "dimensionUnknownBit");
      if (d.flipArrow1 || d.flipArrow2) add(stat, "dimensionFlipArrow");
      if (d.stringForm === "long") add(stat, "dimensionLongStringForm");
      bump(stat, "dimensionFlags1", String(d.flags1));
      bump(stat, "dimensionAttachment", String(d.attachment));
      bump(stat, "dimensionLinespacingStyle", String(d.linespacingStyle));
      dimBlobs.push(bytes);
      dimensions.push({ handle: row.handle, at: dAt, length: bytes.length, type, userText: d.userText, twin: twinDim.get(row.handle) ?? null });
      dAt += bytes.length;
    } else if (type === 0x4e) {
      const h = readHatch(bytes, version);
      add(stat, "hatch");
      if (h.end !== h.want) throw new Error(`${name} HATCH ${row.handle.toString(16)} ended at ${h.end}, the string data at ${h.want}`);
      add(stat, "hatchComplete");
      if (h.stringsEnd !== h.stringsWant) throw new Error(`${name} HATCH ${row.handle.toString(16)} holds other than two strings`);
      if (h.solidFill) add(stat, "hatchSolid");
      if (h.associative) add(stat, "hatchAssociative");
      if (h.isGradient !== 0) add(stat, "hatchGradientFill");
      if (h.singleColor !== 0) add(stat, "hatchSingleColorGradient");
      if (h.gradientName === "") add(stat, "hatchEmptyGradientName");
      if (h.stringForm === "long") add(stat, "hatchLongStringForm");
      if (h.anyPixel) add(stat, "hatchPixelSize");
      if (h.pattern?.doubleHatch) add(stat, "hatchDoubleHatch");
      if (h.extrusion[0] !== 0 || h.extrusion[1] !== 0 || h.extrusion[2] !== 1) add(stat, "hatchExtrusion");
      if (h.elevation !== 0) add(stat, "hatchElevation");
      add(stat, "hatchGradientColors", h.gradientColors.length);
      add(stat, "hatchSeeds", h.seeds.length);
      add(stat, "hatchDefLines", h.pattern ? h.pattern.definition.length : 0);
      add(stat, "hatchDashes", h.pattern ? h.pattern.definition.reduce((s, l) => s + l.dashes.length, 0) : 0);
      bump(stat, "hatchStyle", String(h.style));
      bump(stat, "hatchPatternType", String(h.patternType));
      bump(stat, "hatchNumPaths", String(h.paths.length));
      for (const p of h.paths) {
        add(stat, "hatchPaths");
        bump(stat, "hatchPathFlags", String(p.flag));
        add(stat, "hatchBoundaryHandles", p.boundaryHandles);
        if (p.polyline) {
          add(stat, "hatchPolylinePaths");
          if (p.polyline.bulgesPresent) add(stat, "hatchPolylineWithBulges");
          if (!p.polyline.closed) add(stat, "hatchPolylineOpen");
          add(stat, "hatchPolylineVertices", p.polyline.vertices.length);
          add(stat, "hatchNonZeroBulges", p.polyline.vertices.filter((v) => v.bulge !== 0).length);
        } else {
          add(stat, "hatchSegmentPaths");
          for (const s of p.segments) {
            bump(stat, "hatchSegmentKinds", s.kind);
            if (s.kind === "spline" && s.rational) add(stat, "hatchSplineRational");
            if (s.kind === "spline" && s.periodic) add(stat, "hatchSplinePeriodic");
          }
        }
      }
      hatchBlobs.push(bytes);
      hatches.push({ handle: row.handle, at: hAt, length: bytes.length, name: h.name, gradientName: h.gradientName, paths: h.paths.length, twin: twinHatch.get(row.handle) ?? null });
      hAt += bytes.length;
    }
  }

  census[name] = stat;
  out.push({
    name, version, sha256: createHash("sha256").update(b).digest("hex"),
    twin: twinName ?? null,
    dimensionObjects: Buffer.concat(dimBlobs).toString("base64"), dimensions,
    hatchObjects: Buffer.concat(hatchBlobs).toString("base64"), hatches,
  });
  console.error(name, version, "DIMENSION", stat.dimension ?? 0, "HATCH", stat.hatch ?? 0);
}

const corpus = {};
for (const stat of Object.values(census)) {
  for (const [k, v] of Object.entries(stat)) {
    if (typeof v === "number") corpus[k] = (corpus[k] ?? 0) + v;
    else { corpus[k] = corpus[k] ?? {}; for (const [kk, vv] of Object.entries(v)) corpus[k][kk] = (corpus[k][kk] ?? 0) + vv; }
  }
}

writeFileSync(process.argv[2], JSON.stringify({
  note:
    "EVERY DIMENSION and EVERY HATCH from the twenty-one .dwg/.dwt files under ~/Dev/Test files/CAD/, " +
    "as WHOLE objects: each blob is [object map offset, object end) of its file's AcDb:AcDbObjects section, CRC excluded. " +
    "Rebuilt by tools/dwgDimHatchFixture.mjs. The container walk, the 23 object map, the 2 bit codes and both entity " +
    "prescriptions are implemented a SECOND time in the generator, which shares no code with dwg.ts and refuses to write " +
    "this file unless every object's decode lands exactly on the FIRST BIT OF ITS STRING DATA -- not on the data-stream " +
    "end, which for these two records is several hundred bits later with the string stream in between. " +
    "`census` and `corpus` count the whole population, which is also what `dimensions` and `hatches` carry. " +
    "`twin` is what the drawing's own DXF export says for the same handle, and is null for the eighteen drawings without one.",
  census, corpus, files: out,
}));
console.error("corpus", JSON.stringify(corpus));
