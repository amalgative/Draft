import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { importDwg, type DwgImportResult } from "./dwgImport";
import { importDxf } from "./dxfImport";
import { readDwgMaterial, writeDwgMaterialFields, type DwgMaterialRead } from "./dwgMaterial";
import { ACAD_MAP_CHANNELS, acadMaterialDefaults, materialFromAcad, type MaterialLoss } from "./acadMaterial";
import { dwgExportDegraded, exportDwg } from "./dwgExport";
import {
  dwgFormatOf,
  dwgIsR2013Plus,
  readDwgClasses,
  readDwgObjectHead,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgStringStream,
} from "./convert/dwg";
import { DwgBits } from "./convert/dwgBits";
import { DwgBitWriter } from "./convert/dwgBitWriter";
import { openDwgSections } from "./convert/dwgR2007";
import { itPrivate, privatePath } from "../testing/privateFixtures";
import { mergeDwg, mergeDxfResult } from "../commands/file/mergeImport";
import { createDrawing, type Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { loadKernel } from "../engine/scene/boolean";
import type { EntityId } from "../engine/scene/entity";
import type { Material } from "../engine/scene/material";
import type { CommandDef } from "../commands/types";

/**
 * ⛔⛔ THE DWG MATERIAL DOOR — `docs/internal/MATERIALS_SCOPE.md` §8, cards MAT-1 and MAT-2.
 *
 * `readDwgMaterial` was written in September and nothing called it: every
 * MATERIAL in every DWG was counted in `unmapped`. This holds the door to TWO
 * readings it did not produce:
 *
 * - **the DXF twin** — `refapp-materials-R2018.dxf` is the reference
 *   application's own three materials cut from the library model, and
 *   `materialFromAcad` is the one converter both doors share, so the same
 *   drawing must land the same table whichever door it comes through;
 * - **ezdxf's reading of that twin** (`refapp-materials-R2018.json`,
 *   `tools/ezdxfMaterialOracle.py`) for the mapper matrices — the only fields
 *   a real DWG/DXF material carries that are not a default.
 *
 * ⚠⚠ **Every real DWG/DXF material there is, is one of the three defaults**
 * (§8): `ByLayer`, `ByBlock`, `Global`. So this cannot show a coloured or
 * textured DWG material arriving — no file we own holds one — and does not
 * claim to. What it CAN show is that the reader frames all three in both the
 * R2018 and the R2007 object format, and that the door files them as the DXF
 * door does.
 *
 * ⚠⚠ **The R2007 half needs the private root since 2026-10-18**: the 2007 save
 * moved to `library/library-sketch-AC1021.dwg` there (`fixtures/dwg/PROVENANCE.md`).
 * It was the repository's only AC1021 file, so without the root the two tests
 * that read it skip, and nothing public reads a MATERIAL in the R2007 object
 * format — nor holds `readDwgMaterial`'s pre-R2007 refusal, whose only witness
 * is that file's object read as R2004 (an R2018 object is refused by its frame
 * first, and says nothing about the version gate).
 */

const R2018 = "fixtures/dwg/library-sketch-solids-AC1032.dwg";
const R2007 = privatePath("library/library-sketch-AC1021.dwg");
const RESAVED = "fixtures/dwg/refapp-resaved-curves-AC1032.dwg";
const TWIN = "fixtures/dxf-materials/refapp-materials-R2018.dxf";
const ORACLE = JSON.parse(readFileSync("fixtures/dxf-materials/refapp-materials-R2018.json", "utf8")) as {
  materials: Record<string, { matrices: Record<string, number[]> }>;
};

beforeAll(async () => {
  // ⚠ The library model is 731 solids; their plan outlines are projected by the kernel.
  await loadKernel();
}, 120_000);

const imported = new Map<string, DwgImportResult>();
function load(path: string): DwgImportResult {
  let r = imported.get(path);
  if (!r) {
    let n = 0;
    r = importDwg(new Uint8Array(readFileSync(path)), () => `e${++n}` as EntityId)!;
    imported.set(path, r);
  }
  return r;
}

/**
 * Every MATERIAL object's own bytes, found by the drawing's OWN class list —
 * `dwgHoldsAcisModels`' walk, not the importer's, so a test of the importer
 * does not borrow the importer's idea of which objects are materials.
 */
function materialObjects(path: string): { bytes: Uint8Array; read: DwgMaterialRead | null }[] {
  const container = openDwgSections(new Uint8Array(readFileSync(path)))!;
  const objects = container.section("AcDb:AcDbObjects")!;
  const map = readDwgObjectMap(container.section("AcDb:Handles")!)!;
  const fmt = dwgFormatOf(container.version);
  const r2013 = dwgIsR2013Plus(container.version);
  const codes = new Set<number>();
  for (const [code, c] of readDwgClasses(container.section("AcDb:Classes")!, container.version) ?? []) {
    if (c.dxfName === "MATERIAL") codes.add(code);
  }
  const out: { bytes: Uint8Array; read: DwgMaterialRead | null }[] = [];
  for (const row of map) {
    const preamble = readDwgObjectPreamble(objects, row.offset, fmt);
    if (!preamble || !codes.has(preamble.type)) continue;
    const bytes = objects.subarray(row.offset, Math.min(row.offset + preamble.size + 16, objects.length));
    out.push({ bytes, read: readDwgMaterial(bytes, fmt, r2013) });
  }
  return out;
}

/**
 * ⚠ A DXF prints a real to 16 significant figures and the reference
 * application's DWG holds the double: `Global`'s scale is `0.0208000000566244`
 * in the twin and `0.020800000056624413` in the DWG. So the two doors are
 * compared at the precision the DXF STATES — 15 significant figures, which
 * every value in the twin round-trips at — and that is the format's limit
 * rather than a tolerance picked to make them agree.
 */
const atDxfPrecision = (m: Material): Material => ({
  ...m,
  source: undefined,
  textures: m.textures.map((t) =>
    t.mapper ? { ...t, mapper: { ...t.mapper, matrix: t.mapper.matrix.map((v) => Number(v.toPrecision(15))) } } : t,
  ),
});

function context(drawing: Drawing) {
  const said: { text: string; severity?: string }[] = [];
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `x${++n}` as EntityId,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  return { ctx, said };
}

describe("⛔⛔ MAT-1: a DWG's MATERIAL objects land in the drawing's material table", () => {
  it("the library model's three MATERIALs: Global in the table, ByLayer and ByBlock as references", () => {
    // Control: the objects ARE there — a reader finding none would pass the rest vacuously.
    expect(materialObjects(R2018).map((o) => o.read?.material.name).sort()).toEqual(["ByBlock", "ByLayer", "Global"]);
    const r = load(R2018);
    expect(r.materials.map((m) => m.name), "ByLayer and ByBlock are references, not materials (dxfImport's rule)").toEqual([
      "Global",
    ]);
    expect(r.materials.map((m) => m.id)).toEqual(["acad:Global"]);
    expect(r.materials.map((m) => m.source), "the panel's provenance label").toEqual(["dwg"]);
    expect([...r.materialLosses], "the reference application's defaults hold nothing Draft does not read").toEqual([]);
  });

  it("⚠ read, so NOT also counted in unmapped — one object, one report", () => {
    const r = load(R2018);
    // ⚠ `unmapped` is a Map keyed by per-drawing class CODE; the name is in `unmappedNames`.
    expect([...r.unmappedNames.values()]).not.toContain("MATERIAL");
    expect([...r.unmapped].length, "the report itself is still populated — the check above is not vacuous").toBeGreaterThan(0);
  });

  it("⛔ one drawing, two doors: the DWG's Global IS the DXF twin's, field for field", () => {
    const dwg = load(R2018).materials;
    const dxf = importDxf(readFileSync(TWIN, "utf8"), () => "a" as EntityId).materials;
    expect(dwg.map(atDxfPrecision)).toEqual(dxf.map(atDxfPrecision));
    expect(dxf.map((m) => m.source)).toEqual(["dxf"]);
  });

  itPrivate("⛔ the R2007 save of the same model lands the same table — the pre-R2010 preamble with R2007 fields", [R2007], () => {
    expect(materialObjects(R2007).map((o) => o.read?.material.name).sort()).toEqual(["ByBlock", "ByLayer", "Global"]);
    expect(load(R2007).materials).toEqual(load(R2018).materials);
    expect([...load(R2007).unmappedNames.values()]).not.toContain("MATERIAL");
  });

  it("⛔ the reference application's RE-SAVE of Draft's own DWG: its second shape reads whole, and says nothing", () => {
    /**
     * ⚠ `dwgMaterial.ts` item 5: flags 127, a 1/48 mapper on all six maps,
     * every map's last `RC` 0, and TWO strings where the reference
     * application's own drawings hold seven. The first reader assumed seven,
     * read the next bits as text, and reported `unreadSettings` on every import
     * of every re-saved drawing — found by `browserReadPath.test.ts`, which
     * imports one and asserts it says nothing.
     */
    for (const { read: r } of materialObjects(RESAVED)) {
      expect(r!.complete, r!.material.name).toBe(true);
      expect([...r!.losses], r!.material.name).toEqual([]);
      expect(r!.material.channelFlags).toBe(127);
    }
    const r = load(RESAVED);
    expect(r.materials.map((m) => m.name)).toEqual(["Global"]);
    expect(r.materials[0]!.textures.map((t) => t.mapper?.matrix[0])).toEqual(Array(6).fill(1 / 48));
    expect([...r.materialLosses]).toEqual([]);
    expect([...r.unmappedNames.values()]).not.toContain("MATERIAL");
  });

  it("⚠ IMPORT lands it, and says the same sentence the DXF door says", () => {
    const viaDwg = context(createDrawing());
    expect(mergeDwg(viaDwg.ctx, load(R2018), "DWG")).toBe(true);
    expect(viaDwg.ctx.drawing.materials().map((m) => m.id)).toEqual(["acad:Global"]);

    const viaDxf = context(createDrawing());
    mergeDxfResult(viaDxf.ctx, importDxf(readFileSync(TWIN, "utf8"), () => "a" as EntityId), "DXF");
    const materialLines = (said: { text: string }[]) => said.map((s) => s.text).filter((t) => /material/i.test(t));
    expect(materialLines(viaDxf.said).length, "the DXF door says something about its materials").toBeGreaterThan(0);
    expect(materialLines(viaDwg.said)).toEqual(materialLines(viaDxf.said));
  });
});

describe("⛔ DWG EXPORT writes a material WHOLE, or reports it (MAT-6)", () => {
  /**
   * ⚠ Until 2026-10-02 no material was written and every one was reported;
   * since MAT-6 a material goes out when the DWG can hold ALL of it and is
   * reported, with what stopped it, when it cannot. The writer's own guard is
   * `dwgExportMaterials.test.ts`; this keeps the reader's door honest about it.
   */
  const said = (d: Drawing): string[] => dwgExportDegraded(exportDwg(d));
  const materialLine = (lines: string[]) => lines.filter((l) => /material/i.test(l));

  it("materials of the reference application's own shape are written, and nothing is said", () => {
    const d = createDrawing();
    d.setMaterial(materialFromAcad(acadMaterialDefaults("Brick"), new Set(), "dxf"));
    d.setMaterial(materialFromAcad(acadMaterialDefaults("Glass"), new Set(), "dxf"));
    expect(exportDwg(d).materialsNotWritten).toBe(0);
    expect(materialLine(said(d))).toEqual([]);
    let n = 0;
    const back = importDwg(exportDwg(d).bytes!, () => `b${++n}` as EntityId)!;
    expect(back.materials.map((m) => m.name)).toEqual(["Global", "Brick", "Glass"]);
  });

  it("⚠ the reference application's own untouched Global is written, and not reported", () => {
    const d = createDrawing();
    d.setMaterial(load(R2018).materials[0]!);
    expect(exportDwg(d).materialsNotWritten).toBe(0);
    expect(materialLine(said(d))).toEqual([]);
  });

  it("⚠⚠ an EDITED Global: what the body holds goes out; what it cannot is reported, by name", () => {
    const global = load(R2018).materials[0]!;
    for (const [edit, lost] of [
      [{ shine: 10 }, 0],
      [{ channelFlags: 1 }, 0],
      [{ diffuse: { r: 1, g: 0, b: 0, a: 1 } }, 1],
      [{ emission: { r: 0.5, g: 0.5, b: 0.5, a: 1 } }, 1],
      [{ description: "painted" }, 1],
      [{ textures: [{ ...global.textures[0]!, path: "brick.png" }, ...global.textures.slice(1)] }, 1],
    ] as [Partial<Material>, number][]) {
      const d = createDrawing();
      d.setMaterial({ ...global, ...edit });
      const r = exportDwg(d);
      expect(r.materialsNotWritten, JSON.stringify(edit)).toBe(lost);
      expect(materialLine(dwgExportDegraded(r)).length, JSON.stringify(edit)).toBe(lost);
    }
  });
});

describe("MAT-2: readDwgMaterial on its own", () => {
  const read = Object.fromEntries(materialObjects(R2018).map((o) => [o.read!.material.name, o.read!]));

  it("each of the three: its name, its channel flags, read to the end, nothing reported", () => {
    for (const name of ["ByLayer", "ByBlock", "Global"]) {
      const r = read[name]!;
      expect(r.material.name).toBe(name);
      expect(r.material.channelFlags, `${name}: DXF 94 = 63, the six channels the reference application writes`).toBe(63);
      expect(r.complete, `${name} stopped at a field whose layout is not measured`).toBe(true);
      expect([...r.losses], name).toEqual([]);
      for (const c of ["ambient", "diffuse", "specular"] as const) {
        expect(r.material[c], `${name}.${c}`).toEqual({ method: 0, factor: 1, value: null });
      }
      expect(r.material.gloss).toBe(0.5);
      expect(r.material.opacity).toBe(1);
      expect(r.material.refractionIndex).toBe(1);
    }
  });

  it("⛔ Global's four mapper matrices are ezdxf's reading of the twin; the other two maps state nothing", () => {
    const global = read.Global!.material;
    for (const channel of ACAD_MAP_CHANNELS) {
      const want = ORACLE.materials.Global!.matrices[channel]!;
      const identity = want.every((v, i) => v === (i % 5 === 0 ? 1 : 0));
      const map = global.maps[channel];
      if (identity) {
        expect(map, `${channel}: an identity matrix at every default states nothing`).toBeUndefined();
        continue;
      }
      expect(map?.matrix?.map((v) => Number(v.toPrecision(15))), channel).toEqual(want);
      expect(map?.file).toBe("");
    }
    expect(Object.keys(global.maps).sort()).toEqual(["bump", "diffuse", "opacity", "reflection"]);
    expect(read.ByLayer!.material.maps).toEqual({});
    expect(read.ByBlock!.material.maps).toEqual({});
  });

  it("⚠ a truncated object returns null at EVERY length — never throws, never a material", () => {
    const container = openDwgSections(new Uint8Array(readFileSync(R2018)))!;
    const fmt = dwgFormatOf(container.version);
    for (const { bytes } of materialObjects(R2018)) {
      // ⚠ The object's own size is in its first bytes; a prefix shorter than it is truncated.
      const size = readDwgObjectPreamble(bytes, 0, fmt)!.size;
      for (let n = 0; n < size; n++) {
        const cut = bytes.slice(0, n);
        let got: DwgMaterialRead | null | "threw" = "threw";
        try {
          got = readDwgMaterial(cut, fmt, true);
        } catch {
          got = "threw";
        }
        expect(got, `${n} of ${size} bytes`).toBeNull();
      }
    }
  });

  it("⛔ the WRITER's half: writeDwgMaterialFields re-encodes the reference application's three bodies bit for bit", () => {
    /**
     * ⚠ The oracle is the reference application's bytes, not the reader's: the
     * body is re-read here by a frame walk of its own, and the writer's bits
     * are compared with the FILE's from that point. A field the reader skipped
     * and the writer omitted would shift every bit after it.
     *
     * ⚠⚠ This is the field writer only. The whole object, its dictionary and
     * its extension records are `dwgExportMaterials.test.ts` (MAT-6).
     */
    const container = openDwgSections(new Uint8Array(readFileSync(R2018)))!;
    const fmt = dwgFormatOf(container.version);
    for (const { bytes, read: r } of materialObjects(R2018)) {
      const bits = new DwgBits(bytes);
      readDwgObjectHead(bits, fmt);
      bits.handle();
      for (let length = bits.bs(); length !== 0; length = bits.bs()) {
        bits.handle();
        for (let k = 0; k < length; k++) bits.rc();
      }
      bits.bl();
      bits.b();
      bits.b(); // R2013+
      const bodyAt = bits.position;

      const w = new DwgBitWriter();
      const losses = new Set<MaterialLoss>();
      const strings = writeDwgMaterialFields(w, r!.material, losses);
      const written = new DwgBits(w.bytes());
      const file = new DwgBits(bytes);
      file.position = bodyAt;
      const differ: number[] = [];
      for (let i = 0; i < w.position; i++) if (written.b() !== file.b()) differ.push(i);
      expect(differ, `${r!.material.name}: bits that differ from the reference application's, of ${w.position}`).toEqual([]);
      expect(w.position, "a body of some length — not a vacuous compare").toBeGreaterThan(500);
      // ⚠ And it ENDS where the reference application's did — at the string
      // stream. The compare above is over the writer's bits only, so a writer
      // that stopped one field short matched a prefix and passed: a mutant
      // dropping the last `BD` survived.
      expect(bodyAt + w.position, `${r!.material.name}: the body's end`).toBe(readDwgStringStream(bytes, fmt)!.position);
      expect([...losses], r!.material.name).toEqual([]);
      expect(strings).toEqual([r!.material.name, "", "", "", "", "", ""]);
    }
  });

  itPrivate("⛔ a pre-R2007 format is refused rather than read with a guessed layout", [R2007], () => {
    /**
     * ⚠ The R2007 object, asked as R2004: the two share the PREAMBLE (`RL`, no
     * `MC`), so the frame parses and only the version gate stands between it
     * and a material. The R2018 object would be refused by its frame alone and
     * say nothing about the gate — a mutant deleting it survived that version.
     */
    const { bytes } = materialObjects(R2007)[0]!;
    expect(readDwgMaterial(bytes, dwgFormatOf("AC1021"), false), "control: the same bytes read as R2007").not.toBeNull();
    expect(readDwgMaterial(bytes, dwgFormatOf("AC1018"), false)).toBeNull();
  });
});
