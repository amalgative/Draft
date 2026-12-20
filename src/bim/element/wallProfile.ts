/**
 * Stacked walls, horizontal profile sweeps & recessed reveals (BIM 3.0 Phase B).
 *
 * Stored as opaque JSON parameters on a wall instance or type (`stackedSubWalls`, `wallProfiles`)
 * so Rust schema stays untouched (ADR B9).
 */

import type { Point } from "../../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type Entity,
  type SolidEntity,
} from "../../engine/scene/entity";
import { toLocal } from "../../engine/scene/solid";
import type { TypeId } from "./ids";
import { subtractIntervals } from "./join/clip";
import type { OpeningSpan } from "./opening";
import type { ParameterValue } from "./parameter";

export const STACKED_SUBWALLS_PARAMETER = "stackedSubWalls";
export const WALL_PROFILES_PARAMETER = "wallProfiles";

export interface StackedSubWall {
  readonly name: string;
  readonly thickness: number;
  /** Fixed tier height (mm), or `null` to flex across remaining wall height. */
  readonly height: number | null;
  readonly material?: string;
  /** Horizontal offset from the wall centerline (+perp = exterior). */
  readonly offset?: number;
  readonly typeId?: TypeId;
}

export interface ResolvedStackedBand {
  readonly name: string;
  readonly thickness: number;
  readonly baseZ: number;
  readonly height: number;
  readonly offset: number;
  readonly material?: string;
}

export type WallProfileKind = "sweep" | "reveal";
export type WallProfileSide = "exterior" | "interior" | "both";
export type WallProfilePreset =
  | "baseboard"
  | "cornice"
  | "stringcourse"
  | "parapetCap"
  | "revealGroove";

export interface WallProfileEntry {
  readonly id: string;
  readonly kind: WallProfileKind;
  readonly preset: WallProfilePreset;
  readonly side: WallProfileSide;
  /** Height above base (mm). Negative values measure down from wall top (`fullHeight + val`). */
  readonly elevationFromBase: number;
  readonly depth: number;
  readonly height: number;
  readonly material?: string;
}

export const WALL_PROFILE_PRESET_IDS: readonly WallProfilePreset[] = [
  "baseboard",
  "cornice",
  "stringcourse",
  "parapetCap",
  "revealGroove",
] as const;

export const WALL_PROFILE_PRESETS: Readonly<Record<WallProfilePreset, Omit<WallProfileEntry, "id">>> = {
  baseboard: {
    kind: "sweep",
    preset: "baseboard",
    side: "interior",
    elevationFromBase: 0,
    depth: 15,
    height: 120,
  },
  cornice: {
    kind: "sweep",
    preset: "cornice",
    side: "exterior",
    elevationFromBase: -180,
    depth: 120,
    height: 180,
  },
  stringcourse: {
    kind: "sweep",
    preset: "stringcourse",
    side: "exterior",
    elevationFromBase: 1200,
    depth: 60,
    height: 150,
  },
  parapetCap: {
    kind: "sweep",
    preset: "parapetCap",
    side: "both",
    elevationFromBase: -80,
    depth: 60,
    height: 80,
  },
  revealGroove: {
    kind: "reveal",
    preset: "revealGroove",
    side: "exterior",
    elevationFromBase: 1200,
    depth: 20,
    height: 30,
  },
};

export const DEFAULT_STACKED_WAINSCOT: readonly StackedSubWall[] = [
  { name: "CMU Wainscot", thickness: 250, height: 1200, material: "CMU" },
  { name: "Stud Upper", thickness: 150, height: null, material: "Gypsum" },
];

export function readStackedSubWalls(value: ParameterValue): StackedSubWall[] {
  if (typeof value !== "string" || !value.trim()) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: StackedSubWall[] = [];
  for (const item of raw) {
    const s = item as Partial<StackedSubWall>;
    if (
      typeof s?.name !== "string" ||
      !s.name.trim() ||
      typeof s?.thickness !== "number" ||
      !Number.isFinite(s.thickness) ||
      s.thickness <= 0
    ) {
      continue;
    }
    const height =
      s.height === null
        ? null
        : typeof s.height === "number" && Number.isFinite(s.height) && s.height > 0
          ? s.height
          : null;
    const offset = typeof s.offset === "number" && Number.isFinite(s.offset) ? s.offset : undefined;
    const material =
      typeof s.material === "string" && s.material.trim().length > 0
        ? s.material.trim()
        : undefined;
    const typeId =
      typeof s.typeId === "string" && s.typeId.trim().length > 0 ? s.typeId.trim() : undefined;
    out.push({
      name: s.name.trim(),
      thickness: s.thickness,
      height,
      ...(offset !== undefined ? { offset } : {}),
      ...(material ? { material } : {}),
      ...(typeId ? { typeId } : {}),
    });
  }
  return out;
}

export function writeStackedSubWalls(subWalls: readonly StackedSubWall[]): string | null {
  if (subWalls.length === 0) return null;
  return JSON.stringify(subWalls);
}

/**
 * Resolve vertical bands for a stacked wall from bottom to top.
 * Fixed tiers claim their height first; remaining height divides evenly across flexible (`null`) tiers.
 */
export function resolveStackedBands(
  subWalls: readonly StackedSubWall[],
  totalHeight: number,
): ResolvedStackedBand[] {
  if (subWalls.length === 0 || !(totalHeight > 0)) return [];
  let fixedSum = 0;
  let flexCount = 0;
  for (const s of subWalls) {
    if (s.height === null) flexCount += 1;
    else fixedSum += s.height;
  }
  const remaining = Math.max(0, totalHeight - fixedSum);
  const flexHeight = flexCount > 0 ? remaining / flexCount : 0;

  const bands: ResolvedStackedBand[] = [];
  let cursor = 0;
  for (const s of subWalls) {
    if (cursor >= totalHeight - 1e-6) break;
    const rawH = s.height === null ? flexHeight : s.height;
    const h = Math.min(rawH, totalHeight - cursor);
    if (!(h > 1e-3)) continue;
    bands.push({
      name: s.name,
      thickness: s.thickness,
      baseZ: cursor,
      height: h,
      offset: s.offset ?? 0,
      ...(s.material ? { material: s.material } : {}),
    });
    cursor += h;
  }
  return bands;
}

export function readWallProfiles(value: ParameterValue): WallProfileEntry[] {
  if (typeof value !== "string" || !value.trim()) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const validKinds = new Set<string>(["sweep", "reveal"]);
  const validSides = new Set<string>(["exterior", "interior", "both"]);
  const validPresets = new Set<string>(WALL_PROFILE_PRESET_IDS);

  const out: WallProfileEntry[] = [];
  for (const item of raw) {
    const p = item as Partial<WallProfileEntry>;
    if (
      typeof p?.id !== "string" || !p.id.trim() ||
      typeof p?.kind !== "string" || !validKinds.has(p.kind) ||
      typeof p?.preset !== "string" || !validPresets.has(p.preset) ||
      typeof p?.side !== "string" || !validSides.has(p.side) ||
      typeof p?.elevationFromBase !== "number" || !Number.isFinite(p.elevationFromBase) ||
      typeof p?.depth !== "number" || !Number.isFinite(p.depth) || p.depth <= 0 ||
      typeof p?.height !== "number" || !Number.isFinite(p.height) || p.height <= 0
    ) {
      continue;
    }
    const material =
      typeof p.material === "string" && p.material.trim().length > 0
        ? p.material.trim()
        : undefined;
    out.push({
      id: p.id.trim(),
      kind: p.kind as WallProfileKind,
      preset: p.preset as WallProfilePreset,
      side: p.side as WallProfileSide,
      elevationFromBase: p.elevationFromBase,
      depth: p.depth,
      height: p.height,
      ...(material ? { material } : {}),
    });
  }
  return out;
}

export function writeWallProfiles(entries: readonly WallProfileEntry[]): string | null {
  if (entries.length === 0) return null;
  return JSON.stringify(entries);
}

/**
 * Emit 3D extruded sweep solids and recessed reveal marker pairs along a straight wall,
 * automatically clipped around hosted openings whose vertical range overlaps the profile band.
 */
export function resolveWallSweepSolids(
  elementId: string,
  key: string,
  straight: { readonly start: Point; readonly end: Point },
  baseZ: number,
  fullHeight: number,
  outerMaxOff: number,
  innerMinOff: number,
  openings: readonly OpeningSpan[],
  entries: readonly WallProfileEntry[],
): Entity[] {
  if (entries.length === 0 || !(fullHeight > 0)) return [];
  const dx = straight.end.x - straight.start.x;
  const dy = straight.end.y - straight.start.y;
  const wallLen = Math.hypot(dx, dy);
  if (!(wallLen > 1e-6)) return [];
  const ux = dx / wallLen;
  const uy = dy / wallLen;
  // +perp = exterior side (left of stored direction), matching wallType.ts convention.
  const nx = -uy;
  const ny = ux;

  const pt = (u: number, v: number): Point => ({
    x: straight.start.x + ux * u + nx * v,
    y: straight.start.y + uy * u + ny * v,
  });

  const out: Entity[] = [];
  for (const entry of entries) {
    const rawZ0 =
      entry.elevationFromBase < 0
        ? fullHeight + entry.elevationFromBase
        : entry.elevationFromBase;
    const z0 = Math.max(0, Math.min(fullHeight, rawZ0));
    const z1 = Math.max(z0, Math.min(fullHeight, z0 + entry.height));
    const bandH = z1 - z0;
    if (!(bandH > 1e-3)) continue;

    // Subtract openings overlapping [z0, z1].
    const cuts = openings
      .filter((op) => op.sill < z1 - 1e-6 && op.head > z0 + 1e-6)
      .map((op) => ({
        from: Math.max(0, Math.min(1, op.from / wallLen)),
        to: Math.max(0, Math.min(1, op.to / wallLen)),
      }))
      .filter((c) => c.to > c.from + 1e-6);
    const keepSpans = subtractIntervals(cuts).map((iv) => ({
      from: iv.from * wallLen,
      to: iv.to * wallLen,
    }));

    const sides: ("exterior" | "interior")[] =
      entry.side === "both" ? ["exterior", "interior"] : [entry.side];

    for (const side of sides) {
      const sign = side === "exterior" ? 1 : -1;
      const baseOff = side === "exterior" ? outerMaxOff : innerMinOff;

      keepSpans.forEach((sp, sIdx) => {
        if (sp.to - sp.from <= 1e-3) return;
        const idBase = `${elementId}:prof:${entry.id}:${side}:${sIdx}`;
        if (entry.kind === "sweep") {
          const v0 = baseOff;
          const v1 = baseOff + sign * entry.depth;
          const worldLoop: Point[] =
            sign > 0
              ? [pt(sp.from, v0), pt(sp.to, v0), pt(sp.to, v1), pt(sp.from, v1)]
              : [pt(sp.from, v1), pt(sp.to, v1), pt(sp.to, v0), pt(sp.from, v0)];
          const origin = worldLoop[0]!;
          const solid: SolidEntity = {
            id: idBase,
            type: "solid",
            layerId: "0",
            ...DEFAULT_APPEARANCE,
            at: { x: origin.x, y: origin.y },
            rotation: 0,
            elevation: baseZ + z0,
            primitive: {
              kind: "extrusion",
              profileId: key,
              loop: toLocal(origin, 0, worldLoop),
              height: bandH,
            },
            generatedBy: key,
          };
          out.push(solid);
        } else {
          // Reveal groove: dashed recessed face lines at z0 & z1 inset into the wall face.
          const vRecess = baseOff - sign * entry.depth;
          out.push({
            ...makeLine(`${idBase}:bot`, pt(sp.from, vRecess), pt(sp.to, vRecess), "0"),
            linetype: "DASHED",
            elevation: baseZ + z0,
            generatedBy: key,
          } as Entity);
          out.push({
            ...makeLine(`${idBase}:top`, pt(sp.from, vRecess), pt(sp.to, vRecess), "0"),
            linetype: "DASHED",
            elevation: baseZ + z1,
            generatedBy: key,
          } as Entity);
        }
      });
    }
  }

  return out;
}
