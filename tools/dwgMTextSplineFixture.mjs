/**
 * Rebuild `draft-fixtures/dwg-mtext-spline-real.json` — the MTEXT and SPLINE fixture
 * `src/io/convert/dwgEntityWriter3.test.ts` reads.
 *
 *     node tools/dwgMTextSplineFixture.mjs draft-fixtures/dwg-mtext-spline-real.json
 *
 * Rebuild `draft-fixtures/dwg-mtext-spline-real.json` — every MTEXT and a sample of
 * every SPLINE from the twenty-one drawings under `~/Dev/Test files/CAD/`, with
 * the numbers their DXF twins record for the same handles.
 *
 *     node <this file> <out.json>
 *
 * ⚠⚠ The container walk, the §23 map and the §2 bit codes are implemented a
 * SECOND time here (copied from tools/dwgObjectFixture.mjs, which was itself
 * written independently of dwg.ts) so a disagreement breaks the fixture.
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
const walk = (d) => { for (const e of readdirSync(d).sort()) { const p = d + e; if (statSync(p).isDirectory()) walk(p + "/"); else if (/\.(dwg|dwt)$/i.test(e)) files.push(p); } };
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
  const bd3 = () => [bd(), bd(), bd()];
  const mc = () => { let v = 0, sh = 0; for (;;) { const x = take(8); v += (x & 0x7f) * 2 ** sh; if (!(x & 0x80)) return v; sh += 7; } };
  const ms = () => { let v = 0, sh = 0; for (;;) { const sv = take(8) | (take(8) << 8); v += (sv & 0x7fff) * 2 ** sh; if (!(sv & 0x8000)) return v; sh += 15; } };
  const handle = () => { take(4); const n = take(4); let v = 0; for (let k = 0; k < n; k++) v = v * 256 + take(8); return v; };
  return {
    get bit() { return bit; }, set bit(v) { bit = v; },
    take, rc, rs, rl, rd, b1, bb, bs, bl, bll, bd, bd3, mc, ms, handle,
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

const R2010 = (v) => v === "AC1024" || v === "AC1027" || v === "AC1032";
const R2013 = (v) => v === "AC1027" || v === "AC1032";
const R2018 = (v) => v === "AC1032";

/** §20.4.40, a second time — the whole record, gated on reaching the stream end. */
function readSpline(bytes, version) {
  const r = reader(bytes);
  const r2010 = R2010(version), r2013 = R2013(version);
  skipCommon(r, r2010, r2013);
  const stated = r.bl();
  let scenario = stated, splineFlags = 0, knotParameter = 0;
  if (r2013) { splineFlags = r.bl(); knotParameter = r.bl(); scenario = (knotParameter === 15 || (splineFlags & 1) === 0) ? 1 : 2; }
  const degree = r.bl();
  const out = { stated, scenario, splineFlags, knotParameter, degree, rational: false, closed: false, periodic: false, weighted: false, knots: [], control: [], weights: [], fit: [], startTangent: [0,0,0], endTangent: [0,0,0] };
  let nk = 0, nc = 0, nf = 0;
  if (scenario === 2) { out.fitTolerance = r.bd(); out.startTangent = r.bd3(); out.endTangent = r.bd3(); nf = r.bl(); }
  else { out.rational = r.b1() === 1; out.closed = r.b1() === 1; out.periodic = r.b1() === 1; out.knotTolerance = r.bd(); out.controlTolerance = r.bd(); nk = r.bl(); nc = r.bl(); out.weighted = r.b1() === 1; }
  for (let i = 0; i < nk; i++) out.knots.push(r.bd());
  for (let i = 0; i < nc; i++) { out.control.push(r.bd3()); if (out.weighted) out.weights.push(r.bd()); }
  for (let i = 0; i < nf; i++) out.fit.push(r.bd3());
  out.end = r.bit;
  out.want = dataStreamEnd(bytes, r2010);
  out.hasStream = streamStart(bytes, r2010) !== null;
  return out;
}

/** §20.4.46, a second time. */
function readMText(bytes, version) {
  const r = reader(bytes);
  const r2010 = R2010(version), r2013 = R2013(version), r2018 = R2018(version);
  skipCommon(r, r2010, r2013);
  const o = {};
  o.insertion = r.bd3(); o.extrusion = r.bd3(); o.xAxis = r.bd3();
  o.rectWidth = r.bd(); o.rectHeight = r.bd(); o.height = r.bd();
  o.attachment = r.bs(); o.drawingDirection = r.bs();
  o.extentsHeight = r.bd(); o.extentsWidth = r.bd();
  o.linespacingStyle = r.bs(); o.linespacingFactor = r.bd(); o.unknownBit = r.b1() === 1;
  o.backgroundFlags = r.bl();
  o.hasBackground = (o.backgroundFlags & 1) !== 0 || (r2018 && (o.backgroundFlags & 0x10) !== 0);
  if (o.hasBackground) { o.bgScale = r.bl(); o.bgColor = { index: r.bs(), rgb: r.bl(), flags: r.rc() }; o.bgTransparency = r.bl(); }
  o.notAnnotative = null;
  if (r2018) {
    if (r.b1() === 1) {
      const a = {};
      a.version = r.bs(); a.defaultFlag = r.b1() === 1;
      a.attachmentPoint = r.bl(); a.xAxis = r.bd3(); a.insertion = r.bd3();
      a.rectWidth = r.bd(); a.rectHeight = r.bd(); a.extentsWidth = r.bd(); a.extentsHeight = r.bd();
      a.columnType = r.bs(); a.columns = null;
      if (a.columnType !== 0) {
        const c = { heightCount: r.bl(), width: r.bd(), gutter: r.bd(), autoHeight: r.b1() === 1, flowReversed: r.b1() === 1, heights: [] };
        if (!c.autoHeight && a.columnType === 2) for (let i = 0; i < c.heightCount; i++) c.heights.push(r.bd());
        a.columns = c;
      }
      o.notAnnotative = a;
    }
  }
  const geo = streamStart(bytes, r2010);
  o.end = r.bit;
  o.want = geo === null ? null : geo.start;
  o.form = geo === null ? "none" : geo.form;
  if (geo !== null) {
    const sr = reader(bytes); sr.bit = geo.start;
    const n = sr.bs(); let s = "";
    for (let k = 0; k < n; k++) s += String.fromCharCode(sr.rc() | (sr.rc() << 8));
    o.text = s;
    o.stringsEnd = sr.bit;
    const h = reader(bytes); const size = h.ms(); const hs = r2010 ? h.mc() : 0;
    o.stringsWant = h.bit + size * 8 - hs - 17;
  }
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
    if (cur) cur.groups.push([code, value]);
  }
  if (cur) out.push(cur);
  return out;
}
function first(rec, code) { const g = rec.groups.find((x) => x[0] === code); return g ? g[1].trim() : undefined; }
function every(rec, code) { return rec.groups.filter((x) => x[0] === code).map((x) => x[1].trim()); }

const out = [];
const census = {};
for (const path of files) {
  const name = path.slice(DIR.length);
  const b = readFileSync(path);
  let c;
  try { c = open(b); } catch (e) { console.error("SKIP", name, e.message); continue; }
  const version = b.subarray(0, 6).toString("latin1");
  const objects = c.assemble("AcDb:AcDbObjects");
  const rows = objectMap(c.assemble("AcDb:Handles"));

  const twinName = TWINS[name];
  const twinMText = new Map();
  const twinSpline = new Map();
  if (twinName) {
    const text = readFileSync(DIR + twinName, "latin1");
    for (const rec of dxfRecords(text, new Set(["MTEXT", "SPLINE"]))) {
      const handle = parseInt(first(rec, "5") ?? "0", 16);
      if (rec.name === "MTEXT") {
        twinMText.set(handle, {
          insertion: [first(rec, "10"), first(rec, "20"), first(rec, "30")].map(Number),
          height: Number(first(rec, "40")),
          rectWidth: Number(first(rec, "41")),
          rectHeight: Number(first(rec, "46")),
          attachment: Number(first(rec, "71")),
          drawingDirection: Number(first(rec, "72")),
          linespacingStyle: Number(first(rec, "73")),
          linespacingFactor: Number(first(rec, "44")),
          text: (every(rec, "3").join("") + (first(rec, "1") ?? "")),
        });
      } else {
        const knots = every(rec, "40").map(Number);
        const cx = every(rec, "10").map(Number), cy = every(rec, "20").map(Number), cz = every(rec, "30").map(Number);
        const fx = every(rec, "11").map(Number), fy = every(rec, "21").map(Number), fz = every(rec, "31").map(Number);
        twinSpline.set(handle, {
          flags: Number(first(rec, "70")), degree: Number(first(rec, "71")),
          numKnots: Number(first(rec, "72")), numControl: Number(first(rec, "73")), numFit: Number(first(rec, "74") ?? "0"),
          knotFirst: knots[0], knotLast: knots[knots.length - 1],
          controlFirst: cx.length ? [cx[0], cy[0], cz[0]] : null,
          controlLast: cx.length ? [cx[cx.length - 1], cy[cy.length - 1], cz[cz.length - 1]] : null,
          fitFirst: fx.length ? [fx[0], fy[0], fz[0]] : null,
          fitLast: fx.length ? [fx[fx.length - 1], fy[fy.length - 1], fz[fz.length - 1]] : null,
          weights: every(rec, "41").length,
        });
      }
    }
  }

  const mtextBlobs = [], mtext = [];
  const splineAll = [];
  let mAt = 0;
  const stat = { objects: rows.length, spline: 0, mtext: 0, splineScenario2: 0, splineOverride: 0, splineWeighted: 0, splineRational: 0, splinePeriodic: 0, splineClosed: 0, splineDegrees: {}, splineKnotIdentity: 0, splineKnotIdentityFail: 0, splineComplete: 0, splineWithStream: 0, mtextComplete: 0, mtextBackground: 0, mtextColumns: 0, mtextAnnotative: 0, mtextNotAnnotative: 0, mtextRectHeight: 0, mtextLongForm: 0, mtextLinespacing: {} };
  for (const row of rows) {
    const bytes = objectBytes(objects, row.offset);
    const type = splineHeadType(bytes);
    if (type === 36) {
      const s = readSpline(bytes, version);
      stat.spline++;
      if (s.scenario === 2) stat.splineScenario2++;
      if (s.stated !== s.scenario) stat.splineOverride++;
      if (s.weighted) stat.splineWeighted++;
      if (s.rational) stat.splineRational++;
      if (s.periodic) stat.splinePeriodic++;
      if (s.closed) stat.splineClosed++;
      stat.splineDegrees[s.degree] = (stat.splineDegrees[s.degree] ?? 0) + 1;
      if (s.scenario === 1) { if (s.knots.length === s.control.length + s.degree + 1) stat.splineKnotIdentity++; else stat.splineKnotIdentityFail++; }
      if (s.end === s.want) stat.splineComplete++; else throw new Error(`${name} SPLINE ${row.handle.toString(16)} ended at ${s.end}, the data stream at ${s.want}`);
      if (s.hasStream) stat.splineWithStream++;
      splineAll.push({ handle: row.handle, offset: row.offset, length: bytes.length, s });
    } else if (type === 44) {
      const m = readMText(bytes, version);
      stat.mtext++;
      if (m.end === m.want) stat.mtextComplete++; else throw new Error(`${name} MTEXT ${row.handle.toString(16)} ended at ${m.end}, the string stream at ${m.want}`);
      if (m.stringsEnd !== m.stringsWant) throw new Error(`${name} MTEXT ${row.handle.toString(16)} holds more than one string`);
      if (m.hasBackground) stat.mtextBackground++;
      if (m.notAnnotative) { stat.mtextNotAnnotative++; if (m.notAnnotative.columnType !== 0) stat.mtextColumns++; } else if (R2018(version)) stat.mtextAnnotative++;
      if (m.rectHeight !== 0) stat.mtextRectHeight++;
      if (m.form === "long") stat.mtextLongForm++;
      stat.mtextLinespacing[m.linespacingStyle] = (stat.mtextLinespacing[m.linespacingStyle] ?? 0) + 1;
      mtextBlobs.push(bytes);
      mtext.push({ handle: row.handle, at: mAt, length: bytes.length, twin: twinMText.get(row.handle) ?? null });
      mAt += bytes.length;
    }
  }

  /**
   * ⚠ The SPLINE sample is an ARITHMETIC rule, so nothing is chosen for
   * passing: every spline that takes a branch the corpus is nearly blind to
   * (scenario 2, closed, weighted, rational, periodic, degree other than 3),
   * plus every Nth of the remainder.
   */
  const special = (s) => s.scenario === 2 || s.closed || s.weighted || s.rational || s.periodic || s.degree !== 3;
  const interesting = splineAll.filter((x) => special(x.s));
  const rest = splineAll.filter((x) => !special(x.s));
  const step = Math.max(1, Math.ceil(rest.length / 40));
  const sampled = [...interesting, ...rest.filter((_, i) => i % step === 0)].sort((a, b) => a.handle - b.handle);
  const splineBlobs = []; const splines = []; let sAt = 0;
  for (const x of sampled) {
    const bytes = objectBytes(objects, x.offset);
    splineBlobs.push(bytes);
    splines.push({
      handle: x.handle, at: sAt, length: bytes.length,
      scenario: x.s.scenario, stated: x.s.stated, degree: x.s.degree,
      numKnots: x.s.knots.length, numControl: x.s.control.length, numFit: x.s.fit.length,
      closed: x.s.closed, weighted: x.s.weighted,
      twin: twinSpline.get(x.handle) ?? null,
    });
    sAt += bytes.length;
  }

  census[name] = stat;
  out.push({
    name, version, sha256: createHash("sha256").update(b).digest("hex"),
    twin: twinName ?? null,
    mtextPopulation: stat.mtext, mtextObjects: Buffer.concat(mtextBlobs).toString("base64"), mtext,
    splinePopulation: stat.spline, splineObjects: Buffer.concat(splineBlobs).toString("base64"), splines,
  });
  console.error(name, version, "SPLINE", stat.spline, "sampled", splines.length, "MTEXT", stat.mtext);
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
    "Every MTEXT and a sampled SPLINE from the twenty-one .dwg/.dwt files under ~/Dev/Test files/CAD/, " +
    "as WHOLE objects: each blob is [object map offset, object end) of its file's AcDb:AcDbObjects section, CRC excluded. " +
    "Rebuilt by tools/dwgMTextSplineFixture.mjs. " +
    "The container walk, the 23 object map, the 2 bit codes and both entity prescriptions are implemented a SECOND time in the generator " +
    "(a scratchpad copy of tools/dwgObjectFixture.mjs's walk), which shares no code with dwg.ts and refuses to write this file " +
    "if any object's decode fails to land exactly on its data-stream end. `census` counts the WHOLE of each drawing; " +
    "`splines` is a sample of it (every branch-taking spline plus every Nth of the rest), `mtext` is the whole population. " +
    "`twin` is what the drawing's own DXF export says for the same handle, and is null for the eighteen drawings that have no twin.",
  census, corpus, files: out,
}));
console.error("corpus", JSON.stringify(corpus));
