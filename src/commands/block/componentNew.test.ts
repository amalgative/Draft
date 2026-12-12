import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import { componentNewCommand } from "./stateCommands";
import { componentContents } from "../../engine/scene/component";
import { historyFor } from "../../engine/commands/historyFor";
import { pt } from "../../engine/geometry/vec";
import { makeLine } from "../../engine/scene/entity";

/**
 * §17.6's `COMPNEW` — a new, empty component to build a graph in.
 *
 * ⚠⚠ **The door that makes the block editor the place you BUILD**, rather than
 * only the place you go back to. Until it existed the sole route to a component
 * was to build loose in the drawing and `NODEPROMOTE` out, which puts scaffolding
 * in a drawing that is not the thing being made.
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

describe("making one", () => {
  it("creates a definition that IS a component, and empty", async () => {
    const { drawing, session } = harness();
    await runGesture(session, componentNewCommand, ["Widget"]);
    const def = drawing.block("Widget")!;
    expect(def).toBeDefined();
    expect(def.graph).toEqual({ nodes: [], wires: [] });
    expect(def.entities).toEqual([]);
  });

  it("⚠⚠ carries an EMPTY graph rather than none", () => {
    /**
     * `componentContents` decides whether a definition is a component by whether
     * `graph` EXISTS. One created without it would be an ordinary block that the
     * node editor refuses to open — the single thing this command exists to
     * avoid — and `BEDIT` would open it on geometry instead of on a graph.
     */
    const { drawing, session } = harness();
    return runGesture(session, componentNewCommand, ["Widget"]).then(() => {
      const def = drawing.block("Widget")!;
      expect("graph" in def).toBe(true);
      // It draws nothing until a graph is built in it, which is honest.
      expect(componentContents(def, {})).toEqual([]);
    });
  });

  it("is ONE undoable step", async () => {
    const { drawing, session } = harness();
    await runGesture(session, componentNewCommand, ["Widget"]);
    expect(drawing.block("Widget")).toBeDefined();
    historyFor(drawing).undo();
    expect(drawing.block("Widget")).toBeUndefined();
  });

  it("refuses a name already in use, at the prompt", async () => {
    const { drawing, session } = harness();
    drawing.setBlock({
      id: "Door",
      name: "Door",
      basePoint: pt(0, 0),
      entities: [makeLine("d1", pt(0, 0), pt(3, 0), "0")],
    });
    const out = await runGesture(session, componentNewCommand, ["Door"]);
    // The prompt refused and is still standing, which is what `validate` does.
    expect(out.asking).toBe(true);
    expect(drawing.block("Door")!.graph).toBeUndefined();
    session.cancel();
  });

  it("⚠ and a cancelled name makes nothing", async () => {
    const { drawing, session } = harness();
    await runGesture(session, componentNewCommand, []);
    session.cancel();
    expect(drawing.blocks()).toHaveLength(0);
  });
});
