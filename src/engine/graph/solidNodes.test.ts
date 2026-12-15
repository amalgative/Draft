import { describe, expect, it } from "vitest";
import { evaluateGraph } from "./evaluate";
import type { NodeGraph } from "./nodeGraph";
import type { SolidEntity } from "../scene/entity";
import type { BlockDefinition } from "../scene/block";
import { componentContents } from "../scene/component";
import { meshVolume } from "../scene/chamfer";
import { Drawing } from "../scene/drawing";
import { deserialize, serialize } from "../../io/amdr";
import { parseGraph, printGraph } from "./graphText";

/**
 * §16.11's EXTRUDE as a node — the seam between §17 and §16.
 *
 * ⚠⚠ `solid` was a declared wire kind with NO DOOR since the graph landed,
 * alongside `string` and `boolean`: a vocabulary nothing could speak. This is
 * the first node that produces one, and `draw` learned to commit one.
 */
let n = 0;
const ids = () => { n = 0; return () => `g${++n}`; };
const run = (g: NodeGraph) => evaluateGraph(g, { nextId: ids(), layerId: "0" });
const node = (id: string, type: string, params: Record<string, number | string | boolean> = {}) =>
  ({ id, type, params });
const wire = (fn: string, fs: string, tn: string, ts: string) =>
  ({ from: { node: fn, socket: fs }, to: { node: tn, socket: ts } });

/** A 40x20 rectangle at the origin, as nodes. */
const RECT = [
  node("z", "number", { value: 0 }), node("w", "number", { value: 40 }),
  node("hh", "number", { value: 20 }),
  node("o", "point"), node("far", "point"), node("rect", "rectangle"),
];
const RECT_W = [
  wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
  wire("w", "value", "far", "x"), wire("hh", "value", "far", "y"),
  wire("o", "point", "rect", "corner"), wire("far", "point", "rect", "opposite"),
];

describe("§16.11 a graph can drive a SOLID", () => {
  it("⚠⚠ extrudes a closed profile, and `draw` commits it", () => {
    const r = run({
      nodes: [
        ...RECT, node("h", "number", { value: 12 }),
        node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        ...RECT_W,
        wire("rect", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(1);
    const s = r.entities[0] as SolidEntity;
    expect(s.type).toBe("solid");
    expect(s.primitive.kind).toBe("extrusion");
    expect((s.primitive as { height: number }).height).toBe(12);
  });

  it("⚠⚠ the profile is DETACHED, because nothing committed it", () => {
    /**
     * The profile arrives on a WIRE — computed, never put in the drawing, since
     * only `draw` commits. So there is no entity for the solid to point at, and
     * storing an id that resolves to nothing would be a dangling reference that
     * survives into the file. The GRAPH is the history instead.
     */
    const r = run({
      nodes: [
        ...RECT, node("h", "number", { value: 5 }),
        node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        ...RECT_W,
        wire("rect", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    const s = r.entities[0] as SolidEntity;
    expect((s.primitive as { profileId: string }).profileId).toBe("");
    // ⚠ And the rectangle itself is NOT in the drawing: only the solid reached
    // a sink. The profile is consumed by being unwired, not by a flag.
    expect(r.entities.filter((e) => e.type === "polyline")).toHaveLength(0);
  });

  it("⚠ REFUSES an open curve, naming its type", () => {
    // A line wired into an extrude would otherwise produce nothing, forever,
    // with the drafter looking at a correct-seeming graph. §16.11's command
    // refuses one too.
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
        node("a", "point"), node("b", "point"), node("l", "line"),
        node("h", "number", { value: 3 }), node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "a", "x"), wire("z", "value", "a", "y"),
        wire("ten", "value", "b", "x"), wire("z", "value", "b", "y"),
        wire("a", "point", "l", "start"), wire("b", "point", "l", "end"),
        wire("l", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal?.key).toBe("graph.refuse.extrudeOpen");
    expect(r.refusal?.params?.type).toBe("line");
  });

  it("a height of zero makes no solid — a profile is not a thin body", () => {
    const r = run({
      nodes: [
        ...RECT, node("h", "number", { value: 0 }),
        node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        ...RECT_W,
        wire("rect", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
  });

  it("⚠ ONE sink, two sockets — a curve and a solid together", () => {
    // A second `drawSolid` node would be a second answer to "what puts geometry
    // in the drawing", which is the thing §17.3 exists to have exactly one of.
    const r = run({
      nodes: [
        ...RECT, node("h", "number", { value: 7 }),
        node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        ...RECT_W,
        wire("rect", "curve", "ex", "curve"), wire("h", "value", "ex", "height"),
        wire("rect", "curve", "d", "curve"), wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(2);
    expect(r.entities.map((e) => e.type).sort()).toEqual(["polyline", "solid"]);
  });

  it("⚠ many profiles, many heights — per-index, like every other node", () => {
    /**
     * ⚠⚠ **Every point input needs a LIST, and building this fixture is what
     * teaches why §17.2's no-broadcast rule bites.** Two earlier versions of
     * this test wired a single `0` into a point's `y` and got ONE rectangle:
     * matching cuts to the shortest, so one scalar truncates the entire chain
     * downstream of it. `series` with a step of zero is how a constant is
     * spread, and §17.2 says exactly that — "ten need ten radii, which `series`
     * gives with a step of zero".
     */
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }),
        node("fifty", "number", { value: 50 }),
        node("twenty", "number", { value: 20 }),
        node("five", "number", { value: 5 }),
        // Three of everything, including three zeroes and three twenties.
        node("xs", "series", { count: 3 }),      // 0, 50, 100
        node("zeros", "series", { count: 3 }),   // 0, 0, 0
        node("offs", "series", { count: 3 }),    // 20, 70, 120
        node("twenties", "series", { count: 3 }),// 20, 20, 20
        node("hs", "series", { count: 3 }),      // 5, 10, 15
        node("p0", "point"), node("p1", "point"),
        node("rect", "rectangle"), node("ex", "extrude"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "xs", "start"), wire("fifty", "value", "xs", "step"),
        wire("z", "value", "zeros", "start"), wire("z", "value", "zeros", "step"),
        wire("twenty", "value", "offs", "start"), wire("fifty", "value", "offs", "step"),
        wire("twenty", "value", "twenties", "start"), wire("z", "value", "twenties", "step"),
        wire("five", "value", "hs", "start"), wire("five", "value", "hs", "step"),
        wire("xs", "values", "p0", "x"), wire("zeros", "values", "p0", "y"),
        wire("offs", "values", "p1", "x"), wire("twenties", "values", "p1", "y"),
        wire("p0", "point", "rect", "corner"), wire("p1", "point", "rect", "opposite"),
        wire("rect", "curve", "ex", "curve"), wire("hs", "values", "ex", "height"),
        wire("ex", "solid", "d", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(3);
    const hs = (r.entities as SolidEntity[])
      .map((s) => (s.primitive as { height: number }).height).sort((a, b) => a - b);
    expect(hs).toEqual([5, 10, 15]);
  });
});

describe("3D solid primitives, operations, boolean, fillet, and chamfer nodes", () => {
  it("builds box, cylinder, cone (with & without topRadius), sphere, and solidMove", () => {
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }),
        node("ten", "number", { value: 10 }),
        node("twenty", "number", { value: 20 }),
        node("five", "number", { value: 5 }),
        node("two", "number", { value: 2 }),
        node("p", "point"),
        node("dz", "vector3"),
        node("b", "box"),
        node("c", "cylinder"),
        node("k0", "cone"),
        node("k1", "cone"),
        node("sp", "sphere"),
        node("mv", "solidMove"),
        node("d1", "draw"),
        node("d2", "draw"),
        node("d3", "draw"),
        node("d4", "draw"),
        node("d5", "draw"),
      ],
      wires: [
        wire("z", "value", "p", "x"), wire("z", "value", "p", "y"),
        wire("z", "value", "dz", "dx"), wire("z", "value", "dz", "dy"), wire("ten", "value", "dz", "dz"),
        wire("p", "point", "b", "at"), wire("twenty", "value", "b", "length"), wire("ten", "value", "b", "width"), wire("five", "value", "b", "height"),
        wire("p", "point", "c", "at"), wire("five", "value", "c", "radius"), wire("ten", "value", "c", "height"),
        wire("p", "point", "k0", "at"), wire("five", "value", "k0", "radius"), wire("ten", "value", "k0", "height"),
        wire("p", "point", "k1", "at"), wire("five", "value", "k1", "radius"), wire("two", "value", "k1", "topRadius"), wire("ten", "value", "k1", "height"),
        wire("p", "point", "sp", "at"), wire("five", "value", "sp", "radius"),
        wire("sp", "solid", "mv", "solid"), wire("dz", "vector", "mv", "by"),
        wire("b", "solid", "d1", "solid"), wire("c", "solid", "d2", "solid"),
        wire("k0", "solid", "d3", "solid"), wire("k1", "solid", "d4", "solid"),
        wire("mv", "solid", "d5", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    const kinds = (r.entities as SolidEntity[]).map((s) => s.primitive.kind);
    expect(kinds).toEqual(["box", "cylinder", "cone", "cone", "sphere"]);
    expect((r.entities[2] as SolidEntity).primitive).toMatchObject({ kind: "cone", topRadius: 0 });
    expect((r.entities[3] as SolidEntity).primitive).toMatchObject({ kind: "cone", topRadius: 2 });
    expect((r.entities[4] as SolidEntity).elevation).toBe(10);
  });

  it("builds revolve, sweep, and loft (via collectCurves) with clear refusals", () => {
    // revolve: rectangle shifted right of X=0..10 revolved about Y-axis
    const rev = run({
      nodes: [
        node("ten", "number", { value: 10 }), node("twenty", "number", { value: 20 }),
        node("zero", "number", { value: 0 }),
        node("a", "point"), node("b", "point"),
        node("ax0", "point"), node("ax1", "point"),
        node("rect", "rectangle"), node("rev", "revolve"), node("d", "draw"),
      ],
      wires: [
        wire("ten", "value", "a", "x"), wire("zero", "value", "a", "y"),
        wire("twenty", "value", "b", "x"), wire("ten", "value", "b", "y"),
        wire("a", "point", "rect", "corner"), wire("b", "point", "rect", "opposite"),
        wire("zero", "value", "ax0", "x"), wire("zero", "value", "ax0", "y"),
        wire("zero", "value", "ax1", "x"), wire("ten", "value", "ax1", "y"),
        wire("rect", "curve", "rev", "curve"),
        wire("ax0", "point", "rev", "axisStart"), wire("ax1", "point", "rev", "axisEnd"),
        wire("rev", "solid", "d", "solid"),
      ],
    });
    expect(rev.refusal).toBeNull();
    expect((rev.entities[0] as SolidEntity).primitive.kind).toBe("revolution");

    // sweep: circle along a line
    const sw = run({
      nodes: [
        node("z", "number", { value: 0 }), node("two", "number", { value: 2 }),
        node("fifty", "number", { value: 50 }),
        node("o", "point"), node("p1", "point"),
        node("c", "circle"), node("path", "line"),
        node("sw", "sweep", { aligned: true, scale: 1, twist: 0 }), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        wire("fifty", "value", "p1", "x"), wire("z", "value", "p1", "y"),
        wire("o", "point", "c", "centre"), wire("two", "value", "c", "radius"),
        wire("o", "point", "path", "start"), wire("p1", "point", "path", "end"),
        wire("c", "curve", "sw", "profile"), wire("path", "curve", "sw", "path"),
        wire("sw", "solid", "d", "solid"),
      ],
    });
    expect(sw.refusal).toBeNull();
    expect((sw.entities[0] as SolidEntity).primitive.kind).toBe("sweep");

    // loft: two circles at z=0 and z=15 via collectCurves
    const lf = run({
      nodes: [
        node("z", "number", { value: 0 }), node("r1", "number", { value: 10 }),
        node("r2", "number", { value: 5 }), node("h", "number", { value: 15 }),
        node("o", "point"), node("up", "vector3"),
        node("c1", "circle"), node("c2", "circle"), node("mv", "move"),
        node("col", "collectCurves"), node("loft", "loft"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        wire("z", "value", "up", "dx"), wire("z", "value", "up", "dy"), wire("h", "value", "up", "dz"),
        wire("o", "point", "c1", "centre"), wire("r1", "value", "c1", "radius"),
        wire("o", "point", "c2", "centre"), wire("r2", "value", "c2", "radius"),
        wire("c2", "curve", "mv", "curve"), wire("up", "vector", "mv", "by"),
        wire("c1", "curve", "col", "a"), wire("mv", "curve", "col", "b"),
        wire("col", "curves", "loft", "curves"), wire("loft", "solid", "d", "solid"),
      ],
    });
    expect(lf.refusal).toBeNull();
    expect((lf.entities[0] as SolidEntity).primitive.kind).toBe("loft");

    // loft with 1 curve refuses cleanly
    const lfBad = run({
      nodes: [
        node("z", "number", { value: 0 }), node("r1", "number", { value: 10 }),
        node("o", "point"), node("c1", "circle"),
        node("loft", "loft"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        wire("o", "point", "c1", "centre"), wire("r1", "value", "c1", "radius"),
        wire("c1", "curve", "loft", "curves"), wire("loft", "solid", "d", "solid"),
      ],
    });
    expect(lfBad.refusal?.key).toBe("graph.refuse.loftTooFew");
  });

  it("evaluates boolean (subtract, union, intersect) synchronously and refuses empty/noop/bad op", () => {
    const plateAndHole = (op: string, offsetX = 0) =>
      run({
        nodes: [
          node("z", "number", { value: 0 }),
          node("w", "number", { value: 20 }),
          node("h", "number", { value: 10 }),
          node("r", "number", { value: 4 }),
          node("ox", "number", { value: offsetX }),
          node("o", "point"), node("pCyl", "point"),
          node("b", "box"), node("c", "cylinder"),
          node("bool", "boolean", { op }), node("d", "draw"),
        ],
        wires: [
          wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
          wire("ox", "value", "pCyl", "x"), wire("z", "value", "pCyl", "y"),
          wire("o", "point", "b", "at"), wire("w", "value", "b", "length"), wire("w", "value", "b", "width"), wire("h", "value", "b", "height"),
          wire("pCyl", "point", "c", "at"), wire("r", "value", "c", "radius"), wire("h", "value", "c", "height"),
          wire("b", "solid", "bool", "a"), wire("c", "solid", "bool", "b"),
          wire("bool", "solid", "d", "solid"),
        ],
      });

    const sub = plateAndHole("subtract", 0);
    expect(sub.refusal).toBeNull();
    const subMesh = ((sub.entities[0] as SolidEntity).primitive as { kind: "boolean"; mesh: { verts: number[]; tris: number[] } }).mesh;
    // 20*20*10 = 4000 minus cylinder pi*16*10 (~502) -> ~3498
    const subVol = meshVolume(subMesh);
    expect(subVol).toBeGreaterThan(3450);
    expect(subVol).toBeLessThan(3550);

    const uni = plateAndHole("union", 30);
    expect(uni.refusal).toBeNull();
    expect((uni.entities[0] as SolidEntity).primitive.kind).toBe("boolean");

    const inter = plateAndHole("intersect", 0);
    expect(inter.refusal).toBeNull();
    const interMesh = ((inter.entities[0] as SolidEntity).primitive as { kind: "boolean"; mesh: { verts: number[]; tris: number[] } }).mesh;
    expect(meshVolume(interMesh)).toBeGreaterThan(480);

    expect(plateAndHole("subtract", 100).refusal?.key).toBe("graph.refuse.booleanNoOverlap");
    expect(plateAndHole("xor").refusal?.key).toBe("graph.refuse.booleanOp");

    // A - A -> empty
    const selfSub = run({
      nodes: [
        node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
        node("o", "point"), node("b", "box"),
        node("bool", "boolean", { op: "subtract" }), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        wire("o", "point", "b", "at"), wire("ten", "value", "b", "length"), wire("ten", "value", "b", "width"), wire("ten", "value", "b", "height"),
        wire("b", "solid", "bool", "a"), wire("b", "solid", "bool", "b"),
        wire("bool", "solid", "d", "solid"),
      ],
    });
    expect(selfSub.refusal?.key).toBe("graph.refuse.booleanEmpty");
  });

  it("evaluates fillet and chamfer nodes, and refuses sphere or oversized radius", () => {
    const r = run({
      nodes: [
        node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
        node("rad", "number", { value: 1 }),
        node("o", "point"), node("b", "box"), node("c", "cylinder"),
        node("fil", "fillet"), node("ch", "chamfer"), node("d1", "draw"), node("d2", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        wire("o", "point", "b", "at"), wire("ten", "value", "b", "length"), wire("ten", "value", "b", "width"), wire("ten", "value", "b", "height"),
        wire("o", "point", "c", "at"), wire("ten", "value", "c", "radius"), wire("ten", "value", "c", "height"),
        wire("b", "solid", "fil", "solid"), wire("rad", "value", "fil", "radius"),
        wire("c", "solid", "ch", "solid"), wire("rad", "value", "ch", "distance"),
        wire("fil", "solid", "d1", "solid"), wire("ch", "solid", "d2", "solid"),
      ],
    });
    expect(r.refusal).toBeNull();
    expect((r.entities as SolidEntity[]).map((s) => s.primitive.kind)).toEqual(["fillet", "chamfer"]);

    const badFil = run({
      nodes: [
        node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
        node("rad", "number", { value: 1 }), node("o", "point"), node("sp", "sphere"),
        node("fil", "fillet"), node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        wire("o", "point", "sp", "at"), wire("ten", "value", "sp", "radius"),
        wire("sp", "solid", "fil", "solid"), wire("rad", "value", "fil", "radius"),
        wire("fil", "solid", "d", "solid"),
      ],
    });
    expect(badFil.refusal?.key).toBe("graph.refuse.filletRefused");
  });

  it("drives parametric Components and round-trips through graphText & .amdr", () => {
    const graph: NodeGraph = {
      nodes: [
        node("z", "number", { value: 0 }),
        node("len", "number", { value: 20 }),
        node("h", "number", { value: 10 }),
        node("holeR", "number", { value: 3 }),
        node("filR", "number", { value: 1 }),
        node("o", "point"),
        node("b", "box"),
        node("fil", "fillet"),
        node("cyl", "cylinder"),
        node("cut", "boolean", { op: "subtract" }),
        node("d", "draw"),
      ],
      wires: [
        wire("z", "value", "o", "x"), wire("z", "value", "o", "y"),
        wire("o", "point", "b", "at"), wire("len", "value", "b", "length"), wire("len", "value", "b", "width"), wire("h", "value", "b", "height"),
        wire("b", "solid", "fil", "solid"), wire("filR", "value", "fil", "radius"),
        wire("o", "point", "cyl", "at"), wire("holeR", "value", "cyl", "radius"), wire("h", "value", "cyl", "height"),
        wire("fil", "solid", "cut", "a"), wire("cyl", "solid", "cut", "b"),
        wire("cut", "solid", "d", "solid"),
      ],
    };

    const def: BlockDefinition = {
      id: "blk-plate",
      name: "DrilledPlate",
      basePoint: { x: 0, y: 0 },
      entities: [],
      graph,
      params: { "holeR.value": 3, "filR.value": 1 },
    };

    const smallHole = componentContents(def, { params: { "holeR.value": 2 } })[0] as SolidEntity;
    const bigHole = componentContents(def, { params: { "holeR.value": 6 } })[0] as SolidEntity;
    const volSmall = meshVolume((smallHole.primitive as { kind: "boolean"; mesh: { verts: number[]; tris: number[] } }).mesh);
    const volBig = meshVolume((bigHole.primitive as { kind: "boolean"; mesh: { verts: number[]; tris: number[] } }).mesh);
    expect(volSmall).toBeGreaterThan(volBig + 900);

    // graphText round-trip
    const printed = printGraph(graph);
    const reparsed = parseGraph(printed);
    expect("graph" in reparsed).toBe(true);
    if ("graph" in reparsed) {
      const byId = (g: NodeGraph) => Object.fromEntries(g.nodes.map((n) => [n.id, n.type]));
      expect(byId(reparsed.graph)).toEqual(byId(graph));
      expect(reparsed.graph.wires).toHaveLength(graph.wires.length);
    }

    // .amdr serialize -> deserialize round-trip
    const dwg = new Drawing("d", "SolidGraph");
    dwg.setNodeGraph(graph);
    const dto = serialize(dwg);
    const { drawing: reopened } = deserialize(dto, "d2");
    expect(reopened.nodeGraph().nodes.map((n) => n.type)).toEqual(graph.nodes.map((n) => n.type));
    expect(reopened.nodeGraph().wires).toHaveLength(graph.wires.length);
  });
});
