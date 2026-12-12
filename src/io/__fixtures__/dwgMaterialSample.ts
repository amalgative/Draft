import { createDrawing, type Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import { makeLayer } from "../../engine/scene/layer";
import { DEFAULT_UNITS, formatAngle, formatLength } from "../../engine/units/units";
import { acadMapDefaults, acadMaterialDefaults, materialFromAcad, type AcadMaterial } from "../acadMaterial";
import { exportDwg } from "../dwgExport";

/**
 * **THE DWG MATERIALS SAMPLE** — the drawing behind
 * `samples/draft-written-materials-AC1032.dwg`, the file to be opened in the
 * reference application for `docs/formats/DWG_WRITER_GAPS.md` item 12's checklist
 * (2026-10-02, MAT-6).
 *
 * ⚠ **A SEPARATE file from `draft-written-AC1032.dwg`, on purpose**: that one's
 * handles are what four of the reference application's re-saves are compared
 * against BY HANDLE, and it has no materials, so it is the file whose bytes
 * prove a drawing WITHOUT materials is written exactly as before.
 *
 * Three materials beside the three every drawing has, chosen so each shape the
 * writer produces is in the file once:
 *
 * | material | shape |
 * |---|---|
 * | `Global` | the reference application's own: four scaled maps, so an extension dictionary with four `*TILE` records |
 * | `Concrete` | every field the body carries moved off its default — gloss, opacity, refraction index, three channel strengths, the channel flags, two map blends — and two scaled maps |
 * | `Plaster` | the reference application's defaults, so no extension dictionary — the shape of its own `ByLayer` |
 *
 * Every value is an exact binary fraction, so what the reference application
 * shows and what a re-save holds can be compared to the last digit. Built the
 * way a DWG import builds them (`materialFromAcad`), because that is where a
 * writable material comes from: one made in the Materials panel has colours of
 * its own, which the measured layout has no place for, and is reported rather
 * than written.
 */
export function dwgMaterialSampleDrawing(): Drawing {
  const drawing = createDrawing((value, style, kind) =>
    kind === "angle"
      ? formatAngle(value, DEFAULT_UNITS)
      : formatLength(
          value,
          style.decimalPlaces === null ? DEFAULT_UNITS : { ...DEFAULT_UNITS, decimalPlaces: style.decimalPlaces },
        ),
  );
  const walls = makeLayer("WALLS", "#ff0000");
  drawing.addLayer(walls);
  const geometry = [
    { id: "g1", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 40, y: 0 } },
    { id: "g2", type: "line", layerId: walls.id, a: { x: 0, y: 10 }, b: { x: 40, y: 10 } },
  ] as unknown as Entity[];
  for (const e of geometry) drawing.add(e);
  for (const a of dwgMaterialSampleAcad()) drawing.setMaterial(materialFromAcad(a, new Set(), "dwg"));
  return drawing;
}

/** A mapper matrix scaling U and V by `s` — the shape of every scaled map measured. */
const scaled = (s: number): number[] => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * ⚠ `Global`'s scale exactly as the reference application's own DWG holds it —
 * the double the library drawing's four maps carry, 0.0208000000566244 in its DXF twin.
 */
export const ACAD_GLOBAL_MAP_SCALE = 0.020800000056624413;

/** The sample's three materials, as the reference application's model holds them. */
export function dwgMaterialSampleAcad(): AcadMaterial[] {
  const global = acadMaterialDefaults("Global");
  for (const channel of ["diffuse", "reflection", "opacity", "bump"] as const) {
    global.maps[channel] = { ...acadMapDefaults(), matrix: scaled(ACAD_GLOBAL_MAP_SCALE) };
  }

  const concrete = acadMaterialDefaults("Concrete");
  concrete.ambient.factor = 0.5;
  concrete.diffuse.factor = 0.75;
  concrete.specular.factor = 0.25;
  concrete.gloss = 0.375;
  concrete.opacity = 0.875;
  concrete.refractionIndex = 1.5;
  // 1 + 2 + 16: diffuse, specular and bump on; reflection, opacity, refraction off.
  concrete.channelFlags = 19;
  concrete.maps.diffuse = { ...acadMapDefaults(), blend: 0.5, matrix: scaled(0.125) };
  concrete.maps.bump = { ...acadMapDefaults(), blend: 0.25, matrix: scaled(0.0625) };

  const plaster = acadMaterialDefaults("Plaster");
  return [global, concrete, plaster];
}

/** The clock the sample is written at — `dwgSample.ts`'s. */
export const DWG_MATERIAL_SAMPLE_WHEN = new Date(Date.UTC(2026, 8, 18, 12, 0, 0));

/** The sample's bytes, as the committed file was written. */
export function dwgMaterialSampleBytes(): Uint8Array {
  return exportDwg(dwgMaterialSampleDrawing(), { now: DWG_MATERIAL_SAMPLE_WHEN, units: DEFAULT_UNITS }).bytes!;
}

/**
 * **THE DWG LAYER-MATERIALS SAMPLE** — the drawing behind
 * `samples/draft-written-layer-materials-AC1032.dwg` (0.6.6, `Layer.material`),
 * the second half of `docs/formats/DWG_WRITER_GAPS.md` item 12's checklist.
 *
 * ⚠ **A SEPARATE file from the materials sample, on purpose**: that one's
 * layers name `Global`, as all seven reference-application fixtures' do, so its
 * bytes prove a drawing whose layers carry no material of their own is written
 * exactly as before. This one is the same drawing with every layer shape in it
 * once:
 *
 * | layer | material | what it exercises |
 * |---|---|---|
 * | `0` | none | the default — `Global` |
 * | `WALLS` (red) | `Concrete` | a material with two scaled maps, so an extension dictionary |
 * | `FINISH` (blue) | `Plaster` | the reference application's defaults, no extension dictionary |
 *
 * One line on each, so a drafter can see which layer holds what.
 */
export function dwgLayerMaterialSampleDrawing(): Drawing {
  const drawing = dwgMaterialSampleDrawing();
  drawing.updateLayer("WALLS", { material: "acad:Concrete" });
  const finish = { ...makeLayer("FINISH", "#0000ff"), material: "acad:Plaster" };
  drawing.addLayer(finish);
  drawing.add({ id: "g3", type: "line", layerId: finish.id, a: { x: 0, y: 20 }, b: { x: 40, y: 20 } } as unknown as Entity);
  return drawing;
}

/** The layer-materials sample's bytes, as the committed file was written. */
export function dwgLayerMaterialSampleBytes(): Uint8Array {
  return exportDwg(dwgLayerMaterialSampleDrawing(), { now: DWG_MATERIAL_SAMPLE_WHEN, units: DEFAULT_UNITS }).bytes!;
}
