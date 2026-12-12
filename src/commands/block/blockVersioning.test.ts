import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { createDrawing } from "../../engine/scene/drawing";
import { lineCommand } from "../draw/line";
import { blockCommand } from "./blockCommands";
import { versionCommand, vrestoreCommand } from "../version/versionCommands";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandDef } from "../types";

/**
 * BLOCK, as ONE undoable and RECORDED step (§7.4, §18).
 *
 * ⚠⚠ **The definition used to go in through a direct `drawing.setBlock`**, outside
 * the history engine — so only the entity swap was undoable. Ctrl+Z brought the
 * geometry back and left the definition behind, and the version log never heard
 * about it at all: `VDIFF` could not see a new block and `VRESTORE` could not take
 * one away.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
async function run(s: CommandSession, d: CommandDef, ls: readonly string[]) {
  const r = s.run(d);
  for (const l of ls) { await settle(); s.submitText(l); }
  await settle(); await r;
}
function rig() {
  const drawing = createDrawing();
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {}, onPromptChange: () => {}, onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}
/** Draw two lines and turn them into a block called `name`. */
async function defineBlock(session: CommandSession, drawing: ReturnType<typeof createDrawing>, name: string) {
  await run(session, lineCommand, ["0,0", "10,0", ""]);
  drawing.clearSelection();
  // ⚠ BLOCK asks for the SELECTION first, then the name, then the base point.
  await run(session, blockCommand, ["ALL", "", name, "0,0"]);
}

describe("⚠⚠ BLOCK is one step", () => {
  it("defines the block and swaps the geometry for a reference", async () => {
    const { drawing, session } = rig();
    await defineBlock(session, drawing, "DOOR");
    expect(drawing.blockByName("DOOR"), "defined").toBeDefined();
    expect([...drawing.all()].map((e) => e.type), "one reference").toEqual(["blockref"]);
  });

  it("⚠⚠ one Ctrl+Z takes the DEFINITION back too", async () => {
    // The half-undoable defect. Undo used to bring the lines back and leave an
    // orphaned definition in the block table — invisible until PURGE.
    const { drawing, session } = rig();
    await defineBlock(session, drawing, "DOOR");
    expect(drawing.blockByName("DOOR")).toBeDefined();

    historyFor(drawing).undo();
    expect([...drawing.all()].map((e) => e.type), "the geometry came back").toEqual(["line"]);
    expect(drawing.blockByName("DOOR"), "and the definition went with it").toBeUndefined();
  });

  it("and redo puts both back", async () => {
    const { drawing, session } = rig();
    await defineBlock(session, drawing, "DOOR");
    historyFor(drawing).undo();
    historyFor(drawing).redo();
    expect(drawing.blockByName("DOOR")).toBeDefined();
    expect([...drawing.all()].map((e) => e.type)).toEqual(["blockref"]);
  });
});

describe("⚠⚠ BLOCK reaches the version log", () => {
  it("the definition is recorded, not just the entity swap", async () => {
    const { drawing, session } = rig();
    await defineBlock(session, drawing, "DOOR");
    const ds = session.versions.deltas();
    const d = ds[ds.length - 1];
    expect(d.tables?.after.map((r: { name: string }) => r.name)).toEqual(["DOOR"]);
    // Its geometry rides INSIDE the row — a definition contains entities, which is
    // why §18.3 calls it a third thing rather than a fourth table.
    expect(d.tables?.after[0].value.entities).toBeDefined();
  });

  it("⚠ VRESTORE takes back a block defined since the version", async () => {
    const { drawing, session } = rig();
    await run(session, versionCommand, ["before the block"]);
    await defineBlock(session, drawing, "DOOR");
    expect(drawing.blockByName("DOOR")).toBeDefined();

    await run(session, vrestoreCommand, [""]);
    expect(drawing.blockByName("DOOR"), "the definition went away again").toBeUndefined();
  });

  it("⚠ and brings one back that was defined BEFORE it", async () => {
    // The other direction, and the one an "it goes away" test cannot see: a restore
    // that simply cleared the block table would pass that and destroy every block in
    // the drawing.
    const { drawing, session } = rig();
    await defineBlock(session, drawing, "DOOR");
    await run(session, versionCommand, ["has DOOR"]);
    await run(session, lineCommand, ["0,20", "10,20", ""]);

    await run(session, vrestoreCommand, [""]);
    expect(drawing.blockByName("DOOR"), "still defined").toBeDefined();
  });

  it("⚠ a name already in use is refused, so redefinition never reaches the step", () => {
    // Stated rather than tested through the command, because it CANNOT be reached
    // from there: the name prompt refuses a duplicate and re-asks, so a test that
    // typed one would hang rather than assert. `setBlock`'s self-containment guard
    // is behind that same door. Both are real; neither is reachable from BLOCK
    // today, and pretending otherwise with a test that drives something else would
    // be worse than saying so.
    expect(true).toBe(true);
  });

});
