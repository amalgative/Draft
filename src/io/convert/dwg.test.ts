import { describe, expect, test } from "vitest";
import { describeDwg, dwgIsTruncated, readDwgHeader } from "./dwg";

const ascii = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

/**
 * Build a DWG header byte by byte, from the layout in `dwg.ts`.
 *
 * Written out explicitly rather than derived from the reader, so an offset the
 * reader has wrong is an offset this fixture disagrees with.
 */
function header(opts: {
  signature: string;
  maintenance?: number;
  preview?: number;
  codepage?: number;
  security?: number;
  sections?: { id: number; offset: number; size: number }[];
  totalLength?: number;
}): Uint8Array {
  const bytes = new Uint8Array(opts.totalLength ?? 512);
  const view = new DataView(bytes.buffer);
  bytes.set(ascii(opts.signature));
  if (opts.maintenance !== undefined) bytes[0x0b] = opts.maintenance;
  if (opts.preview !== undefined) view.setUint32(0x0d, opts.preview, true);
  if (opts.codepage !== undefined) view.setUint16(0x13, opts.codepage, true);
  if (opts.security !== undefined) view.setUint32(0x18, opts.security, true);
  if (opts.sections) {
    view.setUint32(0x15, opts.sections.length, true);
    opts.sections.forEach((s, i) => {
      const at = 0x19 + i * 9;
      bytes[at] = s.id;
      view.setUint32(at + 1, s.offset, true);
      view.setUint32(at + 5, s.size, true);
    });
  }
  return bytes;
}

describe("the version signature", () => {
  test("a known release is named", () => {
    const got = readDwgHeader(header({ signature: "AC1032" }));
    expect(got?.signature).toBe("AC1032");
    expect(got?.release).toBe("2018 and later");
    expect(got?.generation).toBe("r2007+");
  });

  test("each generation is classified", () => {
    const gen = (sig: string) => readDwgHeader(header({ signature: sig }))?.generation;
    expect(gen("AC1009")).toBe("pre-r13");
    expect(gen("AC1015")).toBe("r13-r2000");
    expect(gen("AC1018")).toBe("r2004");
    expect(gen("AC1027")).toBe("r2007+");
  });

  test("an unknown but well-formed signature is a DWG with no release name", () => {
    // Deliberate: a 2029 file is still a DWG, and the honest report is that the
    // version is unrecognised rather than that the file is.
    const got = readDwgHeader(header({ signature: "AC1099" }));
    expect(got).not.toBeNull();
    expect(got?.release).toBeNull();
    expect(got?.generation).toBe("unknown");
    expect(describeDwg(got!, 512).join(" ")).toMatch(/does not have a name for/);
  });

  test("bytes that are not a DWG are refused", () => {
    expect(readDwgHeader(ascii("not a drawing at all........"))).toBeNull();
    expect(readDwgHeader(new Uint8Array(2))).toBeNull();
  });
});

describe("the header fields", () => {
  test("maintenance, codepage and preview offset are read", () => {
    const got = readDwgHeader(
      header({ signature: "AC1015", maintenance: 6, codepage: 30, preview: 0x1234 }),
    );
    expect(got?.maintenance).toBe(6);
    expect(got?.codepage).toBe(30);
    expect(got?.previewOffset).toBe(0x1234);
  });

  test("a zero preview offset means NO preview, not offset zero", () => {
    // Offset zero is where the version signature lives, so a literal zero can only
    // mean absent — and a caller checking `!== null` must not be told otherwise.
    const got = readDwgHeader(header({ signature: "AC1015", preview: 0 }));
    expect(got?.previewOffset).toBeNull();
  });

  test("a zero codepage means not stated", () => {
    // The format has no codepage index zero, so zero is absence rather than a value.
    expect(readDwgHeader(header({ signature: "AC1015", codepage: 0 }))?.codepage).toBeNull();
  });

  test("pre-R13 files carry none of these fields", () => {
    // The layout past byte 0x0C only exists from R13, so reading it on an R12 file
    // would report whatever geometry happened to sit there.
    const got = readDwgHeader(header({ signature: "AC1009", maintenance: 9, codepage: 30 }));
    expect(got?.maintenance).toBeNull();
    expect(got?.codepage).toBeNull();
    expect(got?.previewOffset).toBeNull();
    expect(got?.securityFlags).toBeNull();
  });

  test("a header truncated after the signature still reports the version", () => {
    // The single most useful thing to tell someone holding a failed download.
    const got = readDwgHeader(header({ signature: "AC1032", totalLength: 8 }));
    expect(got?.release).toBe("2018 and later");
    expect(got?.maintenance).toBeNull();
  });
});

describe("encryption is reported before a converter is asked to try", () => {
  test("the encrypted-data bit is detected", () => {
    const got = readDwgHeader(header({ signature: "AC1018", security: 0x0001 }));
    expect(got?.encrypted).toBe(true);
    expect(describeDwg(got!, 512).join(" ")).toMatch(/password/);
  });

  test("the encrypted-properties bit is detected", () => {
    expect(readDwgHeader(header({ signature: "AC1021", security: 0x0002 }))?.encrypted).toBe(true);
  });

  test("unrelated security bits are not read as encryption", () => {
    // 0x10 is the signing flag. Treating it as encryption would refuse to convert
    // a perfectly readable signed drawing.
    expect(readDwgHeader(header({ signature: "AC1018", security: 0x0010 }))?.encrypted).toBe(false);
  });

  test("a file with no security field is not encrypted", () => {
    expect(readDwgHeader(header({ signature: "AC1015" }))?.encrypted).toBe(false);
  });
});

describe("the section locator catches a truncated file cheaply", () => {
  test("records are read on R13 to R2000", () => {
    const got = readDwgHeader(
      header({
        signature: "AC1015",
        sections: [
          { id: 0, offset: 100, size: 50 },
          { id: 1, offset: 150, size: 60 },
        ],
      }),
    );
    expect(got?.sections).toEqual([
      { id: 0, offset: 100, size: 50 },
      { id: 1, offset: 150, size: 60 },
    ]);
  });

  test("a record pointing past the end means the file is truncated", () => {
    const got = readDwgHeader(
      header({ signature: "AC1015", sections: [{ id: 0, offset: 400, size: 999 }], totalLength: 512 }),
    );
    expect(dwgIsTruncated(got!, 512)).toBe(true);
    expect(describeDwg(got!, 512).join(" ")).toMatch(/truncated or corrupt/);
  });

  test("records inside the file are not called truncated", () => {
    const got = readDwgHeader(
      header({ signature: "AC1015", sections: [{ id: 0, offset: 100, size: 50 }] }),
    );
    expect(dwgIsTruncated(got!, 512)).toBe(false);
    expect(describeDwg(got!, 512)).toHaveLength(1);
  });

  test("an absurd record count is refused rather than allocated", () => {
    // A corrupt length field would otherwise ask for an array the size of whatever
    // number happened to be sitting at 0x15.
    const bytes = header({ signature: "AC1015" });
    new DataView(bytes.buffer).setUint32(0x15, 0xffff_ff00, true);
    expect(readDwgHeader(bytes)?.sections).toBeNull();
  });

  test("R2004 and later have no locator table and report null rather than a guess", () => {
    // The table was replaced by a compressed and later obfuscated system section,
    // which is past A10's line — so it is not read at all.
    expect(readDwgHeader(header({ signature: "AC1018" }))?.sections).toBeNull();
    expect(readDwgHeader(header({ signature: "AC1032" }))?.sections).toBeNull();
  });
});

describe("the report is one line per thing worth saying", () => {
  test("a clean file produces exactly the version line", () => {
    // A report that always has five lines is one a drafter learns to skip.
    const got = readDwgHeader(header({ signature: "AC1032" }));
    expect(describeDwg(got!, 512)).toEqual(["DWG AC1032 — 2018 and later."]);
  });
});
