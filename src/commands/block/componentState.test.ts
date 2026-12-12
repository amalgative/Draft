import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import { componentStateCommand } from "./stateCommands";
import { componentEditCommand } from "./componentCommands";
import { componentContents, effectiveParams } from "../../engine/scene/component";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, makeLine, type BlockRefEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import type { NodeGraph } from "../../engine/graph/nodeGraph";

/**
 * §17.6's NAMED CONFIGURATIONS — `COMPSTATE`.
 *
 * ⚠⚠ The conventional VISIBILITY STATE and LOOKUP TABLE are one thing here, and
 * these tests are written to show that rather than to assert it: the same
 * command that makes a door 42 inches wide is the one that hides its swing,
 * because hiding is a `gate` node's parameter and width is a `number` node's.
 */

/**
 * A circle of radius `n1.value`, with its centre passing through a GATE, so
 * `g.on = false` empties the point list and the circle node makes nothing.
 */
const graph = (): NodeGraph => ({
  nodes: [
    { id: "n1", type: "number", params: { value: 5 } },
    { id: "n2", type: "number", params: { value: 0 } },
    { id: "n3", type: "point", params: {} },
    { id: "g", type: "gate", params: { on: true } },
    { id: "n4", type: "circle", params: {} },
    // §17.3's sink: geometry is computed on the wire and COMMITTED here.
    { id: "draw_n4", type: "draw", params: {} },
  ],
  wires: [
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "x" } },
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "y" } },
    { from: { node: "n3", socket: "point" }, to: { node: "g", socket: "in" } },
    { from: { node: "g", socket: "out" }, to: { node: "n4", socket: "centre" } },
    { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "radius" } },
    { from: { node: "n4", socket: "curve" }, to: { node: "draw_n4", socket: "curve" } },
  ],
});

function harness(configurations?: BlockDefinition["configurations"]) {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  const def: BlockDefinition = {
    id: "Ring",
    name: "Ring",
    basePoint: pt(0, 0),
    // ⚠ STAMPED as the graph's (§17.3): a stored entity without the stamp is
    // one drawn by hand, and is drawn beside the graph's output (D2).
    entities: [{ ...makeLine("r1", pt(0, 0), pt(1, 0), "0"), generatedBy: "node:draw_n4" }],
    graph: graph(),
    params: { "n1.value": 5, "g.on": true },
    ...(configurations ? { configurations } : {}),
  };
  drawing.setBlock(def);
  const ref: BlockRefEntity = {
    id: "ref1",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("Ring", pt(0, 0)),
  };
  drawing.add(ref);
  drawing.setSelection(["ref1"]);
  return { drawing, session, log };
}

const drawn = (d: Drawing) =>
  componentContents(d.block("Ring")!, d.get("ref1") as BlockRefEntity);
const radius = (d: Drawing) => (drawn(d)[0] as unknown as { radius: number } | undefined)?.radius;

describe("⚠⚠ a VISIBILITY state and a LOOKUP row are the same thing", () => {
  it("a configuration that turns a gate off hides the geometry", () => {
    const { drawing } = harness([{ name: "Hidden", params: { "n1.value": 5, "g.on": false } }]);
    expect(drawn(drawing)).toHaveLength(1);
    const ref = drawing.get("ref1") as BlockRefEntity;
    expect(componentContents(drawing.block("Ring")!, { ...ref, state: "Hidden" })).toHaveLength(0);
  });

  it("and a configuration that turns a number up resizes it — one mechanism", () => {
    const { drawing } = harness([{ name: "Large", params: { "n1.value": 20, "g.on": true } }]);
    const ref = drawing.get("ref1") as BlockRefEntity;
    const out = componentContents(drawing.block("Ring")!, { ...ref, state: "Large" });
    expect((out[0] as unknown as { radius: number }).radius).toBe(20);
  });
});

describe("picking a state", () => {
  it("puts the instance on it, and regenerates", async () => {
    const { drawing, session } = harness([{ name: "Large", params: { "n1.value": 20 } }]);
    await runGesture(session, componentStateCommand, ["Large"]);
    expect((drawing.get("ref1") as BlockRefEntity).state).toBe("Large");
    expect(radius(drawing)).toBe(20);
  });

  it("⚠⚠ CLEARS the instance's own overrides", async () => {
    // Picking a name has to mean the drafter gets what the name says. A handle
    // they dragged last week left on top would give them a "42 inch" door of
    // some other width, with nothing on screen to explain it.
    const { drawing, session } = harness([{ name: "Large", params: { "n1.value": 20 } }]);
    await runGesture(session, componentEditCommand, ["9", "1"]);
    expect(radius(drawing)).toBe(9);
    await runGesture(session, componentStateCommand, ["Large"]);
    expect((drawing.get("ref1") as BlockRefEntity).params).toBeUndefined();
    expect(radius(drawing)).toBe(20);
  });

  it("⚠ but an override made AFTER the pick sticks — that is the layering", async () => {
    const { drawing, session } = harness([{ name: "Large", params: { "n1.value": 20 } }]);
    await runGesture(session, componentStateCommand, ["Large"]);
    await runGesture(session, componentEditCommand, ["31", "1"]);
    expect(radius(drawing)).toBe(31);
    // Still ON the state, so the name is not lost by adjusting one number.
    expect((drawing.get("ref1") as BlockRefEntity).state).toBe("Large");
  });

  it("undoes as one step", async () => {
    const { drawing, session } = harness([{ name: "Large", params: { "n1.value": 20 } }]);
    await runGesture(session, componentStateCommand, ["Large"]);
    historyFor(drawing).undo();
    expect((drawing.get("ref1") as BlockRefEntity).state).toBeUndefined();
    expect(radius(drawing)).toBe(5);
  });
});

describe("saving one", () => {
  it("records every value in force, not just the overridden ones", async () => {
    // A configuration is a complete answer, so a definition that later moves a
    // default must not move what a saved name stands for.
    const { drawing, session } = harness();
    await runGesture(session, componentEditCommand, ["12", "1"]);
    await runGesture(session, componentStateCommand, ["Save", "Wide"]);
    const saved = drawing.block("Ring")!.configurations!;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toEqual({ name: "Wide", params: { "n1.value": 12, "g.on": true } });
  });

  it("⚠ replaces a state of the same name rather than adding a second", async () => {
    const { drawing, session } = harness([{ name: "Wide", params: { "n1.value": 99 } }]);
    await runGesture(session, componentStateCommand, ["Save", "Wide"]);
    const saved = drawing.block("Ring")!.configurations!;
    expect(saved).toHaveLength(1);
    expect(saved[0].params["n1.value"]).toBe(5);
  });

  it("⚠⚠ writes the definition as an UNDOABLE step", async () => {
    // Through `RestoreCommand`, like every other table write here. A direct
    // `setBlock` is outside the history engine, so Ctrl+Z would leave the state
    // behind and the version log would never hear about it — which is exactly
    // what `BLOCK` got wrong once.
    const { drawing, session } = harness();
    await runGesture(session, componentStateCommand, ["Save", "Wide"]);
    expect(drawing.block("Ring")!.configurations).toHaveLength(1);
    historyFor(drawing).undo();
    expect(drawing.block("Ring")!.configurations ?? []).toHaveLength(0);
  });
});

describe("deleting and renaming", () => {
  it("deletes by name", async () => {
    const { drawing, session } = harness([
      { name: "Wide", params: { "n1.value": 20 } },
      { name: "Narrow", params: { "n1.value": 2 } },
    ]);
    await runGesture(session, componentStateCommand, ["Delete", "Wide"]);
    expect(drawing.block("Ring")!.configurations!.map((s) => s.name)).toEqual(["Narrow"]);
  });

  it("⚠⚠ leaves the INSTANCES naming it, so putting it back restores them", async () => {
    // Rewriting the references here would make a delete unrecoverable in a way
    // undo hides: undo puts the table row back, not the names already erased.
    const { drawing, session } = harness([{ name: "Wide", params: { "n1.value": 20 } }]);
    await runGesture(session, componentStateCommand, ["Wide"]);
    await runGesture(session, componentStateCommand, ["Delete", "Wide"]);
    const ref = drawing.get("ref1") as BlockRefEntity;
    expect(ref.state).toBe("Wide");
    // With the state gone it falls back to the declared defaults.
    expect(radius(drawing)).toBe(5);
    historyFor(drawing).undo();
    expect(radius(drawing)).toBe(20);
  });

  it("renames one, keeping its values", async () => {
    const { drawing, session } = harness([{ name: "Wide", params: { "n1.value": 20 } }]);
    await runGesture(session, componentStateCommand, ["Rename", "Wide", "Extra wide"]);
    const saved = drawing.block("Ring")!.configurations!;
    expect(saved).toEqual([{ name: "Extra wide", params: { "n1.value": 20 } }]);
  });
});

describe("what it refuses", () => {
  it("a name the definition does not have", () => {
    const def: BlockDefinition = {
      id: "Ring", name: "Ring", basePoint: pt(0, 0), entities: [],
      graph: graph(), params: { "n1.value": 5 },
      configurations: [{ name: "Wide", params: { "n1.value": 20 } }],
    };
    // §17.8's rule one level up: the name is KEPT and simply does not act, so a
    // file from a newer build comes back out intact.
    expect(effectiveParams(def, { state: "FromTheFuture" })).toEqual({ "n1.value": 5 });
  });

  it("an ordinary block, by name", async () => {
    const { drawing, session, log } = harness();
    drawing.setBlock({ id: "Door", name: "Door", basePoint: pt(0, 0), entities: [] });
    drawing.add({
      id: "ref2", layerId: "0", ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Door", pt(0, 0)),
    });
    drawing.setSelection(["ref2"]);
    log.length = 0;
    await runGesture(session, componentStateCommand, ["Save"]);
    expect(log.join(" ")).toMatch(/Door/);
    expect(session.idle).toBe(true);
  });

  it("deleting when there is nothing to delete", async () => {
    const { drawing, session, log } = harness();
    log.length = 0;
    await runGesture(session, componentStateCommand, ["Delete"]);
    expect(log.join(" ")).toMatch(/COMPSTATE/);
    expect(drawing.block("Ring")!.configurations).toBeUndefined();
  });
});
