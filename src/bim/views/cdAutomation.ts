import type { ElementModel } from "../element/model";
import type { Element } from "../element/element";
import { createGridChain, createWallOpeningChain, tagAllInView } from "./dimTools";
import { makeSchedule } from "./schedule";
import {
  alreadyPlaced,
  makeSheet,
  SHEET_SIZES,
  TITLEBLOCK_FIELDS,
  type SheetSize,
} from "./sheet";
import { makeView, type ElevationDirection } from "./view";

export interface AutoDimResult {
  readonly wallChains: number;
  readonly gridChains: number;
  readonly dimsAdded: number;
}

/**
 * Automatically create opening-chain dimensions for every undimensioned straight
 * line wall visible in `viewId`, plus grid-to-grid chains if none exist yet.
 */
export function autoDimensionAllWallsInView(
  model: ElementModel,
  viewId: string,
  opts?: { includeGrids?: boolean; offsetMm?: number },
): AutoDimResult {
  const view = model.view(viewId);
  if (!view) return { wallChains: 0, gridChains: 0, dimsAdded: 0 };

  const offsetMm = opts?.offsetMm ?? 12;
  const includeGrids = opts?.includeGrids ?? true;

  const existingDims = model.annotations(viewId).filter((a) => a.kind === "dimension");
  const dimensionedIds = new Set<string>();
  let hasGridDim = false;
  for (const d of existingDims) {
    if ("elementId" in d.from) dimensionedIds.add(d.from.elementId);
    if ("elementId" in d.to) dimensionedIds.add(d.to.elementId);
    if ("gridId" in d.from || "gridId" in d.to) hasGridDim = true;
  }

  let wallChains = 0;
  let dimsAdded = 0;
  const walls = model
    .elementsOfCategory("wall")
    .filter((w) => w.location?.kind === "line" && (!view.level || w.level === view.level));

  for (const wall of walls) {
    if (dimensionedIds.has(wall.id)) continue;
    const made = createWallOpeningChain(model, viewId, wall.id, offsetMm);
    if (made.length > 0) {
      wallChains += 1;
      dimsAdded += made.length;
    }
  }

  let gridChains = 0;
  if (includeGrids && !hasGridDim && model.grids().length >= 2) {
    const madeGrids = createGridChain(model, viewId, offsetMm + 12);
    if (madeGrids.length > 0) {
      gridChains = 1;
      dimsAdded += madeGrids.length;
    }
  }

  return { wallChains, gridChains, dimsAdded };
}

function elementSortPosition(model: ElementModel, el: Element): { x: number; y: number } {
  if (el.location?.kind === "line") {
    return {
      x: (el.location.start.x + el.location.end.x) / 2,
      y: (el.location.start.y + el.location.end.y) / 2,
    };
  }
  if (el.location?.kind === "arc") {
    return { x: el.location.center.x, y: el.location.center.y };
  }
  if (el.location?.kind === "polyline" && el.location.points.length > 0) {
    return { x: el.location.points[0]!.x, y: el.location.points[0]!.y };
  }
  if (el.location?.kind === "boundary" && el.location.points.length > 0) {
    return { x: el.location.points[0]!.x, y: el.location.points[0]!.y };
  }
  if (el.host.kind === "element") {
    const host = model.element(el.host.id);
    if (host?.location?.kind === "line") {
      const along = typeof el.parameters["distance"] === "number" ? el.parameters["distance"] : 0;
      const dx = host.location.end.x - host.location.start.x;
      const dy = host.location.end.y - host.location.start.y;
      const len = Math.hypot(dx, dy) || 1;
      return {
        x: host.location.start.x + (dx / len) * along,
        y: host.location.start.y + (dy / len) * along,
      };
    }
  }
  return { x: 0, y: 0 };
}

/**
 * Deterministically renumber door or window marks sorted by level elevation,
 * then spatial coordinate (X, Y), then id.
 */
export function renumberMarksInSchedule(
  model: ElementModel,
  category: "door" | "window",
  prefix?: string,
): { updated: number } {
  const levelElev = new Map(model.levels().map((l) => [l.id, l.elevation]));
  const items = model
    .elementsOfCategory(category)
    .slice()
    .sort((a, b) => {
      const ea = levelElev.get(a.level) ?? 0;
      const eb = levelElev.get(b.level) ?? 0;
      if (ea !== eb) return ea - eb;
      const pa = elementSortPosition(model, a);
      const pb = elementSortPosition(model, b);
      if (Math.abs(pa.x - pb.x) > 1e-6) return pa.x - pb.x;
      if (Math.abs(pa.y - pb.y) > 1e-6) return pa.y - pb.y;
      return a.id.localeCompare(b.id);
    });

  const tagPrefix = prefix ?? (category === "door" ? "D-" : "W-");
  const width = items.length >= 100 ? 3 : 2;
  let updated = 0;
  items.forEach((el, idx) => {
    const nextMark = tagPrefix + String(idx + 1).padStart(width, "0");
    if (el.parameters["mark"] !== nextMark) {
      el.parameters["mark"] = nextMark;
      updated += 1;
    }
  });
  return { updated };
}

export interface CdSheetSetSummary {
  readonly sheetsCreated: number;
  readonly viewsCreated: number;
  readonly viewportsPlaced: number;
  readonly dimsAdded: number;
  readonly tagsAdded: number;
  readonly sheetNumbers: readonly string[];
}

/**
 * Idempotently generate a standard CD sheet set (plans A101+, elevations A201,
 * section A301, schedules A601) with automatic wall/opening dimension chains and tags.
 */
export function generateCdSheetSet(
  model: ElementModel,
  opts?: {
    size?: SheetSize;
    includeCoverAndSite?: boolean;
    includePlans?: boolean;
    includeElevations?: boolean;
    includeSections?: boolean;
    includeSchedules?: boolean;
    autoDimAndTag?: boolean;
  },
): CdSheetSetSummary {
  const includeCoverAndSite = opts?.includeCoverAndSite ?? false;
  const includePlans = opts?.includePlans ?? true;
  const includeElevations = opts?.includeElevations ?? true;
  const includeSections = opts?.includeSections ?? true;
  const includeSchedules = opts?.includeSchedules ?? true;
  const autoDimAndTag = opts?.autoDimAndTag ?? true;

  let tb = model.titleblocks()[0];
  if (!tb) {
    tb = {
      id: model.mint(),
      name: "Standard",
      size: opts?.size ?? "A1",
      fields: [...TITLEBLOCK_FIELDS],
    };
    model.addTitleblock(tb);
  }
  const paper = SHEET_SIZES[tb.size];

  let sheetsCreated = 0;
  let viewsCreated = 0;
  let viewportsPlaced = 0;
  let dimsAdded = 0;
  let tagsAdded = 0;
  const sheetNumbers: string[] = [];

  const ensureSheet = (number: string, name: string) => {
    const existing = model.sheets().find((s) => s.number === number);
    if (existing) return existing;
    const sheet = makeSheet(model.mint(), number, name);
    sheet.titleblockId = tb!.id;
    model.addSheet(sheet);
    sheetsCreated += 1;
    sheetNumbers.push(number);
    return sheet;
  };

  if (includeCoverAndSite) {
    ensureSheet("G000", "Cover & Project Summary");
    const lowestLevel = model
      .levels()
      .slice()
      .sort((a, b) => a.elevation - b.elevation)[0];
    let siteView = model.views().find((v) => v.type === "plan" && v.name === "Site & Landscape Plan");
    if (!siteView) {
      siteView = makeView(model.mint(), "Site & Landscape Plan", "plan", lowestLevel?.id);
      model.addView(siteView);
      viewsCreated += 1;
    }
    if (!alreadyPlaced(model.sheets(), siteView.id)) {
      const siteSheet = ensureSheet("A100", "Site & Landscape Plan");
      siteSheet.viewports.push({
        id: model.mint(),
        viewId: siteView.id,
        at: { x: paper.width / 2, y: paper.height / 2 },
        showTitle: true,
      });
      viewportsPlaced += 1;
    }
  }

  if (includePlans) {
    const levels = model
      .levels()
      .slice()
      .sort((a, b) => a.elevation - b.elevation);
    levels.forEach((level, idx) => {
      let planView = model
        .views()
        .find((v) => v.type === "plan" && v.level === level.id && v.name !== "Site & Landscape Plan");
      if (!planView) {
        planView = makeView(model.mint(), level.name + " Plan", "plan", level.id);
        model.addView(planView);
        viewsCreated += 1;
      }
      if (autoDimAndTag) {
        const dRes = autoDimensionAllWallsInView(model, planView.id);
        dimsAdded += dRes.dimsAdded;
        const tRes = tagAllInView(model, planView);
        tagsAdded += tRes.created.length;
      }
      if (!alreadyPlaced(model.sheets(), planView.id)) {
        const num = "A" + String(101 + idx);
        const sheet = ensureSheet(num, level.name + " Floor Plan");
        sheet.viewports.push({
          id: model.mint(),
          viewId: planView.id,
          at: { x: paper.width / 2, y: paper.height / 2 },
          showTitle: true,
        });
        viewportsPlaced += 1;
      }
    });
  }

  if (includeElevations) {
    const dirs: readonly { dir: ElevationDirection; name: string; fx: number; fy: number }[] = [
      { dir: "north", name: "North Elevation", fx: 0.28, fy: 0.7 },
      { dir: "south", name: "South Elevation", fx: 0.72, fy: 0.7 },
      { dir: "east", name: "East Elevation", fx: 0.28, fy: 0.3 },
      { dir: "west", name: "West Elevation", fx: 0.72, fy: 0.3 },
    ];
    const elevViews = dirs.map((spec) => {
      let v = model.views().find((x) => x.type === "elevation" && x.elevationDirection === spec.dir);
      if (!v) {
        v = makeView(model.mint(), spec.name, "elevation");
        v.elevationDirection = spec.dir;
        model.addView(v);
        viewsCreated += 1;
      }
      return { view: v, fx: spec.fx, fy: spec.fy };
    });
    const toPlace = elevViews.filter((item) => !alreadyPlaced(model.sheets(), item.view.id));
    if (toPlace.length > 0) {
      const sheet = ensureSheet("A201", "Exterior Elevations");
      for (const item of toPlace) {
        sheet.viewports.push({
          id: model.mint(),
          viewId: item.view.id,
          at: { x: paper.width * item.fx, y: paper.height * item.fy },
          showTitle: true,
        });
        viewportsPlaced += 1;
      }
    }
  }

  if (includeSections) {
    let secView = model.views().find((v) => v.type === "section");
    if (!secView) {
      secView = makeView(model.mint(), "Section A-A", "section");
      model.addView(secView);
      viewsCreated += 1;
    }
    if (!alreadyPlaced(model.sheets(), secView.id)) {
      const sheet = ensureSheet("A301", "Building Sections");
      sheet.viewports.push({
        id: model.mint(),
        viewId: secView.id,
        at: { x: paper.width / 2, y: paper.height / 2 },
        showTitle: true,
      });
      viewportsPlaced += 1;
    }
  }

  if (includeSchedules) {
    const schedSpecs: readonly { name: string; category: "door" | "window"; fields: string[]; fx: number }[] = [
      { name: "Door Schedule", category: "door", fields: ["mark", "type", "level", "width", "height", "fireRating"], fx: 0.28 },
      { name: "Window Schedule", category: "window", fields: ["mark", "type", "level", "width", "height", "sillHeight"], fx: 0.72 },
    ];
    const schedViews = schedSpecs.map((spec) => {
      let v = model.views().find((x) => x.type === "schedule" && x.schedule?.category === spec.category);
      if (!v) {
        v = makeView(model.mint(), spec.name, "schedule");
        v.schedule = makeSchedule(spec.category, spec.fields);
        model.addView(v);
        viewsCreated += 1;
      }
      return { view: v, fx: spec.fx };
    });
    const toPlace = schedViews.filter((item) => !alreadyPlaced(model.sheets(), item.view.id));
    if (toPlace.length > 0) {
      const sheet = ensureSheet("A601", "Schedules");
      for (const item of toPlace) {
        sheet.viewports.push({
          id: model.mint(),
          viewId: item.view.id,
          at: { x: paper.width * item.fx, y: paper.height * 0.52 },
          showTitle: true,
        });
        viewportsPlaced += 1;
      }
    }
  }

  return { sheetsCreated, viewsCreated, viewportsPlaced, dimsAdded, tagsAdded, sheetNumbers };
}
