import { makeViewportFields, type PaperSize, type ViewportView } from "../scene/layout";
import { DEFAULT_APPEARANCE, type ViewportEntity } from "../scene/entity";
import { MODEL_SHEET_LAYER, ModelSheet } from "../scene/modelSheet";
import { viewFrame } from "../render3d/flatshot";
import { projectToViewport } from "../render/viewportProjection";
import type { ViewCamera, Window2d } from "../render3d/currentView";
import type { VisualStyle } from "../render3d/visualStyle";
import type { Drawing } from "../scene/drawing";
import type { Point } from "../geometry/vec";
import type { PlotPlacement } from "../../ui/common/plotCamera";
import {
  noMargins,
  printableRect,
  uniformMargins,
  type PlotMargins,
  type PlotSettings,
  type PlotWindow,
} from "../../ui/common/plotDialogModel";

/**
 * PLOT FROM MODEL SPACE (added 2026-10-06) — the regions a drafter can plot and
 * the sheet that carries them.
 *
 * ⚠⚠ **This OVERTURNS §13.1a's refusal, and it keeps the reason for it.** The
 * refusal said model space has no paper and no scale, so a model plot would be
 * "a fit-to-page approximation whose scale is whatever the paper made it". Here
 * the paper is CHOSEN and the scale is either typed — `1:48`, a standard scale —
 * or, when fitted, COMPUTED AND STATED (`ModelSheetBuilt.scales`), so the
 * drafter is never handed a print whose scale nobody can say. What made the
 * approximation unmeasurable was the silence, not the fitting.
 *
 * ⚠ Every region is a rectangle of MODEL space (or, for a 3D pane, of that
 * pane's projection) and becomes one viewport on a `ModelSheet` the size of the
 * paper — so what reaches the paper is decided by the plot walk and nowhere
 * else, including the CURRENT LAYER STATE: an off, frozen or no-plot layer is
 * left out exactly as it is from a sheet's viewport.
 */

/** One region of the model to plot. */
export interface ModelRegion {
  /**
   * The centre: a PLAN point for a plan region, a point in the VIEW's own 2D
   * frame for a projected one (`view` present).
   */
  readonly centre: Point;
  /** Its size, in model units — across and up in that view for a projected one. */
  readonly width: number;
  readonly height: number;
  /** The direction a 3D pane looks from. Absent is plan, as for a viewport. */
  readonly view?: ViewportView;
}

/** How big the model is on the paper: fitted, or at a stated ratio (paper per model unit). */
export type ModelScale = { readonly kind: "fit" } | { readonly kind: "ratio"; readonly ratio: number };

/**
 * A region and the quadrant it takes on a four-up page — row 0 is the TOP row,
 * as on screen.
 */
export interface ModelTile {
  readonly region: ModelRegion;
  readonly row: 0 | 1;
  readonly col: 0 | 1;
  /**
   * Where this pane sits in the four-up ON SCREEN, as FRACTIONS of the four
   * panes' union — x left to right, y TOP to bottom, as the screen measures
   * (decided 2026-10-06: All four matches the on-screen split sizes).
   * ⚠ When every tile has one, the page is split by these; when any lacks one
   * (a pane that has not measured itself), by `row`/`col` into equal quarters.
   */
  readonly cell?: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number };
}

export interface ModelSheetRequest {
  /** The sheet's name — what the plot's file and its messages call it. */
  readonly name: string;
  /** The paper, already turned the way it will be plotted, in the drawing's units. */
  readonly paper: PaperSize;
  /**
   * ONE region, or the four panes TILED as on screen (by ruling, printing
   * all four is one page). A single region's row and column are ignored.
   */
  readonly tiles: readonly ModelTile[];
  readonly scale: ModelScale;
  /** Where a single region sits. Absent is centred in the printable area. */
  readonly placement?: PlotPlacement;
  /** The presets' answers — margins, pen table and the rest (`sheetPlotSettings`). */
  readonly settings?: PlotSettings;
  /** The preset's name, when the answers came from one. */
  readonly pageSetup?: string;
  /** A pen table chosen for this plot only, or `NO_PEN_TABLE`; absent follows the settings. */
  readonly penTable?: string;
  /** The drawing's annotation scale — what model space shows. */
  readonly annotationScale: number;
  /**
   * The border the printer cannot print in, in paper units, used when the
   * settings name no MARGINS (`hardwareMargin`). ⚠ Without it a fit filled the
   * paper EDGE TO EDGE (PM, driving 2026-10-06). Absent is no border.
   *
   * ⚠ A number is the same on all four sides (the stand-in); margins are a
   * PRINTER's own answer for this paper (`printerBorder.ts`).
   */
  readonly hardwareMargin?: number | PlotMargins;
}

/** Why a model plot cannot be made as asked. */
export type ModelSheetProblem =
  /** A region with no area — two picked corners on one line, an empty pane. */
  | { readonly kind: "noArea" }
  /**
   * At the stated scale the region is bigger than the printable area. ⚠
   * REFUSED, not cropped and not shrunk: a crop loses part of what was asked
   * for without saying which, and shrinking is a different scale from the one
   * typed. Both sizes are given so the refusal can say how far it is out.
   */
  | {
      readonly kind: "tooBig";
      readonly need: { readonly width: number; readonly height: number };
      readonly room: { readonly width: number; readonly height: number };
    }
  /** An offset that puts part of the plot off the paper. */
  | { readonly kind: "offPaper" };

export interface ModelSheetBuilt {
  readonly sheet: ModelSheet;
  /** The scale each tile plots at, paper per model unit — SAID, never only applied. */
  readonly scales: readonly number[];
}

/** The gap between four tiles, as a fraction of the printable area's short side. */
export const TILE_GUTTER = 0.02;

const EPS = 1e-9;

/** Build the sheet a model plot is printed from — or say why it cannot be. */
export function buildModelSheet(req: ModelSheetRequest): ModelSheetBuilt | { problem: ModelSheetProblem } {
  if (!req.tiles.length) return { problem: { kind: "noArea" } };
  for (const t of req.tiles) {
    if (!(t.region.width > EPS) || !(t.region.height > EPS)) return { problem: { kind: "noArea" } };
  }
  /**
   * ⚠⚠ **The PRINTABLE area, never the paper's edge**: the preset's MARGINS
   * when it has them, else the hardware border. A fit fills THIS, and a stated
   * scale must fit in it.
   */
  const hw = req.hardwareMargin;
  const margins: PlotMargins | undefined =
    req.settings?.margins ??
    (typeof hw === "number" ? (hw > 0 ? uniformMargins(hw) : undefined) : noMargins(hw) ? undefined : hw);
  const room = printableRect(req.paper.width, req.paper.height, margins);
  const roomW = room.maxX - room.minX;
  const roomH = room.maxY - room.minY;
  if (!(roomW > EPS) || !(roomH > EPS)) {
    return { problem: { kind: "tooBig", need: { width: 0, height: 0 }, room: { width: 0, height: 0 } } };
  }

  const centres = new Map<string, Point>();
  const viewports: ViewportEntity[] = [];
  const scales: number[] = [];

  const place = (region: ModelRegion, cell: PlotWindow, i: number, single: boolean): ModelSheetProblem | null => {
    const cellW = cell.maxX - cell.minX;
    const cellH = cell.maxY - cell.minY;
    let scale: number;
    let w: number;
    let h: number;
    if (req.scale.kind === "fit") {
      scale = Math.min(cellW / region.width, cellH / region.height);
      w = region.width * scale;
      h = region.height * scale;
    } else {
      scale = req.scale.ratio;
      w = region.width * scale;
      h = region.height * scale;
      if (single) {
        if (w > cellW + EPS || h > cellH + EPS) {
          return { kind: "tooBig", need: { width: w, height: h }, room: { width: cellW, height: cellH } };
        }
      } else {
        // ⚠ A TILE at a stated scale shows what fits its quarter, as the pane
        // on screen shows what fits it — the window is the cell, centred on
        // what the pane centres on. Refusing would make All4 at 1:48 useless
        // for any model bigger than a quarter page.
        w = Math.min(w, cellW);
        h = Math.min(h, cellH);
      }
    }
    let cx = (cell.minX + cell.maxX) / 2;
    let cy = (cell.minY + cell.maxY) / 2;
    const placement = req.placement;
    if (single && placement && !placement.centered) {
      // From the PAPER's corner, as an offset means on a sheet.
      cx = placement.offsetX + w / 2;
      cy = placement.offsetY + h / 2;
      if (
        cx - w / 2 < -EPS ||
        cy - h / 2 < -EPS ||
        cx + w / 2 > req.paper.width + EPS ||
        cy + h / 2 > req.paper.height + EPS
      ) {
        return { kind: "offPaper" };
      }
    }
    const id = `${MODEL_SHEET_LAYER}:${i}`;
    viewports.push({
      id,
      layerId: MODEL_SHEET_LAYER,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields({ x: cx, y: cy }, w, h, {
        // A projected region is centred through `viewCentres`; its plan target
        // is unused and left at the origin.
        target: region.view ? { x: 0, y: 0 } : region.centre,
        scale,
        locked: true,
        ...(region.view ? { view: region.view } : {}),
      }),
    });
    if (region.view) centres.set(id, { ...region.centre });
    scales.push(scale);
    return null;
  };

  if (req.tiles.length === 1) {
    const problem = place(req.tiles[0]!.region, room, 0, true);
    if (problem) return { problem };
  } else if (req.tiles.every((t) => t.cell)) {
    /**
     * ⚠⚠ **The ON-SCREEN split** — each pane's fractions of the four-up laid
     * onto the printable area, so a pane dragged wide on screen is wide on the
     * page. The gutter is taken from INTERIOR edges only (half from each side),
     * so the outer edge of the tiling stays the printable area's.
     */
    const gutter = TILE_GUTTER * Math.min(roomW, roomH);
    const inner = (f: number): boolean => f > 1e-6 && f < 1 - 1e-6;
    let i = 0;
    for (const t of req.tiles) {
      const c = t.cell!;
      const cell: PlotWindow = {
        minX: room.minX + c.x0 * roomW + (inner(c.x0) ? gutter / 2 : 0),
        maxX: room.minX + c.x1 * roomW - (inner(c.x1) ? gutter / 2 : 0),
        // Screen y runs DOWN and paper y UP: the top of the screen is maxY.
        minY: room.minY + (1 - c.y1) * roomH + (inner(c.y1) ? gutter / 2 : 0),
        maxY: room.minY + (1 - c.y0) * roomH - (inner(c.y0) ? gutter / 2 : 0),
      };
      if (!(cell.maxX - cell.minX > EPS) || !(cell.maxY - cell.minY > EPS)) return { problem: { kind: "noArea" } };
      const problem = place(t.region, cell, i++, false);
      if (problem) return { problem };
    }
  } else {
    const gutter = TILE_GUTTER * Math.min(roomW, roomH);
    const cellW = (roomW - gutter) / 2;
    const cellH = (roomH - gutter) / 2;
    let i = 0;
    for (const t of req.tiles) {
      const minX = room.minX + t.col * (cellW + gutter);
      // Row 0 is the TOP row, as on screen; paper Y runs up.
      const minY = room.minY + (1 - t.row) * (cellH + gutter);
      const problem = place(t.region, { minX, minY, maxX: minX + cellW, maxY: minY + cellH }, i++, false);
      if (problem) return { problem };
    }
  }

  const sheet = new ModelSheet(req.name, req.paper, req.annotationScale, centres);
  if (req.settings) sheet.settings = req.settings;
  if (req.pageSetup !== undefined) sheet.pageSetup = req.pageSetup;
  if (req.penTable !== undefined) sheet.plotStyleTable = req.penTable;
  for (const v of viewports) sheet.space.put(v);
  return { sheet, scales };
}

/** A picked window — two corners in any order — as a region. */
export function windowRegion(w: PlotWindow): ModelRegion {
  const minX = Math.min(w.minX, w.maxX);
  const maxX = Math.max(w.minX, w.maxX);
  const minY = Math.min(w.minY, w.maxY);
  const maxY = Math.max(w.minY, w.maxY);
  return { centre: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, width: maxX - minX, height: maxY - minY };
}

/**
 * What the 2D pane shows — DISPLAY. ⚠ Needs the pane's ASPECT: the published
 * window is a centre and a half-height, and the width is the pane's to say.
 */
export function displayRegion(w: Window2d & { readonly aspect: number }): ModelRegion {
  return {
    centre: { ...w.centre },
    width: 2 * w.halfHeight * w.aspect,
    height: 2 * w.halfHeight,
  };
}

/**
 * What a 3D pane shows, as a projected region (§9's directed viewport — the
 * projection FLATSHOT uses, `viewFrame`).
 *
 * ⚠ **A pane looking straight down with north up is a PLAN region**, not a
 * projected one: a projected viewport plots linework only (no text, no hatch —
 * `viewportProjection.ts`), and the Top pane is a plan the drafter expects to
 * print as one.
 *
 * ⚠ The pane's ROLL is dropped, by §16.5's rule that a projection goes on the
 * sheet upright.
 */
export function paneRegion(cam: ViewCamera, aspect: number, style?: VisualStyle): ModelRegion {
  const frame = viewFrame({ azimuth: cam.azimuth, elevation: cam.elevation, roll: 0 });
  const height = 2 * cam.halfHeight;
  const width = height * aspect;
  const plan =
    Math.abs(frame.right.x - 1) < 1e-9 && Math.abs(frame.up.y - 1) < 1e-9;
  if (plan) return { centre: { x: cam.target.x, y: cam.target.y }, width, height };
  return {
    centre: projectToViewport(cam.target, frame),
    width,
    height,
    view: {
      azimuth: cam.azimuth,
      elevation: cam.elevation,
      ...(style && style !== "wireframe" ? { visualStyle: style } : {}),
    },
  };
}

/**
 * The EXTENTS of what will plot from model space, or null when nothing will.
 *
 * ⚠ The plot's own question, not ZOOM's: an object on an off, frozen or
 * no-plot layer is outside the extents, because the paper will not carry it
 * and a page sized for it would be mostly blank.
 */
export function modelPlotExtents(drawing: Drawing): PlotWindow | null {
  const b = drawing.modelSpace().extents({
    selectable: () => true,
    visible: (e) => {
      if (e.type === "viewport" || !drawing.visible(e)) return false;
      const layer = drawing.layer(e.layerId);
      return !layer || layer.plot;
    },
    hits: () => false,
    touches: () => false,
  });
  return b ? { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY } : null;
}

/** The paper turned to suit a region of this aspect (width / height). */
export function orientFor(paper: PaperSize, aspect: number): PaperSize {
  const long = Math.max(paper.width, paper.height);
  const short = Math.min(paper.width, paper.height);
  return aspect >= 1 ? { width: long, height: short } : { width: short, height: long };
}
