import { describe, expect, it } from "vitest";
import { IMPORT_FORMATS, allImportExtensions, importFormatFor } from "./importFormats";
import { SAVE_FORMATS } from "./saveFormats";

/**
 * The IMPORT registry — the mirror of `saveFormats.ts`.
 *
 * ⚠ **The SHAPE is what is pinned, not the importers.** `importSvg`, the DXF
 * merge and the DWG router all have their own suites. What has no other home is
 * the contract: that the list is data, that a lookup finds what the chooser
 * offered, and that an extension nobody can read answers nothing so the caller
 * falls through to IDENTIFY rather than guessing.
 */

describe("the importable formats are data", () => {
  it("offers the formats Draft can actually read", () => {
    expect(IMPORT_FORMATS.map((f) => f.label).sort()).toEqual([
      "3DM",
      "3MF",
      /**
       * ⚠⚠ **`AI` IMPORTS AND `PDF` DOES NOT, AND AN `.ai` IS A PDF.** Both
       * real `.ai` files are `%PDF-1.5` with a real page — so this row is not a
       * second PDF importer arriving by the back door. What it adds is what a
       * `.ai` has and a PDF has not: artwork layers, and a report that most of
       * the file is artwork held in a private format Draft does not read. The
       * `pdf` case below still answers nothing, deliberately.
       */
      "AI",
      "DWF",
      "DWG",
      "DXF",
      "FBX",
      "GLTF",
      /**
       * ⚠⚠ **`IFC` ARRIVED 2026-09-19, and `sniff` had named it since the
       * converter shipped.** Its label, its extension row, its French and its
       * `["ifc","step"]` equivalence were all already here; `importExtensionFor`
       * answered `null`, so a drafter handed a model by an architect got
       * IDENTIFY. What was missing was a reader — and the part-21 half of one
       * was already in the kernel, because an IFC file IS a STEP physical file.
       *
       * ⛔ **`IFCZIP` is deliberately still absent.** Nothing on this path
       * unzips, and routing it here would refuse a ZIP with a sentence about
       * part-21 syntax.
       */
      "IFC",
      "IGES",
      /**
       * ⚠⚠ **`OBJ` AND `STL` ARRIVED 2026-09-19, and Draft had been WRITING both
       * since `STLOUT` and `OBJOUT` shipped.** `sniff` named all three format ids
       * — `stl`, `stl-binary`, `obj` — and `importExtensionFor` answered `null`
       * for every one, so the file Draft had just written came back as a format
       * Draft claimed not to read.
       */
      "OBJ",
      "PLY",
      "STEP",
      "STL",
      "SVG",
      "USD",
    ]);
  });

  it("finds an importer by extension, whatever the case", () => {
    // The extension comes off a path a drafter may have typed themselves.
    expect(importFormatFor("dxf")?.label).toBe("DXF");
    expect(importFormatFor("SVG")?.label).toBe("SVG");
    expect(importFormatFor("Dwg")?.label).toBe("DWG");
    // ⚠ A leading digit, which is the one extension here that is not a word —
    // `extensionFormat`'s pattern allows it and a lookup keyed on identifiers
    // would not.
    expect(importFormatFor("3DM")?.label).toBe("3DM");
    expect(importFormatFor("3dm")?.label).toBe("3DM");
    // ⚠ STEP is the only row with two unrelated extensions — `.step` and `.stp`
    // are both in common use and neither is a truncation of the other, so a
    // lookup that handled only the longer one would refuse half the files a
    // supplier sends.
    expect(importFormatFor("step")?.label).toBe("STEP");
    expect(importFormatFor("STP")?.label).toBe("STEP");
    expect(importFormatFor("stl")?.label).toBe("STL");
    expect(importFormatFor("OBJ")?.label).toBe("OBJ");
    expect(importFormatFor("ply")?.label).toBe("PLY");
    expect(importFormatFor("glb")?.label).toBe("GLTF");
    expect(importFormatFor("glTF")?.label).toBe("GLTF");
    expect(importFormatFor("dwf")?.label).toBe("DWF");
    expect(importFormatFor("DWFx")?.label).toBe("DWF");
    expect(importFormatFor("igs")?.label).toBe("IGES");
    expect(importFormatFor("IGES")?.label).toBe("IGES");
    expect(importFormatFor("3mf")?.label).toBe("3MF");
    expect(importFormatFor("usd")?.label).toBe("USD");
    expect(importFormatFor("usda")?.label).toBe("USD");
    expect(importFormatFor("usdc")?.label).toBe("USD");
    expect(importFormatFor("usdz")?.label).toBe("USD");
  });

  it("⚠ answers NOTHING for a format it cannot read", () => {
    /**
     * The one that matters. `IMPORT` falls through to IDENTIFY on `undefined`,
     * which describes the file and refuses it with a reason (§13.2). A registry
     * that guessed — returning the first importer, say — would hand a `.rvt` to
     * the DXF merge and report whatever that made of it.
     */
    expect(importFormatFor("rvt")).toBeUndefined();
    expect(importFormatFor("skp")).toBeUndefined();
    expect(importFormatFor("pdf")).toBeUndefined();
    expect(importFormatFor("")).toBeUndefined();
  });

  it("⚠ does not claim `.amdr`", () => {
    // Opening a drawing is not importing one: OPEN makes the file the
    // document, IMPORT converts a foreign one into a new unowned tab. A
    // registry entry here would make Import silently do the wrong one of those.
    expect(importFormatFor("amdr")).toBeUndefined();
  });

  it("every entry is complete enough to be offered and run", () => {
    for (const f of IMPORT_FORMATS) {
      expect(f.label, "a format with no label shows blank in the filter").toBeTruthy();
      expect(f.extensions.length).toBeGreaterThan(0);
      for (const e of f.extensions) expect(e).toMatch(/^[a-z0-9]+$/);
      expect(typeof f.importFrom).toBe("function");
    }
  });

  it("no two formats claim the same extension", () => {
    // Two importers for one extension makes the lookup a coin-toss decided by
    // array order — which of them a drafter's file goes through.
    const all = allImportExtensions();
    expect(new Set(all).size).toBe(all.length);
  });

  it("the chooser's filter offers every extension the registry can read", () => {
    // The filter and the dispatch must agree, or a file is listed and then
    // refused, or readable and never shown.
    for (const f of IMPORT_FORMATS) {
      for (const e of f.extensions) expect(allImportExtensions()).toContain(e);
    }
  });
});

describe("import and export stay symmetric", () => {
  it("⚠ neither registry claims the drawing's own format", () => {
    // Both are about OTHER formats: `.amdr` is saved by SAVEAS's own path,
    // which also appends §18's version log, and opened by OPEN. Either registry
    // claiming it would route the drawing through an exporter or a merge.
    expect(SAVE_FORMATS.some((f) => f.extension === "amdr")).toBe(false);
    expect(importFormatFor("amdr")).toBeUndefined();
  });

  it("DXF can be both written and read, which is the point of the pair", () => {
    expect(SAVE_FORMATS.some((f) => f.extension === "dxf")).toBe(true);
    expect(importFormatFor("dxf")).toBeDefined();
  });
});
