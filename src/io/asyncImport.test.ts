import { describe, expect, it } from "vitest";
import { mapInChunks, runHeavyImport } from "./asyncImport";

describe("asyncImport cooperative chunk runner", () => {
  it("processes items in chunks and emits monotonic progress up to 100%", async () => {
    const items = Array.from({ length: 600 }, (_, i) => i + 1);
    const progress: number[] = [];
    const out = await mapInChunks(
      items,
      (x) => x * 2,
      {
        chunkSize: 200,
        onProgress: (p) => progress.push(p.percent),
      },
      "dxf",
    );
    expect(out).toHaveLength(600);
    expect(out[0]).toBe(2);
    expect(out[599]).toBe(1200);
    expect(progress[progress.length - 1]).toBe(100);
    expect(progress.length).toBeGreaterThanOrEqual(3);
  });

  it("aborts cleanly when AbortSignal triggers", async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(
      mapInChunks([1, 2, 3], (x) => x, { signal: ac.signal }),
    ).rejects.toThrow("import-aborted");
  });

  it("wraps heavy tasks with 0 -> 100 progress notifications", async () => {
    const pcts: number[] = [];
    const val = await runHeavyImport(
      "ifc",
      (report) => {
        report(40);
        report(80);
        return "ok";
      },
      { onProgress: (p) => pcts.push(p.percent) },
    );
    expect(val).toBe("ok");
    expect(pcts[0]).toBe(0);
    expect(pcts).toContain(40);
    expect(pcts).toContain(80);
    expect(pcts[pcts.length - 1]).toBe(100);
  });
});
