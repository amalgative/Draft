import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import {
  evaluateDigitalTwinTelemetry,
  exportBimTilesetJson,
  formatDigitalTwinCsv,
} from "./digitalTwin";

describe("Digital-Twin IoT Sensor Binding & 3D Tiles Exporter", () => {
  it("binds JSON BMS telemetry, detects CO2/temp alerts, and exports OGC 3D Tiles 1.1 JSON", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const roomTy = model.mint();
    model.addType({ id: roomTy, category: "room", name: "ConfRoom", parameters: [], values: {} });
    const roomId = model.mint();
    model.addElement({
      id: roomId,
      category: "room",
      typeId: roomTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 0 },
          { x: 6000, y: 0 },
          { x: 6000, y: 5000 },
          { x: 0, y: 5000 },
        ],
      },
      parameters: { number: "201", name: "Boardroom" },
    });

    const payload = JSON.stringify({
      sensors: [{ roomOrElementId: roomId, tempC: 23.2, co2Ppm: 1250, rhPct: 48, powerKw: 3.4, occupancy: 14 }],
    });

    let seq = 1;
    const report = evaluateDigitalTwinTelemetry(model, () => "dt-" + String(seq++), payload);
    expect(report.sensorsBound).toBe(1);
    expect(report.alertCount).toBe(1);
    expect(report.readings[0]!.alertReason).toBe("co2-high");

    const tileset = JSON.parse(exportBimTilesetJson(model, report)) as { asset: { version: string }; root: { children: unknown[] } };
    expect(tileset.asset.version).toBe("1.1");
    expect(tileset.root.children.length).toBeGreaterThanOrEqual(1);
    expect(formatDigitalTwinCsv(report)).toContain("co2-high");
  });
});
