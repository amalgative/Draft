import { createDrawing, type Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import { tiltAbout } from "../../engine/scene/solid";
import { makeLayer } from "../../engine/scene/layer";
import { DEFAULT_UNITS, formatAngle, formatLength } from "../../engine/units/units";
import { exportDwg } from "../dwgExport";

/**
 * **THE DWG SOLIDS SAMPLE** — the drawing behind
 * `samples/draft-written-solids-AC1032.dwg`, the file to be opened in the
 * reference application for `docs/formats/DWG_WRITER_GAPS.md` item 14's checklist
 * (2026-10-02).
 *
 * ⚠ **A SEPARATE file**, as the other samples are, for the same reason.
 *
 * One body of each shape the polyface writer has to get right, on two layers,
 * every dimension exact in binary:
 *
 * | id | body | what it exercises |
 * |---|---|---|
 * | `s1` | box 40 × 20 × 10 at (0, 0) | six quads — the plainest case |
 * | `s2` | cylinder r 10, h 30, at (80, 10), elevation 5, layer `SOLIDS` | a faceted round body, quads and a cap ear-clipped into triangles, off the ground |
 * | `s3` | sphere r 12 at (130, 10) | triangles at the poles, quads between |
 * | `s4` | an L-shaped extrusion, h 8, at (0, 60) | a CONCAVE cap, ear-clipped |
 * | `s5` | box 20 × 20 × 20 at (80, 60), turned 30° about X | a tilted body — world coordinates, nothing reported lost of its placement |
 * | `s6` | a tetrahedron read from a file (`imported`) at (130, 60) | a mesh body, its triangles as they are |
 *
 * And a block `PEG` holding a box 4 × 4 × 12, inserted at (0, 110) — a solid
 * written INSIDE a definition, owned by its header.
 */
export function dwgSolidSampleDrawing(): Drawing {
  const drawing = createDrawing((value, style, kind) =>
    kind === "angle"
      ? formatAngle(value, DEFAULT_UNITS)
      : formatLength(
          value,
          style.decimalPlaces === null ? DEFAULT_UNITS : { ...DEFAULT_UNITS, decimalPlaces: style.decimalPlaces },
        ),
  );
  drawing.addLayer(makeLayer("SOLIDS", "#0000ff"));
  const solid = (id: string, layerId: string, x: number, y: number, primitive: unknown, extra: object = {}) =>
    ({ id, type: "solid", layerId, at: { x, y }, rotation: 0, primitive, ...extra }) as unknown as Entity;
  for (const e of [
    solid("s1", "0", 0, 0, { kind: "box", length: 40, width: 20, height: 10 }),
    solid("s2", "SOLIDS", 80, 10, { kind: "cylinder", radius: 10, height: 30 }, { elevation: 5 }),
    solid("s3", "SOLIDS", 130, 10, { kind: "sphere", radius: 12 }),
    solid("s4", "0", 0, 60, {
      kind: "extrusion",
      profileId: "",
      loop: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 10 },
        { x: 10, y: 10 },
        { x: 10, y: 25 },
        { x: 0, y: 25 },
        { x: 0, y: 0 },
      ],
      height: 8,
    }),
    solid("s5", "0", 80, 60, { kind: "box", length: 20, width: 20, height: 20 }, { tilt: tiltAbout({ x: 1, y: 0, z: 0 }, Math.PI / 6) }),
    solid("s6", "SOLIDS", 130, 60, {
      kind: "imported",
      mesh: {
        verts: [0, 0, 0, 16, 0, 0, 0, 16, 0, 0, 0, 16],
        tris: [0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2],
      },
      plan: [],
      file: "",
      name: "",
      closed: true,
    }),
  ]) {
    drawing.add(e);
  }
  drawing.setBlock({
    id: "PEG",
    name: "PEG",
    basePoint: { x: 0, y: 0 },
    entities: [solid("p1", "0", 0, 0, { kind: "box", length: 4, width: 4, height: 12 })],
  });
  drawing.add({ id: "r1", type: "blockref", layerId: "0", definitionId: "PEG", at: { x: 0, y: 110 }, rotation: 0, scale: { x: 1, y: 1 } } as Entity);
  return drawing;
}

/** The clock the sample is written at — `dwgSample.ts`'s. */
export const DWG_SOLID_SAMPLE_WHEN = new Date(Date.UTC(2026, 8, 18, 12, 0, 0));

/** The sample's bytes, as the committed file was written. */
export function dwgSolidSampleBytes(): Uint8Array {
  return exportDwg(dwgSolidSampleDrawing(), { now: DWG_SOLID_SAMPLE_WHEN, unit: "millimeters", units: DEFAULT_UNITS }).bytes!;
}
