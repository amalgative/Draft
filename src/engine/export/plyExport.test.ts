import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE } from "../scene/entity";
import { exportPly } from "./plyExport";
import { readPly } from "../../io/plyImport";

describe("exportPly", () => {
  it("exports visible solids and round-trips through readPly as a closed mesh", () => {
    const drawing = new Drawing("d", "test");
    drawing.addMany([
      {
        id: "s1",
        type: "solid",
        layerId: drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        at: { x: 0, y: 0 },
        rotation: 0,
        primitive: { kind: "box", length: 10, width: 6, height: 4 },
      },
    ]);
    const { text, report } = exportPly(drawing);
    expect(report.solids).toBe(1);
    expect(report.triangles).toBe(12);

    const parsed = readPly(new TextEncoder().encode(text));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.bodies).toHaveLength(1);
    expect(parsed.value.bodies[0]!.triangles).toBe(12);
    expect(parsed.value.bodies[0]!.closed).toBe(true);
    expect(parsed.value.report.distinctPositions).toBe(8);
  });
});
