import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { createDrawing, Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type BlockRefEntity, type Entity } from "../../engine/scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { componentContents, exposedParameters } from "../../engine/scene/component";
import { pt } from "../../engine/geometry/vec";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { historyFor } from "../../engine/commands/historyFor";
import { doorComponent } from "../../engine/scene/__fixtures__/doorComponent";
import { blockCloseCommand, blockEditCommand, saveBlockEditOnClose } from "./blockEditCommands";
import { blockEditFor, resetBlockEdits } from "./blockEditSession";
import { insertCommand } from "./blockCommands";
import { componentEditCommand } from "./componentCommands";
import { componentNewCommand } from "./stateCommands";
import { nodeAddCommand, nodeDeleteCommand, nodeSetCommand } from "../graph/nodeCommands";
import { runGesture } from "../gesture";
import {
  activeDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { deserialize, serialize } from "../../io/amdr";

/**
 * §17.6 — a component's parameters RE-DECLARED when its graph is edited in
 * `BEDIT` and written back by `BCLOSE`, driven through the real commands.
 *
 * ⚠⚠ **The defect (MEASURED before the fix, at `captureEdit`):** the edited
 * graph went back into the definition and the promoted `params` stayed beside
 * it. `effectiveParams` writes those declared defaults over the graph's own
 * values, so a width set from 36 to 50 in the block editor drew 36 at every
 * instance — the graph said `{"value":50}` and the polyline's corner was at
 * x = 36. A `COMPNEW` component, declared `{}`, never had parameters at all,
 * and `COMPEDIT` called it an ordinary block.
 *
 * ⚠ Nothing here builds an edit tab by hand: `BEDIT` does, through the same
 * document factory the app uses, so a tab seeded from the wrong place fails here.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));
const echoes: { text: string; kind?: string }[] = [];
let served: (() => void) | null = null;

function serveShell(): void {
  let n = 0;
  served = serveDocuments((): DraftDocument => {
    const drawing = new Drawing(`tab-${++n}`, `Drawing${n}`);
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text, kind) => echoes.push({ text, kind }),
    });
    return { drawing, session };
  });
}

afterEach(() => {
  served?.();
  served = null;
  resetDocuments();
  resetBlockEdits();
  echoes.length = 0;
});

/** The door, plus an unwired number `n8` — a parameter that can be removed without breaking the drawing. */
const door = (over: Partial<BlockDefinition> = {}): BlockDefinition => {
  const base = doorComponent();
  return {
    ...base,
    graph: {
      nodes: [...base.graph!.nodes, { id: "n8", type: "number", params: { value: 12 } }],
      wires: base.graph!.wires,
    },
    params: { ...base.params, "n8.value": 12 },
    ...over,
  };
};

function host(def: BlockDefinition = door()) {
  const doc = new Drawing("doc", "Doc");
  doc.setBlock(def);
  serveShell();
  const session = new CommandSession(doc, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  return { doc, session };
}

let refN = 0;
function place(doc: Drawing, params?: Record<string, number | string | boolean>, id = `ref${++refN}`): BlockRefEntity {
  const ref: BlockRefEntity = {
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Door", pt(0, 0), params ? { params } : {}),
  };
  doc.add(ref);
  return ref;
}

async function bedit(session: CommandSession, name: string): Promise<DraftDocument> {
  const running = session.run(blockEditCommand);
  await settle();
  session.submitText(name);
  await running;
  await settle();
  const tab = activeDocument();
  if (!tab || !blockEditFor(tab.drawing.id)) throw new Error(`BEDIT ${name} opened no tab`);
  return tab;
}

async function bclose(tab: DraftDocument): Promise<void> {
  await tab.session.run(blockCloseCommand);
  await settle();
}

/** How wide an instance DRAWS — the rectangle's far corner, read off what it regenerates. */
function drawnWidth(doc: Drawing, ref: BlockRefEntity): number {
  const def = doc.block(ref.definitionId)!;
  const now = doc.get(ref.id) as BlockRefEntity;
  const xs = componentContents(def, now).flatMap((e: Entity) =>
    e.type === "polyline" ? e.vertices.map((v) => v.x) : [],
  );
  return Math.max(...xs);
}

const said = () => echoes.map((e) => e.text).join("\n");

describe("⚠⚠ the 36 → 50 case: a value edited in the block editor reaches every instance", () => {
  it("an instance that never overrode redraws at 50; one that did keeps its own", async () => {
    const { doc, session } = host();
    const plain = place(doc);
    const own = place(doc, { "n1.value": 42 });
    expect(drawnWidth(doc, plain)).toBe(36);

    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n1", "value", "50"]);
    await bclose(tab);

    expect(doc.block("Door")!.params!["n1.value"]).toBe(50);
    expect(drawnWidth(doc, plain), "the promoted default still overrode the graph").toBe(50);
    expect(drawnWidth(doc, own), "an instance's own value was overwritten").toBe(42);
    expect((doc.get(own.id) as BlockRefEntity).params).toEqual({ "n1.value": 42 });
  });

  it("⚠ is ONE undo with the rest of the write-back", async () => {
    const { doc, session } = host();
    const plain = place(doc);
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n1", "value", "50"]);
    await bclose(tab);
    historyFor(doc).undo();
    expect(drawnWidth(doc, plain)).toBe(36);
    expect(doc.block("Door")!.graph!.nodes.find((n) => n.id === "n1")!.params.value).toBe(36);
  });
});

describe("⚠⚠ what COMPPARAM set survives BCLOSE", () => {
  it("a name, a hidden number, a shown Yes/No and a range are all kept", async () => {
    const schema = {
      "n1.value": { name: "Width", range: { min: 24, max: 60 } },
      "n2.value": { visible: false },
      "n6.on": { visible: true },
    };
    const { doc, session } = host(door({ paramSchema: schema }));
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n1", "value", "50"]);
    await bclose(tab);
    expect(doc.block("Door")!.paramSchema).toEqual(schema);
    // And every surface reads it: INSERT would ask Width, n0, n6 and n8, not n2.
    expect(exposedParameters(doc.block("Door")!).map((p) => p.id)).toEqual([
      "n0.value",
      "n1.value",
      "n6.on",
      "n8.value",
    ]);
  });
});

describe("⚠⚠ a REMOVED parameter — decided: its instance values are dropped, in the same step, and SAID", () => {
  it("drops the value from every placed instance — model, sheet and inside another block — and says how many", async () => {
    const { doc, session } = host(
      door({ paramSchema: { "n8.value": { name: "Kick" } }, configurations: [{ name: "Tall", params: { "n8.value": 30, "n2.value": 96 } }] }),
    );
    const model = place(doc, { "n8.value": 20, "n1.value": 42 });
    const untouched = place(doc, { "n1.value": 40 });
    // A wall-assembly block that places the door with its own kick.
    doc.setBlock({
      id: "Wall",
      name: "Wall",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "w1",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("Door", pt(0, 0), { params: { "n8.value": 18 } }),
        } as BlockRefEntity,
      ],
    });
    // ⚠ BEDIT run FROM A SHEET, whose own door also has a kick: `all()` would
    // see only this space.
    const sheet = doc.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    doc.setActiveSpace(sheet.id);
    const onSheet = place(doc, { "n8.value": 25 });

    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeDeleteCommand, ["n8"]);
    await bclose(tab);

    const def = doc.block("Door")!;
    expect("n8.value" in def.params!).toBe(false);
    expect(def.paramSchema?.["n8.value"]).toBeUndefined();
    expect(def.configurations).toEqual([{ name: "Tall", params: { "n2.value": 96 } }]);
    expect((doc.get(model.id) as BlockRefEntity).params).toEqual({ "n1.value": 42 });
    expect((doc.get(onSheet.id) as BlockRefEntity).params).toBeUndefined();
    expect((doc.block("Wall")!.entities[0] as BlockRefEntity).params).toBeUndefined();
    expect((doc.get(untouched.id) as BlockRefEntity).params).toEqual({ "n1.value": 40 });

    // SAID: which parameter, by the name the drafter knew; how many instances; which configuration.
    expect(said()).toContain('"Door" no longer has the parameter Kick');
    const dropped = echoes.find((e) => e.text.includes("placed"))!;
    expect(dropped.text).toMatch(/^3 placed "Door" components/);
    expect(dropped.kind).toBe("error");
    expect(said()).toContain("Configuration Tall no longer sets a removed parameter.");
  });

  it("⚠⚠ UNDO brings back the parameter AND every value for it, together", async () => {
    const { doc, session } = host();
    const model = place(doc, { "n8.value": 20 });
    // ⚠ And one placed INSIDE another definition — the undo of that half was a
    // surviving mutant until this line existed.
    const wall: BlockDefinition = {
      id: "Wall",
      name: "Wall",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "w1",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("Door", pt(0, 0), { params: { "n8.value": 18 } }),
        } as BlockRefEntity,
      ],
    };
    doc.setBlock(wall);
    const nestedParams = () => (doc.block("Wall")!.entities[0] as BlockRefEntity).params;
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeDeleteCommand, ["n8"]);
    await bclose(tab);
    expect((doc.get(model.id) as BlockRefEntity).params).toBeUndefined();
    expect(nestedParams()).toBeUndefined();
    historyFor(doc).undo();
    expect(doc.block("Door")!.params!["n8.value"]).toBe(12);
    expect((doc.get(model.id) as BlockRefEntity).params).toEqual({ "n8.value": 20 });
    expect(nestedParams()).toEqual({ "n8.value": 18 });
    historyFor(doc).redo();
    expect((doc.get(model.id) as BlockRefEntity).params).toBeUndefined();
    expect(nestedParams()).toBeUndefined();
  });

  it("⚠ says nothing about instances when none held a value for it", async () => {
    const { doc, session } = host();
    place(doc, { "n1.value": 40 });
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeDeleteCommand, ["n8"]);
    await bclose(tab);
    expect(said()).toContain("no longer has the parameter");
    expect(said()).not.toContain("placed");
  });

  it("⚠ the tab's ✕ says what BCLOSE says", async () => {
    const { doc, session } = host();
    place(doc, { "n8.value": 20 });
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeDeleteCommand, ["n8"]);
    const heard: string[] = [];
    expect(saveBlockEditOnClose(tab.drawing.id, (t) => heard.push(t))).toBe(true);
    expect(heard.join("\n")).toMatch(/1 placed "Door" had its own value/);
  });
});

describe("⚠ a new default outside a kept range — decided: both kept, and SAID", () => {
  it("the graph's 50 is the default, the 24–48 range stays, and BCLOSE says so as a warning", async () => {
    const range = { min: 24, max: 48 };
    const { doc, session } = host(door({ paramSchema: { "n1.value": { name: "Width", range } } }));
    const plain = place(doc);
    const own = place(doc, { "n1.value": 30 });
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n1", "value", "50"]);
    await bclose(tab);
    expect(doc.block("Door")!.params!["n1.value"]).toBe(50);
    expect(doc.block("Door")!.paramSchema!["n1.value"].range).toEqual(range);
    expect(drawnWidth(doc, plain)).toBe(50);
    // An instance's own value is never moved.
    expect(drawnWidth(doc, own)).toBe(30);
    const warn = echoes.find((e) => e.text.startsWith("Width is now 50"))!;
    expect(warn.text).toContain("from 24 to 48");
    expect(warn.kind).toBe("error");
  });

  it("⚠ an instance ALREADY outside its range keeps its value — BCLOSE changes neither", async () => {
    const { doc, session } = host(door({ paramSchema: { "n1.value": { range: { min: 24, max: 48 } } } }));
    const wide = place(doc, { "n1.value": 60 });
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n2", "value", "84"]);
    await bclose(tab);
    expect((doc.get(wide.id) as BlockRefEntity).params).toEqual({ "n1.value": 60 });
    expect(drawnWidth(doc, wide)).toBe(60);
  });
});

describe("⚠⚠ a NEW parameter appears under the owner's rule", () => {
  it("a number added in the block editor is declared and shown, with the graph's value", async () => {
    const { doc, session } = host();
    const tab = await bedit(session, "Door");
    tab.drawing.setNodeGraph({
      nodes: [...tab.drawing.nodeGraph().nodes, { id: "n9", type: "number", params: { value: 3 } }],
      wires: tab.drawing.nodeGraph().wires,
    });
    await bclose(tab);
    const def = doc.block("Door")!;
    expect(def.params!["n9.value"]).toBe(3);
    expect(exposedParameters(def).map((p) => p.id)).toContain("n9.value");
    expect(said()).toContain('"Door" has a new parameter: value (n9).');
  });
});

describe("⚠⚠ COMPNEW then COMPEDIT — the component has parameters", () => {
  it("a graph built in a COMPNEW tab declares its parameters, and COMPEDIT asks for them", async () => {
    const { doc, session } = host();
    await runGesture(session, componentNewCommand, ["Widget"]);
    expect(doc.block("Widget")!.params).toEqual({});

    const tab = await bedit(session, "Widget");
    tab.drawing.setNodeGraph(doorComponent().graph!);
    await bclose(tab);
    expect(Object.keys(doc.block("Widget")!.params!)).toEqual([
      "n0.value",
      "n1.value",
      "n2.value",
      "n6.on",
      "n7.op",
    ]);

    // Place one, select it, and COMPEDIT.
    const w: BlockRefEntity = {
      id: "w1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Widget", pt(0, 0)),
    };
    doc.add(w);
    doc.setSelection([w.id]);
    echoes.length = 0;
    const out = await runGesture(session, componentEditCommand, ["", "44"]);
    expect(said(), "COMPEDIT still called it an ordinary block").not.toMatch(/not a component|ordinary block/i);
    expect(out.asking, "COMPEDIT asked for fewer than the three numbers").toBe(true);
    session.cancel();
  });

  it("⚠ and INSERT asks for its three numbers", async () => {
    const { doc, session } = host();
    await runGesture(session, componentNewCommand, ["Widget"]);
    const tab = await bedit(session, "Widget");
    tab.drawing.setNodeGraph(doorComponent().graph!);
    await bclose(tab);
    const out = await runGesture(session, insertCommand, ["Widget", "0,0", "", "44", ""]);
    expect(out.asking).toBe(false);
    const placed = [...doc.modelSpace().all()].find(
      (e): e is BlockRefEntity => e.type === "blockref" && e.definitionId === "Widget",
    )!;
    expect(placed.params).toEqual({ "n1.value": 44 });
    expect(drawnWidth(doc, placed)).toBe(44);
  });
});

describe("⚠⚠ an AUTHORED list (`.amsys` §3.1) — BCLOSE keeps only what is listed", () => {
  /** The door as `COMPPARAM Remove` leaves it with the height taken out. */
  const authored = () => {
    const base = door();
    const { ["n2.value"]: _gone, ...params } = base.params!;
    return { ...base, params, explicitParams: true };
  };

  it("⚠⚠ a node ADDED in the block editor is not declared, and BCLOSE says so by key", async () => {
    const { doc, session } = host(authored());
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeAddCommand, ["number"]);
    const nodes = tab.drawing.nodeGraph().nodes;
    const added = nodes[nodes.length - 1].id;
    await bclose(tab);
    const def = doc.block("Door")!;
    expect(Object.keys(def.params!)).toEqual(Object.keys(authored().params));
    expect(def.explicitParams).toBe(true);
    expect(said()).toContain(`"Door" declares its own parameters, so its new node input is not one: ${added}.value.`);
  });

  it("⚠⚠ an input the author REMOVED does not come back on BCLOSE, and is not nagged about", async () => {
    const { doc, session } = host(authored());
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n1", "value", "50"]);
    await bclose(tab);
    const def = doc.block("Door")!;
    expect("n2.value" in def.params!).toBe(false);
    // Defaults still follow the graph for what IS listed.
    expect(def.params!["n1.value"]).toBe(50);
    expect(said()).not.toContain("declares its own parameters");
  });

  it("⚠⚠ a LISTED parameter whose node is deleted still leaves, reported as before", async () => {
    const { doc, session } = host(authored());
    const own = place(doc, { "n8.value": 20 });
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeDeleteCommand, ["n8"]);
    await bclose(tab);
    expect("n8.value" in doc.block("Door")!.params!).toBe(false);
    expect((doc.get(own.id) as BlockRefEntity).params).toBeUndefined();
    expect(said()).toContain('"Door" no longer has the parameter');
    expect(said()).toMatch(/1 placed "Door" had its own value/);
  });

  it("⚠ and the SAME edit on a component with NO list declares the new node, exactly as before", async () => {
    const { doc, session } = host();
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeAddCommand, ["number"]);
    const nodes = tab.drawing.nodeGraph().nodes;
    const added = nodes[nodes.length - 1].id;
    await bclose(tab);
    expect(`${added}.value` in doc.block("Door")!.params!).toBe(true);
    expect(doc.block("Door")!.explicitParams).toBeUndefined();
  });
});

describe("⚠⚠ .amdr save → open keeps all of it", () => {
  it("re-declared defaults, kept presentation, trimmed configurations and trimmed instance values", async () => {
    const { doc, session } = host(
      door({
        paramSchema: { "n1.value": { name: "Width", range: { min: 24, max: 60 } }, "n2.value": { visible: false } },
        configurations: [{ name: "Tall", params: { "n8.value": 30, "n2.value": 96 } }],
      }),
    );
    const model = place(doc, { "n8.value": 20, "n1.value": 42 });
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n1", "value", "50"]);
    await runGesture(tab.session, nodeDeleteCommand, ["n8"]);
    await bclose(tab);

    const before = doc.block("Door")!;
    const onDisk = JSON.parse(JSON.stringify(serialize(doc)));
    const { drawing: loaded } = deserialize(onDisk, "reopened");
    const back = new Drawing("back", "Back");
    back.adoptFrom(loaded);

    // ⚠ Against the ORIGINAL objects, not another serialization — a field the
    // writer dropped would vanish from both sides of a self-comparison.
    const def = back.block("Door")!;
    expect(def.params).toEqual(before.params);
    expect(def.params!["n1.value"]).toBe(50);
    expect("n8.value" in def.params!).toBe(false);
    expect(def.paramSchema).toEqual({
      "n1.value": { name: "Width", range: { min: 24, max: 60 } },
      "n2.value": { visible: false },
    });
    expect(def.configurations).toEqual([{ name: "Tall", params: { "n2.value": 96 } }]);
    expect(def.graph).toEqual(before.graph);
    expect((back.get(model.id) as BlockRefEntity).params).toEqual({ "n1.value": 42 });
    expect(drawnWidth(back, back.get(model.id) as BlockRefEntity)).toBe(42);
  });
});

/** A wall-assembly block placing the door, with the door's own values. */
function wallPlacingDoor(doc: Drawing, params: Record<string, number>): void {
  doc.setBlock({
    id: "Wall",
    name: "Wall",
    basePoint: pt(0, 0),
    entities: [
      {
        id: "w1",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeBlockRefFields("Door", pt(0, 0), { params }),
      } as BlockRefEntity,
    ],
  });
}
const wallDoorParams = (doc: Drawing) => (doc.block("Wall")!.entities[0] as BlockRefEntity).params;

describe("⚠⚠ a SECOND tab open on a block that places the component", () => {
  /**
   * ⚠ MEASURED before the fix: the wall's tab held its own lifted copy of the
   * door, and closing it after the door's tab wrote `{"n8.value": 18}` back —
   * a value for a parameter the door no longer had, inert until `NODEADD`
   * reused `n8` and then driving the new node.
   */
  it("closing the wall's tab after the door's does not bring back the removed value", async () => {
    const { doc, session } = host();
    wallPlacingDoor(doc, { "n8.value": 18, "n1.value": 40 });
    const wallTab = await bedit(session, "Wall");
    const doorTab = await bedit(session, "Door");
    await runGesture(doorTab.session, nodeDeleteCommand, ["n8"]);
    await bclose(doorTab);
    expect(wallDoorParams(doc), "the door's close did not drop it in the first place").toEqual({ "n1.value": 40 });

    await bclose(wallTab);
    expect(wallDoorParams(doc), "the wall's tab wrote the removed value back").toEqual({ "n1.value": 40 });
  });

  it("⚠⚠ and not when the id is declared AGAIN before the wall closes — the declared set alone would keep it", async () => {
    // `NODEADD` reuses a freed id, so a second door edit can declare `n8.value`
    // anew. The wall's 18 was for the parameter that was removed.
    const { doc, session } = host();
    wallPlacingDoor(doc, { "n8.value": 18 });
    const wallTab = await bedit(session, "Wall");
    const first = await bedit(session, "Door");
    await runGesture(first.session, nodeDeleteCommand, ["n8"]);
    await bclose(first);
    const second = await bedit(session, "Door");
    const g = second.drawing.nodeGraph();
    second.drawing.setNodeGraph({
      nodes: [...g.nodes, { id: "n8", type: "number", params: { value: 3 } }],
      wires: g.wires,
    });
    await bclose(second);
    expect(doc.block("Door")!.params!["n8.value"], "the fixture did not re-declare n8").toBe(3);

    await bclose(wallTab);
    expect(wallDoorParams(doc), "last month's 18 now drives the new node").toBeUndefined();
  });

  it("⚠ a value the drafter changed in the wall's tab, for a parameter that still exists, is kept", async () => {
    // The control: reconciling must not eat the edit the tab was opened for.
    const { doc, session } = host();
    wallPlacingDoor(doc, { "n8.value": 18, "n1.value": 40 });
    const wallTab = await bedit(session, "Wall");
    const w1 = wallTab.drawing.get("w1") as BlockRefEntity;
    wallTab.drawing.replace({ ...w1, params: { ...w1.params, "n1.value": 44 } });
    const doorTab = await bedit(session, "Door");
    await runGesture(doorTab.session, nodeDeleteCommand, ["n8"]);
    await bclose(doorTab);
    await bclose(wallTab);
    expect(wallDoorParams(doc)).toEqual({ "n1.value": 44 });
  });

  it("⚠ a value ADDED in the wall's tab is kept, and one CLEARED there stays cleared", async () => {
    // "Touched" is presence as well as value: a key the tab added or took away
    // is the drafter's edit, not a stale copy for the host to overrule.
    const { doc, session } = host();
    wallPlacingDoor(doc, { "n2.value": 90 });
    const wallTab = await bedit(session, "Wall");
    const w1 = wallTab.drawing.get("w1") as BlockRefEntity;
    wallTab.drawing.replace({ ...w1, params: { "n1.value": 44 } });
    await bclose(wallTab);
    expect(wallDoorParams(doc)).toEqual({ "n1.value": 44 });
  });

  it("⚠ a value typed into the wall's tab for the parameter another tab then removed is not written back", async () => {
    const { doc, session } = host();
    wallPlacingDoor(doc, { "n8.value": 18 });
    const wallTab = await bedit(session, "Wall");
    const w1 = wallTab.drawing.get("w1") as BlockRefEntity;
    wallTab.drawing.replace({ ...w1, params: { "n8.value": 19 } });
    const doorTab = await bedit(session, "Door");
    await runGesture(doorTab.session, nodeDeleteCommand, ["n8"]);
    await bclose(doorTab);
    await bclose(wallTab);
    expect(wallDoorParams(doc)).toBeUndefined();
  });

  it("⚠⚠ an UNDO of the door's close before the wall closes keeps the value — the host's word is back", async () => {
    // Why the rule is three-way against the HOST rather than a record of what
    // was removed: a record would still drop it here, after the drafter took
    // the removal back.
    const { doc, session } = host();
    wallPlacingDoor(doc, { "n8.value": 18 });
    const wallTab = await bedit(session, "Wall");
    const doorTab = await bedit(session, "Door");
    await runGesture(doorTab.session, nodeDeleteCommand, ["n8"]);
    await bclose(doorTab);
    historyFor(doc).undo();
    expect(doc.block("Door")!.params!["n8.value"]).toBe(12);

    await bclose(wallTab);
    expect(wallDoorParams(doc)).toEqual({ "n8.value": 18 });
  });
});

describe("⚠⚠ BCLOSE reaches §18's version log", () => {
  it("one delta, carrying the definition as it was and as it became", async () => {
    // MEASURED before the fix: zero deltas — `BlockEditWriteBackCommand` had no
    // `versionDelta`, the gap PURGE and XREF Detach each had and had closed.
    const { session } = host();
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n1", "value", "50"]);
    const before = session.versions.deltas().length;
    await bclose(tab);

    const deltas = session.versions.deltas().slice(before);
    expect(deltas, "BCLOSE is invisible to the version log").toHaveLength(1);
    const d = deltas[0] as unknown as {
      label: string;
      tables?: { before: { name: string; value: { params?: Record<string, number> } }[]; after: { name: string; value: { params?: Record<string, number> } }[] };
    };
    expect(d.label).toBe("Edit block");
    expect(d.tables?.before.map((r) => r.name)).toEqual(["Door"]);
    expect(d.tables?.after.map((r) => r.name)).toEqual(["Door"]);
    expect(d.tables!.before[0].value.params!["n1.value"]).toBe(36);
    expect(d.tables!.after[0].value.params!["n1.value"]).toBe(50);
  });

  it("⚠ and the placed values a removal dropped, with the definitions that held one", async () => {
    const { doc, session } = host();
    const model = place(doc, { "n8.value": 20 });
    wallPlacingDoor(doc, { "n8.value": 18 });
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeDeleteCommand, ["n8"]);
    const before = session.versions.deltas().length;
    await bclose(tab);
    const d = session.versions.deltas()[before] as unknown as {
      before: BlockRefEntity[];
      after: BlockRefEntity[];
      tables: { before: { name: string }[]; after: { name: string }[] };
    };
    expect(d.before.map((e) => [e.id, e.params])).toEqual([[model.id, { "n8.value": 20 }]]);
    expect(d.after.map((e) => [e.id, e.params])).toEqual([[model.id, undefined]]);
    expect(d.tables.before.map((r) => r.name)).toEqual(["Door", "Wall"]);
    expect(d.tables.after.map((r) => r.name)).toEqual(["Door", "Wall"]);
  });
});

describe("⚠⚠ BCLOSE with the edit tab's SHEET on screen", () => {
  it("writes back the model's geometry, not the sheet's nothing", async () => {
    // The edit tab is an ordinary document, and the app's documents are made by
    // `createDrawing`, which adds a sheet. This pins that premise.
    expect(createDrawing().layouts().length, "documents no longer come with a sheet").toBeGreaterThan(0);
    const { doc, session } = host();
    doc.setBlock({
      id: "Plain",
      name: "Plain",
      basePoint: pt(0, 0),
      entities: [makeLine("p1", pt(0, 0), pt(10, 0), "0"), makeLine("p2", pt(0, 0), pt(0, 10), "0")],
    });
    const tab = await bedit(session, "Plain");
    const sheet = tab.drawing.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    tab.drawing.setActiveSpace(sheet.id);
    // MEASURED before the fix: the definition held NOTHING — `all()` was the sheet.
    await bclose(tab);
    expect(doc.block("Plain")!.entities.map((e) => e.id), "the definition was emptied").toEqual(["p1", "p2"]);
  });
});

describe("⚠⚠ `.amsys` §3.1 — a FORMULA naming a node deleted in the block editor", () => {
  it("is cleared on BCLOSE, and SAID as an error; the width stays where the formula left it", async () => {
    const { doc, session } = host(
      door({ paramSchema: { "n1.value": { name: "Width", formula: "n8.value * 3" }, "n8.value": { name: "Kick" } } }),
    );
    const plain = place(doc);
    expect(drawnWidth(doc, plain)).toBe(36);
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeDeleteCommand, ["n8"]);
    await bclose(tab);
    const def = doc.block("Door")!;
    expect(def.paramSchema!["n1.value"]).toEqual({ name: "Width" });
    const errors = echoes.filter((e) => e.kind === "error").map((e) => e.text).join("\n");
    expect(errors).toContain('"Door" lost the formula of Width');
    expect(drawnWidth(doc, plain)).toBe(36);
  });

  it("⚠ and survives a BCLOSE that removes nothing it names", async () => {
    const { doc, session } = host(
      door({ paramSchema: { "n1.value": { name: "Width", formula: "n8.value * 4" } } }),
    );
    const plain = place(doc);
    expect(drawnWidth(doc, plain)).toBe(48);
    const tab = await bedit(session, "Door");
    await runGesture(tab.session, nodeSetCommand, ["n2", "value", "90"]);
    await bclose(tab);
    expect(doc.block("Door")!.paramSchema!["n1.value"].formula).toBe("n8.value * 4");
    expect(drawnWidth(doc, plain)).toBe(48);
    expect(said()).not.toContain("lost the formula");
  });
});
