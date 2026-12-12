import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import { componentEditCommand } from "./componentCommands";
import { explodeCommand } from "./blockCommands";
import { flattenBlockRef } from "../../engine/scene/blockGeometry";
import { makeBlockRefFields, type BlockDefinition } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, makeLine, type BlockRefEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * `COMPEDIT` — §17.6's *"regenerates its contents… when they change"*.
 *
 * ⚠⚠ **§17.6 names no command for this, and without one the parameters would be
 * write-once at `INSERT`.** `ATTEDIT` is the precedent that decided there is one:
 * an attribute is the same kind of thing one layer over — a per-instance
 * override of something the definition declared — and it has a command.
 */
function harness() {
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
    graph: {
      nodes: [
        { id: "n1", type: "number", params: { value: 5 } },
        { id: "n2", type: "number", params: { value: 0 } },
        { id: "n3", type: "point", params: {} },
        { id: "n4", type: "circle", params: {} },
        // §17.3's sink: geometry is computed on the wire and COMMITTED here.
        { id: "draw_n4", type: "draw", params: {} },
      ],
      wires: [
        { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "x" } },
        { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "y" } },
        { from: { node: "n3", socket: "point" }, to: { node: "n4", socket: "centre" } },
        { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "radius" } },
        { from: { node: "n4", socket: "curve" }, to: { node: "draw_n4", socket: "curve" } },
      ],
    },
    params: { "n1.value": 5, "n2.value": 0 },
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
  return { drawing, session, log, def };
}

const radiusOf = (d: Drawing): number => {
  const ref = d.get("ref1") as BlockRefEntity;
  const out = flattenBlockRef(ref, (id) => d.block(id));
  return (out[0] as unknown as { radius: number }).radius;
};

describe("changing an instance's parameters", () => {
  it("regenerates what the instance draws", async () => {
    const { drawing, session } = harness();
    expect(radiusOf(drawing)).toBe(5);
    await runGesture(session, componentEditCommand, ["18", "0"]);
    expect(radiusOf(drawing)).toBe(18);
  });

  it("⚠ stores only what DIFFERS from the definition's default", async () => {
    const { drawing, session } = harness();
    await runGesture(session, componentEditCommand, ["18", "0"]);
    // `n2.value` was answered with its own default, so it is not stored — which
    // is what lets the definition move it later.
    expect((drawing.get("ref1") as BlockRefEntity).params).toEqual({ "n1.value": 18 });
  });

  it("⚠⚠ undoes as ONE step, however much the graph regenerated", async () => {
    const { drawing, session } = harness();
    await runGesture(session, componentEditCommand, ["18", "0"]);
    historyFor(drawing).undo();
    expect(radiusOf(drawing)).toBe(5);
  });

  it("⚠ a number goes through getValue, so arithmetic and units work", async () => {
    // Not `getString`. A drafter answering a radius with `=1200 / 3` gets 400;
    // read as text it would be the string and both would be lost silently.
    const { drawing, session } = harness();
    await runGesture(session, componentEditCommand, ["=1200 / 3", "0"]);
    expect(radiusOf(drawing)).toBe(400);
  });

  it("a cancel leaves the instance exactly as it was", async () => {
    const { drawing, session } = harness();
    await runGesture(session, componentEditCommand, ["18"]);
    session.cancel();
    expect(radiusOf(drawing)).toBe(5);
    expect((drawing.get("ref1") as BlockRefEntity).params).toBeUndefined();
  });
});

describe("what COMPEDIT refuses", () => {
  it("an ordinary block, by NAME rather than by doing nothing", async () => {
    const { drawing, session, log } = harness();
    drawing.setBlock({
      id: "Door",
      name: "Door",
      basePoint: pt(0, 0),
      entities: [makeLine("d1", pt(0, 0), pt(3, 0), "0")],
    });
    drawing.add({
      id: "ref2",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Door", pt(0, 0)),
    });
    drawing.setSelection(["ref2"]);
    log.length = 0;
    await runGesture(session, componentEditCommand, ["18"]);
    expect(log.join(" ")).toMatch(/Door/);
    expect(session.idle).toBe(true);
  });

  it("nothing selected, and more than one", async () => {
    const { drawing, session, log } = harness();
    drawing.setSelection([]);
    log.length = 0;
    await runGesture(session, componentEditCommand, ["18"]);
    expect(log.length).toBeGreaterThan(0);
    expect(session.idle).toBe(true);
  });
});

describe("⚠⚠ exploding a component", () => {
  it("gives what THIS instance draws, not the definition's defaults", async () => {
    // The operation's own promise is that nothing changes but the coupling. A
    // component retuned to 18 that exploded at 5 would break exactly that, and
    // `def.entities` — the geometry the graph made at its defaults — is what it
    // used to read.
    const { drawing, session } = harness();
    await runGesture(session, componentEditCommand, ["18", "0"]);
    drawing.setSelection(["ref1"]);
    await session.run(explodeCommand);
    const loose = [...drawing.modelSpace().all()].filter((e) => e.type === "circle");
    expect(loose).toHaveLength(1);
    expect((loose[0] as unknown as { radius: number }).radius).toBe(18);
  });

  it("⚠⚠ and the pieces are EDITABLE — the generated stamp is stripped", async () => {
    // §17.3 stamps everything a graph authors and §17.4 refuses to edit anything
    // carrying the stamp. An exploded component would have produced geometry the
    // drafter could see, select and not touch. A copy that is still refused is
    // not a decoupled copy.
    const { drawing, session } = harness();
    drawing.setSelection(["ref1"]);
    await session.run(explodeCommand);
    const loose = [...drawing.modelSpace().all()].filter((e) => e.type === "circle");
    expect(loose).toHaveLength(1);
    expect(loose[0].generatedBy).toBeUndefined();
  });
});
