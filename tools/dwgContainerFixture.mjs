/**
 * Rebuild `draft-fixtures/dwg-container-real.json` — the R2004+ CONTAINER, as the
 * reference application writes it, so `dwgContainer.ts` can be asked to reproduce it byte
 * for byte.
 *
 *     node tools/dwgContainerFixture.mjs
 *
 * ⚠ Like `dwgObjectCrcFixture.mjs` this needs `~/Dev/Test files/CAD/`, and the
 * gate never runs it. The fixture it writes is what the suite reads, so
 * `npm test` is green on a machine without the files.
 *
 * ## ⚠⚠ THE CONTAINER WALK HERE IS A SECOND IMPLEMENTATION, ON PURPOSE
 *
 * The decompression, the page map and the section map below are
 * `dwgObjectCrcFixture.mjs`'s, which was itself written without reference to
 * `dwg.ts`. **Every FIELD the fixture carries is extracted here, not by Draft's
 * reader**, because a fixture whose inputs come from `dwg.ts` and whose expected
 * output is compared against `dwgContainer.ts` would let a reader and a writer
 * that are wrong in the same direction agree with each other.
 *
 * ## ⛔ WHAT THE FIXTURE CARRIES, AND WHY EACH PART IS THERE
 *
 * | part | selection | why |
 * |---|---|---|
 * | the file header, 0x100 bytes | whole, 3 files | it is 768 bytes in total and every field is in it |
 * | both system pages | whole, 3 files | 6 pages, and the page map's is the one with the second header inside it |
 * | both maps, decompressed | whole, 3 files | the payload writers are checked against these directly |
 * | data pages | a rule, see `SELECTION` | 512 whole pages is 12 MB; all 512 are verified here at generation time |
 * | every padding run | whole, 3 files | the shortest and longest runs are the evidence for the fill |
 *
 * ⚠⚠ **The data-page sample is a sample and the maps are not**, and the sample
 * rule keeps the cases a stride alone would drop: a page whose payload already
 * lands on the 0x20 boundary (padding length 0), one needing the full 31 bytes,
 * the file's first and last data page, and one page from every section — which
 * is what carries the uncompressed sections, where `Compressed` is 1 and the
 * page is raw bytes. A sample of only large compressed pages would let a wrong
 * padding rule and a wrong uncompressed branch both score 100%.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { corpusPath, extractPath, realName } from "../src/testing/privateRoot.ts";

const DIR = corpusPath();
const FILES = ["basement.dwg", realName("6200-004 GUEST ROOM.dwg"), "Amalagtive_template.dwt"];
const OUT = extractPath("dwg-container-real.json");

/** ⚠ Arithmetic, not judgement — no page was chosen for passing. */
const SELECTION = {
  /** A prime, so it cannot lock onto any period in the section or page order. */
  stride: 37,
  /** Keeps the fixture under a megabyte; the stride pays for the boundary cases. */
  maxCompressedSize: 4096,
  alsoFirstAndLast: true,
  alsoEverySection: true,
  alsoEveryPaddingExtreme: true,
};

const magic = (n) => {
  const out = Buffer.alloc(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
    out[i] = (seed >>> 0x10) & 0xff;
  }
  return out;
};

/** Section 4.7, written independently of `dwg.ts`. */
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
  const two = () => { const f = src[i++], s = src[i++]; return [(f >> 2) | (s << 6), f & 3]; };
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

/** Section 4.2's checksum, written out rather than imported. */
function adler(seed, data) {
  let s1 = seed & 0xffff, s2 = (seed >>> 16) & 0xffff, i = 0;
  while (i < data.length) {
    const end = i + Math.min(data.length - i, 0x15b0);
    for (; i < end; i++) { s1 += data[i]; s2 += s1; }
    s1 %= 0xfff1; s2 %= 0xfff1;
  }
  return ((s2 << 16) | (s1 & 0xffff)) >>> 0;
}

/** Section 2.14.2's CRC-32, table-free so the generator shares no code with the writer. */
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

const b64 = (b) => Buffer.from(b).toString("base64");

const out = [];
let totalPages = 0, totalPadded = 0, totalSystemPages = 0;

for (const name of FILES) {
  const b = readFileSync(DIR + name);

  /* ---- the system header ---- */
  const key = magic(0x6c);
  const plain = Buffer.from(Uint8Array.from(b.subarray(0x80, 0x80 + 0x6c), (x, i) => x ^ key[i]));
  if (plain.subarray(0, 11).toString("latin1") !== "AcFssFcAJMB") {
    throw new Error(`${name}: the system header did not decrypt — refusing to write a fixture`);
  }
  const zeroed = Buffer.from(plain);
  zeroed.writeUInt32LE(0, 0x68);
  if (crc32(zeroed) !== plain.readUInt32LE(0x68)) {
    throw new Error(`${name}: the system header CRC-32 does not reproduce`);
  }
  const secondHeaderAddress = Number(plain.readBigUInt64LE(0x34));
  if (secondHeaderAddress + 0x6c !== b.length) {
    throw new Error(`${name}: the file does not end 0x6c bytes after the second header`);
  }
  if (Buffer.compare(b.subarray(0x80, 0x80 + 0x6c), b.subarray(secondHeaderAddress, secondHeaderAddress + 0x6c)) !== 0) {
    throw new Error(`${name}: the two copies of the system header differ`);
  }

  /* ---- the page map ---- */
  const pageMapAddress = Number(plain.readBigUInt64LE(0x54)) + 0x100;
  const sectionMapId = plain.readUInt32LE(0x5c);
  const pmCompressed = b.subarray(pageMapAddress + 20, pageMapAddress + 20 + b.readUInt32LE(pageMapAddress + 8));
  const pm = inflate(pmCompressed, b.readUInt32LE(pageMapAddress + 4));
  const pages = new Map();
  const pageRows = [];
  let address = 0x100;
  for (let i = 0; i + 8 <= pm.length; ) {
    const number = pm.readInt32LE(i);
    const size = pm.readInt32LE(i + 4);
    i += 8;
    if (number < 0) throw new Error(`${name}: a gap row — this generator has never seen one`);
    pages.set(number, { address, size });
    pageRows.push({ number, size, address });
    address += size;
  }
  if (pageRows.length !== plain.readUInt32LE(0x40)) {
    throw new Error(`${name}: the page map has ${pageRows.length} rows and declares ${plain.readUInt32LE(0x40)}`);
  }

  /* ---- the section map ---- */
  const sm = pages.get(sectionMapId);
  const smCompressed = b.subarray(sm.address + 20, sm.address + 20 + b.readUInt32LE(sm.address + 8));
  const info = inflate(smCompressed, b.readUInt32LE(sm.address + 4));
  const sections = [];
  const count = info.readUInt32LE(0);
  let j = 20;
  for (let d = 0; d < count; d++) {
    const size = Number(info.readBigUInt64LE(j));
    const pageCount = info.readUInt32LE(j + 0x08);
    const maxPageSize = info.readUInt32LE(j + 0x0c);
    const compressed = info.readUInt32LE(j + 0x14);
    const id = info.readUInt32LE(j + 0x18);
    const encrypted = info.readUInt32LE(j + 0x1c);
    const raw = info.subarray(j + 0x20, j + 0x20 + 64);
    const end = raw.indexOf(0);
    const sectionName = raw.subarray(0, end < 0 ? 64 : end).toString("latin1");
    if (id !== (d === 0 ? 0 : count - d)) {
      throw new Error(`${name}: description ${d} carries id ${id}, not the positional one`);
    }
    j += 0x20 + 64;
    const list = [];
    for (let q = 0; q < pageCount; q++) {
      list.push({
        number: info.readUInt32LE(j),
        size: info.readUInt32LE(j + 4),
        offset: Number(info.readBigUInt64LE(j + 8)),
      });
      j += 16;
    }
    sections.push({ name: sectionName, size, maxPageSize, compressed, id, encrypted, pages: list });
  }
  if (j !== info.length) throw new Error(`${name}: the section map has ${info.length - j} unread bytes`);

  /* ---- every data page, verified; a sample, checked in ---- */
  const all = [];
  for (const s of sections) {
    for (const p of s.pages) {
      const at = pages.get(p.number).address;
      const declared = pages.get(p.number).size;
      const mask = (0x4164536b ^ at) >>> 0;
      const w = (k) => (b.readUInt32LE(at + k * 4) ^ mask) >>> 0;
      if (w(0) !== 0x4163043b) throw new Error(`${name}: page ${p.number} is not a data page`);
      const compressedSize = w(2);
      const onDiskSize = w(3);
      const startOffset = w(4);
      if (w(5) !== 0) throw new Error(`${name}: page ${p.number} has a non-zero start offset high word`);
      if (startOffset !== p.offset) throw new Error(`${name}: page ${p.number} and the section map disagree`);
      if (onDiskSize !== declared) throw new Error(`${name}: page ${p.number} declares two different sizes`);
      // The two chained checksums, over the PLAINTEXT header.
      const hdr = Buffer.alloc(32);
      for (let k = 0; k < 8; k++) hdr.writeUInt32LE(w(k), k * 4);
      const payload = b.subarray(at + 32, at + 32 + compressedSize);
      const dataChecksum = adler(0, payload);
      const hz = Buffer.from(hdr);
      hz.writeUInt32LE(0, 24);
      if (dataChecksum !== w(7) || adler(dataChecksum, hz) !== w(6)) {
        throw new Error(`${name}: page ${p.number}'s checksums do not reproduce`);
      }
      // The padding, and the rule that produces its length.
      const used = 32 + compressedSize;
      const padLength = (32 - (used % 32)) % 32;
      if (used + padLength !== declared) {
        throw new Error(`${name}: page ${p.number} is ${declared} bytes, not ${used + padLength}`);
      }
      const pad = b.subarray(at + used, at + used + padLength);
      if (Buffer.compare(pad, magic(padLength)) !== 0) {
        throw new Error(`${name}: page ${p.number}'s padding is not the magic number sequence`);
      }
      totalPages++;
      if (padLength > 0) totalPadded++;
      all.push({
        number: p.number, at, declared, sectionNumber: w(1), compressedSize,
        startOffset, padLength, sectionName: s.name, compressed: s.compressed,
        bytes: b.subarray(at, at + declared),
      });
    }
  }

  const picked = new Map();
  const keep = (p) => { if (p) picked.set(p.at, p); };
  const small = all.filter((p) => p.compressedSize <= SELECTION.maxCompressedSize);
  for (let i = 0; i < small.length; i += SELECTION.stride) keep(small[i]);
  if (SELECTION.alsoFirstAndLast) {
    const byAddress = [...all].sort((x, y) => x.at - y.at);
    keep(byAddress[0]);
    keep(byAddress[byAddress.length - 1]);
  }
  if (SELECTION.alsoEverySection) {
    for (const s of sections) {
      if (s.pages.length === 0) continue;
      const mine = all.filter((p) => p.sectionName === s.name);
      keep(mine.reduce((m, p) => (p.compressedSize < m.compressedSize ? p : m)));
    }
  }
  if (SELECTION.alsoEveryPaddingExtreme) {
    for (const want of [0, 1, 31]) {
      const mine = all.filter((p) => p.padLength === want && p.compressedSize <= SELECTION.maxCompressedSize);
      if (mine.length > 0) keep(mine[0]);
    }
  }
  const sample = [...picked.values()].sort((x, y) => x.at - y.at);

  /* ---- the two system pages, whole ---- */
  const systemPages = [];
  for (const [label, at, type, payload, flat] of [
    ["sectionMap", sm.address, 0x4163003b, smCompressed, info],
    ["pageMap", pageMapAddress, 0x41630e3b, pmCompressed, pm],
  ]) {
    const declared = pages.get(label === "pageMap" ? plain.readUInt32LE(0x50) : sectionMapId).size;
    const head = b.subarray(at, at + 20);
    const zeroedHead = Buffer.from(head);
    zeroedHead.writeUInt32LE(0, 16);
    if (adler(adler(0, zeroedHead), payload) !== head.readUInt32LE(16)) {
      throw new Error(`${name}: the ${label} page checksum does not reproduce`);
    }
    // Section 4.3's trailing chunk: the page's type, compression 2, everything else zero.
    const trailer = b.subarray(at + 20 + payload.length, at + 20 + payload.length + 20);
    const want = Buffer.alloc(20);
    want.writeUInt32LE(type, 0);
    want.writeUInt32LE(2, 12);
    if (Buffer.compare(trailer, want) !== 0) {
      throw new Error(`${name}: the ${label} page has no trailing header chunk`);
    }
    totalSystemPages++;
    systemPages.push({
      label, at, declared, type,
      decompressedSize: flat.length,
      compressedSize: payload.length,
      checksum: head.readUInt32LE(16),
      /** Header, payload and trailing chunk — everything the writer must produce. */
      written: b64(b.subarray(at, at + 20 + payload.length + 20)),
      /** The map's own bytes, so the payload writers are checked without the compressor. */
      payload: b64(flat),
    });
  }

  out.push({
    name,
    version: b.subarray(0, 6).toString("latin1"),
    sha256: createHash("sha256").update(b).digest("hex"),
    fileLength: b.length,
    /** The whole 0x100 bytes, system header and magic tail included. */
    fileHeader: b64(b.subarray(0, 0x100)),
    secondHeaderAddress,
    systemHeader: {
      lastPageId: plain.readUInt32LE(0x28),
      lastPageEndAddress: Number(plain.readBigUInt64LE(0x2c)),
      secondHeaderAddress,
      gapAmount: plain.readUInt32LE(0x3c),
      pageAmount: plain.readUInt32LE(0x40),
      pageMapId: plain.readUInt32LE(0x50),
      pageMapAddress,
      sectionMapId,
      pageArraySize: plain.readUInt32LE(0x60),
      gapArraySize: plain.readUInt32LE(0x64),
    },
    fileHeaderFields: {
      signature: b.subarray(0, 6).toString("latin1"),
      maintenance: b[0x0b],
      unknownByte: b[0x0c],
      applicationVersion: b[0x11],
      applicationMaintenance: b[0x12],
      codepage: b.readUInt16LE(0x13),
      reserved15: [b[0x15], b[0x16], b[0x17]],
      securityFlags: b.readUInt32LE(0x18),
      previewAddress: b.readUInt32LE(0x0d),
      summaryInfoAddress: b.readUInt32LE(0x20),
      vbaProjectAddress: b.readUInt32LE(0x24),
      appInfoAddress: b.readUInt32LE(0x2c),
      appInfoHistoryAddress: b.readUInt32LE(0x30),
      /** ⚠ Captured and NOT explained — see the note in `dwgContainer.ts`. */
      unexplained: [0x34, 0x38, 0x3c, 0x40].map((o) => b.readUInt32LE(o)),
      /** ⚠ Everything from 0x44 to 0x80 is zero in all three; the vacuity check reads this. */
      tailIsZero: b.subarray(0x44, 0x80).every((x) => x === 0),
    },
    pageRows: pageRows.map((r) => ({ number: r.number, size: r.size })),
    sections: sections.map((s) => ({
      name: s.name, size: s.size, maxPageSize: s.maxPageSize,
      compressed: s.compressed, id: s.id, encrypted: s.encrypted, pages: s.pages,
    })),
    systemPages,
    dataPageCount: all.length,
    dataPages: sample.map((p) => ({
      number: p.number, at: p.at, declared: p.declared, sectionNumber: p.sectionNumber,
      compressedSize: p.compressedSize, startOffset: p.startOffset, padLength: p.padLength,
      sectionName: p.sectionName, compressed: p.compressed, bytes: b64(p.bytes),
    })),
  });
  console.log(
    `${name}: ${all.length} data pages (${sample.length} sampled), ${pageRows.length} page rows, ` +
      `${sections.length} descriptions — all verified`,
  );
}

writeFileSync(OUT, JSON.stringify(out, null, 0));
console.log(
  `verified ${totalPages} data pages (${totalPadded} padded), ${totalSystemPages} system pages, ` +
    `3 system headers and 3 second copies`,
);
