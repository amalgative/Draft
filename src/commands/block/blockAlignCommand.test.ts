import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import { blockAlignCommand } from "./stateCommands";
import { insertCommand } from "./blockCommands";
import { makeBlockRefFields } from "../../engine/scene/block";
import { DEFAULT_APPEARANCE, makeLine, type BlockRefEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §7.4's ALIGNMENT at the command layer — `BALIGN`, and what `INSERT` does with
 * it.
 *
 * ⚠ The arithmetic is tested next door against `alignmentAt`; what is here is
 * the part that could be wired up wrong — whether the flag reaches the
 * insertion, whether a typed rotation still wins, and whether the toggle is one
 * undoable step.
 */

const DEG = Math.PI / 180;

function harness(aligns = false) {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  drawing.setBlock({
    id: "Door",
    name: "Door",
    basePoint: pt(0, 0),
    // Drawn along +X, which is what alignment assumes.
    entities: [makeLine("d1", pt(0, 0), pt(3, 0), "0")],
    ...(aligns ? { aligns: true } : {}),
  });
  // A wall running at 45 degrees for the symbol to find.
  drawing.add(makeLine("wall", pt(0, 0), pt(100, 100), "0"));
  return { drawing, session, log };
}

const placed = (d: Drawing): BlockRefEntity =>
  [...d.modelSpace().all()].find((e): e is BlockRefEntity => e.type === "blockref")!;

describe("INSERT and alignment", () => {
  it("⚠⚠ an aligning definition arrives turned to the wall", async () => {
    const { drawing, session } = harness(true);
    await runGesture(session, insertCommand, ["Door", "50,50"]);
    expect(Math.round(placed(drawing).rotation / DEG)).toBe(45);
  });

  it("an ORDINARY definition arrives square, as it always did", async () => {
    const { drawing, session } = harness(false);
    await runGesture(session, insertCommand, ["Door", "50,50"]);
    expect(placed(drawing).rotation).toBe(0);
  });

  it("⚠ and an aligning one placed away from everything is square too", async () => {
    // Nothing within the aperture, so there is nothing to align to and the
    // fallback is the rotation in force rather than an arbitrary angle.
    const { drawing, session } = harness(true);
    await runGesture(session, insertCommand, ["Door", "5000,-5000"]);
    expect(placed(drawing).rotation).toBe(0);
  });
});

describe("BALIGN", () => {
  it("turns it on, and off again", async () => {
    const { drawing, session } = harness(false);
    drawing.add({
      id: "ref1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Door", pt(0, 0)),
    });
    drawing.setSelection(["ref1"]);

    await runGesture(session, blockAlignCommand, ["Yes"]);
    expect(drawing.block("Door")!.aligns).toBe(true);

    await runGesture(session, blockAlignCommand, ["No"]);
    // ⚠ REMOVED rather than set false, so a definition that does not align is
    // byte-identical to one that never heard of the field.
    expect("aligns" in drawing.block("Door")!).toBe(false);
  });

  it("⚠⚠ is ONE undoable step, through the history engine", async () => {
    // A direct `setBlock` is outside it, so Ctrl+Z would leave the flag behind
    // and the version log would never hear about it — `BLOCK`'s own old defect.
    const { drawing, session } = harness(false);
    drawing.add({
      id: "ref1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Door", pt(0, 0)),
    });
    drawing.setSelection(["ref1"]);
    await runGesture(session, blockAlignCommand, ["Yes"]);
    expect(drawing.block("Door")!.aligns).toBe(true);
    historyFor(drawing).undo();
    expect(drawing.block("Door")!.aligns).toBeUndefined();
  });

  it("⚠ says so rather than writing a step, when nothing would change", async () => {
    const { drawing, session, log } = harness(true);
    drawing.add({
      id: "ref1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Door", pt(0, 0)),
    });
    drawing.setSelection(["ref1"]);
    log.length = 0;
    await runGesture(session, blockAlignCommand, ["Yes"]);
    expect(log.join(" ")).toMatch(/already/i);
    // Nothing to undo, because nothing was done.
    expect(historyFor(drawing).canUndo()).toBe(false);
  });

  it("⚠ works on an ORDINARY block, not only a §17.6 component", async () => {
    // Other CAD programs tie alignment to their dynamic block. The symbols this
    // helps most are exactly the ones too simple to need a graph, so the refusal
    // COMPEDIT makes would be the wrong one here.
    const { drawing, session } = harness(false);
    expect(drawing.block("Door")!.graph).toBeUndefined();
    drawing.add({
      id: "ref1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Door", pt(0, 0)),
    });
    drawing.setSelection(["ref1"]);
    await runGesture(session, blockAlignCommand, ["Yes"]);
    expect(drawing.block("Door")!.aligns).toBe(true);
  });

  it("refuses with nothing selected", async () => {
    const { drawing, session, log } = harness(false);
    drawing.setSelection([]);
    log.length = 0;
    await runGesture(session, blockAlignCommand, ["Yes"]);
    expect(log.length).toBeGreaterThan(0);
    expect(drawing.block("Door")!.aligns).toBeUndefined();
    expect(session.idle).toBe(true);
  });
});
