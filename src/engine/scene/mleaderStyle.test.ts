import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_DIM_STYLE_ID } from "./dimStyle";
import { DEFAULT_APPEARANCE, type DimensionEntity } from "./entity";
import { pt } from "../geometry/vec";
import {
  applyMLeaderStyleToDrawing,
  applyMLeaderStyleToLeader,
  DEFAULT_MLEADER_STYLES,
  findMLeaderPreset,
  mleaderStyleFromDrawing,
  patchMLeaderStyle,
} from "./mleaderStyle";

describe("mleaderStyle", () => {
  it("provides Standard, Architectural, and Callout presets", () => {
    expect(DEFAULT_MLEADER_STYLES.map((s) => s.name)).toEqual([
      "Standard",
      "Architectural",
      "Callout",
    ]);
    const arch = findMLeaderPreset("arch");
    expect(arch?.name).toBe("Architectural");
    expect(arch?.arrow).toBe("tick");
    expect(arch?.landingLength).toBe(4);
  });

  it("persists active multileader style parameters onto the drawing DimStyle", () => {
    const drawing = new Drawing("d1", "Test");
    const callout = findMLeaderPreset("Callout")!;
    applyMLeaderStyleToDrawing(drawing, callout, DEFAULT_DIM_STYLE_ID);

    const readBack = mleaderStyleFromDrawing(drawing, DEFAULT_DIM_STYLE_ID);
    expect(readBack.arrow).toBe("dot");
    expect(readBack.arrowSize).toBe(1.2);
    expect(readBack.landingLength).toBe(3);

    const tweaked = patchMLeaderStyle(readBack, { textHeight: 3.5, dogleg: false });
    applyMLeaderStyleToDrawing(drawing, tweaked);
    expect(drawing.dimStyle(DEFAULT_DIM_STYLE_ID).textHeight).toBe(3.5);
    expect(drawing.dimStyle(DEFAULT_DIM_STYLE_ID).leaderLanding).toBe(0);
  });

  it("applies style overrides directly to existing leader entities", () => {
    const leader: DimensionEntity = {
      id: "ld1",
      type: "dimension",
      dimType: "leader",
      origin1: pt(0, 0),
      origin2: pt(10, 10),
      linePoint: pt(10, 10),
      styleId: DEFAULT_DIM_STYLE_ID,
      measurement: 0,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
    };
    const arch = findMLeaderPreset("Architectural")!;
    const styled = applyMLeaderStyleToLeader(leader, arch);
    expect(styled.overrides?.arrow).toBe("tick");
    expect(styled.overrides?.arrowSize).toBe(2);
    expect(styled.overrides?.leaderLanding).toBe(4);
  });
});
