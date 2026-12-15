import { describe, expect, it } from "vitest";
import { surfacePointAt, tolerance } from "@amalgative/geometry-kernel";
import { evaluateGraph } from "./evaluate";
import type { NodeGraph } from "./nodeGraph";
import type { SolidEntity, SplineEntity, SurfaceEntity } from "../scene/entity";
import { massPropertiesOf } from "../scene/massProperties";
import { deserializeNurbsSurface } from "../nurbs/surfaceOps";

let n = 0;
const ids = () => {
  n = 0;
  return () => `g${++n}`;
};
const run = (g: NodeGraph) => evaluateGraph(g, { nextId: ids(), layerId: "0" });
const node = (id: string, type: string, params: Record<string, number | string | boolean> = {}) =>
  ({ id, type, params });
const wire = (fn: string, fs: string, tn: string, ts: string) =>
  ({ from: { node: fn, socket: fs }, to: { node: tn, socket: ts } });

function ptNodes(prefix: string, x: number, y: number) {
  return {
    nodes: [
      node(`${prefix}x`, "number", { value: x }),
      node(`${prefix}y`, "number", { value: y }),
      node(prefix, "point"),
    ],
    wires: [
      wire(`${prefix}x`, "value", prefix, "x"),
      wire(`${prefix}y`, "value", prefix, "y"),
    ],
  };
}

function lineNodes(prefix: string, x1: number, y1: number, x2: number, y2: number) {
  const p1 = ptNodes(`${prefix}a`, x1, y1);
  const p2 = ptNodes(`${prefix}b`, x2, y2);
  return {
    nodes: [...p1.nodes, ...p2.nodes, node(prefix, "line")],
    wires: [
      ...p1.wires,
      ...p2.wires,
      wire(`${prefix}a`, "point", prefix, "start"),
      wire(`${prefix}b`, "point", prefix, "end"),
    ],
  };
}

function vec3Nodes(prefix: string, dx: number, dy: number, dz: number) {
  return {
    nodes: [
      node(`${prefix}x`, "number", { value: dx }),
      node(`${prefix}y`, "number", { value: dy }),
      node(`${prefix}z`, "number", { value: dz }),
      node(prefix, "vector3"),
    ],
    wires: [
      wire(`${prefix}x`, "value", prefix, "dx"),
      wire(`${prefix}y`, "value", prefix, "dy"),
      wire(`${prefix}z`, "value", prefix, "dz"),
    ],
  };
}

describe("NodeGraph freeform NURBS surface nodes", () => {
  it("evaluates surfExtrude and commits an exact NURBS SurfaceEntity via draw", () => {
    const l = lineNodes("l1", 0, 0, 4, 0);
    const v = vec3Nodes("v1", 0, 3, 0);
    const r = run({
      nodes: [...l.nodes, ...v.nodes, node("se", "surfExtrude"), node("d", "draw")],
      wires: [
        ...l.wires,
        ...v.wires,
        wire("l1", "curve", "se", "profile"),
        wire("v1", "vector", "se", "vector"),
        wire("se", "surface", "d", "surface"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    const s = r.entities[0] as SurfaceEntity;
    expect(s.type).toBe("surface");
    expect(s.faces).toHaveLength(1);
    expect((s.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");
  });

  it("evaluates surfLoft across two curves from collectCurves", () => {
    const l1 = lineNodes("l1", 0, 0, 5, 0);
    const l2 = lineNodes("l2", 0, 4, 5, 4);
    const r = run({
      nodes: [
        ...l1.nodes,
        ...l2.nodes,
        node("cc", "collectCurves"),
        node("loft", "surfLoft"),
        node("d", "draw"),
      ],
      wires: [
        ...l1.wires,
        ...l2.wires,
        wire("l1", "curve", "cc", "a"),
        wire("l2", "curve", "cc", "b"),
        wire("cc", "curves", "loft", "sections"),
        wire("loft", "surface", "d", "surface"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    const s = r.entities[0] as SurfaceEntity;
    expect(s.type).toBe("surface");
    expect((s.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");
  });

  it("evaluates surfSweep along a 1-rail path", () => {
    const prof = lineNodes("prof", 0, 0, 2, 0);
    const rail = lineNodes("rail", 0, 0, 0, 6);
    const r = run({
      nodes: [...prof.nodes, ...rail.nodes, node("sw", "surfSweep"), node("d", "draw")],
      wires: [
        ...prof.wires,
        ...rail.wires,
        wire("prof", "curve", "sw", "profile"),
        wire("rail", "curve", "sw", "rail"),
        wire("sw", "surface", "d", "surface"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    expect((r.entities[0] as SurfaceEntity).type).toBe("surface");
  });

  it("evaluates surfPatch for 2 ruled edges, 4 Coons edges, and refuses 3 edges", () => {
    const u0 = lineNodes("u0", 0, 0, 4, 0);
    const u1 = lineNodes("u1", 0, 3, 4, 3);
    const r2 = run({
      nodes: [...u0.nodes, ...u1.nodes, node("cc", "collectCurves"), node("sp", "surfPatch"), node("d", "draw")],
      wires: [
        ...u0.wires,
        ...u1.wires,
        wire("u0", "curve", "cc", "a"),
        wire("u1", "curve", "cc", "b"),
        wire("cc", "curves", "sp", "edges"),
        wire("sp", "surface", "d", "surface"),
      ],
    });
    expect(r2.refusal).toBeNull();
    expect(r2.entities).toHaveLength(1);
    expect((r2.entities[0] as SurfaceEntity).type).toBe("surface");

    const v0 = lineNodes("v0", 0, 0, 0, 3);
    const v1 = lineNodes("v1", 4, 0, 4, 3);
    const r4 = run({
      nodes: [
        ...u0.nodes,
        ...u1.nodes,
        ...v0.nodes,
        ...v1.nodes,
        node("c1", "collectCurves"),
        node("c2", "collectCurves"),
        node("cAll", "collectCurves"),
        node("sp", "surfPatch"),
        node("d", "draw"),
      ],
      wires: [
        ...u0.wires,
        ...u1.wires,
        ...v0.wires,
        ...v1.wires,
        wire("u0", "curve", "c1", "a"),
        wire("u1", "curve", "c1", "b"),
        wire("v0", "curve", "c2", "a"),
        wire("v1", "curve", "c2", "b"),
        wire("c1", "curves", "cAll", "a"),
        wire("c2", "curves", "cAll", "b"),
        wire("cAll", "curves", "sp", "edges"),
        wire("sp", "surface", "d", "surface"),
      ],
    });
    expect(r4.refusal).toBeNull();
    expect(r4.entities).toHaveLength(1);
    expect(((r4.entities[0] as SurfaceEntity).faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");

    const r3 = run({
      nodes: [
        ...u0.nodes,
        ...u1.nodes,
        ...v0.nodes,
        node("c1", "collectCurves"),
        node("cAll", "collectCurves"),
        node("sp", "surfPatch"),
        node("d", "draw"),
      ],
      wires: [
        ...u0.wires,
        ...u1.wires,
        ...v0.wires,
        wire("u0", "curve", "c1", "a"),
        wire("u1", "curve", "c1", "b"),
        wire("c1", "curves", "cAll", "a"),
        wire("v0", "curve", "cAll", "b"),
        wire("cAll", "curves", "sp", "edges"),
        wire("sp", "surface", "d", "surface"),
      ],
    });
    expect(r3.refusal?.key).toBe("graph.refuse.surfPatchCount");
  });

  it("evaluates surfOffset and shifts surface coordinates along normal", () => {
    const l = lineNodes("l1", 0, 0, 4, 0);
    const v = vec3Nodes("v1", 0, 3, 0);
    const r = run({
      nodes: [
        ...l.nodes,
        ...v.nodes,
        node("se", "surfExtrude"),
        node("dist", "number", { value: 2.5 }),
        node("off", "surfOffset"),
        node("d", "draw"),
      ],
      wires: [
        ...l.wires,
        ...v.wires,
        wire("l1", "curve", "se", "profile"),
        wire("v1", "vector", "se", "vector"),
        wire("se", "surface", "off", "surface"),
        wire("dist", "value", "off", "distance"),
        wire("off", "surface", "d", "surface"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    const offSurf = r.entities[0] as SurfaceEntity;
    const tolRes = tolerance(1e-6, 1e-3);
    if (!tolRes.ok) throw new Error("tol failed");
    const ns = deserializeNurbsSurface(offSurf.faces[0]!.surface, tolRes.value)!;
    expect(Math.abs(surfacePointAt(ns, 0.5, 0.5).z)).toBeCloseTo(2.5, 4);
  });

  it("evaluates thicken into a watertight SolidEntity with exact volume", () => {
    const l = lineNodes("l1", 0, 0, 4, 0);
    const v = vec3Nodes("v1", 0, 3, 0);
    const r = run({
      nodes: [
        ...l.nodes,
        ...v.nodes,
        node("se", "surfExtrude"),
        node("thVal", "number", { value: 5 }),
        node("th", "thicken"),
        node("d", "draw"),
      ],
      wires: [
        ...l.wires,
        ...v.wires,
        wire("l1", "curve", "se", "profile"),
        wire("v1", "vector", "se", "vector"),
        wire("se", "surface", "th", "surface"),
        wire("thVal", "value", "th", "thickness"),
        wire("th", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    const solid = r.entities[0] as SolidEntity;
    expect(solid.type).toBe("solid");
    expect(solid.primitive.kind).toBe("imported");
    expect(massPropertiesOf([solid])?.volume).toBeCloseTo(60, 2);
  });

  it("evaluates surfIntersect and surfTrim between crossing extruded surfaces", () => {
    // Wall 1 along y=0, x=[0,10], extruded +Z (0,0,6).
    const l1 = lineNodes("l1", 0, 0, 10, 0);
    const v1 = vec3Nodes("v1", 0, 0, 6);
    // Wall 2 along x=4, y=[-2,2], extruded +Z (0,0,6) — intersects Wall 1 along (x=4, y=0, z=0..6).
    const l2 = lineNodes("l2", 4, -2, 4, 2);
    const v2 = vec3Nodes("v2", 0, 0, 6);

    const rX = run({
      nodes: [
        ...l1.nodes,
        ...v1.nodes,
        node("s1", "surfExtrude"),
        ...l2.nodes,
        ...v2.nodes,
        node("s2", "surfExtrude"),
        node("sx", "surfIntersect"),
        node("d", "draw"),
      ],
      wires: [
        ...l1.wires,
        ...v1.wires,
        wire("l1", "curve", "s1", "profile"),
        wire("v1", "vector", "s1", "vector"),
        ...l2.wires,
        ...v2.wires,
        wire("l2", "curve", "s2", "profile"),
        wire("v2", "vector", "s2", "vector"),
        wire("s1", "surface", "sx", "surfaceA"),
        wire("s2", "surface", "sx", "surfaceB"),
        wire("sx", "curves", "d", "curve"),
      ],
    });
    expect(rX.refusal).toBeNull();
    expect(rX.entities).toHaveLength(1);
    const sp = rX.entities[0] as SplineEntity;
    expect(sp.type).toBe("spline");
    expect(sp.nurbs?.controls[0]!.x).toBeCloseTo(4, 3);

    const rTrim = run({
      nodes: [
        ...l1.nodes,
        ...v1.nodes,
        node("s1", "surfExtrude"),
        ...l2.nodes,
        ...v2.nodes,
        node("s2", "surfExtrude"),
        node("st", "surfTrim", { side: 1 }),
        node("d", "draw"),
      ],
      wires: [
        ...l1.wires,
        ...v1.wires,
        wire("l1", "curve", "s1", "profile"),
        wire("v1", "vector", "s1", "vector"),
        ...l2.wires,
        ...v2.wires,
        wire("l2", "curve", "s2", "profile"),
        wire("v2", "vector", "s2", "vector"),
        wire("s1", "surface", "st", "surface"),
        wire("s2", "surface", "st", "cutter"),
        wire("st", "surface", "d", "surface"),
      ],
    });
    expect(rTrim.refusal).toBeNull();
    expect(rTrim.entities).toHaveLength(1);
    expect((rTrim.entities[0] as SurfaceEntity).type).toBe("surface");
  });
});
