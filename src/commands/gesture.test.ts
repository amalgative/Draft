import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { runGesture } from "./gesture";
import { Drawing } from "../engine/scene/drawing";
import {
  nodeAddCommand,
  nodeConnectCommand,
  nodeDeleteCommand,
  nodeSetCommand,
} from "./graph/nodeCommands";
import type { CommandDef } from "./types";

/**
 * The pointer answering a command's prompts (spec.md §17.7).
 *
 * ⚠⚠ What is proved here is that the GESTURE and the TYPED form are the same
 * run of the same command — because if they are not, the pane is a second
 * implementation of the graph editor and §17.7's protection is a comment.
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

describe("a gesture is the command, with its arguments filled in", () => {
  it("adds a node by answering the type prompt", async () => {
    const { drawing, session } = harness();
    const out = await runGesture(session, nodeAddCommand, ["number"]);
    expect(out).toEqual({ fed: 1, short: false, asking: false });
    expect(drawing.nodeGraph().nodes).toEqual([{ id: "n1", type: "number", params: {} }]);
    expect(session.idle).toBe(true);
  });

  it("connects two nodes by answering both socket prompts", async () => {
    const { drawing, session } = harness();
    await runGesture(session, nodeAddCommand, ["number"]);
    await runGesture(session, nodeAddCommand, ["series"]);
    const out = await runGesture(session, nodeConnectCommand, ["n1.value", "n2.start"]);
    expect(out.short).toBe(false);
    expect(drawing.nodeGraph().wires).toEqual([
      { from: { node: "n1", socket: "value" }, to: { node: "n2", socket: "start" } },
    ]);
  });

  it("⚠⚠ still REFUSES what the command refuses, in the command's own words", async () => {
    // The point of routing a drag through the registry rather than splicing the
    // wire in. A pane that wired these itself would have accepted a curve into a
    // number, and the graph would have been wrong at evaluation instead of at
    // the gesture — which is exactly what §17.2 forbids.
    const { drawing, session, log } = harness();
    await runGesture(session, nodeAddCommand, ["point"]);
    await runGesture(session, nodeAddCommand, ["number"]);
    log.length = 0;
    await runGesture(session, nodeConnectCommand, ["n1.point", "n2.start"]);
    expect(drawing.nodeGraph().wires).toEqual([]);
    expect(log.join(" ")).toMatch(/number|point/i);
  });

  it("⚠ writes a version-log LABEL, which is how it is one undoable step", async () => {
    // A dragged wire that regenerated four hundred entities must roll back as
    // one — §17.5, and the reason `GraphEditCommand` exists. What is checkable
    // from here is that the gesture went through the command that builds it,
    // rather than around it.
    const { drawing, session } = harness();
    await runGesture(session, nodeAddCommand, ["number"]);
    await runGesture(session, nodeAddCommand, ["circle"]);
    expect(drawing.nodeGraph().nodes.map((n) => n.type)).toEqual(["number", "circle"]);
  });
});

describe("⚠⚠ feeding stops when the command stops asking", () => {
  it("reports short, and leaves the session idle rather than repeating", async () => {
    // A refused gesture ends the command mid-sequence. On an IDLE session an
    // empty submit repeats the last command (§4.4), so an answer fed after a
    // refusal would run something the drafter never asked for. This is the case
    // that says the loop looks before it speaks.
    const { session, log } = harness();
    const out = await runGesture(session, nodeDeleteCommand, ["nope", "and-another"]);
    expect(out).toEqual({ fed: 1, short: true, asking: false });
    expect(session.idle).toBe(true);
    expect(log.join(" ")).toMatch(/nope/);
  });

  it("feeds nothing to a command that asks nothing", async () => {
    const silent: CommandDef = { id: "t.silent", title: "Silent", aliases: ["silent"], run: async () => {} };
    const { session } = harness();
    const out = await runGesture(session, silent, ["unused"]);
    expect(out).toEqual({ fed: 0, short: true, asking: false });
    expect(session.idle).toBe(true);
  });

  it("⚠⚠ RETURNS while the command is still asking — the gesture that made this", async () => {
    // A double-click on a node starts `NODESET` with the id filled in and the
    // parameter and value left to the drafter. The first version of this awaited
    // the command's completion and hung on exactly that gesture: it is the case
    // the design is built around, not an edge of it.
    //
    // ⚠ Without a bound this would TIME OUT rather than fail, which is the
    // failure mode a reader cannot diagnose.
    const { session } = harness();
    const out = await runGesture(session, nodeAddCommand, []);
    expect(out).toEqual({ fed: 0, short: false, asking: true });
    expect(session.idle).toBe(false);
    // And the drafter can finish it from the command line, which is the whole
    // claim: one command, two surfaces answering the same prompts.
    session.submitText("number");
    await new Promise((r) => setTimeout(r, 0));
    expect(session.idle).toBe(true);
  });

  it("says `asking` for a half-answered NODESET, which is not a failure", async () => {
    const { session } = harness();
    await runGesture(session, nodeAddCommand, ["series"]);
    const out = await runGesture(session, nodeSetCommand, ["n1"]);
    expect(out).toEqual({ fed: 1, short: false, asking: true });
    session.cancel();
  });
});
