import { describe, expect, it } from "vitest";
import { zipStore } from "./zipStore";
import { readZipEntries } from "./zipRead";

async function buildDeflatedZip(name: string, payload: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate-raw");
  const w = cs.writable.getWriter();
  const copy = new Uint8Array(payload.byteLength);
  copy.set(payload);
  const wp = w.write(copy).then(() => w.close());
  const r = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { value, done } = await r.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  await wp;
  const total = chunks.reduce((a, c) => a + c.byteLength, 0);
  const comp = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    comp.set(c, pos);
    pos += c.byteLength;
  }

  // Build a minimal ZIP with compression method 8
  const nameBytes = new TextEncoder().encode(name);
  const lfhLen = 30 + nameBytes.length + comp.length;
  const cdLen = 46 + nameBytes.length;
  const out = new Uint8Array(lfhLen + cdLen + 22);
  const dv = new DataView(out.buffer);
  // LFH
  dv.setUint32(0, 0x04034b50, true);
  dv.setUint16(4, 20, true);
  dv.setUint16(8, 8, true); // method 8
  dv.setUint32(18, comp.length, true);
  dv.setUint32(22, payload.length, true);
  dv.setUint16(26, nameBytes.length, true);
  out.set(nameBytes, 30);
  out.set(comp, 30 + nameBytes.length);
  // CD
  const cd = lfhLen;
  dv.setUint32(cd, 0x02014b50, true);
  dv.setUint16(cd + 4, 20, true);
  dv.setUint16(cd + 6, 20, true);
  dv.setUint16(cd + 10, 8, true);
  dv.setUint32(cd + 20, comp.length, true);
  dv.setUint32(cd + 24, payload.length, true);
  dv.setUint16(cd + 28, nameBytes.length, true);
  out.set(nameBytes, cd + 46);
  // EOCD
  const eocd = lfhLen + cdLen;
  dv.setUint32(eocd, 0x06054b50, true);
  dv.setUint16(eocd + 8, 1, true);
  dv.setUint16(eocd + 10, 1, true);
  dv.setUint32(eocd + 12, cdLen, true);
  dv.setUint32(eocd + 16, cd, true);
  return out;
}

describe("readZipEntries", () => {
  it("round-trips stored entries produced by writeZip", async () => {
    const a = new TextEncoder().encode("<FixedPage />");
    const b = new Uint8Array([1, 2, 3, 4, 5]);
    const zip = zipStore([
      { name: "Documents\\1\\Pages\\1.fpage", bytes: a },
      { name: "/data/bin.dat", bytes: b },
    ]);
    const res = await readZipEntries(zip);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect([...res.entries.keys()]).toEqual(["Documents/1/Pages/1.fpage", "data/bin.dat"]);
    expect(new TextDecoder().decode(res.entries.get("Documents/1/Pages/1.fpage"))).toBe("<FixedPage />");
    expect([...res.entries.get("data/bin.dat")!]).toEqual([1, 2, 3, 4, 5]);
  });

  it("decompresses method 8 (deflate-raw) entries", async () => {
    const text = "hello dwfx ".repeat(200);
    const raw = new TextEncoder().encode(text);
    const zip = await buildDeflatedZip("Documents/1/Pages/1.fpage", raw);
    const res = await readZipEntries(zip);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(new TextDecoder().decode(res.entries.get("Documents/1/Pages/1.fpage"))).toBe(text);
  });

  it("refuses non-ZIP and truncated archives cleanly", async () => {
    const notZip = await readZipEntries(new TextEncoder().encode("not a zip"));
    expect(notZip).toEqual({ ok: false, refusal: "notZip" });

    const valid = zipStore([{ name: "a.txt", bytes: new Uint8Array([65, 66]) }]);
    const truncated = await readZipEntries(valid.subarray(0, valid.length - 10));
    expect(truncated.ok).toBe(false);
  });
});
