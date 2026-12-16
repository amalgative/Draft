import { describe, expect, it } from "vitest";
import { importExtensionFor } from "./transferCommands";
import { IMPORT_FORMATS, importFormatFor } from "./importFormats";
import type { FormatId } from "../../io/convert/sniff";

/**
 * ⛔⛔ **IMPORT REFUSED A FILE AND THEN TOLD THE DRAFTER TO RUN IMPORT.**
 *
 * Driven in the built app on 2026-09-08 with a DXF named `.bak` — the reference
 * application writes a `.bak` on every save, so this is a name a drafter really holds:
 *
 *     Aucun importateur pour ".bak". DXF, DWG et SVG sont construits ...
 *     dxf-wearing.bak : DXF (ASCII) (flux de codes de groupe DXF).
 *     Ce fichier peut etre importe -- lancez IMPORT ou DWGIN.
 *
 * **Following the third line returns to the first.** One half read the NAME and
 * was wrong; the other read the BYTES and was right; nothing reconciled them.
 * It was ruled that IMPORT gets the content-based fallback OPEN has.
 *
 * ⚠ This tests the MAPPING, which is the part that can silently rot. The read
 * itself is `sniff`, covered by `sniff.test.ts`.
 */

/**
 * ⚠ Written out rather than derived, because a TYPE cannot be enumerated at run
 * time — but typed as `FormatId[]`, so a member that stops existing is a compile
 * error, and a member ADDED makes `importExtensionFor`'s exhaustive switch fail
 * to build. Between the two, this list cannot silently fall behind.
 */
const EVERY_FORMAT: FormatId[] = [
  "dwg", "dxf", "dxf-binary", "rvt", "rfa", "skp", "ifc", "ifczip", "step",
  /**
   * ⚠⚠ **`"ai"` WAS THE FIRST MEMBER TO SHOW HOW THIS LIST CAN FALL BEHIND, and
   * the claim above needs the correction.** It says a member added to `FormatId`
   * "makes `importExtensionFor`'s exhaustive switch fail to build" — true, and
   * that switch is in ANOTHER FILE. Adding `"ai"` there satisfied the compiler
   * completely while this array still did not name it, so the format was
   * importable, routable, and absent from the list that checks the two agree.
   *
   * ⚠ It did not fall SILENTLY — the reachability case below went red, which is
   * the property doing its job. But it went red saying `AI` was unreachable when
   * `AI` was perfectly reachable and only unlisted, so the message named the
   * wrong fault. Worth knowing before believing the next one.
   */
  "3dm", "pdf", "ai", "svg", "stl", "stl-binary", "obj", "ply", "dwf", "dwfx", "gltf", "glb", "iges", "3mf", "amdr",
  "cfb", "zip", "unknown",
];

describe("⛔ IMPORT can reach a format by its CONTENT", () => {
  it("the import table is not empty — the control", () => {
    // Without this, an IMPORT_FORMATS that failed to load would make the
    // reachability case below pass by having nothing to look for.
    expect(IMPORT_FORMATS.length).toBeGreaterThan(3);
    expect(EVERY_FORMAT.length).toBeGreaterThan(15);
  });

  /**
   * ⛔⛔ **THE PROPERTY: every format Draft can import is reachable from bytes.**
   * Add an importer for STL tomorrow and this fails until `importExtensionFor`
   * routes it — which is the only thing that stops the loop coming back for a
   * new format.
   */
  it("⛔⛔ every importable format is reachable by content", () => {
    const reachable = new Set(
      EVERY_FORMAT.map((f) => importExtensionFor(f)).filter((e): e is string => e !== null),
    );
    const unreachable = IMPORT_FORMATS.filter(
      (f) => !f.extensions.some((e) => reachable.has(e)),
    ).map((f) => f.label);
    expect(
      unreachable,
      `Draft imports these but no sniffed format routes to them, so a file of ` +
        `that type wearing the wrong name is refused and then recommended: ` +
        unreachable.join(", "),
    ).toEqual([]);
  });

  /** ⚠ No dangling mapping: every extension named here has a real importer. */
  it.each(EVERY_FORMAT)("⚠ %s maps to a real importer, or to nothing", (format) => {
    const ext = importExtensionFor(format);
    if (ext === null) return;
    expect(importFormatFor(ext), `${format} maps to ".${ext}", which imports nothing`).toBeDefined();
  });

  /**
   * ⚠⚠ Binary DXF goes to the **DWG** importer, matching OPEN's routing and for
   * the same reason: `convertToDxf` handles it, and the DXF importer reads TEXT.
   * Pinned because it reads like a mistake to anyone who has not met `convert`.
   */
  it("⚠ a BINARY dxf is routed to the DWG importer, as OPEN routes it", () => {
    expect(importExtensionFor("dxf-binary")).toBe("dwg");
    expect(importExtensionFor("dxf")).toBe("dxf");
  });

  /**
   * ⛔ The other direction, which stops this becoming "route everything and hope":
   * a format Draft genuinely cannot import must answer null, so the drafter gets
   * IDENTIFY's description instead of a failed import.
   */
  /**
   * ⚠⚠ **`stl` AND `obj` LEFT THIS LIST ON 2026-09-19**, which is the case the
   * note above predicted in these words: *"Add an importer for STL tomorrow and
   * this fails until `importExtensionFor` routes it."* The line is CHANGED
   * rather than deleted so the reversal is visible to whoever reads it next.
   */
  it.each(["pdf", "rvt", "zip", "unknown", "amdr"] as FormatId[])(
    "⛔ %s has no importer and says so",
    (format) => {
      expect(importExtensionFor(format)).toBeNull();
    },
  );

  it("⚠ the formats a drafter actually holds all route", () => {
    // The five in IMPORT_FORMATS today, by the FormatId sniff returns for each.
    expect(importExtensionFor("dwg")).toBe("dwg");
    expect(importExtensionFor("svg")).toBe("svg");
    expect(importExtensionFor("step")).toBe("step");
    expect(importExtensionFor("3dm")).toBe("3dm");
    expect(importExtensionFor("obj")).toBe("obj");
    expect(importExtensionFor("ply")).toBe("ply");
    expect(importExtensionFor("gltf")).toBe("glb");
    expect(importExtensionFor("glb")).toBe("glb");
    expect(importExtensionFor("dwf")).toBe("dwf");
    expect(importExtensionFor("dwfx")).toBe("dwf");
    expect(importExtensionFor("iges")).toBe("igs");
    expect(importExtensionFor("3mf")).toBe("3mf");
    // ⚠⚠ BOTH STL encodings reach the SAME row, unlike `dxf-binary` above: the
    // STL importer reads bytes and decides the encoding itself, so there is no
    // converter to route around.
    expect(importExtensionFor("stl")).toBe("stl");
    expect(importExtensionFor("stl-binary")).toBe("stl");
    /**
     * ⚠⚠ **`ifc` ROUTES TO ITS OWN ROW AND NOT TO `step`**, though `sniff`
     * calls the two equivalent and one parser reads both. The STEP row builds
     * solid bodies through the geometry kernel; an IFC file has none of that
     * shape, so routing it there would report zero bodies and say nothing
     * about the building. The equivalence is about NAMING a file, not about
     * reading one.
     */
    expect(importExtensionFor("ifc")).toBe("ifc");
    // ⛔ And its zipped sibling still does not, because nothing here unzips.
    expect(importExtensionFor("ifczip")).toBeNull();
  });
});
