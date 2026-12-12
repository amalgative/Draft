import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import {
  nodeAddCommand,
  nodeConnectCommand,
  nodeDisconnectCommand,
  nodeSetCommand,
} from "./nodeCommands";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §17.7's `NODEDISCONNECT` — the inverse of `NODECONNECT`, which had none.
 *
 * ⚠⚠ Until this existed the only ways to undo a connection were `NODEDELETE`,
 * which takes the whole node and every wire touching it, or editing the text
 * form. Connect having a command and disconnect not having one was a hole
 * rather than a decision: §17.7 names five gestures and nobody asked what the
 * inverse of one of them was.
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

/** A circle of radius 5 at the origin, DRAWN — five nodes, five wires. */
async function circle(session: CommandSession) {
  await runGesture(session, nodeAddCommand, ["number"]);
  await runGesture(session, nodeAddCommand, ["number"]);
  await runGesture(session, nodeAddCommand, ["point"]);
  await runGesture(session, nodeAddCommand, ["circle"]);
  await runGesture(session, nodeSetCommand, ["n1", "value", "5"]);
  await runGesture(session, nodeConnectCommand, ["n2.value", "n3.x"]);
  await runGesture(session, nodeConnectCommand, ["n2.value", "n3.y"]);
  await runGesture(session, nodeConnectCommand, ["n3.point", "n4.centre"]);
  await runGesture(session, nodeConnectCommand, ["n1.value", "n4.radius"]);
  // §17.3's sink — n5, and the wire count below counts it.
  await runGesture(session, nodeAddCommand, ["draw"]);
  await runGesture(session, nodeConnectCommand, ["n4.curve", "n5.curve"]);
}

describe("removing a wire", () => {
  it("⚠⚠ is named by its INPUT end, which identifies exactly one", async () => {
    // An input takes at most one wire; an output may feed many. Naming the
    // source would be ambiguous and the command would have to ask twice.
    const { drawing, session } = harness();
    await circle(session);
    expect(drawing.nodeGraph().wires).toHaveLength(5);
    await runGesture(session, nodeDisconnectCommand, ["n4.radius"]);
    const wires = drawing.nodeGraph().wires;
    expect(wires).toHaveLength(4);
    expect(wires.some((w) => w.to.node === "n4" && w.to.socket === "radius")).toBe(false);
  });

  it("⚠ leaves the NODES alone — this is not NODEDELETE", async () => {
    const { drawing, session } = harness();
    await circle(session);
    await runGesture(session, nodeDisconnectCommand, ["n4.radius"]);
    expect(drawing.nodeGraph().nodes).toHaveLength(5);
  });

  it("⚠⚠ REGENERATES, because an unwired input is an empty list", async () => {
    // Unlike NODEMOVE, removing a wire changes what the graph MAKES: the circle
    // node has no radius, so it authors nothing. The geometry has to go in the
    // same step or the drawing shows a circle the graph no longer describes.
    const { drawing, session } = harness();
    await circle(session);
    expect([...drawing.modelSpace().all()]).toHaveLength(1);
    await runGesture(session, nodeDisconnectCommand, ["n4.radius"]);
    expect([...drawing.modelSpace().all()]).toHaveLength(0);
  });

  it("undoes as one step, wire and geometry together", async () => {
    const { drawing, session } = harness();
    await circle(session);
    await runGesture(session, nodeDisconnectCommand, ["n4.radius"]);
    historyFor(drawing).undo();
    expect(drawing.nodeGraph().wires).toHaveLength(5);
    expect([...drawing.modelSpace().all()]).toHaveLength(1);
  });

  it("takes only the one named, when an output feeds several", async () => {
    // `n2.value` feeds both n3.x and n3.y. Disconnecting one must not take both.
    const { drawing, session } = harness();
    await circle(session);
    await runGesture(session, nodeDisconnectCommand, ["n3.x"]);
    const wires = drawing.nodeGraph().wires;
    expect(wires.some((w) => w.to.socket === "y")).toBe(true);
    expect(wires.some((w) => w.to.socket === "x")).toBe(false);
  });
});

describe("what it refuses", () => {
  it("⚠ a socket nothing is wired into, naming which END it wants", async () => {
    /**
     * A drafter who typed the OUTPUT end gets told nothing is wired there,
     * which is the fact that tells them what the command is asking for.
     *
     * ⚠⚠ Matched on the REFUSAL's own words, not on the socket name. The
     * session echoes every answer as it is typed, so `n1.value` is in the log
     * whether or not anything refused — the first version of this test asserted
     * exactly that and passed with the refusal deleted. A mutant found it.
     */
    const { drawing, session, log } = harness();
    await circle(session);
    log.length = 0;
    await runGesture(session, nodeDisconnectCommand, ["n1.value"]);
    expect(log.join(" ")).toMatch(/wired into/i);
    expect(drawing.nodeGraph().wires).toHaveLength(5);
  });

  it("a graph with no wires at all", async () => {
    // ⚠ Same trap: `log.length > 0` is true from the command's own name echo.
    const { session, log } = harness();
    await runGesture(session, nodeAddCommand, ["number"]);
    log.length = 0;
    await runGesture(session, nodeDisconnectCommand, ["n1.value"]);
    expect(log.join(" ")).toMatch(/wired yet/i);
    expect(session.idle).toBe(true);
  });

  it("something that is not a node.socket at all", async () => {
    const { drawing, session } = harness();
    await circle(session);
    await runGesture(session, nodeDisconnectCommand, ["nonsense"]);
    expect(drawing.nodeGraph().wires).toHaveLength(5);
  });
});
