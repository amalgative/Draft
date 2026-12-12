import { createDrawing, type Drawing } from "../../engine/scene/drawing";
import { makeLayer } from "../../engine/scene/layer";
import { makeHatchFields } from "../../engine/scene/hatch";
import type { Entity } from "../../engine/scene/entity";
import { DEFAULT_UNITS, formatAngle, formatLength } from "../../engine/units/units";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { exportDwg } from "../dwgExport";

/**
 * **THE DWG SAMPLE DRAWING** — the drawing behind `samples/draft-written-AC1032.dwg`,
 * shared by the tests that hold that file and the reference application's re-saves
 * of it.
 *
 * ⚠⚠ **One definition, so no test compares a file against a DIFFERENT
 * drawing and still passes** — the drift `dwgRefappResave.test.ts` warns of.
 * It was `sampleDrawing()` inside `dwgExport.test.ts` until 2026-09-23, when the
 * blocks re-save oracle needed it too.
 *
 * ⚠ `curves: false` is the drawing as it was when the reference application
 * re-saved the block sample (`5a67f152`): the five ellipse, spline and hatch
 * objects added after it come AFTER the two block references and so move
 * `MARK`'s definition from handles 54–60 to 59–65. Without them every handle is
 * the one the reference application saw.
 *
 * ⚠ `attributes: false` is the drawing as it was when the curves were added
 * (`c902aeff`), the file that was opened in the reference application on 2026-09-23
 * with AUDIT 0: the room tag's block and references come after everything else
 * and move `MARK`'s definition again, 59–65 to 69–75. `curves: false` implies
 * it — the attributes are added after the curves.
 *
 * ⚠ `dimensions: false` is the drawing as it was when the attributes were
 * added (`29a61685`): the two dimensions come after the room tag and move
 * `MARK` once more, 69–75 to 71–77. `attributes: false` implies it.
 */

/** A drawing with one of everything this writer claims to write. */
export function dwgSampleDrawing({
  curves = true,
  attributes = true,
  dimensions = true,
}: { curves?: boolean; attributes?: boolean; dimensions?: boolean } = {}): Drawing {
  /**
   * ⚠ The shell's own formatter, at `DEFAULT_UNITS` — `App.tsx`'s — so a
   * dimension's text is the `20.0000` a drafter sees rather than the engine's
   * bare `String(v)`. Nothing but a dimension asks it anything.
   */
  const drawing = createDrawing((value, style, kind) =>
    kind === "angle"
      ? formatAngle(value, DEFAULT_UNITS)
      : formatLength(
          value,
          style.decimalPlaces === null ? DEFAULT_UNITS : { ...DEFAULT_UNITS, decimalPlaces: style.decimalPlaces },
        ),
  );
  const walls = makeLayer("WALLS", "#ff0000");
  walls.locked = true;
  drawing.addLayer(walls);
  const hidden = makeLayer("FROZEN-LAYER", "#00ff00");
  hidden.frozen = true;
  hidden.plot = false;
  drawing.addLayer(hidden);

  const entities: Entity[] = [
    { id: "1", type: "line", layerId: "0", a: { x: 0, y: 0 }, b: { x: 100, y: 50 } },
    { id: "2", type: "line", layerId: "WALLS", a: { x: 10, y: 20 }, b: { x: 30, y: 40 } },
    { id: "3", type: "circle", layerId: "WALLS", center: { x: 5, y: 6 }, radius: 7 },
    {
      id: "4",
      type: "arc",
      layerId: "0",
      center: { x: 1, y: 2 },
      radius: 3,
      startAngle: 0.5,
      endAngle: 2,
    },
    { id: "5", type: "point", layerId: "FROZEN-LAYER", at: { x: -4, y: -5 } },
    {
      id: "6",
      type: "polyline",
      layerId: "WALLS",
      closed: false,
      vertices: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
      ],
    },
    /**
     * ⚠⚠ **THE THREE TEXTS, one per record shape the writer can produce** —
     * nothing outside Draft has seen Draft write text before, so each is here
     * to be looked at in the reference application rather than to fill a count:
     *
     * - a left TEXT on the baseline, rotated 30° — the exact case: insertion is
     *   the baseline's start and no field is estimated;
     * - a centred TEXT in its own style — the case whose INSERTION point is an
     *   estimate (see `emitText`), in a style with a width factor and a bold
     *   face, so the STYLE record's xdata is exercised too;
     * - a two-line MTEXT hanging from its top-left — the record every real
     *   drawing's notes use, and the line-spacing factor to look at.
     *
     * All three anchors sit inside the six geometric entities' extents, so the
     * header's EXTMIN/EXTMAX below are unchanged by them.
     */
    {
      id: "7",
      type: "text",
      layerId: "0",
      at: { x: 20, y: 10 },
      content: "DRAFT TEXT",
      height: 2.5,
      rotation: Math.PI / 6,
      styleId: "Standard",
      hAlign: "left",
      vAlign: "baseline",
    },
    {
      id: "8",
      type: "text",
      layerId: "WALLS",
      at: { x: 50, y: 5 },
      content: "CENTRED",
      height: 2,
      rotation: 0,
      styleId: "NOTES",
      hAlign: "center",
      vAlign: "baseline",
    },
    {
      id: "9",
      type: "text",
      layerId: "0",
      at: { x: 60, y: 40 },
      content: "FIRST LINE\nSECOND LINE",
      height: 3,
      rotation: 0,
      styleId: "Standard",
      hAlign: "left",
      vAlign: "top",
    },
  ] as Entity[];
  drawing.addTextStyle({
    id: "NOTES",
    name: "NOTES",
    font: "Arial, sans-serif",
    height: 0,
    widthFactor: 0.8,
    obliqueAngle: 0,
    bold: true,
    italic: false,
    underline: false,
  });
  for (const e of entities) drawing.add(e);

  /**
   * ⚠⚠ **THE BLOCK — one definition and two references to it**, added
   * 2026-09-23 with the INSERT writer. Nothing outside Draft has seen Draft
   * write a block before, so each part is chosen to be LOOKED AT:
   *
   * - the base point is (1, 1), not the origin, so a writer that dropped it
   *   puts both references a unit off;
   * - the contents are a closed square, a diagonal, a circle and a TEXT, all
   *   on `WALLS` — four record types through the same emit functions model
   *   space uses, and a TEXT whose handle stream must name both its STYLE and
   *   its owner;
   * - `MARK-1` sits at (80, 10) on layer `0`, unrotated at scale 1 — §20.4.9's
   *   scale code `11`, nothing stored;
   * - `MARK-2` sits at (90, 30) on `WALLS`, **rotated 45° and at scale 2** —
   *   code `10`, one double.
   *
   * ⚠ Nothing in the block is on layer `0`. That was deliberate while a layer-0
   * object inside a block took its reference's layer in the DWG's semantics and
   * not in Draft's, which was counted (`blockLayerZero`); Draft has drawn the
   * DWG's way since 2026-09-23 and the count is gone, but the sample is left as
   * `dwgRefappResave.test.ts` compares it by handle.
   *
   * ⚠ Both references are AFTER the nine objects above and the definition is
   * written after model space, so handles 43–51 are unchanged —
   * `dwgRefappResave.test.ts` compares the reference application's re-save
   * against this file by handle.
   */
  drawing.setBlock({
    id: "MARK",
    name: "MARK",
    basePoint: { x: 1, y: 1 },
    entities: [
      {
        id: "m1",
        type: "polyline",
        layerId: "WALLS",
        closed: true,
        vertices: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
          { x: 2, y: 2 },
          { x: 0, y: 2 },
        ],
      },
      { id: "m2", type: "line", layerId: "WALLS", a: { x: 0, y: 0 }, b: { x: 2, y: 2 } },
      { id: "m3", type: "circle", layerId: "WALLS", center: { x: 1, y: 1 }, radius: 0.5 },
      {
        id: "m4",
        type: "text",
        layerId: "WALLS",
        at: { x: 0.2, y: 1.4 },
        content: "M",
        height: 0.4,
        rotation: 0,
        styleId: "Standard",
        hAlign: "left",
        vAlign: "baseline",
      },
    ] as Entity[],
  });
  drawing.add({
    id: "10",
    type: "blockref",
    layerId: "0",
    definitionId: "MARK",
    at: { x: 80, y: 10 },
    rotation: 0,
    scale: { x: 1, y: 1 },
  } as Entity);
  drawing.add({
    id: "11",
    type: "blockref",
    layerId: "WALLS",
    definitionId: "MARK",
    at: { x: 90, y: 30 },
    rotation: Math.PI / 4,
    scale: { x: 2, y: 2 },
  } as Entity);

  if (!curves) return drawing;

  /**
   * ⚠⚠ **THE CURVES AND THE FILLS — two ellipses, a spline and two hatches**,
   * added 2026-09-23 with the ELLIPSE, SPLINE and HATCH writers. Each is chosen
   * to be LOOKED AT:
   *
   * - a closed ellipse, **tilted** — its major axis is the vector (6, 2), so a
   *   writer that stored a length and dropped the direction draws it level;
   * - an elliptical arc whose major axis is **vertical**, from parameter 0 to
   *   π — the left half, top to bottom — where a parameter and an angle agree,
   *   so the reference application's start and end angles can be read off LIST
   *   without converting;
   * - a spline through four points, drawn by Draft's §5.8 curve and written as
   *   control points (see `dwgSplineOf`) — **the sample's one counted loss**;
   * - an `ANSI31` hatch of a 12 × 10 rectangle with a 4 × 4 square ISLAND left
   *   empty, its pattern origin on the rectangle's lower-left corner, so one
   *   hatch line runs exactly into that corner;
   * - a SOLID triangle on `WALLS`, so it fills red.
   *
   * ⚠ All five are AFTER the two references, so handles 43–53 are unchanged;
   * they take 54–58 and `MARK`'s definition moves from 54–60 to 59–65. They sit
   * inside the extents the objects above already span, so EXTMIN/EXTMAX do not
   * move either. None is associative, so no hatch adds a reason.
   */
  drawing.add({
    id: "12",
    type: "ellipse",
    layerId: "0",
    center: { x: 20, y: 40 },
    major: { x: 6, y: 2 },
    ratio: 0.5,
  } as Entity);
  drawing.add({
    id: "13",
    type: "ellipse",
    layerId: "WALLS",
    center: { x: 40, y: 40 },
    major: { x: 0, y: 5 },
    ratio: 0.4,
    startParam: 0,
    endParam: Math.PI,
  } as Entity);
  drawing.add({
    id: "14",
    type: "spline",
    layerId: "0",
    points: [
      { x: 45, y: 15 },
      { x: 50, y: 22 },
      { x: 57, y: 18 },
      { x: 63, y: 25 },
    ],
    closed: false,
  } as Entity);
  drawing.add({
    id: "15",
    layerId: "0",
    ...makeHatchFields(
      [],
      [
        [
          { x: 30, y: 2 },
          { x: 42, y: 2 },
          { x: 42, y: 12 },
          { x: 30, y: 12 },
        ],
        [
          { x: 34, y: 5 },
          { x: 38, y: 5 },
          { x: 38, y: 9 },
          { x: 34, y: 9 },
        ],
      ],
      { patternName: "ANSI31", patternOrigin: { x: 30, y: 2 } },
    ),
  } as Entity);
  drawing.add({
    id: "16",
    layerId: "WALLS",
    ...makeHatchFields(
      [],
      [
        [
          { x: 5, y: 30 },
          { x: 15, y: 30 },
          { x: 10, y: 38 },
        ],
      ],
      { patternName: "SOLID" },
    ),
  } as Entity);

  if (!attributes) return drawing;

  /**
   * ⚠⚠ **THE ATTRIBUTES — a room tag with four placeholders and two references
   * to it**, added 2026-09-23 with the ATTDEF, ATTRIB and SEQEND writers. Each
   * placeholder is a different alignment and a different mode, chosen to be
   * LOOKED AT in the reference application:
   *
   * - `NUMBER` — centred on the tag's middle, on layer `0`: the justified case,
   *   whose ALIGNMENT point is the exact anchor, and the layer-0 case 125 real
   *   ATTRIBs share (the ATTRIB stays on `0`);
   * - `NAME` — left on its baseline in the `NOTES` style: the exact case, one
   *   point stored, and an ATTRIB naming a style other than `Standard`;
   * - `AREA` — right-aligned on its bottom, INVISIBLE (§20.4.4 flag 1): it
   *   draws nowhere and its value is still in the file for ATTEDIT to show;
   * - `LEVEL` — top-left, CONSTANT (flag 2): no ATTRIB, the definition draws it
   *   in both references.
   *
   * `ROOM-1` is unrotated at scale 1 with three values of its own; `ROOM-2` is
   * turned 90° at scale 1.5 and leaves `NAME` at its default, so an ATTRIB's
   * height, rotation and position all move with its reference.
   *
   * ⚠ All of it comes AFTER the curves, so handles 43–58 are unchanged: the
   * two references and their ATTRIBs take 59–68, and `MARK`'s definition moves
   * from 59–65 to 69–75, `ROOM`'s following at 76–83. See `dwgExport.test.ts`
   * for the records this moves, compared against `{ attributes: false }`.
   */
  const tagText = (id: string, over: Partial<Extract<Entity, { type: "text" }>>): Entity =>
    ({
      id,
      type: "text",
      layerId: "WALLS",
      rotation: 0,
      styleId: "Standard",
      hAlign: "left",
      vAlign: "baseline",
      ...over,
    }) as Entity;
  drawing.setBlock({
    id: "ROOM",
    name: "ROOM",
    basePoint: { x: 0, y: 0 },
    entities: [
      {
        id: "r1",
        type: "polyline",
        layerId: "WALLS",
        closed: true,
        vertices: [
          { x: -4, y: -2 },
          { x: 4, y: -2 },
          { x: 4, y: 2 },
          { x: -4, y: 2 },
        ],
      },
      tagText("r2", {
        layerId: "0",
        at: { x: 0, y: 0.3 },
        content: "000",
        height: 1.2,
        hAlign: "center",
        vAlign: "middle",
        tag: "NUMBER",
      }),
      tagText("r3", { at: { x: -3.5, y: -1.5 }, content: "ROOM", height: 0.6, styleId: "NOTES", tag: "NAME" }),
      tagText("r4", {
        at: { x: 3.5, y: -1.8 },
        content: "0 SF",
        height: 0.5,
        hAlign: "right",
        vAlign: "bottom",
        tag: "AREA",
        attInvisible: true,
      }),
      tagText("r5", {
        at: { x: -3.5, y: 1.7 },
        content: "L1",
        height: 0.4,
        vAlign: "top",
        tag: "LEVEL",
        attMode: "constant",
      }),
    ] as Entity[],
  });
  drawing.add({
    id: "17",
    type: "blockref",
    layerId: "0",
    definitionId: "ROOM",
    at: { x: 70, y: 22 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    attributes: { r2: "101", r3: "OFFICE", r4: "120 SF" } as Record<string, string>,
  } as Entity);
  drawing.add({
    id: "18",
    type: "blockref",
    layerId: "WALLS",
    definitionId: "ROOM",
    at: { x: 52, y: 44 },
    rotation: Math.PI / 2,
    scale: { x: 1.5, y: 1.5 },
    attributes: { r2: "102", r4: "64 SF" } as Record<string, string>,
  } as Entity);

  if (!dimensions) return drawing;

  /**
   * ⚠⚠ **THE DIMENSIONS — two linear ones measuring the `WALLS` line from
   * (10, 20) to (30, 40)**, added 2026-09-23 with the DIMSTYLE and DIMENSION
   * writers, in the `Standard` style (closed filled arrows, text above):
   *
   * - `19` — HORIZONTAL, its line at y = 45: it measures 20 across, shows the
   *   measurement, and its text sits centred above the line;
   * - `20` — VERTICAL, its line at x = 35: it measures 20 up, and its text is
   *   an override, `<> TYP`, so the reference application's LIST shows user
   *   text and the measurement both, and DIMEDIT's *Home* has a text of its own to keep.
   *
   * ⚠ Both come AFTER the room tag, so handles 43–68 are unchanged: the two
   * DIMENSIONs take 69 and 70 and `MARK`'s definition moves from 69–75 to
   * 71–77, `ROOM`'s following at 78–85. The DIMSTYLE, the DEFPOINTS layer and
   * the two `*D` blocks come after every definition. See `dwgExport.test.ts`
   * for the records this moves, compared against `{ dimensions: false }`.
   */
  drawing.add({
    id: "19",
    layerId: "0",
    ...makeDimensionFields("linear", { x: 10, y: 20 }, { x: 30, y: 40 }, { x: 20, y: 45 }, {
      axis: "horizontal",
      measurement: 20,
    }),
  } as Entity);
  drawing.add({
    id: "20",
    layerId: "WALLS",
    ...makeDimensionFields("linear", { x: 10, y: 20 }, { x: 30, y: 40 }, { x: 35, y: 30 }, {
      axis: "vertical",
      measurement: 20,
      textOverride: "<> TYP",
    }),
  } as Entity);
  return drawing;
}

/** The clock the sample is written at, so one run's bytes are the next run's. */
export const DWG_SAMPLE_WHEN = new Date(Date.UTC(2026, 8, 18, 12, 0, 0));

/**
 * The sample's BYTES, written exactly as `dwgExport.test.ts` writes the
 * committed file — `units` and not `unit`, for the reason given there.
 */
export function dwgSampleBytes(
  options: { curves?: boolean; attributes?: boolean; dimensions?: boolean } = {},
): Uint8Array {
  return exportDwg(dwgSampleDrawing(options), { now: DWG_SAMPLE_WHEN, units: DEFAULT_UNITS }).bytes!;
}
