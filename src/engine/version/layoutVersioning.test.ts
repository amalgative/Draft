import { describe, expect, it } from "vitest";
import { CommandSession } from "../../commands/session";
import { createDrawing } from "../scene/drawing";
import { lineCommand } from "../../commands/draw/line";
import { versionCommand, vrestoreCommand } from "../../commands/version/versionCommands";
import { historyFor } from "../commands/historyFor";
import {
  AddLayoutCommand,
  DeleteLayoutCommand,
  RenameLayoutCommand,
  SetLayoutPaperCommand,
} from "../commands/layoutCommands";
import { PAPER_SIZES } from "../scene/layout";
import type { CommandDef } from "../../commands/types";

/**
 * §9's SHEETS in §18's log — the last table kind where "recorded" and "restorable"
 * were not the same set.
 *
 * ⚠⚠ **The log used to LIE about a deleted sheet.** Two lines drawn on a sheet, the
 * sheet deleted, and the log still listed both as added — so `VDIFF` reported
 * objects that were gone and `VRESTORE` would have tried to put them back onto a
 * sheet that no longer existed. Measured before any of this was written.
 *
 * ⚠ A sheet is not an ordinary name-table row: a `Layout` owns an `EntitySpace`. Its
 * SCALARS go in the table half; its geometry is the ENTITY half of the same step,
 * carrying the space it was drawn in.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
async function run(s: CommandSession, d: CommandDef, ls: readonly string[]) {
  const r = s.run(d);
  for (const l of ls) { await settle(); s.submitText(l); }
  await settle(); await r;
}
function rig() {
  const drawing = createDrawing();
  const session = new CommandSession(drawing, {
    onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {},
  });
  return { drawing, session, sheet: drawing.layouts()[0] };
}

describe("what a layout change contributes to the log", () => {
  it("adding a sheet is recorded", () => {
    const { drawing, session } = rig();
    const before = session.versions.length;
    historyFor(drawing).execute(new AddLayoutCommand(drawing, "Plan", PAPER_SIZES["ARCH-D"].size));
    expect(session.versions.length, "recorded nowhere before this").toBeGreaterThan(before);
    const ds = session.versions.deltas();
    const d = ds[ds.length - 1];
    expect(d.tables?.after.map((r: { name: string }) => r.name)).toEqual(["Plan"]);
  });

  it("renaming reads as a removal plus an addition — a rename changes the KEY", () => {
    const { drawing, session, sheet } = rig();
    historyFor(drawing).execute(new RenameLayoutCommand(drawing, sheet.id, "Plan"));
    const ds = session.versions.deltas();
    const d = ds[ds.length - 1];
    expect(d.tables?.before.map((r: { name: string }) => r.name)).toEqual(["Sheet 1"]);
    expect(d.tables?.after.map((r: { name: string }) => r.name)).toEqual(["Plan"]);
  });

  it("a page setup is a property edit on one row", () => {
    const { drawing, session, sheet } = rig();
    historyFor(drawing).execute(new SetLayoutPaperCommand(drawing, sheet.id, PAPER_SIZES["ISO_A3"].size));
    const ds = session.versions.deltas();
    const d = ds[ds.length - 1];
    expect(d.tables?.before[0].name).toBe(d.tables?.after[0].name);
    expect(d.tables?.after[0].value.paper).toEqual(PAPER_SIZES["ISO_A3"].size);
  });

  it("⚠⚠ deleting a sheet records the GEOMETRY it destroyed, so the log stops lying", async () => {
    // THE MEASURED DEFECT. Without the entity half, `VDIFF` reports objects that are
    // gone and `VRESTORE` puts them back on a sheet that does not exist.
    const { drawing, session, sheet } = rig();
    drawing.setActiveSpace(sheet.id);
    await run(session, lineCommand, ["0,0", "5,5", ""]);
    await run(session, lineCommand, ["0,0", "9,9", ""]);
    drawing.setActiveSpace("model");

    historyFor(drawing).execute(new DeleteLayoutCommand(drawing, sheet.id));
    const ds = session.versions.deltas();
    const d = ds[ds.length - 1];
    expect(d.before, "both lines went with the sheet").toHaveLength(2);
    expect(d.after).toEqual([]);
    expect(d.tables?.before.map((r: { name: string }) => r.name)).toEqual(["Sheet 1"]);

    // And the log now agrees with the drawing: nothing is left claiming to exist.
    const live = [...session.versions.diff(0).values()].filter((c) => c.kind !== "removed");
    expect(live, "no phantom entities").toEqual([]);
  });

  it("⚠ a sheet's ROW never carries its EntitySpace", () => {
    // A `Layout` owns an `EntitySpace`, and the row is serialised to JSON for the
    // `.amdr` and the wire. Spreading the instance would put that object in it.
    const { drawing, session } = rig();
    historyFor(drawing).execute(new AddLayoutCommand(drawing, "Plan", PAPER_SIZES["ARCH-D"].size));
    const ds2 = session.versions.deltas();
    const row = ds2[ds2.length - 1].tables!.after[0];
    expect(Object.keys(row.value).sort(), "scalars only — no EntitySpace").toEqual(["paper"]);
    expect(JSON.stringify(row)).not.toContain("EntitySpace");
    // ⚠ The handle rides OUTSIDE `value`, so `mergeTables` — which compares `value`
    // alone — never sees two drawings' `layout:N` as a property they disagree about.
    expect(row.ref, "the sheet's own handle").toBeTruthy();
    expect(row.value.id, "and not inside the merged value").toBeUndefined();
  });
});

describe("⚠⚠ restoring a sheet", () => {
  it("a sheet deleted since the version comes back", async () => {
    const { drawing, session, sheet } = rig();
    await run(session, versionCommand, ["before the delete"]);
    historyFor(drawing).execute(new DeleteLayoutCommand(drawing, sheet.id));
    expect(drawing.layouts()).toHaveLength(0);

    await run(session, vrestoreCommand, [""]);
    expect(drawing.layouts().map((l) => l.name), "the sheet is back").toEqual(["Sheet 1"]);
  });

  it("⚠⚠ and its GEOMETRY comes back ON it, not into the model", async () => {
    // The two halves together, which is the whole point: the table half makes the
    // sheet exist again, the entity half puts its contents back on it — through the
    // space the delta recorded.
    const { drawing, session, sheet } = rig();
    drawing.setActiveSpace(sheet.id);
    await run(session, lineCommand, ["0,0", "5,5", ""]);
    await run(session, versionCommand, ["with the title block"]);
    drawing.setActiveSpace("model");
    historyFor(drawing).execute(new DeleteLayoutCommand(drawing, sheet.id));
    expect(drawing.layouts()).toHaveLength(0);

    await run(session, vrestoreCommand, [""]);
    const back = drawing.layouts()[0];
    expect(back, "the sheet").toBeDefined();
    expect([...back.space.all()], "its contents, on it").toHaveLength(1);
    expect([...drawing.all()], "and NOT in the model").toEqual([]);
  });

  it("⚠⚠ restoring a PAPER SIZE does not blank the sheet", async () => {
    // **The trap `layoutCommands.ts` names in its own header**: a `Layout` owns its
    // `EntitySpace`, so rebuilding one from a name and a paper size restores a blank
    // page and calls it a restore. `setLayouts` keeps a surviving sheet's instance.
    const { drawing, session, sheet } = rig();
    drawing.setActiveSpace(sheet.id);
    await run(session, lineCommand, ["0,0", "5,5", ""]);
    await run(session, versionCommand, ["A-size"]);
    historyFor(drawing).execute(new SetLayoutPaperCommand(drawing, sheet.id, PAPER_SIZES["ISO_A3"].size));
    expect(drawing.layouts()[0].paper).toEqual(PAPER_SIZES["ISO_A3"].size);

    drawing.setActiveSpace("model");
    await run(session, vrestoreCommand, [""]);
    expect(drawing.layouts()[0].paper, "the size came back").not.toEqual(PAPER_SIZES["ISO_A3"].size);
    expect([...drawing.layouts()[0].space.all()], "and the page is not blank").toHaveLength(1);
  });

  it("a sheet ADDED since the version goes away again", async () => {
    const { drawing, session } = rig();
    await run(session, versionCommand, ["one sheet"]);
    historyFor(drawing).execute(new AddLayoutCommand(drawing, "Plan", PAPER_SIZES["ARCH-D"].size));
    expect(drawing.layouts()).toHaveLength(2);

    await run(session, vrestoreCommand, [""]);
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Sheet 1"]);
  });

  it("⚠ a restore that touches no sheet leaves the table alone", async () => {
    // The guard that matters: handing a whole-table setter an empty list would CLEAR
    // it, and a geometry-only restore must not delete every sheet in the drawing.
    const { drawing, session } = rig();
    await run(session, lineCommand, ["0,0", "5,5", ""]);
    await run(session, versionCommand, ["v1"]);
    await run(session, lineCommand, ["0,9", "5,9", ""]);

    await run(session, vrestoreCommand, [""]);
    expect(drawing.layouts().map((l) => l.name)).toEqual(["Sheet 1"]);
  });
});
