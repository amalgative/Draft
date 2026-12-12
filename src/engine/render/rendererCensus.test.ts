import { describe, expect, it, afterEach } from "vitest";
import { drawEntities } from "./entityRenderer";
import { drawViewportFrame } from "./layoutRenderer";
import { setUnderlayPainter, type PagePaint } from "./underlayRaster";
import { createDrawing } from "../scene/drawing";
import type { CameraState } from "../viewport/camera";
import {
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePoint,
  makePolyline,
  makeSpline,
  makeText,
  type Entity,
  type EntityType,
  type ViewportEntity,
} from "../scene/entity";
import { makeBlockRefFields } from "../scene/block";
import { makeDimensionFields } from "../scene/dimension";
import { makeHatchFields } from "../scene/hatch";
import { makeViewportFields } from "../scene/layout";
import { makeTable } from "../../commands/draw/tableCommands";

/**
 * ⚠⚠ **EVERY ENTITY TYPE DRAWS SOMETHING. This is the guard two comments failed
 * to be.**
 *
 * `entityRenderer.ts` dispatches on `e.type` in functions that return **void**,
 * so a type with no branch is silently nothing drawn — with bounds, picking,
 * grips, snapping, transforms, plotting and DXF all working perfectly. The file
 * has warned about this **in prose, twice**, in `tracePath`'s note and in the
 * `table` branch's. It has still happened twice:
 *
 * - **every SOLID was invisible** in this pane from the BOX commit until
 *   2026-07-25 — about two months;
 * - **§5.14's REGION shipped drawing nothing** with 7,130 tests passing, found
 *   by a drafter converting a circle and watching the canvas go blank.
 *
 * ⚠⚠ **A warning that has failed twice is not a warning, it is a decoration.**
 * Adding `underlay` made `tsc` name 31 errors in 16 files and **this file was
 * not one of them** — the third entity type in a row whose renderer the compiler
 * would not ask for. This test is that prose converted into something that runs.
 *
 * ⚠ **The census is derived from the `Entity` union, never from a list.** `CASES`
 * is `Record<EntityType, Case>` and NOT `Partial<`, so a nineteenth entity type
 * fails to compile here until somebody says how it is drawn. A hand-kept list of
 * types inside the guard would be the same defect one level up — which is worth
 * saying because `gripSweep.test.ts`'s `SPECIMENS` **is** `Partial`, so it
 * silently stops covering whatever is added next.
 *
 * ⚠ **`via` is part of the declaration, not a lookaside.** Not every type goes
 * through model space — a viewport is skipped there by `drawEntities` and drawn
 * by the layout renderer — so each case states its route. An exemption list
 * would be a hole; a required field is an answer.
 */

/** Anything that puts marks on a canvas, however it does it. */
interface Marks {
  path: number;
  fill: number;
  text: number;
  image: number;
}

function recordingContext(): { ctx: CanvasRenderingContext2D; marks: Marks } {
  const marks: Marks = { path: 0, fill: 0, text: 0, image: 0 };
  const noop = () => {};
  const p = () => void marks.path++;
  const ctx = {
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    transform: noop,
    setTransform: noop,
    resetTransform: noop,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    setLineDash: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: p,
    lineTo: p,
    arc: p,
    ellipse: p,
    bezierCurveTo: p,
    quadraticCurveTo: p,
    rect: p,
    arcTo: p,
    roundRect: p,
    stroke: noop,
    clip: noop,
    fill: () => void marks.fill++,
    fillRect: () => void marks.fill++,
    strokeRect: p,
    fillText: () => void marks.text++,
    strokeText: () => void marks.text++,
    drawImage: () => void marks.image++,
    createPattern: () => null,
    createLinearGradient: () => ({ addColorStop: noop }),
    measureText: (s: string) => ({ width: s.length }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    canvas: { width: 800, height: 600 },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, marks };
}

const CAM: CameraState = { scale: 10, offsetX: 400, offsetY: 300 };
const VIEW = { minX: -1e5, minY: -1e5, maxX: 1e5, maxY: 1e5 };
const COLORS = {
  defaultStroke: "#d8dce3",
  canvasBackground: "#14161a",
  sheet: "#ffffff",
  sheetEdge: "#000000",
  sheetShadow: "rgba(0,0,0,0.35)",
  sheetMargin: "rgba(0,0,0,0.30)",
  sheetInk: "#000000",
  grip: "#ffffff",
  gripHot: "#ff0000",
};

const base = (id: string) => ({
  id,
  layerId: "0",
  color: "#ff0000",
  lineweight: 0.25,
  linetype: "Continuous",
});

/** A definition for the block reference to point at, and sources for the array. */
const BLOCK_ID = "b1";

interface Case {
  entity: Entity;
  /**
   * How this type reaches a canvas.
   *
   * `"model"` is `drawEntities` over model space, which is all but one of them.
   * `"viewportFrame"` is the layout renderer — `drawEntities` SKIPS viewports in
   * model space by design, so a census that only drove model space would report
   * a viewport as undrawn and be wrong about it.
   */
  via: "model" | "viewportFrame";
  /** Extra entities the specimen needs in the drawing to draw at all. */
  supporting?: Entity[];
  /**
   * A block DEFINITION the specimen resolves through.
   *
   * ⚠ A block reference with no definition draws nothing, correctly — so
   * without this the census would have reported `blockref` as invisible and
   * been wrong about it. A guard that cries wolf on a working renderer gets
   * disabled, which is how the hazard comes back.
   */
  block?: boolean;
}

const CASES = {
  line: { entity: makeLine("l", { x: -3, y: -2 }, { x: 4, y: 5 }, "0"), via: "model" },
  point: { entity: makePoint("p", { x: 1, y: 1 }, "0"), via: "model" },
  circle: { entity: makeCircle("c", { x: 0, y: 0 }, 4, "0"), via: "model" },
  arc: {
    entity: makeArc("a", { center: { x: 0, y: 0 }, radius: 3, startAngle: 0.2, endAngle: 2.1 }, "0"),
    via: "model",
  },
  ellipse: {
    entity: makeEllipse("e", { center: { x: 0, y: 0 }, major: { x: 5, y: 0 }, ratio: 0.5 }, "0"),
    via: "model",
  },
  spline: {
    entity: makeSpline(
      "s",
      {
        points: [
          { x: 0, y: 0 },
          { x: 2, y: 4 },
          { x: 5, y: 1 },
          { x: 8, y: 3 },
        ],
        closed: false,
      },
      "0",
    ),
    via: "model",
  },
  xline: {
    entity: { ...base("x"), type: "xline", at: { x: 0, y: 0 }, dir: { x: 1, y: 1 } },
    via: "model",
  },
  polyline: {
    entity: makePolyline(
      "pl",
      [
        { x: 0, y: 0, bulge: 0.5 },
        { x: 3, y: 1, bulge: 0 },
        { x: 6, y: 5, bulge: 0 },
      ],
      true,
      "0",
    ),
    via: "model",
  },
  region: {
    entity: {
      ...base("r"),
      type: "region",
      loops: [
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0 },
          { x: 10, y: 10, bulge: 0 },
          { x: 0, y: 10, bulge: 0 },
        ],
      ],
    },
    via: "model",
  },
  text: { entity: makeText("t", { x: 2, y: 2 }, "hello", 0.5, "0"), via: "model" },
  dimension: {
    entity: {
      ...base("d"),
      ...makeDimensionFields("linear", { x: 0, y: 0 }, { x: 6, y: 0 }, { x: 0, y: 3 }),
    },
    via: "model",
  },
  blockref: {
    entity: { ...base("br"), ...makeBlockRefFields(BLOCK_ID, { x: 2, y: 2 }) },
    block: true,
    via: "model",
  },
  hatch: {
    entity: {
      ...base("h"),
      ...makeHatchFields(
        [],
        [
          [
            { x: 0, y: 0 },
            { x: 6, y: 0 },
            { x: 6, y: 6 },
            { x: 0, y: 6 },
          ],
        ],
        { patternName: "ANSI31" },
      ),
    },
    via: "model",
  },
  viewport: {
    entity: { ...base("vp"), ...makeViewportFields({ x: 5, y: 5 }, 8, 6) },
    via: "viewportFrame",
  },
  surface: {
    // ⚠⚠ A specimen with REAL rings, because the renderer draws rings and a
    // surface with none would draw nothing and pass a census that only asks
    // whether ink appeared. One square face, wound closed by the renderer.
    entity: {
      ...base("su"),
      type: "surface",
      at: { x: 0, y: 0 },
      rotation: 0,
      file: "census.step",
      name: "census",
      faces: [
        {
          faceId: 1,
          surface: { kind: "plane" },
          mesh: { verts: [0, 0, 0, 4, 0, 0, 4, 3, 0, 0, 3, 0], tris: [0, 1, 2, 0, 2, 3] },
          rings: [[
            { x: 0, y: 0, z: 0 },
            { x: 4, y: 0, z: 0 },
            { x: 4, y: 3, z: 0 },
            { x: 0, y: 3, z: 0 },
          ]],
          worstDeviation: 0,
          boundaryLimited: false,
        },
      ],
    },
    via: "model",
  },

  solid: {
    entity: {
      ...base("so"),
      type: "solid",
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 4, width: 3, height: 2 },
    },
    via: "model",
  },
  array: {
    entity: {
      ...base("ar"),
      type: "array",
      sourceIds: ["arSrc"],
      params: { kind: "rectangular", columns: 2, rows: 2, columnSpacing: 5, rowSpacing: 5, angle: 0 },
      at: { x: 0, y: 0 },
      placements: [
        { offset: { x: 0, y: 0 }, turn: 0 },
        { offset: { x: 5, y: 0 }, turn: 0 },
      ],
    },
    supporting: [makeLine("arSrc", { x: 0, y: 0 }, { x: 2, y: 2 }, "0")],
    via: "model",
  },
  table: { entity: makeTable("tb", { x: 10, y: 20 }, 3, 2, "0"), via: "model" },
  /**
   * ⚠⚠ **The nineteenth type, and it draws a PLACEHOLDER — deliberately, not to
   * make this file compile.** There is no raster painter for an image yet, and
   * this census exists because an entity that draws NOTHING cannot be found,
   * selected or deleted. A dashed frame with its diagonals says where the
   * picture is, which is what an unresolved underlay draws for the same reason
   * and through the same function.
   */
  image: {
    entity: {
      ...base("im"),
      type: "image",
      definitionId: "def1",
      at: { x: 0, y: 0 },
      // ⚠ EDGE vectors, not the format's per-pixel ones — see `scene/image.ts`.
      u: { x: 40, y: 0 },
      v: { x: 0, y: 20 },
      brightness: 50,
      contrast: 50,
      fade: 0,
      shown: true,
    },
    via: "model",
  },
  underlay: {
    entity: {
      ...base("u"),
      type: "underlay",
      source: { path: "/plans/A-101.pdf", page: 1 },
      at: { x: 0, y: 0 },
      rotation: 0,
      scale: 1,
      size: { width: 40, height: 20 },
      fade: 0.5,
    },
    via: "model",
  },
  // ⚠ NOT `Partial`. A nineteenth entity type fails to compile here until
  // somebody says how it draws, which is the whole point of this file.
} satisfies Record<EntityType, Case>;

afterEach(() => setUnderlayPainter(null));

function marksFor(c: Case): Marks {
  const d = createDrawing();
  if (c.block) {
    d.setBlock({
      id: BLOCK_ID,
      name: "CENSUS",
      basePoint: { x: 0, y: 0 },
      entities: [makeLine("inner", { x: 0, y: 0 }, { x: 2, y: 1 }, "0")],
    });
  }
  for (const s of c.supporting ?? []) d.add(s as never);
  const r = recordingContext();
  if (c.via === "viewportFrame") {
    drawViewportFrame(r.ctx, CAM, c.entity as ViewportEntity, COLORS as never);
    return r.marks;
  }
  d.add(c.entity as never);
  drawEntities(r.ctx, CAM, d, VIEW, COLORS as never);
  return r.marks;
}

const total = (m: Marks): number => m.path + m.fill + m.text + m.image;

describe("⚠⚠ every entity type puts something on the canvas", () => {
  // A page of paint, so the underlay has something to blit. Registered for
  // every case rather than one, so nothing here depends on ordering.
  const paint = { width: 256, height: 128 } as unknown as PagePaint;

  for (const [type, c] of Object.entries(CASES) as [EntityType, Case][]) {
    it(`${type} draws`, () => {
      setUnderlayPainter(() => paint);
      const m = marksFor(c);
      expect(
        total(m),
        `a ${type} reached the canvas and emitted nothing. That is not a ` +
          `styling bug: it is the entity being INVISIBLE while bounds, picking, ` +
          `snapping and DXF all work. See this file's header for the two times ` +
          `it shipped.`,
      ).toBeGreaterThan(0);
    });
  }
});
