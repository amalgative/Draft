import { describe, expect, it } from "vitest";
import type { CamSimSegment, CamSimTimeline } from "./camSimulation";
import { buildStockHeightmap, computeStockMetrics } from "./heightmapSim";
import { analyzeCamStock } from "./stockAnalysis";

function makeTimeline(
  segments: Omit<CamSimSegment, "startSec" | "endSec">[],
  stock = { enabled: true, width: 100, height: 100, thickness: 12, origin: "bottomLeft" as const },
): CamSimTimeline {
  let t = 0;
  const full: CamSimSegment[] = segments.map((s) => {
    const startSec = t;
    t += s.durationSec;
    return { ...s, startSec, endSec: t };
  });
  return {
    segments: full,
    totalSec: t,
    rapidSec: full.filter((s) => s.kind === "rapid" || s.kind === "retract").reduce((a, b) => a + b.durationSec, 0),
    cutSec: full.filter((s) => s.kind === "cut" || s.kind === "plunge").reduce((a, b) => a + b.durationSec, 0),
    passCount: 1,
    bounds: { minX: 0, minY: 0, maxX: stock.width, maxY: stock.height },
    stock,
  };
}

describe("CAM stock heightmap & diagnostics", () => {
  it("carves conical V-bit profiles shallower toward the rim than flat endmills", () => {
    const flatTl = makeTimeline([
      {
        kind: "cut",
        from: { x: 20, y: 50, z: -5 },
        to: { x: 80, y: 50, z: -5 },
        toolDiameter: 10,
        opId: "op1",
        opName: "Flat",
        opKind: "profile",
        passIndex: 1,
        passCount: 1,
        durationSec: 2,
      },
    ]);
    const vTl = makeTimeline([
      {
        kind: "cut",
        from: { x: 20, y: 50, z: -5 },
        to: { x: 80, y: 50, z: -5 },
        toolDiameter: 10,
        vBitAngleDeg: 90,
        opId: "op2",
        opName: "V-Carve",
        opKind: "vcarve",
        passIndex: 1,
        passCount: 1,
        durationSec: 2,
      },
    ]);

    const flatHm = buildStockHeightmap(flatTl, 1, { maxGrid: 64 });
    const vHm = buildStockHeightmap(vTl, 1, { maxGrid: 64 });
    const flatMetrics = computeStockMetrics(flatHm);
    const vMetrics = computeStockMetrics(vHm);

    expect(flatMetrics.removedVolumeMm3).toBeGreaterThan(vMetrics.removedVolumeMm3);
    expect(vMetrics.removedVolumeMm3).toBeGreaterThan(0);
    expect(vMetrics.removedPct).toBeGreaterThan(0);
    expect(vMetrics.removedPct).toBeLessThan(flatMetrics.removedPct);
  });

  it("reports zero collisions and valid metrics on a clean cut above spoilboard", () => {
    const tl = makeTimeline([
      {
        kind: "rapid",
        from: { x: 0, y: 0, z: 5 },
        to: { x: 20, y: 50, z: 5 },
        toolDiameter: 6,
        opId: "op1",
        opName: "Pocket",
        opKind: "pocket",
        passIndex: 1,
        passCount: 1,
        durationSec: 1,
      },
      {
        kind: "plunge",
        from: { x: 20, y: 50, z: 5 },
        to: { x: 20, y: 50, z: -4 },
        toolDiameter: 6,
        opId: "op1",
        opName: "Pocket",
        opKind: "pocket",
        passIndex: 1,
        passCount: 1,
        durationSec: 1,
      },
      {
        kind: "cut",
        from: { x: 20, y: 50, z: -4 },
        to: { x: 80, y: 50, z: -4 },
        toolDiameter: 6,
        opId: "op1",
        opName: "Pocket",
        opKind: "pocket",
        passIndex: 1,
        passCount: 1,
        durationSec: 2,
      },
      {
        kind: "retract",
        from: { x: 80, y: 50, z: -4 },
        to: { x: 80, y: 50, z: 5 },
        toolDiameter: 6,
        opId: "op1",
        opName: "Pocket",
        opKind: "pocket",
        passIndex: 1,
        passCount: 1,
        durationSec: 1,
      },
    ]);

    const analysis = analyzeCamStock(tl, 1, { maxGrid: 48 });
    expect(analysis.collisions).toEqual([]);
    expect(analysis.metrics.removedVolumeCm3).toBeGreaterThan(0);
    expect(analysis.peakMrrCm3PerMin).toBeGreaterThan(0);
  });

  it("detects rapid_collision, spoilboard_gouge, and holder_collision", () => {
    const tl = makeTimeline(
      [
        {
          kind: "rapid",
          from: { x: 10, y: 50, z: -2 },
          to: { x: 90, y: 50, z: -2 },
          toolDiameter: 6,
          opId: "op1",
          opName: "Bad Rapid",
          opKind: "profile",
          passIndex: 1,
          passCount: 1,
          durationSec: 1,
        },
        {
          kind: "cut",
          from: { x: 30, y: 50, z: -14 },
          to: { x: 70, y: 50, z: -14 },
          toolDiameter: 6,
          opId: "op2",
          opName: "Deep Gouge",
          opKind: "profile",
          passIndex: 1,
          passCount: 1,
          durationSec: 2,
        },
      ],
      { enabled: true, width: 100, height: 100, thickness: 12, origin: "bottomLeft" },
    );

    const analysis = analyzeCamStock(tl, 1, {
      maxGrid: 48,
      spoilboardToleranceMm: 0.5,
      fluteLengthMm: 10,
      holderDiameterMm: 24,
    });
    const kinds = new Set(analysis.collisions.map((c) => c.kind));
    expect(kinds.has("rapid_collision")).toBe(true);
    expect(kinds.has("spoilboard_gouge")).toBe(true);
    expect(kinds.has("holder_collision")).toBe(true);
  });
});
