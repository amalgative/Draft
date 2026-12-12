import { afterEach, describe, expect, it } from "vitest";
import { History, type CommandDelta } from "../commands/history";
import {
  AddLayerCommand,
  DeleteLayerCommand,
  UpdateLayerCommand,
} from "../commands/layerCommands";
import { AddEntitiesCommand } from "../commands/entityCommands";
import { AddTextStyleCommand, UpdateTextStyleCommand } from "../commands/textStyleCommands";
import { RenameLayerCommand } from "../commands/renameCommands";
import { createDrawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { newLayer } from "../scene/layer";
import { pt } from "../geometry/vec";
import { mergeTableChains } from "./merge";
import { VersionLog } from "./versionLog";

/**
 * §18.3's name tables actually REACHING the log — `plan.md` 7.1b.
 *
 * ⚠⚠ **A tested engine is not a feature until something calls it.** `mergeTables`
 * and `netTableChange` were correct and covered before this file existed, and
 * nothing in the app could reach them: `CommandSession.record` fires on the entity
 * paths only, so all fifteen non-entity command classes were versioned nowhere.
 * This is the route, and these tests are what walk it.
 *
 * ⚠ Built on a LOCAL `History` rather than the module singleton, so one test cannot
 * feed another's log — the leak `CommandSession.dispose` exists to close.
 */
function rig() {
  const drawing = createDrawing();
  const history = new History();
  const versions = new VersionLog();
  const off = history.onExecuted((d: CommandDelta, label: string) => {
    versions.append({
      label,
      time: 0,
      author: "",
      before: d.before,
      after: d.after,
      ...(d.tables ? { tables: d.tables } : {}),
    });
  });
  return { drawing, history, versions, off };
}

let teardown: (() => void)[] = [];
afterEach(() => {
  for (const t of teardown) t();
  teardown = [];
});

function fresh() {
  const r = rig();
  teardown.push(r.off);
  return r;
}

describe("a layer change reaches the version log", () => {
  it("⚠ creating a layer is recorded, where before it was versioned NOWHERE", () => {
    const { drawing, history, versions } = fresh();
    history.execute(new AddLayerCommand(drawing, newLayer("WALLS")));

    expect(versions.length).toBe(1);
    const diff = versions.tableDiff(0);
    expect(diff.size).toBe(1);
    const [change] = [...diff.values()];
    expect(change!.kind).toBe("layer");
    expect(change!.name).toBe("WALLS");
    expect(change!.change).toBe("added");
  });

  it("a colour change is recorded as a CHANGE, naming the property", () => {
    const { drawing, history, versions } = fresh();
    drawing.addLayer(newLayer("WALLS"));
    history.execute(new UpdateLayerCommand(drawing, "WALLS", { color: "#ff0000" }, "Layer colour"));

    const [change] = [...versions.tableDiff(0).values()];
    expect(change!.change).toBe("changed");
    expect(change!.properties).toEqual(["color"]);
    // ⚠ The command's own label, so VERSIONS reads what the undo panel reads.
    expect(versions.deltas()[0]!.label).toBe("Layer colour");
  });

  it("deleting a layer is recorded as a removal", () => {
    const { drawing, history, versions } = fresh();
    drawing.addLayer(newLayer("WALLS"));
    history.execute(new DeleteLayerCommand(drawing, "WALLS"));

    const [change] = [...versions.tableDiff(0).values()];
    expect(change!.change).toBe("removed");
    expect(change!.name).toBe("WALLS");
  });

  it("⚠ a REFUSED delete is recorded as nothing at all", () => {
    // `deleteLayer` returns a reason rather than throwing when the layer is still
    // in use. A command that logged the removal anyway would put a deletion in the
    // drawing's history that never happened, and a later restore would act on it.
    const { drawing, history, versions } = fresh();
    drawing.addLayer(newLayer("WALLS"));
    drawing.add(makeLine("e1", pt(0, 0), pt(1, 0), "WALLS"));
    history.execute(new DeleteLayerCommand(drawing, "WALLS"));

    expect(drawing.layer("WALLS")).toBeDefined();
    expect(versions.length).toBe(0);
  });

  it("⚠ an ENTITY command adds nothing here, so a commit is not logged twice", () => {
    // The two routes must stay disjoint: entity commands record through
    // `CommandSession.record`, so they declare no `versionDelta`. If they did,
    // every drawn line would appear in the log twice.
    const { drawing, history, versions } = fresh();
    history.execute(new AddEntitiesCommand(drawing, [makeLine("e1", pt(0, 0), pt(1, 0), "0")]));
    expect(versions.length).toBe(0);
  });

  it("⚠ updating a layer that does not exist records NOTHING", () => {
    // `updateLayer` returns early for an id it does not hold. A row rebuilt from
    // the patch would put a change to a non-existent layer into the drawing's
    // history — what was asked for rather than what happened.
    const { drawing, history, versions } = fresh();
    history.execute(new UpdateLayerCommand(drawing, "GHOST", { color: "#ff0000" }));
    expect(versions.length).toBe(0);
  });

  it("⚠⚠ two drafters who each created WALLS merge into ONE layer", () => {
    // The end-to-end claim, and the only test that joins RECORDING to MERGING.
    // It is also what keeps `name` out of the recorded value: with the name inside,
    // `WALLS` and `walls` compare unequal and this comes back as a conflict about
    // capitalisation — the bug an earlier round of this work already fixed once.
    const ada = fresh();
    ada.history.execute(new AddLayerCommand(ada.drawing, newLayer("WALLS")));
    const sam = fresh();
    sam.history.execute(new AddLayerCommand(sam.drawing, newLayer("walls")));

    const merged = mergeTableChains(ada.versions.deltas(), sam.versions.deltas());
    expect(merged.conflicts).toEqual([]);
    expect(merged.merged).toHaveLength(1);
  });

  it("UNDO does not append a second step, and REDO does not either", () => {
    // §18.1: restoring APPENDS rather than rewinds, and undo is a session's
    // convenience rather than the drawing's record. Re-doing a step must not write
    // a second copy of it into history.
    const { drawing, history, versions } = fresh();
    history.execute(new AddLayerCommand(drawing, newLayer("WALLS")));
    history.undo();
    history.redo();
    expect(versions.length).toBe(1);
  });

  it("a text style is recorded on the textStyle table, not the layer one", () => {
    const { drawing, history, versions } = fresh();
    history.execute(
      new AddTextStyleCommand(drawing, {
        id: "TITLE",
        name: "TITLE",
        font: "arial",
        height: 2.5,
      } as never),
    );
    const [change] = [...versions.tableDiff(0).values()];
    expect(change!.kind).toBe("textStyle");
    expect(change!.name).toBe("TITLE");
  });

  it("⚠⚠ updating a style id the table does NOT hold records nothing", () => {
    // `Drawing.textStyle()` never returns undefined — `StyleTable.get` falls back
    // to the default entry, then to a fresh one. So a `!after` guard is dead code,
    // and without a separate membership check this records an edit to the DEFAULT
    // style: a change to a row nobody touched, in the drawing's permanent record.
    const { drawing, history, versions } = fresh();
    history.execute(new UpdateTextStyleCommand(drawing, "NO_SUCH_STYLE", { height: 9 }));
    expect(versions.length).toBe(0);
  });

  it("⚠ a REFUSED style add records nothing", () => {
    // `StyleTable.add` returns false for an id already taken rather than throwing.
    const { drawing, history, versions } = fresh();
    const style = { id: "TITLE", name: "TITLE", font: "arial", height: 2.5 } as never;
    history.execute(new AddTextStyleCommand(drawing, style));
    history.execute(new AddTextStyleCommand(drawing, style));
    expect(versions.length).toBe(1);
  });

  it("⚠⚠ a RENAME records only what CHANGED, not the whole drawing", () => {
    // The property the whole design turns on. `RenameLayerCommand` captures every
    // layer, every entity and every block for undo — right there, ruinous here.
    const { drawing, history, versions } = fresh();
    drawing.addLayer(newLayer("WALLS"));
    drawing.add(makeLine("on-walls", pt(0, 0), pt(1, 0), "WALLS"));
    // Fifty pieces of geometry that have NOTHING to do with the renamed layer.
    for (let i = 0; i < 50; i++) {
      drawing.add(makeLine(`elsewhere-${i}`, pt(i, 0), pt(i + 1, 0), "0"));
    }
    history.execute(new RenameLayerCommand(drawing, "WALLS", "PARTITIONS"));

    const delta = versions.deltas()[0]!;
    // ⚠ ONE entity, not fifty-one. An undo-shaped capture would put the entire
    // drawing into a single step of the drawing's permanent history.
    expect(delta.before.map((e) => e.id)).toEqual(["on-walls"]);
    expect(delta.after.map((e) => e.id)).toEqual(["on-walls"]);
    expect(delta.after[0]!.layerId).toBe("PARTITIONS");
  });

  it("a rename reads as a removal PLUS an addition in the table half", () => {
    const { drawing, history, versions } = fresh();
    drawing.addLayer(newLayer("WALLS"));
    history.execute(new RenameLayerCommand(drawing, "WALLS", "PARTITIONS"));

    const diff = versions.tableDiff(0);
    expect([...diff.values()].map((c) => c.change).sort()).toEqual(["added", "removed"]);
    expect([...diff.values()].map((c) => c.name).sort()).toEqual(["PARTITIONS", "WALLS"]);
  });

  it("⚠ a renamed layer's CHILDREN are in the record too", () => {
    // The command's own comment calls a child left pointing at a name that no
    // longer exists "the most destructive thing a rename could do to a hierarchy".
    // A log that recorded only the renamed row would restore exactly that.
    const { drawing, history, versions } = fresh();
    drawing.addLayer(newLayer("WALLS"));
    drawing.addLayer({ ...newLayer("WALLS-INNER"), parent: "WALLS" });
    history.execute(new RenameLayerCommand(drawing, "WALLS", "PARTITIONS"));

    const child = [...versions.tableDiff(0).values()].find((c) => c.name === "WALLS-INNER");
    expect(child, "the child layer's reparenting is recorded").toBeDefined();
    expect(child!.change).toBe("changed");
    expect(child!.properties).toEqual(["parent"]);
  });

  it("⚠ a rename records the BLOCK definitions it migrated, as whole values", () => {
    // §18.3 names block definitions a name table. Their value is the WHOLE
    // definition rather than its entities, so a conflict is coarse — which matches
    // how a block is edited, and avoids merging geometry through a name key.
    const { drawing, history, versions } = fresh();
    drawing.addLayer(newLayer("WALLS"));
    drawing.setBlock({
      id: "DOOR",
      name: "DOOR",
      basePoint: pt(0, 0),
      entities: [makeLine("d1", pt(0, 0), pt(1, 0), "WALLS")],
    } as never);
    history.execute(new RenameLayerCommand(drawing, "WALLS", "PARTITIONS"));

    const rows = [...versions.tableDiff(0).values()];
    const block = rows.find((r) => r.kind === "block");
    expect(block, "the migrated definition is in the record").toBeDefined();
    expect(block!.name).toBe("DOOR");
    // Its geometry moved with the layer, and the whole definition carries it.
    const after = block!.after!.value.entities as { layerId: string }[];
    expect(after[0]!.layerId).toBe("PARTITIONS");
  });

  it("and a block holding NO geometry on the renamed layer is left alone", () => {
    // Only what CHANGED. A definition untouched by the rename is not a step.
    const { drawing, history, versions } = fresh();
    drawing.addLayer(newLayer("WALLS"));
    drawing.setBlock({
      id: "DOOR",
      name: "DOOR",
      basePoint: pt(0, 0),
      entities: [makeLine("d1", pt(0, 0), pt(1, 0), "0")],
    } as never);
    history.execute(new RenameLayerCommand(drawing, "WALLS", "PARTITIONS"));

    const rows = [...versions.tableDiff(0).values()];
    expect(rows.some((r) => r.kind === "block")).toBe(false);
  });

  it("unsubscribing stops the recording", () => {
    // The vacuity guard for the whole file: if `onExecuted` could not be detached,
    // every assertion above would pass for a rig that was never really wired.
    const { drawing, history, versions, off } = fresh();
    off();
    history.execute(new AddLayerCommand(drawing, newLayer("WALLS")));
    expect(versions.length).toBe(0);
  });
});
