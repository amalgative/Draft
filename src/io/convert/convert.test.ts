import { describe, expect, test } from "vitest";
import { convertToDxf, type ConvertHost } from "./convert";
import { importDxf } from "../dxfImport";
import { buildCfb, utf16le, utf16leBom } from "./__fixtures__/cfb";

const ascii = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

const dwgBytes = (signature = "AC1032", security = 0) => {
  const out = new Uint8Array(256);
  out.set(ascii(signature));
  new DataView(out.buffer).setUint32(0x18, security, true);
  return out;
};

const DXF_TEXT =
  ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "10", "21", "5", "0", "ENDSEC", "0", "EOF"].join("\r\n") +
  "\r\n";

interface HostOptions {
  bytes?: Uint8Array;
  text?: string;
  readBytesThrows?: boolean;
}

/**
 * A host whose reads are scripted, so each routing branch is reachable.
 *
 * ⚠ Reads are ALL a host has since 2026-10-19: the external converter's find,
 * run, stage and clean effects were removed by ruling (Draft never runs an
 * outside program to open a file), so there is nothing here to call one with.
 */
function fakeHost(opts: HostOptions) {
  const host: ConvertHost = {
    async readBytes() {
      if (opts.readBytesThrows) throw new Error("no such file");
      return opts.bytes ?? new Uint8Array(0);
    },
    async readText() {
      return opts.text ?? "";
    },
  };
  return { host };
}

describe("a DXF needs no converter at all", () => {
  test("it is read straight through", async () => {
    const { host } = fakeHost({ bytes: ascii(DXF_TEXT), text: DXF_TEXT });
    const got = await convertToDxf("a.dxf", host);

    expect(got.ok).toBe(true);
    expect(got.sniffed.format).toBe("dxf");
    // The report is EMPTY for a clean DXF — there is nothing to say, and §13.2's
    // rule is that a warning firing on every import is one a drafter learns to
    // ignore.
    expect(got.report).toEqual([]);
  });

  test("and the result really is importable by the existing reader", async () => {
    // The seam's whole claim is that everything arrives as DXF and goes through the
    // reader that already exists. Asserting the handoff rather than trusting it.
    const { host } = fakeHost({ bytes: ascii(DXF_TEXT), text: DXF_TEXT });
    const got = await convertToDxf("a.dxf", host);

    let n = 0;
    const result = importDxf(got.dxf!, () => `e${++n}`);
    expect(result.entities).toHaveLength(1);
  });
});

describe("⛔ a DWG is described here and read by Draft's own reader, never converted", () => {
  /**
   * ⛔⛔ **Ruled 2026-10-19: Draft never runs an outside program to open a file.**
   * This block tested the optional external converter — used when present, its
   * exit codes, its output, its cleanup. The hook is gone, so `convertToDxf`
   * produces no DXF for a DWG at all: `readDwgInto` hands it to `importDwg`.
   */
  test("a DWG yields no DXF here, and its version is still reported", async () => {
    const { host } = fakeHost({ bytes: dwgBytes("AC1027") });
    const got = await convertToDxf("plan.dwg", host);

    expect(got.ok).toBe(false);
    expect(got.dxf).toBeNull();
    expect(got.sniffed.format).toBe("dwg");
    expect(got.report.join(" ")).toMatch(/2013–2017/);
  });

  test("a binary DXF yields no DXF TEXT here either — `readDwgInto` reads its bytes", async () => {
    const sentinel = ascii("AutoCAD Binary DXF\r\n\x1a\x00");
    const { host } = fakeHost({ bytes: sentinel });
    const got = await convertToDxf("plan.dxf", host);

    expect(got.sniffed.format).toBe("dxf-binary");
    expect(got.ok).toBe(false);
    expect(got.dxf).toBeNull();
  });

  /**
   * ⛔⛔ **Was "every route is offered with its license". Rewritten 2026-09-18.**
   *
   * With no converter installed the report named three third-party programs and
   * their licences — and `readDwg` echoes it as INFO **after a successful native
   * import**, so a drafter whose drawing opened fine read *"No DWG converter was
   * found"* plus install instructions for software Draft does not use. Draft reads
   * DWG itself. Reported from the app; removed by ruling.
   *
   * ▶ The assertion is the absence, in BOTH halves — a partial removal that kept
   * the licence lines would pass a check for the intro alone. ⚠ The two patterns
   * below NAME programs and licences ON PURPOSE: they are what must never appear.
   */
  test("nothing is advertised", async () => {
    const { host } = fakeHost({ bytes: dwgBytes() });
    const got = await convertToDxf("plan.dwg", host);

    expect(got.ok).toBe(false);
    const text = got.report.join("\n");
    expect(text, "the converter advertisement came back").not.toMatch(/No DWG converter/);
    expect(text).not.toMatch(/ODA File Converter|LibreDWG|Amalgative DWG Bridge/);
    expect(text).not.toMatch(/GPL-3|proprietary/);
  });
});

describe("an encrypted DWG is refused with the reason", () => {
  test("the password is named as the reason", async () => {
    const { host } = fakeHost({ bytes: dwgBytes("AC1018", 0x0001) });
    const got = await convertToDxf("secret.dwg", host);

    expect(got.ok).toBe(false);
    expect(got.report.join(" ")).toMatch(/password/);
  });
});

describe("the formats that are identified but cannot be converted", () => {
  test("an RVT model is described in full, then refused by license", async () => {
    // The point of the native probes: the refusal is specific. "2024-format BIM
    // model, and its geometry needs a licence" is a useful sentence.
    const bytes = buildCfb([
      { name: "BasicFileInfo", data: utf16leBom("Format: 2024\r\nBuild: 20230413_1200(x64)") },
      { name: "Contents", data: new Uint8Array(5000) },
    ]);
    const { host } = fakeHost({ bytes });
    const got = await convertToDxf("Tower.rvt", host);

    expect(got.ok).toBe(false);
    const text = got.report.join(" ");
    expect(text).toMatch(/2024-format BIM model/);
    expect(text).toMatch(/20230413_1200/);
    // ⚠ The refusal no longer names the SDK — see `NO_CONVERTER`'s header.
    expect(text).toMatch(/licensed component Draft does not include/);
  });

  test("an RFA family is refused with the family's own message", async () => {
    const bytes = buildCfb([
      { name: "BasicFileInfo", data: utf16leBom("Format: 2022") },
      { name: "PartAtom", data: ascii("<entry/>") },
    ]);
    const { host } = fakeHost({ bytes });
    const got = await convertToDxf("Door.rfa", host);

    expect(got.report.join(" ")).toMatch(/2022-format BIM family/);
    expect(got.report.join(" ")).toMatch(/BIM family's geometry/);
  });

  /**
   * ⚠ **The DESCRIPTION half still names the originating application** — the
   * RVT and SKP authoring applications' names — and the REFUSAL half no longer
   * does. That split is deliberate as of 2026-08-18 and it is not finished: the
   * refusal was ours to word, while the description comes from `sniff.ts`'s format
   * table and `rvt.ts`'s version map, which are a larger surface with a real
   * constraint inside it (`SKP_SIGNATURE` and `DXF_BINARY_SENTINEL` are FILE BYTES
   * and must never be reworded). Whether the identification layer should say "a
   * 2024-format BIM model" instead is an open question, recorded in PLAN.md §7.
   */
  test("an SKP model is identified, then refused by SDK terms", async () => {
    const bytes = new Uint8Array(256);
    bytes.set(utf16le("SketchUp Model"));
    const { host } = fakeHost({ bytes });
    const got = await convertToDxf("house.skp", host);

    expect(got.ok).toBe(false);
    const text = got.report.join(" ");
    expect(text).toMatch(/SKP model/);
    expect(text).toMatch(/license terms are not settled/);
  });

  /**
   * ⚠⚠ **THIS TEST USED TO PIN THE DEFECT IN PLACE.** It was called "an unknown
   * format falls back to the spec's format table" and asserted `/§13\.2/` —
   * i.e. it REQUIRED that a drafter be told to go and read `spec.md`, a file
   * they do not have. The 2026-08-18 pass rewrote the four `NO_CONVERTER`
   * refusals for exactly that reason and never reached this branch, **and a
   * green test was the thing keeping it green.**
   *
   * ⚠ It is the refusal a drafter is MOST likely to meet: every format the
   * router does not name lands here — IFC, STEP, STL, OBJ, glTF, and anything
   * unrecognised.
   */
  test("an unknown format is refused without citing a document the reader does not have", async () => {
    const { host } = fakeHost({ bytes: ascii("\x01\x02\x03\x04 not a drawing") });
    const got = await convertToDxf("thing.qqq", host);

    expect(got.ok).toBe(false);
    const text = got.report.join(" ");
    expect(text).toMatch(/Draft cannot read/);
    expect(text).toMatch(/nothing was imported/);
    expect(text, "the refusal must not send the reader to our own files").not.toMatch(
      /spec\.md|plan\.md|§\d/,
    );
  });
});

describe("the extension disagreement is reported before anything that depends on it", () => {
  test("a DWG named .dxf says so FIRST", async () => {
    // If the extension was wrong, everything after that line is about a different
    // file than the drafter thinks they opened — so it must lead.
    const { host } = fakeHost({ bytes: dwgBytes() });
    const got = await convertToDxf("drawing.dxf", host);

    // ⚠ The wording changed on 2026-08-26 and the CLAIM did not. It used to
    // read "named like {a} but its contents are {b}", which forces French to
    // choose an article for a noun the catalogue supplies — rule 1 in `t.ts`.
    // Each side SAYS a label now, which needs no determiner in either language.
    expect(got.report[0]).toMatch(/name says DXF .* contents say DWG drawing/);
  });

  test("and it is still routed by its CONTENTS", async () => {
    // A DWG named `.dxf` is NOT read as DXF text: it goes to Draft's DWG reader.
    const { host } = fakeHost({ bytes: dwgBytes(), text: DXF_TEXT });
    const got = await convertToDxf("drawing.dxf", host);

    expect(got.sniffed.format).toBe("dwg");
    expect(got.dxf).toBeNull();
  });
});

describe("an unreadable file is an outcome, not an exception", () => {
  test("a missing file is reported", async () => {
    const { host } = fakeHost({ readBytesThrows: true });
    const got = await convertToDxf("gone.dwg", host);

    expect(got.ok).toBe(false);
    expect(got.report.join(" ")).toMatch(/Could not read gone.dwg/);
  });

  test("an empty file is reported rather than crashing the sniffer", async () => {
    const { host } = fakeHost({ bytes: new Uint8Array(0) });
    const got = await convertToDxf("empty.dwg", host);
    expect(got.ok).toBe(false);
  });
});
