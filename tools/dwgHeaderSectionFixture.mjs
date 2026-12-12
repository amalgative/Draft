/**
 * Rebuild `draft-fixtures/dwg-header-real.json` — §9's `AcDb:Header` section, whole,
 * plus the DXF twin's HEADER section in text so the names can be checked
 * without the real files.
 *
 *     node <this file>
 *
 * ⚠⚠ The container walk, §4.7 decompression and page assembly are a SECOND
 * implementation, copied from `tools/dwgObjectFixture.mjs`, which was itself
 * written independently of `dwg.ts`. A generator that imported the reader could
 * only ever confirm the reader against itself.
 *
 * ⚠ Run from the repository root; it writes `draft-fixtures/dwg-header-real.json`.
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

function dxfHeader(path) {
  const txt = readFileSync(path, "latin1");
  const lines = txt.split(/\r?\n/);
  const out = {};
  let i = lines.findIndex((l, k) => l.trim() === "2" && lines[k + 1]?.trim() === "HEADER");
  i += 2;
  let cur = null;
  for (; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    const val = lines[i + 1];
    if (code === "0" && val.trim() === "ENDSEC") break;
    if (code === "9") { cur = val.trim(); out[cur] = []; }
    else if (cur) out[cur].push([code, val.trim()]);
  }
  return out;
}

const ROWS = [
  { dwg: "basement.dwg", dxf: "basement_v1.dxf" },
  { dwg: realName("6200-004 GUEST ROOM.dwg"), dxf: realName("6200-004 GUEST ROOM.dxf") },
  { dwg: "Amalagtive_template.dwt", dxf: "Amalagtive_template.dxf" },
  // ⚠ No twin, and here for ONE reason: it is the only AC1027 (R2013) in the
  // fixture, and R2013 is the generation whose gate adds a field. Without it the
  // `r2013+` gate is exercised by AC1032 alone and the R2010/R2013 boundary is
  // never crossed by anything committed.
  { dwg: "title blocks/X-TBLK-11x17.dwg", dxf: null },
];

const sha = (b) => createHash("sha256").update(b).digest("hex");
const out = [];
for (const { dwg, dxf } of ROWS) {
  const b = readFileSync(DIR + dwg);
  const version = b.subarray(0, 6).toString("latin1");
  const section = open(b).assemble("AcDb:Header");
  const row = {
    file: dwg,
    sha256: sha(b),
    version,
    section: Buffer.from(section).toString("base64"),
  };
  if (dxf) {
    const twin = readFileSync(DIR + dxf);
    const header = dxfHeader(DIR + dxf);
    row.twin = dxf;
    row.twinSha256 = sha(twin);
    row.twinVersion = (header.$ACADVER?.[0] ?? [])[1] ?? null;
    row.twinHeader = header;
  }
  out.push(row);
  console.log(`${dwg} ${version} ${section.length} bytes${dxf ? ` + ${dxf}` : ""}`);
}
writeFileSync(extractPath("dwg-header-real.json"), `${JSON.stringify(out)}\n`);
