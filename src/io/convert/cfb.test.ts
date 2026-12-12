import { describe, expect, test } from "vitest";
import { decodeUtf16, isCfbFailure, readCfb } from "./cfb";
import { buildCfb, utf16le, utf16leBom } from "./__fixtures__/cfb";

const ascii = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

describe("the container round-trips against an independent writer", () => {
  test("a stream below the cutoff comes back out of the MINI stream", () => {
    // The path that matters for RVT: `BasicFileInfo` is a few hundred bytes, so
    // it lives in the mini stream and is reached through the mini FAT rather than
    // the main allocation table. A reader that only implemented the main table
    // would find the entry, report its size, and hand back nothing.
    const cfb = readCfb(buildCfb([{ name: "Small", data: ascii("hello") }]));
    if (isCfbFailure(cfb)) throw new Error(cfb.error);

    expect(cfb.version).toBe(3);
    expect(cfb.entries.map((e) => e.path)).toEqual(["Small"]);
    expect(cfb.read("Small")).toEqual(ascii("hello"));
  });

  test("a stream above the cutoff comes back out of the main allocation table", () => {
    // 5000 bytes crosses the 4096 cutoff AND spans several 512-byte sectors, so
    // this covers the chain walk rather than just a single-sector read.
    const data = new Uint8Array(5000).map((_, i) => i & 0xff);
    const cfb = readCfb(buildCfb([{ name: "Big", data }]));
    if (isCfbFailure(cfb)) throw new Error(cfb.error);

    expect(cfb.read("Big")).toEqual(data);
  });

  test("a stream spanning several mini sectors is reassembled in order", () => {
    // 200 bytes is four 64-byte mini sectors with the last one part-used, which is
    // where an off-by-one in the chain walk would show up as scrambled bytes
    // rather than as a failure.
    const data = new Uint8Array(200).map((_, i) => (i * 7) & 0xff);
    const cfb = readCfb(buildCfb([{ name: "Chained", data }]));
    if (isCfbFailure(cfb)) throw new Error(cfb.error);

    expect(cfb.read("Chained")).toEqual(data);
  });

  test("several streams are kept apart", () => {
    const cfb = readCfb(
      buildCfb([
        { name: "One", data: ascii("first") },
        { name: "Two", data: ascii("second") },
        { name: "Three", data: new Uint8Array(4200).fill(9) },
      ]),
    );
    if (isCfbFailure(cfb)) throw new Error(cfb.error);

    expect(cfb.entries.map((e) => e.path).sort()).toEqual(["One", "Three", "Two"]);
    expect(cfb.read("One")).toEqual(ascii("first"));
    expect(cfb.read("Two")).toEqual(ascii("second"));
    expect(cfb.read("Three")?.length).toBe(4200);
  });

  test("a zero-length stream reads as empty rather than as absent", () => {
    const cfb = readCfb(buildCfb([{ name: "Empty", data: new Uint8Array(0) }]));
    if (isCfbFailure(cfb)) throw new Error(cfb.error);

    expect(cfb.entries.map((e) => e.path)).toEqual(["Empty"]);
    // Absent and empty are different answers, and a caller checking `!bytes`
    // would conflate them — hence the explicit length assertion.
    expect(cfb.read("Empty")).toEqual(new Uint8Array(0));
  });

  test("an absent stream reads as null", () => {
    const cfb = readCfb(buildCfb([{ name: "Only", data: ascii("x") }]));
    if (isCfbFailure(cfb)) throw new Error(cfb.error);
    expect(cfb.read("Missing")).toBeNull();
  });

  test("the entry's declared size cuts the last sector", () => {
    // A 5-byte stream occupies a whole 64-byte mini sector, so a reader that
    // returned the sector rather than the size would hand back 59 zeros that look
    // exactly like real data.
    const cfb = readCfb(buildCfb([{ name: "Cut", data: ascii("12345") }]));
    if (isCfbFailure(cfb)) throw new Error(cfb.error);
    expect(cfb.read("Cut")?.length).toBe(5);
  });
});

describe("a broken container is a sentence, not a crash", () => {
  test("bytes that are not a container are refused by name", () => {
    const cfb = readCfb(ascii("not a container at all"));
    expect(isCfbFailure(cfb)).toBe(true);
    if (isCfbFailure(cfb)) expect(cfb.error).toMatch(/not a Compound File Binary/);
  });

  test("a truncated header is refused rather than read past", () => {
    const cfb = readCfb(buildCfb([{ name: "X", data: ascii("y") }]).subarray(0, 40));
    expect(isCfbFailure(cfb)).toBe(true);
    if (isCfbFailure(cfb)) expect(cfb.error).toMatch(/truncated/);
  });

  test("an illegal sector size is refused rather than allocated", () => {
    // The whole reason the shift is validated: a corrupt byte here would otherwise
    // become a multi-gigabyte sector size and an allocation to match.
    const bytes = buildCfb([{ name: "X", data: ascii("y") }]);
    new DataView(bytes.buffer).setUint16(0x1e, 20, true);
    const cfb = readCfb(bytes);
    expect(isCfbFailure(cfb)).toBe(true);
    if (isCfbFailure(cfb)) expect(cfb.error).toMatch(/sector size/);
  });

  test("⚠ a mini-stream cutoff other than 4096 is refused rather than trusted", () => {
    // Review list 6.7. The cutoff decides WHICH allocation table a stream is
    // read through, and MS-CFB fixes it at 0x1000 ("MUST be set to 0x00001000").
    // Read and trusted, a corrupt cutoff sent a 5-byte stream through the main
    // FAT, which hands back a sector of unrelated bytes rather than failing.
    const bytes = buildCfb([{ name: "X", data: ascii("hello") }]);
    new DataView(bytes.buffer).setUint32(0x38, 0x800, true);
    const cfb = readCfb(bytes);
    expect(isCfbFailure(cfb), "a non-standard cutoff was read as if it were valid").toBe(true);
    if (isCfbFailure(cfb)) expect(cfb.error).toMatch(/cutoff/);
  });

  test("a file cut off mid-stream returns the bytes that exist", () => {
    // The posture from `dxfImport.ts`: a partial answer beats refusing to open a
    // file someone needs. What must NOT happen is a tail of zeros presented as
    // data, so the result is shorter than the declared size rather than padded.
    const data = new Uint8Array(3000).fill(7);
    const whole = buildCfb([{ name: "Half", data }]);
    const cfb = readCfb(whole.subarray(0, whole.length - 1024));
    if (isCfbFailure(cfb)) throw new Error(cfb.error);

    const got = cfb.read("Half");
    expect(got).not.toBeNull();
    expect(got!.length).toBeLessThan(3000);
    expect(got!.every((b) => b === 7)).toBe(true);
  });

  test("a self-referential directory pointer terminates", () => {
    // A cycle is what a partially-overwritten file looks like. Without the visited
    // set this test does not fail — it hangs, which is why it is here.
    const bytes = buildCfb([
      { name: "A", data: ascii("a") },
      { name: "B", data: ascii("b") },
    ]);
    // Entry 1's right-sibling pointer is made to point back at entry 1.
    const dirAt = 512 * 2;
    new DataView(bytes.buffer).setUint32(dirAt + 128 + 0x48, 1, true);

    const cfb = readCfb(bytes);
    if (isCfbFailure(cfb)) throw new Error(cfb.error);
    expect(cfb.entries.length).toBeGreaterThanOrEqual(1);
  });

  test("a self-referential FAT chain terminates", () => {
    const data = new Uint8Array(5000).fill(3);
    const bytes = buildCfb([{ name: "Loop", data }]);
    const view = new DataView(bytes.buffer);
    // The fixture allocates sectors 0/1/2 to the FAT, directory and mini FAT, and
    // this container has no mini stream — so the only big stream begins at 3. That
    // sector is pointed back at itself, making a one-sector cycle.
    const FAT_AT = 512;
    const FIRST_SECTOR = 3;
    view.setUint32(FAT_AT + FIRST_SECTOR * 4, FIRST_SECTOR, true);

    const cfb = readCfb(bytes);
    if (isCfbFailure(cfb)) throw new Error(cfb.error);
    // Termination is most of the assertion — without the visited set this test
    // hangs rather than failing. The length then proves the cycle was CUT rather
    // than followed: 5000 bytes were declared and one sector is all a one-sector
    // cycle can honestly yield.
    expect(cfb.read("Loop")!.length).toBe(512);
  });
});

describe("UTF-16 decoding", () => {
  test("a byte-order mark is stripped", () => {
    expect(decodeUtf16(utf16leBom("Format: 2024"))).toBe("Format: 2024");
  });

  test("text without a mark decodes unchanged", () => {
    expect(decodeUtf16(utf16le("Build: x64"))).toBe("Build: x64");
  });

  test("an odd trailing byte is dropped rather than throwing", () => {
    const body = utf16le("ab");
    const odd = new Uint8Array(body.length + 1);
    odd.set(body);
    expect(decodeUtf16(odd)).toBe("ab");
  });
});
