import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import { nodeAddCommand, nodeConnectCommand, nodePromoteCommand, nodeSetCommand } from "./nodeCommands";
import { componentContents } from "../../engine/scene/component";
import { flattenBlockRef } from "../../engine/scene/blockGeometry";
import type { BlockRefEntity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §17.6's `NODEPROMOTE` — a graph becomes a component, and the drawing gets an
 * instance of it.
 *
 * ⚠⚠ **MOVE, not copy** (decided 2026-09-01). Everything here is about the two
 * halves of that word: what LEAVES the drawing, and what appears in its place.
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

/** A graph that draws one circle of radius 5 at the origin. */
async function circleGraph(session: CommandSession) {
  await runGesture(session, nodeAddCommand, ["number"]); // n1 — the radius
  await runGesture(session, nodeAddCommand, ["number"]); // n2 — zero
  await runGesture(session, nodeAddCommand, ["point"]); //  n3
  await runGesture(session, nodeAddCommand, ["circle"]); // n4
  await runGesture(session, nodeSetCommand, ["n1", "value", "5"]);
  await runGesture(session, nodeConnectCommand, ["n2.value", "n3.x"]);
  await runGesture(session, nodeConnectCommand, ["n2.value", "n3.y"]);
  await runGesture(session, nodeConnectCommand, ["n3.point", "n4.centre"]);
  await runGesture(session, nodeConnectCommand, ["n1.value", "n4.radius"]);
  // §17.3's sink — n5. A circle node computes; only `draw` commits.
  await runGesture(session, nodeAddCommand, ["draw"]);
  await runGesture(session, nodeConnectCommand, ["n4.curve", "n5.curve"]);
}

const refs = (d: Drawing): BlockRefEntity[] =>
  [...d.modelSpace().all()].filter((e): e is BlockRefEntity => e.type === "blockref");

describe("promoting a graph", () => {
  it("⚠⚠ MOVES it: the drawing keeps an instance and nothing else", async () => {
    const { drawing, session } = harness();
    await circleGraph(session);
    const madeBefore = [...drawing.modelSpace().all()];
    expect(madeBefore).toHaveLength(1);

    await runGesture(session, nodePromoteCommand, ["Widget"]);

    // The graph LEFT.
    expect(drawing.nodeGraph().nodes).toEqual([]);
    // And so did the geometry it made — replaced by exactly one reference.
    const all = [...drawing.modelSpace().all()];
    expect(all).toHaveLength(1);
    expect(all[0].type).toBe("blockref");
    // Which is not the circle wearing a new name.
    expect(all[0].id).not.toBe(madeBefore[0].id);
  });

  it("⚠ the screen looks the same afterwards", async () => {
    // The whole reason move beats copy. What the reference flattens to has to be
    // the circle that was standing there a moment ago, in the same place.
    const { drawing, session } = harness();
    await circleGraph(session);
    const before = [...drawing.modelSpace().all()][0] as { radius: number; center: { x: number; y: number } };
    await runGesture(session, nodePromoteCommand, ["Widget"]);
    const out = flattenBlockRef(refs(drawing)[0], (id) => drawing.block(id));
    expect(out).toHaveLength(1);
    const after = out[0] as unknown as { radius: number; center: { x: number; y: number } };
    expect(after.radius).toBe(before.radius);
    expect(after.center).toEqual(before.center);
  });

  it("⚠ puts the reference where the definition is BASED", async () => {
    // The two travel together or the instance lands somewhere the geometry
    // never was. Either value would do — a definition keeps its own coordinates
    // and stores the base alongside, which is `BLOCK`'s rule — so what has to
    // hold is that these two are the SAME point, not what point it is.
    const { drawing, session } = harness();
    await circleGraph(session);
    await runGesture(session, nodePromoteCommand, ["Widget"]);
    expect(refs(drawing)[0].at).toEqual(drawing.block("Widget")!.basePoint);
  });

  it("declares every node parameter, keyed nodeId.param", async () => {
    const { drawing, session } = harness();
    await circleGraph(session);
    await runGesture(session, nodePromoteCommand, ["Widget"]);
    const def = drawing.block("Widget")!;
    expect(def.params).toBeDefined();
    expect(def.params!["n1.value"]).toBe(5);
    expect(def.params!["n2.value"]).toBe(0);
  });

  it("and the instance can then be turned", async () => {
    const { drawing, session } = harness();
    await circleGraph(session);
    await runGesture(session, nodePromoteCommand, ["Widget"]);
    const def = drawing.block("Widget")!;
    const bigger = componentContents(def, { params: { "n1.value": 12 } });
    expect((bigger[0] as unknown as { radius: number }).radius).toBe(12);
  });

  it("⚠⚠ undoes as ONE step — graph, geometry and table row together", async () => {
    // The half a two-command version got wrong for `BLOCK`: Ctrl+Z brought the
    // geometry back and left the definition behind.
    const { drawing, session } = harness();
    await circleGraph(session);
    await runGesture(session, nodePromoteCommand, ["Widget"]);
    expect(drawing.block("Widget")).toBeDefined();

    historyFor(drawing).undo();

    expect(drawing.nodeGraph().nodes).toHaveLength(5);
    expect(drawing.block("Widget")).toBeUndefined();
    const back = [...drawing.modelSpace().all()];
    expect(back).toHaveLength(1);
    expect(back[0].type).toBe("circle");
  });
});

describe("what promoting refuses", () => {
  it("an empty graph", async () => {
    const { drawing, session, log } = harness();
    await runGesture(session, nodePromoteCommand, ["Widget"]);
    expect(drawing.blocks()).toHaveLength(0);
    expect(log.join(" ")).toMatch(/NODEADD/);
  });

  it("⚠ a graph that draws NOTHING", async () => {
    // It would promote to a definition drawing nothing, which on screen is
    // indistinguishable from a failed command — and PURGE would take it away
    // again as an empty block.
    const { drawing, session } = harness();
    await runGesture(session, nodeAddCommand, ["number"]);
    await runGesture(session, nodePromoteCommand, ["Widget"]);
    expect(drawing.blocks()).toHaveLength(0);
    expect(drawing.nodeGraph().nodes).toHaveLength(1);
  });

  it("a name already in use, at the prompt rather than after", async () => {
    const { drawing, session } = harness();
    await circleGraph(session);
    await runGesture(session, nodePromoteCommand, ["Widget"]);
    // A second graph, promoted under the same name.
    await circleGraph(session);
    const out = await runGesture(session, nodePromoteCommand, ["Widget"]);
    // The prompt refused and is still standing, which is what `validate` does.
    expect(out.asking).toBe(true);
    expect(drawing.blocks()).toHaveLength(1);
    session.cancel();
  });
});
