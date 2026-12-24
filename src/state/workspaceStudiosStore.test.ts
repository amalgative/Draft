import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import {
  getCoordinationStudioState,
  getMepStudioState,
  getMillworkStudioState,
  getSiteStudioState,
  hydrateWorkspaceStudios,
  serializeWorkspaceStudios,
  updateCoordinationStudioState,
  updateMepStudioState,
  updateMillworkStudioState,
  updateSiteStudioState,
} from "./workspaceStudiosStore";

describe("workspaceStudiosStore", () => {
  it("isolates state per drawing and persists updates across reads", () => {
    const a = new Drawing("st-a", "A");
    const b = new Drawing("st-b", "B");

    updateMepStudioState(a, { system: "sanitary", slopeRaw: "2", sizeRaw: "100" });
    updateCoordinationStudioState(a, { clearanceRaw: "50", includeSame: true });
    updateSiteStudioState(a, { padElevRaw: "102.5", showSlopeHeatmap: true, show3dPreview: true });
    updateMillworkStudioState(a, { presetId: "base-900", widthRaw: "900", overcut: "dogbone", show3dPreview: true });

    expect(getMepStudioState(a).system).toBe("sanitary");
    expect(getMepStudioState(b).system).toBe("supplyAir");
    expect(getCoordinationStudioState(a).clearanceRaw).toBe("50");
    expect(getCoordinationStudioState(b).clearanceRaw).toBe("25");
    expect(getSiteStudioState(a).showSlopeHeatmap).toBe(true);
    expect(getSiteStudioState(b).showSlopeHeatmap).toBe(false);
    expect(getMillworkStudioState(a).widthRaw).toBe("900");
    expect(getMillworkStudioState(b).widthRaw).toBe("600");
  });

  it("serializes and hydrates cleanly and rejects malformed payloads", () => {
    const src = new Drawing("st-src", "Source");
    updateMepStudioState(src, {
      runs: [
        {
          id: "run-1",
          name: "supplyAir-1",
          system: "supplyAir",
          profile: "rect",
          sizeMm: 300,
          points: [
            { x: 0, y: 0, z: 2750 },
            { x: 4000, y: 0, z: 2750 },
          ],
        },
      ],
    });
    updateSiteStudioState(src, { sbFront: "8000", padElevRaw: "101.2" });

    const snap = JSON.parse(JSON.stringify(serializeWorkspaceStudios(src))) as unknown;
    const dst = new Drawing("st-dst", "Dest");
    expect(hydrateWorkspaceStudios(dst, snap)).toBe(true);
    expect(getMepStudioState(dst).runs).toHaveLength(1);
    expect(getSiteStudioState(dst).sbFront).toBe("8000");

    expect(hydrateWorkspaceStudios(dst, null)).toBe(false);
    expect(hydrateWorkspaceStudios(dst, { version: 99 })).toBe(false);
  });
});
