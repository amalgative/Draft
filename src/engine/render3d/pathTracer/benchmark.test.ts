import { describe, expect, it } from "vitest";
import { createBenchmarkSceneSnapshot, runPathTraceBenchmark } from "./benchmark";

describe("pathTracer benchmark", () => {
  it("builds a valid deterministic architectural scene snapshot", () => {
    const snap = createBenchmarkSceneSnapshot();
    expect(snap.triangleCount).toBe(12);
    expect(snap.materials.length).toBe(3);
    expect(snap.lights.length).toBe(1);
    expect(snap.lights[0]!.kind).toBe("area");
  });

  it("runs a timed CPU benchmark and returns valid metrics", async () => {
    const res = await runPathTraceBenchmark({
      width: 16,
      height: 16,
      samples: 4,
      maxBounces: 2,
      forceCpu: true,
    });
    expect(res.capabilities.backend).toBe("cpu-fallback");
    expect(res.samples).toBe(4);
    expect(res.totalMs).toBeGreaterThan(0);
    expect(res.avgSampleMs).toBeGreaterThan(0);
    expect(res.raysPerSec).toBeGreaterThan(0);
  });
});
