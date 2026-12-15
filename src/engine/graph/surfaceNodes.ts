import { v3, type NurbsCurve } from "@amalgative/geometry-kernel";
import { t } from "../../i18n/t";
import type { Entity, SolidEntity, SurfaceEntity } from "../scene/entity";
import {
  defaultNurbsTol,
  deserializeNurbsSurface,
  entityToNurbsCurve,
  makeNurbsSurfaceEntity,
  surfCoonsPatch,
  surfExtrude,
  surfLoft,
  surfOffset,
  surfRuled,
  surfSweep,
  thickenSurfaceToSolid,
} from "../nurbs/surfaceOps";
import { intersectSurfaceEntities, trimNurbsSurface } from "../nurbs/brepOps";
import type { Refusal } from "./nodeGraph";
import type { NodeType } from "./nodeTypes";
import { itemAt, matchLengths, value } from "./values";

const fail = (key: Refusal["key"], params?: Record<string, string>): { refusal: Refusal } => ({
  refusal: params ? { key, params } : { key },
});

const curve = (name: string) => ({ name, kind: "curve" as const });
const surf = (name: string) => ({ name, kind: "surface" as const });
const sol = (name: string) => ({ name, kind: "solid" as const });
const num = (name: string) => ({ name, kind: "number" as const });
const vec = (name: string) => ({ name, kind: "vector" as const });

const toCurve = (e: Entity): { ok: true; value: NurbsCurve } | { ok: false; refusal: Refusal } => {
  const tol = defaultNurbsTol();
  const r = entityToNurbsCurve(e, tol);
  if (!r.ok) return { ok: false, refusal: { key: "graph.refuse.surfCurve", params: { why: r.reason } } };
  return { ok: true, value: r.value };
};

/** 6 synchronous NURBS freeform surface nodes for NodeGraph. */
export const SURFACE_NODE_TYPES: readonly NodeType[] = [
  {
    type: "surfExtrude",
    inputs: [curve("profile"), vec("vector")],
    outputs: [surf("surface")],
    run: ({ inputs, nextId, layerId }) => {
      const profiles = inputs.profile ?? value("curve", []);
      const vectors = inputs.vector ?? value("vector", []);
      const m = matchLengths([profiles, vectors]);
      const tol = defaultNurbsTol();
      const out: SurfaceEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const pEnt = itemAt(profiles, i) as Entity;
        const vRaw = itemAt(vectors, i) as { x: number; y: number; z?: number };
        const nc = toCurve(pEnt);
        if (!nc.ok) return { refusal: nc.refusal };
        const sRes = surfExtrude(nc.value, v3(vRaw.x, vRaw.y, vRaw.z ?? 0), tol);
        if (!sRes.ok) return fail("graph.refuse.surfBuild", { why: sRes.reason });
        const entRes = makeNurbsSurfaceEntity(nextId(), [sRes.value], "surfExtrude", layerId, tol);
        if (!entRes.ok) return fail("graph.refuse.surfBuild", { why: entRes.reason });
        out.push(entRes.value);
      }
      return { outputs: { surface: value("surface", out) }, truncated: m.truncated };
    },
  },
  {
    type: "surfLoft",
    inputs: [curve("sections")],
    outputs: [surf("surface")],
    params: { degreeV: 3, closed: false },
    run: ({ inputs, params, nextId, layerId }) => {
      const rawSections = (inputs.sections?.items ?? []) as Entity[];
      if (rawSections.length < 2) return { outputs: { surface: value("surface", []) } };
      const tol = defaultNurbsTol();
      const curves: NurbsCurve[] = [];
      for (const e of rawSections) {
        const nc = toCurve(e);
        if (!nc.ok) return { refusal: nc.refusal };
        curves.push(nc.value);
      }
      const degV = Number(params.degreeV);
      const closedV = Boolean(params.closed);
      const sRes = surfLoft(
        curves,
        { degreeV: Number.isFinite(degV) && degV >= 1 ? degV : 3, closedV },
        tol,
      );
      if (!sRes.ok) return fail("graph.refuse.surfBuild", { why: sRes.reason });
      const entRes = makeNurbsSurfaceEntity(nextId(), [sRes.value], "surfLoft", layerId, tol);
      if (!entRes.ok) return fail("graph.refuse.surfBuild", { why: entRes.reason });
      return { outputs: { surface: value("surface", [entRes.value]) } };
    },
  },
  {
    type: "surfSweep",
    inputs: [curve("profile"), curve("rail"), curve("rail2")],
    outputs: [surf("surface")],
    run: ({ inputs, nextId, layerId }) => {
      const profiles = inputs.profile ?? value("curve", []);
      const rails = inputs.rail ?? value("curve", []);
      const rails2 = inputs.rail2;
      const hasRail2 = Boolean(rails2 && rails2.items.length > 0);
      const m = matchLengths(hasRail2 ? [profiles, rails, rails2!] : [profiles, rails]);
      const tol = defaultNurbsTol();
      const out: SurfaceEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const pEnt = itemAt(profiles, i) as Entity;
        const rEnt = itemAt(rails, i) as Entity;
        const pRes = toCurve(pEnt);
        if (!pRes.ok) return { refusal: pRes.refusal };
        const rRes = toCurve(rEnt);
        if (!rRes.ok) return { refusal: rRes.refusal };
        let r2Curve: NurbsCurve | undefined;
        if (hasRail2) {
          const r2Res = toCurve(itemAt(rails2!, i) as Entity);
          if (!r2Res.ok) return { refusal: r2Res.refusal };
          r2Curve = r2Res.value;
        }
        const sRes = surfSweep(pRes.value, rRes.value, r2Curve ? { rail2: r2Curve } : undefined, tol);
        if (!sRes.ok) return fail("graph.refuse.surfBuild", { why: sRes.reason });
        const entRes = makeNurbsSurfaceEntity(nextId(), [sRes.value], "surfSweep", layerId, tol);
        if (!entRes.ok) return fail("graph.refuse.surfBuild", { why: entRes.reason });
        out.push(entRes.value);
      }
      return { outputs: { surface: value("surface", out) }, truncated: m.truncated };
    },
  },
  {
    type: "surfPatch",
    inputs: [curve("edges")],
    outputs: [surf("surface")],
    run: ({ inputs, nextId, layerId }) => {
      const edges = (inputs.edges?.items ?? []) as Entity[];
      if (edges.length === 0) return { outputs: { surface: value("surface", []) } };
      if (edges.length !== 2 && edges.length !== 4) {
        return fail("graph.refuse.surfPatchCount", { count: String(edges.length) });
      }
      const tol = defaultNurbsTol();
      const curves: NurbsCurve[] = [];
      for (const e of edges) {
        const nc = toCurve(e);
        if (!nc.ok) return { refusal: nc.refusal };
        curves.push(nc.value);
      }
      const sRes =
        curves.length === 2
          ? surfRuled(curves[0]!, curves[1]!, tol)
          : surfCoonsPatch(curves[0]!, curves[1]!, curves[2]!, curves[3]!, tol);
      if (!sRes.ok) return fail("graph.refuse.surfBuild", { why: sRes.reason });
      const entRes = makeNurbsSurfaceEntity(nextId(), [sRes.value], "surfPatch", layerId, tol);
      if (!entRes.ok) return fail("graph.refuse.surfBuild", { why: entRes.reason });
      return { outputs: { surface: value("surface", [entRes.value]) } };
    },
  },
  {
    type: "surfOffset",
    inputs: [surf("surface"), num("distance")],
    outputs: [surf("surface")],
    run: ({ inputs, nextId, layerId }) => {
      const surfs = inputs.surface ?? value("surface", []);
      const dists = inputs.distance ?? value("number", []);
      const m = matchLengths([surfs, dists]);
      const tol = defaultNurbsTol();
      const out: SurfaceEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const sEnt = itemAt(surfs, i) as SurfaceEntity;
        const d = Number(itemAt(dists, i));
        const facesOut = [];
        for (const f of sEnt.faces) {
          const ns = deserializeNurbsSurface(f.surface, tol);
          if (!ns) return fail("graph.refuse.surfBuild", { why: t("surface.refuse.notNurbsFace") });
          const off = surfOffset(ns, d, tol);
          if (!off.ok) return fail("graph.refuse.surfBuild", { why: off.reason });
          facesOut.push(off.value);
        }
        const entRes = makeNurbsSurfaceEntity(nextId(), facesOut, sEnt.name || "surfOffset", layerId, tol);
        if (!entRes.ok) return fail("graph.refuse.surfBuild", { why: entRes.reason });
        out.push({
          ...entRes.value,
          at: { ...sEnt.at },
          rotation: sEnt.rotation,
          ...(sEnt.elevation !== undefined ? { elevation: sEnt.elevation } : {}),
          ...(sEnt.tilt ? { tilt: { ...sEnt.tilt } } : {}),
        });
      }
      return { outputs: { surface: value("surface", out) }, truncated: m.truncated };
    },
  },
  {
    type: "thicken",
    inputs: [surf("surface"), num("thickness")],
    outputs: [sol("solid")],
    run: ({ inputs, nextId, layerId }) => {
      const surfs = inputs.surface ?? value("surface", []);
      const ths = inputs.thickness ?? value("number", []);
      const m = matchLengths([surfs, ths]);
      const tol = defaultNurbsTol();
      const out: SolidEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const sEnt = itemAt(surfs, i) as SurfaceEntity;
        const th = Number(itemAt(ths, i));
        const sRes = thickenSurfaceToSolid(sEnt, th, nextId(), layerId, tol);
        if (!sRes.ok) return fail("graph.refuse.surfThicken", { why: sRes.reason });
        out.push(sRes.value);
      }
      return { outputs: { solid: value("solid", out) }, truncated: m.truncated };
    },
  },
  {
    type: "surfIntersect",
    inputs: [surf("surfaceA"), surf("surfaceB")],
    outputs: [curve("curves")],
    run: ({ inputs, nextId, layerId }) => {
      const as = inputs.surfaceA ?? value("surface", []);
      const bs = inputs.surfaceB ?? value("surface", []);
      const m = matchLengths([as, bs]);
      const tol = defaultNurbsTol();
      const out: Entity[] = [];
      for (let i = 0; i < m.count; i++) {
        const sA = itemAt(as, i) as SurfaceEntity;
        const sB = itemAt(bs, i) as SurfaceEntity;
        const res = intersectSurfaceEntities(sA, sB, nextId, layerId, tol);
        if (!res.ok) return fail("graph.refuse.surfIntersect", { why: res.reason });
        out.push(...res.value);
      }
      return { outputs: { curves: value("curve", out) }, truncated: m.truncated };
    },
  },
  {
    type: "surfTrim",
    inputs: [surf("surface"), surf("cutter")],
    outputs: [surf("surface")],
    params: { side: 0 },
    run: ({ inputs, params, nextId, layerId }) => {
      const targets = inputs.surface ?? value("surface", []);
      const cutters = inputs.cutter ?? value("surface", []);
      const m = matchLengths([targets, cutters]);
      const tol = defaultNurbsTol();
      const side: 0 | 1 = Number(params.side) === 1 ? 1 : 0;
      const out: SurfaceEntity[] = [];
      for (let i = 0; i < m.count; i++) {
        const target = itemAt(targets, i) as SurfaceEntity;
        const cutter = itemAt(cutters, i) as SurfaceEntity;
        const res = trimNurbsSurface(target, cutter, side, nextId(), layerId, tol);
        if (!res.ok) return fail("graph.refuse.surfTrim", { why: res.reason });
        out.push(res.value);
      }
      return { outputs: { surface: value("surface", out) }, truncated: m.truncated };
    },
  },
];
