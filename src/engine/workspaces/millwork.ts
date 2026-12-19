/**
 * Pure Millwork & Shop Drawings engine (no DOM / React).
 * Generates parametric cabinet cut lists, 3D cabinet assemblies, nested flat sheet
 * layouts (reusing `nestParts2d` + optional `applyCornerOvercuts`), and CSV export.
 */

import {
  DEFAULT_APPEARANCE,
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
  if (spec.doorCount > 0) {
    const gap = 3;
    const doorW = Math.max(
      40,
      (spec.width - gap * (spec.doorCount + 1)) / spec.doorCount,
    );
    parts.push({
      id: "door",
      name: "Door Leaf",
      material: "Finish Ply 18mm",
      length: boxH - gap * 2,
      width: Math.round(doorW * 10) / 10,
      thickness: t,
      quantity: spec.doorCount,
      edgeBanding: "All 4",
    });
  }
  return parts;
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

export function buildCabinet3DEntities(
  spec: CabinetSpec,
  layerId: string,
  origin: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
): SolidEntity[] {
  const t = Math.max(6, spec.panelThickness);
  const bt = Math.max(3, spec.backThickness);
  const boxH = Math.max(100, spec.height - spec.toeKickHeight);
  const z0 = spec.toeKickHeight;
  const ox = origin.x;
  const oy = origin.y;
  const out: SolidEntity[] = [];

  out.push(boxSolid(`mw:${spec.id}:sideL`, layerId, ox, oy, z0, t, spec.depth, boxH));
  out.push(boxSolid(`mw:${spec.id}:sideR`, layerId, ox + spec.width - t, oy, z0, t, spec.depth, boxH));
  out.push(boxSolid(`mw:${spec.id}:bottom`, layerId, ox + t, oy, z0, spec.width - 2 * t, spec.depth, t));
  out.push(boxSolid(`mw:${spec.id}:top`, layerId, ox + t, oy, z0 + boxH - t, spec.width - 2 * t, spec.depth, t));
  out.push(boxSolid(`mw:${spec.id}:back`, layerId, ox + t, oy + spec.depth - bt, z0 + t, spec.width - 2 * t, bt, boxH - 2 * t));

  for (let i = 1; i <= spec.shelfCount; i++) {
    const sz = z0 + (boxH * i) / (spec.shelfCount + 1);
    out.push(
      boxSolid(
        `mw:${spec.id}:shelf${i}`,
        layerId,
        ox + t,
        oy + 10,
        sz,
        spec.width - 2 * t,
        Math.max(40, spec.depth - bt - 10),
        t,
      ),
    );
  }

  if (spec.toeKickHeight > 0) {
    out.push(
      boxSolid(`mw:${spec.id}:tk`, layerId, ox + t, oy + 50, 0, spec.width - 2 * t, t, spec.toeKickHeight),
    );
  }

  if (spec.doorCount > 0) {
    const gap = 3;
    const doorW = (spec.width - gap * (spec.doorCount + 1)) / spec.doorCount;
    for (let i = 0; i < spec.doorCount; i++) {
      const dx = ox + gap + i * (doorW + gap);
      out.push(
        boxSolid(`mw:${spec.id}:door${i}`, layerId, dx, oy - t - 2, z0 + gap, doorW, t, boxH - 2 * gap),
      );
    }
  }

  return out;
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
