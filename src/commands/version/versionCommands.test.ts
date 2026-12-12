import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { lineCommand } from "../draw/line";
import { moveCommand } from "../modify/transformCommands";
import { vdiffCommand, versionCommand, versionsCommand, vrestoreCommand } from "./versionCommands";
import type { CommandDef } from "../types";
import { historyFor } from "../../engine/commands/historyFor";
import { DeleteMaterialCommand, UpdateMaterialCommand } from "../../engine/commands/materialCommands";
import { newMaterial } from "../../engine/scene/materialEdit";

/**
 * §18's four commands, driven end to end.
 *
 * ⚠ **The claim under test is the one §18.1 makes and a drafter depends on: a
 * restore is an APPEND.** The drawing comes back, and every version made after
 * it still exists — which is the difference between this and an undo, and the
 * one thing a version system must never get wrong.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await running;
}

describe("naming, comparing and restoring a version", () => {
  it("records what a command did, and names a point in it", async () => {
    // ⚠ Driven through REAL commands rather than a hand-made commit, because the
    // thing under test is the recording SEAM: every mutation passes through the
    // session, and a test that reached past it would prove nothing about that.
    const { session, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, versionCommand, ["issued"]);

    expect(session.versions.length).toBe(1);
    expect(session.versions.marks()[0].name).toBe("issued");
    // ⚠ **This used to assert the opposite** — "versions last for this session
    // only" — and the sentence had to go when 7.1b's `version_delta` table landed
    // and SAVE began writing it. A version now survives a reopen, so the warning
    // would itself be the thing misleading a drafter.
    //
    // What replaced it is the part that still changes what somebody does: a
    // version is written when the DRAWING is written.
    expect(echoes.join(" ")).toContain("SAVE writes it");
    expect(echoes.join(" ")).not.toContain("this session only");
  });

  it("reports what changed since a version, by PROPERTY", async () => {
    const { session, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, versionCommand, ["issued"]);
    await run(session, moveCommand, ["ALL", "", "0,0", "0,5"]);
    await run(session, lineCommand, ["0,20", "10,20", ""]);

    echoes.length = 0;
    // ⚠ Two answers now: the version to compare, then dismissing the DRAWN diff.
    // §18.1 says a diff is drawn and not listed, so the per-entity properties moved
    // behind a `List` keyword — a follow-up once the drafter has seen WHERE.
    await run(session, vdiffCommand, ["", "List"]);
    const said = echoes.join("\n");
    expect(said).toContain("1 added, 1 changed");
    expect(said).toMatch(/line \w+: a, b/);
  });

  it("RESTORING APPENDS: the drawing comes back and the log keeps going", async () => {
    const { drawing, session, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    const first = [...drawing.modelSpace().all()][0];
    await run(session, versionCommand, ["issued"]);

    await run(session, lineCommand, ["0,20", "10,20", ""]);
    const added = [...drawing.modelSpace().all()].find((e) => e.id !== first.id)!;
    await run(session, moveCommand, ["ALL", "", "0,0", "0,5"]);
    const stepsBefore = session.versions.length;

    await run(session, vrestoreCommand, [""]);

    // The drawing is back: the second line is gone, the first is where it was.
    expect(drawing.get(added.id)).toBeUndefined();
    expect(drawing.get(first.id)).toEqual(first);
    // ⚠⚠ And the log GREW. A rewind would have shortened it, and the work after
    // the version would be unreachable — which is the failure mode a drafter has
    // already met in a shared folder.
    expect(session.versions.length).toBeGreaterThan(stepsBefore);
    expect(echoes.join(" ")).toContain("still in the log");

    // Restoring twice is not an error, and says so rather than making a step.
    echoes.length = 0;
    await run(session, vrestoreCommand, [""]);
    expect(echoes.join(" ")).toContain("nothing to restore");
  });

  it("lists versions newest first, and says so when there are none", async () => {
    const { session, echoes } = harness();
    await run(session, versionsCommand, []);
    expect(echoes.join(" ")).toContain("No versions yet");

    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, versionCommand, ["first"]);
    await run(session, lineCommand, ["0,20", "10,20", ""]);
    await run(session, versionCommand, ["second"]);

    echoes.length = 0;
    await run(session, versionsCommand, []);
    // ⚠ Not `echoes[0]`: the session echoes the COMMAND ITSELF before its output,
    // so the first line is "VERSIONS". Assert the ORDER of the two names, which
    // is the actual claim — newest first, as the History panel already reads.
    const said = echoes.join("\n");
    expect(said.indexOf("second")).toBeGreaterThan(-1);
    expect(said.indexOf("second")).toBeLessThan(said.indexOf("first"));
  });

  it("⚠⚠ does NOT print this drawing's own tag as an author", async () => {
    // The second of the two surfaces that print an author to a drafter — the other
    // is VBRANCHES, and both were found by DRIVING rather than by any test. The tag
    // is the drawing's own, minted by `createDrawing`, so it is identical on every
    // row and answers nothing. `displayHandle`'s rule, one field over.
    const { session, drawing, echoes } = harness();
    drawing.setAuthorTag("zzrz443w");
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, versionCommand, ["first"]);

    echoes.length = 0;
    await run(session, versionsCommand, []);
    const row = echoes.find((l) => l.includes("first"))!;
    expect(row, "the drawing's own tag was printed as a person").not.toContain("zzrz443w");
    // ⚠ Vacuity guard: the row a drafter reads is otherwise intact.
    expect(row).toContain("(step");
  });

  it("names an unknown version rather than guessing at one", async () => {
    // A version system that silently restored "the nearest match" would be one
    // nobody could trust with a drawing.
    const { session, echoes } = harness();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, versionCommand, ["issued"]);
    echoes.length = 0;
    await run(session, vrestoreCommand, ["not a version"]);
    expect(echoes.join(" ")).toContain("No version called");
  });
});

/**
 * VDIFF over the MATERIAL table (added 2026-10-03) — and, with it, every named
 * table: VDIFF folded the entity half alone, so a material recoloured since the
 * version answered "No changes." while VRESTORE would have put it back.
 *
 * ⚠⚠ **A material is keyed by its ID, and the id must never be what a drafter
 * reads.** Every assertion below names the material by its NAME and checks the
 * id is absent. Two materials share the name `White`, so the second one is
 * told apart the way the Materials and Layers panels tell it apart.
 */
describe("VDIFF names a changed material by its NAME", () => {
  async function edited() {
    const h = harness();
    for (const [id, name] of [["11111111-aaaa", "White"], ["22222222-bbbb", "White"], ["33333333-cccc", "Steel"]]) {
      h.drawing.setMaterial(newMaterial(id, name));
    }
    await run(h.session, lineCommand, ["0,0", "10,0", ""]);
    await run(h.session, versionCommand, ["issued"]);
    // The panel's own route: `historyFor(drawing)`, recorded by the session.
    const history = historyFor(h.drawing);
    history.execute(new UpdateMaterialCommand(h.drawing, "22222222-bbbb", { shine: 99 }));
    history.execute(new UpdateMaterialCommand(h.drawing, "11111111-aaaa", { name: "Brick" }, "Rename material"));
    history.execute(new DeleteMaterialCommand(h.drawing, "33333333-cccc"));
    h.echoes.length = 0;
    await run(h.session, vdiffCommand, [""]);
    return { ...h, said: h.echoes.join("\n") };
  }

  it("counts the table changes rather than saying \"No changes.\"", async () => {
    const { said } = await edited();
    expect(said).toContain("3 changes to named objects");
    expect(said).not.toContain("No changes");
  });

  it("⚠⚠ says each material's NAME, never its id", async () => {
    const { said } = await edited();
    expect(said).toContain('material "White" → "Brick"');
    expect(said).toContain('material "Steel": deleted');
    expect(said).not.toMatch(/11111111|22222222|33333333/);
  });

  it("⚠ a repeated name is told apart the way the panel does it", async () => {
    // After the rename only ONE White is left, so it needs no suffix — the label
    // follows the table as it is now, which is what the panel shows beside it.
    const { said } = await edited();
    expect(said).toContain('material "White": shine');
    const twin = harness();
    twin.drawing.setMaterial(newMaterial("11111111-aaaa", "White"));
    twin.drawing.setMaterial(newMaterial("22222222-bbbb", "White"));
    await run(twin.session, lineCommand, ["0,0", "10,0", ""]);
    await run(twin.session, versionCommand, ["issued"]);
    historyFor(twin.drawing).execute(new UpdateMaterialCommand(twin.drawing, "22222222-bbbb", { shine: 99 }));
    twin.echoes.length = 0;
    await run(twin.session, vdiffCommand, [""]);
    expect(twin.echoes.join("\n")).toContain('material "White [2]": shine');
  });
});
