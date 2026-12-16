import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../scene/entity";
import type { SolidPrimitive } from "../scene/solid";
import type { BlockDefinition } from "../scene/block";
import { pt } from "../geometry/vec";
import type { NodeGraph } from "../graph/nodeGraph";
import type { SystemDefinition, SystemParameter } from "./systemDefinition";
import {
  CONFIGURATIONS_FIELD,
  DEFAULT_BETWEEN,
  flexBlocks,
  flexSamples,
  runFlexHarness,
  solidProblem,
  type FlexFinding,
} from "./flexHarness";
import { DEPTH, WIDTH, frameGraph, frameSystem } from "./__fixtures__/frameSystem";

/**
 * ⛔⛔ *System Definition Spec* §6 — the FLEX HARNESS, headless: which samples
 * it runs (§6.1), what it checks at each (§6.2), and what it says it did NOT
 * check because this build has no §4 framework and no §7 library.
 *
 * ⚠⚠ Every check is shown FIRING on a system built to break it, and the clean
 * frame is shown to pass — a check only ever seen passing is a check nobody
 * knows works.
 */

const errors = (f: readonly FlexFinding[]) => f.filter((x) => x.severity === "error");
const warnings = (f: readonly FlexFinding[]) => f.filter((x) => x.severity === "warning");
const run = (system: SystemDefinition, graph: NodeGraph = frameGraph(), extra = {}) =>
  runFlexHarness({ system, graph, now: () => 0, ...extra });

function solid(primitive: SolidPrimitive): SolidEntity {
  return { id: "s", type: "solid", layerId: "0", ...DEFAULT_APPEARANCE, at: pt(0, 0), rotation: 0, primitive };
}

describe("⛔⛔ §6.1's SAMPLES — one parameter at a time from the defaults, then the configurations", () => {
  it("⛔ the defaults, then each numeric parameter at min, the samples between, and max", () => {
    const { samples } = flexSamples(frameSystem([WIDTH]), 3);
    expect(samples.map((s) => s.label)).toEqual([
      { kind: "defaults" },
      { kind: "parameter", id: "a-1", value: 300 },
      { kind: "parameter", id: "a-1", value: 825 },
      { kind: "parameter", id: "a-1", value: 1350 },
      { kind: "parameter", id: "a-1", value: 1875 },
      { kind: "parameter", id: "a-1", value: 2400 },
    ]);
    // ⚠ One at a time FROM THE DEFAULTS: every other parameter sits at its default.
    const all = flexSamples(frameSystem(), DEFAULT_BETWEEN).samples;
    for (const s of all.slice(1)) {
      const moved = Object.entries(s.values).filter(([id, v]) => v !== frameSystem().parameters.find((p) => p.id === id)!.default);
      expect(moved.length, JSON.stringify(s.label)).toBe(1);
    }
    expect(all.length).toBe(1 + 3 * (2 + DEFAULT_BETWEEN));
  });

  it("⛔ from the DEFAULTS, not the current values an author last flexed to", () => {
    const { samples } = flexSamples(frameSystem([{ ...WIDTH, value: 1700 }]), 1);
    expect(samples[0]!.values["a-1"]).toBe(900);
  });

  it("⛔ the sample count between is configurable, and a value equal to the default is run once", () => {
    const p: SystemParameter = { ...WIDTH, default: 1350, range: { min: 300, max: 2400 } };
    const { samples } = flexSamples(frameSystem([p]), 1);
    expect(samples.map((s) => s.label)).toEqual([
      { kind: "defaults" },
      { kind: "parameter", id: "a-1", value: 300 },
      { kind: "parameter", id: "a-1", value: 2400 },
    ]);
  });

  it("⛔ an integer is sampled at WHOLE values, stepped inward at a limit that is not whole", () => {
    const count: SystemParameter = {
      id: "c-1", name: "Panes", kind: "integer", scope: "type", default: 2, range: { min: 0.4, max: 4.6 },
    };
    // ⚠ 0.4 ROUNDS to 0, below the range, and 4.6 to 5, above it — so a clamp
    // that is not stepped inward samples 0.4 and 4.6, values it cannot hold.
    const values = flexSamples(frameSystem([count]), 3).samples.slice(1).map((s) => s.values["c-1"]);
    // 0.4 + 4.2·2/4 is 2.4999…, which rounds to the default 2 and is not re-run.
    expect(values).toEqual([1, 4]);
    for (const v of values) expect(Number.isInteger(v)).toBe(true);
  });

  it("⛔ both values of a yes/no; a choice, a text, a derived and an unranged parameter are SAID not to be sampled", () => {
    const flag: SystemParameter = { id: "f-1", name: "Swing", kind: "yes/no", scope: "type", default: true };
    const choice: SystemParameter = { id: "f-2", name: "Hand", kind: "choice", scope: "type", default: "left" };
    const text: SystemParameter = { id: "f-3", name: "Mark", kind: "text", scope: "type", default: "W1" };
    const derived: SystemParameter = { ...DEPTH, id: "f-4", formula: "[a-1] / 2" };
    const open: SystemParameter = { ...DEPTH, id: "f-5", range: undefined };
    const r = flexSamples(frameSystem([WIDTH, flag, choice, text, derived, open]), 0);
    expect(r.samples.filter((s) => s.label.kind === "parameter" && s.label.id === "f-1").map((s) => s.values["f-1"]))
      .toEqual([false]);
    expect(r.unsampled).toEqual([
      { parameter: "f-2", reason: "choice" },
      { parameter: "f-3", reason: "text" },
      { parameter: "f-4", reason: "derived" },
      { parameter: "f-5", reason: "noRange" },
    ]);
  });

  it("⛔ then every NAMED CONFIGURATION, over the defaults", () => {
    const sys = {
      ...frameSystem(),
      [CONFIGURATIONS_FIELD]: [
        { name: "Wide", values: { "a-1": 2000 } },
        { name: "", values: {} },
        "not a row",
        { name: "Tall and wide", values: { "a-1": 2200, "a-2": 2600 } },
      ],
    } as SystemDefinition;
    const configs = flexSamples(sys, 0).samples.filter((s) => s.label.kind === "configuration");
    expect(configs.map((s) => s.label)).toEqual([
      { kind: "configuration", name: "Wide" },
      { kind: "configuration", name: "Tall and wide" },
    ]);
    expect(configs[1]!.values).toEqual({ "a-1": 2200, "a-2": 2600, "a-3": 50 });
  });

  it("⛔ a configuration's value for a DERIVED parameter is not used — its formula owns it (§3.2)", () => {
    const half: SystemParameter = { ...DEPTH, id: "f-4", name: "Half", drives: undefined, range: undefined, formula: "[a-1] / 2" };
    const sys = {
      ...frameSystem([WIDTH, half]),
      [CONFIGURATIONS_FIELD]: [{ name: "Odd", values: { "a-1": 2000, "f-4": 7 } }],
    } as SystemDefinition;
    const odd = flexSamples(sys, 0).samples.find((s) => s.label.kind === "configuration")!;
    expect(odd.values).toEqual({ "a-1": 2000, "f-4": 50 });
  });
});

describe("⛔⛔ §6.2's CHECKS", () => {
  it("⛔ a sound frame passes every check this build can make — and SAYS which it cannot", () => {
    const r = run(frameSystem());
    expect(r.findings).toEqual([]);
    expect(flexBlocks(r)).toBe(false);
    expect(r.samples.length).toBe(16);
    expect(r.notChecked).toEqual(["constraints", "referencePlanes", "nestedLibrary"]);
  });

  it("⛔⛔ REGENERATES at every sample — a value the graph refuses is an Error naming the sample", () => {
    const g = frameGraph();
    const divided: NodeGraph = {
      nodes: [...g.nodes, { id: "n9", type: "math", params: { op: "divide" } }, { id: "n10", type: "number", params: { value: 2 } }],
      wires: [
        ...g.wires,
        { from: { node: "n7", socket: "value" }, to: { node: "n9", socket: "a" } },
        { from: { node: "n10", socket: "value" }, to: { node: "n9", socket: "b" } },
      ],
    };
    const panes: SystemParameter = {
      id: "c-1", name: "Panes", kind: "integer", scope: "type", default: 2, range: { min: 0, max: 4 }, drives: "n10.value",
    };
    const r = run(frameSystem([WIDTH, panes]), divided);
    const e = errors(r.findings);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({
      check: "regenerate",
      refusal: { key: "graph.refuse.divideByZero" },
      sample: { label: { kind: "parameter", id: "c-1", value: 0 } },
    });
    expect(flexBlocks(r)).toBe(true);
  });

  it("⛔⛔ a sample that draws NOTHING where the defaults draw something is an Error", () => {
    const r = run(frameSystem([{ ...WIDTH, range: { min: 0, max: 2400 } }]));
    expect(errors(r.findings)).toEqual([
      expect.objectContaining({ check: "empty", sample: expect.objectContaining({ label: { kind: "parameter", id: "a-1", value: 0 } }) }),
    ]);
  });

  it("⛔ a CYCLIC formula is an Error naming the cycle; one that fails AT a sample names the sample", () => {
    const loopA: SystemParameter = { ...DEPTH, id: "f-1", name: "A", drives: undefined, formula: "[f-2] + 1" };
    const loopB: SystemParameter = { ...DEPTH, id: "f-2", name: "B", drives: undefined, formula: "[f-1] + 1" };
    const r1 = run(frameSystem([WIDTH, loopA, loopB]));
    expect(errors(r1.findings)).toEqual([
      { severity: "error", check: "formula", parameter: "f-1", problem: { kind: "cycle", path: ["f-1", "f-2", "f-1"] } },
      { severity: "error", check: "formula", parameter: "f-2", problem: { kind: "cycle", path: ["f-2", "f-1", "f-2"] } },
    ]);
    // Depth = 1000 / (Width - 300): fine everywhere but Width's minimum.
    const ratio: SystemParameter = { ...DEPTH, formula: "1000 / ([a-1] - 300)" };
    const r2 = run(frameSystem([WIDTH, ratio]));
    expect(errors(r2.findings)).toEqual([
      expect.objectContaining({
        check: "formula",
        parameter: "a-3",
        sample: expect.objectContaining({ label: { kind: "parameter", id: "a-1", value: 300 } }),
      }),
    ]);
  });

  it("⛔⛔ geometry stays MANIFOLD — a body whose profile crosses itself is an Error naming the solid", () => {
    // A component holding a BOWTIE extrusion, placed by the graph: the shape a
    // frame makes when its jamb passes its head.
    const bowtie: BlockDefinition = {
      id: "Bowtie",
      name: "Bowtie",
      basePoint: pt(0, 0),
      entities: [
        solid({ kind: "extrusion", profileId: "p", loop: [pt(0, 0), pt(10, 10), pt(10, 0), pt(0, 10), pt(0, 0)], height: 5 }),
      ],
    };
    const g = frameGraph();
    const placed: NodeGraph = {
      nodes: [...g.nodes, { id: "n9", type: "component", params: { name: "Bowtie", parameter: "" } }],
      wires: [...g.wires.filter((w) => w.to.node !== "n8" || w.to.socket !== "curve"),
        { from: { node: "n9", socket: "curve" }, to: { node: "n8", socket: "curve" } }],
    };
    const r = run(frameSystem([WIDTH]), placed, { definition: (id: string) => (id === "Bowtie" ? bowtie : undefined) });
    const m = errors(r.findings).filter((f) => f.check === "manifold");
    // At every sample — the bowtie does not move — and it is the FIRST solid drawn.
    expect(m.length).toBe(r.samples.length);
    expect(m[0]).toMatchObject({ problem: "selfIntersecting", solid: 1, sample: { label: { kind: "defaults" } } });
  });

  it("⛔ a system that nests ITSELF is an Error naming the cycle; longer cycles are said not to be checked", () => {
    const sys = frameSystem();
    const r = run({ ...sys, nested: [{ id: sys.id, version: 1 }] });
    expect(errors(r.findings)).toEqual([{ severity: "error", check: "nested", cycle: ["Frame", "Frame"] }]);
    expect(r.notChecked).toContain("nestedLibrary");
  });

  it("⛔ a parameter nothing reads is a WARNING (§3.2), and a broken binding says why", () => {
    const spare: SystemParameter = { ...DEPTH, id: "a-9", name: "Spare", drives: undefined };
    const gone: SystemParameter = { ...DEPTH, id: "a-8", name: "Gone", drives: "n42.value" };
    const r = run(frameSystem([WIDTH, spare, gone]));
    expect(warnings(r.findings)).toEqual([
      { severity: "warning", check: "consumer", parameter: "a-9" },
      { severity: "warning", check: "consumer", parameter: "a-8", binding: { kind: "noNode", node: "n42" } },
    ]);
    expect(flexBlocks(r), "a warning does not block").toBe(false);
  });

  it("⛔ a SLOW sample is a warning naming it, against a threshold the caller sets", () => {
    let t = 0;
    // Each regeneration reads the clock twice; the 3rd sample's pair is 900 ms apart.
    const reads = [0, 1, 1, 2, 2, 902];
    const r = run(frameSystem([WIDTH]), frameGraph(), {
      now: () => reads[t++] ?? 1000,
      thresholdMs: 500,
    });
    expect(warnings(r.findings)).toEqual([
      expect.objectContaining({ check: "slow", ms: 900, sample: expect.objectContaining({ label: { kind: "parameter", id: "a-1", value: 825 } }) }),
    ]);
  });

  it("⛔ a configuration naming a parameter the system no longer has is a warning", () => {
    const sys = { ...frameSystem([WIDTH]), [CONFIGURATIONS_FIELD]: [{ name: "Old", values: { "a-7": 3 } }] } as SystemDefinition;
    expect(warnings(run(sys).findings)).toEqual([
      { severity: "warning", check: "configuration", configuration: "Old", parameter: "a-7" },
    ]);
  });
});

describe("⛔ what counts as a MANIFOLD body", () => {
  it("⛔ every primitive the graph can make, and the common ones, pass", () => {
    const square = [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10), pt(0, 0)];
    const ell = [pt(0, 0), pt(10, 0), pt(10, 4), pt(4, 4), pt(4, 10), pt(0, 10), pt(0, 0)];
    for (const p of [
      { kind: "extrusion", profileId: "p", loop: square, height: 5 },
      { kind: "extrusion", profileId: "p", loop: ell, height: 3 },
      { kind: "box", length: 10, width: 6, height: 4 },
      { kind: "cylinder", radius: 5, height: 8 },
      // ⚠ A component can carry any stored body into a system's graph, so the
      // face check must not call a sound primitive open — an apex, a pole and
      // a tube are where a tessellation most often leaves a stray edge.
      { kind: "cone", radius: 5, topRadius: 0, height: 9 },
      { kind: "cone", radius: 5, topRadius: 2, height: 9 },
      { kind: "pyramid", sides: 5, radius: 5, topRadius: 0, height: 7 },
      { kind: "wedge", length: 10, width: 6, height: 4 },
      { kind: "sphere", radius: 5 },
      { kind: "torus", radius: 8, tubeRadius: 2 },
    ] as SolidPrimitive[]) {
      expect(solidProblem(solid(p)), p.kind).toBeNull();
    }
  });

  it("⛔ a crossing profile, a flat one and a zero height are not", () => {
    const bow = [pt(0, 0), pt(10, 10), pt(10, 0), pt(0, 10), pt(0, 0)];
    const flat = [pt(0, 0), pt(10, 0), pt(20, 0), pt(0, 0)];
    const square = [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10), pt(0, 0)];
    expect(solidProblem(solid({ kind: "extrusion", profileId: "p", loop: bow, height: 5 }))).toBe("selfIntersecting");
    expect(solidProblem(solid({ kind: "extrusion", profileId: "p", loop: flat, height: 5 }))).toBe("degenerate");
    expect(solidProblem(solid({ kind: "extrusion", profileId: "p", loop: square, height: 0 }))).toBe("degenerate");
    expect(solidProblem(solid({ kind: "extrusion", profileId: "p", loop: square, height: NaN }))).toBe("notFinite");
    // ⚠ A NaN in the PROFILE: the crossing test does not throw on one, it reports
    // crossings that are not there (`loopIsFinite`'s measured note) — so it must
    // be asked first, or the author is sent looking for a crossing.
    const nan = [pt(0, 0), pt(NaN, 0), pt(10, 10), pt(0, 10), pt(0, 0)];
    expect(solidProblem(solid({ kind: "extrusion", profileId: "p", loop: nan, height: 5 }))).toBe("notFinite");
  });

  it("⛔ a body whose faces do not close — one triangle from a file — is OPEN", () => {
    const sheet = solid({
      kind: "imported",
      mesh: { verts: [0, 0, 0, 10, 0, 0, 0, 10, 0], tris: [0, 1, 2] },
      plan: [[pt(0, 0), pt(10, 0), pt(0, 10)]],
      file: "sheet.stl",
      name: "",
      closed: false,
    } as SolidPrimitive);
    expect(solidProblem(sheet)).toBe("open");
  });

  it("samples every enumerated option of a choice parameter with a declared choices list", () => {
    const swing: SystemParameter = {
      id: "c-opt",
      name: "Swing",
      kind: "choice",
      scope: "type",
      default: "Left",
      choices: ["Left", "Right", "Double"],
    };
    const r = flexSamples(frameSystem([swing]), 0);
    const sampled = r.samples
      .filter((s) => s.label.kind === "parameter" && s.label.id === "c-opt")
      .map((s) => s.values["c-opt"]);
    expect(sampled).toEqual(["Right", "Double"]);
    expect(r.unsampled).toEqual([]);
  });
});
