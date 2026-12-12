import { describe, expect, test } from "vitest";
import { embeddingOf } from "./fontEmbedding";

/**
 * The OS/2 `fsType` rule on SYNTHETIC faces — one per bit that matters, so each
 * branch of `embeddingOf` is pinned without depending on which fonts a host has.
 * `plotFontEmbed.test.ts` runs the same rule through a real plot.
 */

/** A one-face sfnt: TrueType header, the given tables, their data after. */
function sfnt(tables: { tag: string; data: number[] }[]): Uint8Array {
  const head = 12 + 16 * tables.length;
  const total = head + tables.reduce((a, t) => a + ((t.data.length + 3) & ~3), 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, tables.length);
  let at = head;
  tables.forEach((t, i) => {
    const r = 12 + 16 * i;
    for (let k = 0; k < 4; k++) out[r + k] = t.tag.charCodeAt(k);
    view.setUint32(r + 8, at);
    view.setUint32(r + 12, t.data.length);
    out.set(t.data, at);
    at += (t.data.length + 3) & ~3;
  });
  return out;
}

/** An OS/2 table carrying `fsType` at its offset 8 (version, xAvgCharWidth,
 *  usWeightClass, usWidthClass precede it). */
const os2 = (fsType: number) => ({
  tag: "OS/2",
  data: [0, 4, 0, 0, 1, 144, 0, 5, fsType >> 8, fsType & 0xff, 0, 0],
});
const withFsType = (fsType: number) => embeddingOf(sfnt([{ tag: "head", data: [0, 1, 0, 0] }, os2(fsType)]));

describe("OS/2 fsType — may this face be embedded", () => {
  test("⚠ the control: installable (0) embeds, and may be subset", () => {
    expect(withFsType(0x0000)).toEqual({ embeddable: true, noSubset: false });
  });

  test("⛔ Restricted License (bit 1) is NOT embedded", () => {
    expect(withFsType(0x0002)).toEqual({ embeddable: false, noSubset: false });
  });

  test("Preview & Print (bit 2) and Editable (bit 3) embed", () => {
    expect(withFsType(0x0004)?.embeddable).toBe(true);
    expect(withFsType(0x0008)?.embeddable).toBe(true);
  });

  test("⚠⚠ bits set TOGETHER: the least restrictive wins, as the spec directs", () => {
    // Restricted + Preview & Print, and Restricted + Editable — both in the wild.
    expect(withFsType(0x0006)?.embeddable).toBe(true);
    expect(withFsType(0x000a)?.embeddable).toBe(true);
  });

  test("⛔ bitmap embedding only (bit 9) is NOT embedded — there are no outlines to send", () => {
    expect(withFsType(0x0200)?.embeddable).toBe(false);
    expect(withFsType(0x0204)?.embeddable).toBe(false);
  });

  test("no subsetting (bit 8) embeds WHOLE", () => {
    expect(withFsType(0x0100)).toEqual({ embeddable: true, noSubset: true });
    expect(withFsType(0x0104)).toEqual({ embeddable: true, noSubset: true });
  });

  test("⚠ NO OS/2 table means installable — its absence is what the spec says", () => {
    expect(embeddingOf(sfnt([{ tag: "head", data: [0, 1, 0, 0] }]))).toEqual({
      embeddable: true,
      noSubset: false,
    });
  });

  test("⛔ bytes that are not one readable face are null — never 'installable'", () => {
    // A collection: Draft's Rust side splits these, so one arriving here was not.
    const ttc = new Uint8Array(16);
    ttc.set([0x74, 0x74, 0x63, 0x66]);
    expect(embeddingOf(ttc)).toBeNull();
    // Cut off: a directory naming an OS/2 table that runs past the end of the
    // bytes. ⚠ Cut by TWO bytes, so `fsType` itself is still readable — the
    // refusal is then the table-length check speaking, not a failed read.
    const whole = sfnt([os2(0)]);
    expect(embeddingOf(whole)?.embeddable, "the control reads").toBe(true);
    expect(embeddingOf(whole.subarray(0, whole.length - 2))).toBeNull();
    // Too short to have a directory at all.
    expect(embeddingOf(new Uint8Array(4))).toBeNull();
  });
});
