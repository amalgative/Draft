import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    writeTextFile: vi.fn(async (path: string, text: string) => void written.set(path, text)),
    writeFileBytes: vi.fn(
      async (path: string, bytes: Uint8Array) => void writtenBytes.set(path, bytes),
    ),
  };
});

/** Every file the writers produced in this run, so the TEXT can be read back. */
const written = new Map<string, string>();
/** ⚠ And the BINARY ones — DWG goes through `writeFileBytes`, not `writeTextFile`. */
const writtenBytes = new Map<string, Uint8Array>();

import { SAVE_FORMATS, saveFormatFor } from "./saveFormats";
import { useSettingsStore } from "../../state/settingsStore";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import type { CommandContext } from "../types";
import type { EntityId } from "../../engine/scene/entity";
import { newMaterial } from "../../engine/scene/materialEdit";
import {
  assembleDwgSection,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "../../io/convert/dwg";
import { readDwgHeaderSection } from "../../io/convert/dwgHeaderSection";

/**
 * The Save As format registry (the request: a dropdown to pick the file
 * extension, so that adding support for further file types does not mean adding
 * more menus).
 *
 * ⚠ **What is worth pinning is the SHAPE, not the writers.** Each writer is
 * already tested where it lives — `exportDxf`, `exportStl`, `exportObj` all have
 * their own suites. What has no other home is the contract this registry makes:
 * that the list is data, that a lookup finds what the dropdown offered, and
 * above all that `.amdr` is NOT in it.
 */

describe("the registry is the list the dropdown is built from", () => {
  it("offers the formats Draft can actually write", () => {
    expect(SAVE_FORMATS.map((f) => f.extension).sort()).toEqual([
      "3dm",
      "3mf",
      "dwg",
      "dxf",
      "glb",
      "igs",
      "obj",
      "ply",
      "sat",
      "step",
      "stl",
      "usda",
    ]);
  });

  it("⚠ does NOT contain the drawing's own format", () => {
    /**
     * The one that would break silently. Saving an `.amdr` is not an export: it
     * sets `filePath`, marks the drawing saved and appends §18's version log.
     * An entry here that only wrote bytes would look exactly like a successful
     * save while the drawing quietly stopped recording its history — and
     * nothing would fail. `SAVEAS` keeps its own path for `.amdr` and consults
     * this only for anything else.
     */
    expect(saveFormatFor("amdr")).toBeUndefined();
  });

  it("finds a writer by extension, whatever the case", () => {
    // The extension comes off a path the drafter may have typed themselves.
    expect(saveFormatFor("dxf")?.label).toBe("DXF");
    expect(saveFormatFor("DXF")?.label).toBe("DXF");
    expect(saveFormatFor("Stl")?.extension).toBe("stl");
  });

  it("answers nothing for a format it cannot write", () => {
    // The caller falls through to the drawing's own save, so a wrong answer
    // here would write a `.pdf` as an `.amdr` and call it saved.
    expect(saveFormatFor("pdf")).toBeUndefined();
    expect(saveFormatFor("")).toBeUndefined();
  });

  it("every entry is complete enough to appear in a dropdown and be run", () => {
    // A registry is only worth having if adding a row is the whole job; a row
    // missing a label shows blank, and one missing `write` throws at Save.
    for (const f of SAVE_FORMATS) {
      expect(f.label, "a format with no label shows blank in the dropdown").toBeTruthy();
      expect(f.extension).toMatch(/^[a-z0-9]+$/);
      expect(typeof f.write).toBe("function");
    }
  });

  it("no two formats claim the same extension", () => {
    // Two writers for one extension makes `saveFormatFor` pick by array order,
    // which is a silent coin-toss about which one a Save runs.
    const exts = SAVE_FORMATS.map((f) => f.extension);
    expect(new Set(exts).size).toBe(exts.length);
  });
});

/**
 * ⛔⛔ **THE WRITER WAS TESTED AND THE SENTENCE ABOUT IT WAS NOT, AND THAT IS
 * EXACTLY WHERE THE DEFECT LIVED.**
 *
 * This file's own note above says *"what is worth pinning is the SHAPE, not the
 * writers -- each writer is already tested where it lives"*. True, and it left a
 * gap with no owner: the writer produces the file, the REGISTRY ENTRY produces
 * the sentence describing it, and nothing compared the two.
 *
 * `export.echo.dxfWritten` read **"Exported {entities} to DXF R12."** with the
 * version written into the catalogue string. It was authored when R12 was the
 * only version Draft could write, and never revisited when R2000 became the
 * DEFAULT on 2026-08-30. **So every SAVE AS and every DXFOUT for nine days wrote
 * an R2000 file and told the drafter it was R12**, in every language.
 *
 * ⚠⚠ Found by exporting one and reading the FILE: `$ACADVER` said `AC1015` and
 * the body carried `LWPOLYLINE`, which R12 has no record for. *The artefact was
 * right; the only sentence describing it was wrong* -- and a drafter who needs
 * R12 for an old system is told they got it, sends R2000, and the recipient
 * cannot open it.
 *
 * ⚠ So this asserts the message against the **FILE HEADER**, not against the
 * setting. Checking it against the setting would only prove the code agrees
 * with itself, which is the mistake this repository has shipped before.
 */
describe("⛔ the version a DXF export REPORTS is the version it WROTE", () => {
  const ACADVER = { R12: "AC1009", R2000: "AC1015" } as const;

  const ctxFor = (said: string[]): CommandContext => {
    const drawing = new Drawing("d1", "D");
    drawing.add(makeLine("a", pt(0, 0), pt(10, 0), drawing.activeLayer));
    return {
      drawing,
      echo: (text: string) => void said.push(text),
    } as unknown as CommandContext;
  };

  beforeEach(() => written.clear());

  it("the fixture writes something at all — the control", async () => {
    // Without this a writer that silently produced nothing would make every
    // case below vacuous while reading green.
    const said: string[] = [];
    await saveFormatFor("dxf")!.write(ctxFor(said), "/x/out.dxf");
    expect([...written.values()][0] ?? "").toContain("$ACADVER");
    expect(said.join("\n")).toMatch(/DXF/);
  });

  it.each(["R12", "R2000"] as const)(
    "⛔ %s: the sentence names the version in the file's own header",
    async (version) => {
      useSettingsStore.setState((s) => ({ drafting: { ...s.drafting, dxfVersion: version } }));
      const said: string[] = [];
      await saveFormatFor("dxf")!.write(ctxFor(said), `/x/${version}.dxf`);

      const text = [...written.values()][0] ?? "";
      // What the FILE says it is -- the independent half.
      expect(text, "the file did not carry the version it was asked for").toContain(
        ACADVER[version],
      );
      // What the DRAFTER was told, which is the only place the version appears.
      expect(
        said.join("\n"),
        `wrote ${ACADVER[version]} (${version}) and said: ${said.join(" | ")}`,
      ).toContain(version);
    },
  );

  /**
   * ⚠ The half that pins the DEFECT rather than the fix: an R2000 export must
   * not say R12. Without this the pair above still passes if the sentence ever
   * goes back to naming one version for both.
   */
  it("⛔⛔ an R2000 export does not say R12", async () => {
    useSettingsStore.setState((s) => ({ drafting: { ...s.drafting, dxfVersion: "R2000" } }));
    const said: string[] = [];
    await saveFormatFor("dxf")!.write(ctxFor(said), "/x/r2000.dxf");
    expect([...written.values()][0] ?? "").toContain("AC1015");
    expect(said.join("\n")).not.toMatch(/\bR12\b/);
  });

  /**
   * ⛔⛔ **THE DRAWING'S UNIT, AND THE WIRING IS THE WHOLE TEST.**
   *
   * `dxfInsUnits.test.ts` proves the writer turns a `BaseUnit` into the right
   * `$INSUNITS` code. It passes the unit in itself, so it would go on passing
   * with this row handing over nothing — `exportDxf`'s third argument defaults
   * to `unitless`, which is exactly the constant `0` this defect was. *Testing
   * the ingredients is not testing the wiring.*
   *
   * ⚠ So the setting is set in the STORE and the assertion reads the FILE. The
   * only thing between them is the row under test.
   */
  it.each([
    ["millimeters", 4],
    ["inches", 1],
    ["meters", 6],
  ] as const)("⛔ a %s drawing exports as $INSUNITS %i", async (baseUnit, code) => {
    useSettingsStore.setState((s) => ({
      drafting: { ...s.drafting, dxfVersion: "R2000" },
      units: { ...s.units, baseUnit },
    }));
    const said: string[] = [];
    await saveFormatFor("dxf")!.write(ctxFor(said), `/x/${baseUnit}.dxf`);

    const lines = ([...written.values()][0] ?? "").split(/\r\n/);
    const at = lines.indexOf("$INSUNITS");
    expect(at, "the file declared no unit at all").toBeGreaterThan(-1);
    // The pair FOLLOWING the `9 $INSUNITS`, never "the first 70 in the header".
    expect([lines[at + 1].trim(), lines[at + 2].trim()]).toEqual(["70", String(code)]);
  });

  /**
   * ⛔ And the DISPLAY units, wired the same way (0.6.7): a dimension style
   * that follows the drawing's precision writes the drafter's `DIMDEC`, and
   * `$AUPREC` is the drafter's angle precision. Set in the store, read in the
   * file — `exportDxf` defaults to Draft's own (4 and 2) with no units.
   */
  it("⛔ the drafter's precision reaches the file: Standard's DIMDEC 3, $AUPREC 1", async () => {
    useSettingsStore.setState((s) => ({
      drafting: { ...s.drafting, dxfVersion: "R2000" },
      units: { ...s.units, lengthType: "decimal", decimalPlaces: 3, angleDecimalPlaces: 1 },
    }));
    const said: string[] = [];
    await saveFormatFor("dxf")!.write(ctxFor(said), "/x/precision.dxf");
    const lines = ([...written.values()][0] ?? "").split(/\r\n/).map((l) => l.trim());
    const aup = lines.indexOf("$AUPREC");
    expect([lines[aup + 1], lines[aup + 2]]).toEqual(["70", "1"]);
    const standard = lines.findIndex((l, i) => l === "Standard" && lines[i - 1] === "2" && lines.slice(i - 12, i).includes("DIMSTYLE"));
    expect(standard).toBeGreaterThan(-1);
    const dimdec = lines.indexOf("271", standard);
    expect(lines[dimdec + 1]).toBe("3");
  });
});

/**
 * ⛔⛔ **THE DWG SEAM, AND THE WIRING IS THE WHOLE TEST.**
 *
 * `dwgInsUnits.test.ts` proves the writer turns a `BaseUnit` into the right
 * §9 `INSUNITS` code. It passes the unit in itself, so it would go on passing
 * with this row handing over nothing — `exportDwg`'s option defaults to
 * `unitless`. *Testing the ingredients is not testing the wiring.*
 *
 * ⚠⚠ And the defect this replaced makes the point sharper than it does for
 * DXF: the constant was `1`, **inches**, so an unwired seam would leave every
 * inch drawing correct and every other drawing wrong by 25.4 — which is the
 * shape that survives casual testing.
 *
 * ⚠ So the setting is set in the STORE and the assertion reads the FILE's own
 * decoded header. The only thing between them is the row under test.
 */
describe("⛔ the drawing's unit reaches the DWG file through the save seam", () => {
  const ctxFor = (said: string[]): CommandContext => {
    const drawing = new Drawing("d1", "D");
    drawing.add(makeLine("a", pt(0, 0), pt(10, 0), drawing.activeLayer));
    return { drawing, echo: (text: string) => void said.push(text) } as unknown as CommandContext;
  };

  beforeEach(() => writtenBytes.clear());

  it.each([
    ["millimeters", 4],
    ["inches", 1],
    ["meters", 6],
  ] as const)("⛔ a %s drawing exports as INSUNITS %i", async (baseUnit, code) => {
    useSettingsStore.setState((s) => ({ units: { ...s.units, baseUnit } }));
    const said: string[] = [];
    const ok = await saveFormatFor("dwg")!.write(ctxFor(said), `/x/${baseUnit}.dwg`);
    expect(ok, `the DWG row refused: ${said.join(" | ")}`).toBe(true);

    const bytes = [...writtenBytes.values()][0];
    expect(bytes, "the DWG row wrote no bytes").toBeDefined();
    const system = readDwgSystemHeader(bytes!)!;
    const pages = readDwgPageMap(bytes!, system.pageMapAddress)!;
    const sections = readDwgSectionMap(
      bytes!,
      pages.find((p) => p.number === system.sectionMapId)!.address,
    )!;
    const decoded = readDwgHeaderSection(
      assembleDwgSection(bytes!, pages, sections.find((x) => x.name === "AcDb:Header")!)!,
      "AC1032",
    );
    expect(decoded.section.values.INSUNITS).toBe(code);
  });
});

/**
 * ⛔⛔ **A DRAWING HOLDING ONLY MATERIALS SAVES AS A 3DM LIBRARY — the ruling of
 * 2026-10-03 (Q4).** It used to be refused as "nothing to export", because the
 * door asked about OBJECTS and the file can hold a material table on its own.
 *
 * ⚠ Through the SAVE ROW, not the writer: `threeDmMaterials.test.ts` already
 * showed `exportThreeDm` writes the table with nothing naming it. The refusal
 * that stopped a drafter reaching it lived here, so the wiring is the test.
 * The bytes are read back twice — by Draft's own 3DM reader and by the raw
 * binding with no Draft code between it and the archive.
 */
describe("⛔ SAVE AS 3DM of a drawing holding only materials", () => {
  type Said = { text: string; severity?: string }[];
  // ⚠ UUIDs, as `newMaterialId` mints them: a 3DM addresses materials by UUID,
  // and the writer keeps Draft's id only when it is one (`threeDmMaterial.ts`).
  const BRICK = "4c1b0a2e-6f3d-4e8a-9b71-2d5e8f0a1c33";
  const GLASS = "9e2f7d41-0b6c-4a35-8d12-7f3e6a9b5c80";
  const ctxFor = (drawing: Drawing, said: Said): CommandContext =>
    ({
      drawing,
      echo: (text: string, severity?: string) => void said.push({ text, severity }),
    }) as unknown as CommandContext;

  const libraryDrawing = (): Drawing => {
    const d = new Drawing("d1", "D");
    d.setMaterials([newMaterial(BRICK, "Brick"), newMaterial(GLASS, "Glass")]);
    return d;
  };

  beforeEach(() => writtenBytes.clear());

  it("⛔⛔ is not refused, writes an archive, and says it holds only the library", async () => {
    const d = libraryDrawing();
    const row = saveFormatFor("3dm")!;
    expect(row.refusal?.(ctxFor(d, []))).toBeNull();

    const said: Said = [];
    const ok = await row.write(ctxFor(d, said), "/x/library");
    expect(ok, `the 3DM row refused: ${said.map((s) => s.text).join(" | ")}`).toBe(true);
    const bytes = writtenBytes.get("/x/library.3dm");
    expect(bytes, "the 3DM row wrote no bytes").toBeDefined();

    // Told what the file holds, not "Exported 0 objects", and nothing as an error.
    expect(said.map((s) => s.text)).toEqual([
      "Exported 2 materials to 3DM — the drawing has no objects, so the file holds only its material library.",
    ]);
    expect(said.some((s) => s.severity === "error")).toBe(false);

    // ⚠ Draft's own reader: both materials, by id and name, and no objects.
    const { loadThreeDm } = await import("../../io/threeDmLoader");
    const { importThreeDm } = await import("../../io/threeDmImport");
    const threeDm = await loadThreeDm();
    const back = importThreeDm(bytes!, () => "x" as EntityId, threeDm, "/x/library.3dm", "millimeters");
    expect(back.entities).toEqual([]);
    expect(back.materials.map((m) => [m.id, m.name])).toEqual([
      [BRICK, "Brick"],
      [GLASS, "Glass"],
    ]);

    // ⚠ And the 3DM library itself, reading the archive with no Draft code between.
    const raw = threeDm as unknown as {
      File3dm: {
        fromByteArray(b: Uint8Array): {
          objects(): { count: number };
          materials(): { count: number; get(i: number): { name: string } };
        } | null;
      };
    };
    const file = raw.File3dm.fromByteArray(bytes!);
    expect(file, "the 3DM library could not read Draft's archive").not.toBeNull();
    expect(file!.objects().count).toBe(0);
    const table = file!.materials();
    expect(Array.from({ length: table.count }, (_, i) => table.get(i).name)).toEqual(["Brick", "Glass"]);
  }, 120_000);

  it("one material is said in the singular", async () => {
    const d = new Drawing("d1", "D");
    d.setMaterials([newMaterial("m1", "Brick")]);
    const said: Said = [];
    expect(await saveFormatFor("3dm")!.write(ctxFor(d, said), "/x/one.3dm")).toBe(true);
    expect(said[0]!.text).toMatch(/^Exported 1 material to 3DM/);
  }, 120_000);

  it("⚠ the control: a drawing with neither objects nor materials is still refused, before the dialog", async () => {
    const d = new Drawing("d1", "D");
    const said: Said = [];
    expect(saveFormatFor("3dm")!.refusal?.(ctxFor(d, said))).toMatch(/^Nothing to export/);
    expect(await saveFormatFor("3dm")!.write(ctxFor(d, said), "/x/empty.3dm")).toBe(false);
    expect(writtenBytes.size).toBe(0);
  });

  it("a drawing with objects AND materials still reports its objects", async () => {
    const d = libraryDrawing();
    d.add(makeLine("a", pt(0, 0), pt(10, 0), d.activeLayer));
    const said: Said = [];
    expect(await saveFormatFor("3dm")!.write(ctxFor(d, said), "/x/both.3dm")).toBe(true);
    expect(said[0]!.text).toMatch(/^Exported 1 object to 3DM on /);
  }, 120_000);
});
