import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import {
  nodeAddCommand,
  nodeConnectCommand,
  nodeDeleteCommand,
  nodePromoteCommand,
  nodeSetCommand,
  nodeTextCommand,
} from "./nodeCommands";
import { nodePickCommand, pickNodeHolding, preselectPickTarget } from "./nodePickCommands";
import { makeCircle, makeLine, type CircleEntity } from "../../engine/scene/entity";
import { evaluateGraph } from "../../engine/graph/evaluate";
import { parseGraph, printGraph } from "../../engine/graph/graphText";
import { pt } from "../../engine/geometry/vec";

/**
 * §17's `pick` — the graph reading what is already drawn (added 2026-09-02).
 *
 * ⚠⚠ Every other node in the set MAKES something out of numbers. Without one
 * that reads, a graph can only generate into an empty part of the drawing and
 * cannot answer *"put a circle on the end of that line I drew"*.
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

/** A line from (10,20) to (40,50), selected — the thing a drafter would pick. */
function drawnLine(drawing: Drawing) {
  const line = makeLine("e1", pt(10, 20), pt(40, 50), drawing.activeLayer);
  drawing.add(line);
  drawing.setSelection(["e1"]);
  return line;
}

/** A circle around whatever `n1` reads, radius 5, DRAWN. */
async function circleOnPicked(session: CommandSession) {
  await runGesture(session, nodeAddCommand, ["number"]);
  await runGesture(session, nodeAddCommand, ["circle"]);
  await runGesture(session, nodeSetCommand, ["n2", "value", "5"]);
  await runGesture(session, nodeConnectCommand, ["n1.at", "n3.centre"]);
  await runGesture(session, nodeConnectCommand, ["n2.value", "n3.radius"]);
  // §17.3's sink. A circle node computes; only `draw` commits.
  await runGesture(session, nodeAddCommand, ["draw"]);
  await runGesture(session, nodeConnectCommand, ["n3.curve", "n4.curve"]);
}

const circles = (drawing: Drawing): CircleEntity[] =>
  [...drawing.modelSpace().all()].filter((e): e is CircleEntity => e.type === "circle");

describe("a graph reading objects already drawn", () => {
  it("⚠⚠ draws where the picked object IS, not where a number says", async () => {
    const { drawing, session } = harness();
    drawnLine(drawing);
    await runGesture(session, nodePickCommand, ["New"]);
    await circleOnPicked(session);

    const made = circles(drawing);
    expect(made).toHaveLength(1);
    // The line's START — `gripPoints(line)[0]`, the point a drafter can already
    // see and drag. Pinned by value so a reorder of that list is caught here
    // rather than by a drawing that quietly moved.
    expect(made[0].center).toEqual({ x: 10, y: 20 });
    expect(made[0].radius).toBe(5);
  });

  /**
   * §17.8a — the graph FOLLOWS what it reads.
   *
   * ⚠⚠ **This test shipped inverted on 2026-09-02, as a ⛔ pinning the gap**,
   * with a note saying that when it failed the feature had arrived. It failed
   * within the hour. Kept in that shape deliberately: a limitation written as a
   * test is the only kind nobody has to remember.
   *
   * ⚠ What made it possible was moving the graph's output from RECORDED on the
   * undo stack to DERIVED through §3.10's pass — the same pass that already
   * makes a dimension follow the geometry it measures.
   */
  it("⚠⚠ moves what it drew when the picked object moves", async () => {
    const { drawing, session } = harness();
    drawnLine(drawing);
    await runGesture(session, nodePickCommand, ["New"]);
    await circleOnPicked(session);
    expect(circles(drawing)[0].center).toEqual({ x: 10, y: 20 });

    drawing.replace(makeLine("e1", pt(100, 200), pt(130, 230), drawing.activeLayer));
    expect(circles(drawing)[0].center).toEqual({ x: 100, y: 200 });
    expect(circles(drawing), "one circle, not a second beside the first").toHaveLength(1);
  });

  it("⚠⚠ and follows it BACK, with nothing recording that it has to", async () => {
    // Undo is a mutation like any other: putting the line back propagates, which
    // regenerates. §3.10's own bargain — a dimension follows what it measures in
    // both directions and neither stores the result.
    const { drawing, session } = harness();
    drawnLine(drawing);
    await runGesture(session, nodePickCommand, ["New"]);
    await circleOnPicked(session);

    drawing.replace(makeLine("e1", pt(100, 200), pt(130, 230), drawing.activeLayer));
    expect(circles(drawing)[0].center).toEqual({ x: 100, y: 200 });
    drawing.replace(makeLine("e1", pt(10, 20), pt(40, 50), drawing.activeLayer));
    expect(circles(drawing)[0].center).toEqual({ x: 10, y: 20 });
  });

  it("⚠⚠ erasing a picked object leaves what it drew, rather than emptying in silence", async () => {
    // The extrusion and boolean rule — "the cached mesh stays". A regeneration
    // runs inside a mutation, where there is nobody to tell; wiping every
    // generated entity to explain an erase would be the silent-wrong case, and
    // undoing the erase brings the line back and regenerates from it.
    const { drawing, session } = harness();
    drawnLine(drawing);
    await runGesture(session, nodePickCommand, ["New"]);
    await circleOnPicked(session);
    expect(circles(drawing)).toHaveLength(1);

    drawing.remove(["e1"]);
    expect(circles(drawing), "still drawn — the refusal is reported at the next graph edit").toHaveLength(1);

    drawing.add(makeLine("e1", pt(70, 80), pt(90, 100), drawing.activeLayer));
    expect(circles(drawing)[0].center, "and it picks up again from the restored line").toEqual({
      x: 70,
      y: 80,
    });
  });

  it("⚠⚠ a node deleted from the graph stops triggering regenerations", async () => {
    /**
     * The edges registered last time are cleared BY NAME. Without that, an
     * entity a deleted node used to read goes on re-running the graph forever,
     * and nothing on screen says why.
     *
     * ⚠ Observed through ID CHURN, because a regeneration that produced the
     * same geometry is invisible any other way: §17.3 gives every generated
     * entity a FRESH id on each pass, so an unchanged id is proof the pass did
     * not run.
     *
     * ⚠⚠ **The graph keeps a SECOND circle that does not read the line**, and
     * the first version of this test did not — which made it vacuous exactly
     * where it mattered. With only the picked circle, deleting the pick node
     * leaves the drawing empty, so "the ids did not change" compared `[]` with
     * `[]` and a mutant that never cleared an edge sailed through it. **A test
     * whose subject disappears in the state it is checking is not a test of that
     * state.**
     */
    const { drawing, session } = harness();
    drawnLine(drawing);
    await runGesture(session, nodeTextCommand, [
      'n1 = pick(ids: "e1"); n2 = number(value: 5); n3 = circle(centre: n1.at, radius: n2.value); ' +
        "n4 = number(value: 0); n5 = point(x: n4.value, y: n4.value); " +
        "n6 = circle(centre: n5.point, radius: n2.value); " +
        // §17.3's sinks — one each, because an input socket takes ONE wire.
        "n7 = draw(curve: n3.curve); n8 = draw(curve: n6.curve)",
    ]);
    expect(circles(drawing), "one from the pick, one from numbers").toHaveLength(2);

    const before = circles(drawing).map((c) => c.id);
    drawing.replace(makeLine("e1", pt(100, 200), pt(130, 230), drawing.activeLayer));
    expect(circles(drawing).map((c) => c.id), "moving a picked line re-runs the graph").not.toEqual(
      before,
    );

    await runGesture(session, nodeDeleteCommand, ["n1"]);
    const independent = circles(drawing).map((c) => c.id);
    expect(independent, "the circle built from numbers is still drawn").toHaveLength(1);

    drawing.replace(makeLine("e1", pt(0, 0), pt(5, 5), drawing.activeLayer));
    expect(
      circles(drawing).map((c) => c.id),
      "nothing reads the line now, so nothing may be listening to it",
    ).toEqual(independent);
  });

  it("⚠ a pick node with nothing picked is an EMPTY list, not a refusal", () => {
    // A node just added has no ids yet. Refusing until it was filled in would
    // destroy every other node's geometry the moment one was created.
    //
    // ⚠ Asserted against the EVALUATOR rather than against the echo log: the
    // session echoes what a driver submits, so a log that mentions "pick" says
    // only that the word was typed — the false positive a mutant found in
    // `nodeDisconnect.test.ts`.
    const parsed = parseGraph('n1 = pick(ids: ""); n2 = number(value: 5)');
    if (!("graph" in parsed)) throw new Error("the fixture must parse");
    const r = evaluateGraph(parsed.graph, {
      nextId: () => "x",
      layerId: "0",
      lookup: () => undefined,
    });
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
  });
});

describe("what a pick node may NOT read", () => {
  it("⚠⚠ refuses a GENERATED object at the command, before the state exists", async () => {
    const { drawing, session, log } = harness();
    // A graph that draws a circle at the origin, then an attempt to pick it.
    await runGesture(session, nodeAddCommand, ["number"]);
    await runGesture(session, nodeAddCommand, ["number"]);
    await runGesture(session, nodeAddCommand, ["point"]);
    await runGesture(session, nodeAddCommand, ["circle"]);
    await runGesture(session, nodeSetCommand, ["n1", "value", "5"]);
    // ⚠ `n2` is wired into BOTH of the point's inputs. §17.2 matches per index
    // and a single value does not broadcast, so an unwired `y` would make the
    // point list empty and the circle node would author nothing to pick.
    await runGesture(session, nodeConnectCommand, ["n2.value", "n3.x"]);
    await runGesture(session, nodeConnectCommand, ["n2.value", "n3.y"]);
    await runGesture(session, nodeConnectCommand, ["n3.point", "n4.centre"]);
    await runGesture(session, nodeConnectCommand, ["n1.value", "n4.radius"]);
    // §17.3's sink: without it the circle is computed and never committed, so
    // there would be nothing generated to attempt to pick — and this test would
    // pass for the wrong reason by refusing an object that does not exist.
    await runGesture(session, nodeAddCommand, ["draw"]);
    await runGesture(session, nodeConnectCommand, ["n4.curve", "n5.curve"]);

    const made = circles(drawing);
    expect(made.length, "the graph has to have drawn something to pick").toBeGreaterThan(0);
    drawing.setSelection([made[0].id]);
    const before = drawing.nodeGraph().nodes.length;

    await runGesture(session, nodePickCommand, ["New"]);
    // ⚠ The refusal's OWN words. Matching the entity id would pass whether or
    // not anything refused, because the session echoes what a driver submits —
    // the false positive a mutant found in `nodeDisconnect.test.ts`.
    expect(log.join(" ")).toMatch(/drawn by the graph/i);
    expect(drawing.nodeGraph().nodes).toHaveLength(before);
  });

  it("⚠⚠ refuses a generated id at EVALUATION, which is the door a file comes in by", () => {
    // A text graph, a pasted line, a file an older build wrote — none of them
    // pass through `NODEPICK`, and §17.3 gives a generated entity a fresh id
    // every pass, so reading one is a feedback loop through the drawing that
    // the DAG check cannot see.
    const drawing = new Drawing("d1", "Drawing1");
    const gen = makeCircle("g1", pt(0, 0), 5, drawing.activeLayer);
    drawing.add({ ...gen, generatedBy: "node:n9" });

    const parsed = parseGraph('n1 = pick(ids: "g1")');
    expect("graph" in parsed).toBe(true);
    if (!("graph" in parsed)) return;
    const r = evaluateGraph(parsed.graph, {
      nextId: () => "x",
      layerId: "0",
      lookup: (id) => drawing.get(id),
    });
    expect(r.refusal?.key).toBe("graph.refuse.pickGenerated");
    expect(r.entities).toHaveLength(0);
  });

  it("⚠⚠ refuses an id that no longer resolves rather than quietly drawing fewer things", () => {
    // Skipping it would SHORTEN the list, and §17.2's per-index matching would
    // truncate everything downstream without a word. Erasing a picked object
    // therefore stops the graph and says which object went.
    const drawing = new Drawing("d1", "Drawing1");
    const parsed = parseGraph('n1 = pick(ids: "e1,e2")');
    if (!("graph" in parsed)) throw new Error("the fixture must parse");
    drawing.add(makeLine("e1", pt(0, 0), pt(1, 1), drawing.activeLayer));

    const r = evaluateGraph(parsed.graph, {
      nextId: () => "x",
      layerId: "0",
      lookup: (id) => drawing.get(id),
    });
    expect(r.refusal?.key).toBe("graph.refuse.pickGone");
    expect(r.refusal?.params?.id).toBe("e2");
  });

  it("⚠⚠ refuses when there is no drawing at all — a component definition", () => {
    // `componentContents` evaluates a definition's graph with no lookup, because
    // a definition is drawn at every reference and there is no one drawing for
    // it to read. Reading empty there would make a component silently different.
    const parsed = parseGraph('n1 = pick(ids: "e1")');
    if (!("graph" in parsed)) throw new Error("the fixture must parse");
    const r = evaluateGraph(parsed.graph, { nextId: () => "x", layerId: "0" });
    expect(r.refusal?.key).toBe("graph.refuse.pickNoDrawing");
  });

  it("⚠ and NODEPROMOTE refuses first, while the graph is still editable", async () => {
    const { drawing, session, log } = harness();
    drawnLine(drawing);
    await runGesture(session, nodePickCommand, ["New"]);
    await circleOnPicked(session);
    expect(circles(drawing), "there must be geometry, or promote refuses for that").toHaveLength(1);

    await runGesture(session, nodePromoteCommand, ["Widget"]);
    expect(log.join(" ")).toMatch(/cannot read the drawing/i);
    expect(drawing.blockByName("Widget")).toBeUndefined();
  });
});

describe("assigning and detaching", () => {
  it("⚠ REPLACES what the node reads rather than adding to it", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("e1", pt(0, 0), pt(1, 1), drawing.activeLayer));
    drawing.add(makeLine("e2", pt(5, 5), pt(6, 6), drawing.activeLayer));

    drawing.setSelection(["e1"]);
    await runGesture(session, nodePickCommand, ["New"]);
    expect(drawing.nodeGraph().nodes[0].params.ids).toBe("e1");

    // Assigning again with a different selection is an ANSWER to "which
    // objects", not an addition to a growing pile nothing can remove from.
    drawing.setSelection(["e2"]);
    preselectPickTarget("n1");
    await runGesture(session, nodePickCommand, []);
    expect(drawing.nodeGraph().nodes[0].params.ids).toBe("e2");
  });

  it("⚠ None detaches, and the geometry that depended on it goes with it", async () => {
    const { drawing, session } = harness();
    drawnLine(drawing);
    await runGesture(session, nodePickCommand, ["New"]);
    await circleOnPicked(session);
    expect(circles(drawing)).toHaveLength(1);

    drawing.setSelection(["e1"]);
    await runGesture(session, nodePickCommand, ["None"]);
    expect(drawing.nodeGraph().nodes[0].params.ids).toBe("");
    // An empty pick list is an empty point list, so `matchLengths` gives zero
    // and the circle node authors nothing at all.
    expect(circles(drawing)).toHaveLength(0);
  });

  it("⚠ refuses a target that is not a pick node", async () => {
    const { drawing, session, log } = harness();
    drawnLine(drawing);
    await runGesture(session, nodeAddCommand, ["number"]);
    await runGesture(session, nodePickCommand, ["n1"]);
    expect(log.join(" ")).toMatch(/not a pick node/i);
    expect(drawing.nodeGraph().nodes[0].type).toBe("number");
  });

  it("⚠ and refuses a stale PRESELECTION, which a surface can hand it", async () => {
    // The row is rendered from the graph; the drafter may delete the node
    // between that render and the click.
    const { drawing, session, log } = harness();
    drawnLine(drawing);
    preselectPickTarget("n7");
    await runGesture(session, nodePickCommand, []);
    expect(log.join(" ")).toMatch(/not a pick node/i);
    expect(drawing.nodeGraph().nodes).toHaveLength(0);
  });
});

describe("which node holds a selection", () => {
  it("⚠ needs EVERY id, because the row is a claim about the whole selection", () => {
    const parsed = parseGraph('n1 = pick(ids: "e1,e2")');
    if (!("graph" in parsed)) throw new Error("the fixture must parse");
    expect(pickNodeHolding(parsed.graph, ["e1", "e2"])?.id).toBe("n1");
    expect(pickNodeHolding(parsed.graph, ["e1"])?.id).toBe("n1");
    // Half in, half out — saying "n1" here would be untrue of the selection.
    expect(pickNodeHolding(parsed.graph, ["e1", "e3"])).toBeNull();
    expect(pickNodeHolding(parsed.graph, [])).toBeNull();
  });

  it("⚠ the ids survive the TEXT form, which is a second way in", () => {
    // A comma-joined string round-trips through `graphText`'s notation, which
    // is why the ids are stored as one parameter rather than as a fourth kind.
    const parsed = parseGraph('n1 = pick(ids: "e1,e2")');
    if (!("graph" in parsed)) throw new Error("the fixture must parse");
    expect(printGraph(parsed.graph)).toBe('n1 = pick(ids: "e1,e2")');
  });
});
