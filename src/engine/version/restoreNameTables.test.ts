import { describe, expect, it } from "vitest";
import { createDrawing } from "../scene/drawing";
import { History, type CommandDelta } from "../commands/history";
import { DeleteLayerCommand } from "../commands/layerCommands";
import { AddTextStyleCommand, UpdateTextStyleCommand } from "../commands/textStyleCommands";
import { RestoreCommand, currentTableRow } from "../commands/restoreCommand";
import { VersionLog, type TableKind, type TableRecord } from "./versionLog";
import { makeLine } from "../scene/entity";
import { newLayer } from "../scene/layer";
import { resolveAppearance } from "../scene/appearance";
import { pt } from "../geometry/vec";

/**
 * §18.3's NAME TABLES, restored — the defect this file was written to PIN, now
 * closed.
 *
 * ⚠⚠ **This file used to assert the BROKEN behaviour on purpose.** Erase the
 * objects on a layer, delete the now-empty layer, restore to before the erase, and
 * the geometry came back naming a layer that no longer existed. It never crashed:
 * `resolveAppearance` takes `Layer | undefined` and falls back to defaults, so the
 * drawing LOOKED restored and drew in a colour the drafter never chose.
 *
 * ⚠ **It failed for two different reasons in turn, and both had to be fixed** —
 * which is why the explanation was rewritten once while it was still red:
 *   1. name-table changes were RECORDED nowhere. `CommandSession.record` fires on
 *      the entity paths only, so fifteen of the eighteen command classes in
 *      `engine/commands` never reached the log. Closed by `Command.versionDelta`
 *      and `History.onExecuted`.
 *   2. they were recorded and never APPLIED. `restoreTo` returned entity
 *      before/after and nothing else. Closed by its `currentTable` half and by
 *      `RestoreCommand`, which carries both halves as ONE undoable step.
 *
 * **The assertions are now the right way round.** If either half regresses, the
 * layer stops coming back and this fails.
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
  // ⚠ The SAME reader `VRESTORE` uses. A rig with its own narrower one is how the
  // layer-only callback survived — the test agreed with the bug.
  const currentTable = (kind: TableKind, name: string): TableRecord | undefined =>
    currentTableRow(drawing, kind, name);
  /** Restore to a mark, through the same command `VRESTORE` uses. */
  const restore = (at: number) => {
    const { before, after, tables } = versions.restoreTo(at, (id) => drawing.get(id), currentTable);
    history.execute(
      new RestoreCommand(
        drawing,
        { before, after },
        { before: tables?.before ?? [], after: tables?.after ?? [] },
        "Restore",
      ),
    );
  };
  return { drawing, history, versions, off, restore };
}

describe("VRESTORE across a deleted layer", () => {
  it("⚠⚠ brings the LAYER back, not just the geometry that named it", () => {
    const { drawing, history, versions, off, restore } = rig();
    drawing.addLayer(newLayer("WALLS"));
    const line = makeLine("e1", pt(0, 0), pt(10, 0), "WALLS");
    drawing.add(line);

    const mark = versions.mark("before erase");

    // Erase the geometry, then delete the layer it was the only occupant of.
    versions.append({ label: "Erase", time: 0, author: "", before: [line], after: [] });
    drawing.remove(["e1"]);
    // ⚠ The vacuity guard: this delete must actually SUCCEED, or nothing below
    // proves anything about restoring across one.
    expect(drawing.layer("WALLS")).toBeDefined();
    history.execute(new DeleteLayerCommand(drawing, "WALLS"));
    expect(drawing.layer("WALLS")).toBeUndefined();

    restore(mark.at);

    const back = drawing.get("e1");
    expect(back, "the geometry came back").toBeDefined();
    expect(back!.layerId).toBe("WALLS");
    // The point of the whole slice: the layer it names exists again.
    expect(drawing.layer("WALLS"), "the LAYER came back too").toBeDefined();
    off();
  });

  it("and the restored geometry resolves through its OWN layer, not the fallback", () => {
    // The second route, kept from when this file pinned the defect. A dangling
    // reference never threw — it silently took the default appearance — so the
    // check that matters is what the geometry actually resolves to.
    const { drawing, history, versions, off, restore } = rig();
    drawing.addLayer({ ...newLayer("WALLS"), color: "#ff0000" });
    const line = makeLine("e1", pt(0, 0), pt(10, 0), "WALLS");
    drawing.add(line);
    const mark = versions.mark("v1");

    versions.append({ label: "Erase", time: 0, author: "", before: [line], after: [] });
    drawing.remove(["e1"]);
    history.execute(new DeleteLayerCommand(drawing, "WALLS"));

    restore(mark.at);

    const layer = drawing.layer(drawing.get("e1")!.layerId);
    expect(layer).toBeDefined();
    const resolved = resolveAppearance(drawing.get("e1")!, layer, {
      color: "#000000",
      linetype: "Continuous",
      lineweight: 0.25,
    } as never);
    // ⚠ Its own layer's red, not the fallback the dangling reference gave.
    expect(resolved.color).toBe("#ff0000");
    off();
  });

  it("restoring is itself RECORDED, so the work after it is still reachable", () => {
    // §18.1: restoring APPENDS rather than rewinds. The step that put the drawing
    // back is itself a step somebody can come back from.
    const { drawing, history, versions, off, restore } = rig();
    drawing.addLayer(newLayer("WALLS"));
    const mark = versions.mark("v1");
    history.execute(new DeleteLayerCommand(drawing, "WALLS"));
    const afterDelete = versions.length;

    restore(mark.at);
    expect(versions.length).toBeGreaterThan(afterDelete);
    off();
  });

  it("undoing a restore puts the table back where it was", () => {
    // One command, one Ctrl+Z. Two steps would leave the drawing half-restored —
    // geometry back on a layer table that is not, or the reverse.
    const { drawing, history, versions, off, restore } = rig();
    drawing.addLayer(newLayer("WALLS"));
    const mark = versions.mark("v1");
    history.execute(new DeleteLayerCommand(drawing, "WALLS"));
    expect(drawing.layer("WALLS")).toBeUndefined();

    restore(mark.at);
    expect(drawing.layer("WALLS")).toBeDefined();

    history.undo();
    expect(drawing.layer("WALLS"), "undo took the restore back off").toBeUndefined();
    off();
  });

  it("and undo puts the STYLE table back too, not only the layers", () => {
    // ⚠ The layer assertion above passed while `undo` restored no style table at
    // all — one kind covered, three silently not. One Ctrl+Z must return every
    // table the step touched.
    const { drawing, history, versions, off, restore } = rig();
    drawing.addTextStyle({ id: "TITLE", name: "TITLE", font: "arial", height: 2.5 } as never);
    const mark = versions.mark("v1");
    history.execute(new UpdateTextStyleCommand(drawing, "TITLE", { height: 9 }));

    restore(mark.at);
    expect(drawing.textStyle("TITLE").height).toBe(2.5);

    history.undo();
    expect(drawing.textStyle("TITLE").height, "undo took the restore back off").toBe(9);
    off();
  });
});

describe("every recorded kind can be restored, not just layers", () => {
  it("⚠⚠ a text STYLE change is put back", () => {
    // "Recorded" and "restorable" must be the same set. A style edit that went
    // into the permanent record and could never come back out would give a drafter
    // a drawing that is only partly restored.
    const { drawing, history, versions, off, restore } = rig();
    drawing.addTextStyle({ id: "TITLE", name: "TITLE", font: "arial", height: 2.5 } as never);
    const mark = versions.mark("v1");
    history.execute(new UpdateTextStyleCommand(drawing, "TITLE", { height: 9 }));
    expect(drawing.textStyle("TITLE").height).toBe(9);

    restore(mark.at);
    expect(drawing.textStyle("TITLE").height, "the style came back").toBe(2.5);
    off();
  });

  it("a style ADDED since the version goes away again", () => {
    const { drawing, history, versions, off, restore } = rig();
    const mark = versions.mark("v1");
    history.execute(
      new AddTextStyleCommand(drawing, { id: "NEW", name: "NEW", font: "a", height: 1 } as never),
    );
    expect(drawing.textStyles().some((s) => s.name === "NEW")).toBe(true);

    restore(mark.at);
    expect(drawing.textStyles().some((s) => s.name === "NEW")).toBe(false);
    off();
  });

  it("⚠ a restore that touches no table does not rewrite the tables", () => {
    // The guard that matters: handing a whole-table setter an empty list would
    // CLEAR it. A geometry-only restore must leave every name table alone.
    const { drawing, versions, off, restore } = rig();
    drawing.addTextStyle({ id: "KEEP", name: "KEEP", font: "a", height: 1 } as never);
    const before = drawing.textStyles().length;
    const mark = versions.mark("v1");
    versions.append({
      label: "Line", time: 1, author: "",
      before: [], after: [makeLine("e9", pt(0, 0), pt(1, 0), "0")],
    });
    drawing.add(makeLine("e9", pt(0, 0), pt(1, 0), "0"));

    restore(mark.at);
    expect(drawing.textStyles().length).toBe(before);
    expect(drawing.textStyles().some((s) => s.name === "KEEP")).toBe(true);
    off();
  });
});
