import { describe, expect, test } from "vitest";
import { DXF_BINARY_SENTINEL, extensionFormat, sniff } from "./sniff";
import { buildCfb, utf16le, utf16leBom } from "./__fixtures__/cfb";

const ascii = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

/** A DWG is six ASCII bytes of version and then whatever; the header pad follows. */
const dwg = (signature: string) => {
  const out = new Uint8Array(128);
  out.set(ascii(signature));
  return out;
};

const dxfText = (...pairs: (string | number)[]) => ascii(pairs.join("\r\n") + "\r\n");

/**
 * ⚠⚠ **A REAL `.3dm` HEADER, TAKEN FROM A FILE THE 3DM LIBRARY WROTE.**
 *
 * The `3dm` rule and its `threeDmHeader` evidence had **zero tests** — the same
 * state this file's own comment records for the `3dm` LABEL, which *"was
 * shipping with nothing looking at it"*. ⚠ A sniff rule nobody has driven is a
 * rule nobody knows the shape of, and this one guards the format Draft gained a
 * reader for.
 *
 * The trailing spaces pad the signature to column 32 and `80` is the archive
 * version; both are part of what a real file contains and neither is what the
 * rule matches on.
 */
const THREE_DM_HEADER = "3D Geometry File Format       80";

describe("the bytes decide, not the extension", () => {
  test("⚠⚠ a .3dm is recognised from its openNURBS header", () => {
    const got = sniff(ascii(THREE_DM_HEADER + "\u0001\u0000\u0000\u0000"), "model.3dm");
    expect(got.format).toBe("3dm");
    expect(got.evidence, "the evidence names something else").toMatch(/3DM/i);
  });

  test("⚠ and from the bytes ALONE, with no name to help", () => {
    // The whole premise of this module: the extension is a claim, the bytes are
    // the answer. A rule that only fires with a matching name is not a rule.
    expect(sniff(ascii(THREE_DM_HEADER)).format).toBe("3dm");
  });

  test("⚠⚠ a .3dm named `.dxf` is reported as a disagreement, not silently accepted", () => {
    /**
     * The case this module exists for. A drafter who renamed a file gets told
     * so, rather than getting a DXF parser pointed at openNURBS bytes.
     */
    const got = sniff(ascii(THREE_DM_HEADER), "model.dxf");
    expect(got.format).toBe("3dm");
    expect(got.extensionSaid, "the disagreement was swallowed").toBe("dxf");
  });

  test("⚠ CONTROL — the name alone does not make a .3dm", () => {
    // Without this the three tests above would pass on a detector that simply
    // trusted the extension, which is the thing this file is against.
    expect(sniff(ascii("not a 3dm model at all"), "model.3dm").format).not.toBe("3dm");
  });

  test("a DWG is recognised from its version signature", () => {
    const got = sniff(dwg("AC1032"), "plan.dwg");
    expect(got.format).toBe("dwg");
    expect(got.evidence).toMatch(/AC1032/);
  });

  test("a DWG version this build has never seen is still a DWG", () => {
    // Matched on SHAPE rather than against the known-version table: the useful
    // thing to tell someone holding a file from a release we predate is "this is a
    // DWG I don't know the version of", not "unrecognised file".
    expect(sniff(dwg("AC1099"), "future.dwg").format).toBe("dwg");
  });

  test("the pre-R9 dotted signatures are recognised", () => {
    expect(sniff(dwg("AC1.50"), "old.dwg").format).toBe("dwg");
    expect(sniff(dwg("AC2.10"), "old.dwg").format).toBe("dwg");
  });

  test("an ASCII DXF is recognised with no magic number at all", () => {
    expect(sniff(dxfText(0, "SECTION", 2, "ENTITIES", 0, "ENDSEC", 0, "EOF"), "a.dxf").format).toBe("dxf");
  });

  test("a leading 999 comment does not hide a DXF", () => {
    // A writer stamping its name into the head of the file is common and is not a
    // reason to fail to recognise the format.
    const bytes = dxfText(999, "Written by SomeCAD 4.2", 0, "SECTION", 2, "ENTITIES");
    expect(sniff(bytes, "a.dxf").format).toBe("dxf");
  });

  test("a binary DXF is recognised from its sentinel", () => {
    const bytes = new Uint8Array(64);
    bytes.set(ascii(DXF_BINARY_SENTINEL));
    expect(sniff(bytes, "a.dxf").format).toBe("dxf-binary");
  });

  test("a CFB container claiming .rvt is an RVT model", () => {
    const bytes = buildCfb([{ name: "BasicFileInfo", data: utf16leBom("Format: 2024") }]);
    expect(sniff(bytes, "tower.rvt").format).toBe("rvt");
  });

  test("the same container claiming .rfa is an RFA family", () => {
    // The bytes CANNOT tell these apart — the container is identical and the
    // extension is the format's own distinction. So this is the one case where the name
    // is allowed to decide, and it is worth a test precisely because it is the
    // exception to the rule the file is named after.
    const bytes = buildCfb([{ name: "PartAtom", data: ascii("x") }]);
    expect(sniff(bytes, "door.rfa").format).toBe("rfa");
  });

  test("a CFB container with no extension to help is reported as the container", () => {
    const bytes = buildCfb([{ name: "Whatever", data: ascii("x") }]);
    expect(sniff(bytes).format).toBe("cfb");
  });

  test("an SKP model is recognised from its UTF-16 signature", () => {
    const bytes = new Uint8Array(128);
    bytes.set(utf16leBom("SketchUp Model"));
    expect(sniff(bytes, "house.skp").format).toBe("skp");
  });

  test("IFC and STEP share an encoding and are told apart by the schema", () => {
    const ifc = ascii("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\n");
    const step = ascii("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('AP214'));\n");
    expect(sniff(ifc, "m.ifc").format).toBe("ifc");
    expect(sniff(step, "m.stp").format).toBe("step");
  });

  test("a binary STL is recognised from its triangle arithmetic", () => {
    // The only format here with no signature whatsoever: 80 bytes of anything, a
    // count, then exactly 50 bytes per triangle. The size IS the signature.
    const triangles = 3;
    const bytes = new Uint8Array(84 + triangles * 50);
    new DataView(bytes.buffer).setUint32(80, triangles, true);
    expect(sniff(bytes, "part.stl").format).toBe("stl-binary");
  });

  test("a file whose triangle count does not match is not called an STL", () => {
    const bytes = new Uint8Array(84 + 3 * 50 + 7);
    new DataView(bytes.buffer).setUint32(80, 3, true);
    expect(sniff(bytes).format).toBe("unknown");
  });

  test("an empty file says so", () => {
    const got = sniff(new Uint8Array(0), "nothing.dwg");
    expect(got.format).toBe("unknown");
    expect(got.evidence).toMatch(/empty/);
  });
});

describe("the extension disagreement is reported, not silently resolved", () => {
  test("a DWG named .dxf reports the disagreement", () => {
    // A real thing that happens to real drafters, and telling them is more useful
    // than either guessing quietly.
    const got = sniff(dwg("AC1027"), "drawing.dxf");
    expect(got.format).toBe("dwg");
    expect(got.extensionSaid).toBe("dxf");
  });

  test("a binary DXF named .dxf is NOT a disagreement", () => {
    // Same format, different encoding. Reporting it would train the drafter to
    // ignore the message, which is the failure mode §13.2 is written against.
    const bytes = new Uint8Array(64);
    bytes.set(ascii(DXF_BINARY_SENTINEL));
    expect(sniff(bytes, "a.dxf").extensionSaid).toBeUndefined();
  });

  test("a CFB answering the container name is not a disagreement with .rvt", () => {
    const bytes = buildCfb([{ name: "X", data: ascii("y") }]);
    expect(sniff(bytes, "m.rvt").extensionSaid).toBeUndefined();
  });

  test("an unrecognised file does not accuse the extension of lying", () => {
    // Nothing was identified, so there is nothing to disagree WITH — and claiming
    // a disagreement here would blame the name for the detector's ignorance.
    expect(sniff(ascii("\x01\x02\x03\x04 random"), "thing.dwg").extensionSaid).toBeUndefined();
  });

  test("an unknown extension simply carries no claim", () => {
    expect(extensionFormat("file.qqq")).toBeNull();
    expect(extensionFormat("no-extension")).toBeNull();
  });

  test("extensions are matched case-insensitively", () => {
    expect(extensionFormat("PLAN.DWG")).toBe("dwg");
    expect(extensionFormat("Model.Rvt")).toBe("rvt");
  });

  /**
   * ⚠⚠ **A template extension names its PARENT format**, and the table said so
   * for RVT twice before it said so for DWG at all. A `.dwt` therefore
   * claimed nothing, so the disagreement report below could never fire for one:
   * a `.dwt` holding a DXF — or holding rubbish — was the one misnamed file that
   * got no sentence. Fixed 2026-09-08 alongside OPEN's `.dwt` door, which was
   * the same omission one layer up.
   */
  test("templates map to their non-template format", () => {
    expect(extensionFormat("office.rte")).toBe("rvt");
    expect(extensionFormat("door.rft")).toBe("rfa");
    expect(extensionFormat("Amalagtive_template.dwt")).toBe("dwg");
    expect(extensionFormat("OFFICE.DWT")).toBe("dwg");
  });

  /**
   * ⛔ The pair that matters for OPEN: a real DWG named `.dwt` is NOT a
   * disagreement — reporting one would put a warning on every office template —
   * while a `.dwt` that is really something else now gets the same sentence any
   * other misnamed file gets.
   */
  test("⛔ a .dwt holding a DWG is not a disagreement; one holding a DXF is", () => {
    expect(sniff(dwg("AC1032"), "Amalagtive_template.dwt").extensionSaid).toBeUndefined();
    expect(sniff(dwg("AC1032"), "Amalagtive_template.dwt").format).toBe("dwg");
    expect(sniff(ascii("  0\nSECTION\n"), "pretend.dwt").extensionSaid).toBe("dwg");
  });
});

describe("the SKP signature is found past a leading mark", () => {
  test("with no byte-order mark", () => {
    const bytes = new Uint8Array(128);
    bytes.set(utf16le("SketchUp Model"));
    expect(sniff(bytes, "a.skp").format).toBe("skp");
  });

  test("and not found in a file that merely mentions it in ASCII", () => {
    // The signature is UTF-16, so ASCII text saying the same words must not match —
    // otherwise a README would sniff as a model.
    expect(sniff(ascii("This is a SketchUp Model export"), "notes.txt").format).not.toBe("skp");
  });
});
