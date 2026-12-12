import { describe, expect, it } from "vitest";
import { History } from "./history";
import { Drawing } from "../scene/drawing";
import { newMaterial } from "../scene/materialEdit";
import {
  AddMaterialCommand,
  DeleteMaterialCommand,
  UpdateMaterialCommand,
} from "./materialCommands";

/**
 * The Materials panel's edits as UNDO steps (`docs/internal/MATERIALS_SCOPE.md` §9): each is
 * one step, each marks the drawing modified, and undo puts the table back
 * exactly — values, and ORDER, because a 3DM addresses materials by index.
 */
function rig() {
  const drawing = new Drawing("d", "D");
  drawing.setMaterial(newMaterial("a", "Red"));
  drawing.setMaterial(newMaterial("b", "Green"));
  drawing.setMaterial(newMaterial("c", "Blue"));
  drawing.markSaved();
  return { drawing, history: new History() };
}
const order = (d: Drawing) => d.materials().map((m) => m.id);
const snap = (d: Drawing) => JSON.stringify(d.materials());

describe("material table edits are ONE undoable step each, and mark the drawing modified", () => {
  it("add — appended by default, at a position when given; undo removes it", () => {
    const { drawing, history } = rig();
    const before = snap(drawing);
    history.execute(new AddMaterialCommand(drawing, newMaterial("n", "New")));
    expect(order(drawing)).toEqual(["a", "b", "c", "n"]);
    expect(drawing.modified).toBe(true);
    history.execute(new AddMaterialCommand(drawing, newMaterial("d", "Red (2)"), 1, "Duplicate material"));
    expect(order(drawing)).toEqual(["a", "d", "b", "c", "n"]);
    history.undo();
    history.undo();
    expect(snap(drawing)).toBe(before);
    history.redo();
    expect(order(drawing)).toEqual(["a", "b", "c", "n"]);
  });

  it("update — only the patched fields move, deeply, and undo restores them in place", () => {
    const { drawing, history } = rig();
    const before = snap(drawing);
    const red = { r: 1, g: 0, b: 0, a: 1 };
    history.execute(new UpdateMaterialCommand(drawing, "b", { diffuse: red, shine: 40 }));
    expect(drawing.material("b")).toMatchObject({ diffuse: red, shine: 40, name: "Green" });
    // ⚠ The table's ORDER is not disturbed by an edit.
    expect(order(drawing)).toEqual(["a", "b", "c"]);
    expect(drawing.modified).toBe(true);
    // A later mutation of the object handed in must not reach the stored one.
    red.g = 1;
    expect(drawing.material("b")!.diffuse.g).toBe(0);
    history.undo();
    expect(snap(drawing)).toBe(before);
  });

  it("⚠ a rename is a plain edit — the id does not move, so objects naming it still do", () => {
    const { drawing, history } = rig();
    history.execute(new UpdateMaterialCommand(drawing, "a", { name: "Brick" }, "Rename material"));
    expect(drawing.material("a")!.name).toBe("Brick");
    history.undo();
    expect(drawing.material("a")!.name).toBe("Red");
  });

  it("delete — undo puts it back AT ITS POSITION, not at the end", () => {
    const { drawing, history } = rig();
    const before = snap(drawing);
    history.execute(new DeleteMaterialCommand(drawing, "b"));
    expect(order(drawing)).toEqual(["a", "c"]);
    expect(drawing.modified).toBe(true);
    history.undo();
    expect(order(drawing)).toEqual(["a", "b", "c"]);
    expect(snap(drawing)).toBe(before);
  });

  it("an update to a material deleted under it changes nothing rather than inventing one", () => {
    const { drawing, history } = rig();
    const cmd = new UpdateMaterialCommand(drawing, "c", { shine: 9 });
    drawing.deleteMaterial("c");
    history.execute(cmd);
    expect(drawing.material("c")).toBeUndefined();
  });

  it("✅ every one of them reaches the version log (decided 2026-10-03)", () => {
    // ⚠ This pinned the OPPOSITE until material rows existed — all three returned
    // null, undo worked, and VDIFF/VRESTORE never saw a material edit. The rows'
    // shape and what reads them are `version/materialVersioning.test.ts`'s.
    const { drawing } = rig();
    const add = new AddMaterialCommand(drawing, newMaterial("z", "Z"));
    add.do();
    expect(add.versionDelta()?.tables?.after.map((r) => r.kind)).toEqual(["material"]);
    const edit = new UpdateMaterialCommand(drawing, "a", { shine: 1 });
    edit.do();
    expect(edit.versionDelta()?.tables?.before.map((r) => r.name)).toEqual(["a"]);
    const del = new DeleteMaterialCommand(drawing, "a");
    del.do();
    expect(del.versionDelta()?.tables).toMatchObject({ after: [] });
  });
});
