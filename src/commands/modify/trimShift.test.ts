import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type LineEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { trimCommand } from "./trimCommands";

/**
 * §6.8's **Shift inverts to EXTEND**, inside TRIM.
 *
 * TRIM's opening line has advertised this since the command was written and
 * nothing read the modifier, so the command line was describing a gesture that
 * did nothing — which is worse than not offering it.
 *
 * These drive the pick through `pointerPick` rather than by typing a
 * coordinate, and they have to: a typed point has no modifier to hold, so the
 * inversion is pointer-only by construction and the typed path is what proves it
 * still trims.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  // A short line, and a tall boundary it stops well short of.
  drawing.add(makeLine("l", pt(0, 0), pt(10, 0), "0"));
  drawing.add(makeLine("wall", pt(30, -10), pt(30, 10), "0"));
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const target = (d: Drawing) => d.get("l") as LineEntity;

describe("Shift inside TRIM", () => {
  it("EXTENDS the clicked end to the boundary", async () => {
    const { drawing, session } = harness();
    const running = session.run(trimCommand);
    await settle();
    session.submitText("");
    await settle();
    session.pointerPick(pt(8, 0), "l", true);
    await settle();
    session.cancel();
    await running;

    expect(target(drawing).b).toEqual(pt(30, 0));
    expect(target(drawing).a).toEqual(pt(0, 0));
  });

  it("TRIMS without it, from the very same click", async () => {
    // The pair is the point: one modifier, two commands, one pick.
    const { drawing, session } = harness();
    // A cutter through the middle, so there is something to trim to.
    drawing.add(makeLine("cut", pt(5, -5), pt(5, 5), "0"));
    const running = session.run(trimCommand);
    await settle();
    session.submitText("");
    await settle();
    session.pointerPick(pt(8, 0), "l", false);
    await settle();
    session.cancel();
    await running;

    expect(target(drawing).b).toEqual(pt(5, 0));
  });

  it("still trims when the point is TYPED, which cannot hold Shift", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("cut", pt(5, -5), pt(5, 5), "0"));
    const running = session.run(trimCommand);
    await settle();
    session.submitText("");
    await settle();
    session.submitText("8,0");
    await settle();
    session.cancel();
    await running;

    expect(target(drawing).b).toEqual(pt(5, 0));
  });
});
