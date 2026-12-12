import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import {
  nodeAddCommand,
  nodeConnectCommand,
  nodeMoveCommand,
  nodeSetCommand,
} from "./nodeCommands";
import { freezeLayout, layoutGraph } from "../../ui/graphLayout";
import { historyFor } from "../../engine/commands/historyFor";
import { deserialize, serialize } from "../../io/amdr";
import type { NodeGraph } from "../../engine/graph/nodeGraph";

/**
 * §17.7's `NODEMOVE` — arranging the node editor by hand.
 *
 * ⚠⚠ The rule everything here defends is that a graph is ALL derived or ALL
 * placed, never a mixture. A layout that repacked its derived columns around an
 * authored node would move boxes the drafter never touched, which is the one
 * thing a drag must not do.
 */
function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

/** Three nodes in a chain, so the derived layout has something to say. */
async function chain(session: CommandSession) {
  await runGesture(session, nodeAddCommand, ["number"]);
  await runGesture(session, nodeAddCommand, ["series"]);
  await runGesture(session, nodeAddCommand, ["point"]);
  await runGesture(session, nodeConnectCommand, ["n1.value", "n2.start"]);
  await runGesture(session, nodeConnectCommand, ["n2.values", "n3.x"]);
}

describe("⚠⚠ the first move FREEZES the layout", () => {
  it("gives every node a position, not just the one moved", async () => {
    const { drawing, session } = harness();
    await chain(session);
    expect(drawing.nodeGraph().nodes.every((n) => n.at === undefined)).toBe(true);

    await runGesture(session, nodeMoveCommand, ["n2", "400,300"]);

    const nodes = drawing.nodeGraph().nodes;
    expect(nodes.every((n) => n.at !== undefined)).toBe(true);
    expect(nodes.find((n) => n.id === "n2")!.at).toEqual({ x: 400, y: 300 });
  });

  it("⚠ and the ones NOT moved stay exactly where they were drawn", async () => {
    // The whole reason for freezing. A drafter who drags one box must not see
    // the others shuffle to fill the gap.
    const { drawing, session } = harness();
    await chain(session);
    const before = layoutGraph(drawing.nodeGraph());

    await runGesture(session, nodeMoveCommand, ["n2", "400,300"]);
    const after = layoutGraph(drawing.nodeGraph());

    for (const id of ["n1", "n3"]) {
      expect(after.get(id)!.x).toBe(before.get(id)!.x);
      expect(after.get(id)!.y).toBe(before.get(id)!.y);
    }
  });

  it("a SECOND move changes only the node it names", async () => {
    const { drawing, session } = harness();
    await chain(session);
    await runGesture(session, nodeMoveCommand, ["n2", "400,300"]);
    const settled = drawing.nodeGraph().nodes.map((n) => ({ id: n.id, at: n.at }));

    await runGesture(session, nodeMoveCommand, ["n1", "10,20"]);
    for (const n of drawing.nodeGraph().nodes) {
      if (n.id === "n1") expect(n.at).toEqual({ x: 10, y: 20 });
      else expect(n.at).toEqual(settled.find((s) => s.id === n.id)!.at);
    }
  });
});

describe("freezeLayout on its own", () => {
  it("is a NO-OP on a graph that is already placed", () => {
    const placed: NodeGraph = {
      nodes: [{ id: "a", type: "number", params: {}, at: { x: 1, y: 2 } }],
      wires: [],
    };
    // Same object back, so a second drag does not rewrite what the first settled.
    expect(freezeLayout(placed)).toBe(placed);
  });

  it("⚠ and freezes a PARTLY placed graph the rest of the way", () => {
    // Should not arise — the first move places everything — but a file from
    // elsewhere can carry it, and the mixture is the state with no predictable
    // rule, so it is resolved rather than honoured.
    const mixed: NodeGraph = {
      nodes: [
        { id: "a", type: "number", params: {}, at: { x: 1, y: 2 } },
        { id: "b", type: "number", params: {} },
      ],
      wires: [],
    };
    const out = freezeLayout(mixed);
    expect(out.nodes.every((n) => n.at !== undefined)).toBe(true);
    // The authored one is not disturbed by the resolution.
    expect(out.nodes[0].at).toEqual({ x: 1, y: 2 });
  });
});

describe("what NODEMOVE does and does not touch", () => {
  it("⚠⚠ does NOT regenerate the geometry", async () => {
    /**
     * `graphEdit` evaluates and REPLACES every generated entity, which §17.3
     * gives a fresh id each pass. A move changes nothing the graph makes, so
     * going through there would churn four hundred entity ids to record that a
     * box slid two inches — and anything holding one would break for a reason
     * invisible on screen.
     */
    const { drawing, session } = harness();
    await runGesture(session, nodeAddCommand, ["number"]);
    await runGesture(session, nodeAddCommand, ["number"]);
    await runGesture(session, nodeAddCommand, ["point"]);
    await runGesture(session, nodeAddCommand, ["circle"]);
    // ⚠ A radius of ZERO is not a small circle — the node skips it — so without
    // this the fixture authors nothing and the assertion below is vacuous.
    await runGesture(session, nodeSetCommand, ["n1", "value", "5"]);
    await runGesture(session, nodeConnectCommand, ["n2.value", "n3.x"]);
    await runGesture(session, nodeConnectCommand, ["n2.value", "n3.y"]);
    await runGesture(session, nodeConnectCommand, ["n3.point", "n4.centre"]);
    await runGesture(session, nodeConnectCommand, ["n1.value", "n4.radius"]);
    // ⚠ §17.3's sink, and it is load-bearing for the same reason the radius
    // above is: without it the circle is COMPUTED and never committed, the
    // drawing stays empty, and the assertion below compares [] with [].
    await runGesture(session, nodeAddCommand, ["draw"]);
    await runGesture(session, nodeConnectCommand, ["n4.curve", "n5.curve"]);

    const before = [...drawing.modelSpace().all()].map((e) => e.id);
    expect(before.length).toBeGreaterThan(0);
    await runGesture(session, nodeMoveCommand, ["n3", "400,300"]);
    expect([...drawing.modelSpace().all()].map((e) => e.id)).toEqual(before);
  });

  it("undoes as one step, back to a graph with no positions at all", async () => {
    const { drawing, session } = harness();
    await chain(session);
    await runGesture(session, nodeMoveCommand, ["n2", "400,300"]);
    historyFor(drawing).undo();
    expect(drawing.nodeGraph().nodes.every((n) => n.at === undefined)).toBe(true);
  });

  it("refuses a node that is not there, and an empty graph", async () => {
    const { drawing, session, log } = harness();
    await runGesture(session, nodeMoveCommand, ["n9", "1,1"]);
    expect(log.join(" ")).toMatch(/NODEADD/);

    await chain(session);
    log.length = 0;
    await runGesture(session, nodeMoveCommand, ["n9", "1,1"]);
    expect(log.join(" ")).toMatch(/n9/);
    expect(drawing.nodeGraph().nodes.every((n) => n.at === undefined)).toBe(true);
  });
});

describe("a position survives the file", () => {
  it("in the drawing's own graph", async () => {
    const { drawing, session } = harness();
    await chain(session);
    await runGesture(session, nodeMoveCommand, ["n2", "400,300"]);

    const { drawing: back } = deserialize(JSON.parse(JSON.stringify(serialize(drawing))), "d2");
    expect(back.nodeGraph().nodes.find((n) => n.id === "n2")!.at).toEqual({ x: 400, y: 300 });
  });

  it("⚠ and a graph that has never been arranged writes no positions", async () => {
    // Sparse, so a drawing nobody has dragged in is byte-identical to what it
    // was before positions existed.
    const { drawing, session } = harness();
    await chain(session);
    const dto = JSON.parse(JSON.stringify(serialize(drawing))) as { nodes?: unknown[] };
    expect(JSON.stringify(dto.nodes)).not.toMatch(/"at"/);
  });
});
