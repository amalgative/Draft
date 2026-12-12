import { beforeAll, describe, expect, it } from "vitest";
// ⚠ The escape hatch `dxfTextStyle.test.ts` uses: no `@types/node` here.
// @ts-expect-error no @types/node in this app tsconfig
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf, type DxfImportResult } from "./dxfImport";
import { mergeDxfResult } from "../commands/file/mergeImport";
import { amdrJson, deserialize, serialize } from "./amdr";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { loadKernel } from "../engine/scene/boolean";
import { BY_BLOCK, type Entity, type EntityId } from "../engine/scene/entity";
import type { Material } from "../engine/scene/material";
import type { CommandDef } from "../commands/types";
import { makeLayer } from "../engine/scene/layer";
import { newMaterial } from "../engine/scene/materialEdit";
import { tPlural } from "../i18n/t";
import { acadFromMaterial, wordOfColor, type AcadMaterial, type MaterialLoss } from "./acadMaterial";
import { exactDecimal, readDxfMaterial } from "./dxfMaterial";

/**
 * ⛔⛔ THE DXF MATERIALS GUARD — `docs/internal/MATERIALS_SCOPE.md` §6 ruling 2 and §8.
 *
 *     source .dxf → importDxf → mergeDxfResult (IMPORT's own merge) → serialize
 *                 → amdrJson → deserialize → adoptFrom (OPEN's own door)
 *                 → exportDxf → re-read
 *
 * ## ⚠⚠ WHAT IT COMPARES AGAINST: THE SOURCE, READ BY SOMEBODY ELSE
 *
 * Every expectation is `tools/ezdxfMaterialOracle.py`'s reading of the SOURCE
 * file — ezdxf 1.4.4, MIT — committed beside it as JSON. Never Draft's own
 * reading of the source: a field Draft's reader dropped would vanish from both
 * sides of that comparison and pass (the repo's *round trip compared to itself*).
 * The re-read of the export is done TWICE: by ezdxf live, when python3 and ezdxf
 * are here, and by Draft always — both against the source's oracle.
 *
 * The two sources were written by ezdxf and by the reference application, never
 * by Draft:
 * - `ezdxf-materials-R2010.dxf` states every field Draft carries on every kind
 *   of object that can name a material, each on its own layer;
 * - `refapp-materials-R2018.dxf` is the reference application's own three
 *   materials, cut verbatim from the library model — the only real materials there
 *   are (§8.1).
 *
 * ⚠ Written BEFORE the reader and writer existed; every assertion here failed
 * against the tree they were written on (no MATERIAL was read or written).
 */

type OracleMaterial = Record<string, unknown> & { matrices: Record<string, number[]> };
interface Oracle {
  materials: Record<string, OracleMaterial>;
  entities: { space: string; layer: string; material: string | null; type: string }[];
  layers: Record<string, string | null>;
}

const FIXTURES = new URL("../../fixtures/dxf-materials/", import.meta.url);
const fixture = (name: string): string => readFileSync(new URL(name, FIXTURES), "utf8") as string;
const oracleOf = (name: string): Oracle => JSON.parse(fixture(name.replace(/\.dxf$/, ".json"))) as Oracle;

beforeAll(async () => {
  // ⚠ A 3DSOLID's and a MESH's plan outlines are projected by the kernel.
  await loadKernel();
}, 120_000);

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

/** OPEN's door: through the string the desktop writes, `deserialize`, `adoptFrom`. */
function saveAndReopen(d: Drawing): Drawing {
  const { drawing, dropped } = deserialize(JSON.parse(amdrJson(serialize(d))) as unknown, "reopened");
  expect(dropped.materials, "material rows dropped on load").toBe(0);
  expect(dropped.tables.materials, "the whole material table dropped on load").toBe(false);
  const opened = createDrawing();
  opened.adoptFrom(drawing);
  return opened;
}

/** The whole trip, returning the DXF Draft wrote and what IMPORT said. */
function trip(text: string) {
  const d = createDrawing();
  const { ctx, said } = context(d);
  const imported = importDxf(text, () => ctx.nextId());
  expect(mergeDxfResult(ctx, imported, "DXF")).toBe(true);
  const reopened = saveAndReopen(d);
  const out = exportDxf(reopened, "R2000", "millimeters");
  return { imported, drawing: d, reopened, said, out };
}

/** ezdxf's reading of Draft's export, or null when this machine has no ezdxf. */
function ezdxfRead(text: string): Oracle | null {
  const path = `${tmpdir()}/amdr-materials-${Date.now()}-${Math.random().toString(36).slice(2)}.dxf`;
  writeFileSync(path, text);
  try {
    const script = new URL("../../tools/ezdxfMaterialOracle.py", import.meta.url).pathname;
    const r = spawnSync("python3", [decodeURIComponent(script), path], { encoding: "utf8" });
    if (r.status !== 0) return null;
    return JSON.parse(r.stdout as string) as Oracle;
  } catch {
    return null;
  } finally {
    try {
      unlinkSync(path);
    } catch {
      /* the temp file is not the test */
    }
  }
}

/**
 * Draft's reading in the ORACLE's terms: each material through the one
 * converter the writer uses, named as ezdxf names its attributes.
 */
function asOracle(a: AcadMaterial): OracleMaterial {
  const o: OracleMaterial = { description: a.description, matrices: {} };
  for (const c of ["ambient", "diffuse", "specular"] as const) {
    o[`${c}_color_method`] = a[c].method;
    o[`${c}_color_factor`] = a[c].factor;
    o[`${c}_color_value`] = a[c].value;
  }
  o.specular_gloss_factor = a.gloss;
  o.opacity = a.opacity;
  o.refraction_index = a.refractionIndex;
  o.reflectivity = a.reflectivity;
  o.channel_flags = a.channelFlags;
  for (const ch of ["diffuse", "specular", "reflection", "opacity", "bump", "refraction"] as const) {
    const m = a.maps[ch];
    o[`${ch}_map_blend_factor`] = m?.blend ?? 1;
    o[`${ch}_map_source`] = m?.source ?? 1;
    o[`${ch}_map_file_name`] = m?.file ?? "";
    o[`${ch}_map_projection_method`] = m?.projection ?? 1;
    o[`${ch}_map_tiling_method`] = m?.tiling ?? 1;
    o[`${ch}_map_auto_transform_method`] = m?.autoTransform ?? 1;
    o.matrices[ch] = m?.matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }
  return o;
}

/**
 * The fields compared, and the ONE normalisation: a colour VALUE is compared
 * only where its channel overrides the object's colour — the reference
 * application writes none where it does not (method 0), and nothing draws with
 * one there.
 */
function normalised(o: OracleMaterial): Record<string, unknown> {
  const out: Record<string, unknown> = { ...o, matrices: { ...o.matrices } };
  for (const c of ["ambient", "diffuse", "specular"]) {
    if (out[`${c}_color_method`] === 0) delete out[`${c}_color_value`];
  }
  // ⚠ ezdxf's absent reflectivity is None; Draft's unstated one is null. One meaning.
  if (out.reflectivity === undefined) out.reflectivity = null;
  return out;
}

/**
 * The two conversions `acadMaterial.ts` measured as not exact for every double
 * — each compared EXACTLY where the arithmetic says it is exact, and to one unit
 * in the last place where it is not. Never a blanket tolerance.
 */
function expectMaterialEqual(got: OracleMaterial, want: OracleMaterial, name: string): void {
  const g = normalised(got);
  const w = normalised(want);
  const ulp = (x: number): number => {
    const b = new Float64Array([Math.abs(x)]);
    const n = new BigInt64Array(b.buffer);
    n[0] = n[0]! + 1n;
    return b[0]! - Math.abs(x);
  };
  // opacity: exact from 0.5 up (Sterbenz); below it, the ONE rounding of
  // `1 − opacity`, which lands in [0.5, 1) — so at most half its ulp, 2^−54.
  const wo = w.opacity as number;
  if (wo >= 0.5) expect(g.opacity, `${name}: opacity`).toBe(wo);
  else expect(Math.abs((g.opacity as number) - wo), `${name}: opacity ${g.opacity} vs ${wo}`).toBeLessThanOrEqual(2 ** -54);
  const wg = w.specular_gloss_factor as number;
  expect(Math.abs((g.specular_gloss_factor as number) - wg), `${name}: gloss`).toBeLessThanOrEqual(ulp(wg));
  delete g.opacity;
  delete w.opacity;
  delete g.specular_gloss_factor;
  delete w.specular_gloss_factor;
  expect(g, `${name}: every other field, exactly`).toEqual(w);
}

/** Entity material names keyed by space and layer — the fixtures give each object its own layer. */
function byLayer(entities: Oracle["entities"]): Record<string, (string | null)[]> {
  const out: Record<string, (string | null)[]> = {};
  for (const e of entities) (out[`${e.space}|${e.layer}`] ??= []).push(e.material);
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])].sort();
  return out;
}

/** Draft's drawing in the same terms. */
function draftEntities(d: Drawing): Oracle["entities"] {
  const name = (e: Entity): string | null =>
    e.material === undefined ? null : e.material === BY_BLOCK ? "ByBlock" : (d.material(e.material)?.name ?? "??missing");
  return [
    ...[...d.modelSpace().all()].map((e) => ({ space: "model", layer: e.layerId, type: e.type, material: name(e) })),
    ...d.blocks().flatMap((b) => b.entities.map((e) => ({ space: b.id, layer: e.layerId, type: e.type, material: name(e) }))),
  ];
}

const draftMaterials = (d: Drawing | DxfImportResult): Record<string, OracleMaterial> => {
  const list: readonly Material[] = d instanceof Drawing ? d.materials() : d.materials;
  return Object.fromEntries(list.map((m) => [m.name, asOracle(acadFromMaterial(m, m.name, new Set()))]));
};

for (const source of ["ezdxf-materials-R2010.dxf", "refapp-materials-R2018.dxf"]) {
  describe(`⛔⛔ DXF materials: ${source} → .amdr → reopen → DXF, against ezdxf's reading of the source`, () => {
    const want = oracleOf(source);
    const wantNames = Object.keys(want.materials).filter((n) => n !== "ByLayer" && n !== "ByBlock").sort();

    it("the READER: Draft's import of the source says what ezdxf says", () => {
      const imported = importDxf(fixture(source), (() => {
        let n = 0;
        return () => `r${++n}` as EntityId;
      })());
      const got = draftMaterials(imported);
      expect(Object.keys(got).sort(), "which materials").toEqual(wantNames);
      for (const n of wantNames) expectMaterialEqual(got[n]!, want.materials[n]!, n);
    });

    it("⛔ the FULL TRIP, re-read by Draft: every material, field for field", () => {
      const { reopened, out } = trip(fixture(source));
      const back = importDxf(out.text, (() => {
        let n = 0;
        return () => `b${++n}` as EntityId;
      })());
      const got = draftMaterials(back);
      expect(Object.keys(got).sort(), "which materials").toEqual(wantNames);
      for (const n of wantNames) expectMaterialEqual(got[n]!, want.materials[n]!, n);
      // …and the reopened drawing held them, not only the file.
      expect(reopened.materials().map((m) => m.name).sort()).toEqual(wantNames);
    });

    it("⛔ the FULL TRIP, re-read by ezdxf: every material, field for field", () => {
      const { out } = trip(fixture(source));
      const got = ezdxfRead(out.text);
      if (got === null) {
        expect(out.text, "no ezdxf — only Draft's re-read above ran").toContain("AcDbMaterial");
        return;
      }
      expect(Object.keys(got.materials).sort()).toEqual(Object.keys(want.materials).sort());
      // ⚠ `ByLayer` and `ByBlock` are references, not carried: Draft writes them
      // as the reference application does, which its witness's own block below
      // checks.
      for (const n of wantNames) expectMaterialEqual(got.materials[n]!, want.materials[n]!, n);
    });

    it("⛔ every object keeps ITS OWN material — by the name its 347 resolves to", () => {
      const { reopened, out } = trip(fixture(source));
      const expected = byLayer(want.entities);
      // Draft's drawing after reopen, and ezdxf's reading of the export.
      expect(byLayer(draftEntities(reopened)), "the reopened drawing").toEqual(expected);
      const got = ezdxfRead(out.text);
      if (got) {
        const e = byLayer(got.entities);
        // ⚠ Draft writes its own `*D` blocks and none here; anything it adds is on
        // no source layer, so compare the source's keys.
        for (const k of Object.keys(expected)) expect(e[k], `ezdxf: ${k}`).toEqual(expected[k]);
      }
    });

    /**
     * ⛔ LAYER MATERIALS (`Layer.material`, 0.6.6): every source layer's 347,
     * by the name it resolves to, through the whole trip — Draft's reopened
     * drawing, Draft's re-read of the export, and ezdxf's. ⚠ Absent is
     * `Global`, which is what the oracle reads for a layer naming the default.
     */
    it("⛔ every LAYER keeps its material — by the name its 347 resolves to", () => {
      const { reopened, out } = trip(fixture(source));
      const layerNames = (d: Drawing): Record<string, string> =>
        Object.fromEntries(
          d.layers().map((l) => [l.id, l.material === undefined ? "Global" : (d.material(l.material)?.name ?? "??missing")]),
        );
      const back = createDrawing();
      expect(mergeDxfResult(context(back).ctx, importDxf(out.text, (() => {
        let n = 0;
        return () => `l${++n}` as EntityId;
      })()), "DXF")).toBe(true);
      const got = ezdxfRead(out.text);
      // ⚠ Only the layers Draft keeps — the reference application witness's
      // `Defpoints` holds nothing and does not arrive — and never fewer than
      // all but that one.
      const kept = Object.keys(want.layers).filter((k) => reopened.layer(k));
      expect(kept.length, "the layers that arrived").toBeGreaterThanOrEqual(Object.keys(want.layers).length - 1);
      for (const k of kept) {
        expect(layerNames(reopened)[k], `reopened: ${k}`).toBe(want.layers[k]);
        expect(layerNames(back)[k], `Draft's re-read: ${k}`).toBe(want.layers[k]);
        if (got) expect(got.layers[k], `ezdxf: ${k}`).toBe(want.layers[k]);
      }
      // ⚠ Not vacuous where the source has one: a layer naming a material of its own.
      if (source.startsWith("ezdxf")) expect(Object.values(want.layers)).toContain("Glass");
    });
  });
}

describe("⛔ the ezdxf source: what the fixture was built to exercise", () => {
  const want = oracleOf("ezdxf-materials-R2010.dxf");

  it("covers every kind of object that names a material, and ByBlock, and none", () => {
    const kinds = new Set(want.entities.filter((e) => e.material).map((e) => e.type));
    for (const k of ["LINE", "CIRCLE", "LWPOLYLINE", "TEXT", "INSERT", "MESH", "3DFACE", "3DSOLID"]) {
      expect(kinds, k).toContain(k);
    }
    expect(want.entities.some((e) => e.material === "ByBlock")).toBe(true);
    expect(want.entities.some((e) => e.material === null)).toBe(true);
    expect(want.entities.some((e) => e.space !== "model" && e.material)).toBe(true);
  });

  it("⛔ a SOLID keeps its material through the trip — the 3DSOLID and the MESH both", () => {
    const { reopened } = trip(fixture("ezdxf-materials-R2010.dxf"));
    const solids = [...reopened.modelSpace().all()].filter((e) => e.type === "solid");
    const on = (layer: string) => solids.filter((e) => e.layerId === layer).map((e) => reopened.material(e.material!)?.name);
    expect(on("solid"), "the 3DSOLID").toEqual(["Oak"]);
    expect(on("mesh"), "the MESH").toEqual(["Glass"]);
    expect(on("faces"), "the 3DFACE pair, one body").toEqual(["Oak"]);
  });

  it("⛔ a layer naming a material KEEPS it — Global lands as absent, and nothing is reported", () => {
    const { said, imported, reopened } = trip(fixture("ezdxf-materials-R2010.dxf"));
    const named = imported.layers.filter((l) => l.material !== undefined);
    expect(named.map((l) => [l.id, l.material]), "only layer-mat names one that is not Global").toEqual([
      ["layer-mat", "acad:Glass"],
    ]);
    // …and the drawing that went through `.amdr` and OPEN still says so.
    expect(reopened.layer("layer-mat")?.material).toBe("acad:Glass");
    expect(reopened.material("acad:Glass")?.name).toBe("Glass");
    const text = said.map((s) => s.text).join("\n");
    expect(text).not.toMatch(/layers? named a material/);
    expect(text).toContain("Kept 3 materials from the drawing");
  });

  it("⚠ the export of a DXF material reports NOTHING lost — there is nothing to lose", () => {
    const { out } = trip(fixture("ezdxf-materials-R2010.dxf"));
    expect(out.report.degraded.join("\n")).not.toMatch(/Materials were written without/);
    expect(out.report.degraded.join("\n")).not.toMatch(/naming a material/);
  });

  it("⚠ the ONE conversion that drifts, pinned: Glass's opacity 0.1 comes home one ulp off", () => {
    // `acadMaterial.ts` measured it: 1 − (1 − 0.1) is 0.09999999999999998.
    // Pinned so a change that makes it exact announces itself here.
    const { reopened } = trip(fixture("ezdxf-materials-R2010.dxf"));
    const glass = reopened.materials().find((m) => m.name === "Glass")!;
    expect(1 - glass.transparency).toBe(0.09999999999999998);
  });
});

describe("⛔ the reference application's own materials — the only real ones there are", () => {
  it("reads what the reference application wrote: Global's four 0.0208 mapper matrices, at full precision", () => {
    const imported = importDxf(fixture("refapp-materials-R2018.dxf"), () => "a" as EntityId);
    const global = imported.materials.find((m) => m.name === "Global")!;
    expect(imported.materials.map((m) => m.name), "ByLayer and ByBlock are references, not materials").toEqual(["Global"]);
    const scaled = global.textures.filter((t) => t.mapper?.matrix[0] === 0.0208000000566244).map((t) => t.slot);
    expect(scaled.sort()).toEqual(["bump", "diffuse", "environment", "transparency"]);
    expect(global.textures.every((t) => t.path === ""), "none has an image").toBe(true);
    expect(global.channels, "every channel takes the object's colour").toEqual({
      ambient: { fromObject: true, factor: 1 },
      diffuse: { fromObject: true, factor: 1 },
      specular: { fromObject: true, factor: 1 },
    });
    expect(global.channelFlags).toBe(63);
  });

  it("⛔ ByLayer and ByBlock go out exactly as the reference application wrote them (ezdxf's reading)", () => {
    const want = oracleOf("refapp-materials-R2018.dxf");
    const got = ezdxfRead(trip(fixture("refapp-materials-R2018.dxf")).out.text);
    if (!got) return;
    for (const n of ["ByLayer", "ByBlock"]) expectMaterialEqual(got.materials[n]!, want.materials[n]!, n);
  });

  it("⚠ its imageless tiling records and default layer are NOT reported — nothing is lost", () => {
    const { said } = trip(fixture("refapp-materials-R2018.dxf"));
    const text = said.map((s) => s.text).join("\n");
    expect(text).not.toContain("kept without what Draft does not read");
    expect(text).not.toContain("layer named a material");
  });
});

describe("the DXF record's own rules", () => {
  it("⚠ reads by POSITION: bump's 270 is not the tail's luminance mode, and 76 is the specular method", () => {
    const pairs = [
      [100, "AcDbMaterial"], [1, "P"], [44, "0.25"], [76, "1"], [45, "0.5"], [92, String(wordOfColor({ r: 1, g: 0, b: 0, a: 1 }))],
      [143, "0.5"], [8, "b.png"], [270, "3"], [145, "1.5"], [464, "12"], [270, "2"], [94, "7"],
    ].map(([code, value]) => ({ code: code as number, value: value as string }));
    const read = readDxfMaterial(pairs);
    expect(read.material.maps.bump?.projection, "bump projection").toBe(3);
    expect(read.material.specular.method).toBe(1);
    expect(read.material.specular.factor).toBe(0.5);
    expect(read.material.refractionIndex).toBe(1.5);
    expect(read.material.channelFlags).toBe(7);
    expect([...read.losses], "the tail's luminance is reported, not carried").toEqual(["advanced" satisfies MaterialLoss]);
  });

  it("⚠ writes every real at full precision, never in exponent form", () => {
    for (const v of [0.0208000000566244, 1e-7, 1.5e-12, -3.25e-8, 1e21 + 4096, 0.1]) {
      const s = exactDecimal(v);
      expect(s).not.toMatch(/e/i);
      expect(Number(s), s).toBe(v);
    }
  });

  it("the reference application's witness file IS the verbatim cut (nine records by handle)", () => {
    const text = fixture("refapp-materials-R2018.dxf");
    for (const h of ["72", "96", "97", "98", "110", "111", "112", "113", "114"]) {
      expect(text).toMatch(new RegExp(`\\r\\n  5\\r\\n${h}\\r\\n`));
    }
    expect(existsSync(new URL("refapp-materials-R2018.json", FIXTURES))).toBe(true);
  });

  /**
   * ⛔ A LAYER naming a material the drawing does not hold (`Layer.material`)
   * goes out naming `Global` — never a dangling handle — and the save SAYS so;
   * a layer naming one it holds is not counted, and a drawing without
   * materials writes no 347 at all, the record it always wrote.
   */
  it("⛔ a layer's 347: its own, else Global and SAID — and none without materials", () => {
    const d = createDrawing();
    d.setMaterial({ ...newMaterial("m-oak", "Oak"), source: "dxf" });
    d.addLayer({ ...makeLayer("OWN"), material: "m-oak" });
    d.addLayer({ ...makeLayer("LOST"), material: "gone" });
    const out = exportDxf(d, "R2000", "millimeters");
    const back = importDxf(out.text, () => "x" as EntityId);
    expect(back.layers.find((l) => l.id === "OWN")?.material).toBe("acad:Oak");
    expect(back.layers.find((l) => l.id === "LOST")?.material, "LOST names Global, which lands as absent").toBeUndefined();
    expect(out.report.degraded).toContain(tPlural("dxfExport.degraded.layerMaterialMissing", 1));
    // Every LAYER names a material once the file has them — the reference
    // application's own shape.
    const layerCodes = (text: string): number[][] => {
      const lines = text.split(/\r?\n/);
      const records: number[][] = [];
      let current: number[] | null = null;
      for (let i = 0; i + 1 < lines.length; i += 2) {
        const code = Number(lines[i]!.trim());
        if (code === 0) {
          current = lines[i + 1]!.trim() === "LAYER" ? [] : null;
          if (current) records.push(current);
        } else current?.push(code);
      }
      return records;
    };
    const records = layerCodes(out.text);
    expect(records.length).toBe(d.layers().length);
    for (const codes of records) expect(codes).toContain(347);

    const bare = createDrawing();
    bare.addLayer(makeLayer("PLAIN"));
    const plain = layerCodes(exportDxf(bare, "R2000", "millimeters").text);
    expect(plain.length).toBe(2);
    for (const codes of plain) expect(codes).not.toContain(347);
  });
});
