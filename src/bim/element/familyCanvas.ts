/**
 * Pure `.amfam` BIM Family Canvas lift / capture / from-selection engine.
 *
 * Bridges `CustomFamilyDef` JSON definitions with an ordinary isolated `Drawing`
 * tab (just like `BEDIT` does for CAD blocks) so designers can draw 2D plan symbols,
 * place/sketch 3D solids, position MEP connectors, and convert any 3D/2D selection
 * into a reusable `.amfam` family — with zero React imports (ADR B2).
 */

import type { Point } from "../../engine/geometry/vec";
import { Drawing } from "../../engine/scene/drawing";
import { makeLayer } from "../../engine/scene/layer";
import {
  DEFAULT_APPEARANCE,
  entityBounds,
  makeCircle,
  makeLine,
  makePolyline,
  type Entity,
  type SolidEntity,
} from "../../engine/scene/entity";
import { toLocal } from "../../engine/scene/solid";
import type { FamilyDiscipline } from "./family";
import {
  FAMILY_CONNECTOR_KINDS,
  type CustomFamilyDef,
  type CustomFamilyTypeVariant,
  type FamilyConnectorDef,
  type FamilyConnectorKind,
  type FamilySolidPrimitive,
  type FamilySymbolicPrimitive,
} from "./customFamily";

export const FAMILY_LAYER_REF = "REF-PLANES";
export const FAMILY_LAYER_2D = "2D-SYMBOLIC";
export const FAMILY_LAYER_3D = "3D-SOLIDS";
export const FAMILY_LAYER_CONNECTORS = "CONNECTORS";

export const CONNECTOR_COLOR_BY_KIND: Record<FamilyConnectorKind, string> = {
  plumbing: "#2563eb",
  electrical: "#f59e0b",
  duct: "#0284c7",
  generic: "#22c55e",
};

export interface CustomFamilyMeta {
  readonly id: string;
  readonly name: string;
  readonly discipline: FamilyDiscipline;
  readonly ifcClass?: string;
  readonly specCode?: string;
  readonly elevationOffsetMm?: number;
  readonly fallbackWidthMm?: number;
  readonly fallbackDepthMm?: number;
  readonly fallbackHeightMm?: number;
  readonly types?: readonly CustomFamilyTypeVariant[];
  readonly formulas?: Readonly<Record<string, string>>;
}

function ensureLayer(
  drawing: Drawing,
  name: string,
  color: string,
  linetype = "Continuous",
): string {
  const existing = drawing.layers().find((l) => l.name.toUpperCase() === name.toUpperCase());
  if (existing) return existing.id;
  const layer = makeLayer(name, color);
  layer.linetype = linetype;
  drawing.addLayer(layer);
  return layer.id;
}

function parseConnectorKind(ent: Entity): FamilyConnectorKind {
  if (ent.id.startsWith("conn:")) {
    const seg = ent.id.split(":")[1];
    if (seg && (FAMILY_CONNECTOR_KINDS as readonly string[]).includes(seg)) {
      return seg as FamilyConnectorKind;
    }
  }
  const color = typeof ent.color === "string" ? ent.color.toLowerCase() : "";
  for (const kind of FAMILY_CONNECTOR_KINDS) {
    if (CONNECTOR_COLOR_BY_KIND[kind].toLowerCase() === color) return kind;
  }
  return "generic";
}

function localToWorld(at: Point, rotation: number, p: Point): Point {
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  return {
    x: at.x + p.x * c - p.y * s,
    y: at.y + p.x * s + p.y * c,
  };
}

function isAxisAlignedRect(verts: readonly { x: number; y: number; bulge: number }[], closed: boolean): {
  x: number;
  y: number;
  width: number;
  depth: number;
} | null {
  if (!closed || verts.length !== 4) return null;
  if (verts.some((v) => Math.abs(v.bulge) > 1e-6)) return null;
  const xs = verts.map((v) => v.x);
  const ys = verts.map((v) => v.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = maxX - minX;
  const d = maxY - minY;
  if (w < 1e-3 || d < 1e-3) return null;
  const eps = 1e-3;
  const ok = verts.every(
    (v) =>
      (Math.abs(v.x - minX) <= eps || Math.abs(v.x - maxX) <= eps) &&
      (Math.abs(v.y - minY) <= eps || Math.abs(v.y - maxY) <= eps),
  );
  return ok ? { x: minX, y: minY, width: w, depth: d } : null;
}

/**
 * Populate an isolated `Drawing` tab with editable reference planes, 2D symbolic
 * entities, 3D parametric solids, and MEP connector markers for a `CustomFamilyDef`.
 */
export function liftFamilyToDrawing(def: CustomFamilyDef, editDrawing: Drawing): void {
  const refId = ensureLayer(editDrawing, FAMILY_LAYER_REF, "#64748b", "DASHED");
  const symId = ensureLayer(editDrawing, FAMILY_LAYER_2D, "#38bdf8", "Continuous");
  const solId = ensureLayer(editDrawing, FAMILY_LAYER_3D, "#f59e0b", "Continuous");
  const connId = ensureLayer(editDrawing, FAMILY_LAYER_CONNECTORS, "#22c55e", "DASHED");

  const span = Math.max(400, Math.max(def.widthMm, def.depthMm) * 0.75);
  editDrawing.modelSpace().put({
    ...makeLine("ref:x", { x: -span, y: 0 }, { x: span, y: 0 }, refId),
    linetype: "DASHED",
  } as Entity);
  editDrawing.modelSpace().put({
    ...makeLine("ref:y", { x: 0, y: -span }, { x: 0, y: span }, refId),
    linetype: "DASHED",
  } as Entity);
  const hw = def.widthMm / 2;
  const hd = def.depthMm / 2;
  editDrawing.modelSpace().put({
    ...makePolyline(
      "ref:footprint",
      [
        { x: -hw, y: -hd, bulge: 0 },
        { x: hw, y: -hd, bulge: 0 },
        { x: hw, y: hd, bulge: 0 },
        { x: -hw, y: hd, bulge: 0 },
      ],
      true,
      refId,
    ),
    linetype: "DASHED",
  } as Entity);

  def.symbolic2D.forEach((prim, idx) => {
    const id = `sym:${idx}`;
    if (prim.kind === "line") {
      editDrawing.modelSpace().put(
        makeLine(id, { x: prim.x1, y: prim.y1 }, { x: prim.x2, y: prim.y2 }, symId),
      );
    } else if (prim.kind === "rect") {
      editDrawing.modelSpace().put(
        makePolyline(
          id,
          [
            { x: prim.x, y: prim.y, bulge: 0 },
            { x: prim.x + prim.width, y: prim.y, bulge: 0 },
            { x: prim.x + prim.width, y: prim.y + prim.depth, bulge: 0 },
            { x: prim.x, y: prim.y + prim.depth, bulge: 0 },
          ],
          true,
          symId,
        ),
      );
    } else if (prim.kind === "circle") {
      editDrawing.modelSpace().put(
        makeCircle(id, { x: prim.cx, y: prim.cy }, prim.radius, symId),
      );
    }
  });

  def.solids3D.forEach((prim, idx) => {
    const id = `sol:${idx}`;
    if (prim.kind === "box") {
      const solid: SolidEntity = {
        id,
        type: "solid",
        layerId: solId,
        ...DEFAULT_APPEARANCE,
        at: { x: prim.x + prim.width / 2, y: prim.y + prim.depth / 2 },
        rotation: 0,
        elevation: prim.z,
        primitive: {
          kind: "box",
          length: prim.width,
          width: prim.depth,
          height: prim.height,
        },
      };
      editDrawing.modelSpace().put(solid);
    } else if (prim.kind === "cylinder") {
      const solid: SolidEntity = {
        id,
        type: "solid",
        layerId: solId,
        ...DEFAULT_APPEARANCE,
        at: { x: prim.cx, y: prim.cy },
        rotation: 0,
        elevation: prim.z,
        primitive: {
          kind: "cylinder",
          radius: prim.radius,
          height: prim.height,
        },
      };
      editDrawing.modelSpace().put(solid);
    } else if (prim.kind === "extrusion" && prim.loop.length >= 3) {
      const origin = prim.loop[0]!;
      const solid: SolidEntity = {
        id,
        type: "solid",
        layerId: solId,
        ...DEFAULT_APPEARANCE,
        at: { x: origin.x, y: origin.y },
        rotation: 0,
        elevation: prim.z,
        primitive: {
          kind: "extrusion",
          profileId: `prof:${idx}`,
          loop: toLocal(origin, 0, prim.loop),
          height: prim.height,
        },
      };
      editDrawing.modelSpace().put(solid);
    }
  });

  for (const conn of def.connectors ?? []) {
    const radius = Math.max(10, (conn.diameterMm ?? 50) / 2);
    editDrawing.modelSpace().put({
      ...makeCircle(`conn:${conn.kind}:${conn.id}`, { x: conn.x, y: conn.y }, radius, connId),
      color: CONNECTOR_COLOR_BY_KIND[conn.kind],
      linetype: "DASHED",
      elevation: conn.z,
    } as Entity);
  }

  editDrawing.setActiveLayer(solId);
}

function updateBounds(
  b: { minX: number; minY: number; maxX: number; maxY: number; minZ: number; maxZ: number },
  x: number,
  y: number,
  z = 0,
): void {
  if (x < b.minX) b.minX = x;
  if (x > b.maxX) b.maxX = x;
  if (y < b.minY) b.minY = y;
  if (y > b.maxY) b.maxY = y;
  if (z < b.minZ) b.minZ = z;
  if (z > b.maxZ) b.maxZ = z;
}

/**
 * Capture a `CustomFamilyDef` back out of an edited `Drawing` tab.
 * Ignores `REF-PLANES`, preserves exact `box`/`cylinder`/`extrusion` solids,
 * captures `CONNECTORS`, and optionally centers XY at origin with Z base at 0.
 */
export function captureFamilyFromDrawing(
  editDrawing: Drawing,
  meta: CustomFamilyMeta,
  opts?: { readonly centerOrigin?: boolean; readonly defaultExtrudeHeightMm?: number },
): CustomFamilyDef {
  const layerNames = new Map<string, string>();
  for (const l of editDrawing.layers()) layerNames.set(l.id, l.name.toUpperCase());

  const symbolic2D: FamilySymbolicPrimitive[] = [];
  const solids3D: FamilySolidPrimitive[] = [];
  const connectors: FamilyConnectorDef[] = [];
  const defaultH = Math.max(20, opts?.defaultExtrudeHeightMm ?? meta.fallbackHeightMm ?? 800);

  const allEnts = [...editDrawing.modelSpace().all()];
  const hasExplicitSolids = allEnts.some((e) => {
    const ln = layerNames.get(e.layerId) ?? "";
    return ln !== FAMILY_LAYER_REF && e.type === "solid";
  });

  let connIdx = 0;
  for (const ent of allEnts) {
    const ln = layerNames.get(ent.layerId) ?? "";
    if (ln === FAMILY_LAYER_REF) continue;

    if (ln === FAMILY_LAYER_CONNECTORS) {
      if (ent.type === "circle") {
        connIdx += 1;
        const kind = parseConnectorKind(ent);
        const z = typeof ent.elevation === "number" && Number.isFinite(ent.elevation) ? ent.elevation : 0;
        const rawId = ent.id.startsWith("conn:") ? ent.id.split(":").slice(2).join(":") : "";
        connectors.push({
          id: rawId || `c${connIdx}`,
          kind,
          x: ent.center.x,
          y: ent.center.y,
          z,
          diameterMm: Math.max(10, Math.round(ent.radius * 2)),
        });
      } else if (ent.type === "point") {
        connIdx += 1;
        const kind = parseConnectorKind(ent);
        connectors.push({
          id: `c${connIdx}`,
          kind,
          x: ent.at.x,
          y: ent.at.y,
          z: 0,
          diameterMm: 50,
        });
      }
      continue;
    }

    if (ent.type === "solid") {
      const z = typeof ent.elevation === "number" && Number.isFinite(ent.elevation) ? ent.elevation : 0;
      const p = ent.primitive;
      if (p.kind === "box") {
        solids3D.push({
          kind: "box",
          x: ent.at.x - p.length / 2,
          y: ent.at.y - p.width / 2,
          z,
          width: Math.max(1, p.length),
          depth: Math.max(1, p.width),
          height: Math.max(1, p.height),
        });
      } else if (p.kind === "cylinder") {
        solids3D.push({
          kind: "cylinder",
          cx: ent.at.x,
          cy: ent.at.y,
          z,
          radius: Math.max(1, p.radius),
          height: Math.max(1, p.height),
        });
      } else if (p.kind === "extrusion" && p.loop.length >= 3) {
        solids3D.push({
          kind: "extrusion",
          z,
          height: Math.max(1, p.height),
          loop: p.loop.map((pt) => localToWorld(ent.at, ent.rotation, pt)),
        });
      } else {
        const b = entityBounds(ent);
        if (b && b.maxX > b.minX && b.maxY > b.minY) {
          const h = "height" in p && typeof p.height === "number" && p.height > 0 ? p.height : defaultH;
          solids3D.push({
            kind: "box",
            x: b.minX,
            y: b.minY,
            z,
            width: b.maxX - b.minX,
            depth: b.maxY - b.minY,
            height: h,
          });
        }
      }
      continue;
    }

    if (ent.type === "line") {
      symbolic2D.push({ kind: "line", x1: ent.a.x, y1: ent.a.y, x2: ent.b.x, y2: ent.b.y });
    } else if (ent.type === "circle") {
      symbolic2D.push({ kind: "circle", cx: ent.center.x, cy: ent.center.y, radius: ent.radius });
      if ((ln === FAMILY_LAYER_3D || !hasExplicitSolids) && ent.radius > 1) {
        solids3D.push({
          kind: "cylinder",
          cx: ent.center.x,
          cy: ent.center.y,
          z: typeof ent.elevation === "number" ? ent.elevation : 0,
          radius: ent.radius,
          height: defaultH,
        });
      }
    } else if (ent.type === "polyline" && ent.vertices.length >= 2) {
      const rect = isAxisAlignedRect(ent.vertices, ent.closed);
      if (rect) {
        symbolic2D.push({ kind: "rect", x: rect.x, y: rect.y, width: rect.width, depth: rect.depth });
        if (ln === FAMILY_LAYER_3D || !hasExplicitSolids) {
          solids3D.push({
            kind: "box",
            x: rect.x,
            y: rect.y,
            z: typeof ent.elevation === "number" ? ent.elevation : 0,
            width: rect.width,
            depth: rect.depth,
            height: defaultH,
          });
        }
      } else {
        const spans = ent.closed ? ent.vertices.length : ent.vertices.length - 1;
        for (let i = 0; i < spans; i++) {
          const a = ent.vertices[i]!;
          const b = ent.vertices[(i + 1) % ent.vertices.length]!;
          symbolic2D.push({ kind: "line", x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        }
        if (ent.closed && ent.vertices.length >= 3 && (ln === FAMILY_LAYER_3D || !hasExplicitSolids)) {
          solids3D.push({
            kind: "extrusion",
            z: typeof ent.elevation === "number" ? ent.elevation : 0,
            height: defaultH,
            loop: ent.vertices.map((v) => ({ x: v.x, y: v.y })),
          });
        }
      }
    } else if (ent.type === "arc") {
      const steps = 12;
      let sweep = ent.endAngle - ent.startAngle;
      if (sweep <= 0) sweep += Math.PI * 2;
      for (let i = 0; i < steps; i++) {
        const a0 = ent.startAngle + (sweep * i) / steps;
        const a1 = ent.startAngle + (sweep * (i + 1)) / steps;
        symbolic2D.push({
          kind: "line",
          x1: ent.center.x + ent.radius * Math.cos(a0),
          y1: ent.center.y + ent.radius * Math.sin(a0),
          x2: ent.center.x + ent.radius * Math.cos(a1),
          y2: ent.center.y + ent.radius * Math.sin(a1),
        });
      }
    }
  }

  // Compute overall bounds
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const s of solids3D) {
    if (s.kind === "box") {
      updateBounds(b, s.x, s.y, s.z);
      updateBounds(b, s.x + s.width, s.y + s.depth, s.z + s.height);
    } else if (s.kind === "cylinder") {
      updateBounds(b, s.cx - s.radius, s.cy - s.radius, s.z);
      updateBounds(b, s.cx + s.radius, s.cy + s.radius, s.z + s.height);
    } else if (s.kind === "extrusion") {
      for (const p of s.loop) {
        updateBounds(b, p.x, p.y, s.z);
        updateBounds(b, p.x, p.y, s.z + s.height);
      }
    }
  }
  for (const sym of symbolic2D) {
    if (sym.kind === "line") {
      updateBounds(b, sym.x1, sym.y1, 0);
      updateBounds(b, sym.x2, sym.y2, 0);
    } else if (sym.kind === "rect") {
      updateBounds(b, sym.x, sym.y, 0);
      updateBounds(b, sym.x + sym.width, sym.y + sym.depth, 0);
    } else if (sym.kind === "circle") {
      updateBounds(b, sym.cx - sym.radius, sym.cy - sym.radius, 0);
      updateBounds(b, sym.cx + sym.radius, sym.cy + sym.radius, 0);
    }
  }

  const hasBounds = Number.isFinite(b.minX) && Number.isFinite(b.maxX);
  const shiftX = opts?.centerOrigin && hasBounds ? -(b.minX + b.maxX) / 2 : 0;
  const shiftY = opts?.centerOrigin && hasBounds ? -(b.minY + b.maxY) / 2 : 0;
  const shiftZ = opts?.centerOrigin && Number.isFinite(b.minZ) ? -b.minZ : 0;

  const finalSolids: FamilySolidPrimitive[] = solids3D.map((s) => {
    if (s.kind === "box") {
      return { ...s, x: s.x + shiftX, y: s.y + shiftY, z: s.z + shiftZ };
    }
    if (s.kind === "cylinder") {
      return { ...s, cx: s.cx + shiftX, cy: s.cy + shiftY, z: s.z + shiftZ };
    }
    return {
      ...s,
      z: s.z + shiftZ,
      loop: s.loop.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY })),
    };
  });

  const finalSym: FamilySymbolicPrimitive[] = symbolic2D.map((s) => {
    if (s.kind === "line") {
      return { ...s, x1: s.x1 + shiftX, y1: s.y1 + shiftY, x2: s.x2 + shiftX, y2: s.y2 + shiftY };
    }
    if (s.kind === "rect") {
      return { ...s, x: s.x + shiftX, y: s.y + shiftY };
    }
    return { ...s, cx: s.cx + shiftX, cy: s.cy + shiftY };
  });

  const finalConns: FamilyConnectorDef[] = connectors.map((c) => ({
    ...c,
    x: c.x + shiftX,
    y: c.y + shiftY,
    z: c.z + shiftZ,
  }));

  const widthMm = hasBounds ? Math.max(20, Math.round(b.maxX - b.minX)) : Math.max(20, meta.fallbackWidthMm ?? 900);
  const depthMm = hasBounds ? Math.max(20, Math.round(b.maxY - b.minY)) : Math.max(20, meta.fallbackDepthMm ?? 600);
  const heightMm = Number.isFinite(b.maxZ) && Number.isFinite(b.minZ) && b.maxZ > b.minZ
    ? Math.max(20, Math.round(b.maxZ - b.minZ))
    : Math.max(20, meta.fallbackHeightMm ?? 800);

  if (finalSolids.length === 0) {
    finalSolids.push({
      kind: "box",
      x: -widthMm / 2,
      y: -depthMm / 2,
      z: 0,
      width: widthMm,
      depth: depthMm,
      height: heightMm,
    });
  }
  if (finalSym.length === 0) {
    finalSym.push({
      kind: "rect",
      x: -widthMm / 2,
      y: -depthMm / 2,
      width: widthMm,
      depth: depthMm,
    });
  }

  return {
    id: meta.id.trim() || `amfam-${Date.now()}`,
    name: meta.name.trim() || meta.id,
    discipline: meta.discipline,
    widthMm,
    depthMm,
    heightMm,
    elevationOffsetMm: meta.elevationOffsetMm ?? 0,
    ...(meta.ifcClass?.trim() ? { ifcClass: meta.ifcClass.trim() } : {}),
    ...(meta.specCode?.trim() ? { specCode: meta.specCode.trim() } : {}),
    symbolic2D: finalSym,
    solids3D: finalSolids,
    ...(finalConns.length > 0 ? { connectors: finalConns } : {}),
    ...(meta.types && meta.types.length > 0 ? { types: meta.types } : {}),
    ...(meta.formulas && Object.keys(meta.formulas).length > 0 ? { formulas: { ...meta.formulas } } : {}),
  };
}

/**
 * Build a centered, ground-aligned `CustomFamilyDef` directly from any selection
 * of 2D/3D entities (in either a BIM model or a standalone CAD drawing).
 */
export function buildFamilyFromEntities(
  entities: readonly Entity[],
  meta: Omit<CustomFamilyMeta, "fallbackWidthMm" | "fallbackDepthMm" | "fallbackHeightMm"> & {
    readonly defaultExtrudeHeightMm?: number;
  },
): CustomFamilyDef | null {
  if (entities.length === 0) return null;
  const tmp = new Drawing("tmp-amfam", meta.name);
  const symId = ensureLayer(tmp, FAMILY_LAYER_2D, "#38bdf8", "Continuous");
  const solId = ensureLayer(tmp, FAMILY_LAYER_3D, "#f59e0b", "Continuous");
  for (const ent of entities) {
    const targetLayer = ent.type === "solid" ? solId : symId;
    tmp.modelSpace().put({ ...ent, layerId: targetLayer } as Entity);
  }
  return captureFamilyFromDrawing(tmp, meta, {
    centerOrigin: true,
    defaultExtrudeHeightMm: meta.defaultExtrudeHeightMm ?? 800,
  });
}
