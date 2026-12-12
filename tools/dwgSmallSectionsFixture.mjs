/**
 * Rebuild `draft-fixtures/dwg-small-sections.json` — the nine small data sections of
 * §5's eleven, taken whole out of real drawings, plus the values a second
 * source states about them.
 *
 *     node <this file>
 *
 * ⚠⚠ The container walk, §4.7 decompression and page assembly are a THIRD
 * implementation, copied from `tools/dwgHeaderSectionFixture.mjs`, which copied
 * it from `tools/dwgObjectFixture.mjs`, which was written independently of
 * `dwg.ts`. A generator that imported the reader could only ever confirm the
 * reader against itself.
 *
 * ## ⚠⚠ WHY THESE SIX DRAWINGS AND NOT THE OTHER FIFTEEN
 *
 * The corpus is 21 files and **all 21 re-encode byte-identically**; that figure
 * is in `dwgSmallSections.ts` and it is not what this fixture is for. A fixture
 * of fifteen near-identical AC1027 blocks would confirm a wrong hypothesis at
 * 100%. Every row below is here because it is the ONLY file that distinguishes
 * something, and the row says which:
 *
 * | drawing | the only one that |
 * |---|---|
 * | `Amalagtive_template.dwt` | carries a non-empty `AcDb:Template` description — 44 bytes against 6 |
 * | `basement.dwg` | AC1032 with no `AcDb:FileDepList` at all |
 * | `6200-004 GUEST ROOM.dwg` | AC1024, the narrow AuxHeader, and the only BMP preview — every other file writes a PNG under an undocumented code 6 |
 * | `title blocks/X-TBLK-24x36.dwg` | puts the preview at file offset 109,056 where twelve files say 288 and eight say 448, and the only one whose `AcDb:ObjFreeSpace` opens non-zero |
 * | `blocks/AMALGATIVE_Arrow.dwg` | the SHORT case — no `AcDb:SummaryInfo` at all, and the 330-byte AppInfo |
 * | `blocks/AMALGATIVE DETAIL layers.dwg` | an AC1027 file whose AuxHeader reports version 33 — the file and the field disagree, which is what shows the width gate is the FILE |
 *
 * ⚠ Run from the repository root; it writes `draft-fixtures/dwg-small-sections.json`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, extractPath, realName } from "../src/testing/privateRoot.ts";

const DIR = corpusPath();

const keystream = (n) => {
  const out = new Uint8Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
    out[i] = (seed >>> 0x10) & 0xff;
  }
  return out;
};

/** §4.7. ⚠ Byte-for-byte the implementation in `dwgHeaderSectionFixture.mjs`. */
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

/** One header variable out of a DXF, by name. ⚠ A second FORMAT, not a second read. */
function dxfVariable(path, name) {
  const lines = readFileSync(path, "latin1").split(/\r?\n/);
  for (let i = 0; i + 3 < lines.length; i++) {
    if (lines[i].trim() === "9" && lines[i + 1].trim() === name) return lines[i + 3].trim();
    if (lines[i].trim() === "0" && lines[i + 1]?.trim() === "ENDSEC") break;
  }
  return null;
}

const SECTIONS = [
  "AcDb:AuxHeader",
  "AcDb:SummaryInfo",
  "AcDb:AppInfo",
  "AcDb:AppInfoHistory",
  "AcDb:FileDepList",
  "AcDb:ObjFreeSpace",
  "AcDb:Template",
  "AcDb:RevHistory",
  "AcDb:Preview",
];

const ROWS = [
  { dwg: "basement.dwg", dxf: "basement_v1.dxf", why: "AC1032, and the only AC1032 with no AcDb:FileDepList" },
  { dwg: realName("6200-004 GUEST ROOM.dwg"), dxf: realName("6200-004 GUEST ROOM.dxf"), why: "AC1024, the narrow AuxHeader, and the corpus's only BMP preview" },
  { dwg: "Amalagtive_template.dwt", dxf: "Amalagtive_template.dxf", why: "the only non-empty AcDb:Template description" },
  { dwg: "title blocks/X-TBLK-24x36.dwg", dxf: null, why: "the preview at file offset 109,056, and the only non-zero ObjFreeSpace opening word" },
  { dwg: "blocks/AMALGATIVE_Arrow.dwg", dxf: null, why: "the short case — no AcDb:SummaryInfo at all" },
  { dwg: "blocks/AMALGATIVE DETAIL layers.dwg", dxf: null, why: "an AC1027 file whose AuxHeader reports version 33" },
];

const sha = (b) => createHash("sha256").update(b).digest("hex");
const out = [];
for (const { dwg, dxf, why } of ROWS) {
  const b = readFileSync(DIR + dwg);
  const version = b.subarray(0, 6).toString("latin1");
  const { assemble, sections } = open(b);
  const row = {
    file: dwg,
    sha256: sha(b),
    version,
    why,
    /**
     * ⚠⚠ Two values from the FILE HEADER, which no section here can reach and
     * which `docs/formats/DWG_WRITER_GAPS.md` §2.3 lists among the bytes Draft never reads.
     * They are what makes the AuxHeader version and the preview offsets
     * checkable from outside the section walk.
     */
    headerVersionByte: b[0x11],
    headerPreviewOffset: b.readUInt32LE(0x0d),
    sections: {},
  };
  for (const name of SECTIONS) {
    if (!sections.has(name)) continue;
    row.sections[name] = Buffer.from(assemble(name)).toString("base64");
  }
  if (dxf) {
    row.twin = dxf;
    row.twinSha256 = sha(readFileSync(DIR + dxf));
    row.twinLastSavedBy = dxfVariable(DIR + dxf, "$LASTSAVEDBY");
    row.twinMeasurement = dxfVariable(DIR + dxf, "$MEASUREMENT");
    row.twinCreated = dxfVariable(DIR + dxf, "$TDCREATE");
  }
  out.push(row);
  const present = Object.keys(row.sections).length;
  console.log(`${dwg} ${version} ${present}/9 sections${dxf ? ` + ${dxf}` : ""}`);
}
writeFileSync(extractPath("dwg-small-sections.json"), `${JSON.stringify(out)}\n`);
