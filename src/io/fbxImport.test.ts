import { describe, expect, it } from "vitest";
import { sniff } from "./convert/sniff";
import { importFormatFor } from "../commands/file/importFormats";
import { looksLikeFbx, readFbx } from "./fbxImport";

const enc = new TextEncoder();

describe("FBX importer (looksLikeFbx, readFbx, sniff, importFormatFor)", () => {
  it("detects binary and ASCII FBX headers via looksLikeFbx and sniff", () => {
    const bin = enc.encode("Kaydara FBX Binary  \x00\x1a\x00");
    expect(looksLikeFbx(bin)).toBe(true);
    expect(sniff(bin, "prop.fbx").format).toBe("fbx");

    const ascii = enc.encode("; FBX 7.4.0 project file\nFBXHeaderExtension: {\n}\n");
    expect(looksLikeFbx(ascii)).toBe(true);
    expect(sniff(ascii, "scene.fbx").format).toBe("fbx");

    const bad = enc.encode("not an fbx file at all");
    expect(looksLikeFbx(bad)).toBe(false);
  });

  it("refuses non-FBX and corrupt bytes gracefully without throwing", async () => {
    const notFbx = await readFbx(enc.encode("hello world"));
    expect(notFbx.ok).toBe(false);
    if (!notFbx.ok) expect(notFbx.refusal).toBe("notFbx");

    const corrupt = await readFbx(enc.encode("Kaydara FBX Binary  \x00\x1a\x00garbage"));
    expect(corrupt.ok).toBe(false);
    if (!corrupt.ok) expect(corrupt.refusal).toBe("corrupt");
  });

  it("registers FBX inside importFormats", () => {
    const fmt = importFormatFor("fbx");
    expect(fmt?.label).toBe("FBX");
    expect(fmt?.extensions).toContain("fbx");
  });
});
