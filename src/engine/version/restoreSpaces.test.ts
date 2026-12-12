import { describe, expect, it } from "vitest";
import { CommandSession } from "../../commands/session";
import { createDrawing } from "../scene/drawing";
import { lineCommand } from "../../commands/draw/line";
import { eraseCommand } from "../../commands/modify/erase";
import { vrestoreCommand, versionCommand } from "../../commands/version/versionCommands";
import type { CommandDef } from "../../commands/types";

/**
 * §9's SPACES, through §18's restore — the defect this file was written to pin.
 *
 * ⚠⚠ **A title block erased from a sheet and restored while the MODEL was on screen
 * came back in the middle of the building.** `restoreTo` hands entities back to
 * re-add, `Drawing.addMany` writes to whatever space is active, and nothing in
 * between knew where they came from. Measured before it was believed: the sheet
 * stayed empty and the model gained a line.
 *
 * ⚠ The other direction failed too and more quietly — `Drawing.remove` reaches the
 * ACTIVE space and the model only, so a restore that should have erased a sheet
 * entity left it there and reported success.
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
  const sheet = drawing.layouts()[0];
  return { drawing, session, sheet };
}
const onSheet = (s: { space: { all(): Iterable<{ id: string }> } }) => [...s.space.all()].map((e) => e.id);
const inModel = (d: ReturnType<typeof createDrawing>) => [...d.all()].map((e) => e.id);

describe("⚠⚠ restoring across SPACES", () => {
  it("sheet geometry comes back on its SHEET, not into the model", async () => {
    const { drawing, session, sheet } = rig();
    drawing.setActiveSpace(sheet.id);
    await run(session, lineCommand, ["0,0", "5,5", ""]);
    await run(session, versionCommand, ["has the line"]);
    await run(session, eraseCommand, ["ALL", ""]);
    expect(onSheet(sheet), "erased").toEqual([]);

    // The drafter goes back to the model, then restores.
    drawing.setActiveSpace("model");
    await run(session, vrestoreCommand, [""]);

    expect(onSheet(sheet), "back on the sheet it was drawn on").toHaveLength(1);
    expect(inModel(drawing), "and NOT in the model").toEqual([]);
  });

  it("a restore erases a sheet entity the drafter is not looking at", async () => {
    // The other direction. `remove` reaches the active space and the model only, so
    // this silently left the entity in place and reported a successful restore.
    const { drawing, session, sheet } = rig();
    await run(session, versionCommand, ["empty"]);
    drawing.setActiveSpace(sheet.id);
    await run(session, lineCommand, ["0,0", "5,5", ""]);
    expect(onSheet(sheet)).toHaveLength(1);

    drawing.setActiveSpace("model");
    await run(session, vrestoreCommand, [""]);
    expect(onSheet(sheet), "the sheet was cleaned up too").toEqual([]);
  });

  it("⚠ model geometry is unaffected — the vacuity guard", async () => {
    // If every restore wrote to the model, the first test could pass for the wrong
    // reason. An ordinary drawing must behave exactly as it always did.
    const { drawing, session } = rig();
    await run(session, lineCommand, ["0,0", "5,5", ""]);
    await run(session, versionCommand, ["has it"]);
    await run(session, eraseCommand, ["ALL", ""]);
    expect(inModel(drawing)).toEqual([]);

    await run(session, vrestoreCommand, [""]);
    expect(inModel(drawing), "restored into the model, as always").toHaveLength(1);
  });

  it("a delta records its space only when it is NOT the model", async () => {
    // ⚠ Absence means model, which is what every delta in every existing `.amdr`
    // and every frame already on the wire means. Writing "model" explicitly would
    // change the bytes of an ordinary drawing for no gain.
    const { drawing, session, sheet } = rig();
    await run(session, lineCommand, ["0,0", "5,5", ""]);
    expect(session.versions.deltas()[0].space).toBeUndefined();

    drawing.setActiveSpace(sheet.id);
    await run(session, lineCommand, ["0,0", "1,1", ""]);
    expect(session.versions.deltas()[1].space).toBe(sheet.id);
  });
});
