/**
 * Rebuild `draft-fixtures/dwg-headers-real.json` from the three real drawings.
 *
 * ⚠ The fixture is CHECKED IN rather than read at test time, per
 * `bsplineKernelOracle.test.ts`: `~/Dev/Test files/CAD/` exists on one machine,
 * and a test that needs it skips silently everywhere else. This script is the
 * only thing that needs the path, and it is not run by the gate.
 *
 *     node tools/dwgHeaderFixture.mjs
 *
 * ⚠ `pageMapAddress` is produced by the decode it is later compared against, so
 * it is a regression PIN and not an oracle. `dwgRealHeaders.test.ts` says so.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, extractPath, realName } from "../src/testing/privateRoot.ts";

const DIR = corpusPath();
const FILES = ["basement.dwg", realName("6200-004 GUEST ROOM.dwg"), "Amalagtive_template.dwt"];
const HEAD_BYTES = 1024;

/** The published specification's keystream for the R2004+ system header. */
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
 * Decompress a type-2 payload, enough to walk the page map. ⚠ A SECOND
 * implementation of §4.7, deliberately: if this and `dwg.ts` ever disagree, the
 * fixture stops matching and someone finds out. A generator that imported the
 * reader could only ever confirm the reader against itself.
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

/** §4.6: a data page's 32-byte header is XORed with a mask keyed on its address. */
function dataHeader(b, addr) {
  const mask = (0x4164536b ^ addr) >>> 0;
  const w = [];
  for (let j = 0; j < 8; j++) w.push((b.readUInt32LE(addr + j * 4) ^ mask) >>> 0);
  if (w[0] !== 0x4163043b) throw new Error(`no data page at 0x${addr.toString(16)}`);
  return { compressed: w[2], onDisk: w[3], startOffset: w[4] };
}

/** The raw page bytes for named sections, plus what the section map says about them. */
function dataPagesOf(b, plain, names) {
  const pageMapAddress = Number(plain.readBigUInt64LE(0x54)) + 0x100;
  const sectionMapId = plain.readUInt32LE(0x5c);
  const pmDec = b.readUInt32LE(pageMapAddress + 4);
  const pmCmp = b.readUInt32LE(pageMapAddress + 8);
  const map = inflate(b.subarray(pageMapAddress + 20, pageMapAddress + 20 + pmCmp), pmDec);
  const rows = [];
  let address = 0x100, i = 0;
  while (i + 8 <= map.length) {
    const number = map.readInt32LE(i), size = map.readInt32LE(i + 4);
    i += 8;
    if (number < 0) i += 16;
    rows.push({ number, size, address });
    address += Math.abs(size);
  }
  const sm = rows.find((r) => r.number === sectionMapId);
  const smDec = b.readUInt32LE(sm.address + 4), smCmp = b.readUInt32LE(sm.address + 8);
  const info = inflate(b.subarray(sm.address + 20, sm.address + 20 + smCmp), smDec);
  const count = info.readUInt32LE(0);
  const out = {};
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
    const pages = [];
    for (let q = 0; q < pageCount; q++) {
      pages.push({
        number: info.readUInt32LE(j),
        size: info.readUInt32LE(j + 4),
        offset: Number(info.readBigUInt64LE(j + 8)),
      });
      j += 16;
    }
    if (!names.includes(name) || pages.length !== 1) continue;
    const row = rows.find((r) => r.number === pages[0].number);
    dataHeader(b, row.address); // ⚠ throws if the address is wrong — a fixture must not record a guess
    out[name] = {
      size,
      maxPageSize,
      compressed,
      /**
       * ⚠⚠ The page's REAL file address. §4.6 keys the header's XOR mask on it,
       * so the same bytes at a different address decrypt to garbage — a test
       * must place this page where the file had it.
       */
      address: row.address,
      page: pages[0],
      bytes: b.subarray(row.address, row.address + Math.abs(row.size)).toString("base64"),
    };
  }
  return out;
}

/** The section map page's bytes, found the way the reader finds them. */
function sectionMapPageOf(b, plain) {
  const pageMapAddress = Number(plain.readBigUInt64LE(0x54)) + 0x100;
  const sectionMapId = plain.readUInt32LE(0x5c);
  const dec = b.readUInt32LE(pageMapAddress + 4);
  const cmp = b.readUInt32LE(pageMapAddress + 8);
  const map = inflate(b.subarray(pageMapAddress + 20, pageMapAddress + 20 + cmp), dec);
  let address = 0x100, i = 0, found = null;
  while (i + 8 <= map.length) {
    const number = map.readInt32LE(i), size = map.readInt32LE(i + 4);
    i += 8;
    if (number < 0) i += 16;
    if (number === sectionMapId) { found = { address, size: Math.abs(size) }; break; }
    address += Math.abs(size);
  }
  if (!found) throw new Error("the section map's page is not in the page map");
  return b.subarray(found.address, found.address + found.size);
}

const key = keystream(0x6c);
const out = FILES.map((name) => {
  const b = readFileSync(DIR + name);
  const plain = Buffer.from(Uint8Array.from(b.subarray(0x80, 0x80 + 0x6c), (x, i) => x ^ key[i]));
  if (plain.subarray(0, 11).toString("latin1") !== "AcFssFcAJMB") {
    throw new Error(`${name}: system header did not decrypt — refusing to write a fixture`);
  }
  const pageMapAddress = Number(plain.readBigUInt64LE(0x54)) + 0x100;
  return {
    name,
    byteLength: b.length,
    sha256: createHash("sha256").update(b).digest("hex"),
    headBytes: HEAD_BYTES,
    head: b.subarray(0, HEAD_BYTES).toString("base64"),
    pageMapAddress,
    pageMapHeader: b.subarray(pageMapAddress, pageMapAddress + 32).toString("base64"),
    /**
     * ⚠ The page map's COMPRESSED PAYLOAD, so a test can work on it without the
     * drawings. It is small — 707, 2257 and 613 bytes — because the map is a
     * table of 8-byte records and compresses well.
     */
    pageMapPayload: b
      .subarray(pageMapAddress + 20, pageMapAddress + 20 + b.readUInt32LE(pageMapAddress + 8))
      .toString("base64"),
    /**
     * The first 64 bytes at 0x100 and at 0x1a0. ⚠ These are the CHECK on the
     * first decoded record: page 1's size decodes as 160, and 0x100 + 160 is
     * 0x1a0, where another page begins. A size that predicts where the next page
     * starts is evidence the decode is right; the declared length alone is not.
     */
    at0x100: b.subarray(0x100, 0x140).toString("base64"),
    at0x1a0: b.subarray(0x1a0, 0x1e0).toString("base64"),
    /**
     * ⚠ The SECTION MAP page — header and compressed payload — so a test can
     * decode §4.5's section descriptions without the drawings.
     *
     * ⚠⚠ Its address is NOT in the system header: the header names the page's
     * ID, and the PAGE MAP gives that ID's address. So this generator walks the
     * same two steps the reader does, which is why it is here and not a
     * constant — and why a wrong page map would produce a fixture that fails
     * rather than one that quietly agrees.
     */
    sectionMapPage: sectionMapPageOf(b, plain).toString("base64"),
    /**
     * ⚠⚠ Two DATA section pages, raw and undecrypted, so a test can run the
     * real assembly path on real bytes rather than assert a recorded answer.
     *
     * `AcDb:Header` opens with a sentinel that is BYTE-IDENTICAL in all three
     * drawings, and `AcDb:Template` in the template file decompresses to
     * readable UTF-16 — *"Amalgative"*. **Neither is something a wrong
     * decompressor produces.**
     */
    dataPages: dataPagesOf(b, plain, ["AcDb:Header", "AcDb:Template"]),
  };
});

writeFileSync(extractPath("dwg-headers-real.json"), `${JSON.stringify(out, null, 2)}\n`);
for (const o of out) console.log(`${o.name}: ${o.byteLength} bytes, page map at ${o.pageMapAddress}`);
