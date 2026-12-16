import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../engine/scene/entity";
import { exportDxf } from "../engine/export/dxf";
import { decodeSatCipher, readSat } from "./acisSat";
import { acisToStep } from "./acisBrep";
import { encodeSatCipher, writeAcisSat } from "./acisSatWrite";

function boxSolid(id = "s1", layerId = "0"): SolidEntity {
  return {
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "box", length: 10, width: 6, height: 4 },
  };
}

describe("ACIS SAT 3DSOLID writer", () => {
  it("encodeSatCipher round-trips symmetrically with decodeSatCipher", () => {
    const sample = "body $-1 -1 $-1 $1 $-1 $-1 #\nEnd-of-ACIS-data";
    const encoded = encodeSatCipher(sample);
    expect(encoded).not.toBe(sample);
    expect(decodeSatCipher(encoded)).toBe(sample);
  });

  it("writes a valid ACIS 700 SAT box that parses via readSat and converts via acisToStep", () => {
    const sat = writeAcisSat(boxSolid());
    expect(sat).not.toBeNull();
    const parsed = readSat(sat!);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const step = acisToStep(parsed.value);
    expect(step.ok).toBe(true);
    if (!step.ok) return;
    expect(step.value.faces).toBe(6);
    expect(step.value.closedShells).toBe(1);
    expect(step.value.openShells).toBe(0);
  });

  it("emits native 3DSOLID ACIS records in R2000 DXF when acisSolids is enabled", () => {
    const drawing = new Drawing("d", "Test");
    drawing.addMany([boxSolid("b1", drawing.activeLayer)]);

    const res = exportDxf(drawing, "R2000", "inches", undefined, { acisSolids: true });
    expect(res.text).toContain("3DSOLID");
    expect(res.text).toContain("AcDbModelerGeometry");

    // Extract group 1 encoded SAT lines and verify readSat parses them cleanly
    const pairs = res.text.split(/\r?\n/);
    const decoded: string[] = [];
    let inside = false;
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const code = pairs[i]!.trim();
      const val = pairs[i + 1]!;
      if (code === "0") inside = false;
      if (code === "100" && val.trim() === "AcDbModelerGeometry") inside = true;
      else if (inside && code === "1") decoded.push(decodeSatCipher(val.split("^ ").join("^")));
    }
    decoded.push("End-of-ACIS-data");
    const sat = readSat(decoded.join("\n"));
    expect(sat.ok).toBe(true);
  });
});
