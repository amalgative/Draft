import { createDrawing, type Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import { MODEL_SPACE, makeViewportFields } from "../../engine/scene/layout";
import { DEFAULT_UNITS, formatAngle, formatLength } from "../../engine/units/units";
import { exportDwg } from "../dwgExport";

/**
 * **THE DWG SHEETS SAMPLE** — the drawing behind
 * `samples/draft-written-layouts-AC1032.dwg`, the file to be opened in the
 * reference application for `docs/formats/DWG_WRITER_GAPS.md` item 13's checklist
 * (2026-10-02).
 *
 * ⚠ **A SEPARATE file**, as the dimension and material samples are: the main
 * sample's handles are what four of the reference application's re-saves are
 * compared against, and it has only the empty starting sheet, so its bytes
 * prove that a drawing without sheet content is written exactly as before.
 *
 * Every number is exact in binary, so what the reference application's `LIST`
 * prints can be held to it to the last digit. Inches, as Draft's default
 * drawing.
 *
 * | sheet | paper | on it |
 * |---|---|---|
 * | `A-101` (first, so the ACTIVE paper space) | 36 × 24 | a border, a title, two windows: `1/4" = 1'-0"` onto the plan and a LOCKED one at 1:8 |
 * | `A-102` | 17 × 11 | a border, a window that is OFF, and one with a non-rectangular boundary — refused |
 * | `Cover` | 11 × 8.5 | nothing — an empty sheet still goes out when another holds something |
 *
 * Model space holds a 96 × 48 plan (a rectangle and a cross) for the windows to
 * look at.
 */
export function dwgLayoutSampleDrawing(): Drawing {
  const drawing = createDrawing((value, style, kind) =>
    kind === "angle"
      ? formatAngle(value, DEFAULT_UNITS)
      : formatLength(
          value,
          style.decimalPlaces === null ? DEFAULT_UNITS : { ...DEFAULT_UNITS, decimalPlaces: style.decimalPlaces },
        ),
  );
  const add = (entities: unknown[]): void => {
    for (const e of entities) drawing.add(e as Entity);
  };
  const box = (id: string, x0: number, y0: number, x1: number, y1: number) => ({
    id,
    type: "polyline",
    layerId: "0",
    closed: true,
    vertices: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  });

  // ---- model space: the plan the windows look at ----
  add([
    box("m1", 0, 0, 96, 48),
    { id: "m2", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 96, y: 48 } },
    { id: "m3", type: "line", layerId: "0", a: { x: 0, y: 48 }, b: { x: 96, y: 0 } },
  ]);

  // ---- A-101: the starting sheet, renamed and given a title block ----
  const first = drawing.layouts()[0]!;
  drawing.renameLayout(first.id, "A-101");
  drawing.setLayoutPaper(first.id, { width: 36, height: 24 });
  drawing.setActiveSpace(first.id);
  add([
    box("a1", 0.5, 0.5, 35.5, 23.5),
    { id: "a2", type: "text", layerId: "0", at: { x: 26, y: 1.5 }, content: "PLAN", height: 0.5, rotation: 0 },
    // 1/4" = 1'-0": 1/48. A 24 × 16 window shows 1152 × 768 of model, centred on the plan.
    { id: "a3", layerId: "0", color: "ByLayer", lineweight: "ByLayer", linetype: "ByLayer", ...makeViewportFields({ x: 13, y: 12 }, 24, 16, { target: { x: 48, y: 24 }, scale: 1 / 48 }) },
    // 1:8, LOCKED — 8 × 6 of paper onto 64 × 48 of model at the plan's corner.
    { id: "a4", layerId: "0", color: "ByLayer", lineweight: "ByLayer", linetype: "ByLayer", ...makeViewportFields({ x: 30, y: 16 }, 8, 6, { target: { x: 32, y: 24 }, scale: 0.125, locked: true }) },
  ]);

  // ---- A-102: a second sheet, so the NON-active paper space is exercised ----
  const second = drawing.addLayout("A-102", { width: 17, height: 11 });
  drawing.setActiveSpace(second.id);
  add([
    box("b1", 0.25, 0.25, 16.75, 10.75),
    // 1:16, switched OFF — its border shows, nothing inside it.
    { id: "b2", layerId: "0", color: "ByLayer", lineweight: "ByLayer", linetype: "ByLayer", ...makeViewportFields({ x: 6, y: 5.5 }, 10, 8, { target: { x: 48, y: 24 }, scale: 0.0625, on: false }) },
    // ⛔ REFUSED: a triangular boundary — see `dwgViewportRefusal`.
    {
      id: "b3",
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
      ...makeViewportFields({ x: 14, y: 5.5 }, 4, 4, {
        target: { x: 48, y: 24 },
        scale: 0.0625,
        boundary: [
          { x: 12, y: 3.5 },
          { x: 16, y: 3.5 },
          { x: 14, y: 7.5 },
        ],
      }),
    },
  ]);

  // ---- Cover: empty ----
  drawing.addLayout("Cover", { width: 11, height: 8.5 });
  drawing.setActiveSpace(MODEL_SPACE);
  return drawing;
}

/** The clock the sample is written at — `dwgSample.ts`'s. */
export const DWG_LAYOUT_SAMPLE_WHEN = new Date(Date.UTC(2026, 8, 18, 12, 0, 0));

/** The sample's bytes, as the committed file was written. */
export function dwgLayoutSampleBytes(): Uint8Array {
  return exportDwg(dwgLayoutSampleDrawing(), { now: DWG_LAYOUT_SAMPLE_WHEN, unit: "inches", units: DEFAULT_UNITS }).bytes!;
}
