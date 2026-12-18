import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { getLightingState, resetLightingStateForTests } from "../../engine/render3d/lightingRig";
import { useSettingsStore } from "../../state/settingsStore";
import { lightingCommand } from "./lightingCommands";

function harness() {
  const drawing = new Drawing("d1", "LightingTest");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("LIGHTING command", () => {
  afterEach(() => {
    resetLightingStateForTests();
  });

  it("switches presets, sets sun angles & exposure, toggles shadows, and resets cleanly", async () => {
    const { session } = harness();
    const running = session.run(lightingCommand);
    await settle();

    session.submitText("Preset");
    await settle();
    session.submitText("Studio");
    await settle();
    expect(getLightingState().preset).toBe("studio");
    expect(useSettingsStore.getState().drafting.lightingPreset).toBe("studio");
    expect(getLightingState().pbrEnabled).toBe(true);
    expect(getLightingState().shadowsEnabled).toBe(true);

    session.submitText("Sun");
    await settle();
    session.submitText("210");
    await settle();
    session.submitText("60");
    await settle();
    expect(getLightingState().sunAzimuth).toBe(210);
    expect(getLightingState().sunElevation).toBe(60);

    session.submitText("Exposure");
    await settle();
    session.submitText("1.4");
    await settle();
    expect(getLightingState().exposure).toBe(1.4);

    session.submitText("Shadows");
    await settle();
    expect(getLightingState().shadowsEnabled).toBe(false);

    session.submitText("Reset");
    await settle();
    expect(getLightingState().preset).toBe("draft");
    expect(useSettingsStore.getState().drafting.lightingPreset).toBe("draft");
    expect(getLightingState().pbrEnabled).toBe(false);

    session.submitText("Projection");
    await settle();
    session.submitText("Perspective");
    await settle();
    expect(getLightingState().projection).toBe("perspective");

    session.submitText("Projection");
    await settle();
    session.submitText("Fov");
    await settle();
    session.submitText("55");
    await settle();
    expect(getLightingState().fov).toBe(55);

    session.submitText("Clip");
    await settle();
    session.submitText("Y");
    await settle();
    session.submitText("Clip");
    await settle();
    session.submitText("Offset");
    await settle();
    session.submitText("12.5");
    await settle();
    session.submitText("Clip");
    await settle();
    session.submitText("Flip");
    await settle();
    expect(getLightingState().clipPlane).toEqual({
      enabled: true,
      axis: "y",
      offset: 12.5,
      flipped: true,
    });

    session.submitText("Reset");
    await settle();
    expect(getLightingState().projection).toBe("orthographic");
    expect(getLightingState().clipPlane.enabled).toBe(false);

    session.submitText("ShadowSoftness");
    await settle();
    session.submitText("5");
    await settle();
    expect(getLightingState().shadowRadius).toBe(5);

    session.submitText("EnvBg");
    await settle();
    expect(getLightingState().environmentBackground).toBe(true);

    session.submitText("Bookmark");
    await settle();
    session.submitText("Save");
    await settle();
    session.submitText("Lobby");
    await settle();
    session.submitText("Bookmark");
    await settle();
    session.submitText("Delete");
    await settle();
    session.submitText("Lobby");
    await settle();

    session.cancel();
    await running;
  });
});
