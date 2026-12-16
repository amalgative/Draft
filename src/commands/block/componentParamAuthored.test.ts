import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { insertCommand } from "./blockCommands";
import { componentEditCommand } from "./componentCommands";
import { componentParamCommand } from "./componentParamCommand";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, type BlockRefEntity } from "../../engine/scene/entity";
import {
  conformNumber,
  declaredParameters,
  exposedParameters,
  kindOf,
} from "../../engine/scene/component";
import { componentParamFields } from "../../engine/scene/properties";
import { applyComponentGrip, worldComponentGrips } from "../../engine/scene/worldComponentGrips";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { doorComponent } from "../../engine/scene/__fixtures__/doorComponent";
import { CATALOG } from "../../i18n/catalog";
import { DEFAULT_UNITS, type UnitSettings } from "../../engine/units/units";
import { useSettingsStore } from "../../state/settingsStore";
import { PAPER_SIZES } from "../../engine/scene/layout";

/**
 * `.amsys` §3.1's second slice — an AUTHORED parameter list (`COMPPARAM Add`,
 * `COMPPARAM Remove`) and a stored `kind` (`COMPPARAM Kind`), driven through
 * the real commands.
 *
 * ⚠⚠ **What must NOT change is pinned first**: a component nobody authored —
 * every one in every existing file — declares exactly what it did.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(def: BlockDefinition = doorComponent()) {
  const drawing = new Drawing("d", "D");
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  drawing.setBlock(def);
  const said = () => echoes.map((e) => e.text).join("\n");
  return { drawing, session, echoes, said };
}

/** Answer prompts one at a time, recording what each one ASKED. */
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

let refN = 0;
function placed(drawing: Drawing, params?: Record<string, number | string | boolean>, select = true): BlockRefEntity {
  const ref: BlockRefEntity = {
    id: `ref${++refN}`,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Door", pt(0, 0), params ? { params } : {}),
  };
  drawing.add(ref);
  if (select) drawing.setSelection([ref.id]);
  return ref;
}

const units = (over: Partial<UnitSettings>) =>
  useSettingsStore.setState((s) => ({ units: { ...s.units, ...over } }));
afterEach(() => units(DEFAULT_UNITS));

async function compparam(session: CommandSession, lines: readonly string[]): Promise<string[]> {
  const running = session.run(componentParamCommand);
  const asked = await drive(session, lines);
  if (!session.idle) session.cancel();
  await running;
  return asked;
}

describe("⚠⚠ a component with NO authored list is exactly what it was", () => {
  it("declares every node input, and COMPPARAM Add has nothing to add and writes nothing", async () => {
    const { drawing, session, said } = harness();
    placed(drawing);
    const before = drawing.block("Door")!;
    await compparam(session, ["Add"]);
    expect(drawing.block("Door")).toBe(before);
    expect(said()).toContain(CATALOG["compparam.echo.nothingToAdd"].replace("{name}", "Door"));
    expect(historyFor(drawing).entries().length).toBe(0);
  });

  it("⚠⚠ Add on a component with no list, where an input is undeclared, AUTHORS the list", async () => {
    // A declared set that is missing an input — a file saved before a node was
    // added and never closed through BCLOSE.
    const partial = doorComponent();
    const { ["n7.op"]: _op, ...params } = partial.params!;
    const { drawing, session } = harness({ ...partial, params });
    placed(drawing);
    await compparam(session, ["Add", "n7.op", "Operation", ""]);
    const def = drawing.block("Door")!;
    expect(def.explicitParams).toBe(true);
    expect(def.params!["n7.op"]).toBe("add");
  });

  it("⚠ the listing does not claim the list is authored", async () => {
    const { drawing, session, said } = harness();
    placed(drawing);
    await compparam(session, []);
    expect(said()).not.toContain("declares its own parameters");
  });
});

describe("COMPPARAM Remove", () => {
  it("stops declaring one parameter and makes the list authored", async () => {
    const { drawing, session, said } = harness(doorComponent({ paramSchema: { "n2.value": { name: "Height" } } }));
    placed(drawing);
    await compparam(session, ["Height", "Remove"]);
    const def = drawing.block("Door")!;
    expect(def.explicitParams).toBe(true);
    expect(Object.keys(def.params!)).toEqual(["n0.value", "n1.value", "n6.on", "n7.op"]);
    expect(def.paramSchema).toBeUndefined();
    expect(said()).toContain("Height is no longer a parameter of \"Door\"");
  });

  it("⚠⚠ drops instance values in EVERY space and inside other definitions, keeps configurations by name, and is ONE undo", async () => {
    const { drawing, session, echoes } = harness(
      doorComponent({ configurations: [{ name: "Tall", params: { "n2.value": 96, "n1.value": 40 } }] }),
    );
    const own = placed(drawing, { "n2.value": 90, "n1.value": 42 });
    drawing.setBlock({
      id: "Wall",
      name: "Wall",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "w1",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("Door", pt(0, 0), { params: { "n2.value": 70 } }),
        } as BlockRefEntity,
      ],
    });
    const sheet = drawing.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(sheet.id);
    const onSheet = placed(drawing, { "n2.value": 88 }, false);
    drawing.setSelection([onSheet.id]);

    await compparam(session, ["n2.value", "Remove"]);
    const def = drawing.block("Door")!;
    expect(def.configurations).toEqual([{ name: "Tall", params: { "n1.value": 40 } }]);
    expect((drawing.get(own.id) as BlockRefEntity).params).toEqual({ "n1.value": 42 });
    expect((drawing.get(onSheet.id) as BlockRefEntity).params).toBeUndefined();
    expect((drawing.block("Wall")!.entities[0] as BlockRefEntity).params).toBeUndefined();
    const dropped = echoes.find((e) => e.text.includes("placed"))!;
    expect(dropped.text).toMatch(/^3 placed "Door" components/);
    expect(dropped.kind).toBe("error");
    expect(echoes.map((e) => e.text)).toContain("Configuration Tall no longer sets a removed parameter.");

    expect(historyFor(drawing).entries().length).toBe(1);
    historyFor(drawing).undo();
    const back = drawing.block("Door")!;
    expect(back.explicitParams).toBeUndefined();
    expect(back.params!["n2.value"]).toBe(80);
    expect(back.configurations).toEqual([{ name: "Tall", params: { "n2.value": 96, "n1.value": 40 } }]);
    expect((drawing.get(own.id) as BlockRefEntity).params).toEqual({ "n2.value": 90, "n1.value": 42 });
    expect((drawing.get(onSheet.id) as BlockRefEntity).params).toEqual({ "n2.value": 88 });
    expect((drawing.block("Wall")!.entities[0] as BlockRefEntity).params).toEqual({ "n2.value": 70 });
  });

  it("⚠⚠ an instance that never overrode draws EXACTLY as before — the default goes into the graph", async () => {
    // A file saved before BCLOSE re-declared: the node says 50, the declared
    // default says 36, and 36 is what every door draws.
    const stale = doorComponent();
    stale.graph = {
      ...stale.graph!,
      nodes: stale.graph!.nodes.map((n) => (n.id === "n1" ? { ...n, params: { value: 50 } } : n)),
    };
    const { drawing, session } = harness(stale);
    placed(drawing);
    await compparam(session, ["n1.value", "Remove"]);
    const def = drawing.block("Door")!;
    expect(def.graph!.nodes.find((n) => n.id === "n1")!.params.value).toBe(36);
  });
});

describe("COMPPARAM's listing", () => {
  it("⚠ says the list is authored, and shows a length in the drawing's units", async () => {
    units({ lengthType: "architectural" });
    const { drawing, session, said } = harness(
      doorComponent({ explicitParams: true, paramSchema: { "n1.value": { name: "Width", kind: "length" } } }),
    );
    placed(drawing);
    await compparam(session, []);
    expect(said()).toContain(CATALOG["compparam.echo.explicit"].replace("{name}", "Door"));
    expect(said()).toContain(`Width — n1.value = 3'-0"`);
  });
});

describe("COMPPARAM Add", () => {
  it("⚠⚠ declares a node input with a name, a KIND, a default and a range — one write, last in order, default in the GRAPH too", async () => {
    const { drawing, session, said } = harness();
    placed(drawing);
    await compparam(session, ["n2.value", "Remove"]);
    const asked = await compparam(session, ["Add", "n2.value", "Length", "Height", "84", "Yes", "60", "96"]);
    const def = drawing.block("Door")!;
    expect(Object.keys(def.params!)).toEqual(["n0.value", "n1.value", "n6.on", "n7.op", "n2.value"]);
    expect(def.params!["n2.value"]).toBe(84);
    expect(def.graph!.nodes.find((n) => n.id === "n2")!.params.value).toBe(84);
    expect(def.paramSchema!["n2.value"]).toEqual({ name: "Height", kind: "length", range: { min: 60, max: 96 } });
    // The default was asked BY NAME, the way INSERT will ask it.
    expect(asked.some((p) => p.startsWith("Height <"))).toBe(true);
    expect(said()).toContain("Height (n2.value) is now a parameter of \"Door\": a length, 84.0000 by default.");
    // Remove, then Add: two undo steps.
    expect(historyFor(drawing).entries().length).toBe(2);
  });

  it("⚠ the stored entities follow a default that MOVED", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    await compparam(session, ["n1.value", "Remove"]);
    await compparam(session, ["Add", "n1.value", "", "", "48", "No"]);
    const def = drawing.block("Door")!;
    const xs = def.entities.flatMap((e) => (e.type === "polyline" ? e.vertices.map((v) => v.x) : []));
    expect(Math.max(...xs)).toBe(48);
  });

  it("⚠ an added Yes/No is SHOWN — the author asked for it by name", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    await compparam(session, ["n6.on", "Remove"]);
    await compparam(session, ["Add", "n6.on", "Swing", ""]);
    const def = drawing.block("Door")!;
    expect(def.paramSchema!["n6.on"]).toEqual({ name: "Swing", visible: true });
    expect(exposedParameters(def).map((p) => p.id)).toContain("n6.on");
  });

  it("offers only inputs that are NOT parameters, and refuses anything else", async () => {
    const { drawing, session, said } = harness();
    placed(drawing);
    await compparam(session, ["n2.value", "Remove"]);
    const asked = await compparam(session, ["Add", "n1.value", "n2.value"]);
    expect(said()).toContain(CATALOG["compparam.validate.notInput"].replace("{text}", "n1.value").replace("{name}", "Door"));
    expect(asked.filter((p) => p === CATALOG["compparam.prompt.input"])).toHaveLength(2);
  });

  it("⚠ Integer on a number that is not whole is REFUSED, not rounded", async () => {
    const def = doorComponent();
    def.graph = {
      ...def.graph!,
      nodes: def.graph!.nodes.map((n) => (n.id === "n2" ? { ...n, params: { value: 80.5 } } : n)),
    };
    def.params = { ...def.params, "n2.value": 80.5 };
    const { drawing, session, echoes } = harness(def);
    placed(drawing);
    await compparam(session, ["n2.value", "Remove"]);
    await compparam(session, ["Add", "n2.value", "Integer"]);
    expect("n2.value" in drawing.block("Door")!.params!).toBe(false);
    expect(echoes[echoes.length - 1].kind).toBe("error");
  });

  it("⚠⚠ a name that `Add` would swallow is refused — at Add and at Name", async () => {
    const { drawing, session, said } = harness();
    placed(drawing);
    await compparam(session, ["n1.value", "Name", "A", "Width"]);
    expect(drawing.block("Door")!.paramSchema!["n1.value"]).toEqual({ name: "Width" });
    expect(said()).toContain("\"A\" would be read as Add");
  });

  it("⚠ an EMPTIED authored list is still a component COMPPARAM can Add to", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    for (const id of ["n0.value", "n1.value", "n2.value", "n6.on", "n7.op"]) {
      await compparam(session, [id, "Remove"]);
    }
    expect(drawing.block("Door")!.params).toEqual({});
    await compparam(session, ["Add", "n1.value", "", "Width", "", "No"]);
    expect(drawing.block("Door")!.params).toEqual({ "n1.value": 36 });
  });
});

describe("§3.1's KIND — how every surface asks and shows a number", () => {
  const ft = { lengthType: "architectural" as const, fractionDenominator: 16 };

  it("kindOf: a stored kind that fits is obeyed; one that does not, or is unknown, is ignored", () => {
    expect(kindOf(36, "length")).toBe("length");
    expect(kindOf(36, "area")).toBe("area");
    expect(kindOf(36, "volume")).toBe("volume");
    expect(kindOf(36, "currency")).toBe("number");
    expect(kindOf("Oak", "material")).toBe("material");
    expect(kindOf("Left", "choice")).toBe("choice");
    expect(kindOf("sys-1", "system-reference")).toBe("system-reference");
    expect(kindOf(true, "length")).toBe("yes/no");
    expect(kindOf("add", "integer")).toBe("text");
    expect(kindOf(36, undefined)).toBe("number");
    // A number cannot become text or a Yes/No by a stored word.
    expect(kindOf(36, "text")).toBe("number");
    expect(kindOf(36, "yes/no")).toBe("number");
  });

  it("⚠⚠ a LENGTH is asked in the drawing's units and read by its parser", async () => {
    units(ft);
    const { drawing, session } = harness(doorComponent({ paramSchema: { "n1.value": { name: "Width", kind: "length" } } }));
    const running = session.run(insertCommand);
    const asked = await drive(session, ["Door", "0,0", "", `3'6"`, ""]);
    await running;
    expect(asked[3]).toBe(`Width <3'-0">`);
    const ref = [...drawing.modelSpace().all()].find((e): e is BlockRefEntity => e.type === "blockref")!;
    expect(ref.params).toEqual({ "n1.value": 42 });
  });

  it("⚠ a length's range is SAID in the drawing's units", async () => {
    units(ft);
    const { drawing, session, said } = harness(
      doorComponent({ paramSchema: { "n1.value": { name: "Width", kind: "length", range: { min: 24, max: 48 } } } }),
    );
    placed(drawing);
    const running = session.run(componentEditCommand);
    await drive(session, ["", `5'`, `3'2"`, ""]);
    await running;
    expect(said()).toContain(`Width must be from 2'-0" to 4'-0".`);
    expect((drawing.get(`ref${refN}`) as BlockRefEntity).params).toEqual({ "n1.value": 38 });
  });

  it("⚠⚠ an INTEGER refuses 2.5 at a prompt", async () => {
    const { drawing, session, said } = harness(doorComponent({ paramSchema: { "n1.value": { kind: "integer" } } }));
    placed(drawing);
    const running = session.run(componentEditCommand);
    const asked = await drive(session, ["", "2.5", "3", ""]);
    await running;
    expect(asked.filter((p) => p.includes("<36>"))).toHaveLength(2);
    expect(said()).toContain("must be a whole number");
    expect((drawing.get(`ref${refN}`) as BlockRefEntity).params).toEqual({ "n1.value": 3 });
  });

  it("⚠⚠ an ANGLE takes §8.1's syntax, is stored in DEGREES, and Enter keeps the exact value", async () => {
    const def = doorComponent({ paramSchema: { "n1.value": { name: "Swing", kind: "angle", range: { max: 90 } } } });
    def.params = { ...def.params, "n1.value": 100 / 3 };
    const { drawing, session, said } = harness(def);
    placed(drawing);
    let running = session.run(componentEditCommand);
    let asked = await drive(session, ["", "", ""]);
    await running;
    expect(asked[1]).toBe("Swing <33.33°>");
    // Enter on the ROUNDED text kept the exact third: nothing to store.
    expect((drawing.get(`ref${refN}`) as BlockRefEntity).params).toBeUndefined();

    running = session.run(componentEditCommand);
    asked = await drive(session, ["", "100", `45d30'`, ""]);
    await running;
    expect(said()).toContain("Swing must be at most 90.00°.");
    expect((drawing.get(`ref${refN}`) as BlockRefEntity).params).toEqual({ "n1.value": 45.5 });
  });

  it("COMPPARAM Kind sets a kind, and Number takes it away again (sparse)", async () => {
    const { drawing, session, said } = harness();
    placed(drawing);
    await compparam(session, ["n1.value", "Kind", "Length"]);
    expect(drawing.block("Door")!.paramSchema).toEqual({ "n1.value": { kind: "length" } });
    expect(said()).toContain("is now a length.");
    await compparam(session, ["n1.value", "Kind", "Number"]);
    expect(drawing.block("Door")!.paramSchema).toBeUndefined();
  });

  it("⚠ Kind is not OFFERED on a Yes/No", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, ["n6.on"]);
    const keywords = session.pendingPrompt?.keywords ?? [];
    session.cancel();
    await running;
    expect(keywords).not.toContain("Kind");
    expect(keywords).toContain("Remove");
  });

  it("⚠⚠ the PALETTE: a length is a text row in the drawing's units, an integer is refused unless whole", () => {
    const def = doorComponent({
      paramSchema: { "n1.value": { kind: "length" }, "n2.value": { kind: "integer", range: { max: 90 } }, "n0.value": { kind: "angle" } },
    });
    const drawing = new Drawing("d", "D");
    drawing.setBlock(def);
    const ref = placed(drawing);
    const rows = componentParamFields(def, { ...DEFAULT_UNITS, ...ft });
    const width = rows.find((r) => r.field.label === "n1.value")!.field;
    expect(width.kind).toBe("text");
    if (width.kind !== "text") return;
    expect(width.get(ref)).toBe(`3'-0"`);
    expect((width.set(ref, `3'6"`) as BlockRefEntity).params).toEqual({ "n1.value": 42 });
    expect(width.set(ref, "wide")).toBeNull();

    const angle = rows.find((r) => r.field.label === "n0.value")!.field;
    if (angle.kind !== "text") throw new Error("an angle row is text");
    expect((angle.set(ref, `45d30'`) as BlockRefEntity).params).toEqual({ "n0.value": 45.5 });

    const countRow = rows.find((r) => r.field.label === "n2.value")!;
    const count = countRow.field;
    if (count.kind !== "number") throw new Error("an integer row is a number");
    // ⚠⚠ REFUSED and SAID, not rounded or clamped (0.6.4 drive test, D4): a box
    // can be typed into again, which is the difference from a grip.
    expect(count.set(ref, 12.6)).toBeNull();
    expect(countRow.refusal?.("12.6")).toBe("y (n2) must be a whole number.");
    expect(count.set(ref, 120)).toBeNull();
    expect(countRow.refusal?.("120")).toBe("y (n2) must be at most 90.");
    expect((count.set(ref, 12) as BlockRefEntity).params).toEqual({ "n2.value": 12 });
    expect(countRow.refusal?.("12")).toBeNull();
  });

  it("⚠⚠ the PALETTE: a LENGTH past its range is refused, its limits said in the drawing's units", () => {
    const def = doorComponent({
      paramSchema: { "n1.value": { name: "Width", kind: "length", range: { min: 24, max: 48 } } },
    });
    const drawing = new Drawing("d", "D");
    drawing.setBlock(def);
    const ref = placed(drawing);
    const row = componentParamFields(def, { ...DEFAULT_UNITS, ...ft }).find((r) => r.field.label === "n1.value")!;
    const width = row.field;
    if (width.kind !== "text") throw new Error("a length row is text");
    expect(width.set(ref, `5'`)).toBeNull();
    expect(row.refusal?.(`5'`)).toBe(`Width must be from 2'-0" to 4'-0".`);
    expect((width.set(ref, `3'6"`) as BlockRefEntity).params).toEqual({ "n1.value": 42 });
    expect(row.refusal?.(`3'6"`)).toBeNull();
    // Text that is not a length at all is not a RANGE problem — the box goes back.
    expect(width.set(ref, "wide")).toBeNull();
    expect(row.refusal?.("wide")).toBeNull();
  });

  it("⚠ a GRIP on an integer lands on a whole number", () => {
    const def = doorComponent({ paramSchema: { "n1.value": { kind: "integer" } } });
    const drawing = new Drawing("d", "D");
    drawing.setBlock(def);
    const ref = placed(drawing);
    const lookup = (id: string) => drawing.block(id);
    const i = worldComponentGrips(ref, lookup).findIndex((g) => g.key === "n1.value");
    expect(i).toBeGreaterThanOrEqual(0);
    const g = worldComponentGrips(ref, lookup)[i];
    const moved = applyComponentGrip(ref, lookup, i, { x: g.at.x + 2.4, y: g.at.y });
    const v = moved!.params!["n1.value"] as number;
    expect(Number.isInteger(v)).toBe(true);
  });

  it("conformNumber steps a non-whole limit INWARD for an integer", () => {
    const p = declaredParameters(
      doorComponent({ paramSchema: { "n1.value": { kind: "integer", range: { min: 0.5, max: 3.5 } } } }),
    ).find((x) => x.id === "n1.value")!;
    expect(conformNumber(p, 0.2)).toBe(1);
    expect(conformNumber(p, 9)).toBe(3);
    expect(conformNumber(p, 2.4)).toBe(2);
  });
});

describe("⚠⚠ Enter at a shown Yes/No KEEPS it — found driving Add", () => {
  it("INSERT on a door with a shown Swing completes when Enter answers every prompt", async () => {
    const { drawing, session } = harness(doorComponent({ paramSchema: { "n6.on": { name: "Swing", visible: true } } }));
    const running = session.run(insertCommand);
    const asked = await drive(session, ["Door", "0,0", "", "", "", ""]);
    await running;
    expect(asked).toContain("Swing <Yes>");
    // Placed — with nothing overridden — rather than the whole INSERT cancelled.
    const refs = [...drawing.modelSpace().all()].filter((e) => e.type === "blockref");
    expect(refs).toHaveLength(1);
    expect((refs[0] as BlockRefEntity).params).toBeUndefined();
  });
});

describe("⚠⚠ a file written BEFORE this slice", () => {
  it("a component with no authored list re-saves with no `explicitParams` and no `kind`", async () => {
    const { serialize, deserialize } = await import("../../io/amdr");
    const d = createDrawing();
    d.setBlock(doorComponent({ paramSchema: { "n1.value": { name: "Width", range: { min: 24 } } } }));
    const text = JSON.stringify(serialize(d));
    expect(text).not.toContain("explicitParams");
    expect(text).not.toContain('"kind"');
    const { drawing: back } = deserialize(JSON.parse(text), "t");
    expect(back.block("Door")!.explicitParams).toBeUndefined();
  });
});
