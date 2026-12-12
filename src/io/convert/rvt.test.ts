import { describe, expect, test } from "vitest";
import { describeRvt, isRvtFailure, parseBasicFileInfo, readRvt } from "./rvt";
import { buildCfb, utf16le, utf16leBom } from "./__fixtures__/cfb";

const ascii = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

/**
 * A `BasicFileInfo` body as the RVT authoring application actually writes one.
 *
 * Field names and order taken from real files; the point of using the full block
 * rather than two lines is that the parser has to cope with the fields it does
 * NOT want sitting between the ones it does.
 */
const BASIC_FILE_INFO = [
  "Worksharing: Not enabled",
  "Username: ",
  "Central Model Path: ",
  "Format: 2024",
  "Build: 20230413_1200(x64)",
  "Last Save Path: C:\\Projects\\Tower\\Tower.rvt",
  "Open Workset Default: 3",
  "Project Spark File: 0",
  "Locale when saved: ENU",
  "All Local Changes Saved To Central: 0",
  "Unique Document GUID: 6f1c2d3e-0000-0000-0000-000000000001",
  "Author: Autodesk Revit",
].join("\r\n");

const rvtModel = (info = BASIC_FILE_INFO) =>
  buildCfb([
    { name: "BasicFileInfo", data: utf16leBom(info) },
    { name: "RevitPreview4.0", data: new Uint8Array(256).fill(1) },
    { name: "Contents", data: new Uint8Array(5000).fill(2) },
  ]);

describe("an RVT model is read as far as it honestly can be", () => {
  test("the version, build, worksharing and locale come out", () => {
    const got = readRvt(rvtModel(), "Tower.rvt");
    if (isRvtFailure(got)) throw new Error(got.error);

    expect(got.kind).toBe("model");
    expect(got.format).toBe("2024");
    expect(got.build).toBe("20230413_1200(x64)");
    expect(got.worksharing).toBe("Not enabled");
    expect(got.locale).toBe("ENU");
    expect(got.lastSavePath).toBe("C:\\Projects\\Tower\\Tower.rvt");
    expect(got.notes).toEqual([]);
  });

  test("the preview stream is noticed", () => {
    // Worth surfacing because it is the one piece of an RVT file's CONTENT that
    // is reachable without a licence.
    const got = readRvt(rvtModel(), "Tower.rvt");
    if (isRvtFailure(got)) throw new Error(got.error);
    expect(got.hasPreview).toBe(true);
  });

  test("the stream list is returned for diagnostics", () => {
    const got = readRvt(rvtModel(), "Tower.rvt");
    if (isRvtFailure(got)) throw new Error(got.error);
    expect(got.entries.map((e) => e.path).sort()).toEqual([
      "BasicFileInfo",
      "Contents",
      "RevitPreview4.0",
    ]);
  });

  test("the report names the product rather than shrugging", () => {
    // The whole reason this module exists: "2024-format BIM model" beats
    // "unsupported file" by the distance between a fact and a shrug.
    const got = readRvt(rvtModel(), "Tower.rvt");
    if (isRvtFailure(got)) throw new Error(got.error);
    expect(describeRvt(got)[0]).toBe("2024-format BIM model.");
  });

  test("worksharing is reported only when it is enabled", () => {
    const plain = readRvt(rvtModel(), "Tower.rvt");
    if (isRvtFailure(plain)) throw new Error(plain.error);
    expect(describeRvt(plain).join(" ")).not.toMatch(/Worksharing/);

    const shared = readRvt(rvtModel(BASIC_FILE_INFO.replace("Not enabled", "Central")), "T.rvt");
    if (isRvtFailure(shared)) throw new Error(shared.error);
    expect(describeRvt(shared).join(" ")).toMatch(/Worksharing: Central/);
  });

  test("a format year with no product name still reports the year", () => {
    const got = readRvt(rvtModel(BASIC_FILE_INFO.replace("2024", "2031")), "T.rvt");
    if (isRvtFailure(got)) throw new Error(got.error);
    expect(describeRvt(got)[0]).toMatch(/format code 2031/);
  });
});

describe("model, family and template are told apart", () => {
  test("a PartAtom stream makes it a family whatever the extension says", () => {
    // Trusted over the name, because a family renamed to .rvt is still a family and
    // opening it as a model fails later and less clearly.
    const bytes = buildCfb([
      { name: "BasicFileInfo", data: utf16leBom("Format: 2024") },
      { name: "PartAtom", data: ascii("<entry/>") },
    ]);
    expect((readRvt(bytes, "mislabelled.rvt") as { kind: string }).kind).toBe("family");
  });

  test("the extension decides a template, because the bytes cannot", () => {
    // The format's own distinction between a model and a template IS the file name —
    // the containers are identical, so there is nothing else to consult.
    expect((readRvt(rvtModel(), "Office.rte") as { kind: string }).kind).toBe("template");
  });

  test("an .rfa with no PartAtom is still a family", () => {
    expect((readRvt(rvtModel(), "Door.rfa") as { kind: string }).kind).toBe("family");
  });

  test("no extension and no PartAtom is honestly unknown", () => {
    expect((readRvt(rvtModel()) as { kind: string }).kind).toBe("unknown");
  });
});

describe("a file that is not a readable RVT container says why", () => {
  test("non-CFB bytes are refused with the container's own reason", () => {
    const got = readRvt(ascii("this is not an RVT file"), "x.rvt");
    expect(isRvtFailure(got)).toBe(true);
    if (isRvtFailure(got)) expect(got.error).toMatch(/not a readable BIM container/);
  });

  test("a container without BasicFileInfo is read, and the gap is a NOTE not an error", () => {
    // The streams are still worth listing, so this must not become a failure —
    // "I opened it and it has no version block" is a different and more useful
    // answer than "I could not open it".
    const got = readRvt(buildCfb([{ name: "Contents", data: new Uint8Array(5000) }]), "x.rvt");
    if (isRvtFailure(got)) throw new Error(got.error);
    expect(got.format).toBeNull();
    expect(got.notes.join(" ")).toMatch(/no BasicFileInfo/);
    expect(got.entries).toHaveLength(1);
  });
});

describe("BasicFileInfo is parsed tolerantly, because it arrives untidy", () => {
  test("keys are lower-cased so a re-spelling does not drop a field", () => {
    const got = parseBasicFileInfo("Last Save Path: a\r\nLAST SAVE PATH: b");
    expect(got.get("last save path")).toBe("a");
  });

  test("NUL padding separates lines as well as newlines do", () => {
    // The stream is UTF-16 text in a binary slot and is padded rather than
    // terminated, so NUL runs appear where newlines would.
    const got = parseBasicFileInfo("Format: 2022\0\0Build: 12345\0\0\0");
    expect(got.get("format")).toBe("2022");
    expect(got.get("build")).toBe("12345");
  });

  test("the FIRST occurrence wins", () => {
    // A file saved by two releases can carry a field twice, and the earlier line is
    // the current one.
    expect(parseBasicFileInfo("Format: 2024\nFormat: 2019").get("format")).toBe("2024");
  });

  test("empty values and non-field lines are ignored", () => {
    const got = parseBasicFileInfo("Username: \nnot a field\nFormat: 2024\n: nokey");
    expect(got.has("username")).toBe(false);
    expect(got.size).toBe(1);
    expect(got.get("format")).toBe("2024");
  });

  test("a value containing a colon survives", () => {
    // Windows paths are the reason: splitting on the last colon would cut the drive
    // letter off every Last Save Path.
    expect(parseBasicFileInfo("Last Save Path: C:\\a\\b.rvt").get("last save path")).toBe(
      "C:\\a\\b.rvt",
    );
  });

  test("text with no byte-order mark parses the same", () => {
    const bytes = buildCfb([{ name: "BasicFileInfo", data: utf16le("Format: 2020") }]);
    const got = readRvt(bytes, "x.rvt");
    if (isRvtFailure(got)) throw new Error(got.error);
    expect(got.format).toBe("2020");
  });
});
