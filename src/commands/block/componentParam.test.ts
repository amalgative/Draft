import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { insertCommand } from "./blockCommands";
import { componentEditCommand } from "./componentCommands";
import { componentParamCommand } from "./componentParamCommand";
import { makeBlockRefFields } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, type BlockRefEntity } from "../../engine/scene/entity";
import { exposedParameters } from "../../engine/scene/component";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { deserialize, serialize } from "../../io/amdr";
import { doorComponent } from "../../engine/scene/__fixtures__/doorComponent";
import { CATALOG } from "../../i18n/catalog";

/**
 * §17.6's parameters as a DRAFTER meets them — `INSERT`, `COMPEDIT` and
 * `COMPPARAM` — after `.amsys` §3.1's first slice.
 *
 * The two problems this slice exists for, each pinned here:
 *
 * 1. **Raw prompts.** `INSERT` asked for every declared parameter under its key,
 *    so a drafter placing a door was asked for `n7.op` and `n6.on`.
 * 2. **No way to say which are for turning.** Now `COMPPARAM` names, shows,
 *    hides and ranges them, and every surface reads the same answer.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(def = doorComponent()) {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  drawing.setBlock(def);
  return { drawing, session, echoes };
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

function placed(drawing: Drawing, params?: Record<string, number | string | boolean>): BlockRefEntity {
  const ref: BlockRefEntity = {
    id: "ref1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Door", pt(0, 0), params ? { params } : {}),
  };
  drawing.add(ref);
  drawing.setSelection([ref.id]);
  return ref;
}

const refIn = (d: Drawing) =>
  [...d.modelSpace().all()].find((e): e is BlockRefEntity => e.type === "blockref")!;

describe("⚠⚠ INSERT asks for the SHOWN parameters, by name", () => {
  it("asks three questions for the door — its numbers — and not the Yes/No or the text", async () => {
    const { drawing, session } = harness();
    const running = session.run(insertCommand);
    // name, point, then one answer per shown parameter (Enter takes the default)
    const asked = await drive(session, ["Door", "0,0", "", "42", ""]);
    await running;
    expect(asked.slice(2)).toHaveLength(3);
    expect(refIn(drawing).params).toEqual({ "n1.value": 42 });
  });

  it("⚠⚠ no prompt carries a raw `node.param` key", async () => {
    const { session } = harness();
    const running = session.run(insertCommand);
    const asked = await drive(session, ["Door", "0,0", "", "", ""]);
    await running;
    for (const p of asked.slice(2)) expect(p).not.toMatch(/\bn\d+\.(value|on|op)\b/);
  });

  it("a NAMED parameter is asked by its name", async () => {
    const { session } = harness(doorComponent({ paramSchema: { "n1.value": { name: "Width" } } }));
    const running = session.run(insertCommand);
    const asked = await drive(session, ["Door", "0,0", "", "", ""]);
    await running;
    expect(asked[3]).toMatch(/^Width </);
  });

  it("⚠ a value outside the range is REFUSED and re-asked, not clamped", async () => {
    const { drawing, session, echoes } = harness(
      doorComponent({ paramSchema: { "n1.value": { name: "Width", range: { min: 24, max: 48 } } } }),
    );
    const running = session.run(insertCommand);
    const asked = await drive(session, ["Door", "0,0", "", "60", "40", ""]);
    await running;
    // The width was asked TWICE, and 60 never reached the drawing.
    expect(asked.filter((p) => p.startsWith("Width"))).toHaveLength(2);
    expect(refIn(drawing).params).toEqual({ "n1.value": 40 });
    expect(echoes.join("\n")).toContain("Width");
  });

  it("⚠ a Yes/No the author SHOWED is asked, with the canonical keywords", async () => {
    const { drawing, session } = harness(doorComponent({ paramSchema: { "n6.on": { visible: true } } }));
    const running = session.run(insertCommand);
    const asked = await drive(session, ["Door", "0,0", "", "", "", "No"]);
    await running;
    expect(asked.slice(2)).toHaveLength(4);
    expect(refIn(drawing).params).toEqual({ "n6.on": false });
  });
});

describe("COMPEDIT after the slice", () => {
  it("asks only the shown parameters", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    const running = session.run(componentEditCommand);
    const asked = await drive(session, ["", "40", ""]);
    await running;
    expect(asked).toHaveLength(3);
    expect(refIn(drawing).params).toEqual({ "n1.value": 40 });
  });

  it("⚠⚠ KEEPS a hidden parameter's override — it is not asked, so it is not reset", async () => {
    // Before the slice every declared parameter was asked, so rebuilding the
    // overrides from nothing was harmless. Once some are not asked, it would
    // silently put every hidden one back to its default.
    const { drawing, session } = harness();
    placed(drawing, { "n7.op": "subtract" });
    const running = session.run(componentEditCommand);
    await drive(session, ["", "40", ""]);
    await running;
    expect(refIn(drawing).params).toEqual({ "n7.op": "subtract", "n1.value": 40 });
  });

  it("⚠ an answer equal to the CONFIGURATION's value clears the override", async () => {
    const def = doorComponent({ configurations: [{ name: "Wide", params: { "n1.value": 48 } }] });
    const { drawing, session } = harness(def);
    drawing.add({
      id: "ref1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Door", pt(0, 0), { params: { "n1.value": 40 } }),
      state: "Wide",
    });
    drawing.setSelection(["ref1"]);
    const running = session.run(componentEditCommand);
    const asked = await drive(session, ["", "48", ""]);
    await running;
    // It was asked showing the INSTANCE's 40, and answering the state's 48
    // leaves nothing to store.
    expect(asked[1]).toContain("<40>");
    expect(refIn(drawing).params).toBeUndefined();
  });

  it("names the refusal when every parameter is hidden", async () => {
    const hideAll = Object.fromEntries(
      ["n0.value", "n1.value", "n2.value"].map((k) => [k, { visible: false }]),
    );
    const { drawing, session, echoes } = harness(doorComponent({ paramSchema: hideAll }));
    placed(drawing);
    await session.run(componentEditCommand);
    expect(echoes[echoes.length - 1]).toBe(CATALOG["component.refuse.noneExposed"].replace("{name}", "Door"));
  });
});

describe("COMPPARAM — name, show, hide, range, reset", () => {
  it("⚠ LISTS every parameter first, hidden ones included", async () => {
    const { drawing, session, echoes } = harness();
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, []);
    session.cancel();
    await running;
    const listing = echoes.join("\n");
    for (const id of ["n0.value", "n1.value", "n2.value", "n6.on", "n7.op"]) expect(listing).toContain(id);
  });

  it("Name: every surface then says the name, and the key is still what it is keyed by", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, ["n1.value", "Name", "Width"]);
    await running;
    const def = drawing.block("Door")!;
    expect(def.paramSchema).toEqual({ "n1.value": { name: "Width" } });
    expect(exposedParameters(def)[1].name).toBe("Width");
  });

  it("⚠ finds a parameter by its NAME as well as its id, ignoring case", async () => {
    const { drawing, session } = harness(doorComponent({ paramSchema: { "n1.value": { name: "Width" } } }));
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, ["width", "Hide"]);
    await running;
    expect(drawing.block("Door")!.paramSchema!["n1.value"]).toEqual({ name: "Width", visible: false });
  });

  it("⚠ refuses a name another parameter already has, or another's id", async () => {
    const { drawing, session } = harness(doorComponent({ paramSchema: { "n1.value": { name: "Width" } } }));
    placed(drawing);
    const running = session.run(componentParamCommand);
    const asked = await drive(session, ["n2.value", "Name", "WIDTH", "n1.value", "Height"]);
    await running;
    // Asked three times: two refusals, then the good name.
    expect(asked.filter((p) => p.startsWith(CATALOG["compparam.prompt.name"].split(" {")[0]))).toHaveLength(3);
    expect(drawing.block("Door")!.paramSchema!["n2.value"]).toEqual({ name: "Height" });
  });

  it("Show on text exposes it, and INSERT then asks for it", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, ["n7.op", "Show"]);
    await running;
    expect(drawing.block("Door")!.paramSchema).toEqual({ "n7.op": { visible: true } });
    expect(exposedParameters(drawing.block("Door")!).map((p) => p.id)).toContain("n7.op");
  });

  it("⚠⚠ SPARSE: showing a number that was hidden REMOVES the entry, not writes `true`", async () => {
    const { drawing, session } = harness(doorComponent({ paramSchema: { "n1.value": { visible: false } } }));
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, ["n1.value", "Show"]);
    await running;
    // Back to exactly what a component nobody touched carries.
    expect(drawing.block("Door")!.paramSchema).toBeUndefined();
  });

  it("⚠ Range is not OFFERED on a Yes/No", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, ["n6.on"]);
    const keywords = session.pendingPrompt?.keywords ?? [];
    session.cancel();
    await running;
    expect(keywords).not.toContain("Range");
    expect(keywords).toContain("Show");
  });

  it("Range: sets both ends; None leaves one open", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    let running = session.run(componentParamCommand);
    await drive(session, ["n1.value", "Range", "24", "48"]);
    await running;
    expect(drawing.block("Door")!.paramSchema!["n1.value"]).toEqual({ range: { min: 24, max: 48 } });

    running = session.run(componentParamCommand);
    await drive(session, ["n1.value", "Range", "", "None"]);
    await running;
    expect(drawing.block("Door")!.paramSchema!["n1.value"]).toEqual({ range: { min: 24 } });
  });

  it("⚠⚠ a range that would exclude the DEFAULT is refused at the prompt", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    const running = session.run(componentParamCommand);
    // 40 as a minimum is above the default of 36; 30 as a maximum is below it.
    const asked = await drive(session, ["n1.value", "Range", "40", "24", "30", "20", "48"]);
    await running;
    expect(asked.filter((p) => p.startsWith(CATALOG["compparam.prompt.min"]))).toHaveLength(2);
    // 30 and 20 are both below the default — two refusals, then 48. (A max
    // below the MIN is always below the default too, which is why there is no
    // separate refusal for it: a mutant removing one survived every test.)
    expect(asked.filter((p) => p.startsWith(CATALOG["compparam.prompt.max"]))).toHaveLength(3);
    expect(drawing.block("Door")!.paramSchema!["n1.value"]).toEqual({ range: { min: 24, max: 48 } });
  });

  it("Reset puts a parameter back under the owner's rule, and says which way", async () => {
    const { drawing, session, echoes } = harness(
      doorComponent({ paramSchema: { "n7.op": { name: "Operation", visible: true } } }),
    );
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, ["Operation", "Reset"]);
    await running;
    expect(drawing.block("Door")!.paramSchema).toBeUndefined();
    // Text is HIDDEN under the rule, and the echo is the one that says so.
    expect(echoes[echoes.length - 1]).toContain(CATALOG["compparam.echo.reset.hidden"].split("{label}")[1].slice(0, 20));
  });

  it("⚠⚠ is ONE undo step, and undo puts the presentation back", async () => {
    const { drawing, session } = harness();
    placed(drawing);
    const running = session.run(componentParamCommand);
    await drive(session, ["n1.value", "Name", "Width"]);
    await running;
    historyFor(drawing).undo();
    expect(drawing.block("Door")!.paramSchema).toBeUndefined();
    historyFor(drawing).redo();
    expect(drawing.block("Door")!.paramSchema).toEqual({ "n1.value": { name: "Width" } });
  });

  it("⚠ hiding a parameter leaves every instance's value alone", async () => {
    const { drawing, session } = harness();
    placed(drawing, { "n1.value": 42 });
    const running = session.run(componentParamCommand);
    await drive(session, ["n1.value", "Hide"]);
    await running;
    expect(refIn(drawing).params).toEqual({ "n1.value": 42 });
  });
});

describe("⚠⚠ a file written BEFORE this slice (the ruling, measured)", () => {
  /**
   * The block row exactly as the writer at `ad912b6b` — the commit before this
   * slice — wrote this door. MEASURED, not assumed: that commit's `serialize`
   * and this one's were run side by side on the same drawing and produced
   * byte-identical JSON, because the new field is sparse and a component
   * nobody set up writes nothing about it.
   */
  const OLD_ROW = {
    id: "Door",
    name: "Door",
    basePoint: { x: 0, y: 0 },
    entities: JSON.stringify(doorComponent().entities),
    nodes: doorComponent().graph!.nodes.map((n) => ({ id: n.id, type: n.type, params: { ...n.params } })),
    wires: doorComponent().graph!.wires.map((w) => ({
      fromNode: w.from.node,
      fromSocket: w.from.socket,
      toNode: w.to.node,
      toSocket: w.to.socket,
    })),
    params: { "n0.value": 0, "n1.value": 36, "n2.value": 80, "n6.on": true, "n7.op": "add" },
  };

  function openOld() {
    const dto = JSON.parse(JSON.stringify(serialize(createDrawing())));
    dto.blocks = [OLD_ROW];
    const { drawing: loaded } = deserialize(dto, "target");
    const target = createDrawing();
    target.adoptFrom(loaded);
    return target;
  }

  it("opens with no presentation at all — nothing was invented on load", () => {
    expect(openOld().block("Door")!.paramSchema).toBeUndefined();
  });

  it("⚠⚠ exposes ONLY its number parameters", () => {
    expect(exposedParameters(openOld().block("Door")!).map((p) => p.id)).toEqual([
      "n0.value",
      "n1.value",
      "n2.value",
    ]);
  });

  it("and INSERT, driven on it, asks exactly those three", async () => {
    const drawing = openOld();
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const running = session.run(insertCommand);
    const asked = await drive(session, ["Door", "0,0", "", "", ""]);
    await running;
    expect(asked.slice(2)).toHaveLength(3);
    expect(session.idle).toBe(true);
  });
});
