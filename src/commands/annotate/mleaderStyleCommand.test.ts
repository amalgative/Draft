import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_DIM_STYLE_ID } from "../../engine/scene/dimStyle";
import { DEFAULT_APPEARANCE, type DimensionEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { mleaderStyleCommand } from "./mleaderStyleCommand";

function harness() {
  const drawing = new Drawing("d1", "MLeaderTest");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("MLEADERSTYLE command", () => {
  it("switches presets, adjusts arrow/text/landing, and applies to selected leaders", async () => {
    const { drawing, session } = harness();
    const leader: DimensionEntity = {
      id: "ld-1",
      type: "dimension",
      dimType: "leader",
      origin1: pt(0, 0),
      origin2: pt(10, 8),
      linePoint: pt(10, 8),
      styleId: DEFAULT_DIM_STYLE_ID,
      measurement: 0,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
    };
    drawing.add(leader);
    drawing.setSelection([leader.id]);

    const running = session.run(mleaderStyleCommand);
    await settle();
    session.submitText("Preset");
    await settle();
    session.submitText("Architectural");
    await settle();
    session.submitText("Size");
    await settle();
    session.submitText("2.75");
    await settle();
    session.submitText("Text");
    await settle();
    session.submitText("4");
    await settle();
    session.submitText("Landing");
    await settle();
    session.submitText("5");
    await settle();
    session.submitText("Apply");
    await settle();
    session.cancel();
    await running;

    const updatedStyle = drawing.dimStyle(DEFAULT_DIM_STYLE_ID);
    expect(updatedStyle.arrow).toBe("tick");
    expect(updatedStyle.arrowSize).toBe(2.75);
    expect(updatedStyle.textHeight).toBe(4);
    expect(updatedStyle.leaderLanding).toBe(5);

    const updatedLeader = drawing.get("ld-1") as DimensionEntity;
    expect(updatedLeader.overrides?.arrow).toBe("tick");
    expect(updatedLeader.overrides?.arrowSize).toBe(2.75);
    expect(updatedLeader.overrides?.textHeight).toBe(4);
    expect(updatedLeader.overrides?.leaderLanding).toBe(5);
  });
});
