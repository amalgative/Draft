import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import type { PolylineEntity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { graphEdit } from "../../engine/commands/graphCommands";
import type { SystemDefinition, SystemParameter } from "../../engine/system/systemDefinition";
import { currentValues } from "../../engine/system/systemParameters";
import { CONFIGURATIONS_FIELD, configurationsOf } from "../../engine/system/flexHarness";
import { DEPTH, HEIGHT, WIDTH, frameGraph, frameSystem } from "../../engine/system/__fixtures__/frameSystem";
import { flexCommand, flexTo, namedConfigCommand } from "./flexCommands";
import { flexTestCommand } from "./flexTestCommand";
import { nodeSetCommand } from "../graph/nodeCommands";
import { registry } from "../registry";

/**
 * ⛔⛔ *System Definition Spec* §3.3, §6 and §8, DRIVEN through the command
 * line exactly as a drafter or a script drives them — `FLEX Width 1200`,
 * `NAMEDCONFIG Wide`, `FLEXTEST` and Enter. §3.3: *"Nothing here is reachable
 * only by clicking … scriptable headless. The flex harness in §6 depends on it."*
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(system: SystemDefinition | null = frameSystem()) {
  const drawing = new Drawing("d", "Frame");
  if (system) drawing.setSystem(system);
  const r = graphEdit(drawing, frameGraph(), "Graph text");
  if ("refusal" in r) throw new Error(r.refusal.key);
  historyFor(drawing).execute(r.command);
  historyFor(drawing).clear();
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  const said = () => echoes.map((e) => e.text).join("\n");
  const errors = () => echoes.filter((e) => e.kind === "error").map((e) => e.text).join("\n");
  return { drawing, session, echoes, said, errors };
}

async function run(session: CommandSession, cmd: Parameters<CommandSession["run"]>[0], lines: readonly string[]) {
  const asked: string[] = [];
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    if (session.pendingPrompt) asked.push(session.pendingPrompt.prompt);
    session.submitText(l);
  }
  await settle();
  if (session.pendingPrompt) asked.push(session.pendingPrompt.prompt);
  if (!session.idle) session.cancel();
  await running;
  return asked;
}

function widthDrawn(d: Drawing): number {
  const rect = [...d.modelSpace().all()].find(
    (e): e is PolylineEntity => e.type === "polyline" && e.generatedBy !== undefined,
  )!;
  const xs = rect.vertices.map((v) => v.x);
  return Math.max(...xs) - Math.min(...xs);
}

describe("⛔⛔ the commands are registered, under the spec's names", () => {
  it("⛔ FLEX, NAMEDCONFIG and FLEXTEST resolve by the names §8 gives them", () => {
    expect(registry.resolve("flex")?.id).toBe("system.flex");
    expect(registry.resolve("namedconfig")?.id).toBe("system.namedConfig");
    expect(registry.resolve("flextest")?.id).toBe("system.flexTest");
  });
});

describe("⛔⛔ FLEX — set a parameter and regenerate (§8)", () => {
  it("⛔ by NAME, a length typed as the drawing types one, and the rectangle follows — one undo step", async () => {
    const h = harness();
    expect(widthDrawn(h.drawing)).toBe(900);
    await run(h.session, flexCommand, ["width", "1500"]);
    expect(h.errors()).toBe("");
    expect(widthDrawn(h.drawing)).toBe(1500);
    expect(currentValues(h.drawing.system!)["a-1"]).toBe(1500);
    expect(h.said()).toMatch(/Width is now 1500/);
    historyFor(h.drawing).undo();
    expect(widthDrawn(h.drawing)).toBe(900);
    expect(currentValues(h.drawing.system!)["a-1"]).toBe(900);
  });

  it("⛔ lists every parameter first, with its kind, scope, default and range", async () => {
    const h = harness();
    await run(h.session, flexCommand, []);
    expect(h.said()).toContain("Width = 900.0000 — a length, instance; default 900.0000, from 300.0000 to 2400.0000");
    expect(h.said()).toContain("Height = 2100.0000 — a length, type; default 2100.0000, from 1800.0000 to 2700.0000");
  });

  it("⛔⛔ a value outside the range is REFUSED at the prompt and re-asked — never clamped", async () => {
    const h = harness();
    const asked = await run(h.session, flexCommand, ["Width", "5000", "2000"]);
    expect(h.errors()).toMatch(/Width.*300.*2400/);
    expect(asked.filter((a) => a.startsWith("Width")).length).toBe(2);
    expect(widthDrawn(h.drawing)).toBe(2000);
  });

  it("⛔⛔ a DERIVED parameter names its formula and is not asked (§3.2)", async () => {
    const half: SystemParameter = {
      ...DEPTH, id: "a-4", name: "Half", drives: undefined, range: undefined, formula: "[a-1] / 2",
    };
    const h = harness(frameSystem([WIDTH, HEIGHT, DEPTH, half]));
    await run(h.session, flexCommand, ["Half"]);
    expect(h.errors()).toContain("Half is set by its formula: Width / 2 — flex what it reads instead.");
    // ...and flexing what it reads says the derived one followed.
    const h2 = harness(frameSystem([WIDTH, HEIGHT, DEPTH, half]));
    await run(h2.session, flexCommand, ["Width", "1200"]);
    expect(h2.said()).toContain("Half follows, at 600.0000 (its formula: Width / 2).");
  });

  it("⛔ an unknown name is refused by name and re-asked", async () => {
    const h = harness();
    await run(h.session, flexCommand, ["Girth"]);
    expect(h.errors()).toContain('No parameter is called "Girth".');
  });

  it("⛔ refuses on a drawing that is not a system, and on a system with no parameters", async () => {
    const plain = harness(null);
    await run(plain.session, flexCommand, []);
    expect(plain.errors()).toContain("not a system definition — NEWSYSTEM starts one");
    const empty = harness(frameSystem([]));
    await run(empty.session, flexCommand, []);
    expect(empty.errors()).toContain("has no parameters yet — PARAM adds one");
  });

  it("⛔⛔ a value the graph cannot run at is refused with the graph's reason, and NOTHING changes", () => {
    const h = harness();
    const g = h.drawing.nodeGraph();
    const r = graphEdit(
      h.drawing,
      {
        nodes: [...g.nodes, { id: "n9", type: "math", params: { op: "divide" } }],
        wires: [
          ...g.wires,
          { from: { node: "n7", socket: "value" }, to: { node: "n9", socket: "a" } },
          { from: { node: "n1", socket: "value" }, to: { node: "n9", socket: "b" } },
        ],
      },
      "Graph text",
    );
    if ("refusal" in r) throw new Error(r.refusal.key);
    historyFor(h.drawing).execute(r.command);
    const before = h.drawing.system;
    // 300 is the range's floor, so the prompt allows it; widen it to reach 0.
    h.drawing.setSystem(frameSystem([{ ...WIDTH, range: { min: 0, max: 2400 } }, HEIGHT, DEPTH]));
    const out = flexTo(h.drawing, historyFor(h.drawing), "a-1", 0);
    expect(out.ok).toBe(false);
    expect(!out.ok && out.reason.key).toBe("system.refuse.flex");
    expect(h.drawing.system).not.toBe(before);
    expect(currentValues(h.drawing.system!)["a-1"]).toBe(900);
  });
});

describe("⛔⛔ flexTo — the one door — refuses what FLEX's prompt would", () => {
  /**
   * ⚠ Asked DIRECTLY, not through FLEX: the prompt validates first, so a
   * refusal inside `flexTo` is unreachable from FLEX and reachable from the
   * panel and a script. A guard only seen through the prompt is one nobody
   * knows works (both survived the first mutation pass).
   */
  it("⛔ a derived parameter names its formula, and nothing changes", () => {
    const half: SystemParameter = { ...DEPTH, id: "a-4", name: "Half", drives: undefined, range: undefined, formula: "[a-1] / 2" };
    const h = harness(frameSystem([WIDTH, HEIGHT, DEPTH, half]));
    const before = h.drawing.system;
    const out = flexTo(h.drawing, historyFor(h.drawing), "a-4", 300);
    expect(out).toEqual({
      ok: false,
      reason: { key: "system.validate.derived", params: { name: "Half", formula: "Width / 2" } },
    });
    expect(h.drawing.system).toBe(before);
  });

  it("⛔ a value of the wrong type is refused by kind", () => {
    const h = harness();
    const out = flexTo(h.drawing, historyFor(h.drawing), "a-1", "wide");
    expect(!out.ok && out.reason.key).toBe("system.validate.wrongType");
    expect(historyFor(h.drawing).canUndo()).toBe(false);
  });
});

describe("⛔⛔ NAMEDCONFIG — save the current values as a test (§8)", () => {
  it("⛔ saves every non-derived value under the name, as one undo step", async () => {
    const h = harness(frameSystem([{ ...WIDTH, value: 2000 }, HEIGHT, DEPTH]));
    await run(h.session, namedConfigCommand, ["Wide"]);
    expect(configurationsOf(h.drawing.system!)).toEqual([
      { name: "Wide", values: { "a-1": 2000, "a-2": 2100, "a-3": 50 } },
    ]);
    expect(h.said()).toContain("Saved the configuration Wide — 3 values. FLEXTEST runs it.");
    historyFor(h.drawing).undo();
    expect(configurationsOf(h.drawing.system!)).toEqual([]);
    expect(h.drawing.system).not.toHaveProperty(CONFIGURATIONS_FIELD);
  });

  it("⛔ a DERIVED parameter's value is not saved — its formula owns it", async () => {
    const half: SystemParameter = { ...DEPTH, id: "a-4", name: "Half", drives: undefined, range: undefined, formula: "[a-1] / 2" };
    const h = harness(frameSystem([WIDTH, half]));
    await run(h.session, namedConfigCommand, ["Plain"]);
    expect(configurationsOf(h.drawing.system!)).toEqual([{ name: "Plain", values: { "a-1": 900 } }]);
  });

  it("⛔ a name already used asks before replacing, and No keeps it", async () => {
    const sys = { ...frameSystem(), [CONFIGURATIONS_FIELD]: [{ name: "Wide", values: { "a-1": 2000 } }] } as SystemDefinition;
    const h = harness(sys);
    await run(h.session, namedConfigCommand, ["wide", ""]);
    expect(configurationsOf(h.drawing.system!)[0]!.values).toEqual({ "a-1": 2000 });
    await run(h.session, namedConfigCommand, ["wide", "Yes"]);
    expect(configurationsOf(h.drawing.system!)).toEqual([
      { name: "Wide", values: { "a-1": 900, "a-2": 2100, "a-3": 50 } },
    ]);
  });

  it("⛔ Delete removes one by name", async () => {
    const sys = {
      ...frameSystem(),
      [CONFIGURATIONS_FIELD]: [{ name: "Wide", values: {} }, { name: "Tall", values: {} }],
    } as SystemDefinition;
    const h = harness(sys);
    await run(h.session, namedConfigCommand, ["Delete", "tall"]);
    expect(configurationsOf(h.drawing.system!).map((c) => c.name)).toEqual(["Wide"]);
  });
});

describe("⛔⛔ FLEXTEST — §6's harness at the command line", () => {
  it("⛔ Enter runs it and the report says what passed and what was NOT checked — and nothing changes", async () => {
    const h = harness();
    const handles = h.drawing.handleWatermark;
    const system = h.drawing.system;
    const graph = h.drawing.nodeGraph();
    await run(h.session, flexTestCommand, [""]);
    expect(h.said()).toContain("FLEXTEST Frame: 16 samples, 0 errors, 0 warnings.");
    expect(h.said()).toContain("Not checked: constraint failures and over-constraint");
    expect(h.said()).toContain("Not checked: reference planes crossing");
    expect(h.said()).toContain("Not checked: nesting cycles through other systems");
    expect(h.said()).toContain("Frame flexes: no errors.");
    // ⛔ Pure: the drawing is as it was, to the handle.
    expect(h.drawing.system).toBe(system);
    expect(h.drawing.nodeGraph()).toBe(graph);
    expect(h.drawing.handleWatermark).toBe(handles);
    expect(historyFor(h.drawing).canUndo()).toBe(false);
  });

  it("⛔ Samples changes how many it tries between min and max; an Error names the sample", async () => {
    const h = harness(frameSystem([{ ...WIDTH, range: { min: 0, max: 2400 } }, HEIGHT, DEPTH]));
    await run(h.session, flexTestCommand, ["Samples", "1", ""]);
    expect(h.said()).toContain("FLEXTEST Frame: 10 samples, 1 error, 0 warnings.");
    expect(h.errors()).toContain("Error — it draws nothing at Width = 0.0000, where the defaults draw something.");
    expect(h.errors()).toContain("Frame does not flex");
  });

  it("⛔ a parameter nothing reads is a warning by name", async () => {
    const spare: SystemParameter = { ...DEPTH, id: "a-9", name: "Spare", drives: undefined };
    const h = harness(frameSystem([WIDTH, spare]));
    await run(h.session, flexTestCommand, [""]);
    expect(h.said()).toContain("Warning — nothing reads Spare: it drives no graph input and no formula names it.");
    expect(h.said()).toContain("Frame flexes: no errors.");
  });
});

describe("⛔⛔ an input a system parameter drives is the PARAMETER's", () => {
  it("⛔ NODESET on it is refused, naming the parameter and FLEX", async () => {
    const h = harness();
    await run(h.session, nodeSetCommand, ["n1", "value", "7"]);
    expect(h.errors()).toContain("n1.value is set by the system parameter Width — FLEX changes it.");
    expect(widthDrawn(h.drawing)).toBe(900);
  });

  it("⛔ ...and a BROKEN binding owns nothing: NODESET takes the input, which the parameter never writes", async () => {
    // A Yes/No bound to a number input is a type mismatch — `drivenGraph` does
    // not apply it, so refusing NODESET would name an owner that never writes.
    const flag: SystemParameter = { id: "f-1", name: "Swing", kind: "yes/no", scope: "type", default: true, drives: "n1.value" };
    const h = harness(frameSystem([flag, HEIGHT, DEPTH]));
    await run(h.session, nodeSetCommand, ["n1", "value", "700"]);
    expect(h.errors()).toBe("");
    expect(widthDrawn(h.drawing)).toBe(700);
  });

  it("⛔ ...but an input no parameter drives still takes NODESET", async () => {
    const h = harness(frameSystem([HEIGHT, DEPTH]));
    await run(h.session, nodeSetCommand, ["n1", "value", "700"]);
    expect(h.errors()).toBe("");
    expect(widthDrawn(h.drawing)).toBe(700);
  });
});
