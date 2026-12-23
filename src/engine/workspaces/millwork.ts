/**
 * Pure Millwork & Shop Drawings engine (no DOM / React).
 * Generates parametric cabinet cut lists, 3D cabinet assemblies, nested flat sheet
 * layouts (reusing `nestParts2d` + optional `applyCornerOvercuts`), and CSV export.
 */

import {
  DEFAULT_APPEARANCE,
  makeLine,
  makePolyline,
  makeText,
  type Entity,
  type PolyVertex,
  type SolidEntity,
} from "../scene/entity";
import { nestParts2d, type NestResult } from "../cam/nest2d";
import { applyCornerOvercuts, type CornerOvercutMode } from "../cam/dogbone";

export interface CabinetSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: "base" | "wall" | "tall";
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly panelThickness: number;
  readonly backThickness: number;
  readonly toeKickHeight: number;
  readonly shelfCount: number;
  readonly doorCount: number;
  readonly drawerCount?: number;
}

export interface MillworkHardwareBom {
  readonly cupHinges: number;
  readonly drawerSlidePairs: number;
  readonly pulls: number;
  readonly shelfPins: number;
  readonly edgeBandingM: number;
}

export interface CabinetPart {
  readonly id: string;
  readonly name: string;
  readonly material: string;
  readonly length: number;
  readonly width: number;
  readonly thickness: number;
  readonly quantity: number;
  readonly edgeBanding: string;
}

export const MILLWORK_OWNER = "workspace:millwork";

export const CABINET_PRESETS: readonly CabinetSpec[] = [
  {
    id: "base-600",
    name: "Base Cabinet 600",
    kind: "base",
    width: 600,
    depth: 600,
    height: 870,
    panelThickness: 18,
    backThickness: 6,
    toeKickHeight: 100,
    shelfCount: 1,
    doorCount: 2,
  },
  {
    id: "base-900",
    name: "Base Cabinet 900",
    kind: "base",
    width: 900,
    depth: 600,
    height: 870,
    panelThickness: 18,
    backThickness: 6,
    toeKickHeight: 100,
    shelfCount: 1,
    doorCount: 2,
  },
  {
    id: "wall-750",
    name: "Wall Upper 750",
    kind: "wall",
    width: 750,
    depth: 320,
    height: 760,
    panelThickness: 18,
    backThickness: 6,
    toeKickHeight: 0,
    shelfCount: 2,
    doorCount: 2,
  },
  {
    id: "tall-600",
    name: "Tall Pantry 600",
    kind: "tall",
    width: 600,
    depth: 600,
    height: 2140,
    panelThickness: 18,
    backThickness: 6,
    toeKickHeight: 100,
    shelfCount: 4,
    doorCount: 1,
  },
  {
    id: "drawer-base-600",
    name: "Drawer Bank 600",
    kind: "base",
    width: 600,
    depth: 600,
    height: 870,
    panelThickness: 18,
    backThickness: 6,
    toeKickHeight: 100,
    shelfCount: 0,
    doorCount: 0,
    drawerCount: 4,
  },
  {
    id: "vanity-900",
    name: "Vanity Base 900",
    kind: "base",
    width: 900,
    depth: 520,
    height: 840,
    panelThickness: 18,
    backThickness: 6,
    toeKickHeight: 100,
    shelfCount: 1,
    doorCount: 2,
    drawerCount: 1,
  },
];

export function generateCabinetCutList(spec: CabinetSpec): CabinetPart[] {
  const t = Math.max(6, spec.panelThickness);
  const bt = Math.max(3, spec.backThickness);
  const innerW = Math.max(40, spec.width - 2 * t);
  const boxH = Math.max(100, spec.height - spec.toeKickHeight);
  const parts: CabinetPart[] = [
    {
      id: "side",
      name: "Side Panel",
      material: "Plywood 18mm",
      length: boxH,
      width: spec.depth,
      thickness: t,
      quantity: 2,
      edgeBanding: "Front",
    },
    {
      id: "bottom",
      name: "Bottom Panel",
      material: "Plywood 18mm",
      length: innerW,
      width: spec.depth,
      thickness: t,
      quantity: 1,
      edgeBanding: "Front",
    },
    {
      id: "top",
      name: spec.kind === "base" ? "Top Stretcher" : "Top Panel",
      material: "Plywood 18mm",
      length: innerW,
      width: spec.kind === "base" ? 120 : spec.depth,
      thickness: t,
      quantity: spec.kind === "base" ? 2 : 1,
      edgeBanding: "Front",
    },
    {
      id: "back",
      name: "Back Panel",
      material: `MDF ${bt}mm`,
      length: boxH - t,
      width: spec.width - 2 * t + 10,
      thickness: bt,
      quantity: 1,
      edgeBanding: "None",
    },
  ];
  if (spec.shelfCount > 0) {
    parts.push({
      id: "shelf",
      name: "Adjustable Shelf",
      material: "Plywood 18mm",
      length: innerW - 2,
      width: Math.max(40, spec.depth - bt - 20),
      thickness: t,
      quantity: spec.shelfCount,
      edgeBanding: "Front",
    });
  }
  if (spec.toeKickHeight > 0) {
    parts.push({
      id: "toekick",
      name: "Toe Kick",
      material: "Plywood 18mm",
      length: innerW,
      width: spec.toeKickHeight,
      thickness: t,
      quantity: 1,
      edgeBanding: "None",
    });
  }
  const drawers = Math.max(0, Math.floor(spec.drawerCount ?? 0));
  const gap = 3;
  const drawerBankH =
    drawers > 0
      ? spec.doorCount > 0
        ? Math.min(boxH * 0.5, drawers * 150)
        : boxH - gap
      : 0;
  if (spec.doorCount > 0) {
    const doorAreaH = Math.max(80, boxH - drawerBankH - gap * 2);
    const doorW = Math.max(
      40,
      (spec.width - gap * (spec.doorCount + 1)) / spec.doorCount,
    );
    parts.push({
      id: "door",
      name: "Door Leaf",
      material: "Finish Ply 18mm",
      length: Math.round(doorAreaH * 10) / 10,
      width: Math.round(doorW * 10) / 10,
      thickness: t,
      quantity: spec.doorCount,
      edgeBanding: "All 4",
    });
  }
  if (drawers > 0) {
    const frontH = Math.max(60, (drawerBankH - gap * drawers) / drawers);
    const boxSideLen = Math.max(150, spec.depth - 70);
    const boxHInner = Math.max(60, frontH - 35);
    const boxFbW = Math.max(40, innerW - 26 - 2 * 12);
    parts.push({
      id: "drawer-front",
      name: "Drawer Front",
      material: "Finish Ply 18mm",
      length: Math.round(frontH * 10) / 10,
      width: Math.max(40, spec.width - gap * 2),
      thickness: t,
      quantity: drawers,
      edgeBanding: "All 4",
    });
    parts.push({
      id: "drawer-side",
      name: "Drawer Side",
      material: "Birch Ply 12mm",
      length: boxSideLen,
      width: Math.round(boxHInner * 10) / 10,
      thickness: 12,
      quantity: drawers * 2,
      edgeBanding: "Front",
    });
    parts.push({
      id: "drawer-fb",
      name: "Drawer Box",
      material: "Birch Ply 12mm",
      length: boxFbW,
      width: Math.round(boxHInner * 10) / 10,
      thickness: 12,
      quantity: drawers * 2,
      edgeBanding: "Front",
    });
    parts.push({
      id: "drawer-bottom",
      name: "Drawer Bottom",
      material: `MDF ${bt}mm`,
      length: boxFbW + 12,
      width: boxSideLen - 12,
      thickness: bt,
      quantity: drawers,
      edgeBanding: "None",
    });
  }
  return parts;
}

export function computeMillworkHardwareBom(
  spec: CabinetSpec,
  parts?: readonly CabinetPart[],
): MillworkHardwareBom {
  const boxH = Math.max(100, spec.height - spec.toeKickHeight);
  const drawers = Math.max(0, Math.floor(spec.drawerCount ?? 0));
  const doors = Math.max(0, Math.floor(spec.doorCount));
  const shelves = Math.max(0, Math.floor(spec.shelfCount));
  const resolvedParts = parts ?? generateCabinetCutList(spec);
  let edgeMm = 0;
  for (const p of resolvedParts) {
    if (p.edgeBanding === "Front") {
      edgeMm += p.length * p.quantity;
    } else if (p.edgeBanding === "All 4") {
      edgeMm += 2 * (p.length + p.width) * p.quantity;
    }
  }
  return {
    cupHinges: (boxH > 1200 ? 3 : 2) * doors,
    drawerSlidePairs: drawers,
    pulls: doors + drawers,
    shelfPins: shelves * 4,
    edgeBandingM: Math.round((edgeMm / 1000) * 100) / 100,
  };
}

function boxSolid(
  id: string,
  layerId: string,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
): SolidEntity {
  const s: SolidEntity = {
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    at: { x, y },
    rotation: 0,
    primitive: {
      kind: "extrusion",
      profileId: id,
      loop: [
        { x: 0, y: 0 },
        { x: dx, y: 0 },
        { x: dx, y: dy },
        { x: 0, y: dy },
      ],
      height: dz,
    },
    generatedBy: MILLWORK_OWNER,
  };
  return z !== 0 ? { ...s, elevation: z } : s;
}

function rotateOffset(
  dx: number,
  dy: number,
  rad: number,
): { x: number; y: number } {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/** 2D footprint preview (4 corners + front edge) rotated about origin for canvas placement ghosting. */
export function buildCabinetFootprintPreview(
  spec: CabinetSpec,
  origin: { readonly x: number; readonly y: number },
  rotationDeg = 0,
): {
  corners: { x: number; y: number }[];
  frontEdge: [{ x: number; y: number }, { x: number; y: number }];
} {
  const rad = (rotationDeg * Math.PI) / 180;
  const local: [number, number][] = [
    [0, 0],
    [spec.width, 0],
    [spec.width, spec.depth],
    [0, spec.depth],
  ];
  const corners = local.map(([lx, ly]) => {
    const r = rotateOffset(lx, ly, rad);
    return { x: origin.x + r.x, y: origin.y + r.y };
  });
  return { corners, frontEdge: [corners[0]!, corners[1]!] };
}

export function buildCabinet3DEntities(
  spec: CabinetSpec,
  layerId: string,
  origin: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
  opts?: { readonly idPrefix?: string; readonly rotationDeg?: number },
): SolidEntity[] {
  const t = Math.max(6, spec.panelThickness);
  const bt = Math.max(3, spec.backThickness);
  const boxH = Math.max(100, spec.height - spec.toeKickHeight);
  const z0 = spec.toeKickHeight;
  const ox = origin.x;
  const oy = origin.y;
  const prefix = opts?.idPrefix ?? spec.id;
  const rad = ((opts?.rotationDeg ?? 0) * Math.PI) / 180;
  const out: SolidEntity[] = [];

  const placeBox = (
    id: string,
    lx: number,
    ly: number,
    z: number,
    w: number,
    d: number,
    h: number,
  ) => {
    if (Math.abs(rad) < 1e-6) {
      out.push(boxSolid(id, layerId, ox + lx, oy + ly, z, w, d, h));
      return;
    }
    const r = rotateOffset(lx, ly, rad);
    out.push({
      ...boxSolid(id, layerId, ox + r.x, oy + r.y, z, w, d, h),
      rotation: rad,
    });
  };

  placeBox(`mw:${prefix}:sideL`, 0, 0, z0, t, spec.depth, boxH);
  placeBox(`mw:${prefix}:sideR`, spec.width - t, 0, z0, t, spec.depth, boxH);
  placeBox(`mw:${prefix}:bottom`, t, 0, z0, spec.width - 2 * t, spec.depth, t);
  placeBox(`mw:${prefix}:top`, t, 0, z0 + boxH - t, spec.width - 2 * t, spec.depth, t);
  placeBox(`mw:${prefix}:back`, t, spec.depth - bt, z0 + t, spec.width - 2 * t, bt, boxH - 2 * t);

  for (let i = 1; i <= spec.shelfCount; i++) {
    const sz = z0 + (boxH * i) / (spec.shelfCount + 1);
    placeBox(
      `mw:${prefix}:shelf${i}`,
      t,
      10,
      sz,
      spec.width - 2 * t,
      Math.max(40, spec.depth - bt - 10),
      t,
    );
  }

  if (spec.toeKickHeight > 0) {
    placeBox(`mw:${prefix}:tk`, t, 50, 0, spec.width - 2 * t, t, spec.toeKickHeight);
  }

  const drawers = Math.max(0, Math.floor(spec.drawerCount ?? 0));
  const gap = 3;
  const drawerBankH =
    drawers > 0
      ? spec.doorCount > 0
        ? Math.min(boxH * 0.5, drawers * 150)
        : boxH - gap
      : 0;
  if (spec.doorCount > 0) {
    const doorH = Math.max(80, boxH - drawerBankH - gap * 2);
    const doorW = (spec.width - gap * (spec.doorCount + 1)) / spec.doorCount;
    for (let i = 0; i < spec.doorCount; i++) {
      const dx = gap + i * (doorW + gap);
      placeBox(`mw:${prefix}:door${i}`, dx, -t - 2, z0 + gap, doorW, t, doorH);
    }
  }
  if (drawers > 0) {
    const frontH = Math.max(60, (drawerBankH - gap * drawers) / drawers);
    const startZ = z0 + boxH - drawerBankH;
    for (let i = 0; i < drawers; i++) {
      const dz = startZ + i * (frontH + gap);
      placeBox(
        `mw:${prefix}:drawer${i}`,
        gap,
        -t - 2,
        dz,
        Math.max(40, spec.width - gap * 2),
        t,
        frontH,
      );
    }
  }

  return out;
}

export function buildCabinetElevationEntities(
  spec: CabinetSpec,
  layerId: string,
  origin: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
): Entity[] {
  const ox = origin.x;
  const oy = origin.y;
  const w = Math.max(100, spec.width);
  const h = Math.max(150, spec.height);
  const tk = Math.max(0, Math.min(h * 0.4, spec.toeKickHeight));
  const boxH = h - tk;
  const z0 = oy + tk;
  const gap = 3;
  const entities: Entity[] = [];

  const rect = (id: string, x0: number, y0: number, rw: number, rh: number, color: string, linetype?: string) => {
    entities.push({
      ...makePolyline(
        id,
        [
          { x: x0, y: y0, bulge: 0 },
          { x: x0 + rw, y: y0, bulge: 0 },
          { x: x0 + rw, y: y0 + rh, bulge: 0 },
          { x: x0, y: y0 + rh, bulge: 0 },
        ],
        true,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color,
      ...(linetype ? { linetype } : {}),
      generatedBy: MILLWORK_OWNER,
    });
  };

  // Outer carcass + toe kick line
  rect(`mw:elev:${spec.id}:outer`, ox, oy, w, h, "#e2e8f0");
  if (tk > 0) {
    entities.push({
      ...makeLine(`mw:elev:${spec.id}:tk`, { x: ox, y: z0 }, { x: ox + w, y: z0 }, layerId),
      ...DEFAULT_APPEARANCE,
      color: "#94a3b8",
      generatedBy: MILLWORK_OWNER,
    });
  }

  // Internal dashed shelves
  for (let i = 1; i <= spec.shelfCount; i++) {
    const sy = z0 + (boxH * i) / (spec.shelfCount + 1);
    entities.push({
      ...makeLine(
        `mw:elev:${spec.id}:shelf:${i}`,
        { x: ox + spec.panelThickness, y: sy },
        { x: ox + w - spec.panelThickness, y: sy },
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#64748b",
      linetype: "DASHED",
      generatedBy: MILLWORK_OWNER,
    });
  }

  const drawers = Math.max(0, Math.floor(spec.drawerCount ?? 0));
  const drawerBankH =
    drawers > 0 ? (spec.doorCount > 0 ? Math.min(boxH * 0.5, drawers * 150) : boxH - gap) : 0;

  // Doors with European dashed swing V
  if (spec.doorCount > 0) {
    const doorH = Math.max(80, boxH - drawerBankH - gap * 2);
    const doorW = (w - gap * (spec.doorCount + 1)) / spec.doorCount;
    for (let i = 0; i < spec.doorCount; i++) {
      const dx = ox + gap + i * (doorW + gap);
      const dy = z0 + gap;
      rect(`mw:elev:${spec.id}:door:${i}`, dx, dy, doorW, doorH, "#38bdf8");
      const hingeRight = spec.doorCount > 1 && i >= Math.ceil(spec.doorCount / 2);
      const hx = hingeRight ? dx + doorW : dx;
      const lx = hingeRight ? dx : dx + doorW;
      entities.push({
        ...makeLine(
          `mw:elev:${spec.id}:swing:${i}:a`,
          { x: hx, y: dy },
          { x: lx, y: dy + doorH * 0.5 },
          layerId,
        ),
        ...DEFAULT_APPEARANCE,
        color: "#0ea5e9",
        linetype: "DASHED",
        generatedBy: MILLWORK_OWNER,
      });
      entities.push({
        ...makeLine(
          `mw:elev:${spec.id}:swing:${i}:b`,
          { x: hx, y: dy + doorH },
          { x: lx, y: dy + doorH * 0.5 },
          layerId,
        ),
        ...DEFAULT_APPEARANCE,
        color: "#0ea5e9",
        linetype: "DASHED",
        generatedBy: MILLWORK_OWNER,
      });
    }
  }

  // Drawers
  if (drawers > 0) {
    const frontH = Math.max(60, (drawerBankH - gap * drawers) / drawers);
    const startY = z0 + boxH - drawerBankH;
    for (let i = 0; i < drawers; i++) {
      const dy = startY + i * (frontH + gap);
      rect(`mw:elev:${spec.id}:drawer:${i}`, ox + gap, dy, Math.max(40, w - gap * 2), frontH, "#f59e0b");
    }
  }

  // Overall W×H callout
  entities.push({
    ...makeText(
      `mw:elev:${spec.id}:dim`,
      { x: ox + w * 0.5, y: oy - 65 },
      `${spec.width}\u00d7${spec.height}`,
      36,
      layerId,
      { hAlign: "center" },
    ),
    ...DEFAULT_APPEARANCE,
    color: "#cbd5e1",
    generatedBy: MILLWORK_OWNER,
  });

  return entities;
}

export interface FlatCutListOptions {
  readonly sheetWidth?: number;
  readonly sheetHeight?: number;
  readonly spacing?: number;
  readonly margin?: number;
  readonly origin?: { readonly x: number; readonly y: number };
  readonly cornerOvercut?: CornerOvercutMode | "none";
  readonly toolRadius?: number;
}

export interface FlatCutListResult {
  readonly entities: Entity[];
  readonly nest: NestResult;
}

export function buildFlatCutListEntities(
  parts: readonly CabinetPart[],
  layerId: string,
  opts: FlatCutListOptions = {},
): FlatCutListResult {
  const sheetWidth = opts.sheetWidth ?? 2440;
  const sheetHeight = opts.sheetHeight ?? 1220;
  const spacing = opts.spacing ?? 12;
  const margin = opts.margin ?? 12;
  const ox = opts.origin?.x ?? 0;
  const oy = opts.origin?.y ?? 0;

  const nestParts = parts.map((p) => ({
    id: p.id,
    width: p.length,
    height: p.width,
    minX: 0,
    minY: 0,
    quantity: p.quantity,
  }));

  const nest = nestParts2d(nestParts, {
    sheetWidth,
    sheetHeight,
    spacing,
    margin,
    allowRotate90: true,
  });

  const entities: Entity[] = [];
  const sheetGap = 150;

  for (let s = 0; s < nest.sheetCount; s++) {
    const sx = ox + s * (sheetWidth + sheetGap);
    const sy = oy;
    entities.push({
      ...makePolyline(
        `mw:sheet:${s}`,
        [
          { x: sx, y: sy, bulge: 0 },
          { x: sx + sheetWidth, y: sy, bulge: 0 },
          { x: sx + sheetWidth, y: sy + sheetHeight, bulge: 0 },
          { x: sx, y: sy + sheetHeight, bulge: 0 },
        ],
        true,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#64748b",
      linetype: "DASHED",
      generatedBy: MILLWORK_OWNER,
    });
  }

  const labelById = new Map(parts.map((p) => [p.id, p.name]));
  const mode = opts.cornerOvercut ?? "none";
  const toolRadius = opts.toolRadius ?? 3.175;

  nest.placements.forEach((pl, idx) => {
    const sx = ox + pl.sheetIndex * (sheetWidth + sheetGap);
    const px = sx + pl.x;
    const py = oy + pl.y;
    const baseVerts: PolyVertex[] = [
      { x: px, y: py, bulge: 0 },
      { x: px + pl.width, y: py, bulge: 0 },
      { x: px + pl.width, y: py + pl.height, bulge: 0 },
      { x: px, y: py + pl.height, bulge: 0 },
    ];
    const verts =
      mode === "none"
        ? baseVerts
        : applyCornerOvercuts(baseVerts, true, { toolRadius, mode }).vertices;

    entities.push({
      ...makePolyline(
        `mw:part:${idx}:${pl.id}`,
        verts,
        true,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      color: "#0ea5e9",
      generatedBy: MILLWORK_OWNER,
    });

    const baseId = pl.id.replace(/#\d+$/, "");
    const title = labelById.get(baseId) ?? baseId;
    entities.push({
      ...makeText(
        `mw:lbl:${idx}:${pl.id}`,
        { x: px + 14, y: py + pl.height * 0.5 },
        title,
        Math.max(18, Math.min(48, Math.min(pl.width, pl.height) * 0.14)),
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      generatedBy: MILLWORK_OWNER,
    });
  });

  return { entities, nest };
}

export function cutListToCsv(parts: readonly CabinetPart[]): string {
  const header = "id,name,material,lengthMm,widthMm,thicknessMm,quantity,edgeBanding";
  const rows = parts.map((p) =>
    [p.id, `"${p.name}"`, `"${p.material}"`, p.length, p.width, p.thickness, p.quantity, `"${p.edgeBanding}"`].join(","),
  );
  return [header, ...rows].join("\n");
}

export interface MillworkPricing {
  readonly sheetPriceUsd?: number;
  readonly edgeBandPerMUsd?: number;
  readonly hingeUsd?: number;
  readonly slidePairUsd?: number;
  readonly pullUsd?: number;
  readonly shelfPinUsd?: number;
}

export interface MillworkCostEstimate {
  readonly sheetCount: number;
  readonly sheetCostUsd: number;
  readonly edgeBandCostUsd: number;
  readonly hardwareCostUsd: number;
  readonly totalCostUsd: number;
}

/** Estimate sheet material, edge-banding, and hardware costs for a cabinet specification. */
export function estimateMillworkCost(
  _spec: CabinetSpec,
  parts: readonly CabinetPart[],
  bom: MillworkHardwareBom,
  sheetWidth = 2440,
  sheetHeight = 1220,
  pricing: MillworkPricing = {},
): MillworkCostEstimate {
  const sheetAreaMm2 = Math.max(1, sheetWidth * sheetHeight);
  const partsAreaMm2 = parts.reduce((sum, p) => sum + p.length * p.width * p.quantity, 0);
  const sheetCount = Math.max(1, Math.ceil((partsAreaMm2 * 1.18) / sheetAreaMm2));
  const sheetCostUsd = Number((sheetCount * (pricing.sheetPriceUsd ?? 78)).toFixed(2));
  const edgeBandCostUsd = Number((bom.edgeBandingM * (pricing.edgeBandPerMUsd ?? 1.25)).toFixed(2));
  const hardwareCostUsd = Number(
    (
      bom.cupHinges * (pricing.hingeUsd ?? 4.5) +
      bom.drawerSlidePairs * (pricing.slidePairUsd ?? 24) +
      bom.pulls * (pricing.pullUsd ?? 6.5) +
      bom.shelfPins * (pricing.shelfPinUsd ?? 0.35)
    ).toFixed(2),
  );
  const totalCostUsd = Number((sheetCostUsd + edgeBandCostUsd + hardwareCostUsd).toFixed(2));
  return { sheetCount, sheetCostUsd, edgeBandCostUsd, hardwareCostUsd, totalCostUsd };
}

export function millworkBomToCsv(
  spec: CabinetSpec,
  parts: readonly CabinetPart[],
  bom: MillworkHardwareBom,
  cost: MillworkCostEstimate,
): string {
  const rows = [
    cutListToCsv(parts),
    "",
    "summaryItem,quantity,unitOrCost",
    ["cabinet", spec.id, [spec.width, spec.depth, spec.height].join("x")].join(","),
    ["sheets", cost.sheetCount, cost.sheetCostUsd.toFixed(2)].join(","),
    ["edgeBandingM", bom.edgeBandingM, cost.edgeBandCostUsd.toFixed(2)].join(","),
    ["cupHinges", bom.cupHinges, ""].join(","),
    ["drawerSlidePairs", bom.drawerSlidePairs, ""].join(","),
    ["pulls", bom.pulls, ""].join(","),
    ["shelfPins", bom.shelfPins, ""].join(","),
    ["hardwareCostUsd", 1, cost.hardwareCostUsd.toFixed(2)].join(","),
    ["totalCostUsd", 1, cost.totalCostUsd.toFixed(2)].join(","),
  ];
  return rows.join("\n");
}

/**
 * Generate a 2D production shop-drawing sheet (Front Elevation + Side Section + Plan View
 * + Overall Dimension Callouts + Hardware & Cut-List Summary) on `MILLWORK_OWNER`.
 */
export function buildCabinetShopDrawingEntities(
  spec: CabinetSpec,
  parts: readonly CabinetPart[],
  bom: MillworkHardwareBom,
  layerId: string,
): Entity[] {
  const out: Entity[] = [];
  // 1. Front elevation at origin
  out.push(...buildCabinetElevationEntities(spec, layerId));

  // 2. Side section to the right of front elevation
  const secX = spec.width + 300;
  out.push({
    ...makePolyline(
      ["mw:shop:sec:outer", spec.id].join(":"),
      [
        { x: secX, y: 0, bulge: 0 },
        { x: secX + spec.depth, y: 0, bulge: 0 },
        { x: secX + spec.depth, y: spec.height, bulge: 0 },
        { x: secX, y: spec.height, bulge: 0 },
      ],
      true,
      layerId,
    ),
    ...DEFAULT_APPEARANCE,
    generatedBy: MILLWORK_OWNER,
  });
  const toe = spec.toeKickHeight ?? 0;
  if (toe > 0) {
    out.push({
      ...makeLine(["mw:shop:sec:toe", spec.id].join(":"), { x: secX, y: toe }, { x: secX + spec.depth, y: toe }, layerId),
      ...DEFAULT_APPEARANCE,
      generatedBy: MILLWORK_OWNER,
    });
  }
  const interiorH = Math.max(50, spec.height - toe - spec.panelThickness * 2);
  for (let s = 1; s <= spec.shelfCount; s++) {
    const sy = toe + spec.panelThickness + (interiorH * s) / (spec.shelfCount + 1);
    out.push({
      ...makeLine(
        ["mw:shop:sec:shelf", spec.id, String(s)].join(":"),
        { x: secX + spec.panelThickness, y: sy },
        { x: secX + spec.depth - spec.panelThickness, y: sy },
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      generatedBy: MILLWORK_OWNER,
    });
  }

  // 3. Plan view directly above front elevation
  const planY = spec.height + 260;
  out.push({
    ...makePolyline(
      ["mw:shop:plan", spec.id].join(":"),
      [
        { x: 0, y: planY, bulge: 0 },
        { x: spec.width, y: planY, bulge: 0 },
        { x: spec.width, y: planY + spec.depth, bulge: 0 },
        { x: 0, y: planY + spec.depth, bulge: 0 },
      ],
      true,
      layerId,
    ),
    ...DEFAULT_APPEARANCE,
    generatedBy: MILLWORK_OWNER,
  });

  // 4. Dimension callout ticks & text
  out.push({
    ...makeLine(["mw:shop:dimw", spec.id].join(":"), { x: 0, y: -120 }, { x: spec.width, y: -120 }, layerId),
    ...DEFAULT_APPEARANCE,
    color: "#38bdf8",
    generatedBy: MILLWORK_OWNER,
  });
  out.push({
    ...makeText(["mw:shop:dimw:t", spec.id].join(":"), { x: spec.width * 0.42, y: -195 }, [String(spec.width), "mm"].join(" "), 45, layerId),
    ...DEFAULT_APPEARANCE,
    color: "#38bdf8",
    generatedBy: MILLWORK_OWNER,
  });
  out.push({
    ...makeLine(["mw:shop:dimd", spec.id].join(":"), { x: secX, y: -120 }, { x: secX + spec.depth, y: -120 }, layerId),
    ...DEFAULT_APPEARANCE,
    color: "#38bdf8",
    generatedBy: MILLWORK_OWNER,
  });
  out.push({
    ...makeText(["mw:shop:dimd:t", spec.id].join(":"), { x: secX + spec.depth * 0.35, y: -195 }, [String(spec.depth), "mm"].join(" "), 45, layerId),
    ...DEFAULT_APPEARANCE,
    color: "#38bdf8",
    generatedBy: MILLWORK_OWNER,
  });

  // 5. Cut-list & hardware BOM schedule block to the right of section
  const tblX = secX + spec.depth + 260;
  const rowH = 75;
  const headerLines = [
    [spec.id, [spec.width, spec.depth, spec.height].join("x")].join(" · "),
    ["H:", String(bom.cupHinges), "S:", String(bom.drawerSlidePairs), "P:", String(bom.pulls), "EB:", String(bom.edgeBandingM) + "m"].join(" "),
  ];
  headerLines.forEach((line, idx) => {
    out.push({
      ...makeText(["mw:shop:hdr", String(idx)].join(":"), { x: tblX, y: spec.height - idx * rowH }, line, 42, layerId),
      ...DEFAULT_APPEARANCE,
      generatedBy: MILLWORK_OWNER,
    });
  });
  parts.forEach((p, idx) => {
    out.push({
      ...makeText(
        ["mw:shop:row", String(idx)].join(":"),
        { x: tblX, y: spec.height - (idx + 3) * rowH },
        [p.name, "x" + String(p.quantity), [Math.round(p.length), Math.round(p.width)].join("x")].join("  "),
        36,
        layerId,
      ),
      ...DEFAULT_APPEARANCE,
      generatedBy: MILLWORK_OWNER,
    });
  });

  return out;
}
