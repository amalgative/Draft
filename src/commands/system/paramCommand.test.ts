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
import { paramCommand } from "./paramCommand";
import { flexCommand } from "./flexCommands";
import { registry } from "../registry";

/**
 * ⛔⛔ *System Definition Spec* §8's PARAM — Add and Remove, driven through the
 * command line. The S1 gate, *"a rectangle whose width is a parameter flexes
 * from the panel"*, from an EMPTY system: PARAM Add binds the width, FLEX moves
 * it, and the rectangle follows.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(system: SystemDefinition = frameSystem([])) {
  const drawing = new Drawing("d", "Frame");
  drawing.setSystem(system);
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
  return { drawing, session, said, errors };
}

async function run(session: CommandSession, cmd: Parameters<CommandSession["run"]>[0], lines: readonly string[]) {
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  if (!session.idle) session.cancel();
  await running;
}

function widthDrawn(d: Drawing): number {
  const rect = [...d.modelSpace().all()].find(
    (e): e is PolylineEntity => e.type === "polyline" && e.generatedBy !== undefined,
  )!;
  const xs = rect.vertices.map((v) => v.x);
  return Math.max(...xs) - Math.min(...xs);
}

describe("⛔⛔ PARAM Add — the S1 gate, from an empty system", () => {
  it("⛔ PARAM is registered under §8's name", () => {
    expect(registry.resolve("param")?.id).toBe("system.param");
  });

  it("⛔ the scope prompt SHOWS the default Enter takes — <Instance> (DRIVE ND1)", async () => {
    const h = harness();
    const running = h.session.run(paramCommand);
    // input, name, kind, range? min, max, default — then the scope is asked.
    for (const l of ["", "n1.value", "Width", "Length", "Yes", "300", "2400", ""]) {
      await settle();
      h.session.submitText(l);
    }
    await settle();
    // ⚠ The premise: this IS the scope question.
    expect(h.session.prompt).toContain("Scope of Width");
    expect(h.session.prompt).toBe("Scope of Width <Instance> [Type/Instance]: ");
    // …and Enter takes what it shows.
    h.session.submitText("");
    await settle();
    await running;
    expect(h.errors()).toBe("");
    expect(h.drawing.system!.parameters[0]!.scope).toBe("instance");
  });

  it("⛔⛔ binds a graph input, as a length with a range and a scope — and FLEX then moves the rectangle", async () => {
    const h = harness();
    // Every id the drawing's sequence hands out, so the parameter's can be
    // shown to be ONE OF THEM rather than merely handle-shaped.
    const minted: string[] = [];
    const mint = h.drawing.nextId.bind(h.drawing);
    h.drawing.nextId = () => {
      const id = mint();
      minted.push(id);
      return id;
    };
    // input, name, kind, range? min, max, default, scope
    await run(h.session, paramCommand, ["", "n1.value", "Width", "Length", "Yes", "300", "2400", "", "Type"]);
    expect(h.errors()).toBe("");
    const p = h.drawing.system!.parameters[0]!;
    expect(p).toMatchObject({
      name: "Width",
      kind: "length",
      scope: "type",
      default: 900,
      range: { min: 300, max: 2400 },
      drives: "n1.value",
    });
    // ⚠ The id is a HANDLE from the drawing's own sequence (§2.3) — MINTED,
    // so the sequence has passed it and nothing drawn later can take it.
    expect(minted).toContain(p.id);
    expect([...h.drawing.modelSpace().all()].map((e) => e.id)).not.toContain(p.id);
    expect(h.said()).toContain("it drives n1.value");
    await run(h.session, flexCommand, ["Width", "1500"]);
    expect(widthDrawn(h.drawing)).toBe(1500);
  });

  it("⛔ a default other than the node's number regenerates in the SAME step, and one undo takes both back", async () => {
    const h = harness();
    await run(h.session, paramCommand, ["", "n1.value", "Width", "", "", "1200", ""]);
    expect(h.errors()).toBe("");
    expect(widthDrawn(h.drawing)).toBe(1200);
    historyFor(h.drawing).undo();
    expect(h.drawing.system!.parameters).toEqual([]);
    expect(widthDrawn(h.drawing)).toBe(900);
  });

  it("⛔ a default outside the range it was just given is refused where it is typed", async () => {
    const h = harness();
    await run(h.session, paramCommand, ["", "n1.value", "Width", "Length", "Yes", "300", "2400", "5000", "1000", ""]);
    expect(h.errors()).toMatch(/Width.*300.*2400/);
    expect(h.drawing.system!.parameters[0]!.default).toBe(1000);
  });

  it("⛔ None makes a formula INPUT: a number nothing reads yet, and it says so", async () => {
    const h = harness();
    await run(h.session, paramCommand, ["", "None", "Opening", "", "", "40", ""]);
    const p = h.drawing.system!.parameters[0]!;
    expect(p).toMatchObject({ name: "Opening", kind: "number", default: 40, scope: "instance" });
    expect(p).not.toHaveProperty("drives");
    expect(h.said()).toContain("Nothing reads it until a formula names it.");
  });

  it("⛔ an input another parameter already drives is not offered, and a taken name is refused", async () => {
    const h = harness(frameSystem([WIDTH]));
    await run(h.session, paramCommand, ["Add", "n1.value"]);
    expect(h.errors()).toContain('"n1.value" is not a graph input free to drive');
    const h2 = harness(frameSystem([WIDTH]));
    await run(h2.session, paramCommand, ["Add", "n2.value", "width"]);
    expect(h2.errors()).toContain("already has a parameter called width");
  });

  it("⛔ a cancelled Add leaves nothing — not even a spent handle", async () => {
    const h = harness();
    const before = h.drawing.handleWatermark;
    await run(h.session, paramCommand, ["", "n1.value", "Width"]);
    expect(h.drawing.system!.parameters).toEqual([]);
    expect(h.drawing.handleWatermark).toBe(before);
  });
});

describe("⛔⛔ PARAM Remove", () => {
  it("⛔ removes one by name, and takes it out of every named configuration, in ONE step", async () => {
    const sys = {
      ...frameSystem([WIDTH, HEIGHT, DEPTH]),
      [CONFIGURATIONS_FIELD]: [{ name: "Wide", values: { "a-1": 2000, "a-2": 2100 } }],
    } as SystemDefinition;
    const h = harness(sys);
    await run(h.session, paramCommand, ["Remove", "height"]);
    expect(h.drawing.system!.parameters.map((p) => p.id)).toEqual(["a-1", "a-3"]);
    expect(configurationsOf(h.drawing.system!)).toEqual([{ name: "Wide", values: { "a-1": 2000 } }]);
    historyFor(h.drawing).undo();
    expect(h.drawing.system).toBe(sys);
  });

  it("⛔⛔ is REFUSED while a formula reads it, naming the formula", async () => {
    const half: SystemParameter = { ...DEPTH, id: "a-4", name: "Half", drives: undefined, range: undefined, formula: "[a-1] / 2" };
    const h = harness(frameSystem([WIDTH, half]));
    await run(h.session, paramCommand, ["Remove", "Width"]);
    expect(h.errors()).toContain("Width is read by the formula of Half");
    expect(h.drawing.system!.parameters).toHaveLength(2);
    expect(currentValues(h.drawing.system!)["a-1"]).toBe(900);
  });
});

describe("⛔⛔ PARAM Edit", () => {
  it("⛔ renames a parameter without breaking formulas that read it", async () => {
    const doubled: SystemParameter = { ...DEPTH, id: "a-4", name: "Double", drives: "n2.value", range: undefined, formula: "[a-1] * 2" };
    const h = harness(frameSystem([WIDTH, doubled]));
    await run(h.session, paramCommand, ["Edit", "Width", "Name", "Span"]);
    expect(h.errors()).toBe("");
    expect(h.drawing.system!.parameters[0]!.name).toBe("Span");
    await run(h.session, flexCommand, ["Span", "1000"]);
    expect(h.errors()).toBe("");
    expect(currentValues(h.drawing.system!)["a-1"]).toBe(1000);
    expect(h.drawing.nodeGraph().nodes.find((n) => n.id === "n2")!.params.value).toBe(2000);
  });

  it("⛔ refuses duplicate names across parameters on Name", async () => {
    const h = harness(frameSystem([WIDTH, HEIGHT]));
    await run(h.session, paramCommand, ["Edit", "Width", "Name", "height", "Span"]);
    expect(h.errors()).toContain("already has a parameter called height");
    expect(h.drawing.system!.parameters[0]!.name).toBe("Span");
  });

  it("⛔ edits Default and regenerates bound geometry in ONE undoable step", async () => {
    const h = harness(frameSystem([WIDTH]));
    await run(h.session, paramCommand, ["Edit", "Width", "Default", "1350"]);
    expect(h.errors()).toBe("");
    expect(h.drawing.system!.parameters[0]!.default).toBe(1350);
    expect(widthDrawn(h.drawing)).toBe(1350);
    historyFor(h.drawing).undo();
    expect(h.drawing.system!.parameters[0]!.default).toBe(900);
    expect(widthDrawn(h.drawing)).toBe(900);
  });

  it("⛔ sets and clears Formula, refuses cycles, and blocks Default while derived", async () => {
    const h = harness(frameSystem([WIDTH, HEIGHT]));
    await run(h.session, paramCommand, ["Edit", "Height", "Formula", "Width * 2.5"]);
    expect(h.errors()).toBe("");
    const derived = h.drawing.system!.parameters[1]!;
    expect(derived.formula).toBe("[a-1] * 2.5");
    expect(derived.default).toBe(2250);

    // Cycle refused, naming both parameters
    await run(h.session, paramCommand, ["Edit", "Width", "Formula", "Height / 2.5"]);
    expect(h.errors()).toContain("Width → Height → Width");

    // Default refused while formula-driven
    await run(h.session, paramCommand, ["Edit", "Height", "Default"]);
    expect(h.errors()).toContain("Height is set by");

    // Clear restores typeability at current value
    await run(h.session, paramCommand, ["Edit", "Height", "Formula", "Clear"]);
    expect(h.drawing.system!.parameters[1]!.formula).toBeUndefined();
    expect(h.drawing.system!.parameters[1]!.default).toBe(2250);
  });

  it("⛔ edits Kind (with integer check), Range, Scope, Drives, and Hide/Show", async () => {
    const nonWhole: SystemParameter = { ...WIDTH, default: 900.5 };
    const h = harness(frameSystem([nonWhole, HEIGHT]));
    await run(h.session, paramCommand, ["Edit", "Width", "Kind", "Integer"]);
    expect(h.errors()).toContain("whole number");
    expect(h.drawing.system!.parameters[0]!.kind).toBe("length");

    await run(h.session, paramCommand, ["Edit", "Width", "Default", "900"]);
    await run(h.session, paramCommand, ["Edit", "Width", "Kind", "Integer"]);
    expect(h.drawing.system!.parameters[0]!.kind).toBe("integer");

    await run(h.session, paramCommand, ["Edit", "Width", "Range", "400", "2000"]);
    expect(h.drawing.system!.parameters[0]!.range).toEqual({ min: 400, max: 2000 });

    await run(h.session, paramCommand, ["Edit", "Width", "Scope", "Instance"]);
    expect(h.drawing.system!.parameters[0]!.scope).toBe("instance");

    await run(h.session, paramCommand, ["Edit", "Width", "Drives", "None"]);
    expect(h.drawing.system!.parameters[0]!.drives).toBeUndefined();
    await run(h.session, paramCommand, ["Edit", "Width", "Drives", "n1.value"]);
    expect(h.drawing.system!.parameters[0]!.drives).toBe("n1.value");

    await run(h.session, paramCommand, ["Edit", "Width", "Hide"]);
    expect(h.drawing.system!.parameters[0]!.visible).toBe(false);
    await run(h.session, paramCommand, ["Edit", "Width", "Show"]);
    expect(h.drawing.system!.parameters[0]!.visible).toBeUndefined();
  });
});
