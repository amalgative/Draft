import { describe, expect, test } from "vitest";
import { AddEntitiesCommand, DeleteEntitiesCommand, ModifyEntitiesCommand } from "./entityCommands";
import { History } from "./history";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";

const mk = () => new Drawing("d1", "Drawing1");

describe("ModifyEntitiesCommand", () => {
  test("replaces matching ids", () => {
    const d = mk();
    const before = makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer);
    d.add(before);
    const after = { ...before, b: pt(20, 0) };

    const cmd = new ModifyEntitiesCommand(d, [before], [after]);
    cmd.do();
    expect(d.count).toBe(1);
    expect(d.get(before.id)).toMatchObject({ b: pt(20, 0) });
    cmd.undo();
    expect(d.get(before.id)).toMatchObject({ b: pt(10, 0) });
  });

  test("a SPLIT is one atomic step, not a modify plus an add", () => {
    // The regression this locks down: TRIM in the middle of a line replaces one
    // entity with TWO. Committing that as two history entries meant a single undo
    // restored only half of it, leaving the drawing holding a state no user action
    // ever produced.
    const d = mk();
    const original = makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer);
    d.add(original);

    const left = { ...original, b: pt(4, 0) };
    const right = { ...original, id: d.nextId(), a: pt(6, 0) };

    const history = new History();
    history.execute(new ModifyEntitiesCommand(d, [original], [left, right], "Trim"));

    expect(d.count).toBe(2);
    expect(history.entries().length).toBe(1); // ONE undo step

    history.undo();
    expect(d.count).toBe(1);
    expect(d.get(original.id)).toMatchObject({ a: pt(0, 0), b: pt(10, 0) });
    expect(d.get(right.id)).toBeUndefined();

    // And redo puts both pieces back.
    history.redo();
    expect(d.count).toBe(2);
  });

  test("a MERGE (two entities becoming one) also round-trips", () => {
    // The inverse shape, which JOIN will need.
    const d = mk();
    const a = makeLine(d.nextId(), pt(0, 0), pt(5, 0), d.activeLayer);
    const b = makeLine(d.nextId(), pt(5, 0), pt(10, 0), d.activeLayer);
    d.addMany([a, b]);

    const joined = { ...a, b: pt(10, 0) };
    const cmd = new ModifyEntitiesCommand(d, [a, b], [joined], "Join");
    cmd.do();
    expect(d.count).toBe(1);
    expect(d.get(b.id)).toBeUndefined();

    cmd.undo();
    expect(d.count).toBe(2);
    expect(d.get(b.id)).toMatchObject({ a: pt(5, 0), b: pt(10, 0) });
  });

  test("entities created by a split are pickable, so the index was updated", () => {
    // A split that populated the Map but not the R-tree would render fine and be
    // silently unselectable.
    const d = mk();
    const original = makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer);
    d.add(original);
    const right = { ...original, id: d.nextId(), a: pt(6, 0) };
    new ModifyEntitiesCommand(d, [original], [{ ...original, b: pt(4, 0) }, right]).do();

    expect(d.pick(pt(8, 0), 0.1)?.id).toBe(right.id);
    // And after undo the resurrected original is pickable across its full length.
    new ModifyEntitiesCommand(d, [original], [{ ...original, b: pt(4, 0) }, right]).undo();
    expect(d.pick(pt(8, 0), 0.1)?.id).toBe(original.id);
  });
});

describe("Add / Delete commands", () => {
  test("add then undo leaves nothing behind", () => {
    const d = mk();
    const e = makeLine(d.nextId(), pt(0, 0), pt(1, 1), d.activeLayer);
    const cmd = new AddEntitiesCommand(d, [e]);
    cmd.do();
    expect(d.count).toBe(1);
    cmd.undo();
    expect(d.count).toBe(0);
    expect(d.pick(pt(0.5, 0.5), 0.1)).toBeNull();
  });

  test("delete then undo restores the exact entity", () => {
    const d = mk();
    const e = makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer);
    d.add(e);
    const cmd = new DeleteEntitiesCommand(d, [e.id]);
    cmd.do();
    expect(d.count).toBe(0);
    cmd.undo();
    expect(d.get(e.id)).toEqual(e);
    expect(d.pick(pt(5, 0), 0.1)?.id).toBe(e.id);
  });
});
