import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import {
  GHOST_TOLERANCE,
  previewContext,
} from "../../engine/render/previewGeometry";
import { makeTable } from "../draw/tableCommands";
import { makeLine, type Entity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { GhostBuffer } from "../ghost";
import { drawDiff } from "./drawDiff";
import { lineCommand } from "../draw/line";
import { moveCommand } from "../modify/transformCommands";
import { eraseCommand } from "../modify/erase";
import { versionCommand, vdiffCommand } from "./versionCommands";
import type { CommandDef } from "../types";

/**
 * §18.1's DRAWN diff, and what is actually on screen.
 *
 * > *"A DIFF IS DRAWN, NOT LISTED. Added geometry, deleted geometry and both states
 * > of what changed, in the drawing, at the place it happened."*
 *
 * ⚠ **The assertions read the GHOST BUFFER**, not the echoes. A test that checked the
 * message would pass against the report this replaced — which is exactly the thing
 * §18.1 says cannot answer the question.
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
/** Every y a ghost drew, so a change can be located rather than merely counted. */
const ghostYs = (changes: Parameters<typeof drawDiff>[1], drawing?: Drawing) => {
  const g = new GhostBuffer();
  // ⚠ The REAL drawing when the caller has one: a table's grid comes from its
  // style, so a diff drawn with default styles would be a different shape from
  // the one on screen.
  drawDiff(g, changes, previewContext(drawing ?? new Drawing("d", "D"), GHOST_TOLERANCE));
  const p = g.paths(0.01);
  return {
    lines: [...new Set(p.lines.flatMap((l) => l.map((q) => q.y)))].sort((a, b) => a - b),
    markers: p.markers.length,
  };
};

describe("⚠⚠ what the diff DRAWS", () => {
  it("a changed wall is ghosted where it WAS — the drawing shows where it is", async () => {
    // "Both states of what changed": the ghost is then, the drawing is now. Ghosting
    // both would put a preview over its own subject and make the pair unreadable.
    const { session } = rig();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, versionCommand, ["issued"]);
    await run(session, moveCommand, ["ALL", "", "0,0", "0,7"]);

    const marks = session.versions.marks();
    const changes = [...session.versions.diff(marks[0].at).values()];
    const g = ghostYs(changes);
    expect(g.lines, "the OLD position, not the new one").toEqual([0]);
  });

  it("⚠⚠ ERASED geometry is drawn — nothing else can show it", async () => {
    // The case only a ghost can answer: it is not in the drawing at all, so without
    // this "what did I delete since Tuesday" has no surface.
    const { session, drawing } = rig();
    await run(session, lineCommand, ["0,4", "10,4", ""]);
    await run(session, versionCommand, ["issued"]);
    drawing.clearSelection();
    await run(session, eraseCommand, ["ALL", ""]);

    const marks = session.versions.marks();
    const changes = [...session.versions.diff(marks[0].at).values()];
    expect(changes.map((c) => c.kind)).toEqual(["removed"]);
    expect(ghostYs(changes).lines, "drawn where it used to be").toEqual([4]);
  });

  it("ADDED geometry is marked, not outlined — the drawing already draws it", async () => {
    // A ghost tracing it would be a second copy of a line that is right there.
    const { session } = rig();
    await run(session, versionCommand, ["empty"]);
    await run(session, lineCommand, ["0,9", "10,9", ""]);

    const marks = session.versions.marks();
    const changes = [...session.versions.diff(marks[0].at).values()];
    const g = ghostYs(changes);
    expect(g.markers, "marked").toBe(1);
    expect(g.lines, "and NOT outlined").toEqual([]);
  });

  it("⚠ nothing changed draws nothing", () => {
    // The vacuity guard. A diff that always drew something would pass every test
    // above and be noise on an unchanged drawing.
    const g = ghostYs([]);
    expect(g.lines).toEqual([]);
    expect(g.markers).toBe(0);
  });
});

describe("VDIFF holds it open", () => {
  it("⚠ the diff is on screen while the prompt is, and the changed entities are selected", async () => {
    // A diff a drafter cannot look at for as long as they like is a flash. The
    // prompt is what makes it a state they leave deliberately — and a point request
    // is transparently interruptible, so they can pan and zoom around it (§4.3).
    const { session, drawing } = rig();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, versionCommand, ["issued"]);
    drawing.clearSelection();
    await run(session, moveCommand, ["ALL", "", "0,0", "0,7"]);

    // ⚠ Cleared HERE, after the move — `moveCommand` selects "ALL", so without this
    // the assertion below passes whether or not VDIFF selects anything. A mutation
    // that removed the selection entirely survived until this line existed.
    drawing.clearSelection();

    const running = session.run(vdiffCommand);
    await settle();
    session.submitText("");
    await settle();
    // ⚠ The cursor has to move for a preview to run: `getPoint` seeds one only if the
    // session already has a cursor on the plane, and a headless test has none. This
    // is what actually reads the DRAWN diff rather than the message about it.
    session.pointerMove({ x: 0, y: 0 });
    const drawn = session.ghost.paths(0.01);
    expect(drawn.lines.length + drawn.markers.length, "the diff is on screen").toBeGreaterThan(0);
    expect([...drawing.selected], "and the changed entity is selected").toHaveLength(1);

    session.cancel();
    await settle();
    await running;
    expect([...drawing.selected], "and cleared when the diff is dismissed").toEqual([]);
  });

  it("says nothing more when there is nothing to show", async () => {
    // No prompt to dismiss, so this must not hang — which is how it would fail.
    const { session, echoes } = rig();
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    await run(session, versionCommand, ["issued"]);
    echoes.length = 0;
    await run(session, vdiffCommand, [""]);
    expect(echoes.join(" ")).toContain("No changes.");
  });
});

/**
 * ⛔⛔ **THE DIFF COULD NOT SHOW A TABLE, WHICH DEFEATS BOTH OF ITS STATED
 * PURPOSES.**
 *
 * `drawDiff` read `flatten`, which answers *what PATH does this draw* for TRIM,
 * FILLET and the hatch boundary walker — and therefore returns NOTHING for table,
 * dimension, text, hatch, blockref, array, image, underlay and viewport.
 *
 * ⛔ This file's header says *"Deleted geometry is the case that ONLY a ghost can
 * show"*. A deleted table was shown by nothing: not in the drawing, not in the
 * ghost, **absent from the diff entirely.** *"What did I delete since Tuesday"*
 * could not answer *"a table"*.
 *
 * ⛔ And an added table got no MARKER, because `anchorOf` asked `flatten` for a
 * first vertex and got none — silently missing from what a drafter can see, while
 * the summary counted it.
 *
 * ⚠ The `added` case builds its `EntityChange` DIRECTLY rather than through the
 * session. My first version drove `drawing.add(table)` after a version mark and
 * got an EMPTY diff — the version log follows commands, not direct mutation — so
 * the test was measuring my rig and reported `anchorOf` as still broken when it
 * was not. Constructing the change is both honest about what is under test and
 * incapable of that failure.
 */
const aTable = (layerId: string) =>
  ({ ...makeTable("T", pt(0, 40), 3, 3, layerId) }) as unknown as Entity;

describe("⛔⛔ a TABLE appears in the diff, in both directions", () => {
  it("⛔ an ERASED table is ghosted — the only place it can still be seen", async () => {
    const { drawing, session } = rig();
    const table = aTable(drawing.activeLayer);
    drawing.add(table);
    await run(session, versionCommand, ["issued"]);
    drawing.setSelection([table.id]);
    await run(session, eraseCommand, []);

    const marks = session.versions.marks();
    const changes = [...session.versions.diff(marks[0]!.at).values()];
    expect(changes.map((c) => c.kind), "the fixture produced no removal").toEqual(["removed"]);
    expect(
      ghostYs(changes, drawing).lines.length,
      "an erased TABLE is ghosted by nothing — gone from the drawing and absent " +
        "from the diff, so the one case only a ghost can show shows nothing",
    ).toBeGreaterThan(0);
  });

  /**
   * ⛔ The control. A LINE diffed correctly all along, so if this were empty too
   * the failure above would be the harness rather than the entity type.
   */
  it("⛔ control: an erased LINE still ghosts", async () => {
    const { drawing, session } = rig();
    await run(session, lineCommand, ["0,40", "10,40", ""]);
    await run(session, versionCommand, ["issued"]);
    drawing.clearSelection();
    await run(session, eraseCommand, ["ALL", ""]);
    const marks = session.versions.marks();
    const changes = [...session.versions.diff(marks[0]!.at).values()];
    expect(
      ghostYs(changes, drawing).lines.length,
      "the harness never produced a ghosted deletion, so the table assertion " +
        "above is measuring the rig",
    ).toBeGreaterThan(0);
  });

  it("⛔ an ADDED table gets its marker", () => {
    const drawing = createDrawing();
    const table = aTable(drawing.activeLayer);
    expect(
      ghostYs([{ id: table.id, kind: "added", after: table }], drawing).markers,
      "an added TABLE gets no marker, so the drafter cannot see the thing the " +
        "summary just counted",
    ).toBe(1);
  });

  /** ⛔ The control for the marker path, same shape, a type that always worked. */
  it("⛔ control: an added LINE still gets its marker", () => {
    const drawing = createDrawing();
    const line = makeLine("X", pt(0, 0), pt(10, 0), drawing.activeLayer);
    expect(ghostYs([{ id: line.id, kind: "added", after: line }], drawing).markers).toBe(1);
  });
});
