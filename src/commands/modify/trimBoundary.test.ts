import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type LineEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { extendCommand, trimCommand } from "./trimCommands";

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("TRIM Cutting and EXTEND Boundary / Fence modes", () => {
  it("TRIM with explicit Cutting ignores unselected cutters and trims to the selected edge", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("target", pt(0, 0), pt(20, 0), "0"));
    drawing.add(makeLine("ignored", pt(12, -5), pt(12, 5), "0"));
    drawing.add(makeLine("chosen", pt(6, -5), pt(6, 5), "0"));

    const running = session.run(trimCommand);
    await settle();
    session.submitText("Cutting");
    await settle();
    session.pointerPick(pt(6, 2), "chosen");
    await settle();
    session.submitText("");
    await settle();
    // Pick on the right half: ignored cutter at x=12 is skipped because only `chosen` at x=6 is active.
    session.pointerPick(pt(15, 0), "target");
    await settle();
    session.cancel();
    await running;

    const line = drawing.get("target") as LineEntity;
    expect(line.a).toEqual(pt(0, 0));
    expect(line.b).toEqual(pt(6, 0));
  });

  it("TRIM Cutting reverts to quick mode when finished with an empty selection", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("target", pt(0, 0), pt(20, 0), "0"));
    drawing.add(makeLine("ignored", pt(12, -5), pt(12, 5), "0"));
    drawing.add(makeLine("chosen", pt(6, -5), pt(6, 5), "0"));

    const running = session.run(trimCommand);
    await settle();
    session.submitText("Cutting");
    await settle();
    session.pointerPick(pt(6, 2), "chosen");
    await settle();
    session.submitText("");
    await settle();
    // Switch back to quick mode by entering Cutting and pressing Enter with nothing picked.
    session.submitText("Cutting");
    await settle();
    session.submitText("");
    await settle();
    session.pointerPick(pt(15, 0), "target");
    await settle();
    session.cancel();
    await running;

    const line = drawing.get("target") as LineEntity;
    expect(line.b).toEqual(pt(12, 0));
  });

  it("EXTEND with explicit Boundary extends past closer unselected geometry", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("target", pt(0, 0), pt(10, 0), "0"));
    drawing.add(makeLine("near", pt(20, -10), pt(20, 10), "0"));
    drawing.add(makeLine("far", pt(35, -10), pt(35, 10), "0"));

    const running = session.run(extendCommand);
    await settle();
    session.submitText("Boundary");
    await settle();
    session.pointerPick(pt(35, 2), "far");
    await settle();
    session.submitText("");
    await settle();
    session.pointerPick(pt(9, 0), "target");
    await settle();
    session.cancel();
    await running;

    const line = drawing.get("target") as LineEntity;
    expect(line.a).toEqual(pt(0, 0));
    expect(line.b).toEqual(pt(35, 0));
  });

  it("EXTEND with Fence extends every crossed entity to the boundary", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(0, 0), pt(10, 0), "0"));
    drawing.add(makeLine("b", pt(0, 5), pt(10, 5), "0"));
    drawing.add(makeLine("wall", pt(25, -5), pt(25, 15), "0"));

    const running = session.run(extendCommand);
    await settle();
    session.submitText("Fence");
    await settle();
    session.submitText("8,-2");
    await settle();
    session.submitText("8,8");
    await settle();
    session.submitText("");
    await settle();
    session.cancel();
    await running;

    expect((drawing.get("a") as LineEntity).b).toEqual(pt(25, 0));
    expect((drawing.get("b") as LineEntity).b).toEqual(pt(25, 5));
  });
});
