import { describe, expect, it } from "vitest";
import { compressDwgType2 } from "./dwgCompress";
import { decompressDwgType2 } from "./dwg";
import { extractPath, itPrivate, privateJson } from "../../testing/privateFixtures";
const samples = privateJson("dwg-container-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-container-real.json")];

/**
 * ⛔⛔ **THE TWO BYTES THAT KEPT EVERY DWG DRAFT EVER WROTE FROM OPENING.**
 *
 * `compressDwgType2` emitted `0x11` and stopped. Every genuinely-compressed
 * stream the reference application writes ends `0x11 0x00 0x00`, with the zeros
 * counted **inside**
 * the declared `compressedSize` — so they are stream content, not padding.
 *
 * ⚠ Proven single-variable on 2026-09-19: `basement.dwg` with its page map
 * re-encoded by this function was **refused by the reference application**; the
 * same file with `00 00` appended to that one stream **opened**. 2.2 MB, every
 * other byte the reference application's own, and a payload
 * `dwgContainer.test.ts` already proves we
 * reproduce byte for byte — so the two bytes were the only thing that moved.
 *
 * ⚠⚠ **The corpus figure is RE-DERIVED here, not quoted.** "27 of 27" is a
 * measurement and measurements rot silently, so this reads the committed
 * fixture every run: the day the fixture changes shape the count changes with
 * it, instead of a sentence in a docblock going quietly stale.
 */
describe("⛔ every type-2 stream ends 0x11 0x00 0x00", () => {
  /** base64 to bytes without `Buffer`, which would need `@types/node`. */
  function bytesOf(b64: string): Uint8Array {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
    return out;
  }
  const tailHex = (b: Uint8Array): string =>
    [...b.subarray(b.length - 3)].map((x) => x.toString(16).padStart(2, "0")).join("");

  type Page = { compressed: number; compressedSize: number; bytes: string };
  type SysPage = { label: string; payload: string };
  const FILES = samples as unknown as {
    name: string;
    dataPages: Page[];
    systemPages: SysPage[];
  }[];

  /**
   * ⚠ `bytes` is the WHOLE page including its 32-byte header. Reading the tail
   * without that offset lands three bytes early and returns `00 00 00`, which
   * is page padding, looks like a finding, and is not one. It cost a wrong
   * answer before it cost a right one.
   */
  const PAGE_HEADER = 32;

  itPrivate("⛔ the reference application's own streams do, and the count is measured rather than asserted", PRIVATE, () => {
    const tails = new Map<string, number>();
    for (const f of FILES)
      for (const p of f.dataPages) {
        if (p.compressed !== 2) continue; // 1 means the page carries raw bytes
        const stream = bytesOf(p.bytes).subarray(0, PAGE_HEADER + p.compressedSize);
        const tail = tailHex(stream);
        tails.set(tail, (tails.get(tail) ?? 0) + 1);
      }
    const total = [...tails.values()].reduce((a, c) => a + c, 0);
    expect(
      total,
      "no compressed data pages in the fixture — it changed shape and this test is now blind",
    ).toBeGreaterThan(20);
    expect(
      [...tails.keys()],
      `the reference application's streams no longer all end 11 00 00: ${JSON.stringify([...tails])}`,
    ).toEqual(["110000"]);
  });

  itPrivate("⛔ and so does ours, on every payload the corpus gives us", PRIVATE, () => {
    let checked = 0;
    for (const f of FILES)
      for (const sp of f.systemPages) {
        const plain = bytesOf(sp.payload);
        const stream = compressDwgType2(plain);
        expect(tailHex(stream), `${f.name} ${sp.label}: our stream does not end 11 00 00`).toBe(
          "110000",
        );
        // ⚠ and it must still decode to exactly what went in — a terminator
        // that broke the round trip would satisfy the line above.
        expect(decompressDwgType2(stream, plain.length)).toEqual(plain);
        checked++;
      }
    expect(checked, "no payloads checked — this test passed on nothing").toBeGreaterThanOrEqual(6);
  });

  /** ⚠ The smallest legal input, where an off-by-two is easiest to miss. */
  it("⚠ a 4-byte payload ends the same way", () => {
    const stream = compressDwgType2(new Uint8Array([1, 2, 3, 4]));
    expect(tailHex(stream)).toBe("110000");
    expect(decompressDwgType2(stream, 4)).toEqual(new Uint8Array([1, 2, 3, 4]));
  });
});
