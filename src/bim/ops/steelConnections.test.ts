import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import {
  detailSteelConnectionsAndSpools,
  exportDstvNc1,
  formatSteelSpoolCsv,
} from "./steelConnections";

describe("Steel Connections, Prefab Spools & DSTV (.nc1) CNC Export", () => {
  it("details base-plate and beam-to-column end-plate connections and exports DSTV .nc1", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const colTy = model.mint();
    model.addType({ id: colTy, category: "column", name: "W12x50", parameters: [], values: { width: 300, depth: 300 } });
    const bmTy = model.mint();
    model.addType({ id: bmTy, category: "beam", name: "W16x40", parameters: [], values: { width: 180, depth: 400 } });

    model.addElement({
      id: model.mint(),
      category: "column",
      typeId: colTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 0, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: model.mint(),
      category: "column",
      typeId: colTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 6000, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: {},
    });
    model.addElement({
      id: model.mint(),
      category: "beam",
      typeId: bmTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 6000, y: 0 } },
      parameters: {},
    });

    let seq = 1;
    const report = detailSteelConnectionsAndSpools(model, () => "sc-" + String(seq++));
    expect(report.connectionsCreated).toBe(4);
    expect(report.spoolCount).toBe(3);
    expect(report.connections.some((c) => c.kind === "base-plate")).toBe(true);
    expect(report.connections.some((c) => c.kind === "end-plate")).toBe(true);
    const nc1 = exportDstvNc1(report, "FrameA");
    expect(nc1).toContain("ST\n");
    expect(nc1).toContain("BO\n");
    expect(nc1).toContain("\nEN\n");
    expect(formatSteelSpoolCsv(report)).toContain("connId,spoolId,kind");
  });
});
