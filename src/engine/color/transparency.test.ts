import { describe, expect, it } from "vitest";
import {
  BY_BLOCK_TRANSPARENCY_WORD,
  decodeTransparency,
  encodeTransparency,
} from "./transparency";

/**
 * The 32-bit transparency word, which DXF and DWG both carry and Draft read in
 * neither.
 *
 * ⚠⚠ **Every one of these cases is a way to be WRONG AND PLAUSIBLE.** The word
 * is mostly zeroes, the interesting byte is at the far end, and the two flag
 * values decode to a number if you let them — so a reader with the layout
 * inverted, or with the flag ignored, produces transparencies rather than
 * errors, and the drawing still opens.
 *
 * ⚠ The expected values were taken from the format and CHECKED against `ezdxf`
 * 1.4.4 on the real corpus, an implementation sharing no code with this one.
 */
describe("the transparency word", () => {
  it("⚠⚠ byte 0 is an ALPHA, so 0xff is OPAQUE and not invisible", () => {
    /**
     * ⚠⚠ **THE INVERSION THAT DELETES A DRAWING.** `0x020000ff` is what a file
     * writes for "no transparency"; a reader taking the byte as a transparency
     * reads 255/255 = fully invisible. It is the COMMON word, so that reader
     * does not tint one watermark — it empties the sheet.
     */
    expect(decodeTransparency(0x020000ff)).toEqual({ kind: "value", transparency: 0 });
    expect(decodeTransparency(0x02000000)).toEqual({ kind: "value", transparency: 1 });
  });

  it("the one real value in the corpus decodes to a half", () => {
    // `TBLK-TEXT-NOT FOR CONSTRUCTION` in `basement_v1.dxf` and in
    // `Amalagtive_template.dxf`. ezdxf reads 0.5019607843137255 from the same
    // bytes.
    const d = decodeTransparency(0x0200007f);
    expect(d.kind).toBe("value");
    expect(d.kind === "value" && d.transparency).toBeCloseTo(0.50196, 5);
  });

  it("⚠⚠ a word WITHOUT the value flag is not a value, however low its byte", () => {
    /**
     * ⚠⚠ **29 of `basement_v1.dxf`'s 30 transparency-bearing layers hold
     * `0x00000000`.** A reader that masked the low byte unconditionally would
     * call every one of them 100% transparent — so the drawing would open with
     * almost everything invisible, from a file that says nothing is.
     */
    expect(decodeTransparency(0x00000000)).toEqual({ kind: "byLayer" });
    expect(decodeTransparency(0x01000000)).toEqual({ kind: "byBlock" });
    expect(BY_BLOCK_TRANSPARENCY_WORD).toBe(0x01000000);
  });

  it("⚠ ByBlock is not ByLayer, and the corpus is ENTIRELY ByBlock", () => {
    // All 1,231 entity-level 440 groups across the three real drawings. A codec
    // collapsing the two flags would be indistinguishable from this one on
    // every file in the corpus and wrong on the first file that overrides.
    expect(decodeTransparency(0x01000000)).not.toEqual(decodeTransparency(0x00000000));
  });

  it("an unknown flag decodes as ByLayer rather than throwing", () => {
    // A transparency nobody can parse is a property, not a broken file.
    expect(decodeTransparency(0x04000000)).toEqual({ kind: "byLayer" });
  });

  it("⚠ encodes with the VALUE flag set — a bare alpha byte would read ByLayer", () => {
    expect(encodeTransparency(0) >>> 0).toBe(0x020000ff);
    expect(encodeTransparency(1) >>> 0).toBe(0x02000000);
  });

  it("⚠⚠ every word a file can hold survives a round trip", () => {
    /**
     * ⚠ All 256 alphas, not a sample. The encoder ROUNDS where `ezdxf`
     * truncates, and truncation loses exactly the words whose decoded value
     * lands just under a 1/255 boundary — a defect no single hand-picked value
     * is likely to sit on.
     */
    for (let alpha = 0; alpha <= 255; alpha++) {
      const word = (0x02000000 | alpha) >>> 0;
      const d = decodeTransparency(word);
      expect(d.kind).toBe("value");
      if (d.kind !== "value") continue;
      expect(encodeTransparency(d.transparency) >>> 0, `alpha ${alpha}`).toBe(word);
    }
  });

  it("clamps rather than emitting a word outside the byte", () => {
    // A number typed out of range is not unexpressible; it is the nearest legal
    // one. The failure mode this prevents is a word whose high byte has been
    // stamped on by an overflowing alpha.
    expect(encodeTransparency(-3) >>> 0).toBe(0x020000ff);
    expect(encodeTransparency(9) >>> 0).toBe(0x02000000);
  });
});
