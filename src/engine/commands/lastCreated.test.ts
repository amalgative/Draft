import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { AddEntitiesCommand, ModifyEntitiesCommand } from "./entityCommands";
import { pt } from "../geometry/vec";

/**
 * What §3.4's **Last** means, decided at the commit layer.
 *
 * The drawing is an id-keyed map with no insertion order to ask about, so what a
 * commit created has to be recorded on the way in — and the only level that can
 * see a whole batch is this one. These are the two distinctions that took
 * deciding, and neither is visible from a single `add`.
 */

const line = (id: string, x = 0) => makeLine(id, pt(x, 0), pt(x + 1, 1), "0");

describe("Drawing.lastCreated", () => {
  it("is the whole batch a command committed", () => {
    // EXTRUDE over a window of profiles makes several solids at once, and a
    // drafter who types `L` afterwards means all of them.
    const d = new Drawing("d", "test");
    new AddEntitiesCommand(d, [line("a"), line("b", 5)]).do();
    expect(d.lastCreated.sort()).toEqual(["a", "b"]);
  });

  it("does NOT count an object that was merely modified", () => {
    // A modify commits its `after` set through the same door an add uses, so
    // "created" has to mean "was not in the drawing a moment ago". Without that
    // distinction MOVE would make Last mean the object that was moved, and the
    // next command would act on the wrong thing entirely.
    const d = new Drawing("d", "test");
    const a = line("a");
    new AddEntitiesCommand(d, [a]).do();
    const b = line("b", 5);
    new ModifyEntitiesCommand(d, [a], [{ ...a, layerId: "0" }, b], "Edit").do();
    expect(d.lastCreated).toEqual(["b"]);
  });

  it("survives a commit that created nothing at all", () => {
    // MOVE, ROTATE, a layer change: none of them make anything, and none of them
    // should wipe what Last means. Cleared on every commit, `L` after a move
    // would select nothing — and a drafter would have to guess why.
    const d = new Drawing("d", "test");
    const a = line("a");
    new AddEntitiesCommand(d, [a]).do();
    new ModifyEntitiesCommand(d, [a], [{ ...a, layerId: "0" }], "Move").do();
    expect(d.lastCreated).toEqual(["a"]);
  });

  it("forgets an id whose object has gone", () => {
    const d = new Drawing("d", "test");
    new AddEntitiesCommand(d, [line("a")]).do();
    d.remove(["a"]);
    expect(d.lastCreated).toEqual([]);
  });
});
