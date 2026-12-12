import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { Drawing } from "../../engine/scene/drawing";
import { historyFor } from "../../engine/commands/historyFor";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import {
  layFreezeCommand,
  layIsoCommand,
  layOffCommand,
  layOnCommand,
} from "./layerVisibility";

/**
 * §7.1's layer visibility by PICKING AN OBJECT (requested 2026-09-02 — the
 * gap list against other CAD programs).
 *
 * ⚠⚠ `LAYER` already does all four by NAME. These exist because a drafter
 * looking at a wall they want out of the way knows what it IS, not what layer
 * somebody put it on.
 */
function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  // Three layers, one line on each. `0` is the drawing's own and is current.
  drawing.addLayer({
    id: "walls", name: "walls", color: "#fff", lineweight: 0.25, linetype: "Continuous",
    on: true, frozen: false, locked: false, plot: true,
  });
  drawing.addLayer({
    id: "grid", name: "grid", color: "#888", lineweight: 0.25, linetype: "Continuous",
    on: true, frozen: false, locked: false, plot: true,
  });
  drawing.add(makeLine("onZero", pt(0, 0), pt(1, 1), "0"));
  drawing.add(makeLine("onWalls", pt(0, 0), pt(2, 2), "walls"));
  drawing.add(makeLine("onGrid", pt(0, 0), pt(3, 3), "grid"));
  return { drawing, session, log };
}

const visible = (d: Drawing) => d.layers().filter((l) => l.on).map((l) => l.id).sort();
const frozen = (d: Drawing) => d.layers().filter((l) => l.frozen).map((l) => l.id).sort();

describe("LAYOFF", () => {
  it("⚠⚠ turns off the layer of the object PICKED, not one named", async () => {
    const { drawing, session } = harness();
    drawing.setSelection(["onWalls"]);
    await runGesture(session, layOffCommand, []);
    expect(visible(drawing)).toEqual(["0", "grid"]);
  });

  it("⚠⚠ several layers in ONE undoable step", async () => {
    // Picking three objects on three layers is one action. Three entries on the
    // stack would need three Ctrl+Zs to undo one click (§4.2).
    const { drawing, session } = harness();
    drawing.setSelection(["onWalls", "onGrid"]);
    await runGesture(session, layOffCommand, []);
    expect(visible(drawing)).toEqual(["0"]);

    historyFor(drawing).undo();
    expect(visible(drawing), "one undo did not restore the whole gesture").toEqual([
      "0",
      "grid",
      "walls",
    ]);
  });

  it("⚠ turns off the CURRENT layer, which LAYFRZ refuses", async () => {
    // Not the same rule: a frozen layer is excluded from regeneration, so
    // drawing onto a frozen current layer is incoherent. Off is ordinary.
    const { drawing, session, log } = harness();
    drawing.setSelection(["onZero"]);
    await runGesture(session, layOffCommand, []);
    expect(visible(drawing)).toEqual(["grid", "walls"]);
    expect(log.join(" ")).not.toMatch(/current layer/i);
  });

  it("⚠⚠ an object on an OFF layer cannot be picked at all", async () => {
    /**
     * ⚠⚠ **The finding, and it cost two tests to get.** `Drawing.selected`
     * filters on READ by `selectable`, which is false for anything on a layer
     * that is off — so a selection can never hold an object whose layer is
     * invisible, and these commands can never be handed a layer that is already
     * in the state they are asking for.
     *
     * Both cases written to exercise "already off" and "isolate something
     * invisible" therefore tested nothing: the command saw an empty pick and
     * prompted, and the assertions failed for that reason rather than the one
     * they named. **A fixture that cannot reach the state it names.**
     */
    const { drawing, session, log } = harness();
    drawing.setSelection(["onWalls"]);
    expect([...drawing.selected], "the fixture never had a selection").toEqual(["onWalls"]);

    drawing.updateLayer("walls", { on: false });
    expect([...drawing.selected], "an invisible object stayed selected").toEqual([]);

    await runGesture(session, layOffCommand, []);
    // With nothing selected the command ASKS, rather than reporting a no-op.
    expect(log.join(" ")).toMatch(/select objects/i);
    expect(historyFor(drawing).canUndo(), "an empty step went on the stack").toBe(false);
  });

});

describe("LAYON", () => {
  it("⚠⚠ asks for NOTHING, because the drafter cannot see what is missing", async () => {
    const { drawing, session } = harness();
    drawing.updateLayer("walls", { on: false });
    drawing.updateLayer("grid", { on: false });
    await runGesture(session, layOnCommand, []);
    expect(visible(drawing)).toEqual(["0", "grid", "walls"]);
  });

  it("⚠⚠ does NOT thaw — frozen and off are different states", async () => {
    // One command quietly doing both would make LAYER Freeze impossible to rely
    // on: a drafter who froze a layer for regeneration reasons would find it
    // thawed by a command that only claims to turn things on.
    const { drawing, session } = harness();
    drawing.updateLayer("walls", { frozen: true });
    drawing.updateLayer("grid", { on: false });
    await runGesture(session, layOnCommand, []);
    expect(frozen(drawing), "LAYON thawed a layer").toEqual(["walls"]);
    expect(visible(drawing)).toEqual(["0", "grid", "walls"]);
  });
});

describe("LAYISO", () => {
  it("⚠⚠ leaves the picked layers on and every other layer off", async () => {
    const { drawing, session } = harness();
    drawing.setSelection(["onWalls"]);
    await runGesture(session, layIsoCommand, []);
    expect(visible(drawing)).toEqual(["walls"]);
  });

  it("⚠ reports nothing to do when every layer is already right", async () => {
    // The `nothingToDo` path, reachable through LAYON rather than through a
    // pick — see the LAYOFF case above for why a picked layer is always on.
    const { drawing, session, log } = harness();
    await runGesture(session, layOnCommand, []);
    expect(log.join(" ")).toMatch(/already/i);
    expect(historyFor(drawing).canUndo()).toBe(false);
  });

  it("⚠ and LAYON is the way back", async () => {
    const { drawing, session } = harness();
    drawing.setSelection(["onGrid"]);
    await runGesture(session, layIsoCommand, []);
    expect(visible(drawing)).toEqual(["grid"]);
    await runGesture(session, layOnCommand, []);
    expect(visible(drawing)).toEqual(["0", "grid", "walls"]);
  });
});

describe("LAYFRZ", () => {
  it("⚠⚠ freezes the picked object's layer", async () => {
    const { drawing, session } = harness();
    drawing.setSelection(["onGrid"]);
    await runGesture(session, layFreezeCommand, []);
    expect(frozen(drawing)).toEqual(["grid"]);
  });

  it("⚠⚠ REFUSES the current layer rather than skipping it in silence", async () => {
    /**
     * `LAYER Freeze`'s own rule. Refusing rather than doing the rest: a drafter
     * who picked an object on the current layer asked for something, and a
     * command that quietly did three of their four picks is worse than one that
     * says which it would not do.
     */
    const { drawing, session, log } = harness();
    drawing.setSelection(["onZero", "onWalls"]);
    await runGesture(session, layFreezeCommand, []);
    expect(frozen(drawing), "it froze the others and said nothing").toEqual([]);
    expect(log.join(" ")).toMatch(/current/i);
  });
});
