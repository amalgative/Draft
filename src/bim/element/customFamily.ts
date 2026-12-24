/**
 * User-authored parametric BIM families (`.amfam` JSON format, BIM 3.0 Phase C).
 *
 * Allows teams to author, serialize, import, export, and instantiate custom
 * components with 2D symbolic lines, 3D parametric primitives (box, cylinder,
 * extrusion), optional MEP/coordination connectors, and IFC class metadata.
 */

import type { Point } from "../../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  type Entity,
  type SolidEntity,
} from "../../engine/scene/entity";
import { toLocal } from "../../engine/scene/solid";
import { FAMILY_DISCIPLINES, type FamilyDiscipline } from "./family";

export const AMFAM_FORMAT = "amalgative-family";
export const AMFAM_SCHEMA_VERSION = 1;

export type FamilySymbolicPrimitive =
  | {
      readonly kind: "line";
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  | {
      readonly kind: "rect";
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly depth: number;
    }
  | {
      readonly kind: "circle";
      readonly cx: number;
      readonly cy: number;
      readonly radius: number;
    };

export type FamilySolidPrimitive =
  | {
      readonly kind: "box";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly width: number;
      readonly depth: number;
      readonly height: number;
    }
  | {
      readonly kind: "cylinder";
      readonly cx: number;
      readonly cy: number;
      readonly z: number;
      readonly radius: number;
      readonly height: number;
    }
  | {
      readonly kind: "extrusion";
      readonly z: number;
      readonly height: number;
      readonly loop: readonly Point[];
    };

export const FAMILY_CONNECTOR_KINDS = [
  "plumbing",
  "electrical",
  "duct",
  "generic",
] as const;
export type FamilyConnectorKind = (typeof FAMILY_CONNECTOR_KINDS)[number];

export interface FamilyConnectorDef {
  readonly id: string;
  readonly kind: FamilyConnectorKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly diameterMm?: number;
}

export interface CustomFamilyTypeVariant {
  readonly id: string;
  readonly name: string;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly elevationOffsetMm?: number;
  readonly specCode?: string;
}

export interface CustomFamilyDef {
  readonly id: string;
  readonly name: string;
  readonly discipline: FamilyDiscipline;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
  readonly elevationOffsetMm: number;
  readonly ifcClass?: string;
  readonly specCode?: string;
  readonly symbolic2D: readonly FamilySymbolicPrimitive[];
  readonly solids3D: readonly FamilySolidPrimitive[];
  readonly connectors?: readonly FamilyConnectorDef[];
  readonly types?: readonly CustomFamilyTypeVariant[];
  readonly formulas?: Readonly<Record<string, string>>;
}

/** Scale a custom family definition's 2D symbols, 3D solids, and connectors to a named type variant. */
export function scaleCustomFamilyToVariant(
  def: CustomFamilyDef,
  variant: CustomFamilyTypeVariant,
): CustomFamilyDef {
  const sx = def.widthMm > 0 ? variant.widthMm / def.widthMm : 1;
  const sy = def.depthMm > 0 ? variant.depthMm / def.depthMm : 1;
  const sz = def.heightMm > 0 ? variant.heightMm / def.heightMm : 1;
  const sr = (sx + sy) / 2;
  return {
    ...def,
    widthMm: variant.widthMm,
    depthMm: variant.depthMm,
    heightMm: variant.heightMm,
    elevationOffsetMm: variant.elevationOffsetMm ?? def.elevationOffsetMm,
    ...(variant.specCode ? { specCode: variant.specCode } : {}),
    symbolic2D: def.symbolic2D.map((p) => {
      if (p.kind === "line") return { kind: "line", x1: p.x1 * sx, y1: p.y1 * sy, x2: p.x2 * sx, y2: p.y2 * sy };
      if (p.kind === "rect") return { kind: "rect", x: p.x * sx, y: p.y * sy, width: p.width * sx, depth: p.depth * sy };
      return { kind: "circle", cx: p.cx * sx, cy: p.cy * sy, radius: p.radius * sr };
    }),
    solids3D: def.solids3D.map((s) => {
      if (s.kind === "box") {
        return { kind: "box", x: s.x * sx, y: s.y * sy, z: s.z * sz, width: s.width * sx, depth: s.depth * sy, height: s.height * sz };
      }
      if (s.kind === "cylinder") {
        return { kind: "cylinder", cx: s.cx * sx, cy: s.cy * sy, z: s.z * sz, radius: s.radius * sr, height: s.height * sz };
      }
      return { kind: "extrusion", z: s.z * sz, height: s.height * sz, loop: s.loop.map((pt) => ({ x: pt.x * sx, y: pt.y * sy })) };
    }),
    ...(def.connectors
      ? {
          connectors: def.connectors.map((c) => ({
            ...c,
            x: c.x * sx,
            y: c.y * sy,
            z: c.z * sz,
          })),
        }
      : {}),
  };
}

export function createDefaultCustomFamily(
  id: string,
  name: string,
  discipline: FamilyDiscipline,
  widthMm: number,
  depthMm: number,
  heightMm: number,
  ifcClass?: string,
): CustomFamilyDef {
  const w = Math.max(20, widthMm);
  const d = Math.max(20, depthMm);
  const h = Math.max(20, heightMm);
  const hw = w / 2;
  const hd = d / 2;
  return {
    id,
    name: name.trim() || id,
    discipline,
    widthMm: w,
    depthMm: d,
    heightMm: h,
    elevationOffsetMm: 0,
    ...(ifcClass && ifcClass.trim() ? { ifcClass: ifcClass.trim() } : {}),
    symbolic2D: [
      { kind: "rect", x: -hw, y: -hd, width: w, depth: d },
      { kind: "line", x1: -hw, y1: -hd, x2: hw, y2: hd },
      { kind: "line", x1: -hw, y1: hd, x2: hw, y2: -hd },
    ],
    solids3D: [
      { kind: "box", x: -hw, y: -hd, z: 0, width: w, depth: d, height: h },
    ],
  };
}

export function serializeAmfam(families: readonly CustomFamilyDef[]): string {
  return JSON.stringify(
    {
      format: AMFAM_FORMAT,
      version: AMFAM_SCHEMA_VERSION,
      families,
    },
    null,
    2,
  );
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isPosNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}

function parseSymbolic(raw: unknown): FamilySymbolicPrimitive | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.kind === "line" && isFiniteNum(o.x1) && isFiniteNum(o.y1) && isFiniteNum(o.x2) && isFiniteNum(o.y2)) {
    return { kind: "line", x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2 };
  }
  if (o.kind === "rect" && isFiniteNum(o.x) && isFiniteNum(o.y) && isPosNum(o.width) && isPosNum(o.depth)) {
    return { kind: "rect", x: o.x, y: o.y, width: o.width, depth: o.depth };
  }
  if (o.kind === "circle" && isFiniteNum(o.cx) && isFiniteNum(o.cy) && isPosNum(o.radius)) {
    return { kind: "circle", cx: o.cx, cy: o.cy, radius: o.radius };
  }
  return null;
}

function parseSolid(raw: unknown): FamilySolidPrimitive | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (
    o.kind === "box" &&
    isFiniteNum(o.x) && isFiniteNum(o.y) && isFiniteNum(o.z) &&
    isPosNum(o.width) && isPosNum(o.depth) && isPosNum(o.height)
  ) {
    return { kind: "box", x: o.x, y: o.y, z: o.z, width: o.width, depth: o.depth, height: o.height };
  }
  if (
    o.kind === "cylinder" &&
    isFiniteNum(o.cx) && isFiniteNum(o.cy) && isFiniteNum(o.z) &&
    isPosNum(o.radius) && isPosNum(o.height)
  ) {
    return { kind: "cylinder", cx: o.cx, cy: o.cy, z: o.z, radius: o.radius, height: o.height };
  }
  if (o.kind === "extrusion" && isFiniteNum(o.z) && isPosNum(o.height) && Array.isArray(o.loop)) {
    const loop: Point[] = [];
    for (const p of o.loop) {
      const pt = p as Partial<Point>;
      if (isFiniteNum(pt?.x) && isFiniteNum(pt?.y)) loop.push({ x: pt.x, y: pt.y });
    }
    if (loop.length >= 3) {
      return { kind: "extrusion", z: o.z, height: o.height, loop };
    }
  }
  return null;
}

function parseConnector(raw: unknown): FamilyConnectorDef | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.id !== "string" || !o.id.trim() ||
    typeof o.kind !== "string" || !(FAMILY_CONNECTOR_KINDS as readonly string[]).includes(o.kind) ||
    !isFiniteNum(o.x) || !isFiniteNum(o.y) || !isFiniteNum(o.z)
  ) {
    return null;
  }
  return {
    id: o.id.trim(),
    kind: o.kind as FamilyConnectorKind,
    x: o.x,
    y: o.y,
    z: o.z,
    ...(isPosNum(o.diameterMm) ? { diameterMm: o.diameterMm } : {}),
  };
}

function parseOneFamily(raw: unknown): CustomFamilyDef | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.id !== "string" || !o.id.trim() ||
    typeof o.name !== "string" || !o.name.trim() ||
    typeof o.discipline !== "string" || !(FAMILY_DISCIPLINES as readonly string[]).includes(o.discipline) ||
    !isPosNum(o.widthMm) || !isPosNum(o.depthMm) || !isPosNum(o.heightMm)
  ) {
    return null;
  }
  const symbolic2D: FamilySymbolicPrimitive[] = [];
  if (Array.isArray(o.symbolic2D)) {
    for (const s of o.symbolic2D) {
      const parsed = parseSymbolic(s);
      if (parsed) symbolic2D.push(parsed);
    }
  }
  const solids3D: FamilySolidPrimitive[] = [];
  if (Array.isArray(o.solids3D)) {
    for (const s of o.solids3D) {
      const parsed = parseSolid(s);
      if (parsed) solids3D.push(parsed);
    }
  }
  const connectors: FamilyConnectorDef[] = [];
  if (Array.isArray(o.connectors)) {
    for (const c of o.connectors) {
      const parsed = parseConnector(c);
      if (parsed) connectors.push(parsed);
    }
  }
  const types: CustomFamilyTypeVariant[] = [];
  if (Array.isArray(o.types)) {
    for (const item of o.types) {
      if (!item || typeof item !== "object") continue;
      const to = item as Record<string, unknown>;
      if (
        typeof to.id === "string" && to.id.trim() &&
        typeof to.name === "string" && to.name.trim() &&
        isPosNum(to.widthMm) && isPosNum(to.depthMm) && isPosNum(to.heightMm)
      ) {
        types.push({
          id: to.id.trim(),
          name: to.name.trim(),
          widthMm: to.widthMm,
          depthMm: to.depthMm,
          heightMm: to.heightMm,
          ...(isFiniteNum(to.elevationOffsetMm) ? { elevationOffsetMm: to.elevationOffsetMm } : {}),
          ...(typeof to.specCode === "string" && to.specCode.trim() ? { specCode: to.specCode.trim() } : {}),
        });
      }
    }
  }
  const formulas: Record<string, string> = {};
  if (o.formulas && typeof o.formulas === "object" && !Array.isArray(o.formulas)) {
    for (const [k, v] of Object.entries(o.formulas as Record<string, unknown>)) {
      if (k.trim() && typeof v === "string" && v.trim()) {
        formulas[k.trim()] = v.trim();
      }
    }
  }
  return {
    id: o.id.trim(),
    name: o.name.trim(),
    discipline: o.discipline as FamilyDiscipline,
    widthMm: o.widthMm,
    depthMm: o.depthMm,
    heightMm: o.heightMm,
    elevationOffsetMm: isFiniteNum(o.elevationOffsetMm) ? o.elevationOffsetMm : 0,
    ...(typeof o.ifcClass === "string" && o.ifcClass.trim() ? { ifcClass: o.ifcClass.trim() } : {}),
    ...(typeof o.specCode === "string" && o.specCode.trim() ? { specCode: o.specCode.trim() } : {}),
    symbolic2D,
    solids3D,
    ...(connectors.length > 0 ? { connectors } : {}),
    ...(types.length > 0 ? { types } : {}),
    ...(Object.keys(formulas).length > 0 ? { formulas } : {}),
  };
}

export function parseAmfam(
  raw: string,
): { ok: true; families: CustomFamilyDef[] } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid_json" };
  }
  if (!json || typeof json !== "object") {
    return { ok: false, error: "invalid_payload" };
  }
  const obj = json as Record<string, unknown>;
  if (Array.isArray(obj.families)) {
    if (obj.format !== undefined && obj.format !== AMFAM_FORMAT) {
      return { ok: false, error: "invalid_format" };
    }
    const families: CustomFamilyDef[] = [];
    for (const item of obj.families) {
      const parsed = parseOneFamily(item);
      if (parsed) families.push(parsed);
    }
    if (families.length === 0) return { ok: false, error: "no_valid_families" };
    return { ok: true, families };
  }
  const single = parseOneFamily(json);
  if (!single) return { ok: false, error: "invalid_family" };
  return { ok: true, families: [single] };
}

/**
 * Emit scaled, rotated 2D symbolic lines, 3D solid primitives, and connector markers
 * for a placed custom `.amfam` component, all tagged with `generatedBy: key`.
 */
export function emitCustomFamilyEntities(
  def: CustomFamilyDef,
  elementId: string,
  key: string,
  at: Point,
  rad: number,
  z0: number,
  width: number,
  depth: number,
  height: number,
): Entity[] {
  const sx = def.widthMm > 0 ? width / def.widthMm : 1;
  const sy = def.depthMm > 0 ? depth / def.depthMm : 1;
  const sz = def.heightMm > 0 ? height / def.heightMm : 1;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const xf = (lx: number, ly: number): Point => {
    const px = lx * sx;
    const py = ly * sy;
    return { x: at.x + px * c - py * s, y: at.y + px * s + py * c };
  };
  const layer = "0";
  const out: Entity[] = [];

  def.symbolic2D.forEach((prim, idx) => {
    const idBase = `${elementId}:sym${idx}`;
    if (prim.kind === "line") {
      out.push({
        ...makeLine(idBase, xf(prim.x1, prim.y1), xf(prim.x2, prim.y2), layer),
        generatedBy: key,
      } as Entity);
    } else if (prim.kind === "rect") {
      const p0 = xf(prim.x, prim.y);
      const p1 = xf(prim.x + prim.width, prim.y);
      const p2 = xf(prim.x + prim.width, prim.y + prim.depth);
      const p3 = xf(prim.x, prim.y + prim.depth);
      out.push({ ...makeLine(`${idBase}:0`, p0, p1, layer), generatedBy: key } as Entity);
      out.push({ ...makeLine(`${idBase}:1`, p1, p2, layer), generatedBy: key } as Entity);
      out.push({ ...makeLine(`${idBase}:2`, p2, p3, layer), generatedBy: key } as Entity);
      out.push({ ...makeLine(`${idBase}:3`, p3, p0, layer), generatedBy: key } as Entity);
    } else if (prim.kind === "circle") {
      const r = prim.radius * ((sx + sy) / 2);
      out.push({
        ...makeCircle(idBase, xf(prim.cx, prim.cy), r, layer),
        generatedBy: key,
      } as Entity);
    }
  });

  def.solids3D.forEach((prim, idx) => {
    const id = `${elementId}:s${idx}`;
    if (prim.kind === "box") {
      const loop = [
        xf(prim.x, prim.y),
        xf(prim.x + prim.width, prim.y),
        xf(prim.x + prim.width, prim.y + prim.depth),
        xf(prim.x, prim.y + prim.depth),
      ];
      const origin = loop[0]!;
      const solid: SolidEntity = {
        id,
        type: "solid",
        layerId: layer,
        ...DEFAULT_APPEARANCE,
        at: { x: origin.x, y: origin.y },
        rotation: 0,
        elevation: z0 + prim.z * sz,
        primitive: {
          kind: "extrusion",
          profileId: key,
          loop: toLocal(origin, 0, loop),
          height: prim.height * sz,
        },
        generatedBy: key,
      };
      out.push(solid);
    } else if (prim.kind === "cylinder") {
      const center = xf(prim.cx, prim.cy);
      const r = prim.radius * ((sx + sy) / 2);
      const solid: SolidEntity = {
        id,
        type: "solid",
        layerId: layer,
        ...DEFAULT_APPEARANCE,
        at: center,
        rotation: 0,
        elevation: z0 + prim.z * sz,
        primitive: {
          kind: "cylinder",
          radius: r,
          height: prim.height * sz,
        },
        generatedBy: key,
      };
      out.push(solid);
    } else if (prim.kind === "extrusion" && prim.loop.length >= 3) {
      const worldLoop = prim.loop.map((p) => xf(p.x, p.y));
      const origin = worldLoop[0]!;
      const solid: SolidEntity = {
        id,
        type: "solid",
        layerId: layer,
        ...DEFAULT_APPEARANCE,
        at: { x: origin.x, y: origin.y },
        rotation: 0,
        elevation: z0 + prim.z * sz,
        primitive: {
          kind: "extrusion",
          profileId: key,
          loop: toLocal(origin, 0, worldLoop),
          height: prim.height * sz,
        },
        generatedBy: key,
      };
      out.push(solid);
    }
  });

  for (const conn of def.connectors ?? []) {
    const r = Math.max(15, ((conn.diameterMm ?? 50) / 2) * ((sx + sy) / 2));
    out.push({
      ...makeCircle(`${elementId}:conn:${conn.id}`, xf(conn.x, conn.y), r, layer),
      linetype: "DASHED",
      elevation: z0 + conn.z * sz,
      generatedBy: key,
    } as Entity);
  }

  return out;
}
