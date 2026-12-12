import { createDrawing, type Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import { DEFAULT_UNITS, formatAngle, formatLength } from "../../engine/units/units";
import { makeDimensionFields, type DimType } from "../../engine/scene/dimension";
import { measureDimension } from "../../engine/dimension/geometry";
import type { Point } from "../../engine/geometry/vec";
import { exportDwg } from "../dwgExport";

/**
 * **THE DWG DIMENSION-KINDS SAMPLE** — the drawing behind
 * `samples/draft-written-dimensions-AC1032.dwg`, the file to be opened in the
 * reference application for `docs/formats/DWG_WRITER_GAPS.md` item 11's checklist
 * (2026-10-02).
 *
 * ⚠ **A SEPARATE file from `draft-written-AC1032.dwg`, on purpose**: that one's
 * handles are what four of the reference application's re-saves are compared
 * against BY HANDLE, and a
 * dimension added to it renumbers every definition after model space. This one
 * holds only the five kinds written since 2026-10-02 and the geometry each
 * measures, so anything the reference application objects to here is one of
 * them.
 *
 * ⚠ Every coordinate is chosen so the record's points are EXACT doubles —
 * radius and diameter rays at 0 radians, an angle whose arc point is a 9-12-15
 * triangle — so the checklist's `LIST` values are the file's to the last digit.
 */
export function dwgDimensionSampleDrawing(): Drawing {
  // ⚠ The shell's formatter at `DEFAULT_UNITS`, as `dwgSampleDrawing` uses.
  const drawing = createDrawing((value, style, kind) =>
    kind === "angle"
      ? formatAngle(value, DEFAULT_UNITS)
      : formatLength(
          value,
          style.decimalPlaces === null ? DEFAULT_UNITS : { ...DEFAULT_UNITS, decimalPlaces: style.decimalPlaces },
        ),
  );
  const geometry: Entity[] = [
    // What the aligned dimension measures: a 3-4-5 diagonal, 50 long.
    { id: "g1", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 30, y: 40 } },
    // The radius's circle and the diameter's.
    { id: "g2", type: "circle", layerId: "0", center: { x: 60, y: 20 }, radius: 10 },
    { id: "g3", type: "circle", layerId: "0", center: { x: 100, y: 20 }, radius: 10 },
    // The angle's two legs, meeting square at (130, 0).
    { id: "g4", type: "line", layerId: "0", a: { x: 130, y: 0 }, b: { x: 150, y: 0 } },
    { id: "g5", type: "line", layerId: "0", a: { x: 130, y: 0 }, b: { x: 130, y: 20 } },
    // The ordinates' plate: (−10, 50) to (20, 60).
    {
      id: "g6",
      type: "polyline",
      layerId: "0",
      closed: true,
      vertices: [
        { x: -10, y: 50 },
        { x: 20, y: 50 },
        { x: 20, y: 60 },
        { x: -10, y: 60 },
      ],
    },
  ] as unknown as Entity[];
  for (const e of geometry) drawing.add(e);

  const dim = (
    id: string,
    kind: DimType,
    origin1: Point,
    origin2: Point,
    linePoint: Point,
    opts: { vertex?: Point; axis?: "horizontal" | "vertical" } = {},
  ): void => {
    const fields = makeDimensionFields(kind, origin1, origin2, linePoint, opts);
    drawing.add({ id, layerId: "0", ...fields, measurement: measureDimension(fields) } as Entity);
  };
  // ALIGNED: along the diagonal, its line 10 off it to the upper left.
  dim("d1", "aligned", { x: 0, y: 0 }, { x: 30, y: 40 }, { x: -8, y: 6 });
  // RADIUS: placed OUTSIDE the circle on its right, so it is a leader with a
  // landing — the arrowhead at (70, 20).
  dim("d2", "radial", { x: 70, y: 20 }, { x: 70, y: 20 }, { x: 75, y: 20 }, { vertex: { x: 60, y: 20 } });
  // DIAMETER: placed INSIDE, so the line crosses the circle from (90, 20) to
  // (110, 20) with an arrowhead at each end.
  dim("d3", "diameter", { x: 110, y: 20 }, { x: 110, y: 20 }, { x: 105, y: 20 }, { vertex: { x: 100, y: 20 } });
  // ANGULAR: the square corner, its arc of radius 15 through (142, 9).
  dim("d4", "angular", { x: 150, y: 0 }, { x: 130, y: 20 }, { x: 142, y: 9 }, { vertex: { x: 130, y: 0 } });
  // ORDINATES from the origin: X of the plate's right edge, Y of its top, and
  // X of its LEFT edge — negative, the one Draft and the reference application
  // print differently.
  dim("d5", "ordinate", { x: 20, y: 60 }, { x: 0, y: 0 }, { x: 20, y: 70 }, { axis: "horizontal" });
  dim("d6", "ordinate", { x: 20, y: 60 }, { x: 0, y: 0 }, { x: 30, y: 60 }, { axis: "vertical" });
  dim("d7", "ordinate", { x: -10, y: 60 }, { x: 0, y: 0 }, { x: -10, y: 70 }, { axis: "horizontal" });
  return drawing;
}

/** The clock the sample is written at — `dwgSample.ts`'s. */
export const DWG_DIMENSION_SAMPLE_WHEN = new Date(Date.UTC(2026, 8, 18, 12, 0, 0));

/** The sample's bytes, as the committed file was written. */
export function dwgDimensionSampleBytes(): Uint8Array {
  return exportDwg(dwgDimensionSampleDrawing(), { now: DWG_DIMENSION_SAMPLE_WHEN, units: DEFAULT_UNITS }).bytes!;
}
