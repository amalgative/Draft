import {
  meshBoolean,
  tolerance,
  v3,
  type MeshBooleanOp as KernelBooleanOp,
  type SolidMesh,
  type Vec3,
} from "@amalgative/geometry-kernel";
import { t } from "../../i18n/t";
import type { Point3 } from "../geometry/plane";
import {
  DETACHED_PROFILE,
  cloneEntities,
  translateEntityInWorld,
} from "../geometry/transform";
import { pt, type Point } from "../geometry/vec";
import {
  DEFAULT_APPEARANCE,
  normalOf,
  solidFacesOf,
  type Entity,
  type SolidEntity,
} from "../scene/entity";
import {
  chamferFaceSet,
  chamferPlan,
  chamferSolidMesh,
  edgesOfChamferFace,
  type ChamferRefusal,
} from "../scene/chamfer";
import { filletSolidMesh, type FilletRefusal } from "../scene/fillet";
import { stackRefusal } from "../scene/loft";
import { profileBase, profileLoop } from "../scene/profile";
import { sectionOf } from "../scene/revolve";
import { toLocal, type MeshCache, type SweepParams } from "../scene/solid";
import { solidOnPlane, solidOnSourcePlane, sweepSectionOf } from "../scene/solidOnPlane";
import { pathOf, pathRefusal } from "../scene/sweep";
import type { Refusal } from "./nodeGraph";
import type { NodeType } from "./nodeTypes";
import { itemAt, matchLengths, value } from "./values";

const fail = (key: Refusal["key"], params?: Record<string, string>): { refusal: Refusal } => ({
  refusal: params ? { key, params } : { key },
});

const BOOL_TOL = (() => {
  const res = tolerance(1e-6, 1e-3);
  if (!res.ok) throw new Error("solidNodes: boolean tolerance invalid");
  return res.value;
})();

const BOOL_OPS: readonly KernelBooleanOp[] = ["union", "subtract", "intersect"];

const num = (name: string) => ({ name, kind: "number" as const });
const point = (name: string) => ({ name, kind: "point" as const });
const curve = (name: string) => ({ name, kind: "curve" as const });
const vec = (name: string) => ({ name, kind: "vector" as const });
const sol = (name: string) => ({ name, kind: "solid" as const });

type PtWithZ = Point & { z?: number };

const baseAt = (p: PtWithZ): { at: Point; elevation: number } => ({
  at: pt(p.x, p.y),
  elevation: typeof p.z === "number" && Number.isFinite(p.z) ? p.z : 0,
});

function toKernelMesh(faces: readonly Point3[][], origin: Point3): SolidMesh {
  const vertices: Vec3[] = [];
  const triangles: [number, number, number][] = [];
  const index = new Map<string, number>();
  const addVertex = (p: Point3): number => {
    const x = p.x - origin.x;
    const y = p.y - origin.y;
    const z = p.z - origin.z;
    const key = `${x},${y},${z}`;
    const hit = index.get(key);
    if (hit !== undefined) return hit;
    const id = vertices.length;
    vertices.push(v3(x, y, z));
    index.set(key, id);
    return id;
  };
  for (const f of faces) {
    if (f.length < 3) continue;
    const corners = f.map(addVertex);
    for (let i = 1; i + 1 < corners.length; i++) {
      triangles.push([corners[0], corners[i], corners[i + 1]]);
    }
  }
  return { vertices, triangles };
}

function toMeshCache(mesh: SolidMesh): MeshCache {
  const verts: number[] = [];
  for (const p of mesh.vertices) verts.push(p.x, p.y, p.z);
  const tris: number[] = [];
  for (const tri of mesh.triangles) tris.push(tri[0], tri[1], tri[2]);
  return { verts, tris };
}

function sayFilletRefusal(r: FilletRefusal): string {
  switch (r.key) {
    case "filletSolid.refuse.notPrimitive":
    case "filletSolid.refuse.unknownKind":
    case "filletSolid.refuse.hasNoEdge":
      return t(r.key, { kind: r.kind });
    case "filletSolid.refuse.radiusTooLarge":
      return t(r.key, { asked: r.asked, limit: r.limit });
    case "filletSolid.refuse.radiusDoesNotFit":
      return t(r.key, { asked: r.asked });
    default:
      return t(r.key);
  }
}

function sayChamferRefusal(r: ChamferRefusal): string {
  switch (r.key) {
    case "chamferSolid.refuse.notPrimitive":
    case "chamferSolid.refuse.unknownKind":
    case "chamferSolid.refuse.hasNoEdge":
      return t(r.key, { kind: r.kind });
    case "chamferSolid.refuse.tooLarge":
      return t(r.key, { dBase: r.dBase, dOther: r.dOther });
    default:
      return t(r.key);
  }
}

/**
 * Additional 3D solid nodes for `NodeGraph` (primitives, operations, booleans,
 * fillets, chamfers, transforms, and list collection) — all strictly synchronous
 * so `evaluateGraph` never leaves the undo boundary.
 */
export const SOLID_NODE_TYPES: readonly NodeType[] = [
  {
    type: "box",
    inputs: [point("at"), num("length"), num("width"), num("height")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId, layerId }) => {
      const a = inputs.at ?? value("point", []);
      const ls = inputs.length ?? value("number", []);
      const ws = inputs.width ?? value("number", []);
      const hs = inputs.height ?? value("number", []);
      const m = matchLengths([a, ls, ws, hs]);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const length = Number(itemAt(ls, i));
        const width = Number(itemAt(ws, i));
        const height = Number(itemAt(hs, i));
        if (!(length > 0 && width > 0 && height > 0)) continue;
        const { at, elevation } = baseAt(itemAt(a, i) as PtWithZ);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation,
          at,
          rotation: 0,
          primitive: { kind: "box", length, width, height },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "cylinder",
    inputs: [point("at"), num("radius"), num("height")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId, layerId }) => {
      const a = inputs.at ?? value("point", []);
      const rs = inputs.radius ?? value("number", []);
      const hs = inputs.height ?? value("number", []);
      const m = matchLengths([a, rs, hs]);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const radius = Number(itemAt(rs, i));
        const height = Number(itemAt(hs, i));
        if (!(radius > 0 && height > 0)) continue;
        const { at, elevation } = baseAt(itemAt(a, i) as PtWithZ);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation,
          at,
          rotation: 0,
          primitive: { kind: "cylinder", radius, height },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "cone",
    inputs: [point("at"), num("radius"), num("topRadius"), num("height")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId, layerId }) => {
      const a = inputs.at ?? value("point", []);
      const rs = inputs.radius ?? value("number", []);
      const trs = inputs.topRadius;
      const hs = inputs.height ?? value("number", []);
      const hasTop = Boolean(trs && trs.items.length > 0);
      const m = matchLengths(hasTop ? [a, rs, trs!, hs] : [a, rs, hs]);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const radius = Number(itemAt(rs, i));
        const topRadius = hasTop ? Number(itemAt(trs!, i)) : 0;
        const height = Number(itemAt(hs, i));
        if (!(radius > 0 && topRadius >= 0 && height > 0)) continue;
        const { at, elevation } = baseAt(itemAt(a, i) as PtWithZ);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation,
          at,
          rotation: 0,
          primitive: { kind: "cone", radius, topRadius, height },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "sphere",
    inputs: [point("at"), num("radius")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId, layerId }) => {
      const a = inputs.at ?? value("point", []);
      const rs = inputs.radius ?? value("number", []);
      const m = matchLengths([a, rs]);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const radius = Number(itemAt(rs, i));
        if (!(radius > 0)) continue;
        const { at, elevation } = baseAt(itemAt(a, i) as PtWithZ);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation,
          at,
          rotation: 0,
          primitive: { kind: "sphere", radius },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "solidMove",
    inputs: [sol("solid"), vec("by")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId }) => {
      const ss = inputs.solid ?? value("solid", []);
      const vs = inputs.by ?? value("vector", []);
      const m = matchLengths([ss, vs]);
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        const s = itemAt(ss, i) as SolidEntity;
        const d = itemAt(vs, i) as Point3;
        out.push(translateEntityInWorld(s, d));
      }
      return { outputs: { solid: value("solid", cloneEntities(out, nextId)) }, truncated: m.truncated };
    },
  },
  {
    type: "collectCurves",
    inputs: [curve("a"), curve("b")],
    outputs: [curve("curves")],
    run: ({ inputs }) => ({
      outputs: {
        curves: value("curve", [
          ...(inputs.a?.items ?? []),
          ...(inputs.b?.items ?? []),
        ]),
      },
    }),
  },
  {
    type: "revolve",
    inputs: [curve("curve"), point("axisStart"), point("axisEnd")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId, layerId }) => {
      const cs = inputs.curve ?? value("curve", []);
      const a0 = inputs.axisStart ?? value("point", []);
      const a1 = inputs.axisEnd ?? value("point", []);
      const m = matchLengths([cs, a0, a1]);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const e = itemAt(cs, i) as Entity;
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) {
          return { refusal: { key: "graph.refuse.revolveOpen", params: { type: e.type } } };
        }
        const p0 = itemAt(a0, i) as PtWithZ;
        const p1 = itemAt(a1, i) as PtWithZ;
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        if (Math.hypot(dx, dy) < 1e-9) {
          return { refusal: { key: "graph.refuse.revolveAxis" } };
        }
        const rotation = Math.atan2(dy, dx);
        const section = sectionOf(loop, pt(p0.x, p0.y), rotation);
        if (!section) {
          return { refusal: { key: "graph.refuse.revolveCrossesAxis" } };
        }
        const elevation = e.elevation ?? (typeof p0.z === "number" ? p0.z : 0);
        out.push(
          solidOnSourcePlane(
            {
              id: nextId(),
              type: "solid",
              layerId,
              ...DEFAULT_APPEARANCE,
              elevation,
              at: pt(p0.x, p0.y),
              rotation,
              primitive: { kind: "revolution", profileId: DETACHED_PROFILE, section },
            },
            e,
          ),
        );
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "sweep",
    inputs: [curve("profile"), curve("path")],
    outputs: [sol("solid")],
    params: { aligned: true, scale: 1, twist: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const ps = inputs.profile ?? value("curve", []);
      const qs = inputs.path ?? value("curve", []);
      const m = matchLengths([ps, qs]);
      const aligned = Boolean(params.aligned ?? true);
      const scale = Number(params.scale ?? 1);
      const twist = Number(params.twist ?? 0);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const profile = itemAt(ps, i) as Entity;
        const loop = profileLoop(profile);
        if (!loop || loop.length < 3) {
          return fail("graph.refuse.sweepOpen", { type: profile.type });
        }
        const pathEntity = itemAt(qs, i) as Entity;
        const why = pathRefusal(pathEntity);
        if (why) return fail("graph.refuse.sweepPath", { reason: why });
        const route = pathOf(pathEntity);
        if (!route) {
          return fail("graph.refuse.sweepPath", { reason: pathEntity.type });
        }
        const at = { ...route.points[0] };
        const base: SolidEntity = {
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: profile.elevation ?? pathEntity.elevation ?? 0,
          at,
          rotation: 0,
          primitive: {
            kind: "sweep",
            profileId: DETACHED_PROFILE,
            pathId: DETACHED_PROFILE,
            section: [],
            path: toLocal(at, 0, route.points),
            pathClosed: route.closed,
            aligned,
            ...(scale !== 1 ? { scale } : {}),
            ...(twist !== 0 ? { twist } : {}),
          },
        };
        const placed = solidOnPlane(base, normalOf(pathEntity), base.elevation ?? 0);
        const read = sweepSectionOf(placed, profile, pathEntity, loop, []);
        const p = placed.primitive as SweepParams;
        out.push({ ...placed, primitive: { ...p, section: read.section } });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "loft",
    inputs: [curve("curves")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId, layerId }) => {
      const items = (inputs.curves?.items ?? []) as Entity[];
      if (items.length < 2) return fail("graph.refuse.loftTooFew");
      const sections: { entity: Entity; loop: Point[] }[] = [];
      for (const e of items) {
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) {
          return fail("graph.refuse.loftOpen", { type: e.type });
        }
        sections.push({ entity: e, loop });
      }
      const stack = stackRefusal(sections.map((s) => s.entity.elevation ?? 0));
      if (stack) return fail("graph.refuse.loftStack", { reason: stack });
      const first = sections[0]!;
      const baseZ = first.entity.elevation ?? 0;
      const at = profileBase(first.loop);
      const solid = solidOnSourcePlane(
        {
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: baseZ,
          at,
          rotation: 0,
          primitive: {
            kind: "loft",
            sections: sections.map((s) => ({
              id: DETACHED_PROFILE,
              loop: toLocal(at, 0, s.loop),
              z: (s.entity.elevation ?? 0) - baseZ,
            })),
          },
        },
        first.entity,
      );
      return { outputs: { solid: value("solid", [solid]) }, truncated: false };
    },
  },
  {
    type: "boolean",
    inputs: [sol("a"), sol("b")],
    outputs: [sol("solid")],
    params: { op: "union" },
    run: ({ inputs, params, nextId, layerId }) => {
      const op = String(params.op ?? "union") as KernelBooleanOp;
      if (!BOOL_OPS.includes(op)) {
        return { refusal: { key: "graph.refuse.booleanOp", params: { op: String(params.op ?? "") } } };
      }
      const sa = inputs.a ?? value("solid", []);
      const sb = inputs.b ?? value("solid", []);
      const m = matchLengths([sa, sb]);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const solidA = itemAt(sa, i) as SolidEntity;
        const solidB = itemAt(sb, i) as SolidEntity;
        const origin: Point3 = { x: solidA.at.x, y: solidA.at.y, z: solidA.elevation ?? 0 };
        const meshA = toKernelMesh(solidFacesOf(solidA), origin);
        const meshB = toKernelMesh(solidFacesOf(solidB), origin);
        const res = meshBoolean(meshA, meshB, op, BOOL_TOL);
        if (!res.ok) return { refusal: { key: "graph.refuse.booleanFailed", params: { op } } };
        if (res.value.kind === "empty") {
          return { refusal: { key: "graph.refuse.booleanEmpty", params: { op } } };
        }
        if (res.value.kind === "noop") {
          return { refusal: { key: "graph.refuse.booleanNoOverlap", params: { op } } };
        }
        const cache = toMeshCache(res.value.mesh);
        out.push({
          id: nextId(),
          type: "solid",
          layerId,
          ...DEFAULT_APPEARANCE,
          elevation: origin.z,
          at: pt(origin.x, origin.y),
          rotation: 0,
          primitive: {
            kind: "boolean",
            op,
            operandIds: [],
            targets: 1,
            mesh: cache,
            plan: chamferPlan(cache),
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "fillet",
    inputs: [sol("solid"), num("radius")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId }) => {
      const ss = inputs.solid ?? value("solid", []);
      const rs = inputs.radius ?? value("number", []);
      const m = matchLengths([ss, rs]);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const s = itemAt(ss, i) as SolidEntity;
        const radius = Number(itemAt(rs, i));
        const res = filletSolidMesh(s.primitive, radius);
        if (!res.ok) {
          return { refusal: { key: "graph.refuse.filletRefused", params: { reason: sayFilletRefusal(res.refusal) } } };
        }
        out.push({
          ...s,
          id: nextId(),
          primitive: {
            kind: "fillet",
            sourceId: DETACHED_PROFILE,
            radius,
            mesh: res.mesh,
            plan: chamferPlan(res.mesh),
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "chamfer",
    inputs: [sol("solid"), num("distance")],
    outputs: [sol("solid")],
    params: { base: "", dOther: 0 },
    run: ({ inputs, params, nextId }) => {
      const ss = inputs.solid ?? value("solid", []);
      const ds = inputs.distance ?? value("number", []);
      const m = matchLengths([ss, ds]);
      const explicitBase = String(params.base ?? "").trim();
      const paramOther = Number(params.dOther ?? 0);
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const s = itemAt(ss, i) as SolidEntity;
        const dBase = Number(itemAt(ds, i));
        const dOther = paramOther > 0 ? paramOther : dBase;
        const faceSet = chamferFaceSet(s.primitive);
        let base = explicitBase;
        if (!base) {
          if (!faceSet?.length) return { refusal: { key: "graph.refuse.chamferNoFace" } };
          base = faceSet.includes("+z") ? "+z" : faceSet.includes("top") ? "top" : faceSet[0]!;
        }
        const edgesRes = edgesOfChamferFace(s.primitive, base);
        if (!edgesRes.ok) {
          return {
            refusal: {
              key: "graph.refuse.chamferRefused",
              params: { reason: sayChamferRefusal(edgesRes.refusal) },
            },
          };
        }
        const res = chamferSolidMesh(s.primitive, base, "loop", dBase, dOther);
        if (!res.ok) {
          return {
            refusal: {
              key: "graph.refuse.chamferRefused",
              params: { reason: sayChamferRefusal(res.refusal) },
            },
          };
        }
        out.push({
          ...s,
          id: nextId(),
          primitive: {
            kind: "chamfer",
            sourceId: DETACHED_PROFILE,
            base,
            edges: [...edgesRes.value],
            dBase,
            dOther,
            mesh: res.value.mesh,
            plan: chamferPlan(res.value.mesh),
            ...(faceSet ? { sourceFaces: faceSet } : {}),
          },
        });
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
];
