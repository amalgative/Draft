import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { insertCommand } from "./blockCommands";
import { componentEditCommand } from "./componentCommands";
import { componentParamCommand } from "./componentParamCommand";
import { componentStateCommand } from "./stateCommands";
import { makeBlockRefFields, type BlockDefinition, type ParamSchema } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, type BlockRefEntity, type Entity } from "../../engine/scene/entity";
import { componentContents, effectiveParams } from "../../engine/scene/component";
import { componentParamFields } from "../../engine/scene/properties";
import { worldComponentGrips } from "../../engine/scene/worldComponentGrips";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { doorComponent } from "../../engine/scene/__fixtures__/doorComponent";
import { CATALOG } from "../../i18n/catalog";

/**
 * `.amsys` §3.1's FORMULA, driven through the real commands: `COMPPARAM
 * Formula` sets and clears one, and every surface that could otherwise set a
 * derived parameter — INSERT, COMPEDIT, the Properties palette, a grip —
 * refuses to, and SAYS so (§3.2: *"not typeable. Attempting to type over it
 * names the formula that owns the field"*).
 *
 * ⚠ Width = Opening + 2·Frame = 40 + 6 = 46, not the door's default 36, so a
 * surface that silently fell back to the default reads as a wrong number.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

/** The door with Opening (n8) and Frame (n9) as unwired inputs; n0 and Height hidden so INSERT asks few. */
function framed(schema: Record<string, ParamSchema> = {}): BlockDefinition {
  const base = doorComponent();
  return {
    ...base,
    graph: {
      nodes: [
        ...base.graph!.nodes,
        { id: "n8", type: "number", params: { value: 40 } },
        { id: "n9", type: "number", params: { value: 3 } },
      ],
      wires: base.graph!.wires,
    },
    params: { ...base.params, "n8.value": 40, "n9.value": 3 },
    paramSchema: {
      "n0.value": { visible: false },
      "n1.value": { name: "Width" },
      "n2.value": { name: "Height", visible: false },
      "n8.value": { name: "Opening" },
      "n9.value": { name: "Frame" },
      ...schema,
    },
  };
}

/** The same, with Width's formula already stored — as `COMPPARAM Formula` stores it. */
const derived = (schema: Record<string, ParamSchema> = {}): BlockDefinition =>
  framed({ "n1.value": { name: "Width", formula: "n8.value + 2*n9.value" }, ...schema });

function harness(def: BlockDefinition = framed()) {
  const drawing = new Drawing("d", "D");
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  drawing.setBlock(def);
  const said = () => echoes.map((e) => e.text).join("\n");
  const errors = () => echoes.filter((e) => e.kind === "error").map((e) => e.text).join("\n");
  return { drawing, session, echoes, said, errors };
}

async function drive(session: CommandSession, lines: readonly string[]): Promise<string[]> {
  const asked: string[] = [];
  for (const l of lines) {
    await settle();
    const p = session.pendingPrompt;
    if (p) asked.push(p.prompt);
    session.submitText(l);
  }
  await settle();
  const last = session.pendingPrompt;
  if (last) asked.push(last.prompt);
  return asked;
}

async function run(session: CommandSession, cmd: Parameters<CommandSession["run"]>[0], lines: readonly string[]) {
  const running = session.run(cmd);
  const asked = await drive(session, lines);
  if (!session.idle) session.cancel();
  await running;
  return asked;
}

let refN = 0;
function placed(drawing: Drawing, params?: Record<string, number | string | boolean>): BlockRefEntity {
  const ref: BlockRefEntity = {
    id: `ref${++refN}`,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Door", pt(0, 0), params ? { params } : {}),
  };
  drawing.add(ref);
  drawing.setSelection([ref.id]);
  return ref;
}

const width = (drawing: Drawing, id: string): number => {
  const ref = drawing.get(id) as BlockRefEntity;
  const xs = componentContents(drawing.block("Door")!, ref).flatMap((e: Entity) =>
    e.type === "polyline" ? e.vertices.map((v) => v.x) : [],
  );
  return Math.max(...xs);
};

const fill = (key: keyof typeof CATALOG, vars: Record<string, string | number>): string =>
  Object.entries(vars).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), CATALOG[key] as string);

describe("COMPPARAM Formula — set, by NAME, stored by id", () => {
  it("sets Width = Opening + 2*Frame: every instance draws 46, and it is ONE undo", async () => {
    const { drawing, session, said } = harness();
    const ref = placed(drawing);
    await run(session, componentParamCommand, ["Width", "Formula", "Opening + 2*Frame"]);
    const def = drawing.block("Door")!;
    expect(def.paramSchema!["n1.value"].formula).toBe("n8.value + 2*n9.value");
    expect(width(drawing, ref.id)).toBe(46);
    expect(said()).toContain("Width = Opening + 2*Frame");
    expect(historyFor(drawing).entries().length).toBe(1);
    historyFor(drawing).undo();
    expect(drawing.block("Door")!.paramSchema!["n1.value"].formula).toBeUndefined();
    expect(width(drawing, ref.id)).toBe(36);
  });

  it("⚠⚠ an instance's OWN width is dropped in the same step, SAID, and UNDO brings it back", async () => {
    const { drawing, session, errors } = harness();
    const own = placed(drawing, { "n1.value": 50, "n8.value": 30 });
    await run(session, componentParamCommand, ["Width", "Formula", "Opening + 2*Frame"]);
    expect((drawing.get(own.id) as BlockRefEntity).params).toEqual({ "n8.value": 30 });
    expect(width(drawing, own.id)).toBe(36);
    expect(errors()).toContain(fill("compparam.echo.formulaOverrides.one", { count: 1, name: "Door", label: "Width" }));
    historyFor(drawing).undo();
    expect((drawing.get(own.id) as BlockRefEntity).params).toEqual({ "n1.value": 50, "n8.value": 30 });
  });

  it("⚠⚠ an unknown name is REFUSED by name, and nothing is stored", async () => {
    const { drawing, session, said } = harness();
    placed(drawing);
    await run(session, componentParamCommand, ["Width", "Formula", "Opening + Trim"]);
    expect(said()).toContain(fill("compparam.formula.unknown", { name: "Trim", component: "Door" }));
    expect(drawing.block("Door")!.paramSchema!["n1.value"].formula).toBeUndefined();
    expect(historyFor(drawing).entries().length).toBe(0);
  });

  it("⚠⚠ a cycle is REFUSED NAMING the cycle", async () => {
    const { drawing, session, said } = harness(framed({ "n8.value": { name: "Opening", formula: "n1.value - 6" } }));
    placed(drawing);
    await run(session, componentParamCommand, ["Width", "Formula", "Opening + 2*Frame"]);
    expect(said()).toContain(fill("compparam.formula.cycle", { cycle: "Width → Opening → Width" }));
    expect(drawing.block("Door")!.paramSchema!["n1.value"].formula).toBeUndefined();
  });

  it("a Yes/No is not offered Formula at all", async () => {
    const { drawing, session } = harness(framed({ "n6.on": { name: "Swing", visible: true } }));
    placed(drawing);
    const asked = await run(session, componentParamCommand, ["Swing"]);
    expect(asked[asked.length - 1]).not.toContain("Formula");
  });

  it("⚠ Enter at the prompt KEEPS the formula it shows, and says so", async () => {
    const { drawing, session, said } = harness(derived());
    placed(drawing);
    const asked = await run(session, componentParamCommand, ["Width", "Formula", ""]);
    expect(asked).toContain("Formula for Width <Opening + 2*Frame>");
    expect(said()).toContain(fill("compparam.echo.alreadyFormula", { label: "Width", formula: "Opening + 2*Frame" }));
    expect(historyFor(drawing).entries().length).toBe(0);
  });

  it("Clear: typeable again at the value it had — nothing moves", async () => {
    const { drawing, session, said } = harness(derived());
    const ref = placed(drawing, { "n9.value": 5 });
    await run(session, componentParamCommand, ["Width", "Formula", "Clear"]);
    const def = drawing.block("Door")!;
    expect(def.paramSchema!["n1.value"]).toEqual({ name: "Width" });
    expect(def.params!["n1.value"]).toBe(46);
    expect(said()).toContain(fill("compparam.echo.formulaCleared", { label: "Width", value: 46 }));
    // The instance whose Frame was 5 drew 50; with no formula it draws the default.
    expect(width(drawing, ref.id)).toBe(46);
  });

  it("⚠ a RENAME keeps the formula working, and it is shown under the new name", async () => {
    const { drawing, session, said } = harness(derived());
    const ref = placed(drawing);
    await run(session, componentParamCommand, ["Opening", "Name", "Clear opening"]);
    expect(width(drawing, ref.id)).toBe(46);
    await run(session, componentParamCommand, []);
    expect(said()).toContain(fill("compparam.echo.formulaRow", { label: "Width", formula: "[Clear opening] + 2*Frame" }));
  });

  it("⚠ Reset keeps the formula — it is not presentation", async () => {
    const { drawing, session } = harness(derived());
    placed(drawing);
    await run(session, componentParamCommand, ["Width", "Reset"]);
    expect(drawing.block("Door")!.paramSchema!["n1.value"]).toEqual({ formula: "n8.value + 2*n9.value" });
  });
});

describe("⚠⚠ COMPPARAM refuses what would break a formula", () => {
  it("Remove of a parameter a formula reads is REFUSED, naming the formula's parameter", async () => {
    const { drawing, session, errors } = harness(derived());
    placed(drawing);
    await run(session, componentParamCommand, ["Opening", "Remove"]);
    expect(errors()).toContain(fill("compparam.refuse.readByFormula", { label: "Opening", readers: "Width" }));
    expect("n8.value" in drawing.block("Door")!.params!).toBe(true);
    expect(historyFor(drawing).entries().length).toBe(0);
  });

  it("Kind away from length is REFUSED while the formula uses a foot mark", async () => {
    const { drawing, session, errors } = harness(
      derived({ "n1.value": { name: "Width", kind: "length", formula: "n8.value + 1'" } }),
    );
    placed(drawing);
    await run(session, componentParamCommand, ["Width", "Kind", "Number"]);
    expect(errors()).toContain(fill("compparam.refuse.kindMarks", { label: "Width" }));
    expect(drawing.block("Door")!.paramSchema!["n1.value"].kind).toBe("length");
  });
});

describe("the COMPPARAM listing says what a formula is — and when it does not work", () => {
  it("lists the formula under its row", async () => {
    const { drawing, session, said } = harness(derived());
    placed(drawing);
    await run(session, componentParamCommand, []);
    expect(said()).toContain(fill("compparam.echo.formulaRow", { label: "Width", formula: "Opening + 2*Frame" }));
  });

  it("⚠⚠ a formula that no longer works: an ERROR naming why, and the value is the default", async () => {
    const { drawing, session, errors } = harness(derived({ "n1.value": { name: "Width", formula: "n77.value + 1" } }));
    placed(drawing);
    await run(session, componentParamCommand, []);
    expect(errors()).toContain(
      fill("compparam.echo.formulaBroken", {
        label: "Width",
        value: 36,
        why: fill("compparam.formula.unknown", { name: "n77.value", component: "Door" }),
      }),
    );
  });

  it("⚠ `.amsys` §3.2's WARNING: a parameter nothing reads — and naming it in a formula clears it", async () => {
    const plain = harness();
    placed(plain.drawing);
    await run(plain.session, componentParamCommand, []);
    expect(plain.said()).toContain(fill("compparam.echo.noConsumer.other", { count: 2, names: "Opening, Frame" }));
    expect(plain.errors()).not.toContain("nothing reads");

    const used = harness(derived());
    placed(used.drawing);
    await run(used.session, componentParamCommand, []);
    expect(used.said()).not.toContain("nothing reads");
  });
});

describe("⚠⚠ a DERIVED parameter is not typeable anywhere a drafter could otherwise set it", () => {
  it("INSERT does not ask it, and SAYS what sets it", async () => {
    const { drawing, session, said } = harness(derived());
    const asked = await run(session, insertCommand, ["Door", "0,0", "50", ""]);
    expect(asked.some((a) => a.startsWith("Width"))).toBe(false);
    expect(asked.some((a) => a.startsWith("Opening"))).toBe(true);
    const ref = [...drawing.modelSpace().all()].find((e): e is BlockRefEntity => e.type === "blockref")!;
    expect(ref.params).toEqual({ "n8.value": 50 });
    expect(width(drawing, ref.id)).toBe(56);
    expect(said()).toContain(fill("component.echo.derived", { name: "Width", value: 56, formula: "Opening + 2*Frame" }));
  });

  it("COMPEDIT does not ask it, and an old override for it is dropped", async () => {
    const { drawing, session } = harness(derived());
    const ref = placed(drawing, { "n1.value": 99 });
    const asked = await run(session, componentEditCommand, ["", "5"]);
    expect(asked.some((a) => a.startsWith("Width"))).toBe(false);
    expect((drawing.get(ref.id) as BlockRefEntity).params).toEqual({ "n9.value": 5 });
    expect(width(drawing, ref.id)).toBe(50);
  });

  it("⚠ COMPEDIT on a component whose every shown parameter is derived is REFUSED, by name", async () => {
    const { drawing, session, errors } = harness(
      derived({ "n8.value": { name: "Opening", visible: false }, "n9.value": { name: "Frame", visible: false } }),
    );
    placed(drawing);
    await run(session, componentEditCommand, []);
    expect(errors()).toContain(fill("component.refuse.allDerived", { name: "Door" }));
    expect(historyFor(drawing).entries().length).toBe(0);
  });

  it("the Properties row is a READING that names the formula — not a box", () => {
    const def = derived();
    const row = componentParamFields(def).find((r) => r.field.label === "n1.value")!;
    expect(row.field.kind).toBe("reading");
    const drawing = new Drawing("d", "D");
    drawing.setBlock(def);
    const ref = placed(drawing, { "n8.value": 50 });
    if (row.field.kind !== "reading") throw new Error("not a reading");
    expect(row.field.get(ref)).toBe(fill("prop.componentFormula", { value: 56, formula: "Opening + 2*Frame" }));
    // Its INPUTS are still boxes.
    expect(componentParamFields(def).find((r) => r.field.label === "n8.value")!.field.kind).toBe("number");
  });

  it("⚠ no GRIP on it — and its INPUT gets one, because moving Opening moves the geometry", () => {
    const drawing = new Drawing("d", "D");
    drawing.setBlock(derived());
    const ref = placed(drawing);
    const keys = worldComponentGrips(ref, (id) => drawing.block(id)).map((g) => g.key);
    expect(keys).not.toContain("n1.value");
    expect(keys).toContain("n8.value");
    // Without the formula, Opening is wired to nothing and has no handle.
    const plain = new Drawing("p", "P");
    plain.setBlock(framed());
    expect(worldComponentGrips(placed(plain), (id) => plain.block(id)).map((g) => g.key)).not.toContain("n8.value");
  });

  it("⚠ COMPSTATE Save does not save a value for it", async () => {
    const { drawing, session } = harness(derived());
    placed(drawing, { "n8.value": 50 });
    await run(session, componentStateCommand, ["Save", "Wide"]);
    const state = drawing.block("Door")!.configurations!.find((c) => c.name === "Wide")!;
    expect("n1.value" in state.params).toBe(false);
    expect(state.params["n8.value"]).toBe(50);
    expect(effectiveParams(drawing.block("Door")!, { state: "Wide" })["n1.value"]).toBe(56);
  });
});
