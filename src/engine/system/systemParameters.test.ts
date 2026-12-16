import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import type { Entity, PolylineEntity } from "../scene/entity";
import { historyFor } from "../commands/historyFor";
import { graphEdit } from "../commands/graphCommands";
import { flexEdit } from "../commands/systemCommands";
import type { SystemDefinition, SystemParameter } from "./systemDefinition";
import {
  asDefinition,
  bindingProblem,
  currentValues,
  drivenGraph,
  findParameter,
  resolvedValues,
  shownFormula,
  systemFormulaProblem,
  unconsumedParameters,
  withCurrentValues,
} from "./systemParameters";
import { DEPTH, HEIGHT, WIDTH, frameGraph, frameSystem } from "./__fixtures__/frameSystem";

/**
 * ⛔⛔ *System Definition Spec* §3.3's LIVE FLEX, below the command line: what a
 * parameter's value IS (default, current, derived), what it DRIVES (the
 * drawing's graph, before §4), and the one step that changes a value and
 * regenerates what it drives.
 */

/** The x extent of the rectangle the frame's graph drew. */
function widthDrawn(d: Drawing): number {
  const rect = [...d.modelSpace().all()].find(
    (e): e is PolylineEntity => e.type === "polyline" && e.generatedBy !== undefined,
  );
  if (!rect) throw new Error("no rectangle drawn");
  const xs = rect.vertices.map((v) => v.x);
  return Math.max(...xs) - Math.min(...xs);
}

/** A system drawing whose graph has run once, at its record's values. */
function frameDrawing(system: SystemDefinition = frameSystem()): Drawing {
  const d = new Drawing("d1", "Frame");
  d.setSystem(system);
  const r = graphEdit(d, frameGraph(), "Graph text");
  if ("refusal" in r) throw new Error(r.refusal.key);
  historyFor(d).execute(r.command);
  historyFor(d).clear();
  return d;
}

const half: SystemParameter = {
  id: "a-4",
  name: "Half width",
  kind: "length",
  scope: "instance",
  default: 0,
  formula: "[a-1] / 2",
};

describe("⛔ a parameter's CURRENT value", () => {
  it("⛔ is its stored `value`, else its default — and a value of the wrong type reads as the default", () => {
    const sys = frameSystem([{ ...WIDTH, value: 1200 }, { ...HEIGHT, value: "tall" }, DEPTH]);
    expect(currentValues(sys)).toEqual({ "a-1": 1200, "a-2": 2100, "a-3": 50 });
  });

  it("⛔⛔ is stored SPARSELY: the default is not written, and a derived parameter never stores one", () => {
    const sys = frameSystem([WIDTH, HEIGHT, half]);
    const flexed = withCurrentValues(sys, { "a-1": 1500, "a-2": 2100, "a-4": 99 });
    expect(flexed.parameters.find((p) => p.id === "a-1")!.value).toBe(1500);
    expect(flexed.parameters.find((p) => p.id === "a-2")).not.toHaveProperty("value");
    expect(flexed.parameters.find((p) => p.id === "a-4")).not.toHaveProperty("value");
    // And flexed back, the row is exactly what it was before anyone flexed it.
    const back = withCurrentValues(flexed, { "a-1": 900 });
    expect(back.parameters[0]).toEqual(WIDTH);
    expect(sys.parameters[0], "the old record is untouched").toEqual(WIDTH);
  });

  it("⛔ a derived parameter is worked out from the others — a hyphenated id bracketed in its formula", () => {
    const sys = frameSystem([{ ...WIDTH, value: 1500 }, HEIGHT, half]);
    expect(resolvedValues(sys)["a-4"]).toBe(750);
    expect(shownFormula(sys, "a-4"), "shown by NAME, as a drafter reads it").toBe("Width / 2");
  });

  it("⛔ a cycle is named, by name, in reading order", () => {
    const a: SystemParameter = { ...half, formula: "[a-5] * 2" };
    const b: SystemParameter = { ...half, id: "a-5", name: "Other", formula: "[a-4] + 1" };
    const sys = frameSystem([WIDTH, a, b]);
    expect(systemFormulaProblem(sys, "a-4")).toEqual({ kind: "cycle", path: ["a-4", "a-5", "a-4"] });
  });

  it("finds a parameter by id, then by name, ignoring case", () => {
    const sys = frameSystem();
    expect(findParameter(sys, "A-2")?.name).toBe("Height");
    expect(findParameter(sys, "depth")?.id).toBe("a-3");
    expect(findParameter(sys, "  ")).toBeUndefined();
  });
});

describe("⛔⛔ what a parameter DRIVES — the drawing's graph, before §4", () => {
  it("⛔ writes each bound value into the input it names", () => {
    const g = drivenGraph(frameGraph(), frameSystem([{ ...WIDTH, value: 1234 }, HEIGHT, DEPTH]));
    expect(g.nodes.find((n) => n.id === "n1")!.params.value).toBe(1234);
    expect(g.nodes.find((n) => n.id === "n2")!.params.value).toBe(2100);
  });

  it("⛔ returns the SAME graph when nothing is driven — a drawing that is not a system is untouched", () => {
    const g = frameGraph();
    expect(drivenGraph(g, null)).toBe(g);
    expect(drivenGraph(g, frameSystem([{ ...WIDTH, drives: undefined }]))).toBe(g);
  });

  it("⛔⛔ a binding that does not reach the graph is NOT applied, and says why", () => {
    const g = frameGraph();
    expect(bindingProblem(g, { ...WIDTH, drives: "n99.value" })).toEqual({ kind: "noNode", node: "n99" });
    expect(bindingProblem(g, { ...WIDTH, drives: "n1.radius" })).toEqual({
      kind: "noSetting",
      node: "n1",
      setting: "radius",
    });
    expect(bindingProblem(g, { ...WIDTH, default: true, drives: "n1.value" })).toEqual({
      kind: "type",
      node: "n1",
      setting: "value",
    });
    expect(bindingProblem(g, { ...WIDTH, drives: "n1" })).toEqual({ kind: "malformed", drives: "n1" });
    expect(bindingProblem(g, WIDTH)).toBeNull();
    // ⚠ And a broken one writes nothing anywhere.
    const out = drivenGraph(g, frameSystem([{ ...WIDTH, value: 1500, drives: "n99.value" }]));
    expect(out).toBe(g);
  });

  it("⛔ a parameter with no consumer — no working binding, no formula naming it — is listed (§3.2)", () => {
    const g = frameGraph();
    const orphan: SystemParameter = { ...DEPTH, id: "a-9", name: "Spare", drives: undefined };
    const broken: SystemParameter = { ...DEPTH, id: "a-8", name: "Gone", drives: "n42.value" };
    const read: SystemParameter = { ...DEPTH, id: "a-7", name: "Read", drives: undefined };
    const reader: SystemParameter = { ...half, formula: "[a-7] * 3" };
    const sys = frameSystem([WIDTH, orphan, broken, read, reader]);
    expect(unconsumedParameters(sys, g).map((p) => p.id)).toEqual(["a-9", "a-8", "a-4"]);
  });
});

describe("⛔⛔ the system's RECORD is the one source of a driven input's value", () => {
  it("⛔ a graph edit that typed another number into a driven input draws the RECORD's value, and stores it", () => {
    const d = frameDrawing(frameSystem([{ ...WIDTH, value: 1500 }, HEIGHT, DEPTH]));
    expect(widthDrawn(d)).toBe(1500);
    const g = d.nodeGraph();
    const typedOver = {
      nodes: g.nodes.map((n) => (n.id === "n1" ? { ...n, params: { value: 7 } } : n)),
      wires: g.wires,
    };
    const r = graphEdit(d, typedOver, "Set number value");
    if ("refusal" in r) throw new Error(r.refusal.key);
    historyFor(d).execute(r.command);
    expect(widthDrawn(d)).toBe(1500);
    expect(d.nodeGraph().nodes.find((n) => n.id === "n1")!.params.value).toBe(1500);
  });

  it("⛔ a drawing that is NOT a system evaluates exactly what it is given", () => {
    const d = new Drawing("d1", "Plain");
    const r = graphEdit(d, frameGraph(), "Graph text");
    if ("refusal" in r) throw new Error(r.refusal.key);
    historyFor(d).execute(r.command);
    expect(widthDrawn(d)).toBe(900);
  });

  it("⛔ re-running the graph because something it reads moved uses the record too", () => {
    // A system opened from a file whose graph and record disagree: the graph
    // says 900, the record says 1800. A regeneration draws 1800.
    const d = new Drawing("d1", "Frame");
    d.setNodeGraph(frameGraph());
    d.setSystem(frameSystem([{ ...WIDTH, value: 1800 }, HEIGHT, DEPTH]));
    (d as unknown as { regenerateGraph(): void }).regenerateGraph();
    expect(widthDrawn(d)).toBe(1800);
  });
});

describe("⛔⛔ FLEX — one value, regenerated, ONE undo step (§3.3)", () => {
  it("⛔ moves the record, the graph and the geometry together, and one undo puts all three back", () => {
    const d = frameDrawing();
    const before = d.system!;
    const graphBefore = d.nodeGraph();
    const entitiesBefore = [...d.modelSpace().all()].map((e) => e.id).sort();
    expect(widthDrawn(d)).toBe(900);

    const r = flexEdit(d, before, withCurrentValues(before, { "a-1": 1500 }), "Flex");
    if ("refusal" in r) throw new Error(r.refusal.key);
    historyFor(d).execute(r.command);
    expect(widthDrawn(d)).toBe(1500);
    expect(currentValues(d.system!)["a-1"]).toBe(1500);
    expect(d.nodeGraph().nodes.find((n) => n.id === "n1")!.params.value).toBe(1500);
    // The SOLID followed too — the extrusion's profile is the rectangle.
    const solid = [...d.modelSpace().all()].find((e): e is Extract<Entity, { type: "solid" }> => e.type === "solid");
    expect(solid?.primitive.kind).toBe("extrusion");

    historyFor(d).undo();
    expect(d.system).toBe(before);
    expect(d.nodeGraph()).toBe(graphBefore);
    expect(widthDrawn(d)).toBe(900);
    expect([...d.modelSpace().all()].map((e) => e.id).sort()).toEqual(entitiesBefore);
  });

  it("⛔⛔ a value the graph cannot run at is REFUSED, and nothing changes", () => {
    // Width drives a DIVISOR as well — a math node dividing by it refuses at 0.
    const d = frameDrawing();
    const g = d.nodeGraph();
    const divided = {
      nodes: [...g.nodes, { id: "n9", type: "math", params: { op: "divide" } }],
      wires: [
        ...g.wires,
        { from: { node: "n7", socket: "value" }, to: { node: "n9", socket: "a" } },
        { from: { node: "n1", socket: "value" }, to: { node: "n9", socket: "b" } },
      ],
    };
    const e = graphEdit(d, divided, "Graph text");
    if ("refusal" in e) throw new Error(e.refusal.key);
    historyFor(d).execute(e.command);
    const before = d.system!;
    const r = flexEdit(d, before, withCurrentValues(before, { "a-1": 0 }), "Flex");
    expect(r).toEqual({ refusal: { key: "graph.refuse.divideByZero" } });
    expect(d.system).toBe(before);
    expect(widthDrawn(d)).toBe(900);
  });

  it("⛔ a system with no graph changes only its record", () => {
    const d = new Drawing("d1", "Frame");
    d.setSystem(frameSystem());
    const before = d.system!;
    const r = flexEdit(d, before, withCurrentValues(before, { "a-1": 1500 }), "Flex");
    if ("refusal" in r) throw new Error(r.refusal.key);
    historyFor(d).execute(r.command);
    expect(currentValues(d.system!)["a-1"]).toBe(1500);
    expect([...d.modelSpace().all()]).toEqual([]);
  });

  it("preserves area, volume, material, choice (with choices), and system-reference parameter kinds", () => {
    const sys = frameSystem([
      { id: "p-area", name: "GlazingArea", kind: "area", scope: "type", default: 1200, range: { min: 100 } },
      { id: "p-vol", name: "TankVol", kind: "volume", scope: "instance", default: 4500 },
      { id: "p-mat", name: "Finish", kind: "material", scope: "type", default: "m-oak" },
      { id: "p-ch", name: "Swing", kind: "choice", scope: "type", default: "Left", choices: ["Left", "Right"] },
      { id: "p-ref", name: "Hardware", kind: "system-reference", scope: "instance", default: "sys-lock-1" },
    ]);
    const decl = asDefinition(sys);
    expect(decl.paramSchema?.["p-area"]?.kind).toBe("area");
    expect(decl.paramSchema?.["p-vol"]?.kind).toBe("volume");
    expect(decl.paramSchema?.["p-mat"]?.kind).toBe("material");
    expect(decl.paramSchema?.["p-ch"]?.choices).toEqual(["Left", "Right"]);
    expect(decl.paramSchema?.["p-ref"]?.kind).toBe("system-reference");
  });
});
