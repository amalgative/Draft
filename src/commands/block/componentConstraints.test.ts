import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import { pt } from "../../engine/geometry/vec";
import type { Constraint2D } from "../../engine/constraints/types";
import { makeLine, type BlockRefEntity, type LineEntity } from "../../engine/scene/entity";
import { flattenBlockRef } from "../../engine/scene/blockGeometry";
import { componentParamFields } from "../../engine/scene/properties";
import { historyFor } from "../../engine/commands/historyFor";
import { liftConstraintsForEditing, liftForEditing, seedLayers } from "../../engine/scene/blockEdit";
import { blockCommand, insertCommand } from "./blockCommands";
import { componentEditCommand } from "./componentCommands";
import { componentParamCommand } from "./componentParamCommand";
import { componentStateCommand } from "./stateCommands";
import { commitBlockEdit, registerBlockEdit, resetBlockEdits } from "./blockEditSession";

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, session, echoes };
}

beforeEach(() => resetBlockEdits());

describe("BLOCK / INSERT / COMPEDIT / COMPPARAM / COMPSTATE / BCLOSE with 2D constraints", () => {
  it("BLOCK captures internal 2D constraints, prunes model-space constraints atomically on UNDO, and allows per-instance flexing", async () => {
    const { drawing, session } = harness();
    const rod = makeLine("l1", pt(0, 0), pt(10, 0), "0");
    const other = makeLine("ext", pt(0, 20), pt(5, 20), "0");
    drawing.addMany([rod, other]);

    const constraints: Constraint2D[] = [
      { id: "c1", kind: "fix", point: { entityId: "l1", part: "start" }, x: 0, y: 0 },
      { id: "c2", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "c3", kind: "distance", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" }, value: 10, parameterId: "Span" },
      // Cross-boundary constraint (external line) should stay in model space only for ext, or be pruned from model space.
      { id: "cExt", kind: "coincident", a: { entityId: "l1", part: "end" }, b: { entityId: "ext", part: "start" } },
    ];
    drawing.setConstraints(constraints);

    drawing.setSelection(["l1"]);
    await runGesture(session, blockCommand, ["Link", "0,0"]);

    const def = drawing.block("Link")!;
    expect(def).toBeDefined();
    expect(def.constraints?.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
    expect(def.params).toEqual({ Span: 10 });
    expect(def.paramSchema?.Span).toEqual({ kind: "length", name: "Span" });
    // Model-space constraints referencing removed `l1` were pruned atomically.
    expect(drawing.constraints()).toEqual([]);

    // Properties palette exposes Span on the placed reference.
    const ref1 = [...drawing.modelSpace().all()].find((e): e is BlockRefEntity => e.type === "blockref")!;
    const propRows = componentParamFields(def);
    expect(propRows.map((r) => r.name)).toEqual(["Span"]);

    // COMPEDIT flexes `ref1` to Span = 25 without changing `def.entities`.
    drawing.setSelection([ref1.id]);
    await runGesture(session, componentEditCommand, ["25"]);
    const flat1 = flattenBlockRef(drawing.get(ref1.id) as BlockRefEntity, (id) => drawing.block(id));
    expect((flat1[0] as LineEntity).b.x).toBeCloseTo(25, 4);

    // INSERT prompts for Span on a second instance and places an independently flexed copy at (0, 50).
    await runGesture(session, insertCommand, ["Link", "0,50", "40"]);
    const refs = [...drawing.modelSpace().all()].filter((e): e is BlockRefEntity => e.type === "blockref");
    expect(refs).toHaveLength(2);
    const flat2 = flattenBlockRef(refs[1]!, (id) => drawing.block(id));
    expect((flat2[0] as LineEntity).b.x).toBeCloseTo(40, 4);

    // COMPSTATE adds a named configuration on the constraint-driven block.
    drawing.setSelection([ref1.id]);
    await runGesture(session, componentStateCommand, ["Save", "Long"]);
    expect(drawing.block("Link")!.configurations?.some((c) => c.name === "Long")).toBe(true);

    // COMPPARAM renames `Span` -> `Length`.
    drawing.setSelection([ref1.id]);
    await runGesture(session, componentParamCommand, ["Span", "Name", "Length"]);
    expect(drawing.block("Link")!.paramSchema?.Span?.name).toBe("Length");

    // UNDO all steps back to before BLOCK restores `l1` AND all 4 original model-space constraints atomically.
    const h = historyFor(drawing);
    while (h.canUndo()) h.undo();
    expect(drawing.block("Link")).toBeUndefined();
    expect(drawing.get("l1")).toBeDefined();
    expect(drawing.constraints().map((c) => c.id)).toEqual(["c1", "c2", "c3", "cExt"]);
  });

  it("BEDIT lifts definition constraints and BCLOSE re-declares added/edited constraints on host", () => {
    const host = new Drawing("host", "Host");
    const l1 = makeLine("l1", pt(0, 0), pt(10, 0), "0");
    const constraints: Constraint2D[] = [
      { id: "c1", kind: "fix", point: { entityId: "l1", part: "start" }, x: 0, y: 0 },
      { id: "c2", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "c3", kind: "distance", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" }, value: 10, parameterId: "Width" },
    ];
    host.setBlock({
      id: "Bar",
      name: "Bar",
      basePoint: pt(0, 0),
      entities: [l1],
      constraints,
      params: { Width: 10 },
      paramSchema: { Width: { kind: "length", name: "Width" } },
    });

    const def = host.block("Bar")!;
    const edit = new Drawing("edit-Bar", "Bar [block]");
    edit.setLayers(seedLayers(host.layers()));
    for (const e of liftForEditing(def)) edit.add(e);
    edit.setConstraints(liftConstraintsForEditing(def));
    registerBlockEdit(edit.id, {
      host,
      edit,
      rootId: host.id,
      blockId: "Bar",
      blockName: "Bar",
      lifted: liftForEditing(def),
    });

    // Update constraint value inside edit tab and commit BCLOSE.
    edit.setConstraints(
      edit.constraints().map((c) => (c.id === "c3" && c.kind === "distance" ? { ...c, value: 16 } : c)),
    );
    const res = commitBlockEdit(edit.id, edit);
    expect(res?.ok).toBe(true);
    expect(host.block("Bar")!.params?.Width).toBe(16);
  });
});
