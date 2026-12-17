import { describe, expect, it } from "vitest";
import { nestParts2d, type NestPart } from "./nest2d";

describe("nestParts2d (CAM 2D sheet nesting)", () => {
  it("packs multiple parts with margin & spacing invariants and zero overlaps", () => {
    const parts: NestPart[] = [
      { id: "p1", width: 40, height: 30, minX: 0, minY: 0 },
      { id: "p2", width: 40, height: 30, minX: 0, minY: 0 },
      { id: "p3", width: 25, height: 20, minX: 0, minY: 0 },
      { id: "p4", width: 50, height: 20, minX: 0, minY: 0 },
    ];
    const res = nestParts2d(parts, {
      sheetWidth: 100,
      sheetHeight: 80,
      spacing: 5,
      margin: 5,
    });
    expect(res.unplaced).toEqual([]);
    expect(res.sheetCount).toBe(1);
    expect(res.placements).toHaveLength(4);
    expect(res.utilization).toBeGreaterThan(40);

    for (const a of res.placements) {
      expect(a.x).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(a.y).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(a.x + a.width).toBeLessThanOrEqual(95 + 1e-6);
      expect(a.y + a.height).toBeLessThanOrEqual(75 + 1e-6);
    }

    for (let i = 0; i < res.placements.length; i++) {
      for (let j = i + 1; j < res.placements.length; j++) {
        const a = res.placements[i]!;
        const b = res.placements[j]!;
        if (a.sheetIndex !== b.sheetIndex) continue;
        const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
        const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
        expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(5 - 1e-6);
      }
    }
  });

  it("rotates tall parts by 90 degrees to fit wide shallow sheets and spills to multiple sheets", () => {
    const res = nestParts2d(
      [
        { id: "tall", width: 20, height: 80, minX: 0, minY: 0 },
        { id: "extra", width: 80, height: 20, minX: 0, minY: 0 },
        { id: "tooBig", width: 200, height: 200, minX: 0, minY: 0 },
      ],
      { sheetWidth: 100, sheetHeight: 40, spacing: 5, margin: 5, allowRotate90: true },
    );

    expect(res.unplaced).toEqual(["tooBig"]);
    expect(res.sheetCount).toBe(2);
    const tall = res.placements.find((p) => p.id === "tall")!;
    expect(tall.rotate90).toBe(true);
    expect(tall.width).toBe(80);
    expect(tall.height).toBe(20);
  });

  it("packs mixed aspect-ratio parts tightly across multi-heuristic selection without overlaps", () => {
    const parts: NestPart[] = [
      { id: "strip1", width: 88, height: 18, minX: 0, minY: 0 },
      { id: "strip2", width: 18, height: 70, minX: 0, minY: 0 },
      { id: "plate1", width: 45, height: 35, minX: 0, minY: 0 },
      { id: "plate2", width: 40, height: 32, minX: 0, minY: 0 },
      { id: "small1", width: 20, height: 18, minX: 0, minY: 0 },
      { id: "small2", width: 18, height: 18, minX: 0, minY: 0 },
    ];
    const res = nestParts2d(parts, {
      sheetWidth: 120,
      sheetHeight: 100,
      spacing: 4,
      margin: 5,
      allowRotate90: true,
    });
    expect(res.unplaced).toEqual([]);
    expect(res.sheetCount).toBe(1);
    expect(res.utilization).toBeCloseTo(53.19, 1);

    for (let i = 0; i < res.placements.length; i++) {
      const a = res.placements[i]!;
      expect(a.x).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(a.y).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(a.x + a.width).toBeLessThanOrEqual(115 + 1e-6);
      expect(a.y + a.height).toBeLessThanOrEqual(95 + 1e-6);
      for (let j = i + 1; j < res.placements.length; j++) {
        const b = res.placements[j]!;
        const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
        const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
        expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(4 - 1e-6);
      }
    }
  });
});
