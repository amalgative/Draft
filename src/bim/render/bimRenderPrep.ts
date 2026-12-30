/**
 * One-click BIM → Render Studio bridge.
 *
 * Converts BIM lighting fixtures and Room boundaries into Render Studio
 * `SceneLightSpec` lights (capped at 8 to stay within WebGL2's fast uniform
 * budget), preserves user-authored lights, and optionally applies the active
 * BIM view's Section Box and balanced architectural interior lighting settings.
 */

import type { Drawing } from "../../engine/scene/drawing";
import { entityBounds } from "../../engine/scene/entity";
import {
  getLightingState,
  updateLightingState,
  type BoxBounds3D,
  type SceneLightSpec,
} from "../../engine/render3d/lightingRig";
import type { ElementModel } from "../element/model";
import { sectionBoxForBimView } from "../element/bim3dGrips";
import type { View } from "../views/view";

const MAX_BIM_LIGHTS = 8;
const LIGHTING_NAME_RE = /light|lamp|sconce|pendant|downlight|luminaire|fixture/i;

function isBimGeneratedLight(light: SceneLightSpec): boolean {
  return light.id.startsWith("bim-light-") || light.id.startsWith("bim-room-light-");
}

function polygonCentroidAndArea(pts: readonly { x: number; y: number }[]): {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
} | null {
  if (pts.length < 3) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let sx = 0;
  let sy = 0;
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    sx += p.x;
    sy += p.y;
    area2 += p.x * q.y - q.x * p.y;
  }
  const area = Math.abs(area2) * 0.5;
  return {
    x: sx / pts.length,
    y: sy / pts.length,
    w: Math.max(400, maxX - minX),
    h: Math.max(400, maxY - minY),
    area: area > 0 ? area : (maxX - minX) * (maxY - minY),
  };
}

function elementCenter(el: ReturnType<ElementModel["elements"]>[number]): {
  x: number;
  y: number;
} | null {
  const loc = el.location;
  if (!loc) return null;
  if (loc.kind === "line") {
    return {
      x: (loc.start.x + loc.end.x) * 0.5,
      y: (loc.start.y + loc.end.y) * 0.5,
    };
  }
  if (loc.kind === "boundary" || loc.kind === "polyline") {
    if (loc.points.length === 0) return null;
    let sx = 0;
    let sy = 0;
    for (const p of loc.points) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / loc.points.length, y: sy / loc.points.length };
  }
  if (loc.kind === "arc") {
    return { x: loc.center.x, y: loc.center.y };
  }
  return null;
}

/**
 * Derive up to 8 architectural Render Studio lights from a `BimModel`.
 * Prioritizes explicit lighting fixtures first, then fills remaining budget
 * with overhead area lights centered over the largest rooms (or floor slabs
 * when no rooms exist).
 */
export function buildBimRenderLights(model: ElementModel): readonly SceneLightSpec[] {
  const fixtures: SceneLightSpec[] = [];
  const roomCandidates: { spec: SceneLightSpec; area: number }[] = [];
  const floorCandidates: { spec: SceneLightSpec; area: number }[] = [];

  for (const el of model.elements()) {
    const level = model.level(el.level);
    const levelZ = level?.elevation ?? 0;
    const type = model.type(el.typeId);
    const typeName = type?.name ?? "";
    const cat = String(el.category);

    const isFixture =
      cat === "lighting" ||
      cat === "lightFixture" ||
      LIGHTING_NAME_RE.test(typeName) ||
      LIGHTING_NAME_RE.test(String(el.parameters.name ?? ""));

    if (isFixture) {
      const c = elementCenter(el);
      if (c) {
        const mountRaw = el.parameters.elevation ?? el.parameters.mountingHeight;
        const mount = typeof mountRaw === "number" && Number.isFinite(mountRaw) ? mountRaw : 2600;
        fixtures.push({
          id: `bim-light-${el.id}`,
          name: typeName || el.id,
          kind: "point",
          enabled: true,
          x: c.x,
          y: c.y,
          z: levelZ + mount,
          color: 0xfff1dc,
          intensity: 14,
          distance: 12000,
          decay: 2,
        });
      }
      continue;
    }

    if (cat === "room" && el.location?.kind === "boundary") {
      const info = polygonCentroidAndArea(el.location.points);
      if (info) {
        const ceilingRaw = el.parameters.height ?? el.parameters.ceilingHeight;
        const ceilingH =
          typeof ceilingRaw === "number" && Number.isFinite(ceilingRaw) && ceilingRaw > 1000
            ? ceilingRaw
            : 2700;
        roomCandidates.push({
          area: info.area,
          spec: {
            id: `bim-room-light-${el.id}`,
            name: String(el.parameters.name ?? el.id),
            kind: "area",
            enabled: true,
            x: info.x,
            y: info.y,
            z: levelZ + ceilingH - 120,
            targetX: info.x,
            targetY: info.y,
            targetZ: levelZ,
            color: 0xfff6e8,
            intensity: 16,
            distance: 15000,
            width: Math.min(2400, Math.max(600, info.w * 0.45)),
            height: Math.min(2400, Math.max(600, info.h * 0.45)),
            decay: 2,
          },
        });
      }
      continue;
    }

    if (cat === "floor" && el.location?.kind === "boundary") {
      const info = polygonCentroidAndArea(el.location.points);
      if (info) {
        floorCandidates.push({
          area: info.area,
          spec: {
            id: `bim-room-light-${el.id}`,
            name: typeName || el.id,
            kind: "area",
            enabled: true,
            x: info.x,
            y: info.y,
            z: levelZ + 2650,
            targetX: info.x,
            targetY: info.y,
            targetZ: levelZ,
            color: 0xfff6e8,
            intensity: 14,
            distance: 16000,
            width: Math.min(2800, Math.max(800, info.w * 0.35)),
            height: Math.min(2800, Math.max(800, info.h * 0.35)),
            decay: 2,
          },
        });
      }
    }
  }

  const out: SceneLightSpec[] = fixtures.slice(0, MAX_BIM_LIGHTS);
  if (out.length < MAX_BIM_LIGHTS) {
    const fill = (roomCandidates.length > 0 ? roomCandidates : floorCandidates)
      .slice()
      .sort((a, b) => b.area - a.area);
    for (const item of fill) {
      if (out.length >= MAX_BIM_LIGHTS) break;
      out.push(item.spec);
    }
  }
  return out;
}

function drawingBounds3d(drawing: Drawing): BoxBounds3D {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = 0;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = 4000;
  for (const ent of drawing.modelSpace().all()) {
    const b = entityBounds(ent);
    if (!b) continue;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
    if (ent.type === "solid") {
      const z0 = ent.elevation ?? 0;
      const h =
        "height" in ent.primitive && typeof ent.primitive.height === "number"
          ? ent.primitive.height
          : 3000;
      if (z0 < minZ) minZ = z0;
      if (z0 + h > maxZ) maxZ = z0 + h;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: -5000, minY: -5000, minZ: 0, maxX: 5000, maxY: 5000, maxZ: 4000 };
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

/**
 * Sync BIM lights (and optionally active view section box + architectural lighting)
 * into Render Studio while preserving any user-authored scene lights.
 */
export function syncBimModelToRenderStudio(
  drawing: Drawing,
  model: ElementModel,
  opts?: {
    readonly activeView?: View | null;
    readonly applySectionBox?: boolean;
    readonly applyInteriorRig?: boolean;
  },
): { readonly lightCount: number; readonly appliedSectionBox: boolean } {
  const existing = getLightingState();
  const kept = existing.sceneLights.filter((l) => !isBimGeneratedLight(l));
  const generated = buildBimRenderLights(model);
  const nextLights = [...kept, ...generated];

  let appliedSectionBox = false;
  let sectionBoxPatch: Partial<typeof existing.sectionBox> | undefined;
  if (opts?.applySectionBox && opts.activeView) {
    sectionBoxPatch = sectionBoxForBimView(model, opts.activeView, drawingBounds3d(drawing));
    appliedSectionBox = true;
  }

  updateLightingState({
    sceneLights: nextLights,
    ...(sectionBoxPatch ? { sectionBox: sectionBoxPatch } : {}),
    ...(opts?.applyInteriorRig
      ? {
          pbrEnabled: true,
          shadowsEnabled: true,
          iblEnabled: true,
          exposure: 1.12,
        }
      : {}),
  });

  return { lightCount: generated.length, appliedSectionBox };
}
