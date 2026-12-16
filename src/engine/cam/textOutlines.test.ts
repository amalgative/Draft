import { describe, expect, it } from "vitest";
import { entityBounds, makeText } from "../scene/entity";
import { textEntityToOutlines } from "./textOutlines";

describe("textEntityToOutlines (CAM text-to-outlines)", () => {
  it("converts text to vector outline polylines and falls back cleanly on invalid font bytes", () => {
    let seq = 0;
    const txt = makeText("tx1", { x: 100, y: 50 }, "A-101", 10, "0", {
      hAlign: "center",
      rotation: Math.PI / 2,
    });
    const res = textEntityToOutlines(txt, {
      nextId: () => `o-${++seq}`,
      fontBytes: new Uint8Array([1, 2, 3, 4]),
    });

    expect(res.usedFontOutlines).toBe(false);
    expect(res.polylines.length).toBeGreaterThanOrEqual(5);
    for (const p of res.polylines) {
      expect(p.type).toBe("polyline");
      expect(p.layerId).toBe("0");
      const b = entityBounds(p)!;
      expect(b.maxX - b.minX + (b.maxY - b.minY)).toBeGreaterThan(0);
    }
  });
});
